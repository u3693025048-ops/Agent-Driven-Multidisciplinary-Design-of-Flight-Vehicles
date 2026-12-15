/**
 * Engine registry: one real engineering tool per capability unit.
 *
 * The low-order models in `lib/discipline.js` are the online evaluation chain;
 * this layer is the offline calibration chain and the L2 solver call, which is
 * the two-rhythm split of the manuscript (Section 3.2). A unit is run through its
 * real tool on demand and cached by the digest of its inputs, because a solver
 * call is what the controller prices at 400 L1-equivalents.
 */

import { join } from 'node:path'
import { exists } from './runner.js'
import { DEFAULT_LIFECYCLE, describePolicy } from './lifecycle.js'
import { EngineSupervisor } from './supervisor.js'
import { evaluate } from '../discipline.js'

/** Where the tools and the project assets live. */
export const DEFAULT_ENGINE_PATHS = Object.freeze({
  projectDir: 'C:\\Users\\Lenovo\\Desktop\\SCI2\\code',
  pythonExe: 'C:\\Python314\\python.exe',
  matlabExe: 'E:\\software\\MATLAB\\R2025a\\bin\\matlab.exe',
  su2Exe: 'E:\\software\\su2\\bin\\SU2_CFD.exe',
  freecadExe: 'E:\\software\\FreeCAD\\bin\\FreeCADCmd.exe',
  // the interpreter that carries OpenSeesPy: the 3.14 build cannot load its binary
  python39: 'D:\\Software\\python3.9\\python.exe',
  cacheDir: '',
})

/** Absolute layout derived from the deployment paths. */
export function engineLayout(config = {}) {
  const paths = { ...DEFAULT_ENGINE_PATHS, ...config }
  const solvers = config.solversDir ?? join(config.packageDir ?? '.', 'solvers')
  const project = paths.projectDir
  const cache = paths.cacheDir && paths.cacheDir.length > 0 ? paths.cacheDir : join(project, '.mdo-cache')
  return {
    paths,
    solvers,
    cache,
    // resident tool sessions (the warm MATLAB of the lifecycle policy) live beside the cache
    sessions: join(cache, 'sessions'),
    mesh: join(project, 'aero', 'missile.su2'),
    su2Template: join(project, 'aero', 'su2_cases', 'Ma0.60_a0.0', 'config.cfg'),
    su2Restart: join(project, 'aero', 'su2_cases', 'Ma1.90_a2.0', 'restart.dat'),
    jsbsimData: join(project, 'jsbsim', 'data'),
    gaphorModel: join(project, 'sysml', 'missile_architecture.gaphor'),
  }
}

const win = (path) => path.replace(/\\/g, '/')

/**
 * One entry per capability unit: which tool computes it, how the tool is
 * started, what the job carries and which inputs decide the cache key.
 */
