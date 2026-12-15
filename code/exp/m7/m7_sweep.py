# -*- coding: utf-8 -*-
"""M7: CEP-requirement sweep with D held at the table calibration diameter 0.203 m."""
import io, os, re, json, shutil, subprocess, time

ROOT = r"D:\Desktop\SCI2\_work\e2work"
PARAMS = os.path.join(ROOT, "code", "missile-mdo", "lib", "params.js")
OUT = r"D:\Desktop\SCI2\_work\m7_out"
os.makedirs(OUT, exist_ok=True)

specs = [3.0, 1.0, 0.75, 0.6, 0.5, 0.45, 0.4, 0.35, 0.3]
log = []
for cep in specs:
    s = io.open(PARAMS, encoding="utf-8").read()
    s2 = re.sub(r"cepSpec:\s*[0-9.]+", "cepSpec: %s" % cep, s, count=1)
    io.open(PARAMS, "w", encoding="utf-8").write(s2)
    t0 = time.time()
    p = subprocess.run(["node", "code/exp/e2_optimize.mjs", "26"], cwd=ROOT,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    dt = time.time() - t0
    src = os.path.join(ROOT, "code", "exp", "out", "e2_optimize.json")
    dst = os.path.join(OUT, "cep_%s.json" % cep)
    if os.path.exists(src):
        shutil.copyfile(src, dst)
    line = p.stdout.strip().splitlines()[-4:] if p.stdout else []
    print("=== cep", cep, "wall %.0fs rc %d" % (dt, p.returncode))
    print("\n".join(line))
    if p.stderr:
        print("ERR", p.stderr.strip()[-400:])
    log.append({"cep": cep, "rc": p.returncode, "wall": dt, "tail": line,
                "stderr": p.stderr[-400:]})
    io.open(os.path.join(OUT, "sweep_log.json"), "w", encoding="utf-8").write(
        json.dumps(log, indent=1))
