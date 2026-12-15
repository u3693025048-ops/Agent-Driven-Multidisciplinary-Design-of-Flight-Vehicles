/**
 * Campaign runner.
 *
 * Drives the observe → adjudicate → execute loop of the dual-state controller
 * over the 53 representative conditions, together with the six orchestration
 * policies of Section 4.2.3 and the fixed-workflow baseline of Section 4.3.
 */

import { evaluate, UNITS, UNIT_BY_ID, UNIT_ORDER } from './discipline.js'
import { Orchestrator, ARMS } from './controller.js'
import {
  X0, XSPEC, VAR_ORDER, CONDITIONS, ENVELOPE_EXCLUDED, CONTROL, atmosphere,
} from './params.js'

/** Choose the subset of conditions a campaign iterates over. */
export function selectConditions(selector) {
  if (selector === 'all' || selector === undefined) return CONDITIONS
  if (Array.isArray(selector)) {
    const ids = new Set(selector)
    return CONDITIONS.filter((c) => ids.has(c.id))
  }
  if (typeof selector === 'string') {
    const groups = new Set(selector.split(',').map((s) => s.trim().toUpperCase()))
    return CONDITIONS.filter((c) => groups.has(c.group))
  }
  return CONDITIONS
}

/** Penalised objective: feasibility first, then propellant mass. */
export function score(record) {
  return record.J + 60 * record.violation
}

/**
 * One search step over the eight design variables.
 *
 * A forward-difference gradient of the penalised objective is formed from one
 * evaluation per variable, a normalised descent direction is taken and a short
 * line search keeps the best point. This mirrors the component-level finite
 * differences of the reference implementation (Section 4.1).
 */
function searchStep(design, base, levels, condition, extra, evaluateOne) {
  const gradient = {}
  let norm = 0
  const evals = []
  for (const key of VAR_ORDER) {
    const spec = XSPEC[key]
    const probe = { ...design }
    probe[key] = Math.min(spec.hi, Math.max(spec.lo, design[key] + spec.step))
    if (probe[key] === design[key]) {
      gradient[key] = 0
      continue
    }
    const record = evaluateOne(probe, levels, condition, extra)
    evals.push(record)
    const d = (score(record) - score(base)) / (probe[key] - design[key])
    gradient[key] = Number.isFinite(d) ? d : 0
    norm += gradient[key] * gradient[key]
  }
  if (norm === 0) return { next: design, best: base, evals }
  norm = Math.sqrt(norm)

  let best = base
  let next = design
  for (const alpha of [1, 0.5, 0.25]) {
    const candidate = { ...design }
    for (const key of VAR_ORDER) {
      const spec = XSPEC[key]
      const span = spec.hi - spec.lo
      const move = -(gradient[key] / norm) * 0.05 * span * alpha
      candidate[key] = Math.min(spec.hi, Math.max(spec.lo, design[key] + move))
    }
    const record = evaluateOne(candidate, levels, condition, extra)
    evals.push(record)
    if (score(record) < score(best)) {
      best = record
      next = candidate
    }
  }
  return { next, best, evals }
}

/**
 * Run one orchestrated campaign.
 *
 * @param options.arm one of A–F
 * @param options.conditions condition selector (see selectConditions)
 * @param options.iterations hard cap on iterations
 * @param options.controller partial controller configuration
 * @param options.onProgress optional progress callback
 * @param options.writeAudit optional sink for audit records
 * @param options.design optional starting design vector
 */
