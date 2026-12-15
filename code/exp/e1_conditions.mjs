/**
 * e1 — condition-level evaluation of the complete chain.
 *
 * Runs the 53 experimental conditions of Table 6 at the baseline design, at the
 * declared gating fidelity (every unit at the level its registry entry declares:
 * six degrees of freedom, the actuator dead band of Eq. (10) and the SU2
 * coefficient table of the offline chain).
 *
 * Output: code/exp/out/e1_conditions.json
 */
import fs from 'node:fs'
import { evaluate, UNIT_ORDER } from '../missile-mdo/lib/discipline.js'
import { X0, CONDITIONS, ENVELOPE_EXCLUDED, REQUIREMENTS } from '../missile-mdo/lib/params.js'

const OUT = 'code/exp/out'
fs.mkdirSync(OUT, { recursive: true })

/** Declared (unpromoted) level map: the gating fidelity of Section 4.1. */
const declaredLevels = () => Object.fromEntries(UNIT_ORDER.map((id) => [id, null]))

const rows = []
const t0 = Date.now()
for (const condition of CONDITIONS) {
  const rec = evaluate(X0, condition, {}, {})
  const t = rec.units.trajectory
  rows.push({
    id: condition.id,
    group: condition.group,
    altitudeKm: condition.altitudeKm,
    mach: condition.mach,
    rangeKm: condition.rangeKm,
    targetSpeed: condition.targetSpeed,
    targetG: condition.targetG,
    aspect: condition.aspect,
    excluded: ENVELOPE_EXCLUDED.includes(condition.id),
    miss: rec.miss,
    cep: rec.cep,
    flightTime: t.flightTime,
    peakIncidence: t.peakIncidence,
    maxNz: t.maxNz,
    maxQ: t.maxQ,
    maxMach: t.maxMach,
    saturation: t.saturationFraction,
    feasible: rec.feasible,
    violation: rec.violation,
    J: rec.J,
    smPct: rec.smPct,
    g: Object.fromEntries(rec.constraints.map((c) => [c.id, c.g])),
    phiD: Object.fromEntries(rec.constraints.map((c) => [c.id, c.phiD])),
    phiZ: Object.fromEntries(rec.constraints.map((c) => [c.id, c.phiZ])),
    value: Object.fromEntries(rec.constraints.map((c) => [c.id, c.value])),
    costMs: rec.cost.ms,
    levelCost: rec.cost.l1,
  })
}

const judged = rows.filter((r) => !r.excluded)
const passed = judged.filter((r) => r.feasible)
const misses = judged.map((r) => r.miss).sort((a, b) => a - b)
const q = (p) => misses[Math.min(misses.length - 1, Math.floor(p * (misses.length - 1)))]
const groups = {}
for (const r of rows) {
  const g = (groups[r.group] ??= { n: 0, judged: 0, pass: 0, misses: [], nz: [], sat: [], q: [] })
  g.n++
  if (!r.excluded) {
    g.judged++
    if (r.feasible) g.pass++
    g.misses.push(r.miss)
    g.nz.push(r.maxNz)
    g.sat.push(r.saturation)
    g.q.push(r.maxQ)
  }
}
const med = (a) => {
  const s = a.slice().sort((x, y) => x - y)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}

const perGroup = Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, {
  n: g.n,
  judged: g.judged,
  pass: g.pass,
  medianMiss: med(g.misses),
  maxNz: g.nz.length ? Math.max(...g.nz) : null,
  medianSat: med(g.sat),
  maxQ: g.q.length ? Math.max(...g.q) : null,
}]))

const constraintStats = Object.fromEntries(REQUIREMENTS.map((r) => {
  const col = rows.filter((x) => !x.excluded)
  const violated = col.filter((x) => x.g[r.id] > 0)
  return [r.id, {
    name: r.name,
    violated: violated.length,
    judged: col.length,
    minG: Math.min(...col.map((x) => x.g[r.id])),
    maxG: Math.max(...col.map((x) => x.g[r.id])),
    medianG: med(col.map((x) => x.g[r.id])),
  }]
}))

