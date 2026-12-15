# -*- coding: utf-8 -*-
"""SU2 AoA sweep on a CRM wing mesh."""
import csv, json, os, shutil, subprocess, sys
MESH = sys.argv[1] if len(sys.argv) > 1 else "code/crm/out/crm_wing_coarse.su2"
TAG = sys.argv[2] if len(sys.argv) > 2 else "coarse"
ITERS = int(sys.argv[3]) if len(sys.argv) > 3 else 2000
TEMPLATE = r"code/aero/su2_cases/Ma0.60_a0.0/config.cfg"
SU2 = r"E:\software\su2\bin\SU2_CFD.exe"
results = {}
for alpha in (0.0, 2.0, 4.0, 6.0):
    work = os.path.join("code", "crm", "out", f"aero_{TAG}_a{int(alpha*10):02d}")
    os.makedirs(work, exist_ok=True)
    shutil.copyfile(MESH, os.path.join(work, "wing.su2"))
    vals = {
        "MACH_NUMBER": "0.8500", "AOA": f"{alpha:.3f}",
        "FREESTREAM_PRESSURE": "22632.1", "FREESTREAM_TEMPERATURE": "216.65",
        "REF_AREA": "383.74", "REF_LENGTH": "7.005", "REF_ORIGIN_MOMENT_X": "0.0",
        "MESH_FILENAME": "wing.su2",
        "MARKER_EULER": "( wing )", "MARKER_FAR": "( farfield )", "MARKER_SYM": "( symmetry )",
        "MARKER_MONITORING": "( wing )", "MARKER_PLOTTING": "( wing )",
        "ITER": str(ITERS), "CONV_STARTITER": "10", "CONV_RESIDUAL_MINVAL": "-7.0",
        "MGLEVEL": "3", "MGCYCLE": "W_CYCLE",
        "CFL_NUMBER": "1.0", "CFL_ADAPT": "YES", "CFL_ADAPT_PARAM": "( 0.5, 1.0, 2.0, 200.0 )",
        "OUTPUT_FILES": "( RESTART )",
        "HISTORY_OUTPUT": "( ITER, RMS_RES, AERO_COEFF )",
        "SCREEN_OUTPUT": "( INNER_ITER, RMS_DENSITY, LIFT, DRAG )",
    }
    lines = open(TEMPLATE, encoding="utf-8", errors="replace").read().splitlines()
    out, seen = [], set()
    for line in lines:
        s = line.strip()
        if "=" in s and not s.startswith("%"):
            k = s.split("=", 1)[0].strip().upper()
            if k in vals:
                out.append(f"{k}= {vals[k]}"); seen.add(k); continue
        out.append(line)
    for k, v in vals.items():
        if k not in seen: out.append(f"{k}= {v}")
    open(os.path.join(work, "config.cfg"), "w", encoding="utf-8").write("\n".join(out) + "\n")
    r = subprocess.run([SU2, "config.cfg"], cwd=work, capture_output=True, text=True, timeout=3600)
    rec = {"exit": r.returncode, "alpha": alpha}
    hist = os.path.join(work, "history.csv")
    if os.path.exists(hist):
        rows = list(csv.reader(open(hist, encoding="utf-8", errors="replace")))
        if len(rows) > 1:
            hd = [c.strip().strip('"') for c in rows[0]]
            last = rows[-1]
            for n in ("CL", "CD", "CMz", "rms[Rho]", "Inner_Iter"):
                if n in hd:
                    try: rec[n] = float(last[hd.index(n)])
                    except ValueError: pass
    results[str(alpha)] = rec
    print(alpha, rec, flush=True)
json.dump(results, open(os.path.join("code", "crm", "out", f"sweep_{TAG}.json"), "w", encoding="utf-8"), indent=2)