export function runCampaign(options = {}) {
  const {
    arm = 'C',
    conditions = 'all',
    iterations = 30,
    controller: controllerConfig = {},
    onProgress,
    writeAudit,
    design: startDesign,
  } = options

  const pool = selectConditions(conditions)
  const orchestrator = new Orchestrator({
    ...controllerConfig,
    arm,
    maxIterations: iterations,
  })
  orchestrator.resets()
  let design = { ...(startDesign ?? X0) }
  const trajectory = []

  const extra = () => ({
    rigidTag: orchestrator.lagGeometry ? 'lag' : 'sync',
  })

  // Gating set of the campaign: a design step must not buy propellant at the
  // price of the nominal engagement or of the harsh corners, so every scored
  // point is judged on the current condition and on the three gating cases.
  const gateIds = ['A-15km', 'I-6.5-1.8', 'I-9.0-0.7']
  const gate = gateIds
    .map((id) => CONDITIONS.find((c) => c.id === id))
    .filter(Boolean)
  if (gate.length === 0) gate.push(CONDITIONS[0])

  /** Evaluate one design point under the controller's current registry view. */
  const evalSingle = (x, levels, condition) => {
    const record = evaluate(x, condition, levels, {})
    // One chain evaluation costs one L1-equivalent whatever the fidelity of the
    // units it invokes: the promotion itself is priced as a patch, C(π) = Cswitch
    // + Cmigrate + Crecompute of Eq. (7), and is charged once when the patch is
    // applied. The promoted artefact then stays in the cache, which is what the
    // warm start of Section 3.3.2 buys (Section 4.1).
    record.cost.l1 = 1
    if (orchestrator.lagGeometry) {
      // one-iteration hand-off lag of the resequenced geometry unit
      record.units.structure.mass *= 1.004
    }
    const guarded = orchestrator.guards.some((g) => g.unit === 'aero')
    if (guarded && record.units.aero.outside) {
      record.failed = true
      record.invalidated = true
      record.violation += 0.35
    }
    record.tag = extra().rigidTag
    return record
  }

  const evaluateOne = (x, levels, condition) => {
    const primary = evalSingle(x, levels, condition)
    let worst = primary
    let l1 = primary.cost.l1
    let ms = primary.cost.ms
    for (const probe of gate) {
      if (probe.id === primary.condition.id) continue
      const record = evalSingle(x, levels, probe)
      l1 += record.cost.l1
      ms += record.cost.ms
      if (record.violation > worst.violation) worst = record
    }
    if (worst === primary) return { ...primary, cost: { l1, ms } }
    return {
      ...worst,
      J: primary.J,
      miss: primary.miss,
      cost: { l1, ms },
    }
  }

  let base = evaluateOne(design, orchestrator.levels, pool[0], extra())
  orchestrator.observe(base)
  let decision = orchestrator.decide()

  let guard = 0
  let terminated = false
  while (guard < iterations && !terminated) {
    guard++
    const condition = pool[(guard - 1) % pool.length]

    // ---- adjudication and execution ----
    if (decision.action === 'patch') {
      const candidates = orchestrator.propose()
      let applied = null
      for (const candidate of candidates) {
        const built = orchestrator.buildPatch(candidate)
        if (!built.ok) {
          // This row cannot be executed here. Retire it so the same refusal is not re-proposed every
          // iteration, and offer the next admissible candidate instead.
          orchestrator.retire('P:' + candidate.constraint + ':' + candidate.unit)
          continue
        }
        const record = orchestrator.auditRecord(built.patch)
        const findings = orchestrator.verify(record)
        record.verification = findings
        // The decision is persisted as an immutable snapshot before execution,
        // so the log keeps the pre-execution state even after the patch runs.
        if (writeAudit) writeAudit(JSON.parse(JSON.stringify(record)))
        orchestrator.applyPatch(built.patch)
        orchestrator.budgetSpent += built.patch.cost.total
        if (orchestrator.arm === 'F') orchestrator.budgetSpent += 250
        orchestrator.completeAudit(record)
        applied = built.patch
        break
      }
      if (!applied && orchestrator.decision.action === 'patch') {
        orchestrator.decision = {
          ...orchestrator.decision,
          action: 'continue',
          reason: 'no admissible production left',
        }
      }
    } else if (decision.action === 'escalate') {
      const target = orchestrator.decision.target ?? 'aero'
      const unit = UNIT_BY_ID[target] ? target : 'aero'
      const candidate = {
        id: `πE${orchestrator.patches + 1}`,
        constraint: target,
        production: 'escalate-local',
        unit,
        level: 'L2',
        label: `promote ${unit} to L2`,
      }
      const built = orchestrator.buildPatch(candidate)
      if (built.ok) {
        const record = orchestrator.auditRecord(built.patch)
        record.verification = orchestrator.verify(record)
        if (writeAudit) writeAudit(JSON.parse(JSON.stringify(record)))
        orchestrator.applyPatch(built.patch)
        orchestrator.budgetSpent += built.patch.cost.total
        if (orchestrator.arm === 'F') orchestrator.budgetSpent += 250
        orchestrator.completeAudit(record)
      } else {
        orchestrator.retire('E:' + target)
        orchestrator.decision = {
          ...orchestrator.decision,
          action: 'continue',
          reason: `escalation rejected (${built.reason}); ${target} retired`,
        }
      }
    }

    // ---- one search step under the (possibly patched) registry view ----
    const step = searchStep(design, base, orchestrator.levels, condition, extra(), evaluateOne)
    for (const record of step.evals) {
      orchestrator.budgetSpent += record.cost.l1
      if (orchestrator.arm === 'F') orchestrator.budgetSpent += 8
    }
    if (orchestrator.arm === 'F' && decision.action !== 'continue') {
      // regeneration discards the warm start: charge the full chain again
      orchestrator.budgetSpent += 9 * 4
    }
    design = step.next
    base = step.best
    orchestrator.observe(base)
    decision = orchestrator.decide()

    trajectory.push({
      i: guard,
      condition: condition.id,
      pd: orchestrator.pd,
      pz: orchestrator.pz,
      action: decision.action,
      J: base.J,
      violation: base.violation,
      miss: base.miss,
      budget: orchestrator.budgetRemaining,
      sigma: orchestrator.sigma,
      patches: orchestrator.patches,
    })
    if (onProgress) {
      onProgress({
        iteration: guard,
        total: iterations,
        action: decision.action,
        pd: orchestrator.pd,
        pz: orchestrator.pz,
        J: base.J,
        budget: orchestrator.budgetRemaining,
      })
    }
    if (decision.action === 'terminate') terminated = true
    if (orchestrator.budgetRemaining <= 0) terminated = true
  }

  const finalDesign = design
  const summary = summarize(orchestrator, finalDesign)
  return {
    arm,
    armName: ARMS[arm]?.name ?? arm,
    iterations: guard,
    design: finalDesign,
    summary,
    trajectory,
    audit: orchestrator.audit,
    controller: orchestrator,
  }
}

