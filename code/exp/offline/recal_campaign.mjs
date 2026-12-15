/**
 * Rebuild the coefficient table from the SU2 probe and re-run both arms on it.
 *
 * The probe solved six Mach stations at the shape the campaign reached. Their ratios to
 * the reference table are the rebuild: the interpolation over Mach and incidence stays,
 * the coefficients it is fitted on are replaced. Both arms are then run from the baseline
 * design, which is what the controller would have done had it decided to recalibrate.
 */
import { readFile, writeFile } from 'node:fs/promises'

import { setAeroRecalibration } from '../../missile-mdo/lib/discipline.js'
import { OnlineOrchestrator } from '../../missile-mdo/lib/online/controller.mjs'
import { runOnlineCampaign } from '../../missile-mdo/lib/online/campaign.mjs'
import { engineLayout } from '../../missile-mdo/lib/engines/index.js'
import { CONTROL, X0 } from '../../missile-mdo/lib/params.js'

const PKG = 'C:/Users/Lenovo/Desktop/SCI2/code/missile-mdo'
const layout = engineLayout({ packageDir: PKG })

/** Build the per-Mach ratio map out of the probe rows. */
async function buildRatios() {
  const probe = JSON.parse(await readFile('code/exp/out/recal/probe.json', 'utf8'))
  const ratios = {}
  for (const r of probe.rows) {
    if (!r.ok) continue
    ratios[r.mach] = {
      CL: r.CL / r.CLtable,
      CD: r.CD / r.CDtable,
      CMz: r.CMz / r.CMztable,
    }
  }
  return { ratios, probe }
}

async function runArm(arm, budget = 12000, steps = 70) {
  const orchestrator = new OnlineOrchestrator({
    arm, budget,
    thetaE: CONTROL.thetaE, thetaP: CONTROL.thetaP,
    hysteresis: 1, patchBudget: 8, maxPatchSize: 3,
  })
  orchestrator.resets()
  const r = await runOnlineCampaign({
    orchestrator, layout, steps, solverBudget: 3, startDesign: { ...X0 },
  })
  const misses = r.rows.filter((x) => !x.excluded && Number.isFinite(x.miss))
    .map((x) => x.miss).sort((a, b) => a - b)
  const p90 = misses.length ? misses[Math.min(misses.length - 1, Math.floor(0.9 * (misses.length - 1)))] : NaN
  return {
    arm,
    steps: r.steps,
    passRate: r.passRate,
    median: r.medianMiss,
    p90,
    costL1: r.costL1,
    reconfigurations: r.reconfigurations,
    solverExecutions: r.solverExecutions,
    design: r.design,
    refused: r.rows.filter((x) => !x.feasible && x.refused).length,
  }
}

async function main() {
  const { ratios, probe } = await buildRatios()
  await writeFile('code/exp/out/recal/rebuilt_table.json',
    JSON.stringify({ source: 'SU2 at the drifted shape', ratios }, null, 2), 'utf8')
  console.log('rebuilt table ratios:', Object.entries(ratios)
    .map(([m, r]) => `${m}:CL ${r.CL.toFixed(3)}`).join('  '))

  setAeroRecalibration(ratios)
  const out = { ratios, baseline: null, rebuilt: { A: null, C: null } }
  out.rebuilt.A = await runArm('A')
  out.rebuilt.C = await runArm('C')
  setAeroRecalibration(null)

  try {
    const raw = JSON.parse(await readFile('code/exp/out/e10_online.json', 'utf8'))
    const c = raw.arms.find((a) => a.arm === 'C')
    const a = raw.arms.find((a) => a.arm === 'A')
    out.baseline = {
      A: { passRate: a.passRate, median: a.medianMiss, p90: a.p90Miss, costL1: a.budgetSpent },
      C: { passRate: c.passRate, median: c.medianMiss, p90: c.p90Miss, costL1: c.budgetSpent },
    }
  } catch { /* baseline stays null */ }

  await writeFile('code/exp/out/e12_recal.json', JSON.stringify(out, null, 2), 'utf8')
  const show = (label, r) => console.log(`${label.padEnd(18)} pass ${(100 * r.passRate).toFixed(1)} %`
    + `  med ${r.median.toFixed(3)}  p90 ${r.p90.toFixed(2)}`
    + `  budget ${String(r.costL1).padStart(5)}  recfg ${r.reconfigurations ?? '-'}`)
  console.log('\n--- on the delivered table ---')
  if (out.baseline) {
    show('A fixed', out.baseline.A)
    show('C controller', out.baseline.C)
  }
  console.log('--- on the rebuilt table ---')
  show('A fixed', out.rebuilt.A)
  show('C controller', out.rebuilt.C)
}

main()
