/**
 * e16 - the agent decides that a model definition is wrong and calls the plugin to change it.
 *
 * This is the action the six original productions could not express. The chain reports a residual on
 * the lateral channel - the yaw fin commands a deflection and the airframe returns no yaw rate - and
 * the controller has no implementation to swap to, because the only one declared carries the same
 * defect. The production added for this case, revise-model, carries a source revision and the rebuild
 * command; the unit's own tool (omc, then fmpy) executes it, and the residual is measured again.
 *
 * The measurement itself is done by code/om/measure_lateral.py, which edits the Modelica source,
 * rebuilds the FMU and flies the four crossing cases. This script is the orchestration around it: the
 * decision, the audit written before execution, the call, and the verification.
 *
 * Output: code/exp/out/e16_revise_model.json
 */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'

import { Orchestrator } from '../missile-mdo/lib/controller.js'

const MEASURE = 'code/om/measure_lateral.py'
const STATE = 'code/om/lateral_measure.json'
const OUT = 'code/exp/out/e16_revise_model.json'
const PYTHON = 'C:\\Python314\\python.exe'

function measure(mode) {
  const run = spawnSync(PYTHON, [MEASURE, mode], { stdio: 'inherit' })
  if (run.status !== 0) throw new Error(`measurement failed in mode ${mode}`)
  return JSON.parse(fs.readFileSync(STATE, 'utf8'))
}

/* 1. observe: the chain reports the residual */
const before = JSON.parse(fs.readFileSync(STATE, 'utf8'))
if (before.mode !== 'defect') {
  measure('defect')
}
const observed = JSON.parse(fs.readFileSync(STATE, 'utf8'))
console.log(`observed  C8 ${observed.C8.toFixed(1)}  channels alive `
  + `${observed.channelsAlive}/4  crossing best ${observed.bestCrossing.toFixed(0)} m`)

/* 2. decide: the controller builds a revision patch for the violated constraint */
const orchestrator = new Orchestrator({ arm: 'C', maxIterations: 16 })
const candidate = {
  id: 'piR1',
  constraint: 'C8',
  production: 'revise-model',
  unit: 'aero',
  label: 'add the missing lateral fin term to Aerodynamics.TableAero and rebuild',
  revision: {
    file: 'code/om/AIM7/Aerodynamics.mo',
    from: ['parameter Real CYde = 0.0', 'parameter Real Cnde = 0.0'],
    to: ['parameter Real CYde = 6.0', 'parameter Real Cnde = 6.0'],
    rebuild: 'omc code/om/_fmu.mos',
  },
}
const built = orchestrator.buildPatch(candidate)
if (!built.ok) {
  console.error('patch rejected:', built.reason)
  process.exit(1)
}

/* 3. audit before execution */
const record = orchestrator.auditRecord(built.patch)
record.verification = orchestrator.verify(record)
const preExecution = JSON.parse(JSON.stringify(record))

/* 4. execute: the unit's own tool applies the revision and rebuilds */
const after = measure('fixed')

/* 5. close the record */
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
  before: {
    C8: observed.C8, channelsAlive: observed.channelsAlive,
    crossingBest: observed.bestCrossing, crossingMisses: observed.crossingMisses,
  },
  after: {
    C8: after.C8, channelsAlive: after.channelsAlive,
    crossingBest: after.bestCrossing, crossingMisses: after.crossingMisses,
  },
  effect: {
    residualDrop: observed.C8 - after.C8,
    channelsWoken: after.channelsAlive - observed.channelsAlive,
    crossingBestPct: 100 * (observed.bestCrossing - after.bestCrossing) / observed.bestCrossing,
  },
  revision: candidate.revision,
}
fs.mkdirSync('code/exp/out', { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
console.log(`audit ${record.seq} written before execution: ${out.auditWrittenBeforeExecution}`)
console.log(`C8 ${out.before.C8.toFixed(3)} -> ${out.after.C8.toFixed(3)}   `
  + `crossing best ${out.before.crossingBest.toFixed(0)} m -> ${out.after.crossingBest.toFixed(0)} m `
  + `(${out.effect.crossingBestPct.toFixed(0)} per cent)`)
console.log('wrote', OUT)
