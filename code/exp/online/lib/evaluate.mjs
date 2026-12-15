/**
 * Executable evaluation graph for the online orchestration campaign.
 *
 * A topology is a descriptor over the nine capability units: an ordered node list
 * with named port bindings and a fidelity level per node. A patch edits the topology
 * state, so the descriptor, the executed work and the answer change together.
 */
import { descriptor, compile, execute } from '../../offline/lib/graph.mjs'
import { runUnit, priceOf } from '../units.mjs'
import { assembleConstraints, newInstrumentation } from '../../../missile-mdo/lib/discipline.js'
import { REQUIREMENTS } from '../../../missile-mdo/lib/params.js'

/** Default topology: the linear chain of Figure 7 with the cross links of the bus. */
export function defaultTopology() {
  return {
    order: ['design', 'geometry', 'structure', 'mesh', 'aero', 'propulsion', 'gnc', 'trajectory'],
    levels: { design: 'L0', geometry: 'L0', structure: 'L1', mesh: 'L2', aero: 'L1',
      propulsion: 'L1', gnc: 'L1', trajectory: 'L1' },
    checks: {},
    cases: {},
    resequenced: false,
  }
}

/** Build the descriptor of a topology state for one case. */
export function buildTopology(topo, conditionId) {
  const nodes = [
    { id: 'design', unit: 'design', level: topo.levels.design, in: {}, out: ['x', 'geo'] },
    { id: 'geometry', unit: 'geometry', level: topo.levels.geometry,
      in: { x: 'design.x' }, out: ['geometry', 'geo'] },
    { id: 'structure', unit: 'structure', level: topo.levels.structure,
      in: { x: 'design.x', geo: 'geometry.geo' }, out: ['structure'] },
    { id: 'mesh', unit: 'mesh', level: topo.levels.mesh,
      in: { geometry: 'geometry.geometry' }, out: ['mesh'] },
    { id: 'aero', unit: 'aero',
      level: topo.cases?.[conditionId] ?? topo.levels.aero,
      in: { mesh: 'mesh.mesh', x: 'design.x' }, out: ['aero'],
      params: { check: topo.checks.aero === true, alphaDeg: 2.0, iterations: 300 } },
    { id: 'propulsion', unit: 'propulsion', level: topo.levels.propulsion,
      in: { x: 'design.x', geo: 'geometry.geo' }, out: ['propulsion'] },
    { id: 'gnc', unit: 'gnc', level: topo.levels.gnc,
      in: { structure: 'structure.structure', aero: 'aero.aero',
        propulsion: 'propulsion.propulsion' }, out: ['gnc'] },
    { id: 'trajectory', unit: 'trajectory', level: topo.levels.trajectory,
      in: { structure: 'structure.structure', aero: 'aero.aero',
        propulsion: 'propulsion.propulsion', gnc: 'gnc.gnc' }, out: ['trajectory'] },
  ].filter((n) => topo.order.includes(n.id))

  if (topo.resequenced) {
    const i = nodes.findIndex((n) => n.id === 'structure')
    const moved = nodes.splice(i, 1)[0]
    const j = nodes.findIndex((n) => n.id === 'geometry')
    nodes.splice(j, 0, moved)
  }
  return descriptor(nodes)
}

export function compileTopology(topo, conditionId) {
  return compile(buildTopology(topo, conditionId ?? '__none__'))
}

/** The number of nodes the graph will execute, used for the process indicators. */
export function graphSize(topo, conditionId) {
  return buildTopology(topo, conditionId).nodes.length
}

/**
 * Evaluate one design at one condition through the graph.
 * @returns a record in the shape the controller observes
 */
export async function evaluateGraph({ x, condition, topo, cache, layout }) {
  const order = compileTopology(topo, condition.id)
  const calls = []
  let cost = 0
  let solverCalls = 0
  const ctx = {
    x, condition, layout, cache,
    // the flight condition is an input of the aerodynamic, guidance and trajectory
    // units only; the other six are per-design and are computed once
    keyConditionOf: (unit) => (['aero', 'gnc', 'trajectory'].includes(unit) ? condition : '__design__'),
    executors: {},
  }
  const units = ['design', 'geometry', 'structure', 'mesh', 'aero', 'propulsion', 'gnc', 'trajectory']
  for (const u of units) {
    ctx.executors[u] = async (a) => {
      const r = await runUnit(a.node, a.inputs, ctx)
      const price = priceOf(a.node.unit, a.node.level)
      cost += price
      if (a.node.level === 'L2' && a.node.unit === 'aero') solverCalls++
      if (a.node.level === 'L2' && a.node.unit === 'structure') solverCalls++
      calls.push({ node: a.node.id, unit: a.node.unit, level: a.node.level, price, ok: r.ok !== false })
      return r
    }
  }
  const { artefacts, report } = await execute(order, ctx)

  const traj = artefacts.trajectory?.trajectory
  const gnc = artefacts.gnc?.gnc
  const struct = artefacts.structure?.structure
  const aero = artefacts.aero?.aero
  const prop = artefacts.propulsion?.propulsion
  const geo = artefacts.design?.geo
  const ok = Boolean(traj && gnc && struct && aero && prop) && report.failed.length === 0

  let constraints = []
  let violation = 1
  let smPct = 0
  if (ok) {
    const inst = newInstrumentation()
    const phiZ = [
      inst.modalCalls / Math.max(1, inst.modalCalls + inst.controlCalls),
      inst.limitCycles / Math.max(1, inst.evals),
      inst.trims / Math.max(1, inst.trims + inst.controlCalls),
      aero.outside ? 0.60 : 0.15,
      inst.handoverReinit / 3,
      inst.asymmetric / Math.max(1, inst.evals),
    ]
    const built = assembleConstraints({ ...condition }, struct, geo, gnc, traj, phiZ)
    constraints = built.constraints
    smPct = built.smPct
    violation = constraints.reduce((s, c) => s + Math.max(0, c.g) ** 2, 0)
  }

  return {
    design: x,
    condition,
    topology: { levels: { ...topo.levels }, checks: { ...topo.checks },
      resequenced: !!topo.resequenced, size: order.length,
      cases: { ...(topo.cases ?? {}) } },
    units: { design: artefacts.design, geometry: artefacts.geometry?.geometry, structure: struct,
      mesh: artefacts.mesh?.mesh, aero, propulsion: prop, gnc, trajectory: traj },
    constraints,
    smPct,
    J: struct?.mProp ?? 0,
    miss: traj?.miss ?? Number.NaN,
    violation,
    feasible: ok && violation < 1e-12,
    ok,
    sigma: Object.values(topo.levels).some((v) => v === 'L2') ? 'L2' : 'L1',
    promoted: Object.entries(topo.levels).filter(([, v]) => v === 'L2').map(([u]) => u),
    cost: { l1: cost },
    solverCalls,
    calls,
    reused: report.reused,
    failed: report.failed,
    sources: Object.fromEntries(Object.entries(artefacts).map(([k, v]) => [k, v?.source ?? ''])),
  }
}

export { REQUIREMENTS }
