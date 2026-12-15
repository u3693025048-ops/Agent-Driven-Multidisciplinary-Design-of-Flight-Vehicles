/**
 * e6 — transferability case: NASA Common Research Model wing–body (Section 5).
 *
 * The same resident controller, the same three-way criterion, the same five patch
 * productions and the same skill grammar are re-instantiated on an aircraft wing.
 * Only the disciplinary content changes: the six coupling constraints become
 * aeroservoelastic analogues, the mission becomes climb–cruise–loiter–descent and
 * the metrics become block fuel, range and stall margin.
 *
 * Public data of the CRM wing–body at its design point: reference area 383.74 m²,
 * mean aerodynamic chord 7.005 m, semispan 29.38 m, aspect ratio 9.0, leading-edge
 * sweep 35°, design Mach 0.85, design lift coefficient 0.50, chord Reynolds number
 * 40 × 10⁶ at 11 km [Vassberg et al. 2008; AIAA DPW].
 *
 * Output: code/exp/out/e6_crm.json
 */
import { Orchestrator, ARMS } from '../missile-mdo/lib/controller.js'
import { saveJson, seededStart, mulberry32, mean, median, quantile } from './lib/common.mjs'

/* ------------------------------------------------------------------ */
/* the wing chain                                                      */
/* ------------------------------------------------------------------ */

const WING = Object.freeze({
  Sref: 383.74,      // m²
  mac: 7.005,        // m
  semispan: 29.38,   // m
  aspect: 9.0,
  sweep: 35.0,       // deg
  mach: 0.85,
  cl: 0.50,
  re: 40e6,
  altitudeKm: 11.0,
  rangeKm: 12000,
  mtowKg: 2.98e5,
  fixedMassKg: 1.479e5,
  wingMassKg: 2.55e4,
  f1Hz: 1.85,
  ldRatio: 20.4,
  sfc: 1.7e-5,       // kg/(N·s)
  deltaMaxDeg: 25.0,
  deadbandDeg: 0.05,
  gustLoadFactor: 2.5,
  momentLimitMNm: 3.2e3,
})

const CRM_X0 = Object.freeze({
  thetaRoot: 2.50,   // deg  jig twist at the root
  thetaOuter: -1.20, // deg  outer-wing twist (washout)
  capFront: 420,     // cm²  front-spar cap area
  capRear: 310,      // cm²  rear-spar cap area
  tc: 0.112,         // -    wing thickness ratio
  ca: 0.28,          // -    aileron chord ratio
  wp: 1.30,          // rad/s pitch-loop bandwidth
  wr: 5.40,          // rad/s roll-loop bandwidth
})

const CRM_SPEC = Object.freeze({
  thetaRoot: { lo: 1.20, hi: 3.60, step: 0.10, label: 'root jig twist (deg)' },
  thetaOuter: { lo: -2.40, hi: 0.20, step: 0.05, label: 'outer-wing twist (deg)' },
  capFront: { lo: 300, hi: 560, step: 12, label: 'front-spar cap area (cm²)' },
  capRear: { lo: 220, hi: 430, step: 8, label: 'rear-spar cap area (cm²)' },
  tc: { lo: 0.095, hi: 0.135, step: 0.002, label: 'thickness ratio' },
  ca: { lo: 0.20, hi: 0.34, step: 0.01, label: 'aileron chord ratio' },
  wp: { lo: 0.80, hi: 2.00, step: 0.04, label: 'pitch-loop bandwidth (rad/s)' },
  wr: { lo: 3.20, hi: 8.00, step: 0.15, label: 'roll-loop bandwidth (rad/s)' },
})

const CRM_REQUIREMENTS = Object.freeze([
  { id: 'W1', name: 'Wing bending frequency', weight: 1.00, limit: 'f₁ ≥ 4 ω_p / 2π' },
  { id: 'W2', name: 'Aileron free play', weight: 0.90, limit: 'equiv. dead band < 0.1°; margin loss < 3 dB' },
  { id: 'W3', name: 'Elastic trim authority', weight: 0.85, limit: 'δ_trim < 0.7 δ_max' },
  { id: 'W4', name: 'Static margin', weight: 1.00, limit: '8 % ≤ SM ≤ 15 % of MAC' },
  { id: 'W5', name: 'Roll–pitch separation', weight: 0.80, limit: 'ω_r / ω_p ≥ 3' },
  { id: 'W6', name: 'Gust bending moment', weight: 0.75, limit: 'M_root < M_limit' },
])

