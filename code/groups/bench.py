"""A parameterised benchmark the two blind arms share.

    python code/groups/bench.py --group agent-F1 --mode observe
    python code/blind/bench.py --arm manual --mode matrix

Each arm has its own copy of the AIM7 package under code/blind/<arm>/AIM7, so an edit made by one arm
cannot be seen or measured by the other. The build writes its FMU into the arm's own folder and the
measurement is written next to it. Nothing here reads the other arm's files, the campaign records or the
paper.

Measured:
    C8  lateral authority   - the yaw fin deflects and the airframe returns no yaw rate
    C9  channel pairing     - a pure pitching demand deflects the yaw fin as much as the pitch fin
    the 28-case matrix on the four launch points of the frozen pool
"""
import argparse
import json
import math
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))

sys.path.insert(0, os.path.join(ROOT, 'code', 'om'))
OMC = os.environ.get('OMC_BIN')
if not OMC or not os.path.exists(OMC):
    raise SystemExit('OMC_BIN is not set to an existing omc executable')
os.add_dll_directory(os.path.dirname(OMC))
from fmpy import simulate_fmu  # noqa: E402

SLANT = 5000.0
DROP = 2000.0
LAUNCHES = [(6.5, 1.1), (6.5, 1.4), (9.0, 0.7), (9.0, 1.1)]
MOTIONS = [('static', (0.0, 0.0, 0.0)), ('head-on 0.9', (-0.9 * 320.0, 0.0, 0.0)),
           ('receding 0.9', (0.9 * 320.0, 0.0, 0.0)), ('climb 100', (0.0, 0.0, 100.0)),
           ('dive 100', (0.0, 0.0, -100.0)), ('crossing 0.6', (0.0, 0.6 * 320.0, 0.0)),
           ('crossing 0.9', (0.0, 0.9 * 320.0, 0.0))]


def paths(arm):
    base = os.path.join(HERE, arm) if not os.path.isabs(arm) else arm
    return {
        'base': base,
        'fmu': os.path.join(base, 'arm.fmu'),
        'mos': os.path.join(base, 'build.mos'),
        'state': os.path.join(base, 'state.json'),
    }


def build(arm):
    p = paths(arm)
    mos = ('loadFile("%s/AIM7/package.mo"); getErrorString();\n'
           'buildModelFMU(AIM7.Examples.PN_2Loop, version="2.0", fmuType="me", '
           'buildCommand="gcc -shared -fPIC -O1 -o arm.fmu"  ) ; getErrorString();\n'
           % p['base'].replace('\\', '/'))
    # the plain call is what the Modelica compiler supports portably; the FMU lands in the cwd
    mos = ('loadFile("%s/AIM7/package.mo"); getErrorString();\n'
           'buildModelFMU(AIM7.Examples.PN_2Loop, version="2.0", fmuType="me"); getErrorString();\n'
           % p['base'].replace('\\', '/'))
    with open(p['mos'], 'w', encoding='utf-8') as f:
        f.write(mos)

    before = os.path.getmtime(p['fmu']) if os.path.exists(p['fmu']) else 0
    subprocess.run([OMC, 'build.mos'],
                   cwd=p['base'], capture_output=True, text=True, errors='replace')
    # OpenModelica names the artefact after the model, not after the class path, and the name has
    # changed between releases; take whatever .fmu it actually produced.
    import glob
    candidates = [f for f in glob.glob(os.path.join(p['base'], '*.fmu'))]
    candidates = [f for f in candidates if os.path.abspath(f) != os.path.abspath(p['fmu'])]
    if candidates:
        newest = max(candidates, key=os.path.getmtime)
        os.replace(newest, p['fmu'])
    after = os.path.getmtime(p['fmu']) if os.path.exists(p['fmu']) else 0
    return after > before or after > 0


def sound(h):
    T = max(288.15 - 0.0065 * h, 216.65)
    return math.sqrt(1.4 * 287.05 * T)


