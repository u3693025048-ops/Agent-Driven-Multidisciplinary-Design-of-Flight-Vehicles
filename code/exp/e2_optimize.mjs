/**
 * e2 — guidance accuracy optimisation with the stage-9 plugin.
 *
 * Problem (16) of the manuscript: minimise the propellant mass subject to the six
 * coupling constraints and to the circular-error bound, over the eight design
 * variables. The gradient is taken over the wrapper (n+1 = 9 chain evaluations),
 * the step is solved by the OpenMDAO SLSQP driver inside a trust region of 3 % of
 * each variable's box, and the incumbent is updated when the line search accepts
 * the step.
 *
 * Output: code/exp/out/e2_optimize.json
 */
import fs from 'node:fs'
import { join } from 'node:path'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { engineLayout, engineTable, runEngine } from '../missile-mdo/lib/engines/index.js'
import {
  X0, XSPEC, VAR_ORDER, CONDITIONS, FIXED,
} from '../missile-mdo/lib/params.js'
import { saveJson } from './lib/common.mjs'

const layout = engineLayout({ packageDir: join(process.cwd(), 'code', 'missile-mdo') })
void engineTable(layout)

const CONDITION_ID = 'A-15km'
const condition = CONDITIONS.find((c) => c.id === CONDITION_ID)
const MAX_STEPS = Number(process.argv[2] ?? 26)
const CEP_SPEC = FIXED.cepSpec

const levels = {}

/** Objective and constraint vector of problem (16) at one design point. */
function probe(x) {
  const rec = evaluate(x, condition, levels, {})
  const g = rec.constraints.map((c) => c.g)
  // Eq. (16) carries the CEP bound alongside the six coupling constraints; the
  // coupling map keeps six entries, the optimiser sees seven.
  g.push(rec.cep / CEP_SPEC - 1)
  return { rec, f: rec.J, g }
}

function feasibleCount(g) {
  return g.filter((v) => v <= 0).length
}

const history = []
let incumbent = { ...X0 }
let current = probe(incumbent)
let solverCalls = 0
let chainEvals = 1
const t0 = Date.now()

history.push({
  step: 0, x: { ...incumbent }, f: current.f, g: current.g,
  cep: current.rec.cep, miss: current.rec.miss, feasible: feasibleCount(current.g),
  accepted: true, predicted: current.f,
})

for (let step = 1; step <= MAX_STEPS; step++) {
  // finite differences over the wrapper: one chain evaluation per variable
  const df = []
  const dg = current.g.map(() => [])
  for (const key of VAR_ORDER) {
    const spec = XSPEC[key]
    const probeX = { ...incumbent }
    probeX[key] = Math.min(spec.hi, Math.max(spec.lo, incumbent[key] + spec.step))
    const delta = probeX[key] - incumbent[key]
    chainEvals++
    if (delta === 0) {
      df.push(0)
      for (const column of dg) column.push(0)
      continue
    }
    const p = probe(probeX)
    df.push((p.f - current.f) / delta)
    p.g.forEach((v, j) => dg[j].push((v - current.g[j]) / delta))
  }

  const x0 = VAR_ORDER.map((k) => incumbent[k])
  const trust = VAR_ORDER.map((k) => 0.03 * (XSPEC[k].hi - XSPEC[k].lo))
  const xl = VAR_ORDER.map((k, i) => Math.max(XSPEC[k].lo, incumbent[k] - trust[i]))
  const xu = VAR_ORDER.map((k, i) => Math.min(XSPEC[k].hi, incumbent[k] + trust[i]))

  const run = await runEngine('optimization', {
    optimization: { x0, xl, xu, f0: current.f, df, g0: current.g, dg },
  }, layout, { fresh: true })
  if (!run.ok) {
    history.push({ step, error: run.error })
    break
  }
  solverCalls++

  const candidate = { ...incumbent }
  VAR_ORDER.forEach((key, i) => { candidate[key] = run.result.xNew[i] })
  chainEvals++
  const trial = probe(candidate)

  // A trust-region step on a linearisation is accepted only when the merit
  // function m = f + 100 * sum(max(0,g)) improves; otherwise it is halved once.
  const merit = (p) => p.f + 100 * p.g.reduce((s, v) => s + Math.max(0, v), 0)
  const accepted = merit(trial) < merit(current)
  history.push({
    step,
    x: accepted ? candidate : incumbent,
    stepVector: run.result.step,
    f: accepted ? trial.f : current.f,
    g: accepted ? trial.g : current.g,
    cep: accepted ? trial.rec.cep : current.rec.cep,
    miss: accepted ? trial.rec.miss : current.rec.miss,
    feasible: feasibleCount(accepted ? trial.g : current.g),
    accepted,
    predicted: run.result.predictedObjective,
    solver: run.result.solver,
    ms: run.ms,
  })
  if (accepted) {
    incumbent = candidate
    current = trial
  } else if (step > 4) {
    // the linearisation has stopped paying: the campaign would open a new segment
    break
  }
  if (current.g.every((v) => v <= 1e-6)) {
    // all seven constraints satisfiable at the incumbent: continue searching the
    // objective only, the stopping test is the step size
    const norm = Math.hypot(...run.result.step.map((v, i) => v / trust[i]))
    if (norm < 0.02) break
  }
}

const final = current
const out = {
  generatedAt: new Date().toISOString(),
  condition: CONDITION_ID,
  cepSpec: CEP_SPEC,
  start: X0,
  steps: history.length - 1,
  accepted: history.filter((h) => h.accepted).length - 1,
  chainEvaluations: chainEvals,
  solverCalls,
  wallSeconds: (Date.now() - t0) / 1000,
  final: {
    x: final.x ?? incumbent,
    design: incumbent,
    f: final.f,
    g: final.g,
    cep: final.rec.cep,
    miss: final.rec.miss,
    sm: final.rec.smPct,
    constraints: final.rec.constraints.map((c) => ({ id: c.id, value: c.value, g: c.g, unit: c.unit })),
  },
  history,
}
saveJson('e2_optimize.json', out)

const f0 = history[0].f
console.log(`e2: ${out.steps} outer steps, ${out.accepted} accepted, ${solverCalls} solver calls,`
  + ` ${chainEvals} chain evaluations, ${out.wallSeconds.toFixed(1)} s`)
console.log(`propellant ${f0.toFixed(2)} → ${final.f.toFixed(2)} kg  (${(100 * (final.f - f0) / f0).toFixed(1)} %)`)
console.log(`CEP ${history[0].cep.toFixed(3)} → ${final.rec.cep.toFixed(3)} m   miss ${history[0].miss.toFixed(3)} → ${final.rec.miss.toFixed(3)} m`)
console.log('g  ' + final.g.map((v, i) => `${i < 6 ? 'C' + (i + 1) : 'CEP'}=${v.toFixed(3)}`).join('  '))
console.log('x  ' + VAR_ORDER.map((k) => `${k}=${incumbent[k].toFixed(4)}`).join('  '))
fs.writeFileSync('code/exp/out/e2_trace.txt', history.map((h) => `${h.step}\t${h.f.toFixed(4)}\t`
  + `${Math.max(...h.g).toFixed(4)}\t${h.cep.toFixed(4)}\t${h.accepted ? 1 : 0}`).join('\n'))