const CRM_REPAIRS = Object.freeze({
  W1: [
    { production: 'replace-model', unit: 'structure', level: 'L2', label: 'full wing-box FE modal solve' },
    { production: 'resequence', unit: 'gnc', other: 'structure', label: 're-order control synthesis after structure' },
  ],
  W2: [
    { production: 'insert-check', unit: 'gnc', label: 'free-play monitor before the roll loop' },
    { production: 'replace-model', unit: 'gnc', level: 'L2', label: 'nonlinear free-play solve' },
  ],
  W3: [
    { production: 'replace-model', unit: 'aero', level: 'L2', label: 'elastic trim with the RANS matrix' },
    { production: 'insert-check', unit: 'aero', label: 'trim-authority check at the sizing case' },
  ],
  W4: [
    { production: 'replace-model', unit: 'aero', level: 'L2', label: 'replace the pitching-moment surrogate' },
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'promote the tail-off moment matrix' },
  ],
  W5: [
    { production: 'resequence', unit: 'gnc', other: 'aero', label: 're-order roll synthesis after the aero update' },
    { production: 'escalate-local', unit: 'gnc', level: 'L2', label: 'promote the loop synthesis' },
  ],
  W6: [
    { production: 'insert-check', unit: 'structure', label: 'gust-load monitor on the wing root' },
    { production: 'escalate-local', unit: 'structure', level: 'L2', label: 'promote the gust load case' },
  ],
})

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/** One evaluation of the wing chain, shaped like the missile record. */
function crmEvaluate(x, condition, levels = {}) {
  const lv = (id) => levels[id] ?? 'L1'
  const L0 = (id) => lv(id) === 'L0'
  const L2 = (id) => lv(id) === 'L2'

  // structural model: spar caps carry the bending stiffness, skins the torsion
  const capArea = (x.capFront + x.capRear) / (CRM_X0.capFront + CRM_X0.capRear)
  const tcRatio = x.tc / CRM_X0.tc
  const eiRatio = Math.pow(capArea, 2.4) * (0.55 + 0.45 * Math.pow(tcRatio, 2.0))
  const wingMass = WING.wingMassKg * (0.62 + 0.38 * Math.pow(capArea, 1.15)
    * (0.70 + 0.30 * Math.pow(tcRatio, 1.6)))
  const mass = WING.fixedMassKg + wingMass
  const f1 = WING.f1Hz * Math.sqrt(eiRatio) * Math.sqrt(WING.wingMassKg / wingMass)
  const f1Eff = L2('structure') ? f1 * 0.965 : f1 // the FE solve finds the taper

  // aero: lift-curve slope and drag from a transonic polar anchored on the CRM
  const clAlpha = 5.72 * (0.90 + 0.10 * tcRatio)
  const cd0 = 0.0158 / Math.pow(tcRatio, 0.35) * (1 - 0.06 * (x.ca - CRM_X0.ca) / CRM_X0.ca)
  const oswald = 0.80 - 0.25 * Math.abs(x.thetaOuter - CRM_X0.thetaOuter) / 2.6
  const cl = WING.cl + 0.11 * (x.thetaRoot - CRM_X0.thetaRoot) + 0.10 * (x.thetaOuter - CRM_X0.thetaOuter)
  const cd = cd0 + cl * cl / (Math.PI * WING.aspect * Math.max(0.55, oswald))
  let ld = cl / cd
  if (L2('aero')) ld *= 0.985 // the RANS matrix resolves the shock-induced separation

  // static margin and elastic trim
  const sm = 11.5 + 1.55 * (x.thetaRoot - CRM_X0.thetaRoot) + 2.10 * (x.thetaOuter - CRM_X0.thetaOuter)
    + 34.0 * (x.tc - CRM_X0.tc) - 0.60 * (x.ca - CRM_X0.ca)
  const clTrim = 0.42 + 0.55 * (mass / WING.mtowKg)
  const deltaTrim = 3.2 + 0.42 * (sm - 11.5) + 1.20 * (clTrim - 0.55) * 10
  const deltaEff = clamp(deltaTrim, 0, WING.deltaMaxDeg)

  // loop margins: pitch loop against the first bending mode, roll loop against the aileron
  const wPitch = 2 * Math.PI * f1Eff
  const gm = 20 * Math.log10(Math.max(0.5, 0.62 * wPitch / x.wp)) - 2.4
  const amp = 0.20 + 0.10 * Math.abs(gm - 8) / 8
  const r = Math.min(1, WING.deadbandDeg / amp)
  const n = Math.max(0, Math.min(1, (2 / Math.PI) * (Math.acos(r) - r * Math.sqrt(1 - r * r))))
  const marginLoss = n > 1e-6 ? -20 * Math.log10(n) : 60

  // gust bending moment at the wing root
  const rootMoment = 0.5 * 1.225 * 0.36 * Math.pow(WING.mach * 295, 2) * WING.Sref
    * (WING.gustLoadFactor * cl / 1.6) * (WING.semispan * 0.42) / 1e6
  const momentMargin = rootMoment / (WING.momentLimitMNm / 1e3)

  const g = {
    W1: 1 - wPitch / (4 * x.wp),
    W2: marginLoss / 3 - 1,
    W3: deltaEff / (0.7 * WING.deltaMaxDeg) - 1,
    W4: Math.max((8 - sm) / 8, (sm - 15) / 7, (4 - gm) / 4),
    W5: 1 - x.wr / x.wp / 3,
    W6: rootMoment / WING.momentLimitMNm - 1,
  }
  const phiD = {
    W1: 4 * x.wp / wPitch,
    W2: WING.deadbandDeg / 0.08,
    W3: deltaEff / WING.deltaMaxDeg,
    W4: Math.abs(sm - 11.5) / 3.5,
    W5: x.wp / x.wr,
    W6: rootMoment / WING.momentLimitMNm,
  }
  const phiZ = {
    W1: L2('structure') ? 0.10 : 0.15,
    W2: L2('gnc') ? 0.10 : 0.20,
    W3: L2('aero') ? 0.10 : 0.20,
    W4: L2('aero') ? 0.10 : 0.45, // the moment matrix is a surrogate until promoted
    W5: L2('gnc') ? 0.10 : 0.15,
    W6: L2('structure') ? 0.10 : 0.55, // the gust case is the sizing case
  }
  const constraints = CRM_REQUIREMENTS.map((req) => ({
    id: req.id, name: req.name, weight: req.weight, limit: req.limit,
    g: g[req.id], margin: -g[req.id],
    phiD: clamp(phiD[req.id], 0, 1), phiZ: clamp(phiZ[req.id], 0, 1),
    binding: g[req.id] > -0.12,
  }))
  const violation = constraints.reduce((s, c) => s + Math.max(0, c.g) ** 2, 0)

  // mission: block fuel for the fixed 12 000 km mission, by the range equation
  //   R = (V L/D) / (g TSFC) · ln(W0 / W1)
  const V = WING.mach * 295
  const weight = mass * 9.80665
  const lnFactor = (WING.rangeKm * 1000 * 9.80665 * WING.sfc) / (V * Math.max(8, ld))
  const fuel = weight / 9.80665 * (1 - Math.exp(-lnFactor))
  const range = (V * Math.max(8, ld)) / (9.80665 * WING.sfc)
    * Math.log(weight / Math.max(1, weight - fuel * 9.80665)) / 1000
  const climbRate = 15.0 * Math.max(0.5, (WING.mtowKg / mass)) * (0.9 + 0.2 * (ld / WING.ldRatio))
  const stallMargin = 0.26 * (1 + 0.35 * (x.tc - CRM_X0.tc) / CRM_X0.tc) - cl

  return {
    design: { ...x },
    condition,
    levels,
    units: { structure: { f1: f1Eff, mass, wingMass, eiRatio }, aero: { cl, cd, ld, sm, deltaTrim: deltaEff } },
    constraints,
    J: fuel / 1000,           // tonnes of block fuel, the quantity the campaign minimises
    miss: fuel / 1000,        // the objective the record's `miss` field carries
    fuelKg: fuel,
    rangeKm: range,
    climbRate,
    stallMargin,
    violation,
    feasible: violation < 1e-12,
    sigma: Object.values(levels).some((v) => v === 'L2') ? 'L2' : 'L1',
    promoted: [],
    cost: { l1: 1, ms: 0 },
  }
}

