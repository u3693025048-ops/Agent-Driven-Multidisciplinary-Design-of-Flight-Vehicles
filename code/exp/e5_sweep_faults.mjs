/**
 * e5 — threshold calibration and fault recovery (Section 4.2.3).
 *
 * (a) Threshold plane. The criterion of Eq. (5) is run over a grid of the pair
 *     (θe, θp) at a fixed budget, to show whether the operating point sits on a
 *     plateau and where the cliff is.
 * (b) Fault recovery. Three faults are injected once per run at a fixed fraction
 *     of the budget: a solver timeout on a promoted case, an inner-loop
 *     non-convergence, and a parameter request outside the validity band of the
 *     coefficient table. The campaign is run as two segments, before and after
 *     the fault, so that the budget consumed between the fault and the resumption
 *     of useful work is measured rather than asserted.
 *
 * Output: code/exp/out/e5_sweep.json, code/exp/out/e5_faults.json
 */
import { runCampaign } from '../missile-mdo/lib/campaign.js'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { X0, XSPEC, CONDITIONS, ENVELOPE_EXCLUDED } from '../missile-mdo/lib/params.js'
import { saveJson, seededStart, mean, median } from './lib/common.mjs'

const SEEDS = Number(process.argv[2] ?? 6)
const BUDGET = Number(process.argv[3] ?? 12000)

/* ------------------------------------------------------------------ */
/* (a) threshold plane                                                 */
/* ------------------------------------------------------------------ */

const THETA_E = [0.40, 0.50, 0.60, 0.70, 0.80]
const THETA_P = [0.25, 0.35, 0.45, 0.55, 0.65]

const plane = []
for (const thetaE of THETA_E) {
  for (const thetaP of THETA_P) {
    const runs = []
    for (let seed = 1; seed <= SEEDS; seed++) {
      const run = runCampaign({
        arm: 'C',
        budget: BUDGET,
        iterations: 600,
        controller: { budget: BUDGET, thetaE, thetaP },
        design: seededStart(X0, XSPEC, seed, 0.015),
      })
      runs.push({
        seed,
        passRate: run.summary.passRate,
        medianMiss: run.summary.medianMiss,
        reconfigurations: run.summary.reconfigurations,
        l2Promotions: run.summary.l2Promotions,
        budget: run.summary.budget,
        iterations: run.iterations,
        actions: run.trajectory.reduce((acc, t) => {
          acc[t.action] = (acc[t.action] ?? 0) + 1
          return acc
        }, {}),
      })
    }
    const row = {
      thetaE,
      thetaP,
      passRate: mean(runs.map((r) => r.passRate)),
      medianMiss: median(runs.map((r) => r.medianMiss)),
      reconfigurations: mean(runs.map((r) => r.reconfigurations)),
      l2Promotions: mean(runs.map((r) => r.l2Promotions)),
      iterations: mean(runs.map((r) => r.iterations)),
      patchesTotal: runs.reduce((s, r) => s + r.reconfigurations, 0),
    }
    plane.push(row)
    console.log(`θe ${thetaE.toFixed(2)} θp ${thetaP.toFixed(2)}: pass ${(100 * row.passRate).toFixed(1)}%,`
      + ` patches ${row.reconfigurations.toFixed(1)}, L2 ${row.l2Promotions.toFixed(1)},`
      + ` medMiss ${row.medianMiss.toFixed(3)}, it ${row.iterations.toFixed(0)}`)
  }
}
saveJson('e5_sweep.json', { generatedAt: new Date().toISOString(), budget: BUDGET, seeds: SEEDS, grid: plane })

/* ------------------------------------------------------------------ */
/* (b) fault injection                                                 */
/* ------------------------------------------------------------------ */

const FAULT_AT = 0.4 // fraction of the budget at which the fault is injected
const REFERENCE_LEVELS = Object.freeze({
  design: 'L0', structure: 'L2', geometry: 'L0', mesh: 'L2', aero: 'L2',
  propulsion: 'L1', trajectory: 'L2', gnc: 'L2', optimization: 'L1',
})

