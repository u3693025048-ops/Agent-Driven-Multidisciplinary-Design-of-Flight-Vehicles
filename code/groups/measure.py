"""The controller's real evaluation on the model-repair domain.

    python code/groups/measure.py --group dyn-M1                 # write <group>/record.json
    python code/groups/measure.py --nominal                      # rebuild nominal.json from the reference model

One record is produced by flying a six-case battery on the group's FMU and comparing it with the
declared behaviour of the model (nominal.json, built once from the reference AIM7 package). Nothing in
this file knows which fault was seeded: it reports what the model does.

Design state:  g_k > 0 is a violation of constraint k, m_k = -g_k the margin.
Process state: phi_z,k is the deviation of the measured quantity from the declared value, normalised by
               30 per cent of that value. It is high exactly when the model is not behaving as declared,
               which is the case a repair can address; a margin violation with phi_z ~ 0 is a design
               infeasibility, and the controller escalates instead of patching.

Constraints carried (the three the battery cannot measure -- C1 bending frequency, C3 trim authority
envelope, C5 time-scale separation -- are declared out of scope for this domain):
    C2 actuator lag          gnc         head-on peak pitch rate
    C4 static margin         aero        static-case trim deflection
    C6 thrust misalignment   propulsion  low-dynamic-pressure miss
    C8 lateral authority     aero        crossing case: yaw fin deflects, no yaw rate
    C9 channel pairing       gnc         head-on case: yaw fin deflects under a pitch demand
"""
import argparse
import json
import os
import shutil
import sys
import tempfile

import fmu

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
NOMINAL = os.path.join(ROOT, 'code', 'exp', 'nominal.json')  # kept out of the arm directories

# name, altitude km, Mach, target velocity (body axes, m/s)
BATTERY = [
    ('static', 6.5, 1.1, (0.0, 0.0, 0.0)),
    ('headon', 6.5, 1.1, (-0.8 * 320.0, 0.0, 0.0)),
    ('cross06', 6.5, 1.1, (0.0, 0.6 * 320.0, 0.0)),
    ('cross09', 6.5, 1.1, (0.0, 0.9 * 320.0, 0.0)),
    ('lowq', 9.0, 0.7, (0.0, 0.0, 0.0)),
    ('highq', 6.5, 1.4, (-0.9 * 320.0, 0.0, 0.0)),
]

# constraint id -> (unit, weight, pair, scale of one unit of violation)
SPEC = {
    'C2': ('gnc', 1.0, 'control', 0.40),
    'C6': ('propulsion', 1.0, 'propulsion', 2.00),
    'C8': ('gnc', 1.0, 'control', 1.00),
    'C9': ('gnc', 1.0, 'control', 0.50),
}
NAMES = {
    'C2': 'actuator lag', 'C6': 'thrust misalignment',
    'C8': 'lateral authority', 'C9': 'channel pairing',
}
# the raw quantity each constraint is judged on, and the declared nominal value it is compared with
QUANTITY = {
    'C2': ('headon', 'pitchRate'),
    'C6': ('lowq', 'miss'),
    'C8': ('cross09', 'yawRate'),
    'C9': ('headon', 'yawFin'),
}
DEVIATION_BAND = 0.30
# a quantity whose declared value is zero needs an absolute band; these are the bands
ABS_BAND = {'C2': 0.30, 'C6': 20.0, 'C8': 3.0, 'C9': 0.05}

# the 28-case matrix, identical to bench.py: four launch points, seven target motions
LAUNCHES = [(6.5, 1.1), (6.5, 1.4), (9.0, 0.7), (9.0, 1.1)]
MOTIONS = [('static', (0.0, 0.0, 0.0)), ('head-on 0.9', (-0.9 * 320.0, 0.0, 0.0)),
           ('receding 0.9', (0.9 * 320.0, 0.0, 0.0)), ('climb 100', (0.0, 0.0, 100.0)),
           ('dive 100', (0.0, 0.0, -100.0)), ('crossing 0.6', (0.0, 0.6 * 320.0, 0.0)),
           ('crossing 0.9', (0.0, 0.9 * 320.0, 0.0))]