/**
 * Evaluate the final design over the full condition set and report the
 * condition-level quantities of Table 6 and Table 8.
 */
export function summarize(orchestrator, design) {
  const levels = orchestrator.levels
  const rows = []
  for (const condition of CONDITIONS) {
    const record = evaluate(design, condition, levels, {})
    const excluded = ENVELOPE_EXCLUDED.includes(condition.id)
    rows.push({
      id: condition.id,
      group: condition.group,
      excluded,
      miss: record.miss,
      cep: record.cep,
      violation: record.violation,
      feasible: record.feasible,
      maxNz: record.units.trajectory.maxNz,
      maxQ: record.units.trajectory.maxQ,
      maxMach: record.units.trajectory.maxMach,
      saturation: record.units.trajectory.saturationFraction,
      g: Object.fromEntries(record.constraints.map((c) => [c.id, c.g])),
      phiD: Object.fromEntries(record.constraints.map((c) => [c.id, c.phiD])),
      phiZ: Object.fromEntries(record.constraints.map((c) => [c.id, c.phiZ])),
      outside: record.units.aero.outside,
      outsideGeometry: record.units.aero.outsideGeometry,
      peakIncidence: record.units.trajectory.peakIncidence,
      flightTime: record.units.trajectory.flightTime,
      cost: record.cost.l1,
    })
  }
  const judged = rows.filter((r) => !r.excluded)
  const passed = judged.filter((r) => r.feasible)
  const misses = judged.map((r) => r.miss).sort((a, b) => a - b)
  const median = misses.length === 0
    ? 0
    : misses.length % 2 === 1
      ? misses[(misses.length - 1) / 2]
      : (misses[misses.length / 2 - 1] + misses[misses.length / 2]) / 2

  const groups = {}
  for (const row of rows) {
    groups[row.group] = groups[row.group] ?? { n: 0, judged: 0, pass: 0, misses: [] }
    groups[row.group].n++
    if (!row.excluded) {
      groups[row.group].judged++
      if (row.feasible) groups[row.group].pass++
      groups[row.group].misses.push(row.miss)
    }
  }

  const outsideJudged = judged.filter((r) => r.outside)
  const promotedUnits = new Set()
  for (const record of orchestrator.audit) {
    for (const id of record.patch?.V ?? []) {
      if (record.patch?.level === 'L2') promotedUnits.add(id)
    }
  }

  return {
    passRate: judged.length ? passed.length / judged.length : 0,
    evaluated: judged.length,
    passed: passed.length,
    medianMiss: median,
    medianMissAccepted: (() => {
      const m = passed.map((r) => r.miss).sort((a, b) => a - b)
      if (!m.length) return 0
      return m.length % 2 ? m[(m.length - 1) / 2] : (m[m.length / 2 - 1] + m[m.length / 2]) / 2
    })(),
    p90Miss: misses.length ? misses[Math.min(misses.length - 1, Math.floor(0.9 * misses.length))] : 0,
    maxMiss: misses.length ? misses[misses.length - 1] : 0,
    peakSaturation: Math.max(...judged.map((r) => r.saturation)),
    peakQ: Math.max(...judged.map((r) => r.maxQ)),
    peakNz: Math.max(...judged.map((r) => r.maxNz)),
    outsideEvaluations: outsideJudged.length,
    outsideFraction: judged.length ? outsideJudged.length / judged.length : 0,
    l2Calls: orchestrator.l2Calls,
    l2Promotions: orchestrator.audit.filter((r) => r.patch?.level === 'L2').length,
    promotedUnits: [...promotedUnits],
    reconfigurations: orchestrator.patches,
    invalidEvaluations: outsideJudged.length,
    budget: orchestrator.budgetSpent,
    budgetRemaining: orchestrator.budgetRemaining,
    rows,
    groups,
  }
}

export { atmosphere, UNITS, UNIT_ORDER }
