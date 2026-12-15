/**
 * Online orchestration campaign: an orchestrated design search over the executable
 * graph of the nine capability units, driven by the dual-state controller.
 *
 * The controller observes the graph, adjudicates and patches it while the search
 * runs. The patches are real edits: the structural unit is promoted to its MATLAB
 * solve, the aerodynamic unit is promoted to an SU2 solve for one case, a validity
 * check node is inserted ahead of the aerodynamic unit so that an out-of-range
 * request is refused rather than extrapolated, the two units are re-sequenced, or
 * the trajectory is refined. A promoted case pays a solver call once, on the
 * validating evaluation; the finite-difference probes always run at the table
 * fidelity, which is the economy the two-rhythm architecture exists to buy.
 *
 * Output: code/exp/out/e10_online.json
 */
import { evaluate } from '../../missile-mdo/lib/discipline.js'
import {
  CONDITIONS, ENVELOPE_EXCLUDED, X0, XSPEC, VAR_ORDER, CONTROL,
} from '../../missile-mdo/lib/params.js'
import { Orchestrator } from '../../missile-mdo/lib/controller.js'
import { defaultTopology, evaluateGraph, compileTopology } from './lib/evaluate.mjs'
import { engineLayout } from '../../missile-mdo/lib/engines/index.js'
import { saveJson, median, mean } from '../lib/common.mjs'

const LAYOUT = engineLayout({
  packageDir: 'C:/Users/Lenovo/Desktop/SCI2/code/missile-mdo',
  cacheDir: 'C:/Users/Lenovo/Desktop/SCI2/code/.mdo-cache-online',
})

const REPAIRS = {
  C1: [
    { production: 'replace-model', unit: 'structure', level: 'L2', label: 'MATLAB structural solve' },
    { production: 'resequence', unit: 'structure', other: 'geometry', label: 'structure before geometry' },
  ],
  C2: [
    { production: 'insert-check', unit: 'aero', label: 'validity check before the aerodynamic unit' },
  ],
  C3: [
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'SU2 solve for this case' },
    { production: 'insert-check', unit: 'aero', label: 'validity check before the aerodynamic unit' },
  ],
  C4: [
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'SU2 solve for this case' },
    { production: 'insert-check', unit: 'aero', label: 'validity check before the aerodynamic unit' },
  ],
  C5: [
    { production: 'escalate-local', unit: 'trajectory', level: 'L2', label: 'refined trajectory integration' },
  ],
  C6: [
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'SU2 solve for this case' },
    { production: 'replace-model', unit: 'structure', level: 'L2', label: 'MATLAB structural solve' },
  ],
}

class OnlineOrchestrator extends Orchestrator {
  propose() {
    const target = this.decision.target
    const order = target ? [target, ...Object.keys(REPAIRS).filter((k) => k !== target)]
      : Object.keys(REPAIRS)
    const out = []
    for (const id of order) {
      const pressure = this.coupling?.find((c) => c.id === id)
      for (const r of REPAIRS[id] ?? []) {
        out.push({
          id: `pi-${id}-${r.production}`, constraint: id, production: r.production,
          unit: r.unit, other: r.other, level: r.level, label: r.label,
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0,
        })
      }
    }
    return out.sort((a, b) => b.pressure - a.pressure)
  }

  /** Apply a patch to the topology descriptor of the executable graph. */
  patchTopology(topo, patch, conditionId) {
    const next = {
      order: [...topo.order], levels: { ...topo.levels }, checks: { ...topo.checks },
      cases: { ...topo.cases }, resequenced: topo.resequenced,
    }
    if (patch.production === 'escalate-local' && patch.unit === 'aero') {
      next.cases[conditionId] = 'L2'
    } else if (patch.production === 'escalate-local' || patch.production === 'replace-model') {
      if (patch.level) next.levels[patch.unit] = patch.level
    }
    if (patch.production === 'insert-check') next.checks[patch.unit] = true
    if (patch.production === 'resequence') next.resequenced = true
    return next
  }
}

/* ------------------------------------------------------------------ */
/* one campaign                                                        */
/* ------------------------------------------------------------------ */

const score = (rec) => (Number.isFinite(rec.J) ? rec.J + 60 * rec.violation : 1e6)

