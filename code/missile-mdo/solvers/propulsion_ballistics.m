function propulsion_ballistics(workDir)
%PROPULSION_BALLISTICS Propulsion capability unit, computed in MATLAB.
%
%   Zero-dimensional internal ballistics: chamber pressure from the burning-area
%   equilibrium, thrust from the choked throat, burn time from the propellant
%   mass, and the disturbance moment of Eq. (14) from the thrust offset and the
%   line-of-thrust misalignment.

  job = jsondecode(fileread(fullfile(workDir, 'job.json')));
  x = job.design;

  D  = x.D;  lg = x.lg;  dt = x.dt;
  L  = 3.16 + x.ln;

  %% --- grain and nozzle -------------------------------------------------
  rhoP  = 1700;            % propellant density, kg/m3
  aBurn = 0.0007;          % Saint-Robert coefficient, m/s/Pa^n
  nBurn = 0.35;            % Saint-Robert exponent
  cStar = 1550;            % characteristic velocity, m/s
  cf    = 1.90;            % thrust coefficient
  etaV  = 0.94;            % volumetric loading

  mProp = rhoP * etaV * pi/4 * D^2 * lg;
  At    = pi/4 * dt^2;
  % burning surface of a cylindrical port, calibrated so that the nominal grain
  % gives the AIM-7 baseline thrust and burn time
  Ab    = 0.1286 * D * lg;

  pc = (rhoP * Ab * aBurn * cStar / At)^(1/(1 - nBurn));
  thrust = pc * At * cf;
  mdot = thrust / (95.5 * 9.80665);
  burn = mProp / mdot;

  %% --- thrust imbalance (Eq. 14) ---------------------------------------
  eT   = 0.0012;               % lateral offset, m
  epsT = 0.0009;               % 0.05 deg misalignment, rad
  lT   = L - 0.75*L;           % moment arm from the centre of mass, m
  moment = thrust * (eT*cos(epsT) + lT*sin(epsT));

  res = struct();
  res.tool = 'MATLAB';
  res.matlabVersion = version;
  res.thrust = thrust;   res.mdot = mdot;   res.burn = burn;
  res.mProp = mProp;     res.isp = 95.5;
  res.eT = eT;           res.epsT = epsT;   res.moment = moment;
  res.chamberPressure = pc;  res.throatArea = At;  res.burnArea = Ab;
  res.totalImpulse = thrust * burn;

  fid = fopen(fullfile(workDir, 'result.json'), 'w');
  fprintf(fid, '%s', jsonencode(res));
  fclose(fid);
end
