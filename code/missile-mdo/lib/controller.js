/**
 * Dual-state dynamic orchestration controller.
 *
 * Implements Section 3.3 of the dual-state orchestration manuscript:
 *   - design state  d = (x, g, m, J)                Eq. (1)
 *   - process state z = (Br, σ, ρ, ν, τ)            Eq. (2)
 *   - coupling map  Φ : k → (φdk, φzk)              Eq. (3)
 *   - pressures     pd = max_k wk φdk, pz = max_k wk φzk   Eq. (4)
 *   - criterion     escalate / patch / continue     Eq. (5)
 *   - patch         π = (Vπ, Eπ+, Eπ−, σπ)           Eq. (6)
 *   - cost          C(π) = Cswitch + Cmigrate + Crecompute  Eq. (7)
 *   - admissibility  |Vπ| ≤ 3 and the closure must not reach the protected driver
 */

import fs from 'node:fs'
import cp from 'node:child_process'
import { UNITS, UNIT_BY_ID, UNIT_ORDER, setGncParams, GNC_OM, GNC_RETUNED } from './discipline.js'
import { CONTROL, REQUIREMENTS, X0 } from './params.js'

/* ------------------------------------------------------------------ */
/* topology                                                            */
/* ------------------------------------------------------------------ */

/** The nine flow relations of the workflow graph (Figure 7). */
export const RELATIONS = Object.freeze([
  { id: 'r1', from: 'design', to: 'structure', label: 'x, h, α', detail: 'layout spec', kind: 'flow' },
  { id: 'r2', from: 'structure', to: 'geometry', label: 'mass, CG', detail: 'attach geometry', kind: 'flow' },
  { id: 'r3', from: 'geometry', to: 'mesh', label: 'surface', detail: 'STEP surface geometry', kind: 'flow' },
  { id: 'r4', from: 'mesh', to: 'aero', label: 'aero coef.', detail: 'volume mesh (.msh)', kind: 'flow' },
  { id: 'r5', from: 'aero', to: 'propulsion', label: 'drag', detail: 'aero coefficients', kind: 'flow' },
  { id: 'r6', from: 'propulsion', to: 'trajectory', label: 'thrust', detail: 'thrust, mass flow', kind: 'flow' },
  { id: 'r7', from: 'trajectory', to: 'gnc', label: 'states', detail: 'state vector (r, V, θ)', kind: 'flow' },
  { id: 'r8', from: 'gnc', to: 'optimization', label: 'miss, margin', detail: 'miss distance, control margin', kind: 'flow' },
  { id: 'r9', from: 'optimization', to: 'design', label: 'x*, h*, α*', detail: 'updated design vector', kind: 'loop' },
  { id: 'rs1', from: 'structure', to: 'aero', label: 'aero loads ⇄', detail: 'structural mass', kind: 'loop' },
  { id: 'rs2', from: 'structure', to: 'gnc', label: 'servo ⇄', detail: 'transmission torque', kind: 'loop' },
])

/* ------------------------------------------------------------------ */
/* skill grammar                                                       */
/* ------------------------------------------------------------------ */

/** Campaign level (L3): the templates the grammar admits. */
export const TEMPLATES = Object.freeze({
  S: { id: 'S', name: 'sequential gate', description: 'one path, gated by the binding constraint' },
  P: { id: 'P', name: 'parallel screen', description: 'independent units screened at low fidelity first' },
  L: { id: 'L', name: 'coupled loop', description: 'residual exchange between structure, aero and control' },
})

