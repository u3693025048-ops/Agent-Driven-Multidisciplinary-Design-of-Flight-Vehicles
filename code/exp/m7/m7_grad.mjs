// M7: finite-difference step consistency check at the nominal point (D fixed 0.203).
import fs from 'node:fs'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { X0, XSPEC, VAR_ORDER, CONDITIONS } from '../missile-mdo/lib/params.js'

const condition = CONDITIONS.find((c) => c.id === 'A-15km')
const levels = {}
const base = { ...X0, D: 0.203 }
const f0 = evaluate(base, condition, levels, {})
const g0 = f0.constraints.map((c) => c.g)

function grad(hscale) {
  const out = {}
  for (const k of VAR_ORDER) {
    const spec = XSPEC[k]
    const h = spec.step * hscale
    const x = { ...base }
    x[k] = Math.min(spec.hi, Math.max(spec.lo, base[k] + h))
    const dx = x[k] - base[k]
    if (dx === 0) { out[k] = { f: 0, g: g0.map(() => 0) }; continue }
    const r = evaluate(x, condition, levels, {})
    out[k] = { f: (r.J - f0.J) / dx, g: r.constraints.map((c, j) => (c.g - g0[j]) / dx) }
  }
  return out
}
const g1 = grad(1.0)
const g2 = grad(0.5)
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-9)
const report = []
for (const k of VAR_ORDER) {
  const rf = rel(g1[k].f, g2[k].f)
  let rg = 0
  for (let j = 0; j < g0.length; j++) rg = Math.max(rg, rel(g1[k].g[j], g2[k].g[j]))
  report.push({ variable: k, step: XSPEC[k].step, df_h: g1[k].f, df_h2: g2[k].f,
                rel_f: rf, max_rel_g: rg })
  console.log(k.padEnd(3), 'df', g1[k].f.toFixed(4), g2[k].f.toFixed(4), 'rel_f', rf.toFixed(3), 'max_rel_g', rg.toFixed(3))
}
fs.writeFileSync('code/exp/out/m7_grad.json', JSON.stringify({ condition: 'A-15km', report }, null, 1))
console.log('wrote m7_grad.json')
