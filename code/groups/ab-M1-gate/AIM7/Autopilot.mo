within AIM7;
package Autopilot "replaceable control laws"
  partial model Base "autopilot interface"
    parameter Real Kq = 3.0 "rate loop gain at q_ref; the linearisation suggests 0.89 but the
    exported model needs three times that once the dead band and the servo lag are included";
    parameter Real Kr = 3.0 "yaw rate loop gain at q_ref";
    parameter Real Ka = 0.02 "acceleration loop gain";
    parameter Real Ki = 0.0016 "integral gain";


    parameter Real d_max = 0.2618 "fin limit (rad)";
    // The pool spans a factor of eighteen in dynamic pressure, so every term of the loop is
    // referred to a common pressure. Of the structures and gain sets tried - a fixed gain, an
    // incremental schedule, a model-following incidence command at two bandwidth pairs - this is
    // the one that flies the pool: 40 of 53 conditions inside the envelope.
    parameter Real q_ref = 60000.0 "reference dynamic pressure for the gain schedule";
    input Real qbar "dynamic pressure";
    input Real a_cmd[3] "commanded accel (body)";
    input Real alpha "incidence (rad)";
    input Real beta "sideslip (rad)";
    input Real a_meas[3] "measured accel (body)";
    parameter Real mass = 231.34;
    parameter Real sref = 0.032365;
    parameter Real cNa = 24.0;
    input Real rate[3] "p, q, r";
    output Real delta[3] "fin commands";
  end Base;

  model TwoLoop "acceleration loop (PI) + rate loop, scheduled on dynamic pressure"
    extends Base;
    Real qc, rc;
    Real qs;
    Real Iy_int, Iz_int;
  equation
    qs = q_ref / max(qbar, 1e3);
    der(Iy_int) = a_cmd[2] - a_meas[2];
    der(Iz_int) = a_cmd[3] - a_meas[3];
    qc = qs * (Ka * (a_cmd[2] - a_meas[2]) + Ki * Iy_int);
    rc = qs * (Ka * (a_cmd[3] - a_meas[3]) + Ki * Iz_int);
    delta[1] = max(-d_max, min(d_max, -0.5 * rate[1]));
    delta[2] = max(-d_max, min(d_max, Kq * qs * (qc - rate[2])));
    delta[3] = max(-d_max, min(d_max, Kr * qs * (rc - rate[3])));
  end TwoLoop;

  model RateOnly "rate loop only (for replacement demo)"
    extends Base;
    Real qs;
    Real qc, rc;
  equation
    qs = q_ref / max(qbar, 1e3);
    qc = 0.02 * a_cmd[2];
    rc = 0.02 * a_cmd[3];
    delta[1] = max(-d_max, min(d_max, -0.5 * rate[1]));
    delta[2] = max(-d_max, min(d_max, Kq * qs * (qc - rate[2])));
    delta[3] = max(-d_max, min(d_max, Kr * qs * (rc - rate[3])));
  end RateOnly;
end Autopilot;
