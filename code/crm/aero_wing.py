# -*- coding: utf-8 -*-
"""CRM wing SU2 Euler run at the design point."""
import json, os, shutil, subprocess, sys, csv

WORK = os.path.join("code", "crm", "out", "aero_Ma085_a20")
TEMPLATE = os.path.join("code", "aero", "su2_cases", "Ma0.60_a0.0", "config.cfg")
MESH = os.path.join("code", "crm", "out", "crm_wing.su2")
SU2 = r"E:\software\su2\bin\SU2_CFD.exe"
os.makedirs(WORK, exist_ok=True)
shutil.copyfile(MESH, os.path.join(WORK, "crm_wing.su2"))

values = {
    "MACH_NUMBER": "0.8500",
    "AOA": "2.000",
    "FREESTREAM_PRESSURE": "22632.1",
    "FREESTREAM_TEMPERATURE": "216.65",
    "REF_AREA": "383.74",
    "REF_LENGTH": "7.005",
    "REF_ORIGIN_MOMENT_X": "0.0",
    "MESH_FILENAME": "crm_wing.su2",
    "MARKER_EULER": "( wing )",
    "MARKER_FAR": "( farfield )",
    "MARKER_SYM": "( symmetry )",
    "MARKER_MONITORING": "( wing )",
    "MARKER_PLOTTING": "( wing )",
    "ITER": "3000",
    "MGLEVEL": "3",
    "MGCYCLE": "W_CYCLE",
    "CFL_NUMBER": "1.0",
    "CFL_ADAPT": "YES",
    "CFL_ADAPT_PARAM": "( 0.5, 1.0, 2.0, 200.0 )",
    "CONV_RESIDUAL_MINVAL": "-7.0",
    "CONV_STARTITER": "10",
    "OUTPUT_FILES": "( RESTART )",
    "HISTORY_OUTPUT": "( ITER, RMS_RES, AERO_COEFF )",
    "SCREEN_OUTPUT": "( INNER_ITER, RMS_DENSITY, LIFT, DRAG )",
}
lines = open(TEMPLATE, "r", encoding="utf-8", errors="replace").read().splitlines()
out, seen = [], set()
for line in lines:
    s = line.strip()
    if "=" in s and not s.startswith("%"):
        k = s.split("=", 1)[0].strip().upper()
        if k in values:
            out.append(f"{k}= {values[k]}")
            seen.add(k)
            continue
    out.append(line)
for k, v in values.items():
    if k not in seen:
        out.append(f"{k}= {v}")
open(os.path.join(WORK, "config.cfg"), "w", encoding="utf-8").write("\n".join(out) + "\n")

r = subprocess.run([SU2, "config.cfg"], cwd=WORK, capture_output=True, text=True, timeout=3600)
print("exit", r.returncode)
print((r.stdout or "")[-1500:])
print((r.stderr or "")[-800:])
hist = os.path.join(WORK, "history.csv")
res = {"exit": r.returncode, "history": None}
if os.path.exists(hist):
    rows = list(csv.reader(open(hist, "r", encoding="utf-8", errors="replace")))
    if len(rows) > 1:
        header = [c.strip().strip('"') for c in rows[0]]
        last = rows[-1]
        rec = {}
        for name in ("CL", "CD", "CMz", "rms[Rho]", "Inner_Iter"):
            if name in header:
                try: rec[name] = float(last[header.index(name)])
                except ValueError: pass
        res["history"] = rec
        print("coefficients", rec)
json.dump(res, open(os.path.join(WORK, "result.json"), "w", encoding="utf-8"), indent=2)