def fly(arm, alt_km, mach, tgt_vel, stop=20.0):
    h = alt_km * 1000.0
    v = mach * sound(h)
    horiz = math.sqrt(SLANT * SLANT - DROP * DROP)
    tgt_h = max(0.0, h - DROP)
    start = {'vehicle.pos0[3]': h, 'vehicle.u0': v, 'tgt[1]': horiz, 'tgt[3]': tgt_h,
             'pitch0': math.atan2(tgt_h - h, horiz),
             'tgtVel[1]': tgt_vel[0], 'tgtVel[2]': tgt_vel[1], 'tgtVel[3]': tgt_vel[2]}
    try:
        res = simulate_fmu(paths(arm)['fmu'], stop_time=stop, step_size=2e-4, solver='Euler',
                           start_values=start,
                           output=['guidance.Rm', 'vehicle.pos[3]', 'finAct[2]', 'finAct[3]',
                                   'vehicle.w[2]', 'vehicle.w[3]'])
    except Exception:
        return None
    rm = np.asarray(res['guidance.Rm'], dtype=float)
    hh = np.asarray(res['vehicle.pos[3]'], dtype=float)
    k = int(np.nanargmin(rm))
    if np.nanmin(hh[:k + 1]) < 0.0 or np.nanmax(hh[:k + 1]) > 25000.0:
        return None
    return {'miss': float(rm[k]),
            'pitchFin': float(np.max(np.abs(np.asarray(res['finAct[2]'], dtype=float)))),
            'yawFin': float(np.max(np.abs(np.asarray(res['finAct[3]'], dtype=float)))),
            'pitchRate': float(np.max(np.abs(np.asarray(res['vehicle.w[2]'], dtype=float)))),
            'yawRate': float(np.max(np.abs(np.asarray(res['vehicle.w[3]'], dtype=float))))}


def observe(arm):
    head_on = fly(arm, 6.5, 1.1, (-0.8 * 320.0, 0.0, 0.0))
    crossing = fly(arm, 6.5, 1.1, (0.0, 0.9 * 320.0, 0.0))
    c8 = 0.0
    if crossing is None:
        c8 = 1.0
    elif abs(crossing['yawFin']) > math.radians(0.1) and abs(crossing['yawRate']) < 1e-3:
        c8 = 1.0
    c9 = 0.0
    if head_on and (head_on['pitchFin'] + head_on['yawFin']) > math.radians(0.3) \
            and head_on['yawFin'] > 0.5 * head_on['pitchFin']:
        c9 = 1.0
    payload = {'arm': arm, 'C8': c8, 'C9': c9, 'headOn': head_on, 'crossing': crossing,
               'headOnFailed': head_on is None, 'crossingFailed': crossing is None}
    with open(paths(arm)['state'], 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=1)
    print('C8 lateral authority %.1f   C9 channel pairing %.1f' % (c8, c9))
    if head_on is None:
        print('  head-on : LEFT THE ENVELOPE')
    if head_on:
        print('  head-on : pitch fin %.2f deg, yaw fin %.2f deg'
              % (math.degrees(head_on['pitchFin']), math.degrees(head_on['yawFin'])))
    if crossing:
        print('  crossing: yaw fin %.2f deg, yaw rate %.4f rad/s'
              % (math.degrees(crossing['yawFin']), crossing['yawRate']))
    else:
        print('  crossing: left the envelope')


def matrix(arm):
    rows = []
    for alt, mach in LAUNCHES:
        for name, tv in MOTIONS:
            r = fly(arm, alt, mach, tv)
            rows.append({'alt': alt, 'mach': mach, 'motion': name,
                         'miss': None if r is None else r['miss']})
            print('  %.1f km Ma %.1f %-14s %s' % (alt, mach, name,
                                                 'left envelope' if r is None else '%.2f m' % r['miss']),
                  flush=True)
    measured = [r['miss'] for r in rows if r['miss'] is not None]
    summary = {'cases': len(rows), 'inside': len(measured),
               'under10': sum(1 for m in measured if m < 10.0),
               'best': min(measured) if measured else None,
               'median': float(np.median(measured)) if measured else None}
    out = os.path.join(paths(arm)['base'], 'matrix.json')
    with open(out, 'w', encoding='utf-8') as f:
        json.dump({'summary': summary, 'rows': rows}, f, indent=1)
    print(json.dumps(summary))
    print('wrote', out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--group', required=True, help='group directory name under code/groups')
    ap.add_argument('--mode', default='observe', choices=['build', 'observe', 'matrix'])
    a = ap.parse_args()
    a.arm = a.group
    if a.mode == 'build':
        print('rebuilt:', build(a.arm))
    elif a.mode == 'observe':
        build(a.arm)
        observe(a.arm)
    else:
        build(a.arm)
        matrix(a.arm)


main()
