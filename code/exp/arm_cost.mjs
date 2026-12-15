/**
 * Recover the cost of each arm run from its own session log.
 *
 *   node code/exp/arm_cost.mjs [--since <epoch-ms>] [--write]
 *
 * A run is a separate agent session; the group it worked on is the `code/groups/<name>` string that
 * appears most often in its tool calls. Usage is summed from the assistant messages, so the number is the
 * session's own accounting rather than an estimate.
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const HOME = process.env.USERPROFILE ?? process.env.HOME
const ROOT = path.join(HOME, '.dsh', 'sessions')
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

const flat = process.argv.slice(2)
const since = (() => {
  const i = flat.indexOf('--since')
  return i >= 0 ? Number(flat[i + 1]) : 0
})()

function frames(raw) {
  const st = []
  let i = raw.indexOf(MAGIC, 0)
  while (i >= 0) { st.push(i); i = raw.indexOf(MAGIC, i + 4) }
  const out = []
  for (let k = 0; k < st.length; k += 1) {
    const a = st[k]
    const b = k + 1 < st.length ? st[k + 1] : raw.length
    try { out.push(zlib.zstdDecompressSync(raw.subarray(a, b))) } catch {}
  }
  return Buffer.concat(out)
}

function sessions() {
  const rows = []
  for (const ws of fs.readdirSync(ROOT)) {
    const d = path.join(ROOT, ws)
    if (!fs.statSync(d).isDirectory()) continue
    for (const s of fs.readdirSync(d)) {
      const f = path.join(d, s, 'session.v4.jsonl.zstd')
      if (!fs.existsSync(f)) continue
      const mtime = fs.statSync(f).mtimeMs
      if (mtime < since) continue
      rows.push({ id: s, file: f, mtime })
    }
  }
  return rows.sort((a, b) => a.mtime - b.mtime)
}

const out = []
for (const s of sessions()) {
  const ev = []
  for (const line of frames(fs.readFileSync(s.file)).toString('utf8').split('\n')) {
    const t = line.trim()
    if (!t) continue
    try { ev.push(JSON.parse(t)) } catch {}
  }
  let input = 0
  let output = 0
  let toolCalls = 0
  let first = null
  let last = null
  const groups = {}
  for (const e of ev) {
    if (typeof e.time === 'number') { if (first === null) first = e.time; last = e.time }
    if (e.type === 'assistant/message') {
      const u = e.data?.usage ?? {}
      input += u.inputTokens ?? 0
      output += u.outputTokens ?? 0
    }
    if (e.type === 'tool/call') {
      toolCalls += 1
      const a = String(e.data?.arguments ?? '')
      for (const m of a.matchAll(/code[\\/]+groups[\\/]+([A-Za-z0-9._-]+)/g)) {
        groups[m[1]] = (groups[m[1]] ?? 0) + 1
      }
    }
  }
  const arms = Object.entries(groups).filter(([g]) => /^[adkq]-(S\d+|M\d+|F\d+)$/.test(g))
  const group = arms.sort((x, y) => y[1] - x[1])[0]?.[0] ?? null
  if (!group) continue
  out.push({
    session: s.id.slice(0, 8),
    group,
    tokens: input + output,
    input,
    output,
    toolCalls,
    wallSeconds: first && last ? Math.round((last - first) / 1000) : null,
    startedAt: first ? new Date(first).toISOString() : null,
  })
}

console.log('group        tokens   in      out    calls  wall(min)')
for (const r of out.sort((a, b) => a.group.localeCompare(b.group))) {
  console.log(`${r.group.padEnd(12)} ${String(r.tokens).padStart(7)} ${String(r.input).padStart(7)} ` +
    `${String(r.output).padStart(6)} ${String(r.toolCalls).padStart(5)} ${String((r.wallSeconds / 60).toFixed(1)).padStart(9)}`)
}
if (flat.includes('--write')) {
  fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, '')), '..',
    'exp', 'out', 'arm_cost.json'), JSON.stringify(out, null, 1), 'utf8')
  console.log('wrote code/exp/out/arm_cost.json')
}
