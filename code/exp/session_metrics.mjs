/**
 * Read an agent's own session log and report what the run cost and how it worked.
 *
 * A session is stored as session.v4.jsonl.zstd: zstd frames appended one event batch at a time, so the
 * file is many frames rather than one, and a single-shot decompressor stops at the first. This splits on
 * the frame magic, decompresses each frame, and concatenates the JSONL. Every assistant message carries
 * `usage`, so cost is a sum over the run's own log rather than an estimate, and the tool calls in the
 * same log give the efficiency side of the comparison.
 *
 *   node code/exp/session_metrics.mjs --latest 8
 *   node code/exp/session_metrics.mjs <substring of session dir> [...]
 *
 * Output: code/exp/out/session_metrics.json
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const HOME = process.env.USERPROFILE ?? process.env.HOME
const ROOT = path.join(HOME, '.dsh', 'sessions')
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

function listSessionDirs() {
  const out = []
  for (const ws of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!ws.isDirectory()) continue
    const wsDir = path.join(ROOT, ws.name)
    for (const s of fs.readdirSync(wsDir, { withFileTypes: true })) {
      if (!s.isDirectory()) continue
      const dir = path.join(wsDir, s.name)
      const file = path.join(dir, 'session.v4.jsonl.zstd')
      if (fs.existsSync(file)) out.push({ dir, file, mtime: fs.statSync(file).mtimeMs, workspace: ws.name })
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

function frames(raw) {
  const starts = []
  let i = raw.indexOf(MAGIC, 0)
  while (i >= 0) {
    starts.push(i)
    i = raw.indexOf(MAGIC, i + 4)
  }
  const out = []
  for (let k = 0; k < starts.length; k += 1) {
    const from = starts[k]
    const to = k + 1 < starts.length ? starts[k + 1] : raw.length
    try {
      out.push(zlib.zstdDecompressSync(raw.subarray(from, to)))
    } catch {
      // a magic inside compressed payload: merge with the next frame and retry
      if (k + 1 < starts.length) {
        const to2 = k + 2 < starts.length ? starts[k + 2] : raw.length
        try { out.push(zlib.zstdDecompressSync(raw.subarray(from, to2))) } catch { /* give up on this one */ }
        k += 1
      }
    }
  }
  return Buffer.concat(out)
}

function readEvents(file) {
  const text = frames(fs.readFileSync(file)).toString('utf8')
  const events = []
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t) continue
    try { events.push(JSON.parse(t)) } catch { /* torn tail */ }
  }
  return events
}

function summarise(session) {
  const events = readEvents(session.file)
  let input = 0, output = 0, reasoning = 0, cacheRead = 0
  let assistant = 0, toolCalls = 0, turns = 0
  const tools = {}
  let model = null, provider = null, first = null, last = null
  let header = null

  for (const e of events) {
    const type = e.type
    const data = e.data
    if (type === 'session') { header = e; continue }
    if (type === 'turn/start') turns += 1
    if (typeof e.time === 'number') { if (first === null) first = e.time; last = e.time }
    if (type === 'assistant/message' && data) {
      assistant += 1
      const u = data.usage
      if (u) {
        input += u.inputTokens ?? 0
        output += u.outputTokens ?? 0
        reasoning += u.reasoningTokens ?? 0
        cacheRead += u.cacheReadTokens ?? 0
      }
      model = data.message?.source?.model ?? model
      provider = data.message?.source?.provider ?? model ? (data.message?.source?.provider ?? provider) : provider
    }
    if (type === 'tool/call' && data) {
      toolCalls += 1
      const n = data.name ?? '?'
      tools[n] = (tools[n] ?? 0) + 1
    }
  }

  return {
    session: path.basename(session.dir),
    workspace: session.workspace,
    cwd: header?.cwd ?? null,
    preset: header?.agentPreset ?? null,
    depth: header?.delegationDepth ?? null,
    model, provider, turns,
    assistantMessages: assistant,
    toolCalls,
    tokens: { input, output, reasoning, cacheRead, total: input + output },
    wallSeconds: first && last ? Math.round((last - first) / 1000) : null,
    topTools: Object.entries(tools).sort((a, b) => b[1] - a[1]).slice(0, 8),
  }
}

const args = process.argv.slice(2)
const all = listSessionDirs()
let targets
if (args[0] === '--latest') {
  targets = all.slice(0, Number(args[1] ?? 8))
} else if (args.length > 0) {
  targets = []
  for (const a of args) {
    const hit = all.find((s) => s.dir.includes(a))
    if (hit) targets.push(hit)
    else console.error('not found:', a)
  }
} else {
  targets = all.slice(0, 4)
}

const rows = targets.map(summarise)
for (const r of rows) console.log(JSON.stringify(r))
fs.mkdirSync('code/exp/out', { recursive: true })
fs.writeFileSync('code/exp/out/session_metrics.json', JSON.stringify(rows, null, 1))
console.log('wrote code/exp/out/session_metrics.json with', rows.length, 'sessions')
