/**
 * Offline calibration campaign over the 53 operating conditions.
 *
 * The online chain of Section 4.2 is the surrogate: it answers the optimiser in
 * under a millisecond. The offline chain is where the real tools run, and it is the
 * object the orchestration controller acts on here. The campaign must deliver, for
 * each of the 53 conditions, a coefficient set that agrees with the solver; the
 * controller decides which cells of the (Mach, incidence) table are worth a solver
 * call, at what fidelity, and which are interpolated from the cells already paid
 * for. Every decision is a real edit of an executable graph: a node added, a node
 * promoted, an interpolation model replaced, a sample split.
 *
 * Output: code/exp/out/e9_offline.json
 */
import { evaluate } from '../../missile-mdo/lib/discipline.js'
import { ENVELOPE_EXCLUDED, CONDITIONS, X0 } from '../../missile-mdo/lib/params.js'
import { Orchestrator } from '../../missile-mdo/lib/controller.js'
import { makeSolver, estimate, layoutFor, priceOf } from './lib/exec.mjs'
import { saveJson, mean, median } from '../lib/common.mjs'

const ITERS = { seed: 150, nominal: 300, escalated: 600 }
const PATCH_OVERHEAD = 6 // Cswitch + Cmigrate of Eq. (7)

/* ------------------------------------------------------------------ */
/* the demanded cells                                                  */
/* ------------------------------------------------------------------ */

const demanded = []
for (const c of CONDITIONS) {
  const rec = evaluate(X0, c, {}, {})
  demanded.push({
    id: c.id,
    group: c.group,
    excluded: ENVELOPE_EXCLUDED.includes(c.id),
    mach: c.mach,
    alphaDeg: Math.max(0.2, Math.min(9.5, rec.units.gnc.alphaTrim)),
    phiD: Object.fromEntries(rec.constraints.map((k) => [k.id, k.phiD])),
    weight: Object.fromEntries(rec.constraints.map((k) => [k.id, k.weight])),
    margin: Object.fromEntries(rec.constraints.map((k) => [k.id, k.margin])),
    feasible: rec.feasible,
  })
}
const judged = demanded.filter((d) => !d.excluded)

console.log(`demanded cells: ${demanded.length} (${judged.length} judged),`
  + ` ${new Set(demanded.map((d) => d.mach.toFixed(2))).size} distinct Mach numbers`)

/* ------------------------------------------------------------------ */
/* truth: every demanded cell solved, plus the two-point slope per Mach */
/* ------------------------------------------------------------------ */

const truthSolver = makeSolver({ layout: layoutFor('truth'), limit: 10 })
console.log('\nsolving the ground truth (all demanded cells at 300 iterations)...')
const t0 = Date.now()
const truthCells = [...new Map(demanded.map((d) => [`${d.mach.toFixed(3)}|${d.alphaDeg.toFixed(2)}`, d])).values()]
const truth = {}
await Promise.all(truthCells.map(async (d) => {
  truth[`${d.mach.toFixed(3)}|${d.alphaDeg.toFixed(2)}`] = await truthSolver.solve(d.mach, d.alphaDeg, ITERS.nominal)
}))
console.log(`  ${truthCells.length} cells in ${((Date.now() - t0) / 1000).toFixed(0)} s,`
  + ` ${truthSolver.stats.failed} failed`)

// two-point slope per Mach, the quantity behind the static margin of C4
const machs = [...new Set(demanded.map((d) => Number(d.mach.toFixed(2))))].sort((a, b) => a - b)
const slope = {}
await Promise.all(machs.map(async (m) => {
  const at = demanded.filter((d) => Number(d.mach.toFixed(2)) === m)
  const a = median(at.map((d) => d.alphaDeg))
  const lo = await truthSolver.solve(m, Math.max(0.2, a - 1.0), ITERS.nominal)
  const hi = await truthSolver.solve(m, Math.min(9.5, a + 1.0), ITERS.nominal)
  const dA = (Math.min(9.5, a + 1.0) - Math.max(0.2, a - 1.0)) * Math.PI / 180
  slope[m] = {
    mach: m, alpha: a,
    cNa: hi.ok && lo.ok ? (hi.CL - lo.CL) / dA : NaN,
    cMa: hi.ok && lo.ok ? (hi.CMz - lo.CMz) / dA : NaN,
  }
}))
console.log('  two-point slopes solved for', machs.length, 'Mach numbers')

