/**
 * The repair domain's capability-level skill declaration (Section 3.3.3).
 *
 * One row per constraint the battery can measure. A row now declares three things: the unit the repair
 * touches, the production, and — for `revise-model` — the exact restoration the declared package requires,
 * as anchor pairs. The anchors are what closes the loop: the controller can name a production, but only the
 * declared text says what "restored" means, so a repair cannot be implemented as a compensating change that
 * happens to pass the bench.
 *
 * Several alternatives may be registered under one constraint when the unit has more than one declared
 * quantity that the model can deviate from (the servo constant and the rate-loop gain both sit in gnc). The
 * runtime installs the first alternative whose anchors are present in the source; if none is present, the
 * unit does not hold the defect this row describes and the executor declines the proposal instead of
 * inventing a revision.
 *
 * C1, C3, C4 and C5 are outside this benchmark: the battery cannot resolve a bending frequency, a trim
 * authority envelope or a handover time scale, and a row whose effect cannot be measured would be an
 * unbounded production.
 */
export const REPAIR_GRAMMAR = {
  C2: [
    {
      production: 'revise-model',
      unit: 'gnc',
      label: 'restore the actuator time constant the rate loop was sized against, and rebuild the control unit',
      revisions: [
        {
          file: 'Mission.mo',
          from: ['parameter Real tauServo = 0.165'],
          to: ['parameter Real tauServo = 0.055'],
        },
        {
          file: 'Autopilot.mo',
          from: ['parameter Real Kq = 6.0'],
          to: ['parameter Real Kq = 3.0'],
        },
      ],
    },
  ],
  C6: [
    {
      production: 'revise-model',
      unit: 'propulsion',
      label: 'remove the thrust-line misalignment declared as zero, and rebuild the propulsion unit',
      revisions: [
        {
          file: 'Propulsion.mo',
          from: ['parameter Real eps_z = 0.010'],
          to: ['parameter Real eps_z = 0'],
        },
      ],
    },
  ],
  C8: [
    {
      production: 'revise-model',
      unit: 'gnc',
      label: 'restore the lateral authority lost between the command and the fin, and rebuild the control unit',
      revisions: [
        {
          file: 'Mission.mo',
          from: ['autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};',
            'autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};'],
          to: ['autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};',
            'autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};'],
        },
      ],
    },
  ],
  C9: [
    {
      production: 'revise-model',
      unit: 'gnc',
      label: 'restore the acceleration channel pairing, and rebuild the control unit',
      revisions: [
        {
          file: 'Mission.mo',
          from: ['autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};',
            'autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};'],
          to: ['autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};',
            'autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};'],
        },
      ],
    },
  ],
}

export default REPAIR_GRAMMAR

/** Skill layer of each repair row (Section 3.4); every row here restores a parameter value at L1. */
export const ROW_LAYER = Object.freeze({ C2: 'L1', C6: 'L1', C8: 'L1', C9: 'L1' })

/** Primary skill layer of the units this battery can repair. */
export const PRIMARY_LAYER = Object.freeze({ gnc: 'L1', propulsion: 'L1' })
