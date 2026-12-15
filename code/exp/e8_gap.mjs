/**
 * e8 — the L1 -> L2 fidelity gap of every online unit.
 *
 * The paper prices a promotion at 400 L1-equivalents but never states what the
 * promotion buys. This script measures it: the same design and condition evaluated
 * at the declared level and with one unit promoted, for the four units that have a
 * promoted implementation, over the gating conditions of the campaign.
 *
 * Output: code/exp/out/e8_gap.json (also printed as a table)
 */
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { X0, CONDITIONS, ENVELOPE_EXCLUDED } from '../missile-mdo/lib/params.js'
import { saveJson, mean, median } from './lib/common.mjs'

const UNITS = ['structure', 'aero', 'gnc', 'trajectory']
const gate = ['A-15km', 'I-6.5-1.8', 'I-9.0-0.7', 'I-3.0-1.8']

const base = {}
for (const id of gate) {
  base[id] = evaluate(X0, CONDITIONS.find((c) => c.id === id), {}, {})
}

const rows = []
for (const unit of UNITS) {
  const levels = { [unit]: 'L2' }
  const deltas = {
    f1: [], CL: [], CD: [], GM: [], PM: [], trim: [], dev: [], miss: [],
    g1: [], g3: [], g4: [], g6: [], violation: [],
  }
  let feasibleFlips = 0
  const detail = []
  for (const id of gate) {
    const a = base[id]
    const b = evaluate(X0, CONDITIONS.find((c) => c.id === id), levels, {})
    const d = {
      condition: id,
      dF1: b.units.structure.f1 - a.units.structure.f1,
      dCL: b.units.aero.CL - a.units.aero.CL,
      dCD: b.units.aero.CD - a.units.aero.CD,
      dGM: b.units.gnc.gm - a.units.gnc.gm,
      dTrim: b.units.gnc.deltaTrim - a.units.gnc.deltaTrim,
      dDev: b.units.gnc.attitudeDev - a.units.gnc.attitudeDev,
      dMiss: b.miss - a.miss,
      dG1: b.constraints[0].g - a.constraints[0].g,
      dG3: b.constraints[2].g - a.constraints[2].g,
      dG4: b.constraints[3].g - a.constraints[3].g,
      dG6: b.constraints[5].g - a.constraints[5].g,
      dViol: b.violation - a.violation,
      flip: b.feasible !== a.feasible,
    }
    if (d.flip) feasibleFlips++
    detail.push(d)
    deltas.f1.push(d.dF1); deltas.CL.push(d.dCL); deltas.CD.push(d.dCD)
    deltas.GM.push(d.dGM); deltas.trim.push(d.dTrim); deltas.dev.push(d.dDev)
    deltas.miss.push(d.dMiss)
    deltas.g1.push(d.dG1); deltas.g3.push(d.dG3); deltas.g4.push(d.dG4); deltas.g6.push(d.dG6)
    deltas.violation.push(d.dViol)
  }
  rows.push({
    unit,
    f1Hz: mean(deltas.f1),
    dCL: mean(deltas.CL),
    dCD: mean(deltas.CD),
    dGMdB: mean(deltas.GM),
    dTrimDeg: mean(deltas.trim),
    dDevDeg: mean(deltas.dev),
    dMissM: mean(deltas.miss),
    dG1: mean(deltas.g1),
    dG3: mean(deltas.g3),
    dG4: mean(deltas.g4),
    dG6: mean(deltas.g6),
    dViolation: mean(deltas.violation),
    feasibleFlips,
    detail,
  })
}

// the whole chain promoted at once, over all 49 judged conditions
const full = { passBase: 0, passL2: 0, missBase: [], missL2: [], violBase: [], violL2: [], flips: 0 }
const allL2 = Object.fromEntries(UNITS.map((u) => [u, 'L2']))
for (const c of CONDITIONS) {
  if (ENVELOPE_EXCLUDED.includes(c.id)) continue
  const a = evaluate(X0, c, {}, {})
  const b = evaluate(X0, c, allL2, {})
  if (a.feasible) full.passBase++
  if (b.feasible) full.passL2++
  if (a.feasible !== b.feasible) full.flips++
  full.missBase.push(a.miss); full.missL2.push(b.miss)
  full.violBase.push(a.violation); full.violL2.push(b.violation)
}

const out = {
  generatedAt: new Date().toISOString(),
  design: X0,
  gate,
  rows,
  fullChain: {
    passBase: full.passBase,
    passL2: full.passL2,
    medianMissBase: median(full.missBase),
    medianMissL2: median(full.missL2),
    meanViolationBase: mean(full.violBase),
    meanViolationL2: mean(full.violL2),
    feasibleFlips: full.flips,
    judged: full.missBase.length,
  },
}
saveJson('e8_gap.json', out)

console.log('unit        Δf1(Hz)  ΔCL      ΔCD     ΔGM(dB)  Δtrim(°)  Δdev(°)  Δmiss(m)  Δg1     Δg4     Δg6     flips/4')
for (const r of rows) {
  console.log(`${r.unit.padEnd(11)}${r.f1Hz.toFixed(3).padStart(8)}${r.dCL.toFixed(4).padStart(9)}`
    + `${r.dCD.toFixed(4).padStart(9)}${r.dGMdB.toFixed(3).padStart(9)}${r.dTrimDeg.toFixed(3).padStart(10)}`
    + `${r.dDevDeg.toFixed(3).padStart(9)}${r.dMissM.toFixed(3).padStart(10)}`
    + `${r.dG1.toFixed(3).padStart(8)}${r.dG4.toFixed(3).padStart(8)}${r.dG6.toFixed(3).padStart(8)}`
    + `${String(r.feasibleFlips).padStart(7)}/4`)
}
console.log('')
console.log('all four units promoted, 49 judged conditions:'
  + ` pass ${full.passBase} -> ${full.passL2}`
  + `, median miss ${median(full.missBase).toFixed(3)} -> ${median(full.missL2).toFixed(3)} m`
  + `, mean violation ${mean(full.violBase).toFixed(3)} -> ${mean(full.violL2).toFixed(3)}`
  + `, feasibility flips ${full.flips}`)
