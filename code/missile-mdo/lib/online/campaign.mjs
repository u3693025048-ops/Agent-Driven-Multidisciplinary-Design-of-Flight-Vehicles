/**
 * The online orchestration campaign, runnable inside the Host.
 *
 * It takes the orchestrator it is given (in the plugin that is the resident
 * instance, so the panel observes the same campaign), compiles the executable graph
 * from the topology descriptor, searches the eight design variables at the table
 * fidelity, and lets the controller patch the graph — promoting a case to its solver
 * implementation, inserting a validity gate, re-sequencing two units — while the
 * search runs.
 */
import { evaluate } from '../discipline.js'
import {
  CONDITIONS, ENVELOPE_EXCLUDED, X0, XSPEC, VAR_ORDER,
} from '../params.js'
import { defaultTopology, evaluateGraph, compileTopology } from './evaluate.mjs'

const score = (record) => (Number.isFinite(record.J) ? record.J + 60 * record.violation : 1e6)

/**
 * @param options.orchestrator  the controller instance to drive (the resident one)
 * @param options.layout        resolved engine layout, for the solver-backed nodes
 * @param options.steps         search steps (default 24)
 * @param options.solverBudget  maximum solver-backed executions (default 3)
 * @param options.writeAudit    sink for the pre-execution audit record
 * @param options.onProgress    progress callback
 * @param options.signal        optional abort signal
 */
export async function runOnlineCampaign(options = {}) {
  const {
    orchestrator: orch,
    layout,
    steps = 24,
    solverBudget = 3,
    writeAudit,
    onProgress,
  } = options

  let topo = defaultTopology()
  const cache = new Map()
  let design = { ...(options.startDesign ?? X0) }
  const pool = CONDITIONS
  const log = []
  const patches = []
  let solverUsed = 0
  let last = null

  const evalAt = async (x, condition, forceTable = false) => {
    const t = forceTable ? { ...topo, cases: {} } : topo
    const rec = await evaluateGraph({ x, condition, topo: t, cache, layout })
    // a solver-backed run is paid for by the patch that promoted it (C(π) carries the
    // recompute term); charging it here as well double-counted the promotion and let
    // the campaign overspend its own ceiling
    if (!((rec.solverCalls ?? 0) > 0)) orch.budgetSpent += rec.cost.l1
    return rec
  }

  /** One adjudication: propose, admit, apply to the descriptor, write the record. */
  const adjudicate = async (condition, record, decision) => {
    if (decision.action !== 'patch' && decision.action !== 'escalate') return null
    for (const candidate of orch.propose()) {
      const built = orch.buildPatch(candidate)
      if (!built.ok) continue
      // a patch the campaign cannot pay for is not admissible: without this check the
      // controller overspent its own ceiling by four times at the 210 L1-eq bound
      if (built.patch.cost.total > orch.budgetRemaining) continue
      const audit = orch.auditRecord(built.patch)
      audit.verification = orch.verify(audit)
      if (writeAudit) writeAudit(JSON.parse(JSON.stringify(audit)))
      orch.applyPatch(built.patch)
      const next = orch.patchTopology(topo, built.patch, condition.id)
      if (!compileTopology(next, condition.id).length) continue
      topo = next
      orch.completeAudit(audit)
      const after = await evalAt(design, condition)
      patches.push({
        step: log.length + 1,
        condition: condition.id,
        constraint: candidate.constraint,
        production: candidate.production,
        unit: candidate.unit,
        label: candidate.label,
        cost: built.patch.cost.total,
        missBefore: record.miss,
        missAfter: after.miss,
        solverCalls: after.solverCalls ?? 0,
      })
      if ((after.solverCalls ?? 0) > 0) solverUsed += after.solverCalls
      return after
    }
    return null
  }

  let base = await evalAt(design, pool[0])
  last = base
  orch.observe(base)
  let decision = orch.decide()

  let guard = 0
  while (guard < steps && orch.budgetRemaining > 0) {
    const condition = pool[guard % pool.length]
    guard++

    // adjudicate before the step, so the step runs under the patched topology
    if ((decision.action === 'patch' || decision.action === 'escalate') && solverUsed < solverBudget) {
      const after = await adjudicate(condition, base, decision)
      if (after) {
        base = after
        last = after
        orch.observe(base)
      }
    }

    // one search step: the probes always run at the table fidelity
    const gradient = {}
    let norm = 0
    for (const key of VAR_ORDER) {
      const spec = XSPEC[key]
      const probeX = { ...design }
      probeX[key] = Math.min(spec.hi, Math.max(spec.lo, design[key] + spec.step))
      if (probeX[key] === design[key]) { gradient[key] = 0; continue }
      const rec = await evalAt(probeX, condition, true)
      const d = (score(rec) - score(base)) / (probeX[key] - design[key])
      gradient[key] = Number.isFinite(d) ? d : 0
      norm += d * d
    }
    if (norm > 0) {
      norm = Math.sqrt(norm)
      let best = base
      let next = design
      for (const alpha of [1, 0.5, 0.25]) {
        const cand = { ...design }
        for (const key of VAR_ORDER) {
          const span = XSPEC[key].hi - XSPEC[key].lo
          cand[key] = Math.min(XSPEC[key].hi, Math.max(XSPEC[key].lo,
            design[key] - (gradient[key] / norm) * 0.05 * span * alpha))
        }
        const rec = await evalAt(cand, condition, true)
        if (score(rec) < score(best)) { best = rec; next = cand }
      }
      if (best !== base) {
        design = next
        base = best
      }
    }
    base = await evalAt(design, condition)
    last = base
    orch.observe(base)
    decision = orch.decide()

    log.push({
      step: guard,
      condition: condition.id,
      action: decision.action,
      pd: orch.pd,
      pz: orch.pz,
      J: base.J,
      miss: base.miss,
      violation: base.violation,
      budget: orch.budgetRemaining,
    })
    if (onProgress) {
      onProgress({
        i: guard, total: steps, action: decision.action,
        pd: orch.pd, pz: orch.pz, miss: base.miss, budget: orch.budgetRemaining,
      })
    }
    if (decision.action === 'terminate') break
  }

  // the held-out evaluation of the design the campaign reached
  const rows = []
  for (const c of CONDITIONS) {
    const rec = await evaluateGraph({ x: design, condition: c, topo, cache, layout })
    rows.push({
      id: c.id,
      group: c.group,
      excluded: ENVELOPE_EXCLUDED.includes(c.id),
      miss: rec.miss,
      feasible: rec.feasible,
      ok: rec.ok,
      cost: rec.cost.l1,
    })
  }
  const judged = rows.filter((r) => !r.excluded)
  const pass = judged.filter((r) => r.feasible).length
  const misses = judged.map((r) => r.miss).filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  const median = misses.length
    ? (misses.length % 2 ? misses[(misses.length - 1) / 2]
      : 0.5 * (misses[misses.length / 2 - 1] + misses[misses.length / 2]))
    : NaN

  return {
    steps: guard,
    design,
    judged: judged.length,
    passed: pass,
    passRate: judged.length ? pass / judged.length : 0,
    medianMiss: median,
    costL1: orch.budgetSpent,
    budgetRemaining: orch.budgetRemaining,
    solverExecutions: solverUsed,
    reconfigurations: orch.patches,
    auditRecords: orch.audit.length,
    topology: {
      levels: { ...topo.levels },
      checks: { ...topo.checks },
      cases: { ...topo.cases },
      resequenced: topo.resequenced,
    },
    patches,
    log,
    rows,
    lastRecord: last,
  }
}

export { evaluate }
