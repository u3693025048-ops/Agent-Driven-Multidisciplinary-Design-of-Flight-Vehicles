/**
 * Writes the quality–budget frontier of the two arms.
 *
 * The reported campaign gave both arms a 12 000 L1-equivalent ceiling that neither
 * reached, so the budget never bound and "spend it where it pays" was not a question.
 * Here the ceiling is 210, 500 and 1 000 L1-equivalents, and each arm is run from ten
 * perturbations of the baseline design, so the comparison is at equal budget rather
 * than at equal steps.
 */
import { writeFile } from 'node:fs/promises'

import { OnlineOrchestrator } from '../../missile-mdo/lib/online/controller.mjs'
import { runOnlineCampaign } from '../../missile-mdo/lib/online/campaign.mjs'
import { engineLayout } from '../../missile-mdo/lib/engines/index.js'
import { X0, XSPEC, VAR_ORDER, CONTROL } from '../../missile-mdo/lib/params.js'

const BUDGETS = [210, 500, 1000]
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const STEPS = 70

/** A deterministic ±6 % perturbation of the baseline design, one per seed. */
function seededStart(seed) {
  const rnd = (k) => {
    const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453
    return (x - Math.floor(x)) * 2 - 1
  }
  const x = {}
  VAR_ORDER.forEach((key, k) => {
    const span = XSPEC[key].hi - XSPEC[key].lo
    x[key] = Math.min(XSPEC[key].hi, Math.max(XSPEC[key].lo, X0[key] + 0.06 * span * rnd(k)))
  })
  return x
}

const pct = (values, p) => {
  if (!values.length) return NaN
  const s = values.slice().sort((a, b) => a - b)
  const i = Math.min(s.length - 1, Math.floor(p * (s.length - 1)))
  return s[i]
}

async function main() {
  const layout = engineLayout({})
  const out = []
  for (const arm of ['A', 'C']) {
    for (const budget of BUDGETS) {
      for (const seed of SEEDS) {
        const orchestrator = new OnlineOrchestrator({
          arm, budget,
          thetaE: CONTROL.thetaE, thetaP: CONTROL.thetaP,
          hysteresis: 1, patchBudget: 8, maxPatchSize: 3,
        })
        orchestrator.resets()
        const r = await runOnlineCampaign({
          orchestrator, layout, steps: STEPS, solverBudget: 3,
          startDesign: seededStart(seed),
        })
        const misses = r.rows.filter((x) => !x.excluded && Number.isFinite(x.miss)).map((x) => x.miss)
        out.push({
          arm, budget, seed,
          costL1: r.costL1,
          steps: r.steps,
          passRate: r.passRate,
          median: r.medianMiss,
          p90: pct(misses, 0.9),
          maxMiss: misses.length ? Math.max(...misses) : NaN,
          reconfigurations: r.reconfigurations,
          solverExecutions: r.solverExecutions,
          promoted: Object.keys(r.topology.cases ?? {}).length,
          gated: Object.keys(r.topology.checks ?? {}).length,
        })
        const last = out[out.length - 1]
        console.log(`arm ${arm} budget ${String(budget).padStart(5)} seed ${String(seed).padStart(2)}`
          + `  spent ${String(last.costL1).padStart(5)}  steps ${String(last.steps).padStart(3)}`
          + `  pass ${(100 * last.passRate).toFixed(1)}  med ${last.median.toFixed(3)}`
          + `  p90 ${last.p90.toFixed(2)}  recfg ${last.reconfigurations}`)
      }
    }
  }
  await writeFile('code/exp/out/e11_frontier.json', JSON.stringify({ runs: out }, null, 2), 'utf8')
  console.log('wrote code/exp/out/e11_frontier.json')
}

main()