/** Five patch productions with declared preconditions and cost classes. */
export const PRODUCTIONS = Object.freeze([
  {
    id: 'insert-check', touches: 0, cost: 'constant',
    label: 'insert validity check between two units',
    targets: ['aero', 'trajectory', 'gnc'],
  },
  {
    id: 'replace-model', touches: 1, cost: 'one model',
    label: 'substitute an implementation with the same port signature',
    targets: ['structure', 'aero', 'gnc', 'propulsion'],
  },
  {
    id: 'resequence', touches: 2, cost: 'no model',
    label: 'reorder two units not joined by a dependency edge',
    targets: ['structure', 'geometry', 'aero', 'gnc'],
  },
  {
    id: 'split-sample', touches: 1, cost: 'partial recomputation',
    label: 'divide the dispersion sample between two fidelity levels',
    targets: ['trajectory'],
  },
  {
    id: 'escalate-local', touches: 1, cost: 'one model',
    label: 'promote one case to the high-fidelity level',
    targets: ['structure', 'aero', 'trajectory', 'gnc'],
  },
  {
    id: 'revise-model', touches: 1, cost: 'one rebuild',
    label: 'revise the definition inside a unit and rebuild it with that unit tool',
    targets: ['aero', 'structure', 'gnc', 'propulsion'],
  },
  {
    id: 'retune-gnc', touches: 1, cost: 'one model',
    label: 'retune the guidance and control parameters on the condition pool',
    targets: ['gnc'],
  },
])

/** The candidate repair a controller proposes for one constraint. */
const REPAIR_TABLE = {
  C1: [
    { production: 'replace-model', unit: 'structure', level: 'L2', label: 'FE modal solve for f₁' },
    { production: 'resequence', unit: 'gnc', other: 'structure', label: 're-order control synthesis after structure' },
  ],
  C2: [
    { production: 'revise-model', unit: 'gnc', label: 'restore the actuator time constant and rebuild the control unit' },
    { production: 'insert-check', unit: 'gnc', label: 'dead-band monitor before the control loop' },
    { production: 'retune-gnc', unit: 'gnc', label: 'retune the guidance and control on the pool' },
    { production: 'replace-model', unit: 'gnc', level: 'L2', label: 'nonlinear limit-cycle solve' },
  ],
  C3: [
    { production: 'replace-model', unit: 'gnc', level: 'L2', label: 'trim model with thrust moment' },
    { production: 'retune-gnc', unit: 'gnc', label: 'retune the guidance and control on the pool' },
    { production: 'insert-check', unit: 'trajectory', label: 'trim authority check at the gated case' },
  ],
  C4: [
    { production: 'replace-model', unit: 'aero', level: 'L2', label: 'replace fin-effectiveness model' },
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'promote the pitching-moment table' },
  ],
  C5: [
    { production: 'resequence', unit: 'gnc', other: 'trajectory', label: 're-order guidance after trajectory' },
    { production: 'escalate-local', unit: 'gnc', level: 'L2', label: 'promote the loop synthesis' },
  ],
  C6: [
    { production: 'insert-check', unit: 'trajectory', label: 'asymmetric-thrust monitor' },
    { production: 'escalate-local', unit: 'trajectory', level: 'L2', label: 'promote the 6-DOF integration' },
  ],
  C8: [
    { production: 'revise-model', unit: 'aero', label: 'restore the lateral fin term and rebuild' },
    { production: 'replace-model', unit: 'aero', level: 'L2', label: 'swap in the lateral-authority model' },
  ],
  C9: [
    { production: 'revise-model', unit: 'gnc', label: 'correct the channel map and rebuild the control unit' },
  ],
  C7: [
    { production: 'retune-gnc', unit: 'gnc', label: 'retune the guidance and control on the pool' },
  ],
}

/* ------------------------------------------------------------------ */
/* the controller                                                      */
/* ------------------------------------------------------------------ */

/** Arm definitions of Section 4.2.3. */
export const ARMS = Object.freeze({
  A: { id: 'A', name: 'fixed workflow', description: 'no reconfiguration, fixed fidelity' },
  B: { id: 'B', name: 'static orchestration', description: 'fidelity promotion allowed, topology fixed' },
  C: { id: 'C', name: 'dual-state controller', description: 'full criterion, arbitration and audit' },
  D: { id: 'D', name: 'scalar indicator', description: 'one aggregated indicator, fixed threshold' },
  E: { id: 'E', name: 'rule engine', description: 'per-margin thresholds, no weighting or audit' },
  F: { id: 'F', name: 'full regeneration', description: 'same decisions, executed by regeneration' },
})