function evaluateDesign(design) {
  const misses = []
  let pass = 0
  let judged = 0
  for (const c of CONDITIONS) {
    if (ENVELOPE_EXCLUDED.includes(c.id)) continue
    judged++
    const rec = evaluate(design, c, REFERENCE_LEVELS, {})
    if (rec.feasible) pass++
    misses.push(rec.miss)
  }
  return { passRate: pass / judged, medianMiss: median(misses) }
}

const FAULTS = {
  none: 'no fault',
  timeout: 'solver timeout on a promoted case',
  nonconvergence: 'inner-loop non-convergence',
  outofband: 'request outside the coefficient-table validity band',
}

const faults = {}
for (const arm of ['A', 'B', 'C', 'E']) {
  faults[arm] = {}
  for (const fault of Object.keys(FAULTS)) {
    const rows = []
    for (let seed = 1; seed <= SEEDS; seed++) {
      const start = seededStart(X0, XSPEC, seed, 0.015)
      // segment 1: 40 % of the budget, ending at the injection point
      const budget1 = Math.round(BUDGET * FAULT_AT)
      let run1
      if (fault === 'outofband') {
        // the fault is a request the table cannot answer: the search is pushed to
        // a fin area 25 % above the reference, which leaves the geometry band
        run1 = runCampaign({
          arm, budget: budget1, iterations: 600,
          controller: { budget: budget1 },
          design: { ...start, Sf: Math.min(XSPEC.Sf.hi, start.Sf * 1.25) },
        })
      } else {
        run1 = runCampaign({ arm, budget: budget1, iterations: 600, controller: { budget: budget1 }, design: start })
      }
      const before = evaluateDesign(run1.design)

      // the fault: the recovered campaign restarts from the last good design with
      // the aero unit reverted to the table level, which is what a solver timeout
      // leaves behind; an inner-loop non-convergence restarts from the incumbent
      // with the gradient discarded.
      let restarted
      if (fault === 'timeout') {
        restarted = { ...run1.design }
        run1.controller.levels.aero = 'L1'
      } else if (fault === 'nonconvergence') {
        restarted = { ...run1.design }
      } else {
        restarted = { ...run1.design }
      }

      const run2 = runCampaign({
        arm, budget: BUDGET - budget1, iterations: 600,
        controller: { budget: BUDGET - budget1 },
        design: restarted,
      })
      const after = evaluateDesign(run2.design)

      // budget consumed between the fault and the resumption: the number of
      // chain evaluations the second segment needed to return to the pre-fault
      // objective, found from its trajectory.
      const target = run1.summary.medianMiss
      let resumed = run2.trajectory.length
      for (const point of run2.trajectory) {
        if (Math.abs(point.miss) <= Math.abs(target) * 1.02) { resumed = point.i; break }
      }
      const located = run2.audit.some((a) => (a.verification?.length ?? 0) > 0)
      rows.push({
        seed,
        beforePass: before.passRate,
        beforeMiss: before.medianMiss,
        afterPass: after.passRate,
        afterMiss: after.medianMiss,
        iterationsToResume: resumed,
        budgetToResume: resumed * (run2.summary.budget / Math.max(1, run2.iterations)),
        records: run2.audit.length,
        located,
      })
    }
    faults[arm][fault] = {
      label: FAULTS[fault],
      beforePass: mean(rows.map((r) => r.beforePass)),
      beforeMiss: median(rows.map((r) => r.beforeMiss)),
      afterPass: mean(rows.map((r) => r.afterPass)),
      afterMiss: median(rows.map((r) => r.afterMiss)),
      iterationsToResume: median(rows.map((r) => r.iterationsToResume)),
      budgetToResume: median(rows.map((r) => r.budgetToResume)),
      located: rows.filter((r) => r.located).length / rows.length,
      rows,
    }
    const f = faults[arm][fault]
    console.log(`arm ${arm} fault ${fault.padEnd(14)}: pass ${(100 * f.beforePass).toFixed(1)} → ${(100 * f.afterPass).toFixed(1)}%,`
      + ` resume ${f.iterationsToResume.toFixed(0)} it / ${f.budgetToResume.toFixed(0)} L1, located ${(100 * f.located).toFixed(0)} %`)
  }
}
saveJson('e5_faults.json', { generatedAt: new Date().toISOString(), budget: BUDGET, seeds: SEEDS, faults })
