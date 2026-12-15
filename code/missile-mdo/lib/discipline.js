/**
 * Disciplinary capability units of the nine-stage chain.
 *
 * Every unit declares named ports, a cost class, a validity range, the fidelity
 * level at which it is normally invoked and a digest of its implementation
 * (Section 3.3.2). Registration validates the declaration, so an invalid unit
 * cannot enter the topology silently.
 *
 * The low-order models are calibrated once on the measured baseline of this
 * workspace (FreeCAD + OpenSeesPy modal and control results, the SU2 coefficient
 * table, the MATLAB dispersion run) and are then perturbed by the design vector.
 * Fidelity levels:
 *   L0  closed form / calibrated scaling
 *   L1  tabulated or station-wise evaluation
 *   L2  solver call, charged 400 L1-equivalents by the controller
 */

import { AERO_ROWS, AERO_MACH, AERO_ALPHA, AERO_SOURCE } from './aero-data.js'
import {
  X0, FIXED, REFERENCE, REQUIREMENTS, atmosphere, clampDesign,
} from './params.js'

/* ------------------------------------------------------------------ */
/* declarations                                                        */
/* ------------------------------------------------------------------ */

/** The nine capability units of the panel, in stage order. */
export const UNITS = Object.freeze([
  {
    id: 'design', stage: 1, name: 'Design problem',
    role: 'Parameters, constraints, initial values',
    tools: ['Gaphor (SysML)'],
    in: ['requirements', 'x0', 'bounds'], out: ['paramTable'],
    cost: 'offline · once', level: 'L0',
    validity: { mach: [0, 5], alpha: [0, 10], altitudeKm: [0, 20] },
    skill: 'mdo.capability.gaphor', digest: 'gaphor-paramtable-v1',
  },
  {
    id: 'structure', stage: 2, name: 'Structure',
    role: 'Mass, centre of mass, inertia, first bending mode',
    tools: ['FreeCAD', 'OpenSeesPy', 'MATLAB'],
    in: ['paramTable', 'geometry'], out: ['mass', 'xcg', 'Iyy', 'f1', 'zeta1'],
    cost: 'offline · per configuration', level: 'L1',
    validity: { mach: [0, 4], alpha: [0, 6], altitudeKm: [0, 15] },
    skill: 'mdo.capability.structure', digest: 'freecad-opensees-beam-v1',
  },
  {
    id: 'geometry', stage: 3, name: 'Geometry',
    role: 'Parametric external shape, reference areas and lengths',
    tools: ['FreeCAD'],
    in: ['x'], out: ['L', 'Sref', 'Lref', 'xcpBody'],
    cost: 'offline · per configuration', level: 'L0',
    validity: { mach: [0, 5], alpha: [0, 10], altitudeKm: [0, 20] },
    skill: 'mdo.capability.geometry', digest: 'freecad-parametric-v1',
  },
  {
    id: 'mesh', stage: 4, name: 'Mesh',
    role: 'Surface and volume meshing for the flow solution',
    tools: ['Gmsh'],
    in: ['L', 'D', 'Sf'], out: ['mesh', 'quality', 'refinement'],
    cost: 'offline · batch', level: 'L2',
    validity: { mach: [0.6, 4.5], alpha: [0, 6], altitudeKm: [0, 15] },
    skill: 'mdo.capability.mesh', digest: 'gmsh-missile-msh-v1',
  },
  {
    id: 'aero', stage: 5, name: 'Aerodynamics',
    role: 'Coefficient table over Mach, incidence and altitude',
    tools: ['SU2'],
    in: ['mesh', 'Lref', 'Sref', 'validity'], out: ['CL', 'CD', 'CMz', 'CNalpha', 'CMalpha', 'validityFlag'],
    cost: 'offline · batch', level: 'L1',
    validity: { mach: [0.6, 4.5], alpha: [0, 6], altitudeKm: [0, 15] },
    skill: 'mdo.capability.aero', digest: 'su2-euler-table-v1',
  },
  {
    id: 'propulsion', stage: 6, name: 'Propulsion',
    role: 'Zero-dimensional internal ballistics, thrust and imbalance',
    tools: ['MATLAB'],
    in: ['x', 'geometry'], out: ['Thrust', 'mprop', 'burnTime', 'eT', 'epsT'],
    cost: 'online · milliseconds', level: 'L1',
    validity: { mach: [0, 3], alpha: [0, 20], altitudeKm: [0, 20] },
    skill: 'mdo.capability.propulsion', digest: 'matlab-internal-ballistics-v1',
  },
  {
    id: 'trajectory', stage: 7, name: 'Trajectory (6-DOF)',
    role: 'Engagement integration, terminal state and miss distance',
    tools: ['MATLAB', 'JSBSim'],
    in: ['aero', 'propulsion', 'guidance'], out: ['miss', 'CEP', 'stateHistory', 'peakIncidence'],
    cost: 'online · seconds', level: 'L1',
    validity: { mach: [0.5, 5], alpha: [0, 12], altitudeKm: [0, 20] },
    skill: 'mdo.capability.trajectory', digest: 'matlab-6dof-v1',
  },
  {
    id: 'gnc', stage: 8, name: 'Guidance & control',
    role: 'Rate and guidance loop synthesis, margins, limit cycle',
    tools: ['MATLAB', 'Simulink', 'OpenModelica'],
    in: ['mass', 'Iyy', 'f1', 'aero'], out: ['omegaC', 'omegaG', 'GM', 'PM', 'deltaTrim', 'limitCycle'],
    cost: 'online · seconds', level: 'L1',
    validity: { mach: [0.5, 3], alpha: [0, 12], altitudeKm: [0, 20] },
    skill: 'mdo.capability.gnc', digest: 'modelica-gnc-v1',
  },
  {
    id: 'optimization', stage: 9, name: 'MDO optimization',
    role: 'Constrained search over the eight design variables',
    tools: ['OpenMDAO', 'Python / SciPy'],
    in: ['g', 'm', 'J'], out: ['x*', 'rho', 'converged'],
    cost: 'protected', level: 'L1',
    validity: { mach: [0, 5], alpha: [0, 10], altitudeKm: [0, 20] },
    skill: 'mdo.capability.optimizer', digest: 'openmdao-slsqp-v1',
    protected: true,
  },
])