/** Default controller configuration; every value is overridable through Config. */
export const DEFAULT_CONFIG = Object.freeze({
  arm: 'C',
  thetaE: CONTROL.thetaE,
  thetaP: CONTROL.thetaP,
  hysteresis: CONTROL.hysteresis,
  patchBudget: CONTROL.patchBudget,
  maxPatchSize: CONTROL.maxPatchSize,
  budget: 8000,
  maxIterations: 40,
  template: 'L',
  auditPath: 'mdo-audit.jsonl',
  conditions: 'all',
})

let patchSeq = 0

/**
 * The resident orchestration controller: the only component that decides.
 * Capability units compute; the controller observes the two states, adjudicates
 * and records its decision before anything is executed.
 */
export class Orchestrator {
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config }
    this.arm = ARMS[this.config.arm] ? this.config.arm : 'C'
    this.resets()
  }

  /** Return to the initial campaign state. */
  resets() {
    this.template = this.config.template
    this.levels = Object.fromEntries(UNIT_ORDER.map((id) => [id, UNIT_BY_ID[id].level]))
    // A campaign may start from a different fidelity map than the registry default; that is the one
    // orchestration input a benchmark can vary without touching the units themselves.
    Object.assign(this.levels, this.config.levels ?? {})
    // Pairs the runtime has already refused: an escalation that was not admissible, or a repair row that
    // was applied and re-proposed. Retiring them is what stops the criterion from spending every iteration
    // on the same refused action.
    this.retired = new Set()
    this.guards = []
    this.lagGeometry = false
    this.design = { ...X0 }
    this.iteration = 0
    this.budgetSpent = 0
    this.budgetTotal = this.config.budget
    this.patches = 0
    this.hysteresisLeft = 0
    this.sincePatch = 0
    this.stalled = 0
    this.rho = 0
    this.prevJ = null
    this.designState = null
    this.processState = null
    this.coupling = null
    this.decision = { action: 'continue', pd: 0, pz: 0, reason: 'campaign not started' }
    this.audit = []
    this.lastRecord = null
    this.history = []
    this.invalidEvaluations = 0
    this.l2Calls = 0
    this.moduleStatus = Object.fromEntries(UNIT_ORDER.map((id) => [id, 'ready']))
    this.moduleStats = Object.fromEntries(UNIT_ORDER.map((id) => [id, { runs: 0, ms: 0 }]))
  }

  /** Remaining budget in L1-equivalents. */
  get budgetRemaining() {
    return Math.max(0, this.budgetTotal - this.budgetSpent)
  }

  /** Current fidelity level of the campaign (σ), over the online units. */
  get sigma() {
    const online = UNIT_ORDER.filter((id) => id !== 'mesh')
    const rank = (level) => (level === 'L2' ? 3 : level === 'L1' ? 2 : 1)
    let best = 1
    for (const id of online) best = Math.max(best, rank(this.levels[id]))
    return best === 3 ? 'L2' : best === 2 ? 'L1' : 'L0'
  }

  /* -------------------------------------------------------------- */
  /* observation                                                    */
  /* -------------------------------------------------------------- */

  /**
   * Observe one evaluation and update both states.
   * @param record a record produced by `evaluate()`
   * @returns the updated controller state
   */
  observe(record) {
    this.lastRecord = record
    this.iteration++
    this.budgetSpent += record.cost.l1
    if (record.promoted.length > 0) this.l2Calls++

    const binding = record.constraints.filter((c) => c.binding)
    const active = binding.length > 0 ? binding : record.constraints

    // Pressures of Eq. (4) aggregate over every constraint of the coupling map;
    // the active set only decides which repair is proposed first.
    let pd = 0
    let pz = 0
    let pdAt = null
    let pzAt = null
    for (const c of record.constraints) {
      const wd = c.weight * c.phiD
      const wz = c.weight * c.phiZ
      if (wd > pd) { pd = wd; pdAt = c.id }
      if (wz > pz) { pz = wz; pzAt = c.id }
    }
    this.activeSet = active.map((c) => c.id)
    this.designState = {
      x: record.design,
      g: Object.fromEntries(record.constraints.map((c) => [c.id, c.g])),
      m: Object.fromEntries(record.constraints.map((c) => [c.id, c.margin])),
      J: record.J,
      miss: record.miss,
      feasible: record.feasible,
    }
    this.rho = this.prevJ === null
      ? 1
      : Math.abs((record.J - this.prevJ) / Math.max(1e-9, this.prevJ))
    if (this.rho < 0.002) this.stalled++
    else this.stalled = 0
    this.prevJ = record.J
    this.processState = {
      Br: this.budgetRemaining,
      sigma: this.sigma,
      rho: this.rho,
      nu: this.stalled,
      tau: this.sincePatch,
    }
    this.coupling = record.constraints.map((c) => ({
      id: c.id, weight: c.weight, phiD: c.phiD, phiZ: c.phiZ,
      pd: c.weight * c.phiD, pz: c.weight * c.phiZ,
    }))
    this.pd = pd
    this.pz = pz
    this.pdAt = pdAt
    this.pzAt = pzAt
    this.sincePatch++

    for (const id of UNIT_ORDER) {
      this.moduleStats[id].runs++
      this.moduleStats[id].ms = record.cost.ms / UNIT_ORDER.length
    }
    return this
  }

  /* -------------------------------------------------------------- */
  /* adjudication                                                   */
  /* -------------------------------------------------------------- */

  /**
   * The three-way criterion of Eq. (5) with hysteresis and a patch budget.
   * @returns {{ action: string, pd: number, pz: number, reason: string, target?: string }}
   */
  decide() {
    const { thetaE, thetaP } = this.config
    const pd = this.pd ?? 0
    const pz = this.pz ?? 0

    const exhausted = this.budgetRemaining <= 0
    if (exhausted) {
      this.decision = { action: 'terminate', pd, pz, reason: 'budget exhausted' }
      return this.decision
    }

    if (this.arm === 'A') {
      this.decision = { action: 'continue', pd, pz, reason: 'arm A: fixed workflow' }
      return this.decision
    }
    if (this.arm === 'E') {
      // rule engine: per-margin thresholds and an evaluation counter only
      const worst = this.lastRecord?.constraints
        .slice()
        .sort((a, b) => b.g - a.g)[0]
      const tripped = worst && worst.g > -0.02
      const counter = this.iteration > 0 && this.iteration % 9 === 0
      const action = tripped && counter ? 'patch' : (tripped ? 'continue' : 'continue')
      this.decision = {
        action,
        pd, pz,
        reason: tripped ? `rule: ${worst.id} margin ${worst.g.toFixed(3)}` : 'rule: margins inside band',
        target: tripped ? worst.id : undefined,
      }
      return this.decision
    }
    if (this.arm === 'D') {
      // one aggregated indicator with a fixed threshold: the coupling map is
      // collapsed to max_k w_k max(φdk, φzk) and adjudicated by one number
      let scalar = 0
      for (const c of this.coupling ?? []) {
        scalar = Math.max(scalar, c.weight * Math.max(c.phiD, c.phiZ))
      }
      const theta = 0.95
      if (this.hysteresisLeft > 0) {
        this.hysteresisLeft--
        this.decision = { action: 'continue', pd, pz, reason: 'arm D: hysteresis band' }
        return this.decision
      }
      if (scalar >= theta && this.patches < this.config.patchBudget) {
        this.decision = {
          action: 'patch', pd, pz,
          reason: `arm D: scalar ${scalar.toFixed(3)} ≥ ${theta}`,
          target: this.pzAt,
        }
        return this.decision
      }
      this.decision = { action: 'continue', pd, pz, reason: `arm D: scalar ${scalar.toFixed(3)} < ${theta}` }
      return this.decision
    }

    if (this.hysteresisLeft > 0) {
      this.hysteresisLeft--
      this.decision = {
        action: 'continue', pd, pz,
        reason: `hysteresis: ${this.hysteresisLeft} evaluation(s) inhibited after the last patch`,
      }
      return this.decision
    }

    const patchBudgetLeft = this.patches < this.config.patchBudget
    let action
    let reason
    const escTarget = this.pdAt
    if (pz >= thetaP && patchBudgetLeft) {
      action = 'patch'
      reason = `pz ${pz.toFixed(3)} ≥ θp ${thetaP}`
    } else if (pd >= thetaE && pz < thetaP) {
      if (escTarget && this.retired.has('E:' + escTarget)) {
        action = 'continue'
        reason = `escalation for ${escTarget} was refused earlier; nothing else is admissible`
      } else {
        action = 'escalate'
        reason = `pd ${pd.toFixed(3)} ≥ θe ${thetaE} and pz ${pz.toFixed(3)} < θp ${thetaP}`
      }
    } else if (!patchBudgetLeft && pz >= thetaP) {
      action = 'escalate'
      reason = 'patch budget exhausted: degraded to escalate-or-continue'
    } else {
      action = 'continue'
      reason = `pd ${pd.toFixed(3)} < θe and pz ${pz.toFixed(3)} < θp`
    }
    if (this.arm === 'B' && action === 'patch') {
      action = 'escalate'
      reason = 'arm B: topology fixed, converted to a local escalation'
    }
    this.decision = { action, pd, pz, reason, target: action === 'patch' ? this.pzAt : this.pdAt }
    return this.decision
  }

  /** Retire an action the runtime refused, so the criterion stops proposing it. */
  retire(key) {
    this.retired.add(key)
  }

  /* -------------------------------------------------------------- */
  /* patch algebra                                                  */
  /* -------------------------------------------------------------- */

  /**
   * Candidate patches for the current observation, ranked by weighted pressure.
   * Only the binding constraint with the larger weighted pressure is proposed;
   * the others are deferred (Section 3.1, arbitration).
   */
  propose() {
    const target = this.decision.target
    const table = this.config.repairTable ?? REPAIR_TABLE
    const ids = Object.keys(table)
    const candidates = []
    const order = target
      ? [target, ...ids.filter((id) => id !== target)]
      : ids
    for (const id of order) {
      const repairs = table[id] ?? []
      const pressure = this.coupling?.find((c) => c.id === id)
      for (const repair of repairs) {
        if (this.retired?.has('P:' + id + ':' + repair.unit)) continue
        candidates.push({
          id: `π${++patchSeq}`,
          constraint: id,
          production: repair.production,
          unit: repair.unit,
          other: repair.other,
          level: repair.level,
          label: repair.label,
          revisions: repair.revisions,
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0,
        })
      }
    }
    // Arm D has no arbitration: its candidates stay in requirement order and the
    // first admissible one is applied, rather than the one with the larger
    // weighted pressure.
    if (this.arm !== 'D') candidates.sort((a, b) => b.pressure - a.pressure)
    return candidates
  }

  /** Validate a candidate patch against the structural admissibility rules. */
  admissible(candidate) {
    const unitIds = new Set([candidate.unit, candidate.other].filter(Boolean))
    if (unitIds.size > this.config.maxPatchSize) {
      return { ok: false, reason: `|Vπ| = ${unitIds.size} exceeds the minimality bound` }
    }
    // The optimisation driver is the boundary of the patched subgraph: a patch
    // may invalidate derivatives downstream of a unit, but a patch that names
    // the driver would invalidate the warm start and is rejected.
    const touchedProtected = [...unitIds].find((id) => UNIT_BY_ID[id]?.protected)
    if (touchedProtected) {
      return { ok: false, reason: `patch names the protected unit "${touchedProtected}"` }
    }
    const known = PRODUCTIONS.find((p) => p.id === candidate.production)
    if (!known) return { ok: false, reason: `production "${candidate.production}" is not registered` }
    if (!known.targets.includes(candidate.unit)) {
      return { ok: false, reason: `production "${candidate.production}" does not accept "${candidate.unit}"` }
    }
    // Promoting a unit that already sits at the requested level is a no-op, and a
    // no-op that is priced as a solver call would burn the campaign budget: the
    // proposal is refused and the criterion falls through to its next branch.
    if (candidate.level && this.levels[candidate.unit] === candidate.level) {
      return { ok: false, reason: `unit "${candidate.unit}" is already at ${candidate.level}` }
    }
    return { ok: true }
  }

  /** Price a patch: switching + migration + recomputation (Eq. 7). */
  price(candidate) {
    const switchCost = 2
    const migrateCost = 4
    const recompute = candidate.level === 'L2' ? CONTROL.escalateCost : 12
    return { switchCost, migrateCost, recompute, total: switchCost + migrateCost + recompute }
  }

  /**
   * Turn a candidate into a patch π = (Vπ, Eπ+, Eπ−, σπ) and check admissibility.
   * An inadmissible patch is converted into an escalation.
   */
  buildPatch(candidate) {
    const check = this.admissible(candidate)
    if (!check.ok) {
      return { ok: false, reason: check.reason, escalate: true }
    }
    const V = [candidate.unit, candidate.other].filter(Boolean)
    const edgesAdded = []
    const edgesRemoved = []
    if (candidate.production === 'insert-check') {
      edgesRemoved.push(...RELATIONS.filter((r) => r.from === candidate.unit || r.to === candidate.unit).map((r) => r.id))
      edgesAdded.push(`check:${candidate.unit}`)
    }
    if (candidate.production === 'resequence') {
      edgesRemoved.push(...RELATIONS.filter((r) => r.from === candidate.other && r.to === candidate.unit).map((r) => r.id))
      edgesAdded.push(`${candidate.unit}→${candidate.other}`)
    }
    const patch = {
      id: candidate.id,
      constraint: candidate.constraint,
      production: candidate.production,
      V,
      Eplus: edgesAdded,
      Eminus: edgesRemoved,
      stigma: candidate.level ?? this.sigma,
      label: candidate.label,
      unit: candidate.unit,
      level: candidate.level,
      revision: candidate.revision,
      revisions: candidate.revisions,
      cost: this.price(candidate),
    }
    return { ok: true, patch }
  }

  /**
   * Apply an admissible patch. The audit record must already be written; this
   * method only installs the declared effect on the registry view.
   */
  applyPatch(patch) {
    if (patch.level) {
      this.levels[patch.unit] = patch.level
    }
    if (patch.production === 'insert-check') {
      this.guards.push({ id: patch.id, unit: patch.unit, constraint: patch.constraint })
    }
    if (patch.production === 'resequence') {
      this.lagGeometry = true
    }
    if (patch.production === 'revise-model') {
      // A revision is installed by rewriting the named source between the declared anchors and then
      // rebuilding with the unit's own tool. The audit record for this patch was written before this
      // method ran, so the change is authorised by that record and by nothing else.
      const rev = patch.revision ?? {}
      if (typeof rev.file === 'string' && Array.isArray(rev.from) && Array.isArray(rev.to)
          && rev.from.length === rev.to.length && fs.existsSync(rev.file)) {
        let text = fs.readFileSync(rev.file, 'utf8')
        for (let i = 0; i < rev.from.length; i += 1) {
          if (text.includes(rev.from[i])) text = text.replace(rev.from[i], rev.to[i])
        }
        fs.writeFileSync(rev.file, text, 'utf8')
        if (typeof rev.rebuild === 'string' && rev.rebuild.length > 0) {
          cp.execSync(rev.rebuild, { stdio: 'ignore' })
        }
        this.revisionInstalled = { file: rev.file, anchors: rev.from.length }
      }
    }
    if (patch.production === 'retune-gnc') {
      // The retune is an orchestration action like any other: it replaces the parameter set
      // the guidance and control unit runs with. The set itself comes from the pooled
      // optimisation, and the applied set is recorded so the audit shows what changed.
      const target = patch.gnc ?? GNC_RETUNED
      const applied = setGncParams(target)
      this.gncBefore = applied
      this.gncAfter = { ...GNC_OM }
    }
    // The price of the patch is charged by the runner, not by the controller:
    // a controller that spends its own budget would not be auditable.
    this.patches++
    this.hysteresisLeft = this.config.hysteresis
    this.sincePatch = 0
  }

  /* -------------------------------------------------------------- */
  /* audit and verification                                         */
  /* -------------------------------------------------------------- */

  /**
   * Build the record that is written BEFORE execution. A record without a
   * completion flag identifies a run that failed between decision and execution.
   */
  auditRecord(patch) {
    return {
      seq: this.audit.length + 1,
      at: new Date().toISOString(),
      iteration: this.iteration,
      arm: this.arm,
      designState: this.designState,
      processState: this.processState,
      coupling: this.coupling,
      decision: this.decision,
      patch,
      units: UNITS.map((u) => ({
        id: u.id, level: this.levels[u.id], digest: u.digest, validity: u.validity,
      })),
      completed: false,
    }
  }

  /** Mark a written record as executed. */
  completeAudit(record) {
    record.completed = true
    record.completedAt = new Date().toISOString()
    this.audit.push(record)
    return record
  }

  /**
   * Independent verification of one audit record against the declared validity
   * ranges of the units it names. It can flag but cannot veto.
   */
