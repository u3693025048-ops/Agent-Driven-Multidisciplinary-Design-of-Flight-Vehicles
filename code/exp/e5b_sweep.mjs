/**
 * e5b — one-dimensional threshold sweep to the upper edge of the patch threshold.
 *
 * The two-dimensional sweep of e5 covers 0.25 ≤ θp ≤ 0.65 and is flat there, because
 * the process-space indicator of C4 is a validity flag whose value is 0.60 whenever
 * the design leaves the geometry band of the coefficient table. This sweep extends
 * θp past that value to locate the edge at which the repair is no longer proposed.
 *
 * Output: code/exp/out/e5b_sweep.json
 */
import { runCampaign } from '../missile-mdo/lib/campaign.js'
import { X0, XSPEC } from '../missile-mdo/lib/params.js'
import { saveJson, seededStart, mean, median } from './lib/common.mjs'

const SEEDS = Number(process.argv[2] ?? 4)
const BUDGET = Number(process.argv[3] ?? 6000)
const THETA_P = [0.30, 0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85]

const rows = []
for (const thetaP of THETA_P) {
  const runs = []
  for (let seed = 1; seed <= SEEDS; seed++) {
    const run = runCampaign({
      arm: 'C', budget: BUDGET, iterations: 600,
      controller: { budget: BUDGET, thetaE: 0.60, thetaP },
      design: seededStart(X0, XSPEC, seed, 0.015),
    })
    runs.push({
      seed,
      passRate: run.summary.passRate,
      medianMiss: run.summary.medianMiss,
      reconfigurations: run.summary.reconfigurations,
      l2Promotions: run.summary.l2Promotions,
      invalidEvaluations: run.summary.invalidEvaluations,
      iterations: run.iterations,
    })
  }
  const row = {
    thetaP,
    passRate: mean(runs.map((r) => r.passRate)),
    medianMiss: median(runs.map((r) => r.medianMiss)),
    reconfigurations: mean(runs.map((r) => r.reconfigurations)),
    l2Promotions: mean(runs.map((r) => r.l2Promotions)),
    invalidEvaluations: mean(runs.map((r) => r.invalidEvaluations)),
    iterations: mean(runs.map((r) => r.iterations)),
  }
  rows.push(row)
  console.log(`θp ${thetaP.toFixed(2)}: pass ${(100 * row.passRate).toFixed(1)}%,`
    + ` patches ${row.reconfigurations.toFixed(2)}, L2 ${row.l2Promotions.toFixed(2)},`
    + ` invalid ${row.invalidEvaluations.toFixed(0)}/49, it ${row.iterations.toFixed(0)}`)
}
saveJson('e5b_sweep.json', {
  generatedAt: new Date().toISOString(), thetaE: 0.60, budget: BUDGET, seeds: SEEDS, rows,
})