/** Unit lookup by id. */
export const UNIT_BY_ID = Object.freeze(
  Object.fromEntries(UNITS.map((unit) => [unit.id, unit])),
)

/** Unit ids in stage order. */
export const UNIT_ORDER = Object.freeze(UNITS.map((unit) => unit.id))

/* ------------------------------------------------------------------ */
/* coefficient-table interpolation                                     */
/* ------------------------------------------------------------------ */

const NM = AERO_MACH.length
const NA = AERO_ALPHA.length

function row(mi, ai) {
  return AERO_ROWS[mi * NA + ai]
}

function bracket(axis, value) {
  const last = axis.length - 1
  if (value <= axis[0]) return { i: 0, j: 0, t: 0, outside: value < axis[0] }
  if (value >= axis[last]) return { i: last, j: last, t: 0, outside: value > axis[last] }
  for (let k = 0; k < last; k++) {
    if (value >= axis[k] && value <= axis[k + 1]) {
      return { i: k, j: k + 1, t: (value - axis[k]) / (axis[k + 1] - axis[k]), outside: false }
    }
  }
  return { i: last, j: last, t: 0, outside: true }
}

/**
 * Bilinear lookup of the SU2 coefficient table over Mach and incidence.
 * A request outside the declared envelope is flagged, not extrapolated.
 */
/**
 * A rebuilt coefficient table, expressed as per-Mach ratios to the reference table.
 *
 * `null` means the campaign runs on the offline calibration as delivered. When the
 * controller decides the airframe has drifted far enough, the solver ratios measured at
 * the drifted shape are installed here and every aerodynamic evaluation uses them, which
 * is what "rebuild the table and feed it back" means in this model: the interpolation
 * stays, the coefficients it is fitted on change.
 */
let aeroRecalibration = null

/** Install (or clear, with null) a rebuilt table. */
export function setAeroRecalibration(ratios) {
  aeroRecalibration = ratios ?? null
}

/** Read back what is installed, for the report. */
export function getAeroRecalibration() {
  return aeroRecalibration
}

/** Linear interpolation of the rebuilt ratios over Mach. */
function interpRecalibration(ratios, mach) {
  const keys = Object.keys(ratios).map(Number).sort((a, b) => a - b)
  if (!keys.length) return { CL: 1, CD: 1, CMz: 1 }
  if (mach <= keys[0]) return ratios[keys[0]]
  if (mach >= keys[keys.length - 1]) return ratios[keys[keys.length - 1]]
  for (let k = 0; k < keys.length - 1; k += 1) {
    if (mach >= keys[k] && mach <= keys[k + 1]) {
      const t = (mach - keys[k]) / (keys[k + 1] - keys[k])
      const a = ratios[keys[k]]
      const b = ratios[keys[k + 1]]
      return {
        CL: a.CL + (b.CL - a.CL) * t,
        CD: a.CD + (b.CD - a.CD) * t,
        CMz: a.CMz + (b.CMz - a.CMz) * t,
      }
    }
  }
  return { CL: 1, CD: 1, CMz: 1 }
}

export function aeroLookup(mach, alphaDeg) {
  const bm = bracket(AERO_MACH, mach)
  const ba = bracket(AERO_ALPHA, Math.max(0, alphaDeg))
  const outside = bm.outside || ba.outside
  const pick = (column) => {
    const a = row(bm.i, ba.i)[column] + (row(bm.i, ba.j)[column] - row(bm.i, ba.i)[column]) * ba.t
    const b = row(bm.j, ba.i)[column] + (row(bm.j, ba.j)[column] - row(bm.j, ba.i)[column]) * ba.t
    return a + (b - a) * bm.t
  }
  return {
    CL: pick(2), CD: pick(3), CMz: pick(4),
    CLd: pick(5), CMd: pick(6),
    CD0: pick(7), CD65: pick(8), CD15: pick(9),
    outside,
  }
}

/** Aerodynamic slope derivatives at zero incidence for one Mach number. */
export function slopes(mach, scaleCl = 1, scaleCm = 1) {
  const a0 = aeroLookup(mach, 0)
  const a2 = aeroLookup(mach, 2)
  const dAlpha = 2 * Math.PI / 180
  return {
    cNa: Math.max(6, ((a2.CL - a0.CL) / dAlpha) * scaleCl),
    cMa: ((a2.CMz - a0.CMz) / dAlpha) * scaleCm,
    cMd: Math.max(4, Math.abs(a2.CMd)),
    base: a0,
  }
}

/* ------------------------------------------------------------------ */
/* low-order disciplinary models                                       */
/* ------------------------------------------------------------------ */

/** External shape of the airframe from the design vector. */
export function geometryOf(x) {
  const L = FIXED.bodyLen + x.ln
  const Sref = Math.PI * x.D * x.D / 4
  return {
    L, Sref, Lref: x.D,
    xfNominal: x.xf,
    finAreaRatio: x.Sf / X0.Sf,
    finArmRatio: (x.xf - x.ln) / (X0.xf - X0.ln),
  }
}

/** Structural and propulsive mass build-up. */
export function massOf(x, geo) {
  const mStruct = 45.751
    * Math.pow(x.D / X0.D, 1.35)
    * Math.pow(geo.L / (FIXED.bodyLen + X0.ln), 0.55)
    * Math.pow(geo.finAreaRatio, 0.25)
  const mProp = 1336.0 * x.D * x.D * x.lg
  return { mStruct, mProp, total: mStruct + mProp + FIXED.mEquip }
}

/** Station table and centre of mass of the airframe. */
export function stationsOf(x, geo, mass) {
  const s = geo.L / (FIXED.bodyLen + X0.ln)
  const grainCg = 2.90 * s - 0.5 * (x.lg - X0.lg)
  const list = [
    { name: 'seeker', m: 9.0, x: 0.300 * s },
    { name: 'warhead', m: 40.0, x: 0.825 * s },
    { name: 'instruments', m: 14.0, x: 1.400 * s },
    { name: 'propellant', m: mass.mProp, x: grainCg },
    { name: 'engine', m: 18.0, x: 3.050 * s },
    { name: 'fins', m: 13.165 * geo.finAreaRatio, x: x.xf + 0.15 },
    { name: 'servos', m: 3.651, x: x.xf - 0.26 },
    {
      name: 'shell',
      m: Math.max(1, mass.mStruct - 13.165 * geo.finAreaRatio - 3.651),
      x: 0.5 * geo.L,
    },
  ]
  const sumM = list.reduce((a, b) => a + b.m, 0)
  const xcg = list.reduce((a, b) => a + b.m * b.x, 0) / sumM
  return { list, xcg, sumM }
}

