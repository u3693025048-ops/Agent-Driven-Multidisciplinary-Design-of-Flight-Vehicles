/**
 * e3 — equal-budget comparison of the six orchestration policies (Section 4.2.3).
 *
 * Every arm is given the same budget in L1-equivalents, the same starting design
 * family and the same set of fifty-three conditions; only the orchestration layer
 * differs. Ten seeds are run per arm. Because the nine disciplinary models are
 * deterministic, a seed perturbs the starting design inside 1.5 % of each
 * variable's declared box, so the ten runs are ten independent campaigns.
 *
 * The invalid-evaluation count is measured against the declared validity band of
 * the coefficient table (fin area ±15 %, nose length ±10 %, fin station ±3 %) on
 * the fifty-three conditions at the final design: an evaluation whose geometry
 * leaves that band is extrapolated, not interpolated, and is the quantity the
 * independent verification of Section 3.3.2 is meant to flag.
 *
 * Output: code/exp/out/e3_arms.json
 */
import fs from 'node:fs'
import { evaluate, UNIT_ORDER } from '../missile-mdo/lib/discipline.js'
import { runCampaign } from '../missile-mdo/lib/campaign.js'
import {
  X0, XSPEC, CONDITIONS, ENVELOPE_EXCLUDED, CONTROL,
} from '../missile-mdo/lib/params.js'
import { saveJson, seededStart, median, mean, quantile, stdev, wilcoxonSignedRank } from './lib/common.mjs'

const ARMS = ['A', 'B', 'C', 'D', 'E', 'F']
const SEEDS = Number(process.argv[2] ?? 10)
const BUDGET = Number(process.argv[3] ?? 24000)
const ITERATIONS = Number(process.argv[4] ?? 600)
const only = process.argv[5] ? process.argv[5].split(',') : ARMS

/**
 * Held-out re-evaluation of a design, independent of the arm that produced it.
 *
 * Every arm's final design is scored twice: once at the arm's own level map (what
 * the arm believes) and once at a common reference fidelity (what a reviewer
 * would ask for), so that a difference in reported quality cannot be produced by
 * evaluating two arms on two different models.
 */
const REFERENCE_LEVELS = Object.freeze({
  design: 'L0', structure: 'L2', geometry: 'L0', mesh: 'L2', aero: 'L2',
  propulsion: 'L1', trajectory: 'L2', gnc: 'L2', optimization: 'L1',
})

function evaluateDesign(design, levels) {
  let outside = 0
  let judged = 0
  let passed = 0
  const misses = []
  const perGroup = {}
  const rows = []
  for (const c of CONDITIONS) {
    if (ENVELOPE_EXCLUDED.includes(c.id)) continue
    judged++
    const rec = evaluate(design, c, levels, {})
    const t = rec.units.trajectory
    if (rec.units.aero.outside) outside++
    if (rec.feasible) passed++
    misses.push(rec.miss)
    perGroup[c.group] = perGroup[c.group] ?? { n: 0, pass: 0, misses: [] }
    perGroup[c.group].n++
    if (rec.feasible) perGroup[c.group].pass++
    perGroup[c.group].misses.push(rec.miss)
    rows.push({
      id: c.id, group: c.group, miss: rec.miss, cep: rec.cep, feasible: rec.feasible,
      outside: rec.units.aero.outside, sm: rec.smPct, J: rec.J,
      maxQ: t.maxQ, maxNz: t.maxNz, saturation: t.saturationFraction,
      g: Object.fromEntries(rec.constraints.map((k) => [k.id, k.g])),
    })
  }
  const s = misses.slice().sort((a, b) => a - b)
  return {
    passRate: passed / judged,
    passed,
    judged,
    medianMiss: median(s),
    p90Miss: quantile(s, 0.9),
    maxMiss: s[s.length - 1],
    outside,
    rows,
    perGroup: Object.fromEntries(Object.entries(perGroup).map(([k, v]) => [k, {
      n: v.n, pass: v.pass, medianMiss: median(v.misses),
    }])),
  }
}

