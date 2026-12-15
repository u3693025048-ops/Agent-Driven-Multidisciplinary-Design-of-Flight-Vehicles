/** Per-call token attribution for the group runs.  node code/exp/attribute.mjs <uuid> ... */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ROOT = path.join(process.env.USERPROFILE, '.dsh', 'sessions')
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

function find(n) {
  for (const ws of fs.readdirSync(ROOT)) {
    const d = path.join(ROOT, ws)
    if (!fs.statSync(d).isDirectory()) continue
    for (const s of fs.readdirSync(d)) {
      if (!s.includes(n)) continue
      const f = path.join(d, s, 'session.v4.jsonl.zstd')
      if (fs.existsSync(f)) return f
    }
  }
}
function frames(raw) {
  const st = []
  let i = raw.indexOf(MAGIC, 0)
  while (i >= 0) { st.push(i); i = raw.indexOf(MAGIC, i + 4) }
  const o = []
  for (let k = 0; k < st.length; k += 1) {
    const a = st[k]
    const b = k + 1 < st.length ? st[k + 1] : raw.length
    try { o.push(zlib.zstdDecompressSync(raw.subarray(a, b))) } catch {}
  }
  return Buffer.concat(o)
}
function events(file) {
  return frames(fs.readFileSync(file)).toString('utf8').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
}

function label(name, raw) {
  const a = raw ?? ''
  if (name === 'write' || name === 'edit') {
    if (/\.mo["']/.test(a)) return 'repair'
    if (/\.(mjs|py|js|md|json|txt|cmd)["']/.test(a)) return 'harness'
    return 'edit-other'
  }
  if (name === 'read' || name === 'grep' || name === 'glob') return 'inspect'
  if (name === 'pwsh') {
    if (/bench\.py|fmpy|simulate_fmu|final_matrix|matrix\.json/i.test(a)) return 'measure'
    if (/omc\.exe|buildModelFMU|build\.mos/i.test(a)) return 'rebuild'
    if (/node .*\.mjs|node code/i.test(a)) return 'driver-run'
    if (/Get-Content|Select-String|Get-ChildItem|Get-FileHash|Compare-Object|Type /i.test(a)) return 'inspect'
    return 'shell'
  }
  return 'other'
}

for (const arg of process.argv.slice(2)) {
  const f = find(arg)
  if (!f) { console.log(arg, 'not found'); continue }
  const ev = events(f)
  const totals = {}
  const shellCmds = {}
  let grand = 0
  let calls = 0
  for (let i = 0; i < ev.length; i += 1) {
    if (ev[i].type !== 'assistant/message') continue
    const u = ev[i].data?.usage ?? {}
    const tok = (u.inputTokens ?? 0) + (u.outputTokens ?? 0)
    const group = []
    for (let j = i + 1; j < ev.length && ev[j].type === 'tool/call'; j += 1) group.push(ev[j])
    if (!group.length) { totals.reply = (totals.reply ?? 0) + tok; grand += tok; continue }
    const share = tok / group.length
    for (const c of group) {
      const nm = c.data?.name ?? '?'
      const raw = c.data?.arguments ?? ''
      const lab = label(nm, raw)
      totals[lab] = (totals[lab] ?? 0) + share
      grand += share
      calls += 1
      if (lab === 'shell') {
        const m = /\{\s*"command"\s*:\s*"([^"]{0,60})/.exec(raw)
        const key = (m?.[1] ?? raw.slice(0, 60)).replace(/\\+/g, ' ')
        shellCmds[key] = (shellCmds[key] ?? 0) + share
      }
    }
  }
  console.log(`\n=== ${arg}  calls ${calls}  total ${Math.round(grand)} ===`)
  for (const [k, v] of Object.entries(totals).sort((x, y) => y[1] - x[1]))
    console.log(`  ${String(Math.round(v)).padStart(7)}  ${(100 * v / grand).toFixed(1).padStart(5)}%  ${k}`)
  const top = Object.entries(shellCmds).sort((x, y) => y[1] - x[1]).slice(0, 4)
  for (const [k, v] of top) console.log(`      shell: ${String(Math.round(v)).padStart(7)}  ${k.slice(0, 70)}`)
}