/* ------------------------------------------------------------------ */
/* scoring                                                             */
/* ------------------------------------------------------------------ */

function scoreArm(sample, k) {
  const rows = []
  for (const d of judged) {
    const t = truth[`${d.mach.toFixed(3)}|${d.alphaDeg.toFixed(2)}`]
    const e = estimate(d, sample, k)
    if (!t?.ok || !e.ok) continue
    rows.push({
      id: d.id,
      group: d.group,
      mach: d.mach,
      alphaDeg: d.alphaDeg,
      CLtrue: t.CL,
      CLeast: e.CL,
      dCL: (e.CL - t.CL) / t.CL,
      dCD: (e.CD - t.CD) / Math.max(1e-9, t.CD),
      exact: e.exact,
    })
  }
  const abs = rows.map((r) => Math.abs(r.dCL)).sort((a, b) => a - b)
  return {
    rows,
    medianAbsCL: median(abs),
    p90AbsCL: abs[Math.min(abs.length - 1, Math.floor(0.9 * abs.length))],
    maxAbsCL: abs[abs.length - 1],
    within2pct: rows.filter((r) => Math.abs(r.dCL) <= 0.02).length,
    judged: rows.length,
  }
}

/** The static margin implied by the solved two-point slopes, against the surrogate. */
function marginTable() {
  return machs.map((m) => {
    const smReal = -slope[m].cMa / Math.max(1e-9, slope[m].cNa)
    const rec = evaluate(X0, { id: 'x', altitudeKm: 6.5, mach: m }, {}, {})
    return {
      mach: m,
      cNaReal: slope[m].cNa,
      cNaTable: rec.units.aero.cNa,
      smRealPct: smReal * 100,
      smTablePct: rec.smPct,
    }
  })
}

/* ------------------------------------------------------------------ */
/* the offline controller                                              */
/* ------------------------------------------------------------------ */

class OfflineOrchestrator extends Orchestrator {
  resets() {
    super.resets()
    this.levels = { design: 'L0', structure: 'L1', geometry: 'L0', mesh: 'L2', aero: 'L1',
      propulsion: 'L1', trajectory: 'L1', gnc: 'L1', optimization: 'L1' }
    this.cellsAdded = 0
  }

  /** Repair table of the calibration campaign: each production edits the graph. */
  propose() {
    const target = this.decision.target
    const order = target ? [target] : ['C1', 'C4', 'C6', 'C3', 'C2', 'C5']
    const out = []
    for (const id of order) {
      const pressure = this.coupling?.find((c) => c.id === id)
      out.push(
        { id: `pi-${id}-1`, constraint: id, production: 'escalate-local', unit: 'aero', level: 'escalated',
          label: 'solve this cell at 600 iterations',
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0 },
        { id: `pi-${id}-2`, constraint: id, production: 'insert-check', unit: 'aero',
          label: 'solve this cell exactly at 150 iterations',
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0 },
        { id: `pi-${id}-3`, constraint: id, production: 'split-sample', unit: 'aero',
          label: 'add the alpha endpoints of this Mach to the sample',
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0 },
        { id: `pi-${id}-4`, constraint: id, production: 'replace-model', unit: 'aero', level: 'k6',
          label: 'raise the interpolation order to six neighbours',
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0 },
      )
    }
    return out.sort((a, b) => b.pressure - a.pressure)
  }
}

/* ------------------------------------------------------------------ */
/* arms                                                                */
/* ------------------------------------------------------------------ */