def matrix_summary(fmu_path):
    """The 28-case matrix, the same measurement the bench tool reports to both arms."""
    misses = []
    inside = 0
    for alt, mach in LAUNCHES:
        for _, tv in MOTIONS:
            r = fmu.fly(fmu_path, alt, mach, tv)
            m = (r or {}).get('miss')
            if m is None:
                continue
            inside += 1
            misses.append(m)
    misses.sort()
    n = len(misses)
    median = 0.0 if not n else (misses[n // 2] if n % 2 else 0.5 * (misses[n // 2 - 1] + misses[n // 2]))
    return {
        'cases': len(LAUNCHES) * len(MOTIONS),
        'inside': inside,
        'under10': sum(1 for m in misses if m < 10.0),
        'best': misses[0] if n else None,
        'worst': misses[-1] if n else None,
        'median': median,
    }


def clamp01(v):
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def battery(fmu_path):
    out = {}
    for name, alt, mach, tv in BATTERY:
        r = fmu.fly(fmu_path, alt, mach, tv)
        out[name] = {'alt': alt, 'mach': mach,
                     'miss': r.get('miss') if r else None,
                     'pitchFin': (r or {}).get('pitchFin'),
                     'yawFin': (r or {}).get('yawFin'),
                     'pitchRate': (r or {}).get('pitchRate'),
                     'yawRate': (r or {}).get('yawRate'),
                     'leftEnvelope': bool((r or {}).get('leftEnvelope'))}
    return out


def nominal():
    """Build the reference package once and record what the declared model does."""
    tmp = tempfile.mkdtemp(prefix='aim7-nominal-')
    try:
        shutil.copytree(os.path.join(ROOT, 'code', 'om', 'AIM7'), os.path.join(tmp, 'AIM7'))
        b = fmu.build(tmp)
        if not b['ok'] or not os.path.exists(os.path.join(tmp, 'arm.fmu')):
            raise SystemExit('nominal build failed: ' + b['log'])
        bm = battery(os.path.join(tmp, 'arm.fmu'))
        bm['matrix'] = matrix_summary(os.path.join(tmp, 'arm.fmu'))
        json.dump(bm, open(NOMINAL, 'w', encoding='utf-8'), indent=1)
        print('wrote', NOMINAL, 'matrix', bm['matrix'])
        for k, v in bm.items():
            if k == 'matrix':
                continue
            print('  %-8s miss %-10s pitchFin %-7s yawFin %-7s pitchRate %-7s yawRate %s' % (
                k, _f(v['miss']), _f(v['pitchFin']), _f(v['yawFin']), _f(v['pitchRate']), _f(v['yawRate'])))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _f(v, w=6):
    return '  none' if v is None else ('%*.3f' % (w, v))


def measured_quantities(bm):
    """The five raw quantities the constraints are judged on."""
    q = {}
    for cid, (case, key) in QUANTITY.items():
        q[cid] = bm[case][key]
    return q


def _ratio(a, b, floor=1e-9):
    if a is None:
        return None
    return a / max(b or 0.0, floor)


def deviation_quantities(bm):
    """The quantities whose deviation from the declared model is the process indicator."""
    return {
        'C2': bm['headon']['pitchRate'],
        'C6': bm['lowq']['miss'],
        'C8': bm['cross09']['yawRate'],
        'C9': _ratio(bm['headon']['yawFin'], bm['headon']['pitchFin']),
    }


def violations(bm):
    """g_k > 0 means violated; the margins are the same numbers with the sign flipped."""
    g = {}
    head = bm['headon']
    g['C2'] = (head['pitchRate'] / 1.8 - 1.0) if head['pitchRate'] is not None else 1.0
    lq = bm['lowq']['miss']
    g['C6'] = (lq / 1000.0 - 1.0) if lq is not None else 3.0
    cr = bm['cross09']
    if cr['leftEnvelope'] or cr['yawRate'] is None:
        g['C8'] = 1.0
    else:
        g['C8'] = clamp01((cr['yawFin'] or 0.0) / 0.05) * clamp01(1.0 - (cr['yawRate'] or 0.0) / 1.0)
    g['C9'] = (_ratio(head['yawFin'], head['pitchFin']) - 0.5) if head['yawFin'] is not None else 1.0
    return g


def requirement_constraint(req, matrix, nominal_matrix):
    """The requirement as a gate, and the process indicator that decides whether a repair can meet it.

    The gate is binary: the requirement is met or it is not, so phi_d is 1 whenever it is missed. What makes
    the controller escalate instead of patching is phi_z: the same requirement measured on the declared
    model. If the declared model also misses it by the same amount, the shortfall is a property of the design
    and no admissible repair in the grammar moves it; if the current model misses it by more, the model is
    off its declared behaviour and a repair is the right action.
    """
    if not req:
        return None
    kind = req.get('kind', 'under10')
    value = float(req['value'])
    if kind == 'under10':
        achieved = float(matrix['under10'])
        declared = float(nominal_matrix['under10'])
        band = 2.0
        g = (value - achieved) / max(value, 1e-9)
        met = achieved >= value
    elif kind == 'allUnder':
        achieved = float(matrix['worst'] if matrix['inside'] == matrix['cases'] else 1e9)
        declared = float(nominal_matrix['worst'] if nominal_matrix['inside'] == nominal_matrix['cases'] else 1e9)
        band = max(1.0, 0.25 * value)
        g = (achieved / value) - 1.0
        met = achieved <= value
    elif kind == 'median':
        achieved = float(matrix['median'])
        declared = float(nominal_matrix['median'])
        band = max(1.0, 0.25 * value)
        g = (achieved / value) - 1.0
        met = achieved <= value
    else:
        raise SystemExit('unknown requirement kind ' + kind)
    phi_d = 0.0 if met else 1.0
    phiz = clamp01(abs(achieved - declared) / band)
    return {
        'id': 'R1', 'name': 'requirement', 'short': 'requirement', 'pair': 'requirement',
        'unit': 'requirement', 'limit': req.get('label', ''), 'weight': 1.0,
        'value': g, 'g': g, 'margin': -g,
        'phiD': phi_d, 'phiZ': phiz,
        'binding': g > 0.0,
        'achieved': achieved, 'declared': declared, 'label': req.get('label', ''),
    }


def record_of(bm, nominal_bm, req=None, matrix=None, cost_l1=6, cost_ms=9000, condition=None):
    g = violations(bm)
    dev = deviation_quantities(bm)
    dev0 = deviation_quantities(nominal_bm)
    constraints = []
    for cid, (unit, weight, pair, scale) in SPEC.items():
        nom = dev0[cid]
        d = dev[cid]
        band = max(abs(nom or 0.0) * DEVIATION_BAND, ABS_BAND[cid])
        if d is None:
            phiz = 1.0
        else:
            phiz = clamp01(abs(d - (nom or 0.0)) / band)
        constraints.append({
            'id': cid, 'name': NAMES[cid], 'short': NAMES[cid], 'pair': pair,
            'unit': unit, 'limit': '-', 'weight': weight,
            'value': g[cid], 'g': g[cid], 'margin': -g[cid],
            'phiD': clamp01(g[cid] / scale), 'phiZ': phiz,
            'binding': g[cid] > 0.0,
            'measured': d, 'nominal': nom,
        })
    req_row = requirement_constraint(req, matrix, nominal_bm.get('matrix') or {}) if req else None
    if req_row:
        constraints.append(req_row)
    cond = condition or {'mach': 1.1, 'altitudeKm': 6.5}
    all_g = [c['g'] for c in constraints]
    return {
        'condition': cond,
        'design': {'Sf': 0.3078, 'ln': 0.5, 'xf': 3.32},
        'levels': {},
        'units': [
            {'id': 'aero', 'level': 'L1', 'digest': 'bench', 'revised': True,
             'validity': {'mach': [0.5, 4.5], 'altitudeKm': [0, 20]}},
            {'id': 'gnc', 'level': 'L1', 'digest': 'bench', 'revised': True,
             'validity': {'mach': [0.5, 3.0], 'altitudeKm': [0, 20]}},
            {'id': 'propulsion', 'level': 'L1', 'digest': 'bench', 'revised': True,
             'validity': {'mach': [0.0, 5.0], 'altitudeKm': [0, 25]}},
        ],
        'constraints': constraints,
        'J': sum(max(0.0, v) for v in all_g),
        'miss': bm['highq']['miss'],
        'cep': 0.0,
        'smPct': 0.0,
        'violation': sum(max(0.0, v) ** 2 for v in all_g),
        'feasible': all(v <= 0 for v in all_g),
        'sigma': 'L1',
        'promoted': [],
        'process': {'battery': {k: v['miss'] for k, v in bm.items()}, 'matrix': matrix},
        'cost': {'l1': cost_l1, 'ms': cost_ms},
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--group', help='group directory under code/groups (writes <group>/record.json)')
    ap.add_argument('--fmu', help='an explicit FMU path')
    ap.add_argument('--nominal', action='store_true', help='rebuild nominal.json from the reference model')
    ap.add_argument('--out', help='record path (default <group>/record.json)')
    ap.add_argument('--print', action='store_true', help='print the record instead of only writing it')
    a = ap.parse_args()

    if a.nominal:
        nominal()
        return

    if a.fmu:
        fmu_path = a.fmu
        gdir = os.path.dirname(os.path.abspath(fmu_path))
    else:
        if not a.group:
            raise SystemExit('need --group or --fmu')
        gdir = a.group if os.path.isabs(a.group) else os.path.join(HERE, a.group)
        fmu_path = os.path.join(gdir, 'arm.fmu')

    if not os.path.exists(NOMINAL):
        raise SystemExit('nominal.json missing: run measure.py --nominal first')
    nominal_bm = json.load(open(NOMINAL, encoding='utf-8'))

    b = fmu.build(gdir) if not a.fmu else {'ok': True}
    bm = battery(fmu_path)
    req = None
    req_path = os.path.join(gdir, 'requirement.json')
    if os.path.exists(req_path):
        req = json.load(open(req_path, encoding='utf-8'))
    matrix = matrix_summary(fmu_path)
    rec = record_of(bm, nominal_bm, req, matrix, cost_l1=(34 if req else 6))
    out = a.out or os.path.join(gdir, 'record.json')
    json.dump(rec, open(out, 'w', encoding='utf-8'), indent=1)
    if a.print:
        print(json.dumps(rec, indent=1))

    print('battery  ' + '  '.join('%s miss %s' % (k, _f(v['miss'], 8)) for k, v in bm.items()))
    print('matrix   inside %d/%d, under10 %d, best %.2f, median %.2f' % (
        matrix['inside'], matrix['cases'], matrix['under10'],
        matrix['best'] if matrix['best'] is not None else float('nan'), matrix['median']))
    print('%-4s %-18s %8s %8s %8s   %s' % ('id', 'constraint', 'g', 'phiD', 'phiZ', 'measured / nominal'))
    for c in rec['constraints']:
        measured = c.get('measured', c.get('achieved'))
        declared = c.get('nominal', c.get('declared'))
        print('%-4s %-18s %8.3f %8.3f %8.3f   %.4f / %.4f%s' % (
            c['id'], c['name'], c['g'], c['phiD'], c['phiZ'],
            measured if measured is not None else float('nan'),
            declared if declared is not None else float('nan'),
            '  BINDING' if c['binding'] else ''))
    print('feasible %s, violation %.3f, wrote %s' % (rec['feasible'], rec['violation'], out))


if __name__ == '__main__':
    sys.exit(main())
