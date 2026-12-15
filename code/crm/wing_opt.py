# -*- coding: utf-8 -*-
"""Wing surrogate (from the SU2 DoE) + 8-variable SLSQP optimisation."""
import json, math
import numpy as np
from scipy.optimize import minimize

DOE = json.load(open(r"code/crm/out/doe_wing.json", encoding="utf-8"))
rows = [r for r in DOE if r.get("exit") == 0 and "CL" in r]
th = np.array([r["thetaOuter"] for r in rows]); tc = np.array([r["tcScale"] for r in rows])
CL = np.array([r["CL"] for r in rows]); CD = np.array([r["CD"] for r in rows])
# normalized quadratic basis
def basis(theta, tcs):
    dt = (theta + 1.2) / 1.6   # thetaOuter normalized around -1.2
    dc = (tcs - 1.0) / 0.15
    return np.array([1.0, dt, dc, dt*dt, dt*dc, dc*dc])
A = np.array([basis(t, c) for t, c in zip(th, tc)])
cCL = np.linalg.lstsq(A, CL, rcond=None)[0]
cCD = np.linalg.lstsq(A, CD, rcond=None)[0]
print("CL fit rms", float(np.sqrt(np.mean((A@cCL-CL)**2))), "CD fit rms", float(np.sqrt(np.mean((A@cCD-CD)**2))))
def aero_half(theta, tcs):
    b = basis(theta, tcs)
    return float(b @ cCL), float(b @ cCD)

CL_ALPHA_FULL = 0.066          # per deg, full-wing equivalent (from the AoA sweep)
CD_CAL = 0.025 / 0.078         # calibrate Euler CD to the CRM public design value
BASE = dict(thetaRoot=2.5, thetaOuter=-1.2, capFront=420, capRear=310, tc=0.112, ca=0.28, wp=1.30, wr=5.40)

def analyse(x):
    thetaRoot, thetaOuter, capFront, capRear, tcv, ca, wp, wr = x
    tcs = tcv / 0.112
    cl_half, cd_half = aero_half(thetaOuter, tcs)
    cl8 = 2.0 * cl_half + (thetaRoot - 2.5) * (-0.0188)   # root twist effect, full equivalent
    alpha = 8.0 + (0.5 - cl8) / CL_ALPHA_FULL
    alpha = min(12.0, max(0.0, alpha))
    cl = cl8 + CL_ALPHA_FULL * (alpha - 8.0)
    cd = 2.0 * cd_half * CD_CAL
    ld = cl / cd
    capArea = (capFront + capRear) / (420.0 + 310.0)
    tcRatio = tcv / 0.112
    ei = capArea ** 2.4 * (0.55 + 0.45 * tcRatio ** 2)
    wingMass = 25500.0 * (0.62 + 0.38 * capArea ** 1.15 * (0.70 + 0.30 * tcRatio ** 1.6))
    mass = 147900.0 + wingMass
    f1 = 1.85 * math.sqrt(max(1e-9, ei)) * math.sqrt(25500.0 / wingMass)
    wPitch = 2.0 * math.pi * f1
    g1 = 1.0 - wPitch / (4.0 * wp)
    g2 = -0.20
    sm = 11.5 + 1.55 * (thetaRoot - 2.5) + 2.10 * (thetaOuter + 1.2) + 34.0 * (tcv - 0.112) - 0.60 * (ca - 0.28)
    clTrim = 0.42 + 0.55 * (mass / 298000.0)
    deltaTrim = 3.2 + 0.42 * (sm - 11.5) + 1.20 * (clTrim - 0.55) * 10.0
    g3 = min(max(deltaTrim, 0.0), 25.0) / (0.7 * 25.0) - 1.0
    gm = 20.0 * math.log10(max(0.5, 0.62 * wPitch / wp)) - 2.4
    g4 = max((8.0 - sm) / 8.0, (sm - 15.0) / 7.0, (4.0 - gm) / 4.0)
    g5 = 1.0 - (wr / wp) / 3.0
    rootMoment = 0.5 * 1.225 * 0.36 * (0.85 * 295.0) ** 2 * 383.74 * (2.5 * cl / 1.6) * (29.38 * 0.42) / 1e6
    g6 = rootMoment / 3200.0 - 1.0
    g = [g1, g2, g3, g4, g5, g6]
    R = 12000e3; V = 250.8; sfc = 1.7e-5; g0 = 9.80665
    lnFactor = R * g0 * sfc / (V * max(8.0, ld))
    fuel = mass * (1.0 - math.exp(-lnFactor))
    return dict(fuel=fuel, mass=mass, f1=f1, sm=sm, gm=gm, alpha=alpha, CL=cl, CD=cd, LD=ld, g=g, feas=max(g) <= 0)

def objective(x):
    return analyse(x)["fuel"]

def constraints(x):
    return -np.array(analyse(x)["g"])   # scipy: >=0

bounds = [(1.20,3.60),(-2.40,0.20),(300,560),(220,430),(0.095,0.135),(0.20,0.34),(0.80,2.00),(3.20,8.00)]
x0 = np.array([BASE["thetaRoot"],BASE["thetaOuter"],BASE["capFront"],BASE["capRear"],BASE["tc"],BASE["ca"],BASE["wp"],BASE["wr"]])
print("start", analyse(x0))
res = minimize(objective, x0, method="SLSQP", bounds=bounds, constraints=[{"type":"ineq","fun":constraints}],
               options={"maxiter":300,"ftol":1e-8})
print("success", res.success, res.message)
print("x", [round(v,4) for v in res.x])
print("end", analyse(res.x))
out = {"fit": {"cCL": cCL.tolist(), "cCD": cCD.tolist()}, "x0": x0.tolist(),
       "xopt": res.x.tolist(), "start": analyse(x0), "end": analyse(res.x), "success": bool(res.success)}
json.dump(out, open(r"code/crm/out/wing_opt.json","w",encoding="utf-8"), indent=2)
