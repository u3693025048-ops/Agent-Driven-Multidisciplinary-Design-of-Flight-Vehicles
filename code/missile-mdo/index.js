/**
 * Missile MDO orchestration plugin — Host half.
 *
 * Registers nine disciplinary capability units and a single resident dual-state
 * orchestration controller on DeepSeek Harness. The controller observes the
 * design state and the process state after every evaluation, adjudicates one of
 * three actions, records the decision before executing it, and applies the
 * resulting patch to the registry view.
 *
 * The panel of the same bundle reads `GET /api/missile-mdo/state`.
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { evaluate, UNITS, UNIT_BY_ID, UNIT_ORDER } from './lib/discipline.js'
import {
  Orchestrator, ARMS, RELATIONS, PRODUCTIONS, TEMPLATES, DEFAULT_CONFIG,
} from './lib/controller.js'
import { runCampaign, summarize } from './lib/campaign.js'
import { Bench, BENCH_ACTIONS } from './lib/bench.js'
import { OnlineOrchestrator } from './lib/online/controller.mjs'
import { runOnlineCampaign } from './lib/online/campaign.mjs'
import {
  engineLayout, probeEngines, runEngine, runRealChain, compareChains,
  modelRecordFor, ENGINE_SCRIPTS, engineProcessState, closeEngineProcess, releaseEngineSessions,
} from './lib/engines/index.js'
import {
  X0, XSPEC, VAR_ORDER, CONDITIONS, CONTROL, REQUIREMENTS,
} from './lib/params.js'

export const name = 'missile-mdo'

/** Required services; `webServer` is looked up optionally (see apply). */
export const inject = ['tools']

/** Package directory, used to locate the solver driver scripts. */
const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url))

/** One resident controller per plugin instance. */
const resident = {
  orchestrator: new Orchestrator(),
  lastRecord: null,
  campaign: null,
  rev: 0,
  error: null,
  auditPath: null,
  engines: { probedAt: null, probes: [], lastChain: null, lastSolver: null },
  engineConfig: {},
  auditSeed: [],
  bench: null,
}

/** Bump the snapshot revision. */
function touch() {
  resident.rev++
}

/** Resolve the audit file path for this deployment. */
function auditPath(ctx) {
  if (resident.auditPath) return resident.auditPath
  const configured = resident.orchestrator.config.auditPath
  if (isAbsolute(configured)) {
    resident.auditPath = configured
    return resident.auditPath
  }
  let base = process.cwd()
  try {
    const wd = ctx.get('workingDirectory')
    if (wd?.defaultDirectory) base = wd.defaultDirectory
  } catch {
    // keep the process directory
  }
  resident.auditPath = join(base, configured)
  return resident.auditPath
}

/** Append one audit record to the JSONL log. */
async function writeAuditRecord(ctx, record) {
  const target = auditPath(ctx)
  try {
    await mkdir(dirname(target), { recursive: true })
    await appendFile(target, JSON.stringify(record) + '\n', 'utf8')
    return target
  } catch (error) {
    resident.error = `audit write failed: ${error.message}`
    return null
  }
}

/** Seed the panel's history from the audit file written by earlier sessions. */
async function seedAuditTail(ctx) {
  const target = auditPath(ctx)
  try {
    const raw = await readFile(target, 'utf8')
    const records = raw.split('\n').filter(Boolean).map((line) => {
      try { return JSON.parse(line) } catch { return null }
    }).filter(Boolean)
    resident.auditSeed = records.slice(-30).map((record) => compactAudit(record, true))
  } catch {
    resident.auditSeed = []
  }
}

/**
 * One audit record, reduced to what the panel shows.
 * `fromFile` records were written before execution and never updated, so their
 * completion state is unknown rather than pending.
 */
function compactAudit(record, fromFile = false) {
  return {
    seq: record.seq,
    at: record.at,
    iteration: record.iteration,
    arm: record.arm,
    pd: record.decision?.pd ?? null,
    pz: record.decision?.pz ?? null,
    action: record.decision?.action ?? null,
    reason: record.decision?.reason ?? '',
    patch: record.patch
      ? {
        production: record.patch.production,
        units: record.patch.V ?? record.patch.Vpi ?? [],
        stigma: record.patch.stigma ?? null,
        cost: record.patch.cost?.total ?? null,
        constraint: record.patch.constraint ?? null,
      }
      : null,
    verification: (record.verification ?? []).map((f) => f.issue ?? String(f)),
    completed: fromFile ? null : record.completed === true,
  }
}

/** History shown by the panel: this session's decisions, else the seeded file. */
function auditHistory() {
  const live = resident.orchestrator.audit ?? []
  const source = live.length > 0 ? live.map(compactAudit) : (resident.auditSeed ?? [])
  return source.slice(-30)
}

/* ------------------------------------------------------------------ */
/* snapshot for the panel                                              */
/* ------------------------------------------------------------------ */

const MODULE_NAMES = {
  design: 'Design problem',
  structure: 'Structure',
  geometry: 'Geometry',
  mesh: 'Mesh',
  aero: 'Aerodynamics',
  propulsion: 'Propulsion',
  trajectory: 'Trajectory (6-DOF)',
  gnc: 'Guidance & control',
  optimization: 'MDO optimization',
}

const PUBLISHES = {
  design: 'x, h, α',
  structure: 'mass, CG',
  geometry: 'surface',
  mesh: 'mesh',
  aero: 'aero coef.',
  propulsion: 'thrust',
  trajectory: 'states',
  gnc: 'miss, margin',
  optimization: 'x*, h*, α*',
}

