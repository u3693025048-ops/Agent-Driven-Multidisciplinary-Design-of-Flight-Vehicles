within AIM7;
model Mission "top-level: replaceable guidance, autopilot, airframe"
  parameter Real tgt[3] = {20000, 0, 6500} "target position at launch (x, y, h)";
  // The target moves: without a velocity it is a static sky, and a head-on or a tail-chase
  // engagement is then the same problem. The position is a state so that a condition can give
  // the target a closing or crossing velocity, which is what a real engagement has.
  parameter Real tgtVel[3] = {0, 0, 0} "target velocity in NED (x, y, h-up)";
  Real tgtNow[3] "target position at the current instant";
  // Settable rather than calculated: a Monte Carlo that moves the target must move the
  // initial flight-path angle with it, and a calculatedParameter cannot be overridden in
  // an FMU. The default is atan2(6500 - 15000, 20000), the angle that points at the
  // default target; a caller that moves the target must pass the matching angle.
  parameter Real pitch0 = -0.4025
    "initial flight-path angle; default points at the default target";
  // The fins are driven through the actuator the structural design produced, not applied
  // instantaneously: a second-order response at the bandwidth and damping of the fin servo,
  // with the gear-backlash dead band and the symmetric authority the same design declares.
  // Without the lag the fin command and the aerodynamic force form an algebraic loop that the
  // non-linear solver has to close at every step, and it fails to initialise once the thrust
  // misalignment of a dispersion sample shifts the trim point.
  parameter Real tauServo = 0.055 "servo time constant (s), from the structural design";
  parameter Real omegaServo = 60.0 "fin servo bandwidth (rad/s), structural design";
  parameter Real zetaServo = 0.7 "fin servo damping, structural design";
  parameter Real deadbandServo = 0.10 * 3.14159265358979 / 180.0
    "gear backlash, half width (rad), structural design";
  parameter Real dMaxServo = 15.0 * 3.14159265358979 / 180.0
    "symmetric fin authority (rad), structural design";
  Real deltaAct[3](start = {0, 0, 0}) "fin deflection after the servo";
  Real actCmd[3] "fin command after the dead band";

  replaceable Guidance.PNH guidance constrainedby Guidance.Base;
  replaceable Autopilot.TwoLoop autopilot constrainedby Autopilot.Base;
  replaceable SixDOF vehicle constrainedby SixDOF;

  // exposed so a caller can see what the controller asks for and what the servo does: with
  // the regenerated aerodynamic table the fin stayed at zero and the airframe tumbled, and the
  // difference between the command and the deflection is what separates a controller fault from
  // an actuator fault
  output Real finCmd[3] = autopilot.delta;
  output Real finAct[3] = deltaAct;
  output Real accCmd[3] = autopilot.a_cmd;
  Real Vn[3];
  Real a_cmd_ned[3];
  Real a_cmd_b[3];
  Real a_meas_b[3];
equation
  vehicle.time = time;
  Vn = {vehicle.Cb[1, 1]*vehicle.u[1] + vehicle.Cb[1, 2]*vehicle.u[2] + vehicle.Cb[1, 3]*vehicle.u[3],
        vehicle.Cb[2, 1]*vehicle.u[1] + vehicle.Cb[2, 2]*vehicle.u[2] + vehicle.Cb[2, 3]*vehicle.u[3],
       -(vehicle.Cb[3, 1]*vehicle.u[1] + vehicle.Cb[3, 2]*vehicle.u[2] + vehicle.Cb[3, 3]*vehicle.u[3])};

  guidance.pos = vehicle.pos;
  guidance.vel = Vn;
  der(tgtNow) = tgtVel;
  guidance.tgt = tgtNow;
  guidance.tgtVel = tgtVel;
  // The aerodynamic force has to supply the inertial acceleration the guidance asks for *minus*
  // gravity: m a = F_aero + m g, so F_aero / m = a - g. Feeding the missing +g forward stops the
  // airframe from spending its authority on holding itself up, and leaves that authority for the
  // terminal correction - which the terminal trace shows is exactly where it runs out.
  a_cmd_ned = guidance.a_cmd + {0, 0, 9.80665};

  // NED(h-up) -> body(z down)
  a_cmd_b = transpose(vehicle.Cb)*{a_cmd_ned[1], a_cmd_ned[2], -a_cmd_ned[3]};
  // The command is an inertial acceleration, so the measurement has to be the inertial normal
  // acceleration and not the aerodynamic one. Measuring only Fb/m leaves gravity out of the loop,
  // and the guidance then chases the gravity drop as a steady-state error instead of trimming
  // against it - which is what the residual misses look like.
  // channel 2 is the pitch plane and channel 3 the yaw plane, so the measurement has to carry
  // the normal acceleration on 3 and the lateral one on 2. The lateral component was not
  // computed at all and the two were crossed in the mapping below.
  a_meas_b = {0, vehicle.Fb[2]/vehicle.m, -(vehicle.Fb[3]/vehicle.m + vehicle.gb[3])};

  autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};
  autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};
  autopilot.rate = vehicle.w;
  autopilot.qbar = vehicle.qbar;
  autopilot.alpha = vehicle.alpha * Modelica.Constants.pi / 180;
  autopilot.beta = vehicle.beta * Modelica.Constants.pi / 180;
  // dead band from gear backlash, then the symmetric authority: the command the servo sees
  for i in 1:3 loop
    actCmd[i] = if abs(autopilot.delta[i]) > deadbandServo
                then max(-dMaxServo, min(dMaxServo,
                     autopilot.delta[i] - sign(autopilot.delta[i]) * deadbandServo))
                else 0.0;
  end for;
  // Actuator: the first-order lag of the structural design, with its symmetric authority.
  // The second-order form with the same bandwidth destabilised the exported model under the
  // full aerodynamic table: the fin loop is stiff and the dead band switched every step, so
  // the event indicators went non-finite. The time constant and the authority are the values
  // the structural design returns; only the order of the response is reduced.
  der(deltaAct) = (actCmd - deltaAct) / tauServo;
  vehicle.delta = deltaAct;

initial equation
  tgtNow = tgt;

  // the airframe starts on the flight-path angle that points at the target, so that a
  // target moved by a Monte Carlo also moves the launch attitude
  vehicle.q = {cos(pitch0/2), 0, sin(pitch0/2), 0};
  deltaAct = {0, 0, 0};
end Mission;
