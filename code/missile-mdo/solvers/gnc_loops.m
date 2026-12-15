function gnc_loops(workDir)
%GNC_LOOPS Guidance-and-control capability unit, computed in MATLAB.
%
%   Synthesises the rate loop over the rigid short period, the servo lag and the
%   first bending mode, reports the gain and phase margins at the crossover,
%   solves the trim deflection of Eq. (13), the attitude deviation produced by the
%   thrust-misalignment moment and the dead-band describing function of Eq. (11).

  job = jsondecode(fileread(fullfile(workDir, 'job.json')));
  x = job.design;
  cond = job.condition;
  up = job.upstream;

  D = x.D;  Lref = D;  Sref = pi/4*D^2;
  f1 = up.f1;  omegaSp = up.omegaSp;  Iyy = up.iyy;  mass = up.mass;
  moment = up.moment;

  %% --- flight condition -------------------------------------------------
  h = cond.altitudeKm * 1000;
  T = 288.15 - 0.0065*h;
  p = 101325 * (T/288.15)^5.25588;
  rho = p / (287.05*T);
  a = sqrt(1.4*287.05*T);
  V = cond.mach * a;
  qbar = 0.5*rho*V^2;

  %% --- aerodynamic build-up (measured control model) --------------------
  cNa = 81.60;   cNd = 30.30;   cMa = -65.05;   cMd = 42.39;
  areaRatio = x.Sf/0.3078;
  cNa = cNa * areaRatio^0.25;
  cNd = cNd * areaRatio^0.35;
  cMa = cMa * areaRatio^0.5;
  cMd = cMd * areaRatio^0.35;

  %% --- rate loop --------------------------------------------------------
  wc   = x.wc;
  wA   = 60.0;   zetaA = 0.7;
  wF   = 12.2;   delay = 0.006;
  w1   = 2*pi*f1;  zetaB = 0.015;
  zetaZ = 0.06;    wZ = 0.90*w1;

  Lw = @(w) loopMagPhase(w, wc, omegaSp, wF, wA, zetaA, w1, zetaB, wZ, zetaZ, delay);
  kc = 1 / Lw(wc).mag;

  lo = 1e-2;  hi = 2e3;
  for i = 1:70
    mid = sqrt(lo*hi);
    if kc*Lw(mid).mag > 1, lo = mid; else, hi = mid; end
  end
  wCross = sqrt(lo*hi);
  atCross = Lw(wCross);
  pm = 180 + atCross.phase*180/pi;

  % gain margin at the -180 deg crossing
  gm = 40;  prev = Lw(1e-2);
  w = 1.2e-2;
  while w < 5e3
    cur = Lw(w);
    if (prev.phase + pi)*(cur.phase + pi) <= 0
      gm = -20*log10(kc*cur.mag);
      break;
    end
    prev = cur;
    w = w*1.02;
  end
  gm = max(-20, min(40, gm));

  omegaG = 3.6*wc*sqrt(max(0.2, x.kg/4.0));

  %% --- trim (Eq. 13) ----------------------------------------------------
  W = mass * 9.80665;
  alphaTrim = W / (qbar*Sref*cNa);
  deltaTrim = (abs(cMa)*alphaTrim + moment/(qbar*Sref*Lref)) / abs(cMd);
  deltaTrimDeg = deltaTrim*180/pi;
  deltaMax = 15.0;

  %% --- thrust-misalignment attitude deviation ---------------------------
  devDeg = (moment/(qbar*Sref*Lref*abs(cMa))) * 180/pi;

  %% --- dead-band describing function (Eq. 11) ---------------------------
  bDeg = 0.10;
  ampDeg = max(0.25, min(6, 0.9 + 0.55*abs(pm-45)/45));
  r = min(1, bDeg/ampDeg);
  N = (2/pi) * (acos(r) - r*sqrt(max(0, 1-r^2)));
  marginLoss = -20*log10(max(N, 1e-6));

  res = struct();
  res.tool = 'MATLAB';
  res.matlabVersion = version;
  res.f1 = f1;            res.omegaC = wCross;   res.omegaG = omegaG;
  res.gm = gm;            res.pm = pm;
  res.deltaTrim = deltaTrimDeg;   res.deltaMax = deltaMax;
  res.trimRatio = deltaTrimDeg/deltaMax;
  res.deadband = bDeg;    res.ampDeg = ampDeg;
  res.marginLoss = marginLoss;
  res.attitudeDev = devDeg;
  res.alphaTrim = alphaTrim;
  res.q = qbar;
  res.limitCycle = marginLoss > 6;
  res.cNa = cNa;  res.cMa = cMa;  res.cMd = cMd;

  fid = fopen(fullfile(workDir, 'result.json'), 'w');
  fprintf(fid, '%s', jsonencode(res));
  fclose(fid);
end

function out = loopMagPhase(w, wc, omegaSp, wF, wA, zetaA, w1, zetaB, wZ, zetaZ, delay)
  rigidMag = hypot(1, w/omegaSp);
  rigidPh  = atan2(w/omegaSp, 1);
  filtMag  = hypot(1, w/wF);
  filtPh   = atan2(w/wF, 1);
  act      = crit(w, wA, zetaA);
  pole     = crit(w, w1, zetaB);
  zero     = crit(w, wZ, zetaZ);
  mag = (1/wc) / (rigidMag*filtMag*act.mag) * (zero.mag/max(pole.mag, 1e-9));
  ph  = -rigidPh - filtPh - act.ph + zero.ph - pole.ph - w*delay;
  out = struct('mag', mag, 'phase', ph);
end

function out = crit(w, wn, zeta)
  r = w/wn;
  re = 1 - r^2;
  im = 2*zeta*r;
  out = struct('mag', hypot(re, im), 'ph', atan2(im, re));
end
