/**
 * Problem statement for the skid-to-turn AIM-7 Sparrow-class campaign.
 *
 * Baseline values follow Section 3.4 / Table 5 of the dual-state orchestration
 * manuscript and the artefacts already produced in this workspace by
 * FreeCAD + OpenSeesPy (`sc/modal_results.json`, `sc/control_results.json`),
 * SU2 (`aero/aero_table_su2.csv`) and MATLAB (`matlab_model/mc_miss.csv`).
 */

/** Design vector baseline (Section 3.4: eight design variables). */
export const X0 = Object.freeze({
  ln: 0.500,   // nose length                        [m]
  D: 0.203,    // body diameter                      [m]
  Sf: 0.3078,  // fin planform area, four surfaces   [m^2]
  xf: 3.320,   // fin leading-edge station           [m]
  lg: 1.900,   // grain length                       [m]
  dt: 0.075,   // nozzle throat diameter             [m]
  wc: 19.54,   // rate-loop bandwidth                [rad/s]
  kg: 4.00,    // guidance gain (navigation ratio)   [-]
})

/** Per-variable bounds and the finite-difference step of the search. */
export const XSPEC = Object.freeze({
  ln: { lo: 0.40, hi: 0.62, step: 0.01, unit: 'm', label: 'nose length' },
  D: { lo: 0.185, hi: 0.220, step: 0.002, unit: 'm', label: 'body diameter' },
  Sf: { lo: 0.240, hi: 0.400, step: 0.004, unit: 'm²', label: 'fin area' },
  xf: { lo: 3.10, hi: 3.44, step: 0.01, unit: 'm', label: 'fin station' },
  lg: { lo: 1.62, hi: 2.08, step: 0.02, unit: 'm', label: 'grain length' },
  dt: { lo: 0.068, hi: 0.082, step: 0.001, unit: 'm', label: 'throat diameter' },
  wc: { lo: 12.0, hi: 24.0, step: 0.25, unit: 'rad/s', label: 'rate-loop bandwidth' },
  kg: { lo: 3.0, hi: 5.5, step: 0.10, unit: '-', label: 'guidance gain' },
})

/** Variables in the order the search perturbs them. */
export const VAR_ORDER = Object.freeze(['ln', 'D', 'Sf', 'xf', 'lg', 'dt', 'wc', 'kg'])

/** Fixed airframe and environment constants (Table 5). */
export const FIXED = Object.freeze({
  bodyLen: 3.16,        // tube length behind the nose cone [m]
  mEquip: 81.0,         // seeker 9 + warhead 40 + instruments 14 + engine 18 [kg]
  servoTau: 0.055,      // servo time constant [s]
  zetaA: 0.7,           // actuator damping
  omegaA0: 60.0,        // actuator bandwidth [rad/s] (control_results.json)
  omegaFilter: 12.2,    // first-order measurement filter of the rate loop [rad/s]
  loopDelay: 0.006,     // rate-loop transport delay [s]
  deltaMaxDeg: 15.0,    // symmetric fin authority
  deadbandDeg: 0.10,    // gear backlash + clearance, half-width (control_results.json)
  zetaB: 0.015,         // bending damping (modal_results.json)
  cfThrust: 1.90,       // thrust coefficient
  ispRef: 95.5,         // reference specific impulse [s]
  eT: 0.004,            // lateral thrust offset [m] (paper: e = 4 mm, 1-sigma)
  epsT: 0.000872664626, // line-of-thrust misalignment, 0.05 deg [rad] (paper: 0.05 deg per axis)
  lT: 1.166,            // moment arm x_thr - x_cg = 3.45 - 2.284 [m] (paper declaration)
  lrefMomentFactor: 0.158, // Eq.(13)/(14) moment normalization Lref = 0.158 L = 0.578 m (Fig.14 script)
  machNominal: 1.80,
  altitudeNominalKm: 6.5,
  rangeNominalKm: 15.0,
  targetSpeedNominal: 300.0,
  cepSpec: 3.0,         // CEP requirement [m]
})