/** Build the panel document described by PANEL_CONTRACT.md. */
export function snapshot() {
  const o = resident.orchestrator
  const record = resident.lastRecord
  const running = resident.campaign?.running === true
  const processState = engineProcessState(engineLayout(resident.engineConfig))

  const modules = UNITS.map((unit) => {
    const stat = record?.units?.[unit.id]
    const metric = (() => {
      if (!record) return null
      switch (unit.id) {
        case 'design': return { label: 'x', value: '8 vars' }
        case 'structure': return { label: 'm', value: `${record.units.structure.mass.toFixed(1)} kg` }
        case 'geometry': return { label: 'Sref', value: `${record.units.geometry.Sref.toFixed(4)} m²` }
        case 'mesh': return { label: 'cells', value: `${record.units.mesh.tets}` }
        case 'aero': return { label: 'CD', value: record.units.aero.CD.toFixed(4) }
        case 'propulsion': return { label: 'T', value: `${(record.units.propulsion.thrust / 1000).toFixed(1)} kN` }
        case 'trajectory': return { label: 'miss', value: `${record.units.trajectory.miss.toFixed(2)} m` }
        case 'gnc': return { label: 'GM', value: `${record.units.gnc.gm.toFixed(1)} dB` }
        default: return { label: 'J', value: `${record.J.toFixed(1)} kg` }
      }
    })()
    const status = (() => {
      if (record?.invalidated && (unit.id === 'aero')) return 'failed'
      if (running) return 'running'
      if (record) return 'completed'
      return 'ready'
    })()
    return {
      id: unit.id,
      stage: unit.stage,
      name: MODULE_NAMES[unit.id] ?? unit.name,
      role: unit.role,
      tools: unit.tools,
      status,
      level: o.levels[unit.id] ?? unit.level,
      publishes: PUBLISHES[unit.id] ?? '',
      cost: unit.cost,
      protected: unit.protected === true,
      runs: o.moduleStats[unit.id]?.runs ?? 0,
      ms: Math.round((o.moduleStats[unit.id]?.ms ?? 0) * 10) / 10,
      metric,
      note: stat?.outside && unit.id === 'aero' ? 'outside declared envelope' : '',
    }
  })

  const phases = [
    {
      id: 'orchestration', title: '1. Orchestration',
      state: running ? 'Running' : 'Ready',
      actions: [
        { title: 'Initialization', detail: 'Assign input ports', done: record !== null },
        { title: 'Coupled relation', detail: 'Update with residual exchange', done: o.patches > 0 },
      ],
    },
    {
      id: 'scheduling', title: '2. Scheduling',
      state: running ? 'Running' : (record ? 'Completed' : 'Ready'),
      actions: [
        { title: 'Dependency checking', detail: 'Wait for required data', done: record !== null },
        { title: 'Parallel scheduling', detail: 'Start independent tasks', done: record !== null },
      ],
    },
    {
      id: 'monitoring', title: '3. Monitoring',
      state: record ? 'Running' : 'Ready',
      actions: [
        { title: 'Run monitoring', detail: 'Display status and progress', done: record !== null },
        { title: 'Termination', detail: 'Convergence or autostop', done: o.budgetRemaining <= 0 },
      ],
    },
    {
      id: 'adaptation', title: '4. Adaptation',
      state: o.decision?.action && o.decision.action !== 'continue' ? 'Running' : 'Ready',
      actions: [
        { title: 'Criterion', detail: `pd ${(o.pd ?? 0).toFixed(2)} / pz ${(o.pz ?? 0).toFixed(2)}`, done: record !== null },
        { title: 'Patch execution', detail: `${o.patches} patch(es) applied`, done: o.patches > 0 },
      ],
    },
  ]

  const constraints = (record?.constraints ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    pair: c.pair,
    value: c.value,
    unit: c.unit,
    limit: c.limit,
    g: c.g,
    margin: c.margin,
    phiD: c.phiD,
    phiZ: c.phiZ,
    weight: c.weight,
    binding: c.binding,
  }))

  const campaign = resident.campaign
  return {
    ok: true,
    rev: resident.rev,
    updatedAt: new Date().toISOString(),
    available: record !== null,
    arch: {
      title: 'OpenMDAO multidisciplinary workflow orchestration',
      subtitle: 'Multidisciplinary workflow in DeepSeek Harness',
      tagline: 'Design · Couple · Optimize · Converge',
    },
    modules,
    relations: RELATIONS.map((r) => ({
      id: r.id, from: r.from, to: r.to, label: r.label, detail: r.detail, kind: r.kind,
    })),
    controller: {
      name: 'Dynamic orchestration controller',
      subtitle: 'Orchestrate · Schedule · Monitor · Adapt',
      phases,
      statusLegend: [
        { key: 'ready', label: 'Ready' },
        { key: 'running', label: 'Running' },
        { key: 'completed', label: 'Completed' },
      ],
      decision: {
        action: o.decision?.action ?? 'continue',
        pd: o.pd ?? 0,
        pz: o.pz ?? 0,
        thetaE: o.config.thetaE,
        thetaP: o.config.thetaP,
        reason: o.decision?.reason ?? 'campaign not started',
      },
      iteration: o.iteration,
      patches: o.patches,
      budgetRemaining: o.budgetRemaining,
      budgetTotal: o.budgetTotal,
      arm: o.arm,
      armName: ARMS[o.arm]?.name ?? o.arm,
      sigma: o.sigma,
      template: o.template,
      rho: o.rho ?? 0,
    },
    constraints,
    campaign: campaign
      ? {
        running: campaign.running,
        arm: campaign.arm,
        armName: ARMS[campaign.arm]?.name ?? campaign.arm,
        iteration: campaign.iteration,
        total: campaign.total,
        history: campaign.history,
        result: campaign.result,
      }
      : null,
    audit: {
      records: Math.max(o.audit.length, auditHistory().length),
      path: resident.auditPath,
      lastWrite: o.audit.at(-1)?.at ?? resident.auditSeed.at(-1)?.at ?? null,
      history: auditHistory(),
    },
    engines: {
      probedAt: resident.engines.probedAt,
      available: (resident.engines.probes ?? []).filter((p) => p.available).map((p) => p.id),
      missing: (resident.engines.probes ?? []).filter((p) => !p.available).map((p) => p.id),
      lastChain: resident.engines.lastChain
        ? {
          at: resident.engines.lastChain.at,
          ok: resident.engines.lastChain.ok,
          ms: resident.engines.lastChain.ms,
          units: (resident.engines.lastChain.log ?? []).map((e) => ({
            unit: e.unit, ok: e.ok, cached: e.cached, ms: e.ms, tool: e.tool,
          })),
        }
        : null,
      lastSolver: resident.engines.lastSolver
        ? {
          unit: resident.engines.lastSolver.unit,
          ok: resident.engines.lastSolver.ok,
          ms: resident.engines.lastSolver.ms,
          tool: resident.engines.lastSolver.result?.tool ?? null,
        }
        : null,
    },
    // What the orchestration has open right now: a warm MATLAB while a later unit still
    // needs it, nothing else. One-shot tools are closed with their job.
    processes: {
      policy: processState.policy,
      sessions: processState.sessions,
      live: processState.live,
      totals: processState.totals,
      counters: processState.counters,
      decisions: processState.decisions,
    },
    error: resident.error,
  }
}

/* ------------------------------------------------------------------ */
/* tool helpers                                                        */
/* ------------------------------------------------------------------ */

/** Compact one-line summary of an evaluation record. */
function describeRecord(record) {
  const lines = [
    `condition ${record.condition.id}  design point at ${record.cost.ms.toFixed(1)} ms  (${record.cost.l1} L1-eq)`,
    `objective J = ${record.J.toFixed(2)} kg propellant   miss = ${record.miss.toFixed(3)} m   CEP ≈ ${record.cep.toFixed(2)} m`,
    `feasible: ${record.feasible ? 'yes' : 'no'}   violation ${record.violation.toFixed(4)}   fidelity ${record.sigma}`,
    '',
    'C    constraint                 value      g        φd     φz    binding',
  ]
  for (const c of record.constraints) {
    lines.push(
      `${c.id.padEnd(4)} ${c.name.padEnd(24)} ${c.value.toFixed(3).padStart(9)} `
      + `${c.g.toFixed(3).padStart(8)} ${c.phiD.toFixed(3).padStart(6)} ${c.phiZ.toFixed(3).padStart(6)}`
      + `   ${c.binding ? 'yes' : 'no'}`,
    )
  }
  return lines.join('\n')
}

/** Render a JSON value as one text block. */
function textBlock(text) {
  return [{ type: 'text', text }]
}

/**
 * Text report of the tool-process state: what is open, what the policy is and why each
 * process was kept or closed.
 */
function processReport(state) {
  const lines = []
  if (state.live.length === 0) {
    lines.push('tool processes: none — no engineering software is running for the orchestration')
  } else {
    lines.push('tool processes:')
    lines.push('  unit          tool       pid       memory  mode        age   idle  jobs')
    for (const process of state.live) {
      lines.push(
        `  ${String(process.engine ?? '?').padEnd(13)} ${String(process.tool).padEnd(10)} `
        + `${String(process.pid).padEnd(9)} ${String(process.rssMb ?? '—').padStart(5)} MB  `
        + `${String(process.mode).padEnd(11)} ${String(process.ageS).padStart(3)}s `
        + `${String(process.idleS).padStart(5)}s ${String(process.jobs).padStart(5)}`,
      )
    }
    lines.push(`  total ${state.totals.live} process(es), ${state.totals.rssMb} MB resident`)
  }
  lines.push('')
  lines.push(`policy: ${state.policy.rule}`)
  lines.push(`  resident  ${state.policy.residentTools.join(', ') || 'none'}`
    + `${state.policy.residentEnabled ? '' : ' (disabled by configuration)'}`
    + ` — idle TTL ${state.policy.idleTtlS} s, max warm ${state.policy.maxWarm}`)
  lines.push(`  one-shot  ${state.policy.oneShotTools.join(', ')} — closed as soon as the result is read`)
  lines.push(`  counters  runs ${state.counters.runs}, sessions started ${state.counters.warmStarted}, `
    + `reused ${state.counters.warmReused}, closed ${state.counters.closed}, `
    + `swept survivors ${state.counters.swept}, host fallbacks ${state.counters.fallbacks}`)
  if (state.decisions?.length) {
    lines.push('')
    lines.push('recent lifecycle decisions')
    for (const decision of state.decisions) {
      lines.push(
        `  ${decision.at.slice(11, 19)}  ${String(decision.unit ?? decision.runtime).padEnd(12)} `
        + `${String(decision.action).padEnd(9)}${decision.pid ? ` pid ${decision.pid}` : ''}`
        + `${decision.rssMb ? `  ${decision.rssMb} MB` : ''}  ${decision.reason}`,
      )
    }
  }
  return lines
}