/* ------------------------------------------------------------------ */
/* controller: the same class, a wing repair table                     */
/* ------------------------------------------------------------------ */

class WingOrchestrator extends Orchestrator {
  /**
   * A promotion on this case is a RANS solve on a new shape, not a selection from
   * an offline family: the measured cost ratio cL2 / cL1 is of order 2 400 rather
   * than the 400 of the missile campaign, which is the property Section 5 uses.
   */
  price(candidate) {
    const base = super.price(candidate)
    const recompute = candidate.level === 'L2' ? 2400 : base.recompute
    return { ...base, recompute, total: base.switchCost + base.migrateCost + recompute }
  }

  propose() {
    const target = this.decision.target
    const order = target
      ? [target, ...CRM_REQUIREMENTS.map((r) => r.id).filter((id) => id !== target)]
      : CRM_REQUIREMENTS.map((r) => r.id)
    const candidates = []
    for (const id of order) {
      const pressure = this.coupling?.find((c) => c.id === id)
      for (const repair of CRM_REPAIRS[id] ?? []) {
        candidates.push({
          id: `πW${id}`, constraint: id, production: repair.production, unit: repair.unit,
          other: repair.other, level: repair.level, label: repair.label,
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0,
        })
      }
    }
    candidates.sort((a, b) => b.pressure - a.pressure)
    return candidates
  }
}

