function structure_beam(workDir)
%STRUCTURE_BEAM Structural capability unit, computed in MATLAB.
%
%   Reads <workDir>/job.json (design vector), builds the station model of the
%   airframe, evaluates the equivalent-cantilever bending frequency with the
%   Rayleigh quotient of Eq. (9), and writes result.json with the mass
%   properties, the first bending frequency and the rigid short-period frequency.
%   It is the MATLAB leg of the structural stage; FreeCAD supplies the geometry
%   and the OpenSeesPy sectional run is the finite-element reference the
%   equivalent beam is calibrated against.

  job = jsondecode(fileread(fullfile(workDir, 'job.json')));
  x = job.design;

  % ---- calibration: fixed once on the measured baseline, never re-fitted ----
  base = properties(0.203, 3.66, 0.500, 0.203, 0.3078, 3.320, 1.900);
  CAL_F1  = 46.63275 / base.f1Beam;
  CAL_IYY = 207.002187 / base.iyyRaw;
  CAL_XCG = 2.284034 / base.xcgRaw;

  props = properties(x.D, 3.16 + x.ln, x.ln, x.D, x.Sf, x.xf, x.lg);

  omegaSp = 14.4623 * sqrt((x.D/0.203)^3 * (3.66/(3.16 + x.ln))^3 * (231.341/props.mass));

  res = struct();
  res.mass = props.mass;
  res.mProp = props.mProp;
  res.mStruct = props.mStruct;
  res.xcg = props.xcgRaw * CAL_XCG;
  res.iyy = props.iyyRaw * CAL_IYY;
  res.f1 = props.f1Beam * CAL_F1;
  res.omegaSp = omegaSp;
  res.zeta1 = 0.015;
  res.stations = 20;
  res.f1BeamRaw = props.f1Beam;
  res.iyyRaw = props.iyyRaw;
  res.xcgRaw = props.xcgRaw;
  res.calibration = struct('f1', CAL_F1, 'iyy', CAL_IYY, 'xcg', CAL_XCG);
  res.tool = 'MATLAB';
  res.matlabVersion = version;

  fid = fopen(fullfile(workDir, 'result.json'), 'w');
  fprintf(fid, '%s', jsonencode(res));
  fclose(fid);
end

function out = properties(D, L, ln, Dref, Sf, xf, lg)
  scale = L / 3.66;
  mStruct = 45.751 * (D/0.203)^1.35 * (L/3.66)^0.55 * (Sf/0.3078)^0.25;
  mProp   = 1336.0 * D^2 * lg;
  mEquip  = 81.0;                  % seeker 9 + warhead 40 + instruments 14 + engine 18
  mTotal  = mStruct + mProp + mEquip;

  grainCg = 2.90*scale - 0.5*(lg - 1.90);
  stations = [ ...
      0.300*scale,  9.0; ...
      0.825*scale, 40.0; ...
      1.400*scale, 14.0; ...
      grainCg,     mProp; ...
      3.050*scale, 18.0; ...
      xf + 0.15,   13.165*(Sf/0.3078); ...
      xf - 0.26,    3.651; ...
      0.5*L,       max(1.0, mStruct - 13.165*(Sf/0.3078) - 3.651) ];

  mSum = sum(stations(:,2));
  xcg  = sum(stations(:,1).*stations(:,2)) / mSum;

  % Rayleigh quotient of Eq. (9) on a 20-station equivalent cantilever
  N = 20;
  xs = linspace(0, L, N);
  tShell = 0.0025;
  E = 71.7e9;
  EI = E * pi * D^3 * tShell / 8.0;
  mu = mSum / L;
  betaL = 1.8751;
  psi = cosh(betaL*xs/L) - cos(betaL*xs/L) ...
      - ((cosh(betaL)+cos(betaL))/(sinh(betaL)+sin(betaL))) ...
        * (sinh(betaL*xs/L) - sin(betaL*xs/L));
  d1 = gradient(psi, xs);
  d2 = gradient(d1, xs);
  omega = sqrt(max(trapz(xs, EI*d2.^2), eps) / max(trapz(xs, mu*psi.^2), eps));

  out = struct();
  out.mass = mTotal;
  out.mProp = mProp;
  out.mStruct = mStruct;
  out.xcgRaw = xcg;
  out.iyyRaw = sum(stations(:,2).*(stations(:,1) - xcg).^2) / mSum * mSum + 0.05*mTotal*(0.29*L)^2;
  out.f1Beam = omega / (2*pi);
end
