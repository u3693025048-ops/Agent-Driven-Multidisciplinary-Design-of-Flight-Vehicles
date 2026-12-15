/**
 * Process lifecycle policy for the capability units.
 *
 * The rule, in one sentence: a tool is opened for one discipline and closed as soon as
 * that discipline's `result.json` has been read — unless a later unit of the *same plan*
 * still needs the same tool, in which case one session is kept warm and reused, and it
 * is closed again when the plan stops needing it.
 *
 * Only MATLAB is worth keeping. Its start-up is ~25 s and ~1 GB of resident memory on
 * this workstation (measured, not estimated), and three units — structure, propulsion
 * and guidance — run through it. Every other unit is hosted by a fresh `python.exe`,
 * `matlab.exe`-free process whose start-up is well under a second, so keeping it alive
 * would hold memory for no gain: those are always closed with the job.
 *
 * The policy is deliberately conservative:
 *   - a warm session is started only when a later unit of the plan needs it, so a single
 *     `mdo_engines unit=structure` call never pays for a resident session;
 *   - a plan that ends (`releaseAll`), an idle timeout, a failed host and a plugin
 *     shutdown all close it again;
 *   - the resident host also exits by itself when it has been idle for its own timeout,
 *     so a crashed Host process cannot leave a gigabyte behind.
 */

/**
 * The runtime behind each capability unit.
 *
 * `resident` marks the runtimes that can be kept warm and reused; `sidecarNames` are the
 * heavy child processes a one-shot job must not leave behind; `memoryNames` are the
 * images that make up a session's real memory footprint.
 */
export const ENGINE_RUNTIME = Object.freeze({
  design: { kind: 'python', tool: 'Gaphor', resident: false },
  geometry: { kind: 'freecad', tool: 'FreeCAD', resident: false, sidecarNames: ['FreeCADCmd.exe'] },
  structure: {
    kind: 'matlab', tool: 'MATLAB', resident: true, fn: 'structure_beam', memoryNames: ['MATLAB.exe'],
  },
  mesh: { kind: 'python', tool: 'Gmsh', resident: false },
  aero: { kind: 'python', tool: 'SU2', resident: false, sidecarNames: ['SU2_CFD.exe'] },
  propulsion: {
    kind: 'matlab', tool: 'MATLAB', resident: true, fn: 'propulsion_ballistics', memoryNames: ['MATLAB.exe'],
  },
  gnc: {
    kind: 'matlab', tool: 'MATLAB', resident: true, fn: 'gnc_loops', memoryNames: ['MATLAB.exe'],
  },
  trajectory: { kind: 'python', tool: 'JSBSim', resident: false },
  optimization: { kind: 'python', tool: 'OpenMDAO', resident: false },
})

/** Runtimes that can be kept warm between two units. */
export const RESIDENT_RUNTIMES = Object.freeze(
  Object.entries(ENGINE_RUNTIME).filter(([, r]) => r.resident).map(([unit]) => unit),
)

/** Policy defaults; every value is overridable from the bundle configuration. */
export const DEFAULT_LIFECYCLE = Object.freeze({
  resident: true,               // keep a tool warm when a later unit of the plan needs it
  idleTtlMs: 120000,            // hard bound on how long a warm session may sit idle
  maxWarm: 1,                   // at most one warm session at a time
  matlabIdleTimeoutMs: 180000,  // the host's own self-expiry, a backstop above the TTL
  matlabReadyTimeoutMs: 180000, // MATLAB start-up budget before falling back to one-shot
})

/** The runtime of one unit, or null when the unit is unknown. */
export function runtimeOf(unitId) {
  return ENGINE_RUNTIME[unitId] ?? null
}

/** Units of the plan that still need the same runtime as `unitId`. */
export function laterUnitsFor(unitId, remaining = []) {
  const runtime = runtimeOf(unitId)
  if (!runtime) return []
  return remaining.filter((u) => u !== unitId && runtimeOf(u)?.kind === runtime.kind)
}

/**
 * Fate of the tool process behind a finished unit.
 *
 * @param unitId     the unit that just finished
 * @param remaining  unit ids the plan still has to execute, in order
 * @param config     lifecycle configuration (see DEFAULT_LIFECYCLE)
 * @returns {{ keep: boolean, reason: string }}
 */
export function fateOf(unitId, remaining = [], config = DEFAULT_LIFECYCLE) {
  const runtime = runtimeOf(unitId)
  if (!runtime) return { keep: false, reason: `no runtime is registered for ${unitId}` }
  if (!runtime.resident) {
    return {
      keep: false,
      reason: `${runtime.tool} is a one-shot process: its start-up is cheap, `
        + 'so it is closed as soon as the result has been read',
    }
  }
  if (!config.resident) {
    return { keep: false, reason: 'resident sessions are disabled by configuration' }
  }
  const later = laterUnitsFor(unitId, remaining)
  if (later.length === 0) {
    return { keep: false, reason: `no later unit of this plan needs ${runtime.tool}` }
  }
  return {
    keep: true,
    reason: `${later.join(', ')} still need ${runtime.tool} in this plan`,
  }
}

/** Human-readable policy, shown by `mdo_processes` and on the panel. */
export function describePolicy(config = DEFAULT_LIFECYCLE) {
  const resident = [...new Set(RESIDENT_RUNTIMES.map((u) => ENGINE_RUNTIME[u].tool))]
  const oneShot = [...new Set(Object.entries(ENGINE_RUNTIME)
    .filter(([, r]) => !r.resident).map(([, r]) => r.tool))]
  return {
    rule: 'close with the job; keep warm only while a later unit of the same plan needs the tool',
    residentEnabled: config.resident === true,
    residentTools: resident,
    oneShotTools: oneShot,
    idleTtlS: Math.round(config.idleTtlMs / 1000),
    maxWarm: config.maxWarm,
  }
}