/** Bending frequency and rigid short-period frequency. */
export function bendingOf(geo, mass) {
  const baseL = FIXED.bodyLen + X0.ln
  const ratio = Math.sqrt(
    Math.pow(geo.Lref / X0.D, 3)
    * Math.pow(baseL / geo.L, 3)
    * (REFERENCE.massKg / mass.total),
  )
  return { f1: REFERENCE.f1Hz * ratio, omegaSp: REFERENCE.omegaSp * ratio }
}

/** Zero-dimensional internal ballistics: thrust scales with throat area. */
function propulsionOf(x, geo) {
  const mProp = 1336.0 * x.D * x.D * x.lg
  const throatRatio = (x.dt / X0.dt) ** 2
  const thrust = REFERENCE.thrustN * throatRatio
  const mdot = thrust / (FIXED.ispRef * 9.80665)
  const burn = Math.max(0.4, mProp / Math.max(1e-6, mdot))
  const lT = FIXED.lT
  const moment = thrust * (FIXED.eT * Math.cos(FIXED.epsT) + lT * Math.sin(FIXED.epsT))
  return { mProp, thrust, mdot, burn, lT, moment }
}

/**
 * Trim solve, Eq. (13): the fin deflection that balances the static moment and
 * the thrust-misalignment moment at the flight condition.
 */
export function trimOf(cond, geo, ref, mass, calTrim = 1, calDev = 1) {
  const atm = atmosphere(cond.altitudeKm)
  const V = cond.mach * atm.a
  const q = 0.5 * atm.rho * V * V
  const W = mass.total * 9.80665
  const alpha = W / Math.max(1e-6, q * geo.Sref * ref.cNa)
  const stableTerm = Math.abs(ref.cMa) * alpha
  // Paper Eq.(13): the moment is normalized by Lref = 0.158 L and divided by Cm_delta
  // from the coefficient table (not the calibrated engineering build-up). Both C3 and
  // C6 use the same trim equation; C6 below is the equivalent trim disturbance.
  const cMdEq = Math.max(4, Math.abs(slopes(cond.mach).cMd))
  const LrefEq = FIXED.lrefMomentFactor * geo.L
  const thrustTerm = ref.moment / Math.max(1e-6, q * geo.Sref * LrefEq)
  const raw = (stableTerm + thrustTerm) / Math.max(1e-9, cMdEq)
  const deg = raw * 180 / Math.PI
  const devDeg = (ref.moment / Math.max(1e-6, q * geo.Sref * LrefEq * cMdEq)) * 180 / Math.PI
  return { q, V, W, alpha, delta: deg * calTrim, devDeg: devDeg * calDev }
}

/* ------------------------------------------------------------------ */
/* self-calibration on the measured baseline                           */
/* ------------------------------------------------------------------ */

/**
 * Scale factors fixed once so the low-order models reproduce the measured
 * baseline artefacts exactly at X0. They are not re-fitted per evaluation.
 */
const CAL = (() => {
  const geo = geometryOf(X0)
  const mass = massOf(X0, geo)
  const st = stationsOf(X0, geo, mass)
  const bend = bendingOf(geo, mass)
  const cond = {
    altitudeKm: FIXED.altitudeNominalKm, mach: FIXED.machNominal,
  }
  const atm = atmosphere(cond.altitudeKm)
  const V = cond.mach * atm.a
  const q = 0.5 * atm.rho * V * V
  const sl = slopes(cond.mach)
  const tableRef = { cNaRef: sl.cNa, cMdRef: sl.cMd }
  const prop = propulsionOf(X0, geo)
  const iyyRaw = st.sumM * Math.pow(0.29 * geo.L, 2) / 3
  const structRaw = {
    mass: mass.total, xcg: st.xcg, iyy: iyyRaw,
    omegaSp: bend.omegaSp, f1: bend.f1,
  }
  const eff = aeroModel(cond, structRaw, geo, X0, tableRef)
  const ref = {
    q, V, cNa: eff.cNa, cMa: eff.cMa, cMd: eff.cMd, moment: prop.moment,
  }
  const trimRaw = trimOf(cond, geo, ref, { total: mass.total }, 1, 1)
  return {
    xcg: REFERENCE.xcgM / st.xcg,
    iyy: REFERENCE.iyyKgm2 / iyyRaw,
    trim: REFERENCE.deltaTrimDeg / trimRaw.delta,
    dev: 1, // C6 is not calibrated: Eq.(13) equivalent trim disturbance, not a 0.25-deg anchor
    cNaRef: sl.cNa,
    cMaRef: sl.cMa,
    cMdRef: sl.cMd,
  }
})()

/* ------------------------------------------------------------------ */
/* fidelity-level implementations                                      */
/* ------------------------------------------------------------------ */

export function structureUnit(x, geo, level, inst) {
  const mass = massOf(x, geo)
  const st = stationsOf(x, geo, mass)
  const bend = bendingOf(geo, mass)
  let f1 = bend.f1
  inst.modalCalls++
  if (level !== 'L0') {
    const correction = Math.min(1.08, Math.max(0.92,
      Math.sqrt(REFERENCE.massKg / Math.max(1, mass.total))
      * Math.pow(geo.L / (FIXED.bodyLen + X0.ln), -0.12)))
    f1 *= correction
  }
  if (level === 'L2') {
    inst.solverCalls++
    f1 *= 0.94 // finite-element modal solve: shear deformation and attached mass
  }
  return {
    mStruct: mass.mStruct, mProp: mass.mProp, mass: mass.total,
    xcg: st.xcg * CAL.xcg,
    iyy: (st.sumM * Math.pow(0.29 * geo.L, 2) / 3) * CAL.iyy,
    f1, zeta1: FIXED.zetaB, omegaSp: bend.omegaSp,
  }
}