/** Arm A: a fixed sampling design, no reconfiguration. */
async function armA() {
  const solver = makeSolver({ layout: layoutFor('A'), limit: 10 })
  const sample = []
  const t0 = Date.now()
  const seeds = []
  for (const m of machs) for (const a of [2.0, 6.0]) seeds.push({ mach: m, alphaDeg: a })
  await Promise.all(seeds.map(async (s) => {
    const r = await solver.solve(s.mach, s.alphaDeg, ITERS.seed)
    if (r.ok) sample.push({ mach: s.mach, alphaDeg: s.alphaDeg, CL: r.CL, CD: r.CD, CMz: r.CMz })
  }))
  const scored = scoreArm(sample, 3)
  return {
    arm: 'A', label: 'fixed sampling design, no reconfiguration',
    solverCalls: solver.stats.calls, wallSeconds: (Date.now() - t0) / 1000,
    costL1: solver.stats.calls * priceOf(ITERS.seed),
    sample: sample.length, k: 3, scored,
    decisions: {},
  }
}

/**
 * Arm C: the controller decides, condition by condition, whether the current
 * sample can resolve that condition.
 */
async function armC({ arm = 'C', unlimited = false } = {}) {
  const solver = makeSolver({ layout: layoutFor(arm), limit: 10 })
  const orch = new OfflineOrchestrator({
    arm: 'C', budget: 400000, thetaE: 0.55, thetaP: 0.35,
    patchBudget: unlimited ? 400 : 26, maxPatchSize: 3,
  })
  orch.resets()
  let sample = []
  let k = 3
  const t0 = Date.now()
  const decisions = []
  let cost = 0

  // seed: one cell per Mach at the median incidence of its conditions
  const seeds = machs.map((m) => {
    const at = demanded.filter((d) => Number(d.mach.toFixed(2)) === m)
    return { mach: m, alphaDeg: median(at.map((d) => d.alphaDeg)) }
  })
  await Promise.all(seeds.map(async (s) => {
    const r = await solver.solve(s.mach, s.alphaDeg, ITERS.seed)
    cost += priceOf(ITERS.seed)
    if (r.ok) sample.push({ mach: s.mach, alphaDeg: s.alphaDeg, CL: r.CL, CD: r.CD, CMz: r.CMz })
  }))

  for (const d of judged) {
    let est = estimate(d, sample, k)
    // the record the controller observes: the design-side pressure is the margin
    // proximity of the surrogate, the process-side pressure is how far the estimate
    // is from a paid cell
    const unreliability = Math.max(0, Math.min(1, (est.distance ?? 1) / 0.12))
    const constraints = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((id) => ({
      id,
      weight: d.weight[id],
      g: unreliability - 1,
      margin: 1 - unreliability,
      phiD: d.phiD[id],
      phiZ: unreliability,
      binding: unreliability > 0.88,
    }))
    const record = {
      design: { mach: d.mach, alphaDeg: d.alphaDeg },
      condition: { id: d.id, mach: d.mach, altitudeKm: 6.5 },
      constraints,
      J: unreliability,
      violation: Math.max(0, unreliability - 0.88) ** 2,
      feasible: unreliability <= 0.88,
      cost: { l1: 0, ms: 0 },
      units: {}, promoted: [], sigma: 'L1',
    }
    orch.observe(record)
    const decision = orch.decide()
    cost += 0 // the observation itself is free; the repair is what costs
    const entry = { condition: d.id, pd: orch.pd, pz: orch.pz, action: decision.action, unreliability }
    if (decision.action === 'patch' || decision.action === 'escalate') {
      const cand = orch.propose()[unlimited ? Math.min(3, orch.propose().length - 1) : 0]
      if (cand) {
        const built = orch.buildPatch(cand)
        if (built.ok) {
          orch.applyPatch(built.patch)
          cost += PATCH_OVERHEAD
          entry.patch = { production: cand.production, label: cand.label }
          if (cand.production === 'escalate-local') {
            const r = await solver.solve(d.mach, d.alphaDeg, ITERS.escalated)
            cost += priceOf(ITERS.escalated)
            if (r.ok) sample.push({ mach: d.mach, alphaDeg: d.alphaDeg, CL: r.CL, CD: r.CD, CMz: r.CMz })
          } else if (cand.production === 'insert-check') {
            const r = await solver.solve(d.mach, d.alphaDeg, ITERS.seed)
            cost += priceOf(ITERS.seed)
            if (r.ok) sample.push({ mach: d.mach, alphaDeg: d.alphaDeg, CL: r.CL, CD: r.CD, CMz: r.CMz })
          } else if (cand.production === 'split-sample') {
            const pair = [1.0, 8.0]
            for (const a of pair) {
              const r = await solver.solve(d.mach, a, ITERS.seed)
              cost += priceOf(ITERS.seed)
              if (r.ok) sample.push({ mach: d.mach, alphaDeg: a, CL: r.CL, CD: r.CD, CMz: r.CMz })
            }
          } else if (cand.production === 'replace-model') {
            k = 6
          }
        } else {
          entry.rejected = built.reason
        }
      }
    }
    decisions.push(entry)
  }

  const scored = scoreArm(sample, k)
  const counts = decisions.reduce((acc, e) => {
    const key = e.patch ? e.patch.production : e.action
    acc[key] = (acc[key] ?? 0) + 1
    return acc
  }, {})
  return {
    arm, label: unlimited ? 'controller without the skill grammar' : 'dual-state controller',
    solverCalls: solver.stats.calls, wallSeconds: (Date.now() - t0) / 1000,
    costL1: cost, sample: sample.length, k, scored, decisions, actions: counts,
    audit: orch.audit.length,
  }
}