/** Breaches that the record does not flag: out of band while aero is not at L2. */
function unflaggedBreaches(audit) {
  let n = 0
  for (const record of audit) {
    const x = record.designState?.x
    const aeroLevel = (record.units ?? []).find((u) => u.id === 'aero')?.level
    if (!x || aeroLevel === 'L2') continue
    const Sf = x.Sf / 0.3078
    const ln = x.ln / 0.5
    const xf = x.xf / 3.32
    if (Sf < 0.85 || Sf > 1.15 || ln < 0.9 || ln > 1.1 || xf < 0.97 || xf > 1.03) n++
  }
  return n
}


const results = {}
for (const arm of only) {
  results[arm] = []
  for (let seed = 1; seed <= SEEDS; seed++) {
    const start = seededStart(X0, XSPEC, seed, 0.015)
    const t0 = Date.now()
    const run = runCampaign({
      arm,
      budget: BUDGET,
      iterations: ITERATIONS,
      controller: { budget: BUDGET },
      design: start,
      writeAudit: null,
    })
    const s = run.summary
    const ownFidelity = evaluateDesign(run.design, run.controller.levels)
    const reference = evaluateDesign(run.design, REFERENCE_LEVELS)
    const last = run.trajectory[run.trajectory.length - 1] ?? {}
    results[arm].push({
      seed,
      iterations: run.iterations,
      budget: s.budget,
      budgetRemaining: s.budgetRemaining,
      passRate: ownFidelity.passRate,
      passed: ownFidelity.passed,
      evaluated: ownFidelity.judged,
      medianMiss: ownFidelity.medianMiss,
      p90Miss: ownFidelity.p90Miss,
      maxMiss: ownFidelity.maxMiss,
      refPassRate: reference.passRate,
      refMedianMiss: reference.medianMiss,
      refP90Miss: reference.p90Miss,
      refMaxMiss: reference.maxMiss,
      refPerGroup: reference.perGroup,
      refRows: reference.rows,
      l2Calls: s.l2Calls,
      l2Promotions: s.l2Promotions,
      promotedUnits: s.promotedUnits,
      reconfigurations: s.reconfigurations,
      invalidEvaluations: s.invalidEvaluations,
      outsideAtOwnLevel: ownFidelity.outside,
      unflaggedBreaches: unflaggedBreaches(run.audit),
      finalJ: last.J ?? null,
      finalViolation: last.violation ?? null,
      wallSeconds: (Date.now() - t0) / 1000,
      design: run.design,
      levels: { ...run.controller.levels },
      trajectory: run.trajectory.map((t) => ({
        i: t.i, condition: t.condition, pd: t.pd, pz: t.pz, action: t.action,
        J: t.J, violation: t.violation, miss: t.miss, budget: t.budget, patches: t.patches,
      })),
      audit: run.audit.map((a) => ({
        seq: a.seq, iteration: a.iteration, decision: a.decision,
        patch: a.patch ? {
          id: a.patch.id, constraint: a.patch.constraint, production: a.patch.production,
          V: a.patch.V, cost: a.patch.cost, label: a.patch.label,
        } : null,
        verification: a.verification, completed: a.completed,
      })),
      actionCounts: run.trajectory.reduce((acc, t) => {
        acc[t.action] = (acc[t.action] ?? 0) + 1
        return acc
      }, {}),
      patchFamilies: run.audit.reduce((acc, a) => {
        const key = a.patch ? `${a.patch.production}:${a.patch.constraint}` : 'none'
        acc[key] = (acc[key] ?? 0) + 1
        return acc
      }, {}),
    })
    const r = results[arm][seed - 1]
    console.log(`${arm} seed ${seed}: ${r.iterations} it, budget ${r.budget}, own ${(100 * r.passRate).toFixed(1)}%/`
      + ` ${r.medianMiss.toFixed(3)} m, ref ${(100 * r.refPassRate).toFixed(1)}%/${r.refMedianMiss.toFixed(3)} m,`
      + ` L2 ${r.l2Promotions}, patch ${r.reconfigurations}, breach ${r.unflaggedBreaches}, ${r.wallSeconds.toFixed(1)} s`)
  }
}

