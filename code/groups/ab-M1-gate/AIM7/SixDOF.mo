within AIM7;
model SixDOF "rigid 6-DOF airframe with replaceable aero and propulsion"
  parameter Real m = 231.34;
  parameter Real Ix = 3.7477;
  parameter Real Iy = 207.0;
  parameter Real Iz = 207.0;
  parameter Real S = 0.032365;
  parameter Real c = 0.2030;
  parameter Real g = 9.80665;
  parameter Real pos0[3] = {0, 0, 15000};
  parameter Real u0 = 270 "initial body speed; a condition sets it from Mach" ;

  replaceable Aerodynamics.TableAero aero
    constrainedby Aerodynamics.Base;
  replaceable Propulsion.BoostSustain thrust
    constrainedby Propulsion.Base;

  input Real delta[3] "fin deflections (roll, pitch, yaw)";
  input Real time;

  Real u[3](start = {u0, 0, 0}) "body velocity";
  Real w[3](start = {0, 0, 0}) "body rates p,q,r";
  Real q[4](start = {1, 0, 0, 0}) "attitude quaternion";
  Real pos[3](start = pos0) "x, y, h(up)";
  Real V, alpha, beta, mach, qbar, CL, CD, CM, CY, Cn;
  Real Cb[3, 3];
  Real Fb[3];
  Real Mb[3];
  Real Ft[3], Mt[3];
  Real gb[3];
equation
  V = sqrt(u[1]^2 + u[2]^2 + u[3]^2);
  alpha = atan2(u[3], u[1])*180/Modelica.Constants.pi;
  beta = asin(max(-1, min(1, u[2]/max(V, 1e-3))))*180/Modelica.Constants.pi;
  mach = V/max(Functions.soundSpeed(pos[3]), 1);
  qbar = 0.5*Functions.rho(pos[3])*V^2;

  aero.mach = mach;
  aero.alpha = alpha;
  aero.beta = beta;
  aero.delta = delta[2];
  aero.deltaYaw = delta[3];
  CL = aero.CL;  CD = aero.CD;  CM = aero.CM;
  CY = aero.CY;  Cn = aero.Cn;

  Cb = Functions.dcm(q);
  gb = transpose(Cb)*{0, 0, g};

  Fb = {-CD*qbar*S*cos(alpha*Modelica.Constants.pi/180) + CL*qbar*S*sin(alpha*Modelica.Constants.pi/180),
        CY*qbar*S,
        -CD*qbar*S*sin(alpha*Modelica.Constants.pi/180) - CL*qbar*S*cos(alpha*Modelica.Constants.pi/180)} + Ft;

  // the damping derivatives enter here: without them the pitch channel is a double integrator
  // and the rate loop saturates the fin and tumbles the airframe
  Mb = {0.3*delta[1]*qbar*S*c + 0.30*w[1]*qbar*S*c*c/(2*max(V, 1)),
        (CM + aero.CMq*w[2]*c/(2*max(V, 1)))*qbar*S*c,
        (Cn + aero.Cnr*w[3]*c/(2*max(V, 1)))*qbar*S*c} + Mt;

  thrust.time = time;
  Ft = thrust.F;
  Mt = thrust.M;

  der(u) = cross(w, u) + (Fb + m*gb)/m;
  der(w) = {(Mb[1] - (Iz - Iy)*w[2]*w[3])/Ix,
            (Mb[2] - (Ix - Iz)*w[3]*w[1])/Iy,
            (Mb[3] - (Iy - Ix)*w[1]*w[2])/Iz};
  der(q) = Functions.quatDer(w, q);
  der(pos) = {Cb[1, 1]*u[1] + Cb[1, 2]*u[2] + Cb[1, 3]*u[3],
              Cb[2, 1]*u[1] + Cb[2, 2]*u[2] + Cb[2, 3]*u[3],
             -(Cb[3, 1]*u[1] + Cb[3, 2]*u[2] + Cb[3, 3]*u[3])};
end SixDOF;