/**
 * Reference (baseline) behaviour reproduced from the measured artefacts, used
 * to self-calibrate the low-order disciplinary models: the model must return
 * these values at X0, and the campaign then perturbs them.
 */
export const REFERENCE = Object.freeze({
  massKg: 231.3410,
  xcgM: 2.28403,
  iyyKgm2: 207.00219,
  f1Hz: 46.63275,
  omegaSp: 14.46235,
  smPct: 4.41341,
  deltaTrimDeg: 0.87578,
  gmDb: 2.02193,
  pmDeg: 41.40050,
  propMassKg: 104.6,
  thrustN: 33800.0,
  burnTimeS: 2.90,
  cepM: 0.55,
  // engineering build-up slopes of the measured control model; the SU2 table
  // supplies only their Mach dependence
  cNaEng: 81.60,
  cNdEng: 30.30,
  cMaEng: 65.05,
  cMdEng: 42.39,
})

/**
 * Requirement table: the six binding coupling constraints of Table 4 with the
 * weights fixed at campaign start from the requirement table (`wk` of Eq. 4).
 */
export const REQUIREMENTS = Object.freeze([
  {
    id: 'C1', name: 'Bending frequency', short: 'f₁ vs ω_c', pair: 'structure–control',
    limit: 'f₁ ≥ 4 ω_c', unit: 'Hz', weight: 1.00,
  },
  {
    id: 'C2', name: 'Actuator free play', short: 'dead band', pair: 'structure–control',
    limit: 'equiv. dead band < 0.3°, margin loss < 3 dB', unit: 'dB', weight: 0.90,
  },
  {
    id: 'C3', name: 'Trim authority', short: 'δ_trim', pair: 'structure–control',
    limit: 'δ_trim < 0.7 δ_max', unit: 'deg', weight: 0.85,
  },
  {
    id: 'C4', name: 'Static margin', short: '3 % ≤ SM ≤ 8 %', pair: 'aerodynamics–control',
    limit: '3 % ≤ SM ≤ 8 % of L, gain margin ≥ 4 dB', unit: '%', weight: 1.00,
  },
  {
    id: 'C5', name: 'Time-scale separation', short: 'ω_g / ω_c', pair: 'control–guidance',
    limit: 'ω_g / ω_c ≥ 3', unit: '-', weight: 0.80,
  },
  {
    id: 'C6', name: 'Thrust misalignment', short: 'Δθ', pair: 'propulsion–control',
    limit: 'attitude deviation < 2.213° (two-axis 1-sigma)', unit: 'deg', weight: 0.75,
  },
  {
    id: 'C7', name: 'Pooled intercept gate', short: 'p90 miss', pair: 'guidance–structure',
    limit: 'p90 miss ≤ 5 m over the judged pool', unit: 'm', weight: 0.95,
  },
])

/** Controller calibration (Section 3.3.1). */
export const CONTROL = Object.freeze({
  thetaE: 0.60,          // escalation threshold θe
  thetaP: 0.45,          // patch threshold θp
  hysteresis: 2,         // evaluations inhibited after a patch
  patchBudget: 6,        // patches per campaign
  maxPatchSize: 3,       // |Vπ| ≤ 3
  escalateCost: 400,     // L1-equivalents charged per L2 promotion
  l2Levels: ['L2'],
})

/** Cost accounting, in L1-equivalents (Section 4.1). */
export const COST = Object.freeze({
  L0: 1,
  L1: 4,
  L2: 400,
  evaluate: 1,
})

/** Fidelity ladder. */
export const LEVELS = Object.freeze(['L0', 'L1', 'L2'])

/**
 * The 53 representative conditions of Table 6: groups A–H single-axis
 * variations about the baseline engagement, group I a 5×6 launch grid.
 */
function grid() {
  const alts = [3.0, 5.0, 6.5, 9.0, 11.0]
  const machs = [0.7, 0.9, 1.1, 1.4, 1.8, 1.9]
  const out = []
  for (const alt of alts) for (const ma of machs) {
    out.push({
      id: `I-${alt.toFixed(1)}-${ma.toFixed(1)}`, group: 'I',
      altitudeKm: alt, mach: ma, rangeKm: 15.0,
      targetSpeed: 300.0, targetG: 0.0, aspect: 'head-on',
    })
  }
  return out
}

