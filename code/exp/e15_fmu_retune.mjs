/**
 * Record the FMU guidance retune as an orchestration action.
 *
 * The constants that were searched live inside the exported model, not in the JavaScript
 * chain: the acceleration limit and the navigation constant are parameters of the FMU
 * (value references 130 and 129) and the two autopilot gains are 124 and 126. The search ran
 * in MATLAB because that is where the model was integrated, and this script does what the
 * controller does with any other repair: build the patch, write the audit before execution,
 * charge it, apply it, complete the record.
 *
 * Output: code/exp/out/e15_fmu_retune.json
 */
import fs from 'node:fs'

import { Orchestrator } from '../missile-mdo/lib/controller.js'

const BEFORE = 'code/om/mc_matlab.json'
const AFTER = 'code/om/mc_matlab_tuned.json'
const OPT = 'code/om/opt_gnc_fmu.json'
const OUT = 'code/exp/out/e15_fmu_retune.json'

const before = JSON.parse(fs.readFileSync(BEFORE, 'utf8'))
const after = JSON.parse(fs.readFileSync(AFTER, 'utf8'))
const opt = JSON.parse(fs.readFileSync(OPT, 'utf8'))

const gains = opt.best // [aMax, N_pn, Ka, Kq]
const orchestrator = new Orchestrator({ arm: 'C', maxIterations: 16 })
const candidate = {
  id: 'πF1',
  constraint: 'C7',
  production: 'retune-gnc',
  unit: 'gnc',
  label: 'retune the guidance constants inside the exported FMU',
  gnc: { aMax: gains[0], N_pn: gains[1], Ka: gains[2], Kq: gains[3] },
}
const built = orchestrator.buildPatch(candidate)
if (!built.ok) {
  console.error('patch rejected:', built.reason)
  process.exit(1)
}
const record = orchestrator.auditRecord(built.patch)
record.verification = orchestrator.verify(record)
const preExecution = JSON.parse(JSON.stringify(record))
orchestrator.applyPatch(built.patch)
orchestrator.budgetSpent += built.patch.cost.total
orchestrator.completeAudit(record)

const out = {
  generatedAt: new Date().toISOString(),
  production: built.patch.production,
  constraint: built.patch.constraint,
  cost: built.patch.cost,
  auditSeq: record.seq,
  auditWrittenBeforeExecution: preExecution.completed === false,
  gains,
  before: {
    inside: before.solved, median: before.median, p90: before.p90, worst: before.worst,
  },
  after: {
    inside: after.solved, median: after.median, p90: after.p90, worst: after.worst,
  },
  effect: {
    medianPct: 100 * (before.median - after.median) / before.median,
    p90Pct: 100 * (before.p90 - after.p90) / before.p90,
    worstPct: 100 * (before.worst - after.worst) / before.worst,
  },
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
console.log(`patch ${built.patch.production} for ${built.patch.constraint}, cost ${built.patch.cost.total} L1-eq`)
console.log(`  gains [aMax, N_pn, Ka, Kq] = ${gains.join(', ')}`)
console.log(`  median ${before.median.toFixed(1)} -> ${after.median.toFixed(1)} m (${out.effect.medianPct.toFixed(1)} %)`)
console.log(`  p90    ${before.p90.toFixed(1)} -> ${after.p90.toFixed(1)} m (${out.effect.p90Pct.toFixed(1)} %)`)
console.log(`  worst  ${before.worst.toFixed(1)} -> ${after.worst.toFixed(1)} m (${out.effect.worstPct.toFixed(1)} %)`)
console.log(`  inside envelope ${before.solved} -> ${after.solved} of 53`)
console.log('wrote', OUT)
