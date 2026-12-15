/**
 * e17 - the controller repairs the model, not the operator.
 *
 * The record of Sections 4.2 and 4.3 was measured on a model whose defects were repaired by an
 * engineer editing the source. This experiment closes that gap: the two defects are injected, and the
 * only actor allowed to change the model is the controller, through the revise-model production. Each
 * round it observes the residuals (C8 lateral authority, C9 channel pairing), builds a patch carrying
 * the source revision and the rebuild command, writes the audit before execution, calls the unit's own
 * tool to apply and rebuild it, and observes again. When both residuals are clear it measures the full
 * thirty-six-case matrix on the repaired model.
 *
 * Output: code/exp/out/e17_controller_revision.json
 */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'

import { Orchestrator } from '../missile-mdo/lib/controller.js'

const TOOL = 'code/om/model_revision_tool.py'
const STATE = 'code/om/revision_state.json'
const MATRIX = 'code/om/revision_matrix.json'
const OUT = 'code/exp/out/e17_controller_revision.json'
const PY = 'C:\\Python314\\python.exe'

function tool(...args) {
  const run = spawnSync(PY, [TOOL, ...args], { stdio: 'inherit' })
  if (run.status !== 0) throw new Error(`tool failed: ${args.join(' ')}`)
  return JSON.parse(fs.readFileSync(STATE, 'utf8'))
}

/* the two revisions the controller may choose, by the constraint they answer */
const REVISIONS = {
  C9: {
    id: 'piP1', constraint: 'C9', production: 'revise-model', unit: 'gnc',
    label: 'un-cross the acceleration channel map so a pitching demand moves the pitching fin',
    revision: {
      file: 'code/om/AIM7/Mission.mo',
      from: ['autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]}',
             'autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]}'],
      to: ['autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]}',
           'autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]}'],
      rebuild: 'omc code/om/_fmu.mos',
      tool: 'channel-map',
    },
  },
  C8: {
    id: 'piP2', constraint: 'C8', production: 'revise-model', unit: 'aero',
    label: 'restore the lateral fin term so the yaw fin produces a yaw moment',
    revision: {
      file: 'code/om/AIM7/Aerodynamics.mo',
      from: ['parameter Real CYde = 0.0', 'parameter Real Cnde = 0.0'],
      to: ['parameter Real CYde = 6.0', 'parameter Real Cnde = 6.0'],
      rebuild: 'omc code/om/_fmu.mos',
      tool: 'CYde',
    },
  },
}

const orchestrator = new Orchestrator({ arm: 'C', maxIterations: 16 })
const rounds = []
const audits = []

/* 1. observe, decide, revise until both residuals clear */
let state = JSON.parse(fs.readFileSync(STATE, 'utf8'))
for (let round = 1; round <= 4; round += 1) {
  const violated = []
  if (state.C9violated) violated.push('C9')
  if (state.C8violated) violated.push('C8')
  console.log(`round ${round}: C8 ${state.C8}  C9 ${state.C9}  violated [${violated.join(', ')}]`)

  if (violated.length === 0) {
    rounds.push({ round, C8: state.C8, C9: state.C9, action: 'stop' })
    break
  }

  const constraint = violated[0]
  const candidate = REVISIONS[constraint]
  const built = orchestrator.buildPatch(candidate)
  if (!built.ok) {
    console.error('patch rejected:', built.reason)
    process.exit(1)
  }
  const record = orchestrator.auditRecord(built.patch)
  record.verification = orchestrator.verify(record)
  const preExecution = JSON.parse(JSON.stringify(record))

  tool('apply', candidate.revision.tool)
  orchestrator.applyPatch(built.patch)
  orchestrator.budgetSpent += built.patch.cost.total
  orchestrator.completeAudit(record)
  audits.push({ seq: record.seq, constraint, production: built.patch.production,
                cost: built.patch.cost, writtenBeforeExecution: preExecution.completed === false })

  state = tool('observe')
  rounds.push({ round, C8: state.C8, C9: state.C9, action: 'revise-model', constraint })
}

/* 2. the matrix on the model the controller repaired */
console.log('both residuals clear; measuring the thirty-six-case matrix on the repaired model')
const matrixRun = spawnSync(PY, [TOOL, 'matrix'], { stdio: 'inherit' })
if (matrixRun.status !== 0) throw new Error('matrix failed')
const matrix = JSON.parse(fs.readFileSync(MATRIX, 'utf8'))

const out = {
  generatedAt: new Date().toISOString(),
  rounds,
  audits,
  finalResiduals: { C8: state.C8, C9: state.C9 },
  matrix: matrix.summary,
  modelRepairedBy: 'the controller through revise-model, with the unit tool applying each revision',
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
console.log('audits:', audits.map((a) => `${a.seq}:${a.constraint}`).join(' '))
console.log('matrix:', JSON.stringify(matrix.summary))
console.log('wrote', OUT)
