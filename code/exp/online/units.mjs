/**
 * The nine capability units of the online orchestration graph.
 *
 * Each unit is a node with named input and output ports. A node has one
 * implementation per fidelity level; the L2 implementation of the aerodynamic and
 * structural units is a real solver call (SU2, MATLAB), which is what makes an
 * escalation cost seconds instead of microseconds and change the answer.
 *
 * The offline chain appears here only as an input: the aerodynamic unit reads the
 * coefficient table that the offline calibration produced, and its L1
 * implementation interpolates that table.
 */
import { runEngine } from '../../missile-mdo/lib/engines/index.js'
import {
  geometryOf, geometryUnit, structureUnit, meshUnit, aeroUnit, propulsionUnit,
  gncUnit, simulate, aeroModel, newInstrumentation,
} from '../../missile-mdo/lib/discipline.js'

export const UNIT_ORDER = ['design', 'geometry', 'structure', 'mesh', 'aero',
  'propulsion', 'gnc', 'trajectory']

/** Price of one node execution, in L1-equivalents (300-iteration solve = 400). */
export function priceOf(unit, level) {
  if (level !== 'L2') return 1
  if (unit === 'aero') return 400
  if (unit === 'structure') return 400
  return 20
}

/**
 * Execute one unit node.
 * @param node   { id, unit, level, params }
 * @param inputs resolved port values declared by the descriptor
 * @param ctx    { x, condition, layout }
 */
export async function runUnit(node, inputs, ctx) {
  const x = ctx.x
  const cond = ctx.condition
  const level = node.level ?? 'L1'
  const inst = newInstrumentation()
  const geo = inputs.geo ?? geometryOf(x)

  switch (node.unit) {
    case 'design':
      return { ok: true, x, geo, inst }

    case 'geometry':
      return { ok: true, geometry: geometryUnit(x, geo), geo }

    case 'structure': {
      const st = structureUnit(x, geo, level === 'L2' ? 'L2' : 'L1', inst)
      if (level === 'L2') {
        const run = await runEngine('structure', { design: x, condition: cond }, ctx.layout, {})
        if (!run.ok || !Number.isFinite(run.result?.f1)) {
          return { ok: false, error: `structure L2 failed: ${run.error}`, structure: st }
        }
        return {
          ok: true,
          structure: { ...st, f1: run.result.f1, mass: run.result.mass ?? st.mass,
            iyy: run.result.iyy ?? st.iyy, xcg: run.result.xcg ?? st.xcg },
          source: 'MATLAB beam solve',
        }
      }
      return { ok: true, structure: st, source: 'equivalent beam' }
    }

    case 'mesh':
      return { ok: true, mesh: meshUnit(x, geo), geo }

    case 'aero': {
      const table = aeroUnit(x, geo, cond, level === 'L0' ? 'L0' : 'L1', inst)
      if (node.params?.check) {
        // inserted validity check: the request is refused when the table cannot
        // answer it, and the evaluation fails rather than extrapolating
        if (table.outside) {
          return { ok: false, refusal: 'outside the declared validity range of the coefficient table', aero: table }
        }
      }
      if (level === 'L2') {
        const run = await runEngine('aero', {
          design: x, condition: cond,
          alphaDeg: node.params?.alphaDeg ?? 2.0,
          iterations: node.params?.iterations ?? 300,
          timeoutMs: 900000,
        }, ctx.layout, {})
        if (!run.ok || !Number.isFinite(run.result?.CL)) {
          return { ok: false, error: `aero L2 failed: ${run.error}`, aero: table }
        }
        const scale = run.result.CL / Math.max(1e-9, table.CL)
        return {
          ok: true,
          aero: { ...table, CL: run.result.CL, CD: run.result.CD ?? table.CD,
            CMz: run.result.CMz ?? table.CMz, cNa: table.cNa * scale, cMa: table.cMa * scale,
            outside: false, solver: run.result.iterations },
          source: 'SU2 solver solve',
        }
      }
      return { ok: true, aero: table, source: 'coefficient table' }
    }

    case 'propulsion':
      return { ok: true, propulsion: propulsionUnit(x, geo, 'L1'), geo }

    case 'gnc': {
      const struct = inputs.structure
      const aero = inputs.aero
      const prop = inputs.propulsion
      const am = aeroModel(cond, struct, geo, x)
      // the loop analysis consumes the engineering slopes of the model, exactly as
      // the monolithic evaluation does; only CL, CD and CMz come from the aero unit
      const aeroEff = { ...aero, cNa: am.cNa, cMa: am.cMa, cMd: am.cMd, cNd: am.cNd }
      const ref = { q: am.q, V: am.V, cNa: aeroEff.cNa, cMa: aeroEff.cMa,
        cMd: aeroEff.cMd, moment: prop.moment }
      const g = gncUnit(x, geo, cond, level === 'L2' ? 'L2' : 'L1', inst, ref,
        { total: struct.mass }, struct)
      return { ok: true, gnc: g, aeroEff }
    }

    case 'trajectory': {
      const struct = inputs.structure
      const aero = inputs.aero
      const am = aeroModel(cond, struct, geo, x)
      const aeroEff = { ...aero, cNa: am.cNa, cMa: am.cMa, cMd: am.cMd, cNd: am.cNd }
      const traj = simulate(x, geo, cond, level === 'L2' ? 'L2' : 'L1',
        { mass: struct.mass, iyy: struct.iyy }, inputs.propulsion, aeroEff,
        inputs.gnc, inst)
      return { ok: true, trajectory: traj }
    }

    default:
      return { ok: false, error: `unknown unit ${node.unit}` }
  }
}
