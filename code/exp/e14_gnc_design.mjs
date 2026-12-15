/**
 * Redesign the guidance and control system through the orchestration controller.
 *
 * The airframe is held at the baseline design, so the only thing being designed is the
 * control law: the acceleration limit and the three autopilot gains. Each round the
 * controller is handed an evaluation record at that design and decides between continuing
 * the search, applying the retune as a patch of the grammar, or promoting the guidance unit
 * to its solver-backed level. The record carries the pooled intercept statistic as its
 * objective and miss, because that is what a control design is scored on; its constraint
 * vector is the one a full evaluation of the baseline design returns, so the controller's
 * coupling map is the real one rather than an invented one.
 *
 * Every decision, patch, cost and verification is written to the audit exactly as the
 * campaign writes it.
 *
 * Output: code/exp/out/e14_gnc_design.json
 */
import fs from 'node:fs'

import {
  evaluate, setGncLaw, setGncParams, GNC_OM,
} from '../missile-mdo/lib/discipline.js'
import { Orchestrator } from '../missile-mdo/lib/controller.js'
import { engineLayout, runEngine } from '../missile-mdo/lib/engines/index.js'
import { CONDITIONS, ENVELOPE_EXCLUDED, X0 } from '../missile-mdo/lib/params.js'

const OUT = 'code/exp/out/e14_gnc_design.json'
const PKG = 'C:/Users/Lenovo/Desktop/SCI2/code/missile-mdo'
const layout = engineLayout({ packageDir: PKG })
const judged = CONDITIONS.filter((c) => !ENVELOPE_EXCLUDED.includes(c.id))
const VARS = ['aMax', 'Ka', 'Ki', 'Kq']
const BOUNDS = {
  aMax: [78.5, 600.0],
  Ka: [0.0005, 0.05],
  Ki: [0.0, 0.05],
  Kq: [0.2, 6.0],
}
const ROUNDS = 10

/** Pooled intercept statistic at the installed gain set. */
function pooled() {
  setGncLaw('om')
  const misses = []
  for (const c of judged) {
    const r = evaluate({ ...X0 }, c, {}, {})
    if (Number.isFinite(r.miss)) misses.push(r.miss)
  }
  misses.sort((a, b) => a - b)
  const median = misses.length % 2
    ? misses[(misses.length - 1) / 2]
    : 0.5 * (misses[misses.length / 2 - 1] + misses[misses.length / 2])
  const p90 = misses[Math.floor(0.9 * (misses.length - 1))]
  return { misses: misses.length, median, p90, worst: misses[misses.length - 1] }
}

/** The record the controller observes: a real evaluation, rescored on the pooled statistic. */
function makeRecord(stats) {
  // the pooled statistic is handed to the evaluation so the seventh constraint, the
  // intercept gate, reflects the installed gain set
  const base = evaluate({ ...X0 }, CONDITIONS.find((c) => c.id === 'A-15km'), {}, { pooled: stats })
  return {
    ...base,
    J: 0.7 * stats.p90 + 0.3 * stats.median,
    miss: stats.median,
    feasible: stats.p90 < 5.0,
    pooled: stats,
  }
}

async function main() {
  const orchestrator = new Orchestrator({ arm: 'C', maxIterations: ROUNDS })
  orchestrator.resets()
  let gains = { ...GNC_OM }
  setGncParams(gains)
  const history = []
  let spent = 0

  for (let round = 1; round <= ROUNDS; round += 1) {
    const stats = pooled()
    const record = makeRecord(stats)
    orchestrator.observe(record)
    orchestrator.budgetSpent -= record.cost.l1   // observe() charged it; the runner charges
    const decision = orchestrator.decide()
    const entry = {
      round,
      gains: { ...gains },
      stats,
      decision: { action: decision.action, reason: decision.reason, target: decision.target },
    }

    if (decision.action === 'patch' || decision.action === 'escalate') {
      // one SLSQP step on the pooled objective, so the patch carries a searched gain set
      const f0 = record.J
      const df = VARS.map((key) => {
        const h = Math.max(Math.abs(gains[key]) * 0.05, 1e-6)
        const probe = { ...gains, [key]: Math.min(BOUNDS[key][1], gains[key] + h) }
        setGncParams(probe)
        const f1 = 0.7 * pooled().p90 + 0.3 * pooled().median
        setGncParams(gains)
        return (f1 - f0) / Math.max(probe[key] - gains[key], 1e-9)
      })
      const x0 = VARS.map((k) => gains[k])
      const step = await runEngine('optimization', {
        optimization: {
          x0,
          xl: VARS.map((k) => BOUNDS[k][0]),
          xu: VARS.map((k) => BOUNDS[k][1]),
          f0,
          df,
          g0: [],
          dg: [],
        },
      }, layout, { fresh: true })
      if (step.ok && Array.isArray(step.result?.xNew)) {
        const candidate = {}
        VARS.forEach((k, i) => { candidate[k] = step.result.xNew[i] })
        // accept the step only if it improves the pooled objective
        setGncParams(candidate)
        const trial = pooled()
        const trialJ = 0.7 * trial.p90 + 0.3 * trial.median
        if (trialJ < f0) {
          gains = candidate
          entry.accepted = true
          entry.trial = trial
        } else {
          setGncParams(gains)
          entry.accepted = false
          entry.trial = trial
        }
      }

      const candidatePatch = {
        id: `πG${round}`,
        constraint: decision.target ?? orchestrator.activeSet?.[0] ?? 'C2',
        production: 'retune-gnc',
        unit: 'gnc',
        label: 'retune the guidance and control on the condition pool',
        gnc: { ...gains },
      }
      const built = orchestrator.buildPatch(candidatePatch)
      if (built.ok) {
        const audit = orchestrator.auditRecord(built.patch)
        audit.verification = orchestrator.verify(audit)
        entry.auditSeq = audit.seq
        entry.patch = { production: built.patch.production, cost: built.patch.cost }
        entry.auditWrittenBeforeExecution = audit.completed === false
        orchestrator.applyPatch(built.patch)
        orchestrator.budgetSpent += built.patch.cost.total
        spent += built.patch.cost.total
        orchestrator.completeAudit(audit)
        entry.patchExecuted = true
        auditTrail.push(audit)
      } else {
        entry.patchRejected = built.reason
      }
    } else {
      // continue: the controller asked for another search round at the same gains
      entry.accepted = false
    }
    history.push(entry)
  }

  const final = pooled()
  const out = {
    generatedAt: new Date().toISOString(),
    arm: 'C',
    rounds: ROUNDS,
    start: { ...GNC_OM },
    finalGains: { ...gains },
    startStats: history[0].stats,
    finalStats: final,
    patchCost: spent,
    history,
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  console.log(`rounds ${ROUNDS}, patches applied ${history.filter((h) => h.patchExecuted).length}, spent ${spent} L1-eq`)
  console.log(`  median ${history[0].stats.median.toFixed(3)} -> ${final.median.toFixed(3)} m`)
  console.log(`  p90    ${history[0].stats.p90.toFixed(3)} -> ${final.p90.toFixed(3)} m`)
  console.log('  gains', VARS.map((k) => `${k}=${gains[k].toFixed(5)}`).join(' '))
  console.log('wrote', OUT)
}

const auditTrail = []
main()
