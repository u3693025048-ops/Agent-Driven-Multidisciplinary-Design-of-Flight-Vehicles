# -*- coding: utf-8 -*-
"""M7: start-point sensitivity of the chain optimisation with D fixed at 0.203."""
import io, os, re, json, shutil, subprocess, time

ROOT = r"D:\Desktop\SCI2\_work\e2work"
PARAMS = os.path.join(ROOT, "code", "missile-mdo", "lib", "params.js")
OUT = r"D:\Desktop\SCI2\_work\m7_out"
os.makedirs(OUT, exist_ok=True)
orig = io.open(PARAMS, encoding="utf-8").read()
orig = re.sub(r"cepSpec:\s*[0-9.]+", "cepSpec: 3.0", orig, count=1)

starts = {
    "start2": {"ln": 0.550, "Sf": 0.3500, "xf": 3.200, "lg": 1.750, "dt": 0.080, "wc": 22.0, "kg": 4.5},
    "start3": {"ln": 0.450, "Sf": 0.2800, "xf": 3.400, "lg": 2.000, "dt": 0.070, "wc": 18.0, "kg": 3.5},
}

def set_x0(s, vals):
    for k, v in vals.items():
        s = re.sub(r"(\n\s*%s:\s*)[0-9.]+(,)" % k, r"\g<1>%s\g<2>" % v, s, count=1)
    return s

for name, vals in starts.items():
    s = set_x0(orig, vals)
    io.open(PARAMS, "w", encoding="utf-8").write(s)
    t0 = time.time()
    p = subprocess.run(["node", "code/exp/e2_optimize.mjs", "26"], cwd=ROOT,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    dt = time.time() - t0
    src = os.path.join(ROOT, "code", "exp", "out", "e2_optimize.json")
    dst = os.path.join(OUT, name + ".json")
    if os.path.exists(src):
        shutil.copyfile(src, dst)
    print("===", name, "rc", p.returncode, "wall %.0fs" % dt)
    print(p.stdout.strip()[-700:])
    if p.stderr:
        print("ERR", p.stderr.strip()[-300:])
    io.open(os.path.join(OUT, name + ".log"), "w", encoding="utf-8").write(p.stdout + "\n" + p.stderr)

io.open(PARAMS, "w", encoding="utf-8").write(orig)
print("restored X0")
