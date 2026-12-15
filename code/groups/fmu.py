"""The shared flight tool: build a group's FMU and fly one case on it.

Imported by measure.py (the controller's evaluation) and by bench.py's callers.
Nothing here knows about the controller or about which fault is seeded.
"""
import glob
import math
import os
import subprocess

import numpy as np

OMC = os.environ.get("OMC_BIN") or os.path.join(
    os.environ.get("OPENMODELICA_HOME", r"D:\Software\OpenModelica"), "bin", "omc.exe"
)
SLANT = 5000.0
DROP = 2000.0

try:  # the FMU runtime resolves its C support library from the OpenModelica install
    os.add_dll_directory(os.path.dirname(OMC))
except OSError:
    pass


def build(pkg_dir, timeout=900):
    """Build the group's PN_2Loop FMU and move it to <pkg_dir>/arm.fmu."""
    pkg = os.path.join(pkg_dir, 'AIM7', 'package.mo')
    mos = ('loadFile("%s"); getErrorString();\n'
           'buildModelFMU(AIM7.Examples.PN_2Loop, version="2.0", fmuType="me"); getErrorString();\n'
           % pkg.replace('\\', '/'))
    mosp = os.path.join(pkg_dir, 'build.mos')
    with open(mosp, 'w', encoding='utf-8') as f:
        f.write(mos)
    before = os.path.getmtime(os.path.join(pkg_dir, 'arm.fmu')) if os.path.exists(
        os.path.join(pkg_dir, 'arm.fmu')) else 0
    r = subprocess.run([OMC, 'build.mos'], cwd=pkg_dir, capture_output=True, text=True, errors='replace')
    target = os.path.join(pkg_dir, 'arm.fmu')
    made = [f for f in glob.glob(os.path.join(pkg_dir, '*.fmu')) if os.path.abspath(f) != os.path.abspath(target)]
    if made:
        os.replace(max(made, key=os.path.getmtime), target)
    after = os.path.getmtime(target) if os.path.exists(target) else 0
    return {'ok': after > before, 'rc': r.returncode, 'log': (r.stdout or '')[-400:]}


def sound(h):
    T = max(288.15 - 0.0065 * h, 216.65)
    return math.sqrt(1.4 * 287.05 * T)


def fly(fmu, alt_km, mach, tgt_vel, stop=20.0, step=2e-4):
    """Fly one engagement. Returns the measured quantities, or None if the case left the envelope."""
    from fmpy import simulate_fmu
    h = alt_km * 1000.0
    v = mach * sound(h)
    horiz = math.sqrt(SLANT * SLANT - DROP * DROP)
    tgt_h = max(0.0, h - DROP)
    start = {'vehicle.pos0[3]': h, 'vehicle.u0': v, 'tgt[1]': horiz, 'tgt[3]': tgt_h,
             'pitch0': math.atan2(tgt_h - h, horiz),
             'tgtVel[1]': tgt_vel[0], 'tgtVel[2]': tgt_vel[1], 'tgtVel[3]': tgt_vel[2]}
    try:
        res = simulate_fmu(fmu, stop_time=stop, step_size=step, solver='Euler', start_values=start,
                           output=['guidance.Rm', 'vehicle.pos[3]', 'finAct[2]', 'finAct[3]',
                                   'vehicle.w[2]', 'vehicle.w[3]'])
    except Exception as exc:  # a model that will not simulate is an envelope failure
        return {'error': str(exc)[:120], 'miss': None}
    rm = np.asarray(res['guidance.Rm'], dtype=float)
    hh = np.asarray(res['vehicle.pos[3]'], dtype=float)
    k = int(np.nanargmin(rm))
    if np.nanmin(hh[:k + 1]) < 0.0 or np.nanmax(hh[:k + 1]) > 25000.0:
        return {'miss': None, 'leftEnvelope': True}
    return {
        'miss': float(rm[k]),
        'pitchFin': float(np.max(np.abs(np.asarray(res['finAct[2]'], dtype=float)))),
        'yawFin': float(np.max(np.abs(np.asarray(res['finAct[3]'], dtype=float)))),
        'pitchRate': float(np.max(np.abs(np.asarray(res['vehicle.w[2]'], dtype=float)))),
        'yawRate': float(np.max(np.abs(np.asarray(res['vehicle.w[3]'], dtype=float)))),
        'leftEnvelope': False,
    }
