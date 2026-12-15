/**
 * The online orchestration controller of the plugin.
 *
 * It is the same `Orchestrator` the panel reads — the criterion, the two pressures,
 * the patch algebra, the admissibility rules and the audit are all inherited — with
 * two additions that only make sense when the workflow is an executable graph:
 *
 *   - the repair table names the productions that the graph can actually accept
 *     (a validity gate ahead of the aerodynamic unit, a per-case promotion, a
 *     structural promotion, a re-sequencing);
 *   - `patchTopology` applies the chosen production to the topology descriptor, so
 *     the patch changes which nodes the campaign executes.
 */
import { Orchestrator } from '../controller.js'

/** Repairs of the online graph, keyed by the constraint they target. */
export const GRAPH_REPAIRS = Object.freeze({
  C1: [
    { production: 'replace-model', unit: 'structure', level: 'L2', label: 'MATLAB structural solve' },
    { production: 'resequence', unit: 'structure', other: 'geometry', label: 'structure before geometry' },
  ],
  C2: [
    { production: 'insert-check', unit: 'aero', label: 'validity gate before the aerodynamic unit' },
  ],
  C3: [
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'SU2 solve for this case' },
    { production: 'insert-check', unit: 'aero', label: 'validity gate before the aerodynamic unit' },
  ],
  C4: [
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'SU2 solve for this case' },
    { production: 'insert-check', unit: 'aero', label: 'validity gate before the aerodynamic unit' },
  ],
  C5: [
    { production: 'escalate-local', unit: 'trajectory', level: 'L2', label: 'refined trajectory integration' },
  ],
  C6: [
    { production: 'escalate-local', unit: 'aero', level: 'L2', label: 'SU2 solve for this case' },
    { production: 'replace-model', unit: 'structure', level: 'L2', label: 'MATLAB structural solve' },
  ],
})

export class OnlineOrchestrator extends Orchestrator {
  /** Candidates of the graph, ranked by weighted pressure as in the base class. */
  propose() {
    const target = this.decision.target
    const order = target
      ? [target, ...Object.keys(GRAPH_REPAIRS).filter((k) => k !== target)]
      : Object.keys(GRAPH_REPAIRS)
    const out = []
    for (const id of order) {
      const pressure = this.coupling?.find((c) => c.id === id)
      for (const repair of GRAPH_REPAIRS[id] ?? []) {
        out.push({
          id: `pi-${id}-${repair.production}-${repair.unit}`,
          constraint: id,
          production: repair.production,
          unit: repair.unit,
          other: repair.other,
          level: repair.level,
          label: repair.label,
          pressure: pressure ? Math.max(pressure.pd, pressure.pz) : 0,
        })
      }
    }
    return out.sort((a, b) => b.pressure - a.pressure)
  }

  /**
   * Apply an admitted patch to the topology descriptor of the executable graph.
   * A promotion of the aerodynamic unit is a promotion of one case, not of the unit:
   * that is what makes it a local escalation rather than a change of the campaign.
   */
  patchTopology(topo, patch, conditionId) {
    const next = {
      order: [...topo.order],
      levels: { ...topo.levels },
      checks: { ...topo.checks },
      cases: { ...topo.cases },
      resequenced: topo.resequenced,
    }
    if (patch.production === 'escalate-local' && patch.unit === 'aero') {
      next.cases[conditionId] = 'L2'
    } else if (patch.production === 'escalate-local' || patch.production === 'replace-model') {
      if (patch.level) next.levels[patch.unit] = patch.level
    }
    if (patch.production === 'insert-check') next.checks[patch.unit] = true
    if (patch.production === 'resequence') next.resequenced = true
    return next
  }
}

export default OnlineOrchestrator
