# -*- coding: utf-8 -*-
"""Check the target machine before running the paper experiments.

    python verify_env.py

Exit code 0 when the core requirements are met, 1 otherwise. Optional
external CAE tools only warn.
"""
from __future__ import annotations

import importlib
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

CORE_FILES = [
    "code/missile-mdo/index.js",
    "code/missile-mdo/lib/discipline.js",
    "code/exp/e1_conditions.mjs",
    "code/exp/e2_optimize.mjs",
    "code/exp/e3_arms.mjs",
    "code/exp/e4_ablation.mjs",
    "code/exp/library_sim.mjs",
    "code/exp/evolution_ablation.py",
    "code/groups/ctl.mjs",
    "code/groups/evidence.mjs",
    "code/groups/repair-grammar.mjs",
    "code/groups/measure.py",
    "models/AIM7/package.mo",
    "models/fmu/arm.fmu",
    "data/latest/e1_conditions.json",
]

OPTIONAL_ENV = [
    ("OMC_BIN", "OpenModelica omc (FMU rebuild)"),
    ("OPENMODELICA_HOME", "OpenModelica home"),
    ("FREECAD_CMD", "FreeCAD cmd (geometry)"),
    ("GMSH_EXE", "Gmsh (meshing)"),
    ("SU2_RUN", "SU2_CFD (aero)"),
    ("MATLAB_BIN", "MATLAB (structural/propulsion)"),
    ("JSBSIM_BIN", "JSBSim (6-DOF check)"),
    ("BLENDER_EXE", "Blender (animations)"),
]

OK, WARN, FAIL = "[OK]  ", "[WARN]", "[FAIL]"


def check_node():
    exe = shutil.which("node")
    if not exe:
        return FAIL, "node not found on PATH (need Node.js >= 20)"
    out = subprocess.run([exe, "--version"], capture_output=True, text=True).stdout.strip()
    major = int(out.lstrip("v").split(".")[0]) if out.startswith("v") else 0
    if major >= 20:
        return OK, f"node {out}"
    return FAIL, f"node {out} (need >= 20)"


def check_python():
    v = sys.version_info
    if (v.major, v.minor) >= (3, 10):
        return OK, f"python {v.major}.{v.minor}.{v.micro}"
    return FAIL, f"python {v.major}.{v.minor} (need >= 3.10)"


def check_pkg(name, required=True):
    try:
        mod = importlib.import_module(name)
        ver = getattr(mod, "__version__", "")
        return OK, f"{name} {ver}".strip()
    except Exception as exc:  # noqa: BLE001
        return (FAIL if required else WARN), f"{name} missing ({exc.__class__.__name__})"


def main():
    rows = []
    rows.append(("system", check_python()))
    rows.append(("system", check_node()))

    for pkg in ("numpy", "pandas", "matplotlib", "scipy"):
        rows.append(("python", check_pkg(pkg, required=False)))
    rows.append(("python", check_pkg("fmpy", required=True)))

    missing = [rel for rel in CORE_FILES if not os.path.isfile(os.path.join(HERE, rel))]
    if missing:
        rows.append(("files", (FAIL, f"{len(missing)} core file(s) missing")))
        for m in missing[:10]:
            rows.append(("", ("", "  - " + m)))
    else:
        rows.append(("files", (OK, f"all {len(CORE_FILES)} core files present")))

    for var, desc in OPTIONAL_ENV:
        val = os.environ.get(var)
        if val:
            exists = os.path.exists(val) or shutil.which(val)
            rows.append(("env", (OK if exists else WARN, f"{var}={val}  ({desc})")))
        else:
            rows.append(("env", (WARN, f"{var} not set  ({desc})")))

    failed = 0
    for group, (mark, msg) in rows:
        print(f"{mark} {group:6s} {msg}")
        if mark == FAIL:
            failed += 1

    print()
    if failed:
        print(f"{failed} blocking problem(s). Install Node.js >= 20 and run: "
              f"python -m pip install -r requirements.txt")
        return 1
    print("Core environment looks usable. External CAE tools are optional.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