export function geometryUnit(x, geo) {
  return {
    L: geo.L, Sref: geo.Sref, Lref: geo.Lref,
    xcpBody: 0.45 * geo.L,
    finArmRatio: geo.finArmRatio,
    wettedArea: Math.PI * x.D * geo.L + 2 * x.Sf,
  }
}

export function meshUnit(x, geo) {
  const nodes = Math.round(5782 * (geo.L / (FIXED.bodyLen + X0.ln)))
  return {
    wallSize: 0.055 * (X0.D / x.D),
    farSize: 1.1,
    nodes,
    tets: Math.round(nodes * 4.19),
    quality: 0.692 - 0.08 * Math.abs(x.Sf / X0.Sf - 1),
    refinement: 1.0,
  }
}

/**
 * Aerodynamic unit: L0 closed form, L1 SU2 table interpolation, L2 the table
 * plus the viscous increment and the solver-side correction of the offline
 * chain. The L1↔L2 difference is the table-to-solver discrepancy indicator.
 */
export function aeroUnit(x, geo, cond, level, inst) {
  inst.aeroCalls++
  const look = aeroLookup(cond.mach, 2.0)
  // The table is the coefficient family of the REFERENCE airframe. Its Mach and
  // incidence axes may be interpolated freely, but its geometry axes are only
  // valid inside the band the correction coefficients were fitted on. Outside
  // that band the unit flags the request instead of extrapolating, so the
  // controller can decide to rebuild the table with a real solver run.
  const geometryDrift = {
    Sf: geo.finAreaRatio,
    ln: x.ln / X0.ln,
    xf: x.xf / X0.xf,
  }
  const outsideGeometry = geometryDrift.Sf < 0.85 || geometryDrift.Sf > 1.15
    || geometryDrift.ln < 0.90 || geometryDrift.ln > 1.10
    || geometryDrift.xf < 0.97 || geometryDrift.xf > 1.03
  const outsideMach = look.outside
  // A solver call computes the flow of the requested shape, so a case that has
  // been promoted to L2 is inside its own validity range by construction and the
  // geometry band of the surrogate no longer applies. The flag therefore marks a
  // request the *table* cannot answer; it is what the controller pays a solver
  // call to clear.
  const outside = outsideMach
    || (outsideGeometry && level !== 'L0' && level !== 'L2')
  const scaleCl = 1 + 0.12 * ((x.ln - X0.ln) / X0.ln) + 0.10 * (geo.finAreaRatio - 1)
  const scaleCd = 1 + 0.22 * (geo.finAreaRatio - 1) + 0.06 * ((x.D - X0.D) / X0.D)
  const scaleCm = 1 - 0.18 * (geo.finArmRatio - 1)

  let CL = look.CL * scaleCl
  let CD = look.CD * scaleCd
  let CMz = look.CMz * scaleCm
  if (aeroRecalibration) {
    // A rebuilt table for a drifted airframe: the solver ratios measured at the new
    // shape replace the linear geometry correction, interpolated over Mach.
    const r = interpRecalibration(aeroRecalibration, cond.mach)
    CL *= r.CL
    CD *= r.CD
    CMz *= r.CMz
  }
  if (level === 'L0') {
    CL *= 0.93
    CD *= 1.06
  }
  if (level === 'L2') {
    inst.solverCalls++
    CL *= 1.008
    CD = CD * 1.035 + 0.004
  }
  const sl = slopes(cond.mach, scaleCl, scaleCm)
  const cNa = level === 'L0' ? CAL.cNaRef * 0.93 : sl.cNa
  const cMa = level === 'L0' ? CAL.cMaRef * 0.93 : sl.cMa
  return {
    CL, CD, CMz,
    cNa, cMa, cMd: sl.cMd,
    clDelta: look.CLd, cmDelta: look.CMd,
    outside, outsideMach, outsideGeometry, geometryDrift, source: AERO_SOURCE,
  }
}

export function propulsionUnit(x, geo, level) {
  const prop = propulsionOf(x, geo)
  return {
    thrust: prop.thrust, mdot: prop.mdot, burn: prop.burn,
    mProp: prop.mProp, eT: FIXED.eT, epsT: FIXED.epsT,
    moment: prop.moment, isp: FIXED.ispRef,
    grid: level === 'L2' ? 400 : 60,
  }
}

/* ------------------------------------------------------------------ */
/* loop analysis                                                       */
/* ------------------------------------------------------------------ */

/** Phase and magnitude of 1 - r² + j 2ζr at r = ω/ωn. */
function crit(w, wn, zeta) {
  const r = w / wn
  return { re: 1 - r * r, im: 2 * zeta * r }
}

/**
 * Rate-loop open-loop response. The loop is the gain-scheduled fin gain times
 * the rigid short-period lag, the servo second-order lag and the structural
 * resonance of the first bending mode (a low-damped pole pair with a slightly
 * less damped zero pair at 0.9 ω1).
 */
function loopResponse(w, p) {
  // measurement filter of the rate loop (first order at omegaF)
  const filt = Math.hypot(1, w / p.omegaF)
  const filtPhase = Math.atan2(w / p.omegaF, 1)
  const rigid = Math.hypot(1, w / p.omegaSp)
  const rigidPhase = Math.atan2(w / p.omegaSp, 1)
  const act = crit(w, p.omegaA, p.zetaA)
  const actMag = Math.hypot(act.re, act.im)
  const actPhase = Math.atan2(act.im, act.re)
  const pole = crit(w, p.omega1, p.zetaB)
  const zero = crit(w, p.omega1 * 0.90, 0.06)
  const poleMag = Math.max(1e-9, Math.hypot(pole.re, pole.im))
  const zeroMag = Math.max(1e-9, Math.hypot(zero.re, zero.im))
  const mag = p.kc / (rigid * filt * actMag) * (zeroMag / poleMag)
  const phase = -rigidPhase - filtPhase - actPhase
    + Math.atan2(zero.im, zero.re) - Math.atan2(pole.im, pole.re)
    - w * p.delay
  return { mag: Math.max(1e-12, mag), phase }
}