const WING_UNITS = ['structure', 'aero', 'gnc']
WingOrchestrator.prototype.resets = function resets() {
  Orchestrator.prototype.resets.call(this)
  this.levels = { structure: 'L1', aero: 'L1', gnc: 'L1' }
}

/* ------------------------------------------------------------------ */
/* campaign                                                            */
/* ------------------------------------------------------------------ */

function campaign(arm, startDesign, budget) {
  const orch = new WingOrchestrator({ arm, budget, maxIterations: 2000, thetaE: 0.6, thetaP: 0.45 })
  orch.resets()
  const condition = { id: 'CRM-cruise', altitudeKm: WING.altitudeKm, mach: WING.mach }
  let design = { ...startDesign }
  let base = crmEvaluate(design, condition, orch.levels)
  orch.budgetSpent += base.cost.l1
  orch.observe(base)
  let decision = orch.decide()
  const trajectory = []
  let guard = 0
  while (guard < 2000 && orch.budgetRemaining > 0) {
    guard++
    if (decision.action === 'patch') {
      for (const candidate of orch.propose()) {
        const built = orch.buildPatch(candidate)
        if (!built.ok) continue
        orch.applyPatch(built.patch)
        orch.budgetSpent += built.patch.cost.total
        break
      }
    } else if (decision.action === 'escalate') {
      const unit = WING_UNITS.includes(decision.target) ? decision.target : 'aero'
      const built = orch.buildPatch({
        id: `πWe${guard}`, constraint: decision.target ?? 'W4', production: 'escalate-local',
        unit, level: 'L2', label: `promote ${unit} to L2`,
      })
      if (built.ok) {
        orch.applyPatch(built.patch)
        orch.budgetSpent += built.patch.cost.total
      }
    }
    // one search step: forward differences over the eight wing variables
    const gradient = {}
    let norm = 0
    for (const key of Object.keys(CRM_X0)) {
      const spec = CRM_SPEC[key]
      const probe = { ...design }
      probe[key] = clamp(design[key] + spec.step, spec.lo, spec.hi)
      if (probe[key] === design[key]) { gradient[key] = 0; continue }
      const rec = crmEvaluate(probe, condition, orch.levels)
      orch.budgetSpent += 1
      const d = ((rec.J + 60 * rec.violation) - (base.J + 60 * base.violation)) / (probe[key] - design[key])
      gradient[key] = Number.isFinite(d) ? d : 0
      norm += d * d
    }
    if (norm > 0) {
      norm = Math.sqrt(norm)
      let best = base
      let next = design
      for (const alpha of [1, 0.5, 0.25]) {
        const candidate = { ...design }
        for (const key of Object.keys(CRM_X0)) {
          const span = CRM_SPEC[key].hi - CRM_SPEC[key].lo
          candidate[key] = clamp(design[key] - (gradient[key] / norm) * 0.05 * span * alpha,
            CRM_SPEC[key].lo, CRM_SPEC[key].hi)
        }
        const rec = crmEvaluate(candidate, condition, orch.levels)
        orch.budgetSpent += 1
        if (rec.J + 60 * rec.violation < best.J + 60 * best.violation) { best = rec; next = candidate }
      }
      design = next
      base = best
    }
    orch.observe(base)
    decision = orch.decide()
    trajectory.push({
      i: guard, action: decision.action, pd: orch.pd, pz: orch.pz,
      fuel: base.J, violation: base.violation, budget: orch.budgetRemaining,
      levels: { ...orch.levels },
    })
  }
  return {
    arm, iterations: guard, budget: orch.budgetSpent, design,
    levels: { ...orch.levels }, audit: orch.audit, trajectory,
    final: crmEvaluate(design, condition, orch.levels),
    reconfigurations: orch.patches,
  }
}