export function engineTable(layout) {
  const { paths, solvers, mesh, su2Template, su2Restart, jsbsimData, gaphorModel } = layout
  // `-sd` must precede `-batch`; the work directory is already the process cwd,
  // so it is omitted entirely rather than risk MATLAB parsing it as a command.
  const matlab = (workDir, fn) => ({
    exe: paths.matlabExe,
    args: ['-batch', `addpath('${win(solvers)}'); ${fn}('${win(workDir)}')`],
  })
  return {
    design: {
      tool: 'Gaphor',
      timeoutMs: 30000,
      command: (workDir) => ({ exe: paths.pythonExe, args: [join(solvers, 'design_gaphor.py'), workDir] }),
      job: () => ({ gaphorPath: gaphorModel }),
      inputs: () => ({ unit: 'design', model: gaphorModel }),
    },
    geometry: {
      tool: 'FreeCAD',
      timeoutMs: 120000,
      command: (workDir) => ({ exe: paths.freecadExe, args: [join(solvers, 'geometry_freecad.py'), workDir] }),
      job: (ctx) => ({ design: ctx.design }),
      inputs: (ctx) => ({ unit: 'geometry', design: ctx.design }),
    },
    structure: {
      tool: 'MATLAB',
      timeoutMs: 180000,
      // Two implementations of the same unit. MATLAB keeps the frequency-scaling law the
      // chain was calibrated on; OpenSeesPy runs an eigenvalue analysis of the section the
      // design declares, which is the more physical model and the one used to cross-check
      // the scaling law. The choice is in the cache key, so the two never collide.
      command: (workDir, ctx) => ((ctx?.engine ?? 'matlab') === 'opensees'
        ? { exe: paths.python39, args: [join(solvers, 'structure_opensees.py'), workDir] }
        : matlab(workDir, 'structure_beam')),
      job: (ctx) => ((ctx?.engine ?? 'matlab') === 'opensees'
        ? (ctx.section ?? {})
        : { design: ctx.design, condition: ctx.condition }),
      inputs: (ctx) => ({
        unit: 'structure',
        engine: ctx?.engine ?? 'matlab',
        design: ctx.design,
        section: ctx?.section ?? null,
      }),
    },
    mesh: {
      tool: 'Gmsh',
      timeoutMs: 300000,
      // Two modes of the same capability unit: the solid mesh of the airframe
      // (what the design sees) and the fluid domain that carries the `wall` and
      // `farfield` markers SU2 needs (what a table rebuild consumes).
      command: (workDir, ctx) => ({
        exe: paths.pythonExe,
        args: [join(solvers, (ctx?.mode ?? 'solid') === 'fluid' ? 'mesh_fluid.py' : 'mesh_gmsh.py'), workDir],
      }),
      job: (ctx) => ({
        design: ctx.design,
        refinement: ctx.refinement ?? 1.0,
        mode: ctx.mode ?? 'solid',
      }),
      inputs: (ctx) => ({
        unit: 'mesh',
        mode: ctx.mode ?? 'solid',
        design: ctx.design,
        refinement: ctx.refinement ?? 1.0,
      }),
    },
    aero: {
      tool: 'SU2',
      timeoutMs: 900000,
      command: (workDir) => ({ exe: paths.pythonExe, args: [join(solvers, 'aero_su2.py'), workDir] }),
      job: (ctx) => ({
        su2Exe: paths.su2Exe,
        templateConfig: su2Template,
        meshPath: ctx.meshPath ?? mesh,
        restartFile: ctx.restartFile ?? su2Restart,
        design: ctx.design,
        condition: ctx.condition,
        alphaDeg: ctx.alphaDeg ?? 2.0,
        xcgM: ctx.xcgM ?? 2.284,
        iterations: ctx.iterations ?? 300,
        useRestart: ctx.useRestart === true,
        timeoutS: Math.max(60, Math.floor((ctx.timeoutMs ?? 900000) / 1000) - 10),
      }),
      inputs: (ctx) => ({
        unit: 'aero',
        design: ctx.design,
        mach: ctx.condition.mach,
        alpha: ctx.alphaDeg ?? 2.0,
        iterations: ctx.iterations ?? 300,
      }),
    },
    propulsion: {
      tool: 'MATLAB',
      timeoutMs: 180000,
      command: (workDir) => matlab(workDir, 'propulsion_ballistics'),
      job: (ctx) => ({ design: ctx.design, condition: ctx.condition }),
      inputs: (ctx) => ({ unit: 'propulsion', design: ctx.design }),
    },
    gnc: {
      tool: 'MATLAB',
      timeoutMs: 180000,
      command: (workDir) => matlab(workDir, 'gnc_loops'),
      job: (ctx) => ({
        design: ctx.design,
        condition: ctx.condition,
        upstream: {
          f1: ctx.upstream?.f1,
          omegaSp: ctx.upstream?.omegaSp,
          iyy: ctx.upstream?.iyy,
          mass: ctx.upstream?.mass,
          moment: ctx.upstream?.moment,
        },
      }),
      inputs: (ctx) => ({
        unit: 'gnc',
        design: ctx.design,
        mach: ctx.condition.mach,
        altitudeKm: ctx.condition.altitudeKm,
        f1: ctx.upstream?.f1,
        mass: ctx.upstream?.mass,
        moment: ctx.upstream?.moment,
      }),
    },
    trajectory: {
      tool: 'JSBSim',
      timeoutMs: 180000,
      command: (workDir) => ({ exe: paths.pythonExe, args: [join(solvers, 'trajectory_jsbsim.py'), workDir] }),
      job: (ctx) => ({
        dataDir: jsbsimData,
        aircraft: ctx.aircraft ?? 'aim7',
        design: ctx.design,
        condition: ctx.condition,
        steps: ctx.steps ?? 2000,
      }),
      inputs: (ctx) => ({
        unit: 'trajectory',
        design: ctx.design,
        condition: ctx.condition,
        steps: ctx.steps ?? 2000,
      }),
    },
    optimization: {
      // Stage 9 is an ALGORITHM plugin, not a graph owner. Its interface is a
      // linearisation (f, ∇f, g, ∇g) at the incumbent plus the variable box; it
      // returns the SQP step. The workflow graph belongs to the controller's
      // topology descriptor, so there is exactly one owner of the topology.
      tool: 'OpenMDAO',
      algorithm: 'slsqp',
      timeoutMs: 180000,
      command: (workDir) => ({ exe: paths.pythonExe, args: [join(solvers, 'opt_openmdao.py'), workDir] }),
      job: (ctx) => ctx.optimization ?? {},
      inputs: (ctx) => ({ unit: 'optimization', ...(ctx.optimization ?? {}) }),
    },
  }
}