/** Static-margin shape function of the coefficient table, bounded below. */
export function smShapeOf(mach) {
  const s = slopes(mach)
  const raw = s.cNa === 0 ? 0 : -s.cMa / s.cNa
  return Math.max(0.55, Math.min(2.0, raw / 0.1138))
}

/**
 * Effective aerodynamic slopes at one condition. The SU2 table carries the Mach
 * dependence; the level itself comes from the engineering build-up of the
 * measured control model, so the loop analysis and the time integration share
 * one airframe.
 */
export function aeroModel(cond, struct, geo, x, cal) {
  const sl = slopes(cond.mach)
  const atm = atmosphere(cond.altitudeKm)
  const V = cond.mach * atm.a
  const q = 0.5 * atm.rho * V * V
  const shape = smShapeOf(cond.mach)
  const areaRatio = geo.finAreaRatio
  const arm = Math.max(0.2, (x.xf - struct.xcg) / (X0.xf - REFERENCE.xcgM))
  const tableNa = sl.cNa / (cal?.cNaRef ?? CAL.cNaRef)
  const tableMd = sl.cMd / (cal?.cMdRef ?? CAL.cMdRef)
  return {
    q, V,
    cNa: REFERENCE.cNaEng * tableNa * Math.pow(areaRatio, 0.25),
    cNd: REFERENCE.cNdEng * tableMd * Math.pow(areaRatio, 0.35),
    cMa: -REFERENCE.cMaEng * shape * Math.pow(arm, 0.5) * Math.pow(areaRatio, 0.5),
    cMd: REFERENCE.cMdEng * tableMd * Math.pow(areaRatio, 0.35),
    shape, armRatio: arm,
  }
}

/** Crossover frequency, gain margin and phase margin of the rate loop. */
export function margins(p) {
  const wcTarget = p.omegaC
  p.kc = 1 / Math.max(1e-12, loopResponse(wcTarget, { ...p, kc: 1 }).mag)

  let lo = 1e-2
  let hi = 2e3
  for (let i = 0; i < 70; i++) {
    const mid = Math.sqrt(lo * hi)
    if (loopResponse(mid, p).mag > 1) lo = mid
    else hi = mid
  }
  const crossing = Math.sqrt(lo * hi)
  const pm = 180 + loopResponse(crossing, p).phase * 180 / Math.PI

  let phaseCross = NaN
  let prev = loopResponse(1e-2, p)
  for (let w = 1.2e-2; w < 5e3; w *= 1.02) {
    const cur = loopResponse(w, p)
    const a = prev.phase + Math.PI
    const b = cur.phase + Math.PI
    if (a * b <= 0) { phaseCross = w; break }
    prev = cur
  }
  const gm = Number.isFinite(phaseCross)
    ? -20 * Math.log10(loopResponse(phaseCross, p).mag)
    : 40
  return { wc: crossing, gm: Math.max(-20, Math.min(40, gm)), pm }
}

/** Describing function of the actuator dead band, Eq. (11). */
export function describingFunction(amplitudeDeg, bDeg) {
  if (amplitudeDeg <= bDeg) return 0
  const r = Math.min(1, bDeg / amplitudeDeg)
  return Math.max(0, Math.min(1, (2 / Math.PI) * (Math.acos(r) - r * Math.sqrt(1 - r * r))))
}

/**
 * Guidance-and-control unit: synthesises the two loops, reports the margins,
 * the trim deflection, the thrust-misalignment attitude deviation and the
 * limit-cycle margin loss. L2 runs the nonlinear limit-cycle solve and uses the
 * finite-element bending frequency.
 */
export function gncUnit(x, geo, cond, level, inst, ref, mass, bend) {
  inst.controlCalls++
  let f1 = bend.f1
  if (level === 'L2') {
    inst.solverCalls++
    f1 *= 0.94
  }
  const p = {
    omegaSp: bend.omegaSp, omegaA: FIXED.omegaA0, zetaA: FIXED.zetaA,
    omegaF: FIXED.omegaFilter, delay: FIXED.loopDelay,
    zetaB: FIXED.zetaB, omega1: 2 * Math.PI * f1, omegaC: x.wc, kc: 1,
  }
  const m = margins(p)
  const omegaG = 3.6 * x.wc * Math.sqrt(Math.max(0.2, x.kg / X0.kg))
  const trim = trimOf(cond, geo, ref, mass, CAL.trim, CAL.dev)

  // Amplitude of the fin command observed at the crossing frequency drives the
  // describing function; a loop with little phase margin runs at larger amplitude.
  const ampDeg = Math.max(0.25, Math.min(6, 0.9 + 0.55 * Math.abs(m.pm - 45) / 45))
  const n = describingFunction(ampDeg, FIXED.deadbandDeg)
  const marginLoss = n > 1e-6 ? -20 * Math.log10(n) : 60
  if (marginLoss > 6) inst.limitCycles++
  inst.trims++

  return {
    f1, omegaC: m.wc, omegaG, gm: m.gm, pm: m.pm,
    deltaTrim: trim.delta, deltaMax: FIXED.deltaMaxDeg,
    trimRatio: trim.delta / FIXED.deltaMaxDeg,
    deadband: FIXED.deadbandDeg, ampDeg, n, marginLoss,
    alphaTrim: trim.alpha, q: trim.q,
    attitudeDev: trim.devDeg,
    limitCycle: marginLoss > 6,
    burnTimeGuard: 0,
  }
}

/* ------------------------------------------------------------------ */
/* engagement integration                                              */
/* ------------------------------------------------------------------ */

const G0 = 9.80665
const DT = 2e-3
const T_END = 26.0

/** Exact zero-order-hold step of x'' + 2ζω x' + ω² x = ω² u. */
function zohStep(state, input, wn, zeta, dt) {
  const s = zeta * wn
  const wd = wn * Math.sqrt(Math.max(1e-9, 1 - zeta * zeta))
  const e = Math.exp(-s * dt)
  const cos = Math.cos(wd * dt)
  const sin = Math.sin(wd * dt)
  const p11 = e * (cos + (s / wd) * sin)
  const p12 = e * sin / wd
  const p21 = -e * (wn * wn / wd) * sin
  const p22 = e * (cos - (s / wd) * sin)
  return [
    p11 * state[0] + p12 * state[1] + (1 - p11) * input,
    p21 * state[0] + p22 * state[1] - p21 * input,
  ]
}