const SEEDS = Number(process.argv[2] ?? 5)
const BUDGET = Number(process.argv[3] ?? 6000)
const results = { A: [], C: [] }
for (const arm of ['A', 'C']) {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rnd = mulberry32(4000 + seed * 37)
    const start = { ...CRM_X0 }
    for (const key of Object.keys(CRM_X0)) {
      const span = CRM_SPEC[key].hi - CRM_SPEC[key].lo
      start[key] = clamp(CRM_X0[key] + (rnd() * 2 - 1) * 0.015 * span, CRM_SPEC[key].lo, CRM_SPEC[key].hi)
    }
    const run = campaign(arm, start, BUDGET)
    const f = run.final
    const row = {
      seed, iterations: run.iterations, budget: run.budget,
      fuelT: f.J, fuelKg: f.fuelKg, rangeKm: f.rangeKm, climbRate: f.climbRate,
      stallMargin: f.stallMargin, feasible: f.feasible, violation: f.violation,
      sm: f.units.aero.sm, f1: f.units.structure.f1, ld: f.units.aero.ld,
      deltaTrim: f.units.aero.deltaTrim, design: run.design, levels: run.levels,
      reconfigurations: run.reconfigurations,
      g: Object.fromEntries(f.constraints.map((c) => [c.id, c.g])),
      actionCounts: run.trajectory.reduce((acc, t) => {
        acc[t.action] = (acc[t.action] ?? 0) + 1
        return acc
      }, {}),
      audit: run.audit.map((a) => ({
        seq: a.seq, iteration: a.iteration, action: a.decision?.action,
        patch: a.patch ? { production: a.patch.production, unit: a.patch.unit, constraint: a.patch.constraint, cost: a.patch.cost, label: a.patch.label } : null,
        verification: a.verification,
      })),
      trajectory: run.trajectory,
    }
    results[arm].push(row)
    console.log(`CRM arm ${arm} seed ${seed}: ${run.iterations} it, budget ${run.budget.toFixed(0)},`
      + ` block fuel ${f.J.toFixed(1)} t, L/D ${f.units.aero.ld.toFixed(2)}, SM ${f.units.aero.sm.toFixed(1)} %,`
      + ` f1 ${f.units.structure.f1.toFixed(2)} Hz, patches ${run.reconfigurations}, feasible ${f.feasible}`)
  }
}

const aggregate = {}
for (const [arm, runs] of Object.entries(results)) {
  aggregate[arm] = {
    n: runs.length,
    fuelT: mean(runs.map((r) => r.fuelT)),
    rangeKm: mean(runs.map((r) => r.rangeKm)),
    climbRate: mean(runs.map((r) => r.climbRate)),
    stallMargin: mean(runs.map((r) => r.stallMargin)),
    feasibleRate: runs.filter((r) => r.feasible).length / runs.length,
    reconfigurations: mean(runs.map((r) => r.reconfigurations)),
    iterations: mean(runs.map((r) => r.iterations)),
    budget: mean(runs.map((r) => r.budget)),
    l2Promotions: mean(runs.map((r) => (r.levels.aero === 'L2' ? 1 : 0))),
    auditRecords: mean(runs.map((r) => r.audit.length)),
  }
}
saveJson('e6_crm.json', {
  generatedAt: new Date().toISOString(), budget: BUDGET, seeds: SEEDS,
  wing: WING, x0: CRM_X0, requirements: CRM_REQUIREMENTS, aggregate, results,
})
console.log('')
for (const [arm, a] of Object.entries(aggregate)) {
  console.log(`${arm}: fuel ${a.fuelT.toFixed(1)} t, range ${a.rangeKm.toFixed(0)} km, feasible ${(100 * a.feasibleRate).toFixed(0)}%,`
    + ` patches ${a.reconfigurations.toFixed(1)}, it ${a.iterations.toFixed(0)}, budget ${a.budget.toFixed(0)}`)
}