const BASE = Object.freeze({
  altitudeKm: 6.5, mach: 1.8, rangeKm: 15.0, targetSpeed: 300.0, targetG: 0.0, aspect: 'head-on',
})

function cond(group, id, patch) {
  return { id: `${group}-${id}`, group, ...BASE, ...patch }
}

export const CONDITIONS = Object.freeze([
  // A launch range 8–22 km
  cond('A', '08km', { rangeKm: 8.0 }),
  cond('A', '15km', { rangeKm: 15.0 }),
  cond('A', '22km', { rangeKm: 22.0 }),
  // B target altitude 3.0–11 km
  cond('B', '03km', { altitudeKm: 3.0, targetSpeed: 300 }),
  cond('B', '065km', { altitudeKm: 6.5 }),
  cond('B', '11km', { altitudeKm: 11.0 }),
  // C head-on target speed 150–420 m/s
  cond('C', '150', { targetSpeed: 150.0 }),
  cond('C', '300', { targetSpeed: 300.0 }),
  cond('C', '420', { targetSpeed: 420.0 }),
  // D tail-chase speed 180–240 m/s
  cond('D', '180', { aspect: 'tail-chase', targetSpeed: 180.0 }),
  cond('D', '210', { aspect: 'tail-chase', targetSpeed: 210.0 }),
  cond('D', '240', { aspect: 'tail-chase', targetSpeed: 240.0 }),
  // E head-on manoeuvre 1.5 and 3.0 g, plus the 5.0 g case of the registered set
  cond('E', '15g', { aspect: 'head-on', targetG: 1.5 }),
  cond('E', '30g', { aspect: 'head-on', targetG: 3.0 }),
  cond('E', '50g', { aspect: 'head-on', targetG: 5.0 }),
  // F sustained lateral manoeuvre 2.0–3.06 g (outside declared envelope)
  cond('F', '20g', { aspect: 'lateral', targetG: 2.0 }),
  cond('F', '25g', { aspect: 'lateral', targetG: 2.5 }),
  cond('F', '306g', { aspect: 'lateral', targetG: 3.06 }),
  // G vertical climb 120–200 m/s
  cond('G', '120', { aspect: 'climb', targetSpeed: 120.0 }),
  cond('G', '160', { aspect: 'climb', targetSpeed: 160.0 }),
  cond('G', '200', { aspect: 'climb', targetSpeed: 200.0 }),
  // H serpentine regression 0.6 and 1.0 g
  cond('H', '06g', { aspect: 'serpentine', targetG: 0.6 }),
  cond('H', '10g', { aspect: 'serpentine', targetG: 1.0 }),
  // I launch grid 5 × 6
  ...grid(),
])

/** Conditions registered rather than judged: outside the declared envelope. */
export const ENVELOPE_EXCLUDED = Object.freeze(['F-20g', 'F-25g', 'F-306g', 'E-50g'])

/** Standard atmosphere, 0–20 km. */
export function atmosphere(altitudeKm) {
  const h = Math.max(0, Math.min(20000, altitudeKm * 1000))
  const T = 288.15 - 0.0065 * h
  const p = 101325 * Math.pow(T / 288.15, 5.25588)
  const rho = p / (287.05 * T)
  const a = Math.sqrt(1.4 * 287.05 * T)
  return { T, p, rho, a, q: 0.5 * rho * a * a }
}

/** Clamp a design vector into its declared box. */
export function clampDesign(x) {
  const out = {}
  for (const key of VAR_ORDER) {
    const spec = XSPEC[key]
    const value = Number.isFinite(x[key]) ? x[key] : X0[key]
    out[key] = Math.min(spec.hi, Math.max(spec.lo, value))
  }
  return out
}

/** True when every component lies inside the declared box. */
export function insideBox(x) {
  return VAR_ORDER.every((key) => x[key] >= XSPEC[key].lo - 1e-9 && x[key] <= XSPEC[key].hi + 1e-9)
}