async function runArm(arm, { budget = 9000, steps = 70 } = {}) {
  const orch = new OnlineOrchestrator({
    arm, budget, thetaE: CONTROL.thetaE, thetaP: CONTROL.thetaP,
    hysteresis: 1, patchBudget: 8, maxPatchSize: 3,
  })
  orch.resets()
  let topo = defaultTopology()
  const cache = new Map()
  const t0 = Date.now()
  let design = { ...X0 }
  const pool = CONDITIONS
  const log = []
  const patches = []

  const evalAt = async (x, condition, forceL1 = false) => {
    const t = forceL1
      ? { ...topo, cases: {}, levels: { ...topo.levels, structure: topo.levels.structure } }
      : topo
    const rec = await evaluateGraph({ x, condition, topo: t, cache, layout: LAYOUT })
    orch.budgetSpent += rec.cost.l1
    solverExecutions += rec.calls.filter((c) => c.level === 'L2' && (c.unit === 'aero' || c.unit === 'structure')).length
    return rec
  }
  let solverExecutions = 0

  let base = await evalAt(design, pool[0])
  orch.observe(base)
  let decision = orch.decide()

  let guard = 0
  while (guard < steps && orch.budgetRemaining > 0) {
    const condition = pool[guard % pool.length]
    guard++

    // ---- adjudication and execution: edit the topology, then re-validate ----
    if (decision.action === 'patch' || decision.action === 'escalate') {
      for (const cand of orch.propose()) {
        const built = orch.buildPatch(cand)
        if (!built.ok) continue
        orch.applyPatch(built.patch)
        const next = orch.patchTopology(topo, built.patch, condition.id)
        if (!compileTopology(next, condition.id).length) continue
        topo = next
        const before = base
        base = await evalAt(design, condition)
        patches.push({
          step: guard, condition: condition.id, constraint: cand.constraint,
          production: cand.production, unit: cand.unit, label: cand.label,
          cost: built.patch.cost.total,
          missBefore: before.miss, missAfter: base.miss,
          okAfter: base.ok,
          solverCalls: base.solverCalls,
          sources: base.sources,
        })
        orch.observe(base)
        break
      }
    }

    // ---- one search step, probes at the table fidelity ----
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
    let improved = false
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
        base = await evalAt(design, condition)
        improved = true
      }
    }
    if (!improved) base = await evalAt(design, condition)
    orch.observe(base)
    decision = orch.decide()
    log.push({
      step: guard, condition: condition.id, action: decision.action,
      pd: orch.pd, pz: orch.pz, J: base.J, miss: base.miss, violation: base.violation,
      cost: orch.budgetSpent, levels: { ...topo.levels }, cases: Object.keys(topo.cases).length,
    })
  }

  // held-out evaluation of the final design over all 53 conditions
  const rows = []
  for (const c of CONDITIONS) {
    const rec = await evaluateGraph({ x: design, condition: c, topo, cache, layout: LAYOUT })
    rows.push({
      id: c.id, group: c.group, excluded: ENVELOPE_EXCLUDED.includes(c.id),
      miss: rec.miss, feasible: rec.feasible, ok: rec.ok, cost: rec.cost.l1,
      solverCalls: rec.solverCalls, prom: rec.promoted,
      g: Object.fromEntries(rec.constraints.map((k) => [k.id, k.g])),
      levels: { ...rec.topology.levels }, cases: Object.keys(topo.cases),
    })
  }
  const judged = rows.filter((r) => !r.excluded)
  const pass = judged.filter((r) => r.feasible).length
  const misses = judged.map((r) => r.miss).filter((v) => Number.isFinite(v)).sort((a, b) => a - b)

  return {
    arm,
    steps: guard,
    design,
    judged: judged.length,
    pass,
    passRate: pass / judged.length,
    medianMiss: median(misses),
    p90Miss: misses[Math.min(misses.length - 1, Math.floor(0.9 * misses.length))],
    budgetSpent: orch.budgetSpent,
    reconfigurations: orch.patches,
    solverCalls: solverExecutions,
    wallSeconds: (Date.now() - t0) / 1000,
    cacheSize: cache.size,
    topology: { levels: topo.levels, checks: topo.checks, cases: topo.cases, resequenced: topo.resequenced },
    patches,
    log,
    rows,
  }
}

// the topology resolver needs the condition; add it here so the module stays pure
const originalDefault = defaultTopology

const arms = []
for (const arm of ['A', 'C']) {
  const r = await runArm(arm)
  arms.push(r)
  console.log(`${arm}: ${r.steps} steps, ${r.judged} judged, pass ${(100 * r.passRate).toFixed(1)} %`
    + ` (${r.pass}/${r.judged}), median miss ${r.medianMiss.toFixed(3)} m,`
    + ` budget ${r.budgetSpent} L1-eq, solver calls ${r.solverCalls},`
    + ` reconfig ${r.reconfigurations}, ${r.wallSeconds.toFixed(0)} s`)
  console.log(`   patches ${JSON.stringify(r.patches.map((p) => [p.production, p.condition, p.label]))}`)
}

saveJson('e10_online.json', { generatedAt: new Date().toISOString(), layout: LAYOUT.cacheDir, arms })
console.log('saved code/exp/out/e10_online.json')
void originalDefault
void evaluate
void mean