/** Arm-level aggregates and paired statistics against arm C. */
const aggregate = {}
for (const [arm, runs] of Object.entries(results)) {
  const col = (key) => runs.map((r) => r[key])
  aggregate[arm] = {
    n: runs.length,
    passRate: mean(col('passRate')),
    passRateSd: stdev(col('passRate')),
    medianMiss: median(col('medianMiss')),
    medianMissMean: mean(col('medianMiss')),
    p90Miss: median(col('refP90Miss')),
    refPassRate: mean(col('refPassRate')),
    refPassRateSd: stdev(col('refPassRate')),
    refMedianMiss: median(col('refMedianMiss')),
    refMedianMissMean: mean(col('refMedianMiss')),
    refMaxMiss: median(col('refMaxMiss')),
    budget: mean(col('budget')),
    iterations: mean(col('iterations')),
    l2Calls: mean(col('l2Calls')),
    l2Promotions: mean(col('l2Promotions')),
    reconfigurations: mean(col('reconfigurations')),
    invalidEvaluations: mean(col('invalidEvaluations')),
    unflaggedBreaches: mean(col('unflaggedBreaches')),
    wallSeconds: mean(col('wallSeconds')),
    finalJ: mean(col('finalJ').filter((v) => v !== null)),
    budgetPerReconfiguration: runs
      .filter((r) => r.reconfigurations > 0)
      .map((r) => r.budget / r.reconfigurations),
    actionCounts: runs.reduce((acc, r) => {
      for (const [k, v] of Object.entries(r.actionCounts)) acc[k] = (acc[k] ?? 0) + v
      return acc
    }, {}),
  }
}

const paired = {}
if (results.C) {
  for (const arm of Object.keys(results)) {
    if (arm === 'C') continue
    paired[`C_vs_${arm}`] = {
      passRate: wilcoxonSignedRank(
        results.C.map((r) => r.passRate), results[arm].map((r) => r.passRate),
      ),
      refMedianMiss: wilcoxonSignedRank(
        results.C.map((r) => r.refMedianMiss), results[arm].map((r) => r.refMedianMiss),
      ),
      refPassRate: wilcoxonSignedRank(
        results.C.map((r) => r.refPassRate), results[arm].map((r) => r.refPassRate),
      ),
      l2Promotions: wilcoxonSignedRank(
        results.C.map((r) => r.l2Promotions), results[arm].map((r) => r.l2Promotions),
      ),
      budget: wilcoxonSignedRank(
        results.C.map((r) => r.budget), results[arm].map((r) => r.budget),
      ),
    }
  }
}

saveJson('e3_arms.json', {
  generatedAt: new Date().toISOString(),
  budget: BUDGET,
  iterations: ITERATIONS,
  seeds: SEEDS,
  controller: CONTROL,
  aggregate,
  paired,
  results,
})

console.log('')
console.log('arm  own%   ownMiss  ref%   refMiss  refP90  L2promo  patch  breach  it    budget')
for (const [arm, a] of Object.entries(aggregate)) {
  console.log(`${arm}    ${(100 * a.passRate).toFixed(1).padStart(5)}  ${a.medianMiss.toFixed(3).padStart(6)}`
    + `  ${(100 * a.refPassRate).toFixed(1).padStart(5)}  ${a.refMedianMiss.toFixed(3).padStart(6)}`
    + `  ${a.p90Miss.toFixed(2).padStart(5)} ${a.l2Promotions.toFixed(1).padStart(7)}`
    + ` ${a.reconfigurations.toFixed(1).padStart(5)}  ${a.unflaggedBreaches.toFixed(1).padStart(5)}`
    + ` ${a.iterations.toFixed(0).padStart(5)} ${a.budget.toFixed(0).padStart(7)}`)
}
for (const [k, v] of Object.entries(paired)) {
  console.log(`${k}: ref pass p=${v.refPassRate.p?.toFixed(3)}  ref miss p=${v.refMedianMiss.p?.toFixed(3)}`
    + `  L2 p=${v.l2Promotions.p?.toFixed(3)}  budget p=${v.budget.p?.toFixed(3)}`)
}
