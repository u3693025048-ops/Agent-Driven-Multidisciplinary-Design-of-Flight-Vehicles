/**
 * Apply the pooled guidance-and-control retune as an orchestration reconfiguration.
 *
 * The retune is a production of the grammar (`retune-gnc`), not an out-of-band edit: the
 * controller builds the patch, the audit record is written before the patch executes, the
 * patch is charged at its declared cost, and the applied parameter set is recorded. This
 * script performs that sequence once and measures the effect on the condition pool, so the
 * reconfiguration can be reported as data.
 *
 * Output: code/exp/out/e13b_retune_patch.json
 */
import fs from 'node:fs'

import {
  evaluate, setGncLaw, setGncParams, GNC_OM, GNC_RETUNED,
} from '../missile-mdo/lib/discipline.js'
import { Orchestrator } from '../missile-mdo/lib/controller.js'
import { CONDITIONS, ENVELOPE_EXCLUDED, X0 } from '../missile-mdo/lib/params.js'

const OUT = 'code/exp/out/e13b_retune_patch.json'
const judged = CONDITIONS.filter((c) => !ENVELOPE_EXCLUDED.includes(c.id))

/** Pooled statistics under the currently installed gain set. */
function pooled(law) {
  setGncLaw(law)
  const misses = []
  for (const c of judged) {
    const r = evaluate({ ...X0 }, c, {}, {})
    if (Number.isFinite(r.miss)) misses.push(r.miss)
  }
  misses.sort((a, b) => a - b)
  const med = misses.length % 2
    ? misses[(misses.length - 1) / 2]
    : 0.5 * (misses[misses.length / 2 - 1] + misses[misses.length / 2])
  const p90 = misses[Math.floor(0.9 * (misses.length - 1))]
  return { n: misses.length, median: med, p90, worst: misses[misses.length - 1] }
}

const before = pooled('om')

// The controller builds the patch exactly as it builds every other one, and the record is
// written before execution.
const orchestrator = new Orchestrator({ arm: 'C', maxIterations: 16 })
const candidate = {
  id: 'πG1',
  constraint: 'C2',
  production: 'retune-gnc',
  unit: 'gnc',
  label: 'retune the guidance and control on the condition pool',
  gnc: { ...GNC_RETUNED },
}
const built = orchestrator.buildPatch(candidate)
if (!built.ok) {
  console.error('patch rejected:', built.reason)
  process.exit(1)
}
const record = orchestrator.auditRecord(built.patch)
record.verification = orchestrator.verify(record)
const preExecution = JSON.parse(JSON.stringify(record))

const gainsBefore = { ...GNC_OM }
orchestrator.applyPatch(built.patch)
orchestrator.budgetSpent += built.patch.cost.total
orchestrator.completeAudit(record)

const after = pooled('om')

const out = {
  generatedAt: new Date().toISOString(),
  production: built.patch.production,
  unit: built.patch.unit,
  constraint: built.patch.constraint,
  cost: built.patch.cost,
  auditSeq: record.seq,
  writtenBeforeExecution: preExecution.completed === false,
  gainsBefore,
  gainsAfter: { ...GNC_OM },
  before,
  after,
  effect: {
    medianPct: 100 * (before.median - after.median) / before.median,
    p90Pct: 100 * (before.p90 - after.p90) / before.p90,
    worstPct: 100 * (before.worst - after.worst) / before.worst,
  },
  patchExecuted: record.completed === true,
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1))

console.log(`patch ${built.patch.production} on ${built.patch.unit} for ${built.patch.constraint}`)
console.log(`  cost ${built.patch.cost.total} L1-equivalent, audit seq ${record.seq}, written before execution ${out.writtenBeforeExecution}`)
console.log(`  median ${before.median.toFixed(3)} -> ${after.median.toFixed(3)} m (${out.effect.medianPct.toFixed(1)} %)`)
console.log(`  p90    ${before.p90.toFixed(3)} -> ${after.p90.toFixed(3)} m (${out.effect.p90Pct.toFixed(1)} %)`)
console.log(`  worst  ${before.worst.toFixed(3)} -> ${after.worst.toFixed(3)} m (${out.effect.worstPct.toFixed(1)} %)`)
console.log('wrote', OUT)