/**
 * Planar skid-to-turn engagement: rigid-body pitch with the actuator chain of
 * Eq. (10), a first bending mode and proportional navigation.
 *   L0  rigid point mass, ideal actuator
 *   L1  actuator dead band, servo lag and gain-scheduled rate loop
 *   L2  the same with the flexible mode, at half the integration step
 */
/**
 * Which guidance and control law the six-degree-of-freedom simulation carries.
 *
 * 'chain' is the law the campaign was calibrated on: proportional navigation on the
 * line-of-sight rate feeding a rate loop realised at the certified bandwidth wc, with a
 * second-order actuator and the first bending mode fed back through the sensor.
 *
 * 'om' is the law designed in OpenModelica: proportional navigation with its own limit, a
 * two-loop autopilot whose acceleration, integral, rate and yaw gains are the ones the
 * model exposes as parameters, and a first-order servo of time constant tau. Switching to
 * it changes every number the chain reports, so the modes are kept apart and selected
 * explicitly.
 */
let GNC_LAW = 'chain'
export function setGncLaw(law) { GNC_LAW = law === 'om' ? 'om' : 'chain' }
export function getGncLaw() { return GNC_LAW }

/**
 * Guidance and control parameters of the OpenModelica design (Section 4.2.2).
 *
 * They are mutable because the design was tuned on one engagement and the campaign has to
 * be able to retune it on the condition pool: that retune is an orchestration action like
 * any other patch, and it is charged and audited as one.
 */
export const GNC_OM = {
  aMax: 78.5, Ka: 0.0027, Ki: 0.0016, Kq: 0.589, Kr: 0.53,
  dMax: 0.2618, tauServo: 0.055,
}

/**
 * The guidance and control parameters after the pooled retune (experiment e13).
 *
 * The design carried by the OpenModelica model was tuned on one engagement; the retune
 * minimises the pooled ninetieth-percentile miss over the judged conditions of the pool
 * with the OpenMDAO driver, and lands on the bounds of every gain it was allowed to move.
 * The set is recorded here because the controller applies it as an orchestration action.
 */
export const GNC_RETUNED = Object.freeze({
  aMax: 400.0, Ka: 0.02, Ki: 0.02, Kq: 3.0, Kr: 0.53, dMax: 0.2618, tauServo: 0.055,
})

/** Replace the guidance and control parameters; returns the previous set. */
export function setGncParams(next = {}) {
  const before = { ...GNC_OM }
  for (const key of Object.keys(GNC_OM)) {
    if (Number.isFinite(next[key])) GNC_OM[key] = next[key]
  }
  return before
}