/**
   * Transitive downstream closure of a unit set over the relation map.
   *
   * A patch that changes a unit's artefact invalidates every unit whose input is that artefact, and
   * everything downstream of those in turn. The closure is what a patch has to re-execute for the
   * constraint vector to describe one consistent design instead of a mixture of revisions.
   */
  interfaceClosure(units) {
    const seed = new Set(units ?? [])
    const closure = new Set(seed)
    // The optimisation driver closes the design loop (r9: optimization -> design), so expanding through
    // it would pull in every unit of the chain and make the closure meaningless. It is treated as a
    // terminal: the driver consumes the states and starts the next campaign, it does not carry an
    // interface quantity that one of C1-C6 is evaluated from.
    const TERMINAL = new Set(['optimization'])
    let changed = true
    while (changed) {
      changed = false
      for (const rel of RELATIONS) {
        if (!closure.has(rel.from) || closure.has(rel.to)) continue
        if (TERMINAL.has(rel.from)) continue
        closure.add(rel.to)
        changed = true
      }
    }
    for (const s of seed) closure.delete(s)
    return [...closure]
  }

  /**
   * Grow a patch's unit set to its interface closure when the grammar has room for it.
   *
   * Returns the patch unchanged when the closure already fits inside maxPatchSize, and a patch with the
   * closure when it does, so the proposal step can ask for the coupled change instead of being refused
   * for naming too few units.
   */
  expandToInterfaceClosure(patch) {
    const named = new Set(patch.V ?? [])
    const closure = this.interfaceClosure(patch.V)
    if (closure.length === 0) return patch
    const merged = new Set([...named, ...closure])
    if (merged.size > this.config.maxPatchSize) return patch
    return { ...patch, V: [...merged], closureExpanded: true }
  }

