/**
 * Attribute each recent subagent session to its experiment group and report cost and process metrics.
 *
 * The group is read from the `--group` argument the session actually passed to the bench, so the
 * attribution is evidence rather than a guess. Token cost is the sum of `usage` over the session's own
 * assistant messages; wall clock is the span of its own events.
 *
 *   node code/exp/group_tokens.mjs [--since <iso>]
 *
 * Output: code/exp/out/group_tokens.json
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const HOME = process.env.USERPROFILE ?? process.env.HOME
const ROOT = path.join(HOME, '.dsh', 'sessions')
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

function frames(raw) {
  const starts = []
  let i = raw.indexOf(MAGIC, 0)
  while (i >= 0) { starts.push(i); i = raw.indexOf(MAGIC, i + 4) }
  const out = []
  for (let k = 0; k < starts.length; k += 1) {
    const from = starts[k]
    const to = k + 1 < starts.length ? starts[k + 1] : raw.length
    try { out.push(zlib.zstdDecompressSync(raw.subarray(from, to))) } catch {
      if (k + 1 < starts.length) {
        const to2 = k + 2 < starts.length ? starts[k + 2] : raw.length
        try { out.push(zlib.zstdDecompressSync(raw.subarray(from, to2))) } catch { /* skip */ }
        k += 1
      }
    }
  }
  return Buffer.concat(out)
}

function sessions() {
  const out = []
  for (const ws of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!ws.isDirectory()) continue
    const wsDir = path.join(ROOT, ws.name)
    for (const s of fs.readdirSync(wsDir, { withFileTypes: true })) {
      if (!s.isDirectory()) continue
      const file = path.join(wsDir, s.name, 'session.v4.jsonl.zstd')
      if (fs.existsSync(file)) out.push({ id: s.name, file, mtime: fs.statSync(file).mtimeMs })
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

function analyse(s) {
  const events = frames(fs.readFileSync(s.file)).toString('utf8').split('\n')
    .filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  let input = 0, output = 0, cacheRead = 0, toolCalls = 0, first = null, last = null
  let model = null, provider = null
  const groups = {}
  const tools = {}
  for (const e of events) {
    if (typeof e.time === 'number') { if (first === null) first = e.time; last = e.time }
    const d = e.data
    if (e.type === 'assistant/message' && d) {
      const u = d.usage
      if (u) { input += u.inputTokens ?? 0; output += u.outputTokens ?? 0; cacheRead += u.cacheReadTokens ?? 0 }
      model = d.message?.source?.model ?? model
      provider = d.message?.source?.provider ?? provider
    }
    if (e.type === 'tool/call' && d) {
      toolCalls += 1
      tools[d.name] = (tools[d.name] ?? 0) + 1
      const args = String(d.arguments ?? '')
      const m = args.match(/--group\s+([A-Za-z0-9._-]+)/g) ?? []
      for (const x of m) {
        const g = x.split(/\s+/)[1]
        groups[g] = (groups[g] ?? 0) + 1
      }
    }
  }
  return {
    session: s.id,
    model, provider,
    group: Object.entries(groups).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    groupsSeen: groups,
    tokens: { input, output, cacheRead, total: input + output },
    toolCalls,
    topTools: Object.entries(tools).sort((a, b) => b[1] - a[1]).slice(0, 6),
    wallSeconds: first && last ? Math.round((last - first) / 1000) : null,
  }
}

const sinceArg = process.argv.indexOf('--since')
const since = sinceArg > 0 ? Date.parse(process.argv[sinceArg + 1]) : Date.now() - 6 * 3600 * 1000
const picked = sessions().filter((s) => s.mtime >= since)
const rows = picked.map(analyse).filter((r) => r.group && r.tokens.total > 0)
rows.sort((a, b) => (a.group < b.group ? -1 : 1))

for (const r of rows) {
  console.log('%s'.padEnd(10), 'tokens', String(r.tokens.total).padStart(8),
    '| in', String(r.tokens.input).padStart(7), 'out', String(r.tokens.output).padStart(7),
    '| tools', String(r.toolCalls).padStart(3),
    '| wall', String(r.wallSeconds).padStart(5) + 's', '|', r.model ?? '?')
}

fs.mkdirSync('code/exp/out', { recursive: true })
fs.writeFileSync('code/exp/out/group_tokens.json', JSON.stringify(rows, null, 1))
console.log('wrote code/exp/out/group_tokens.json with', rows.length, 'group sessions')