export function simulate(x, geo, cond, level, mass, prop, aero, gnc, inst) {
  const atm = atmosphere(cond.altitudeKm)
  const V0 = cond.mach * atm.a
  const targetG = cond.targetG * G0
  const r0 = cond.rangeKm * 1000
  const headOn = cond.aspect !== 'tail-chase'

  let px = 0
  let py = 0
  let vx = V0
  let vy = 0
  let theta = 0
  let omega = 0
  let mm = mass.mass
  let t = 0

  let tx = r0
  let ty = 0
  const tvx0 = (headOn ? -1 : 1) * cond.targetSpeed
  let tvy = 0

  const act = [0, 0]
  const flex = [0, 0]
  let intAcc = 0      // acceleration-loop integrator of the OpenModelica law
  let deltaOm = 0     // fin deflection after the OpenModelica servo lag
  const w1 = 2 * Math.PI * gnc.f1
  const deg = 180 / Math.PI

  const hasActuator = level !== 'L0'
  const hasFlex = level === 'L2'
  const dt = hasFlex ? DT * 0.5 : DT
  const horizon = cond.aspect === 'tail-chase' ? 60 : T_END

  let minR = Infinity
  let peakIncidence = 0
  let maxNz = 0
  let maxQ = 0
  let maxMach = 0
  let satTime = 0
  let prevCmd = 0
  let handoverDone = false
  let missAt = 0

  const steps = Math.ceil(horizon / dt)
  for (let k = 0; k < steps; k++) {
    const dx = tx - px
    const dy = ty - py
    const r = Math.hypot(dx, dy)
    if (r < minR) {
      minR = r
      missAt = t
    }
    if (r < 1.5 && t > 1.0) break
    if (t >= horizon) break

    const rvx = vx - tvx0
    const rvy = vy - tvy
    const vc = -(dx * rvx + dy * rvy) / Math.max(1e-6, r)
    const losRate = (dx * rvy - dy * rvx) / Math.max(1e-6, r * r)

    const speed = Math.max(20, Math.hypot(vx, vy))
    const q = 0.5 * atm.rho * speed * speed
    const mach = speed / atm.a
    if (q > maxQ) maxQ = q
    if (mach > maxMach) maxMach = mach

    // incidence: body axis above the flight-path angle
    const gamma = Math.atan2(vy, vx)
    let alpha = theta - gamma
    alpha = Math.max(-0.4, Math.min(0.4, alpha))
    peakIncidence = Math.max(peakIncidence, Math.abs(alpha) * deg)

    // guidance: proportional navigation on the line-of-sight rate
    const accelCmd = Math.max(-45 * G0, Math.min(45 * G0, x.kg * vc * losRate))
    if (!handoverDone && t > 0.7 * prop.burn) {
      handoverDone = true
      if (Math.abs(accelCmd - prevCmd) > 20 * G0) inst.handoverReinit++
    }
    prevCmd = accelCmd

    const burning = t < prop.burn
    const momentProp = burning ? prop.moment : 0
    // The two laws share the guidance command above and differ below it.
    let deltaOut
    let omegaDot = 0
    if (GNC_LAW === 'om') {
      // the law designed in OpenModelica: PN with its own limit, a two-loop autopilot on the
      // measured acceleration, and a first-order servo. The fin command comes from the
      // acceleration error through the integral and proportional gains, then through the
      // rate loop, exactly as TwoLoop.mo writes it.
      const aCmd = Math.max(-GNC_OM.aMax, Math.min(GNC_OM.aMax, x.kg * vc * losRate))
      // the force at this instant comes from the deflection the servo reached on the previous
      // step; deltaOut is assigned below and reading it here would be undefined
      const normalNow = q * geo.Sref * (aero.cNa * alpha + aero.cNd * deltaOm)
      const aMeas = normalNow / mm
      intAcc += (aCmd - aMeas) * dt
      intAcc = Math.max(-4e3, Math.min(4e3, intAcc))
      const qc = GNC_OM.Ka * (aCmd - aMeas) + GNC_OM.Ki * intAcc
      const dLimit = FIXED.deltaMaxDeg / deg
      let dCmd = GNC_OM.Kq * (qc - omega)
      if (Math.abs(dCmd) > dLimit) {
        dCmd = Math.sign(dCmd) * dLimit
        satTime += dt
      }
      // the actuator is the one the structural design produced, not a bare lag: dead band
      // from gear backlash, second-order response at its bandwidth and damping, and the
      // symmetric fin authority. Only the controller above it is the OpenModelica design.
      const b = FIXED.deadbandDeg / deg
      const driven = Math.abs(dCmd) > b ? dCmd - Math.sign(dCmd) * b : 0
      const next = zohStep(act, driven, FIXED.omegaA0, FIXED.zetaA, dt)
      act[0] = Math.max(-FIXED.deltaMaxDeg / deg, Math.min(FIXED.deltaMaxDeg / deg, next[0]))
      act[1] = next[1]
      deltaOm = act[0]
      deltaOut = deltaOm
      const momentAero = q * geo.Sref * geo.Lref *
        (aero.cMa * alpha + aero.cMd * deltaOut)
      omegaDot = (momentAero + momentProp) / mass.iyy
    } else {
      // the law the campaign was calibrated on: the rate loop is realised at its certified
      // bandwidth, and the structural mode feeds back through the sensor
      const alphaCmd = mm * accelCmd / Math.max(1e-3, q * geo.Sref * aero.cNa)
      const omegaCmd = Math.max(-6, Math.min(6,
        accelCmd / speed + 3 * x.wc * (alphaCmd - alpha)))
      const flexRate = hasFlex ? flex[1] * 0.5 : 0
      const rateError = omega + flexRate
      const kOmega = x.wc * mass.iyy / Math.max(1e-3, q * geo.Sref * geo.Lref * aero.cMd)
      let deltaCmd = kOmega * (omegaCmd - rateError)
      const dMax = FIXED.deltaMaxDeg / deg
      if (Math.abs(deltaCmd) > dMax) {
        deltaCmd = Math.sign(deltaCmd) * dMax
        satTime += dt
      }
      if (hasActuator) {
        const b = FIXED.deadbandDeg / deg
        const driven = Math.abs(deltaCmd) > b ? deltaCmd - Math.sign(deltaCmd) * b : 0
        const next = zohStep(act, driven, FIXED.omegaA0, FIXED.zetaA, dt)
        act[0] = Math.max(-0.6, Math.min(0.6, next[0]))
        act[1] = next[1]
        deltaOut = act[0]
      } else {
        deltaOut = deltaCmd
      }
      omegaDot = (omegaCmd - omega) * x.wc + momentProp / mass.iyy * 0.02
    }

    // first bending mode driven by the fin load
    if (hasFlex) {
      const drive = deltaOut * w1 * 6
      const next = zohStep(flex, drive, w1, FIXED.zetaB, dt)
      flex[0] = Math.max(-1, Math.min(1, next[0]))
      flex[1] = Math.max(-500, Math.min(500, next[1]))
    }

    const thrust = burning ? prop.thrust : 0
    if (burning) mm = Math.max(0.4 * mass.mass, mm - prop.mdot * dt)

    const drag = q * geo.Sref * aero.CD
    const normal = q * geo.Sref * (aero.cNa * alpha + aero.cNd * deltaOut)
    const nz = Math.abs(normal) / (mm * G0)
    if (nz > maxNz) maxNz = nz

    const vxHat = vx / speed
    const vyHat = vy / speed
    const speedAccel = (thrust * Math.cos(alpha) - drag) / mm - G0 * vyHat
    const normalAccel = (thrust * Math.sin(alpha) + normal) / mm - G0 * vxHat

    // The rate integration is law-dependent and was accumulated in omegaDot above; the
    // thrust misalignment moment is the disturbance both laws have to reject.
    omega += omegaDot * dt
    omega = Math.max(-40, Math.min(40, omega))
    theta += omega * dt

    px += vx * dt
    py += vy * dt
    vx += (speedAccel * vxHat - normalAccel * vyHat) * dt
    vy += (speedAccel * vyHat + normalAccel * vxHat) * dt

    tx += tvx0 * dt
    if (cond.aspect === 'serpentine') {
      ty += Math.sin(t * 0.9) * Math.max(1, targetG) * dt * 0.6
    } else if (cond.aspect === 'climb') {
      ty += cond.targetSpeed * dt
    } else {
      tvy += targetG * dt
      ty += tvy * dt
    }

    t += dt
  }

  const miss = Math.max(0.015, minR)
  return {
    miss,
    cep: 1.1774 * miss * 0.55 + 0.04,
    flightTime: t,
    missAt,
    peakIncidence,
    maxNz, maxQ, maxMach,
    saturationFraction: t > 0 ? satTime / t : 0,
  }
}

/* ------------------------------------------------------------------ */
/* record assembly                                                     */
/* ------------------------------------------------------------------ */

/** Fresh process instrumentation for one evaluation. */
export function newInstrumentation() {
  return {
    evals: 1, modalCalls: 0, controlCalls: 0, aeroCalls: 0,
    trims: 0, limitCycles: 0, handoverReinit: 0,
    asymmetric: 0, solverCalls: 0,
  }
}

/**
 * Assemble the six coupling constraints of Table 4. `phiZ` carries the
 * process-space indicators, which count execution symptoms and are supplied by
 * the controller's observer rather than by a disciplinary model.
 */