/**
   * Partition a coupled revision into an admissible sequence of patches.
   *
   * The first patch carries the unit that the revision was requested on, and each patch adds as many of
   * the remaining downstream units as the grammar's bound allows, so the sequence covers the whole
   * interface closure without ever declaring more than maxPatchSize units at once. The order is the
   * order in which the units run in the chain, so a unit is re-executed after the artefact it consumes.
   */
  planCoupledRevision(unitId, patch) {
    const closure = this.interfaceClosure([unitId])
    const order = ['design', 'structure', 'geometry', 'mesh', 'aero', 'propulsion',
      'trajectory', 'gnc', 'optimization']
    const queue = closure
      .filter((u) => u !== 'optimization')
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    const limit = this.config.maxPatchSize
    const plans = []
    let first = [unitId]
    // the first patch carries the originating unit and as much of the closure as fits
    while (queue.length > 0 && first.length < limit) first.push(queue.shift())
    plans.push({ ...patch, V: first })
    while (queue.length > 0) {
      const chunk = []
      while (queue.length > 0 && chunk.length < limit) chunk.push(queue.shift())
      plans.push({ ...patch, id: patch.id + '-' + (plans.length + 1), V: chunk })
    }
    return plans
  }

  verify(record) {
    const findings = []
    if (!record.patch) return findings
    // Geometry band of the coefficient table: the table's correction coefficients
    // were fitted on a reference airframe, so a request whose shape leaves the band
    // is an extrapolation the solver call is meant to replace.
    const x = record.designState?.x
    if (x) {
      const drift = { Sf: x.Sf / 0.3078, ln: x.ln / 0.5, xf: x.xf / 3.32 }
      const band = { Sf: [0.85, 1.15], ln: [0.90, 1.10], xf: [0.97, 1.03] }
      for (const [key, ratio] of Object.entries(drift)) {
        const [lo, hi] = band[key]
        if (ratio < lo || ratio > hi) {
          const atSolver = record.units?.find((u) => u.id === 'aero')?.level === 'L2'
          findings.push({
            unit: 'aero',
            issue: `geometry ratio ${key} ${ratio.toFixed(3)} outside the coefficient band [${lo}, ${hi}]`,
            resolvedBySolver: atSolver,
          })
        }
      }
    }
// Coupling discipline of Section 3.4: a patch that changes a unit's artefact must re-execute every
    // unit whose interface quantity one of C1-C6 is evaluated from. A downstream unit left out of the
    // patch is a stale interface, and a stale interface means the constraint vector the controller
    // decided on describes two different revisions of the design at once.
    const named = new Set(record.patch.V ?? [])
    for (const unitId of this.interfaceClosure(record.patch.V)) {
      const consumer = UNIT_BY_ID[unitId]
      if (!consumer) continue
      // only the units that actually feed a constraint count
      const feeds = (record.constraints ?? []).some((c) => {
        const pair = String(c.pair ?? '')
        return pair.includes(unitId) || (unitId === 'gnc' && pair.includes('control'))
          || (unitId === 'aero' && pair.includes('aerodynamics'))
          || (unitId === 'structure' && pair.includes('structure'))
          || (unitId === 'propulsion' && pair.includes('propulsion'))
      })
      if (!feeds) continue
      // A unit scheduled by a later patch of the same plan is not stale: the plan re-executes it
      // before the constraint vector is read again, so the finding would be a false positive.
      const planned = (record.plan ?? []).some((p) => (p.V ?? []).includes(unitId))
      const reRun = (record.units ?? []).some((u) => u.id === unitId && u.revised === true) || planned
      if (!reRun) {
        findings.push({
          unit: unitId,
          issue: 'interface quantity stale: downstream of ' + [...named].join(', ')
            + ' and not re-executed, so its constraint is evaluated from the previous revision',
          blocking: true,
        })
      }
    }
    for (const id of record.patch.V ?? []) {
      const unit = UNIT_BY_ID[id]
      if (!unit) {
        findings.push({ unit: id, issue: 'unit not present in the registry' })
        continue
      }
      const cond = this.lastRecord?.condition
      if (!cond) continue
      const { mach, altitudeKm } = unit.validity
      if (cond.mach < mach[0] || cond.mach > mach[1]) {
        findings.push({
          unit: id,
          issue: `requested Mach ${cond.mach.toFixed(2)} outside the declared range [${mach[0]}, ${mach[1]}]`,
        })
      }
      if (cond.altitudeKm !== undefined
        && (cond.altitudeKm < altitudeKm[0] || cond.altitudeKm > altitudeKm[1])) {
        findings.push({
          unit: id,
          issue: `requested altitude ${cond.altitudeKm} km outside [${altitudeKm[0]}, ${altitudeKm[1]}]`,
        })
      }
    }
    return findings
  }
}