/* ------------------------------------------------------------------ */

const results = []
const truthStat = {
  cells: truthCells.length + machs.length * 2,
  calls: truthSolver.stats.calls,
  failed: truthSolver.stats.failed,
  wallSeconds: (Date.now() - t0) / 1000,
  costL1: truthSolver.stats.calls * priceOf(ITERS.nominal),
}

results.push(await armA())
console.log('arm A done:', results[0].scored.medianAbsCL.toFixed(4), 'median |dCL|,',
  results[0].solverCalls, 'calls,', results[0].costL1, 'L1-eq')
results.push(await armC({ arm: 'C' }))
console.log('arm C done:', results[1].scored.medianAbsCL.toFixed(4), 'median |dCL|,',
  results[1].solverCalls, 'calls,', results[1].costL1, 'L1-eq')
results.push(await armC({ arm: 'D5', unlimited: true }))
console.log('arm D5 done:', results[2].scored.medianAbsCL.toFixed(4), 'median |dCL|,',
  results[2].solverCalls, 'calls,', results[2].costL1, 'L1-eq')

const out = {
  generatedAt: new Date().toISOString(),
  iterations: ITERS,
  cells: { demanded: demanded.length, judged: judged.length, distinctMach: machs.length },
  truth: truthStat,
  margins: marginTable(),
  arms: results,
  demanded,
}
saveJson('e9_offline.json', out)

console.log('')
console.log('arm  calls  cost(L1)  median|dCL|  p90     max     within 2%  k')
for (const r of results) {
  console.log(`${r.arm.padEnd(4)}${String(r.solverCalls).padStart(7)}${String(r.costL1).padStart(10)}`
    + `${(100 * r.scored.medianAbsCL).toFixed(2).padStart(12)}${(100 * r.scored.p90AbsCL).toFixed(2).padStart(8)}`
    + `${(100 * r.scored.maxAbsCL).toFixed(2).padStart(8)}${`${r.scored.within2pct}/${r.scored.judged}`.padStart(11)}`
    + `${String(r.k).padStart(3)}`)
}
console.log('\nstatic margin from the solved two-point slopes against the table:')
for (const m of marginTable()) {
  console.log(`  Ma ${m.mach.toFixed(2)}: CNalpha real ${m.cNaReal.toFixed(2)} table ${m.cNaTable.toFixed(2)}`
    + `  SM real ${m.smRealPct.toFixed(2)} % table ${m.smTablePct.toFixed(2)} %`)
}