/** Resolve the levels map the controller currently advertises. */
function currentLevels() {
  return { ...resident.orchestrator.levels }
}

/* ------------------------------------------------------------------ */
/* plugin entry                                                       */
/* ------------------------------------------------------------------ */

/**
 * Activate the plugin: register the tools, the panel endpoint and the resident
 * controller.
 * @param ctx the registrant context
 * @param config row configuration (see DEFAULT_CONFIG)
 */
export function apply(ctx, config = {}) {
  resident.orchestrator = new Orchestrator(config)
  resident.orchestrator.resets()
  resident.engineConfig = {
    ...(config.engines ?? {}),
    packageDir: PACKAGE_DIR,
    projectDir: config.engines?.projectDir ?? config.projectDir ?? 'C:\\Users\\Lenovo\\Desktop\\SCI2\\code',
    // process lifecycle: close a tool with its job, keep it warm only while a later
    // unit of the same plan needs it (see lib/engines/lifecycle.js)
    lifecycle: { ...(config.engines?.lifecycle ?? config.lifecycle ?? {}) },
  }
  // fire-and-forget: the panel shows earlier sessions' decisions immediately
  void seedAuditTail(ctx)
  // and the engine status, so the panel starts populated
  void probeEngines(engineLayout(resident.engineConfig))
    .then((probes) => {
      resident.engines.probes = probes
      resident.engines.probedAt = new Date().toISOString()
      touch()
    })
    .catch(() => { /* the probe is advisory */ })
  touch()

  /* ---------------- tools ---------------- */

  ctx.tools.register({
    name: 'mdo_registry',
    description:
      'List the nine disciplinary capability units of the missile MDO chain: ports, cost class, '
      + 'declared validity range, fidelity level and skill binding. Use it before evaluating, '
      + 'patching or running a campaign.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        verbose: {
          type: 'boolean',
          description: 'Include the full port lists and validity ranges (default false).',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? JSON.stringify(value)),
    },
    async execute(args) {
      const verbose = args?.verbose === true
      const lines = ['stage  unit            tool                        level  cost                     protected']
      for (const unit of UNITS) {
        lines.push(
          `${String(unit.stage).padStart(5)}  ${unit.id.padEnd(15)} `
          + `${unit.tools.join(' + ').slice(0, 27).padEnd(27)} ${(resident.orchestrator.levels[unit.id] ?? unit.level).padEnd(6)} `
          + `${unit.cost.padEnd(24)} ${unit.protected ? 'yes' : 'no'}`,
        )
        if (verbose) {
          lines.push(`        in: ${unit.in.join(', ')}`)
          lines.push(`        out: ${unit.out.join(', ')}`)
          lines.push(`        validity: Ma ${unit.validity.mach.join('–')}, alpha ${unit.validity.alpha.join('–')} deg, `
            + `${unit.validity.altitudeKm.join('–')} km`)
          lines.push(`        skill: ${unit.skill}   digest: ${unit.digest}`)
        }
      }
      return { text: lines.join('\n'), count: UNITS.length }
    },
  })

  ctx.tools.register({
    name: 'mdo_engines',
    description:
      'Report and exercise the real engineering solvers behind the nine capability units: FreeCAD, '
      + 'Gmsh, SU2, MATLAB, JSBSim, OpenMDAO and the Gaphor model. Without arguments it probes which '
      + 'engines are available. With unit set it runs that unit through its real tool, caching the '
      + 'result by the digest of its inputs; with chain set it runs the whole offline chain.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        unit: {
          type: 'string',
          description: 'Run one unit through its solver.',
          enum: ['design', 'geometry', 'structure', 'mesh', 'aero', 'propulsion', 'gnc', 'trajectory', 'optimization'],
        },
        chain: {
          type: 'boolean',
          description: 'Run the whole offline chain through the real tools (SU2 alone takes minutes).',
        },
        fresh: {
          type: 'boolean',
          description: 'Ignore the cached solver result and recompute.',
        },
        mode: {
          type: 'string',
          description:
            'Mode of a multi-mode unit. For the mesh unit: "solid" meshes the airframe solid, '
            + '"fluid" builds the fluid domain with the wall and farfield markers a SU2 case needs. '
            + 'With chain and mode "fluid", that mesh is handed to the aero step.',
          enum: ['solid', 'fluid'],
        },
        iterations: {
          type: 'integer',
          description: 'SU2 iteration cap when the aero unit runs (default 300).',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const layout = engineLayout(resident.engineConfig)
      const condition = CONDITIONS.find((c) => c.id === 'A-15km') ?? CONDITIONS[0]

      if (!args.unit && args.chain !== true) {
        const probes = await probeEngines(layout)
        resident.engines.probes = probes
        resident.engines.probedAt = new Date().toISOString()
        const lines = [
          'engine          tool        available  interpreter',
          '----------------------------------------------------------------------------',
        ]
        for (const p of probes) {
          lines.push(
            `${p.id.padEnd(15)} ${p.tool.padEnd(11)} ${(p.available ? 'yes' : 'no').padEnd(10)} ${p.interpreter}`,
          )
          if (!p.available) lines.push(`                missing: ${p.missing.join(', ')}`)
          if (p.modes) {
            lines.push('                modes: '
              + Object.entries(p.modes).map(([k, v]) => `${k}${v ? '' : ' (missing)'}`).join(', '))
          }
        }
        lines.push('')
        lines.push(`project assets: ${layout.paths.projectDir}`)
        lines.push(`solver cache:   ${layout.cache}`)
        const processState = engineProcessState(layout)
        lines.push('')
        lines.push('tool processes  ' + (processState.totals.live === 0
          ? 'none open: every tool was closed with its job'
          : `${processState.totals.live} open, ${processState.totals.rssMb} MB`))
        for (const process of processState.live) {
          lines.push(`  ${String(process.unit ?? process.engine ?? '?').padEnd(12)} ${String(process.tool).padEnd(9)} `
            + `pid ${String(process.pid).padEnd(7)} ${String(process.rssMb ?? '—').padStart(5)} MB  `
            + `${process.mode}  idle ${process.idleS}s`)
        }
        return { text: lines.join('\n'), probes, processes: processState }
      }

      if (args.unit) {
        const unitId = args.unit
        const upstream = resident.engines.lastSolver?.units ?? {}
        const result = await runEngine(unitId, {
          design: resident.lastRecord?.design ?? X0,
          condition: resident.lastRecord?.condition ?? condition,
          upstream: {
            f1: upstream.structure?.f1 ?? resident.lastRecord?.units.structure.f1,
            omegaSp: upstream.structure?.omegaSp ?? resident.lastRecord?.units.structure.omegaSp,
            iyy: upstream.structure?.iyy ?? resident.lastRecord?.units.structure.iyy,
            mass: upstream.structure?.mass ?? resident.lastRecord?.units.structure.mass,
            moment: upstream.propulsion?.moment ?? resident.lastRecord?.units.propulsion.moment,
          },
          iterations: args.iterations,
          mode: args.mode,
        }, layout, {
          fresh: args.fresh === true,
          lifecycle: resident.engineConfig.lifecycle,
        })
        resident.engines.lastSolver = {
          unit: unitId, at: new Date().toISOString(), ok: result.ok, cached: result.cached,
          ms: result.ms, result: result.result, error: result.error,
        }
        touch()
        if (!result.ok) {
          return {
            text: `${unitId} (${ENGINE_SCRIPTS[unitId]}) failed: ${result.error}\n\n${(result.log ?? '').slice(-1500)}`,
            ok: false,
          }
        }
        const lifecycleNote = result.cached
          ? 'cached: nothing was executed'
          : result.resident
            ? 'ran in a warm session and the session was closed again with the job'
            : 'one-shot process, closed with the job'
        return {
          text: `${unitId} computed by ${result.result.tool ?? 'the solver'}`
            + `${result.cached ? ' (cached)' : ` in ${result.ms} ms`} — ${lifecycleNote}\n\n`
            + JSON.stringify(result.result, null, 2).slice(0, 3500),
          ok: true,
          result: result.result,
        }
      }

      const chain = await runRealChain(
        resident.lastRecord?.design ?? X0,
        resident.lastRecord?.condition ?? condition,
        layout,
        {
          iterations: args.iterations ?? 300,
          tolerant: true,
          fresh: args.fresh === true,
          mode: args.mode,
          fluidMesh: args.mode === 'fluid',
          lifecycle: resident.engineConfig.lifecycle,
        },
      )
      resident.engines.lastChain = { at: new Date().toISOString(), ...chain }
      const modelRecord = modelRecordFor(
        resident.lastRecord?.design ?? X0,
        resident.lastRecord?.condition ?? condition,
      )
      const comparison = compareChains(chain.units, modelRecord)
      touch()
      const lines = ['offline chain through the real tools', '']
      for (const entry of chain.log) {
        lines.push(
          `${entry.unit.padEnd(14)} ${entry.skipped ? 'skipped' : entry.ok ? 'ok' : 'FAILED'}`
          + `${entry.cached ? '  cached' : ''}  ${entry.ms ?? 0} ms`
          + `${entry.resident ? '  warm session' : ''}`
          + `${entry.error ? '  ' + entry.error : ''}`,
        )
      }
      const processAfter = engineProcessState(layout)
      const keptWarm = chain.log.filter((e) => e.kept).map((e) => e.unit)
      lines.push('')
      lines.push('tool processes')
      lines.push(`  kept warm  ${keptWarm.length ? keptWarm.join(', ') + ' (MATLAB session)'
        : 'none: every tool was closed with its job'}`)
      lines.push(`  released   ${(chain.released?.closed ?? [])
        .map((c) => `${c.runtime} pid ${c.pid}${c.rssMb ? ` (${c.rssMb} MB)` : ''}`).join(', ')
        || 'none at the end: the last unit that needed MATLAB closed it'}`)
      lines.push(`  open now   ${processAfter.totals.live === 0
        ? 'none'
        : `${processAfter.totals.live} process(es), ${processAfter.totals.rssMb} MB`}`)
      lines.push('')
      lines.push('real chain              calibrated chain        drift')
      const pairs = [
        ['structure mass kg', comparison.structure.mass, comparison.structure.massModel, comparison.structure.massDriftPct],
        ['structure f1 Hz', comparison.structure.f1, comparison.structure.f1Model, comparison.structure.f1DriftPct],
        ['thrust N', comparison.propulsion.thrust, comparison.propulsion.thrustModel, comparison.propulsion.thrustDriftPct],
        ['burn time s', comparison.propulsion.burn, comparison.propulsion.burnModel, null],
        ['aero CD', comparison.aero.CD, comparison.aero.CDModel, comparison.aero.CDDriftPct],
        ['aero CL', comparison.aero.CL, comparison.aero.CLModel, null],
        ['gain margin dB', comparison.gnc.gm, comparison.gnc.gmModel, null],
        ['phase margin deg', comparison.gnc.pm, comparison.gnc.pmModel, null],
        ['trim deg', comparison.gnc.deltaTrim, comparison.gnc.deltaTrimModel, null],
        ['miss m', comparison.trajectory.miss, comparison.trajectory.missModel, null],
      ]
      for (const [label, real, model, drift] of pairs) {
        lines.push(
          `${label.padEnd(22)} ${String(real ?? '—').padEnd(23)} ${String(model ?? '—').padEnd(23)}`
          + `${drift === null ? '' : drift + ' %'}`,
        )
      }
      return { text: lines.join('\n'), ok: chain.ok, comparison }
    },
  })

  ctx.tools.register({
    name: 'mdo_processes',
    description:
      'Show the engineering software the orchestration currently has open — MATLAB, FreeCAD, Gmsh, '
      + 'SU2, JSBSim, OpenMDAO — with its memory, age and idle time, the lifecycle decisions that kept '
      + 'or closed it, and the policy: a tool process is closed as soon as its discipline finishes, '
      + 'unless a later unit of the same plan still needs it, in which case one session is kept warm '
      + 'and reused. Pass close to release one unit\'s tool process, or "all" of them.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        close: {
          type: 'string',
          description: 'Close the tool process of one unit (for example "structure", "propulsion", "gnc"), or "all".',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const layout = engineLayout(resident.engineConfig)
      if (typeof args.close === 'string' && args.close.trim().length > 0) {
        const closed = await closeEngineProcess(layout, args.close.trim())
        touch()
        const after = engineProcessState(layout)
        const lines = [
          (closed.closed?.length
            ? `closed ${closed.closed.map((c) => `${c.runtime} pid ${c.pid}`
              + `${c.rssMb ? ` (${c.rssMb} MB released)` : ''}`).join(', ')} — ${closed.reason}`
            : `nothing to close: ${closed.reason}`),
          '',
          ...processReport(after),
        ]
        return { text: lines.join('\n'), closed, processes: after }
      }
      const state = engineProcessState(layout)
      return { text: processReport(state).join('\n'), processes: state }
    },
  })

  ctx.tools.register({
    name: 'mdo_optimize',
    description:
      'Take one constrained search step through the stage-9 optimisation plugin. The chain is '
      + 'evaluated at the incumbent and at one forward difference per design variable, the '
      + 'linearisation is handed to the SLSQP driver, and the returned step is reported with its '
      + 'cost. This is the algorithm plugin, not a workflow owner: the graph stays with the '
      + 'controller.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        design: {
          type: 'object',
          additionalProperties: true,
          description: 'Incumbent design vector; omit to use the resident one.',
        },
        condition: {
          type: 'string',
          description: 'Condition id the linearisation is taken at (default A-15km).',
        },
        apply: {
          type: 'boolean',
          description: 'Install the returned step as the resident design (default false).',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const layout = engineLayout(resident.engineConfig)
      const condition = CONDITIONS.find((c) => c.id === args.condition)
        ?? resident.lastRecord?.condition
        ?? CONDITIONS[0]
      const incumbent = { ...X0, ...(resident.lastRecord?.design ?? {}), ...(args.design ?? {}) }
      const levels = { ...currentLevels() }

      const base = evaluate(incumbent, condition, levels, {})
      const f0 = base.J
      const g0 = base.constraints.map((c) => c.g)
      const df = []
      const dg = g0.map(() => [])
      for (const key of VAR_ORDER) {
        const spec = XSPEC[key]
        const probe = { ...incumbent }
        probe[key] = Math.min(spec.hi, Math.max(spec.lo, incumbent[key] + spec.step))
        const delta = probe[key] - incumbent[key]
        if (delta === 0) {
          df.push(0)
          for (const column of dg) column.push(0)
          continue
        }
        const record = evaluate(probe, condition, levels, {})
        df.push((record.J - f0) / delta)
        record.constraints.forEach((c, j) => dg[j].push((c.g - g0[j]) / delta))
      }

      const x0 = VAR_ORDER.map((k) => incumbent[k])
      // Trust region: a single SQP step on a linearisation is only valid locally,
      // and Section 3.3.2 requires the step length to be reduced after a patch.
      const trust = VAR_ORDER.map((k) => 0.03 * (XSPEC[k].hi - XSPEC[k].lo))
      const xl = VAR_ORDER.map((k, i) => Math.max(XSPEC[k].lo, incumbent[k] - trust[i]))
      const xu = VAR_ORDER.map((k, i) => Math.min(XSPEC[k].hi, incumbent[k] + trust[i]))
      const run = await runEngine('optimization', {
        optimization: { x0, xl, xu, f0, df, g0, dg },
      }, layout, { fresh: args.fresh === true, lifecycle: resident.engineConfig.lifecycle })

      const evaluations = 1 + VAR_ORDER.length
      const cost = evaluations * 1 + 400
      if (!run.ok) {
        return { text: `stage-9 plugin failed: ${run.error}\n\n${(run.log ?? '').slice(-1200)}`, ok: false }
      }
      const step = run.result.step
      const next = { ...incumbent }
      VAR_ORDER.forEach((key, i) => { next[key] = run.result.xNew[i] })
      if (args.apply === true) {
        // Applying a step means the chain is re-run at the new point: the recorded
        // state must describe the new candidate, not the linearisation point.
        const record = evaluate(next, condition, levels, {})
        resident.lastRecord = record
        resident.orchestrator.observe(record)
        resident.orchestrator.decide()
        touch()
      }
      const lines = [
        `stage-9 optimisation plugin — ${run.result.tool} / ${run.result.solver}`
          + `${run.cached ? ' (cached)' : ` in ${run.ms} ms`}`,
        '',
        'variable   from        step        to',
      ]
      VAR_ORDER.forEach((key, i) => {
        lines.push(`${key.padEnd(9)} ${incumbent[key].toFixed(4).padStart(9)}`
          + ` ${step[i].toFixed(5).padStart(10)} ${next[key].toFixed(4).padStart(10)}`)
      })
      lines.push('')
      lines.push(`predicted J      ${run.result.predictedObjective.toFixed(3)} kg  (at incumbent ${f0.toFixed(3)})`)
      lines.push(`predicted g      ${run.result.predictedConstraint.map((v) => v.toFixed(3)).join('  ')}`)
      lines.push(`g at incumbent   ${g0.map((v) => v.toFixed(3)).join('  ')}`)
      lines.push('')
      lines.push(`cost ${evaluations} chain evaluations (L1) + 1 solver call (400 L1) = ${cost} L1-equivalents`)
      return { text: lines.join('\n'), ok: true, next, cost }
    },
  })

  ctx.tools.register({
    name: 'mdo_evaluate',
    description:
      'Run the complete nine-unit chain for one design point and one engagement condition, and '
      + 'return the six coupling constraints with their coupling-map indicators. This is the '
      + 'evaluation the controller observes.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        condition: {
          type: 'string',
          description: 'Condition id (for example "A-15km" or "I-6.5-1.8"). Omit for the nominal A-15km case.',
        },
        design: {
          type: 'object',
          additionalProperties: true,
          description: 'Partial design vector overriding the baseline: ln, D, Sf, xf, lg, dt, wc, kg.',
        },
        levels: {
          type: 'object',
          additionalProperties: true,
          description: 'Per-unit fidelity override, for example {"aero":"L2"}.',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const condition = CONDITIONS.find((c) => c.id === args.condition)
        ?? CONDITIONS.find((c) => c.id === 'A-15km')
        ?? CONDITIONS[0]
      const design = { ...X0, ...(args.design ?? {}) }
      const levels = { ...currentLevels(), ...(args.levels ?? {}) }
      const record = evaluate(design, condition, levels, {})
      resident.lastRecord = record
      resident.orchestrator.observe(record)
      resident.orchestrator.decide()
      touch()
      return { text: describeRecord(record), condition: condition.id, feasible: record.feasible }
    },
  })

  ctx.tools.register({
    name: 'mdo_state',
    description:
      'Read the two observable states of the orchestration controller — the design state and the '
      + 'process state — together with the coupling map, the two aggregated pressures and the '
      + 'three-way decision they produce. This does not evaluate anything.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute() {
      const o = resident.orchestrator
      if (!resident.lastRecord) {
        const condition = CONDITIONS.find((c) => c.id === 'A-15km') ?? CONDITIONS[0]
        const record = evaluate(X0, condition, currentLevels(), {})
        resident.lastRecord = record
        o.observe(record)
      }
      const decision = o.decide()
      const d = o.designState
      const z = o.processState
      const lines = [
        'design state  d = (x, g, m, J)',
        `  J = ${d.J.toFixed(2)} kg propellant   miss ${resident.lastRecord.miss.toFixed(3)} m   feasible ${d.feasible ? 'yes' : 'no'}`,
        `  g = ${Object.entries(d.g).map(([k, v]) => `${k}:${v.toFixed(3)}`).join('  ')}`,
        '',
        'process state z = (Br, σ, ρ, ν, τ)',
        `  Br = ${z.Br.toFixed(0)} L1-eq   σ = ${z.sigma}   ρ = ${z.rho.toFixed(4)}   ν = ${z.nu}   τ = ${z.tau}`,
        '',
        'coupling map Φ  (weighted indicators, pd / pz columns)',
        '  C    w      φd      φz      w·φd    w·φz',
      ]
      for (const entry of o.coupling ?? []) {
        lines.push(
          `  ${entry.id.padEnd(4)} ${entry.weight.toFixed(2)}  ${entry.phiD.toFixed(3)}   ${entry.phiZ.toFixed(3)}   `
          + `${entry.pd.toFixed(3)}   ${entry.pz.toFixed(3)}`,
        )
      }
      lines.push('')
      lines.push(`pd = ${o.pd.toFixed(3)} (${o.pdAt})   pz = ${o.pz.toFixed(3)} (${o.pzAt})`)
      lines.push(`θe = ${o.config.thetaE}   θp = ${o.config.thetaP}   patches ${o.patches}/${o.config.patchBudget}   hysteresis ${o.hysteresisLeft}`)
      lines.push(`decision: ${decision.action.toUpperCase()} — ${decision.reason}`)
      touch()
      return { text: lines.join('\n'), action: decision.action }
    },
  })

  ctx.tools.register({
    name: 'mdo_patch',
    description:
      'List the admissible patch productions for the current observation, or apply one. A patch '
      + 'π = (Vπ, Eπ+, Eπ−, σπ) is minimal; a proposal whose closure would reach the protected '
      + 'OpenMDAO driver is rejected and converted into an escalation. The audit record is written '
      + 'before the patch executes.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        apply: {
          type: 'integer',
          description: 'Index of the candidate to apply (1-based, from the listing). Omit to list candidates only.',
        },
        production: {
          type: 'string',
          description: 'Apply the first candidate using this production instead of an index.',
          enum: ['insert-check', 'replace-model', 'resequence', 'split-sample', 'escalate-local'],
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const o = resident.orchestrator
      if (!resident.lastRecord) {
        const condition = CONDITIONS.find((c) => c.id === 'A-15km') ?? CONDITIONS[0]
        resident.lastRecord = evaluate(X0, condition, currentLevels(), {})
        o.observe(resident.lastRecord)
      }
      o.decide()
      const candidates = o.propose()
      const lines = ['candidate  constraint  production       unit            label']
      candidates.forEach((c, i) => {
        const check = o.admissible(c)
        lines.push(
          `${String(i + 1).padStart(9)}  ${c.constraint.padEnd(10)}  ${c.production.padEnd(16)} `
          + `${c.unit.padEnd(15)} ${c.label}${check.ok ? '' : '   [rejected: ' + check.reason + ']'}`,
        )
      })
      const index = args.apply
      const wanted = args.production
      let chosen = null
      if (typeof index === 'number' && index >= 1 && index <= candidates.length) {
        chosen = candidates[index - 1]
      } else if (typeof wanted === 'string') {
        chosen = candidates.find((c) => c.production === wanted) ?? null
      }
      if (!chosen) {
        return { text: lines.join('\n') + '\n\nNo patch applied.', applied: false }
      }
      const built = o.buildPatch(chosen)
      if (!built.ok) {
        return {
          text: lines.join('\n') + `\n\nRejected: ${built.reason}. The proposal converts into an escalation.`,
          applied: false,
        }
      }
      const record = o.auditRecord(built.patch)
      record.verification = o.verify(record)
      const path = await writeAuditRecord(ctx, JSON.parse(JSON.stringify(record)))
      o.applyPatch(built.patch)
      o.completeAudit(record)
      touch()
      const detail = [
        '',
        `applied π${o.patches}: ${built.patch.production} on ${built.patch.unit}`,
        `  Vπ     = [${built.patch.V.join(', ')}]`,
        `  Eπ+    = [${built.patch.Eplus.join(', ') || '—'}]`,
        `  Eπ−    = [${built.patch.Eminus.join(', ') || '—'}]`,
        `  σπ     = ${built.patch.stigma}`,
        `  C(π)   = ${built.patch.cost.total} L1-eq (switch ${built.patch.cost.switchCost}, migrate ${built.patch.cost.migrateCost}, recompute ${built.patch.cost.recompute})`,
        `  audit  = ${path ?? 'not written'}`,
        record.verification.length
          ? `  verification flagged: ${record.verification.map((v) => v.issue).join('; ')}`
          : '  verification: every named unit inside its declared validity range',
      ]
      return { text: lines.join('\n') + detail.join('\n'), applied: true }
    },
  })

  ctx.tools.register({
    name: 'mdo_campaign',
    description:
      'Run an orchestrated design campaign: the controller decides between continue, patch and '
      + 'escalate at every iteration while a projected search moves the eight design variables. '
      + 'Arms A–F reproduce the comparison of the paper (fixed, static, dual-state, scalar, rule '
      + 'engine, regeneration). Returns the equal-budget metrics and the condition-level table.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        arm: {
          type: 'string',
          description: 'Orchestration policy: A fixed, B static fidelity, C dual-state controller, D scalar indicator, E rule engine, F regeneration.',
          enum: ['A', 'B', 'C', 'D', 'E', 'F'],
        },
        iterations: {
          type: 'integer',
          description: 'Maximum number of decide-execute iterations (default 16).',
        },
        conditions: {
          type: 'string',
          description: 'Condition selector: "all", a group list such as "A,C,I", or omitted for all.',
        },
        budget: {
          type: 'integer',
          description: 'Campaign budget in L1-equivalents (default 8000).',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const arm = ['A', 'B', 'C', 'D', 'E', 'F'].includes(args.arm) ? args.arm : 'C'
      const iterations = Number.isFinite(args.iterations) ? args.iterations : 16
      const budget = Number.isFinite(args.budget) ? args.budget : 8000
      const conditions = args.conditions ?? 'A,C,E,G,I'

      const orchestrator = new Orchestrator({ arm, budget })
      orchestrator.resets()
      resident.campaign = { running: true, arm, iteration: 0, total: iterations, history: [], result: null }
      touch()

      const result = runCampaign({
        arm,
        iterations,
        conditions,
        controller: { budget },
        writeAudit: (record) => { void writeAuditRecord(ctx, record) },
        onProgress: (p) => {
          resident.campaign.iteration = p.iteration
          resident.campaign.history.push({
            i: p.iteration, pd: p.pd, pz: p.pz, action: p.action, J: p.J, budget: p.budget,
          })
          if (resident.campaign.history.length > 60) resident.campaign.history.shift()
          touch()
        },
      })

      resident.orchestrator = result.controller
      resident.lastRecord = result.controller.lastRecord
      const s = result.summary
      resident.campaign = {
        running: false,
        arm,
        armName: result.armName,
        iteration: result.iterations,
        total: iterations,
        history: resident.campaign?.history ?? [],
        result: {
          passRate: s.passRate,
          medianMiss: s.medianMiss,
          p90Miss: s.p90Miss,
          l2Calls: s.l2Calls,
          reconfigurations: s.reconfigurations,
          invalid: s.invalidEvaluations,
          budget: s.budget,
          budgetRemaining: s.budgetRemaining,
        },
      }
      touch()

      const lines = [
        `arm ${arm} (${result.armName}) — ${result.iterations} iterations, budget ${budget} L1-eq`,
        '',
        `pass rate        ${(s.passRate * 100).toFixed(1)}%   (${s.passed}/${s.evaluated} judged conditions)`,
        `median miss      ${s.medianMiss.toFixed(3)} m   p90 ${s.p90Miss.toFixed(3)} m   max ${s.maxMiss.toFixed(2)} m`,
        `L2 calls         ${s.l2Calls}`,
        `reconfigurations ${s.reconfigurations}`,
        `invalid evals    ${s.invalidEvaluations}`,
        `budget           ${s.budget} spent, ${s.budgetRemaining} remaining`,
        '',
        'final design vector',
        ...VAR_ORDER.map((k) => `  ${k.padEnd(4)} ${result.design[k].toFixed(4)} ${XSPEC[k].unit.padEnd(6)} ${XSPEC[k].label}`),
        '',
        'condition groups',
        'group  n  judged  pass  median miss (m)',
      ]
      for (const key of Object.keys(s.groups).sort()) {
        const g = s.groups[key]
        const med = g.misses.length
          ? g.misses.slice().sort((a, b) => a - b)[Math.floor(g.misses.length / 2)]
          : 0
        lines.push(`${key.padEnd(6)} ${String(g.n).padStart(2)} ${String(g.judged).padStart(7)} ${String(g.pass).padStart(5)} ${med.toFixed(2).padStart(16)}`)
      }
      return { text: lines.join('\n'), arm, summary: s, design: result.design }
    },
  })

  ctx.tools.register({
    name: 'mdo_campaign_online',
    description:
      'Run the online orchestration campaign on the executable workflow graph, driven by this '
      + 'plugin\'s own dual-state controller: the resident instance is replaced by the online '
      + 'orchestrator, so the panel observes the same campaign the tool reports. The graph is '
      + 'compiled from a topology descriptor and executed node by node with an artefact cache; '
      + 'every reconfiguration is a real edit (a case promoted to its solver implementation, a '
      + 'validity gate inserted ahead of the aerodynamic unit, two units re-sequenced) and is '
      + 'charged to the campaign budget.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        steps: {
          type: 'integer',
          description: 'Search steps over the 53-condition pool (default 24, maximum 90).',
        },
        budget: {
          type: 'integer',
          description: 'Campaign budget in L1-equivalents (default 20000).',
        },
        solverBudget: {
          type: 'integer',
          description: 'Maximum solver-backed executions the campaign may make (default 3).',
        },
        arm: {
          type: 'string',
          enum: ['A', 'C'],
          description: 'A is the fixed workflow (no reconfiguration), C the dual-state controller (default).',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const arm = args.arm === 'A' ? 'A' : 'C'
      const steps = Math.max(4, Math.min(90, Number.isFinite(args.steps) ? args.steps : 24))
      const budget = Number.isFinite(args.budget) ? args.budget : 20000
      const solverBudget = Math.max(0, Math.min(8, Number.isFinite(args.solverBudget) ? args.solverBudget : 3))
      const layout = engineLayout(resident.engineConfig)

      const orchestrator = new OnlineOrchestrator({
        arm,
        budget,
        thetaE: CONTROL.thetaE,
        thetaP: CONTROL.thetaP,
        hysteresis: 1,
        patchBudget: 8,
        maxPatchSize: 3,
        auditPath: resident.orchestrator.config.auditPath,
      })
      orchestrator.resets()
      // the panel reads resident.orchestrator: from here on it reads this campaign
      resident.orchestrator = orchestrator
      resident.campaign = { running: true, arm, iteration: 0, total: steps, history: [], result: null }
      touch()

      try {
        const result = await runOnlineCampaign({
          orchestrator,
          layout,
          steps,
          solverBudget,
          writeAudit: (record) => { void writeAuditRecord(ctx, record) },
          onProgress: (p) => {
            resident.campaign.iteration = p.i
            resident.campaign.history.push(p)
            touch()
          },
        })
        resident.lastRecord = result.lastRecord
        resident.campaign.running = false
        resident.campaign.result = {
          passRate: result.passRate,
          medianMiss: result.medianMiss,
          costL1: result.costL1,
          reconfigurations: result.reconfigurations,
        }
        touch()

        const lines = [
          `online orchestration campaign — arm ${arm}, ${result.steps} search steps`,
          '',
          `pass rate        ${(100 * result.passRate).toFixed(1)} %  (${result.passed}/${result.judged} conditions)`,
          `median miss      ${Number.isFinite(result.medianMiss) ? result.medianMiss.toFixed(3) : '—'} m`,
          `budget           ${result.costL1} L1-eq spent, ${result.budgetRemaining} left`,
          `solver executions${String(result.solverExecutions).padStart(4)}`,
          `reconfigurations ${result.reconfigurations}`,
          `audit records    ${result.auditRecords}`,
          '',
          'final topology',
        ]
        const t = result.topology
        for (const [unit, level] of Object.entries(t.levels)) {
          lines.push(`  ${unit.padEnd(13)} ${level}`)
        }
        lines.push(`  validity gate   ${t.checks.aero ? 'ahead of the aerodynamic unit' : 'none'}`)
        const cases = Object.entries(t.cases ?? {})
        lines.push(`  promoted cases  ${cases.length ? cases.map(([c, l]) => `${c}:${l}`).join(', ') : 'none'}`)
        lines.push(`  re-sequenced    ${t.resequenced ? 'yes' : 'no'}`)
        if (result.patches.length) {
          lines.push('')
          lines.push('reconfigurations')
          for (const p of result.patches) {
            lines.push(`  step ${String(p.step).padStart(3)}  ${p.condition.padEnd(12)} ${p.production.padEnd(14)} ${p.label}`)
          }
        }
        lines.push('')
        lines.push(`the panel now observes this campaign (GET /api/missile-mdo/state)`)
        return { text: lines.join('\n'), summary: result }
      } catch (error) {
        resident.campaign.running = false
        resident.error = String(error?.message ?? error)
        touch()
        throw error
      }
    },
  })

  ctx.tools.register({
    name: 'mdo_audit',
    description:
      'Read the append-only audit log of orchestration decisions. Each record is written before '
      + 'execution and carries the two states, the coupling map, the decision, the patch and the '
      + 'verification findings, so a reviewer can replay why the process changed.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'integer', description: 'Number of most recent records to show (default 5).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const limit = Number.isFinite(args.limit) ? Math.max(1, args.limit) : 5
      const path = auditPath(ctx)
      let raw = ''
      try {
        raw = await readFile(path, 'utf8')
      } catch {
        return { text: `no audit log yet at ${path}`, records: 0 }
      }
      const records = raw.split('\n').filter(Boolean).map((line) => {
        try { return JSON.parse(line) } catch { return null }
      }).filter(Boolean)
      const tail = records.slice(-limit)
      const lines = [`audit log ${path} — ${records.length} record(s)`, '']
      for (const r of tail) {
        lines.push(`#${r.seq} ${r.at}  arm ${r.arm}  iteration ${r.iteration}`)
        lines.push(`  d: J = ${r.designState?.J?.toFixed?.(2) ?? '—'} kg   feasible ${r.designState?.feasible ?? '—'}`)
        lines.push(`  z: Br ${r.processState?.Br?.toFixed?.(0) ?? '—'}  σ ${r.processState?.sigma ?? '—'}  ρ ${r.processState?.rho?.toFixed?.(4) ?? '—'}  ν ${r.processState?.nu ?? '—'}  τ ${r.processState?.tau ?? '—'}`)
        lines.push(`  pd ${r.decision?.pd?.toFixed?.(3) ?? '—'}   pz ${r.decision?.pz?.toFixed?.(3) ?? '—'}   action ${r.decision?.action ?? '—'}`)
        if (r.patch) {
          lines.push(`  π: ${r.patch.production} on ${r.patch.V?.join(', ')}  σπ ${r.patch.stigma}  C(π) ${r.patch.cost?.total ?? '—'}`)
        }
        const v = r.verification ?? []
        lines.push(`  verification: ${v.length ? v.map((f) => f.issue).join('; ') : 'clean'}   completed ${r.completed}`)
        lines.push('')
      }
      return { text: lines.join('\n'), records: records.length }
    },
  })

  ctx.tools.register({
    name: 'mdo_panel',
    description:
      'Show the orchestration status of the panel: per-module status and metrics, the controller '
      + 'phases, the six constraints and the campaign in progress. Use it when the user asks what '
      + 'the nine-module panel currently shows.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute() {
      const s = snapshot()
      const lines = [
        `revision ${s.rev}   arm ${s.controller.arm} (${s.controller.armName})   σ ${s.controller.sigma}`,
        '',
        'module            status     level  metric',
      ]
      for (const m of s.modules) {
        lines.push(`${m.name.padEnd(18)}${m.status.padEnd(11)}${m.level.padEnd(7)}${m.metric ? m.metric.label + ' ' + m.metric.value : ''}`)
      }
      lines.push('')
      for (const p of s.controller.phases) {
        lines.push(`${p.title.padEnd(18)} ${p.state}   ${p.actions.map((a) => a.title).join(' / ')}`)
      }
      lines.push('')
      lines.push(`decision ${s.controller.decision.action.toUpperCase()}  pd ${s.controller.decision.pd.toFixed(3)}  pz ${s.controller.decision.pz.toFixed(3)}`)
      lines.push(`budget ${s.controller.budgetRemaining}/${s.controller.budgetTotal} L1-eq   patches ${s.controller.patches}   audit records ${s.audit.records}`)
      // a graph record can carry a non-finite miss distance when a node fails; the
      // harness rejects a tool value that is not lossless JSON, so non-finite
      // numbers are normalised to null on the way out
      return JSON.parse(JSON.stringify({ text: lines.join('\n'), snapshot: s },
        (_key, value) => (typeof value === 'number' && !Number.isFinite(value) ? null : value)))
    },
  })

  ctx.tools.register({
    name: 'mdo_grammar',
    description:
      'Show the three-level skill grammar that bounds the controller: campaign templates, the five '
      + 'patch productions with their cost classes, and the capability declarations of the units.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute() {
      const lines = [
        'L3 campaign   templates: ' + Object.values(TEMPLATES).map((t) => `${t.id} (${t.name})`).join(', '),
        `              patch budget ${CONTROL.patchBudget}, θe ${CONTROL.thetaE}, θp ${CONTROL.thetaP}, hysteresis ${CONTROL.hysteresis}`,
        '',
        'L2 phase      templates may be replaced only with evidence; the harness accepts a patch',
        '              only from the five productions below',
        '              production       touches  cost class              targets',
      ]
      for (const p of PRODUCTIONS) {
        lines.push(`              ${p.id.padEnd(16)} ${String(p.touches).padStart(7)}  ${p.cost.padEnd(23)} ${p.targets.join(', ')}`)
      }
      lines.push('')
      lines.push('L1 capability units declare ports, cost class, validity range and skill binding;')
      lines.push('              the OpenMDAO driver is protected: no patch may name it.')
      return { text: lines.join('\n') }
    },
  })

  /* ---------------- benchmark session ---------------- */

  const jsonSafe = (value) => JSON.parse(JSON.stringify(value, (_key, v) => (
    typeof v === 'number' && !Number.isFinite(v) ? null : v)))

  const benchReport = (bench, headline) => {
    const v = bench.verdict
    const lines = [
      `bench  ${headline}`,
      `ledger ${bench.spent}/${bench.budget} L1   left ${bench.left}   actions ${bench.actions.length}`
        + `   gate ${bench.gate ? 'on' : 'off'}`,
      `design J ${v.J.toFixed(2)} kg   pass ${v.pass}/${v.judged}   band ${v.band ? 'yes' : 'NO'}`
        + `   median miss ${Number.isFinite(v.median) ? v.median.toFixed(3) : 'n/a'} m`
        + `   p90 ${Number.isFinite(v.p90) ? v.p90.toFixed(3) : 'n/a'} m`,
      `fails  ${Object.entries(v.fails).map(([k, n]) => `${k}:${n}`).join('  ') || 'none'}`,
      `levels ${Object.entries(bench.levels).map(([k, x]) => `${k}=${x}`).join(' ')}`,
      `design ${VAR_ORDER.map((k) => `${k}=${bench.design[k].toFixed(4)}`).join(' ')}`,
    ]
    return lines.join('\n')
  }

  ctx.tools.register({
    name: 'mdo_bench',
    description:
      'One benchmark session of the missile MDO task: a design vector, a fifty-three-condition '
      + 'verdict, and an L1 ledger. Use action=search to move the design, promote to raise one '
      + 'unit to the solver level, gate to refuse extrapolated evaluations, finish to close the '
      + 'session and return the ledger. Every evaluation is charged to the ledger, so a session is '
      + 'comparable with a campaign at the same budget. Set mediated=true to route each action '
      + 'through the orchestration controller, which refuses actions with no causal path to a '
      + 'binding constraint and switches a search regime whose return is not negative.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['reset', 'state', 'evaluate', 'search', 'promote', 'gate', 'finish'],
          description: 'Session action. reset starts a new session.',
        },
        budget: {
          type: 'integer',
          description: 'Budget of a new session in L1-equivalents (default 4000).',
        },
        seed: {
          type: 'integer',
          description: 'Seed index of a new session; recorded in the ledger.',
        },
        regime: {
          type: 'string',
          enum: ['penalty', 'feasibility'],
          description: 'Search regime: the campaign penalty gradient, or feasibility-first pattern search.',
        },
        steps: {
          type: 'integer',
          description: 'Steps (penalty) or sweeps (feasibility) to run, 1-40.',
        },
        unit: {
          type: 'string',
          description: 'Capability unit to promote to L2 (aero, structure, gnc, trajectory, ...).',
        },
        design: {
          type: 'object',
          additionalProperties: true,
          description: 'Partial design vector for action=evaluate.',
        },
        apply: {
          type: 'boolean',
          description: 'With action=evaluate, adopt the candidate as the incumbent '
            + '(default false: evaluate it as a probe only).',
        },
        on: {
          type: 'boolean',
          description: 'Enable (true) or disable (false) the validity gate.',
        },
        mediated: {
          type: 'boolean',
          description: 'Route the action through the orchestration controller (default false).',
        },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => textBlock(value.text ?? ''),
    },
    async execute(args = {}) {
      const action = BENCH_ACTIONS.includes(args.action) ? args.action : 'state'
      if (action === 'reset' || !resident.bench) {
        resident.bench = new Bench()
        resident.bench.reset({ budget: args.budget, seed: args.seed })
        touch()
      }
      const bench = resident.bench
      if (action === 'reset') {
        return { text: benchReport(bench, 'reset'), ok: true, ...jsonSafe(bench.snapshot()) }
      }
      if (action === 'state') {
        return { text: benchReport(bench, 'state'), ok: true, ...jsonSafe(bench.snapshot()) }
      }
      if (bench.closed) {
        return { text: 'session closed — call action=reset to start a new one', ok: false }
      }

      let effective = { ...args }
      let refused = null
      if (args.mediated === true) {
        const verdict = bench.mediate(action, effective)
        if (!verdict.allow) {
          refused = verdict.reason
          touch()
          return {
            text: `controller refused the action\n\n${verdict.reason}\n\n` + benchReport(bench, `${action}: refused`),
            ok: true,
            refused: true,
            reason: verdict.reason,
            ...jsonSafe(bench.snapshot()),
          }
        }
        if (verdict.redirect) effective = { ...effective, regime: verdict.redirect }
      }

      let result
      let headline = action
      if (action === 'evaluate') {
        result = bench.evaluateAction(effective.design, effective.apply === true)
        headline = `evaluate${effective.apply === true ? ' (adopted)' : ''}`
      } else if (action === 'search') {
        result = bench.searchAction(effective.regime, effective.steps)
        headline = `search ${effective.regime ?? 'penalty'} x${effective.steps ?? 1}`
      } else if (action === 'promote') {
        result = bench.promoteAction(effective.unit)
        headline = `promote ${effective.unit ?? '?'}`
      } else if (action === 'gate') {
        result = bench.gateAction(effective.on)
        headline = `gate ${bench.gate ? 'on' : 'off'}`
      } else {
        result = bench.finishAction()
        headline = 'finish'
      }
      touch()

      const extra = []
      if (result.ok === false) extra.push(`refused: ${result.reason}`)
      if (Number.isFinite(result.used)) extra.push(`charged ${result.used} evaluations + ${bench.verdict.judged} verdict evaluations`)
      if (Number.isFinite(result.deltaPass)) {
        extra.push(`effect of the promotion: pass ${result.deltaPass >= 0 ? '+' : ''}${result.deltaPass}, `
          + `J ${result.deltaJ >= 0 ? '+' : ''}${result.deltaJ.toFixed(2)} kg`)
      }
      if (result.note) extra.push(result.note)
      if (action === 'finish' && result.ledger) {
        extra.push('')
        extra.push('ledger')
        for (const row of result.ledger) {
          extra.push(`  ${String(row.i).padStart(2)} ${row.action.padEnd(9)} ${String(row.detail).padEnd(18)} `
            + `cost ${String(row.cost).padStart(5)}  spent ${String(row.spent).padStart(5)}  `
            + `J ${row.J === null ? '   -  ' : row.J.toFixed(1).padStart(6)}  pass ${row.pass ?? '-'}`)
        }
      }
      const text = [benchReport(bench, headline), ...(extra.length ? ['', ...extra] : [])].join('\n')
      return { text, ...jsonSafe({ ...bench.snapshot(), ...result }) }
    },
  })

  /* ---------------- panel endpoint ---------------- */

  let disposeRoute = null
  const webServer = ctx.get('webServer')
  if (webServer) {
    disposeRoute = webServer.register({
      kind: 'exact',
      path: '/api/missile-mdo/state',
      resource: async () => new Response(JSON.stringify(snapshot()), {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        },
      }),
    })
  }

  ctx.effect(() => () => {
    if (disposeRoute) disposeRoute()
    // unloading the plugin must not leave engineering software running: a warm session
    // holds about a gigabyte, and the resident host would otherwise live on unattended
    void releaseEngineSessions(engineLayout(resident.engineConfig), 'plugin disposed')
  })
}

export { Orchestrator, ARMS, CONTROL, REQUIREMENTS, UNIT_BY_ID, summarize }