/** The driver script of each unit, relative to the solvers directory. */
export const ENGINE_SCRIPTS = Object.freeze({
  design: 'design_gaphor.py',
  geometry: 'geometry_freecad.py',
  structure: 'structure_beam.m',
  mesh: 'mesh_gmsh.py',
  aero: 'aero_su2.py',
  propulsion: 'propulsion_ballistics.m',
  gnc: 'gnc_loops.m',
  trajectory: 'trajectory_jsbsim.py',
  optimization: 'opt_openmdao.py',
})

/** Units whose driver depends on a mode, with the script of each mode. */
export const ENGINE_MODES = Object.freeze({
  mesh: { solid: 'mesh_gmsh.py', fluid: 'mesh_fluid.py' },
})

/** Probe every engine: is the interpreter, the script and the asset present? */
export async function probeEngines(layout) {
  const table = engineTable(layout)
  const probes = []
  for (const [id, entry] of Object.entries(table)) {
    const scriptPath = join(layout.solvers, ENGINE_SCRIPTS[id] ?? '')
    const exe = entry.command(join(layout.cache, 'probe')).exe
    const exeOk = await exists(exe)
    const scriptOk = await exists(scriptPath)
    const modes = ENGINE_MODES[id] ? Object.keys(ENGINE_MODES[id]) : []
    const modeStatus = {}
    for (const mode of modes) {
      modeStatus[mode] = await exists(join(layout.solvers, ENGINE_MODES[id][mode]))
    }
    const assetOk = id === 'design'
      ? await exists(layout.gaphorModel)
      : id === 'aero' ? await exists(layout.mesh) && await exists(layout.su2Template)
        : id === 'trajectory' ? await exists(join(layout.jsbsimData, 'aircraft', 'aim7', 'aim7.xml'))
          : true
    probes.push({
      id,
      tool: entry.tool,
      interpreter: exe,
      script: scriptPath,
      modes: modes.length ? modeStatus : undefined,
      available: exeOk && scriptOk && assetOk,
      missing: [
        exeOk ? null : 'interpreter',
        scriptOk ? null : 'script',
        assetOk ? null : 'project asset',
      ].filter(Boolean),
      timeoutMs: entry.timeoutMs,
    })
  }
  return probes
}

/* ------------------------------------------------------------------ */
/* lifecycle supervision                                               */
/* ------------------------------------------------------------------ */