const out = {
  generatedAt: new Date().toISOString(),
  design: X0,
  levels: 'declared (L0/L1 as registered; six degrees of freedom, actuator dead band, SU2 table)',
  n: rows.length,
  judged: judged.length,
  passed: passed.length,
  passRate: passed.length / judged.length,
  medianMiss: med(judged.map((r) => r.miss)),
  medianMissAccepted: med(passed.map((r) => r.miss)),
  p90Miss: q(0.9),
  maxMiss: Math.max(...judged.map((r) => r.miss)),
  minMiss: Math.min(...judged.map((r) => r.miss)),
  medianCep: med(judged.map((r) => r.cep)),
  peakSaturation: Math.max(...judged.map((r) => r.saturation)),
  peakQ: Math.max(...judged.map((r) => r.maxQ)),
  peakNz: Math.max(...judged.map((r) => r.maxNz)),
  wallSeconds: (Date.now() - t0) / 1000,
  perGroup,
  constraintStats,
  rows,
}
fs.writeFileSync(`${OUT}/e1_conditions.json`, JSON.stringify(out, null, 1))

console.log(`e1: ${rows.length} conditions in ${out.wallSeconds.toFixed(1)} s`)
console.log(`pass ${passed.length}/${judged.length} = ${(100 * out.passRate).toFixed(1)} %`)
console.log(`median miss (judged) ${out.medianMiss.toFixed(3)} m   (accepted) ${out.medianMissAccepted.toFixed(3)} m`
  + `  p90 ${out.p90Miss.toFixed(3)}  max ${out.maxMiss.toFixed(2)}`)
console.log(`peak saturation ${(100 * out.peakSaturation).toFixed(1)} %   peak q ${(out.peakQ / 1000).toFixed(1)} kPa`
  + `  peak nz ${out.peakNz.toFixed(1)} g`)
console.log('')
console.log('id          grp  miss(m)   cep(m)   sat%   q(kPa)  nz(g)   Ma    sm%    C1      C3      C4      C6   pass')
console.log('group  n judged pass  medMiss  maxNz  medSat%  maxQkPa')
for (const [k, g] of Object.entries(perGroup)) {
  const fmt = (v, d = 2) => (v === null ? '   —  ' : v.toFixed(d).padStart(8))
  console.log(`${k.padEnd(6)} ${String(g.n).padStart(2)} ${String(g.judged).padStart(6)} ${String(g.pass).padStart(4)}`
    + ` ${fmt(g.medianMiss)} ${fmt(g.maxNz)}`
    + ` ${fmt(100 * g.medianSat)} ${fmt(g.maxQ === null ? null : g.maxQ / 1000, 1)}`)
}
console.log('constraint  violated/judged  min g   median g')
for (const [k, s] of Object.entries(constraintStats)) {
  console.log(`${k}  ${String(s.violated).padStart(3)}/${s.judged}   ${s.minG.toFixed(3).padStart(8)} ${s.medianG.toFixed(3).padStart(8)}`)
}
console.log('')
for (const r of rows) {
  console.log(`${r.id.padEnd(12)}${r.group}${r.excluded ? 'x' : ' '}`
    + `${r.miss.toFixed(2).padStart(9)}${r.cep.toFixed(2).padStart(9)}`
    + `${(100 * r.saturation).toFixed(2).padStart(7)}${(r.maxQ / 1000).toFixed(0).padStart(8)}`
    + `${r.maxNz.toFixed(1).padStart(7)}${r.maxMach.toFixed(2).padStart(6)}${r.smPct.toFixed(2).padStart(7)}`
    + `${r.g.C1.toFixed(2).padStart(7)}${r.g.C3.toFixed(2).padStart(7)}${r.g.C4.toFixed(2).padStart(7)}${r.g.C6.toFixed(2).padStart(7)}`
    + `${r.feasible ? '  yes' : '   NO'}`)
}