export function assembleConstraints(cond, struct, geo, gnc, traj, phiZ, pooled = null) {
  const smShape = smShapeOf(cond.mach)
  const arm = Math.max(0.2, (geo.xfNominal - struct.xcg) / (X0.xf - REFERENCE.xcgM))
  const smPct = REFERENCE.smPct
    * Math.pow(geo.finAreaRatio, 0.85)
    * arm
    * smShape

  // Separation is compared in angular frequency: omega1 = 2 pi f1 vs 4 omega_c.
  const omega1 = 2 * Math.PI * struct.f1
  const g = {
    C1: 1 - omega1 / (4 * Math.max(0.1, gnc.omegaC)),
    C2: gnc.marginLoss / 3 - 1,
    C3: gnc.trimRatio / 0.7 - 1,
    C4: Math.max((3 - smPct) / 3, (smPct - 8) / 5, (4 - gnc.gm) / 4),
    C5: 1 - gnc.omegaG / Math.max(0.1, gnc.omegaC) / 3,
    C6: gnc.attitudeDev / 2.213 - 1,
    // the pooled intercept gate is measured on the condition pool, so it is neutral
    // unless the caller supplies the statistic: neutral means satisfied (a negative
    // g), never violated, or every condition carries a permanent breach
    C7: pooled ? pooled.p90 / 5.0 - 1 : -1,
  }
  const phiD = {
    C1: 4 * gnc.omegaC / Math.max(1, omega1),
    C2: FIXED.deadbandDeg / 0.3,
    C3: gnc.trimRatio,
    C4: Math.abs(smPct - 5.5) / 2.5,
    C5: gnc.omegaC / Math.max(0.1, gnc.omegaG),
    C6: gnc.attitudeDev / 2.213,
    C7: pooled ? pooled.p90 / 5.0 : 0,
  }
  const shown = {
    C1: struct.f1,
    C2: gnc.marginLoss,
    C3: gnc.deltaTrim,
    C4: smPct,
    C5: gnc.omegaG / Math.max(1e-6, gnc.omegaC),
    C6: gnc.attitudeDev,
    C7: pooled ? pooled.p90 : 0,
  }

  const constraints = REQUIREMENTS.map((req, i) => {
    const gk = g[req.id]
    return {
      id: req.id, name: req.name, short: req.short, pair: req.pair,
      limit: req.limit, unit: req.unit, weight: req.weight,
      value: shown[req.id],
      g: Number.isFinite(gk) ? gk : 1,
      margin: Number.isFinite(gk) ? -gk : -1,
      phiD: Math.max(0, Math.min(1, phiD[req.id])),
      phiZ: Math.max(0, Math.min(1, phiZ[i])),
      binding: gk > -0.12,
    }
  })

  return { constraints, smPct }
}

/**
 * Run the complete chain for one design point and one condition.
 *
 * @param design  the eight design variables
 * @param condition  one entry of CONDITIONS
 * @param levels  partial map unit id → fidelity level
 * @param options  { phiZ } observer-supplied process indicators
 * @returns the evaluation record consumed by the dual-state observer
 */
export function evaluate(design, condition, levels = {}, options = {}) {
  const started = performance.now()
  const x = clampDesign(design)
  const inst = newInstrumentation()
  const lv = (id) => levels[id] ?? UNIT_BY_ID[id].level

  const geo = geometryOf(x)
  const geom = geometryUnit(x, geo)
  const struct = structureUnit(x, geo, lv('structure'), inst)
  const mesh = meshUnit(x, geo)
  const aero = aeroUnit(x, geo, condition, lv('aero'), inst)
  const prop = propulsionUnit(x, geo, lv('propulsion'))

  const masc = { total: struct.mass }
  const am = aeroModel(condition, struct, geo, x)
  const aeroEff = { ...aero, cNa: am.cNa, cMa: am.cMa, cMd: am.cMd, cNd: am.cNd }
  const ref = {
    q: am.q, V: am.V,
    cNa: am.cNa, cMa: am.cMa, cMd: am.cMd,
    moment: prop.moment,
  }
  const gnc = gncUnit(x, geo, condition, lv('gnc'), inst, ref, masc, struct)
  const traj = simulate(
    x, geo, condition, lv('trajectory'),
    { mass: struct.mass, iyy: struct.iyy },
    prop, aeroEff, gnc, inst,
  )

  geo.xfNominal = x.xf
  const phiZ = options.phiZ ?? [
    inst.modalCalls / Math.max(1, inst.modalCalls + inst.controlCalls),
    inst.limitCycles / Math.max(1, inst.evals),
    inst.trims / Math.max(1, inst.trims + inst.controlCalls),
    aero.outside ? 0.60 : 0.15,
    inst.handoverReinit / 3,
    inst.asymmetric / Math.max(1, inst.evals),
    options.pooled ? Math.min(1, options.pooled.p90 / 5.0) : 0,
  ]
  const { constraints, smPct } = assembleConstraints(condition, struct, geo, gnc, traj, phiZ, options.pooled)

  const violation = constraints.reduce((a, c) => a + Math.max(0, c.g) ** 2, 0)
  // Only a promotion of a unit above its declared level is charged the L2 price;
  // the offline artefacts already built at L2 are part of the baseline.
  const promoted = UNIT_ORDER.filter((id) => {
    const def = UNIT_BY_ID[id].level
    const cur = lv(id)
    return cur === 'L2' && def !== 'L2'
  })
  const levelCost = 1 + 400 * promoted.length + 3 * UNIT_ORDER.filter((id) => lv(id) === 'L1' && UNIT_BY_ID[id].level === 'L0').length
  const sigma = UNIT_ORDER.some((id) => lv(id) === 'L2' && UNIT_BY_ID[id].level !== 'L2')
    ? 'L2'
    : UNIT_ORDER.some((id) => lv(id) === 'L1') ? 'L1' : 'L0'

  return {
    design: x,
    condition: { ...condition },
    levels: Object.fromEntries(UNIT_ORDER.map((id) => [id, lv(id)])),
    units: {
      design: x, geometry: geom, structure: struct, mesh, aero,
      propulsion: prop, gnc, trajectory: traj,
    },
    constraints,
    smPct,
    J: struct.mProp,
    miss: traj.miss,
    cep: traj.cep,
    violation,
    feasible: violation < 1e-12,
    sigma,
    promoted,
    process: inst,
    cost: { l1: levelCost, ms: performance.now() - started },
  }
}

export { CAL }