/** One supervisor per deployment; it owns the warm sessions of that deployment. */
const supervisors = new Map()

function supervisorKey(layout) {
  return JSON.stringify({ cache: layout.cache, paths: layout.paths })
}

/**
 * The supervisor of a layout. Callers pass the units the plan still has to execute
 * (`options.remaining`); that is what lets the supervisor keep a tool warm only while a
 * later unit needs it, and close it the moment none does.
 */
export function supervisorFor(layout, config = {}) {
  const key = supervisorKey(layout)
  let supervisor = supervisors.get(key)
  if (!supervisor) {
    supervisor = new EngineSupervisor({ layout, table: engineTable(layout), config })
    supervisors.set(key, supervisor)
  } else {
    supervisor.configure(config)
  }
  return supervisor
}

/** What tool processes are open right now, and why (for the panel and `mdo_processes`). */
export function engineProcessState(layout) {
  const supervisor = supervisors.get(supervisorKey(layout))
  if (supervisor) return supervisor.state()
  return {
    policy: describePolicy(DEFAULT_LIFECYCLE),
    sessions: [],
    live: [],
    totals: { live: 0, rssMb: 0 },
    counters: {
      runs: 0, warmStarted: 0, warmReused: 0, closed: 0, swept: 0, fallbacks: 0, cached: 0,
    },
    last: null,
    decisions: [],
  }
}

/** Close the tool process of one unit, or every one. */
export async function closeEngineProcess(layout, target = 'all') {
  return supervisorFor(layout).close(target)
}

/** Close every warm session: end of a plan, plugin shutdown, host exit. */
export async function releaseEngineSessions(layout, reason = 'released') {
  const supervisor = supervisors.get(supervisorKey(layout))
  if (!supervisor) return { closed: [], reason: 'no tool process was open' }
  return supervisor.releaseAll(reason)
}

/**
 * Run one capability unit through its real tool under the process lifecycle policy.
 * @param unitId design|geometry|structure|mesh|aero|propulsion|gnc|trajectory|optimization
 * @param ctx { design, condition, upstream, ... } engine-specific extras
 * @param options { fresh, timeoutMs, remaining, lifecycle } remaining = units still to run
 */
export async function runEngine(unitId, ctx, layout, options = {}) {
  return supervisorFor(layout, options.lifecycle).run(unitId, ctx, options)
}

/**
 * Run the chain through the real tools, in stage order, feeding each unit the
 * outputs of the ones before it.
 *
 * The chain is one *plan*, so `remaining` is handed to every unit: structure and
 * propulsion keep the MATLAB session warm because guidance comes later, and the
 * session is released when the chain ends — whether it finished, failed or threw.
 *
 * This is deliberately SLOW (the whole chain is about forty seconds, SU2 alone half a
 * minute). It is the offline chain of the manuscript, not the inner loop: the campaign's
 * online evaluations use the calibrated models, and this path is what certifies them.
 */
export async function runRealChain(design, condition, layout, options = {}) {
  const units = {}
  const log = []
  const order = options.order ?? ['design', 'geometry', 'structure', 'mesh', 'aero', 'propulsion', 'gnc', 'trajectory']
  const supervisor = supervisorFor(layout, options.lifecycle)
  let upstream = {}
  let fluidMeshPath = null
  let released = null
  let failure = null
  const started = Date.now()

  try {
    for (let index = 0; index < order.length; index++) {
      const unitId = order[index]
      if (options.skip?.includes(unitId)) {
        log.push({ unit: unitId, skipped: true })
        continue
      }
      const remaining = order.slice(index + 1).filter((u) => !options.skip?.includes(u))
      const extra = unitId === 'aero' && fluidMeshPath ? { meshPath: fluidMeshPath } : {}
      const result = await supervisor.run(
        unitId,
        { ...options, design, condition, upstream, ...extra },
        { ...options, remaining },
      )
      log.push({
        unit: unitId,
        ok: result.ok,
        cached: result.cached,
        ms: Math.round(result.ms),
        error: result.error,
        tool: result.result?.tool ?? null,
        mode: result.result?.mode ?? null,
        resident: result.resident === true,
        kept: result.lifecycle?.action === 'keep' ? true : undefined,
      })
      if (!result.ok) {
        if (options.tolerant === false) {
          failure = { ok: false, units, log, ms: Date.now() - started, error: `${unitId}: ${result.error}` }
          break
        }
        continue
      }
      units[unitId] = result.result
      if (unitId === 'mesh' && options.fluidMesh === true
        && result.result.mode === 'fluid domain' && result.workDir) {
        // the fluid mesh a SU2 case can be built on, produced from this design
        fluidMeshPath = join(result.workDir, 'fluid.su2')
      }
      if (unitId === 'structure') {
        upstream = {
          f1: result.result.f1,
          omegaSp: result.result.omegaSp,
          iyy: result.result.iyy,
          mass: result.result.mass,
          moment: upstream.moment,
        }
      }
      if (unitId === 'propulsion') {
        upstream = { ...upstream, moment: result.result.moment }
      }
    }
  } finally {
    // a plan that ends closes its tools, however it ends
    released = await supervisor.releaseAll('offline chain complete')
  }

  if (failure) return { ...failure, released }
  return { ok: true, units, log, ms: Date.now() - started, fluidMeshPath, released }
}

/**
 * Compare the real chain against the calibrated chain at the same design point,
 * so a reviewer can see the discrepancy rather than be told it is small.
 */
export function compareChains(realUnits, modelRecord) {
  const pick = (value, digits = 4) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null)
  const drift = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0
    ? Number((((a - b) / b) * 100).toFixed(2))
    : null)
  return {
    structure: {
      mass: pick(realUnits.structure?.mass), massModel: pick(modelRecord.units.structure.mass),
      massDriftPct: drift(realUnits.structure?.mass, modelRecord.units.structure.mass),
      f1: pick(realUnits.structure?.f1), f1Model: pick(modelRecord.units.structure.f1),
      f1DriftPct: drift(realUnits.structure?.f1, modelRecord.units.structure.f1),
      xcg: pick(realUnits.structure?.xcg), xcgModel: pick(modelRecord.units.structure.xcg),
    },
    propulsion: {
      thrust: pick(realUnits.propulsion?.thrust, 1), thrustModel: pick(modelRecord.units.propulsion.thrust, 1),
      thrustDriftPct: drift(realUnits.propulsion?.thrust, modelRecord.units.propulsion.thrust),
      burn: pick(realUnits.propulsion?.burn, 3), burnModel: pick(modelRecord.units.propulsion.burn, 3),
    },
    aero: {
      CD: pick(realUnits.aero?.CD), CDModel: pick(modelRecord.units.aero.CD),
      CDDriftPct: drift(realUnits.aero?.CD, modelRecord.units.aero.CD),
      CL: pick(realUnits.aero?.CL), CLModel: pick(modelRecord.units.aero.CL),
    },
    gnc: {
      gm: pick(realUnits.gnc?.gm, 3), gmModel: pick(modelRecord.units.gnc.gm, 3),
      pm: pick(realUnits.gnc?.pm, 2), pmModel: pick(modelRecord.units.gnc.pm, 2),
      deltaTrim: pick(realUnits.gnc?.deltaTrim, 4), deltaTrimModel: pick(modelRecord.units.gnc.deltaTrim, 4),
    },
    trajectory: {
      miss: pick(realUnits.trajectory?.miss, 4), missModel: pick(modelRecord.units.trajectory.miss, 4),
      maxMach: pick(realUnits.trajectory?.maxMach, 3), maxMachModel: pick(modelRecord.units.trajectory.maxMach, 3),
    },
  }
}

/** Evaluate one design point with the calibrated chain, for the comparison. */
export function modelRecordFor(design, condition) {
  return evaluate(design, condition, {}, {})
}
