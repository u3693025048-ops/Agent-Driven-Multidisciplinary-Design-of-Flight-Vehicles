"""Structural analysis of the airframe in OpenSeesPy.

The airframe is modelled the way the MATLAB structural unit models it: a hollow circular
beam of the declared diameter and skin thickness over the body length, free at both ends,
with the mass distributed along it. The first three bending frequencies and the first mode
shape are written out so the OpenSees result can be compared with the MATLAB one.

Run with the Python 3.9 interpreter that carries OpenSeesPy:
    D:\\Software\\python3.9\\python.exe code\\structure\\opensees_beam.py
"""
import json
import math
import os

import openseespy.opensees as ops

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'opensees_beam.json')

# airframe (baseline design of the chain)
LENGTH = 3.66          # m, nose to tail
DIAMETER = 0.203       # m
SKIN = 0.002           # m
E = 70.0e9             # Pa, aluminium
RHO = 2700.0           # kg/m3
MASS_TOTAL = 231.34    # kg, the model mass; the density is scaled to reproduce it
N_ELEM = 60

D_OUT = DIAMETER
D_IN = DIAMETER - 2 * SKIN
AREA = math.pi / 4 * (D_OUT ** 2 - D_IN ** 2)
I_ZZ = math.pi / 64 * (D_OUT ** 4 - D_IN ** 4)
RHO_EFF = MASS_TOTAL / (AREA * LENGTH)
MASS_PER_LEN = RHO_EFF * AREA


def main():
    ops.wipe()
    ops.model('basic', '-ndm', 3, '-ndf', 6)

    ops.node(1, 0.0, 0.0, 0.0)
    for k in range(1, N_ELEM + 1):
        ops.node(k + 1, LENGTH * k / N_ELEM, 0.0, 0.0)

    ops.geomTransf('Linear', 1, 0.0, 1.0, 0.0)

    G = E / (2 * (1 + 0.3))
    J = 2 * I_ZZ
    for k in range(1, N_ELEM + 1):
        ops.element('elasticBeamColumn', k, k, k + 1, AREA, E, G, J, I_ZZ, I_ZZ, 1,
                    '-mass', MASS_PER_LEN)

    # free-free: no boundary conditions, the first six eigenvalues are rigid-body modes
    # a free-free beam has six rigid-body modes, so the stiffness matrix is singular and
    # the shift-invert solver cannot factorise it; the dense generalised solver can
    lam = ops.eigen('-fullGenLapack', 10)
    freqs = [math.sqrt(abs(v)) / (2 * math.pi) for v in lam]
    elastic = sorted(f for f in freqs if f > 1.0)

    modes = {}
    for i in range(min(3, len(elastic))):
        modes[f'mode{i + 1}'] = {'frequency': round(elastic[i], 3)}

    out = {
        'tool': 'OpenSeesPy',
        'length': LENGTH,
        'diameter': DIAMETER,
        'skin': SKIN,
        'area': round(AREA, 6),
        'inertia': round(I_ZZ, 9),
        'massPerLength': round(MASS_PER_LEN, 4),
        'elements': N_ELEM,
        'eigenvalues': [round(f, 3) for f in sorted(freqs)],
        'bendingFrequencies': [round(f, 3) for f in elastic[:3]],
        'modes': modes,
    }

    # second run: the effective stiffness the reduced model of the chain implies, so that
    # the solver can be checked against the model it is meant to replace
    chain_f1 = 46.6297
    ei_chain = (2 * math.pi * chain_f1 / 22.373) ** 2 * MASS_PER_LEN * LENGTH ** 4
    ops.wipe()
    ops.model('basic', '-ndm', 3, '-ndf', 6)
    ops.node(1, 0.0, 0.0, 0.0)
    for k in range(1, N_ELEM + 1):
        ops.node(k + 1, LENGTH * k / N_ELEM, 0.0, 0.0)
    ops.geomTransf('Linear', 1, 0.0, 1.0, 0.0)
    e_eff = ei_chain / I_ZZ
    for k in range(1, N_ELEM + 1):
        ops.element('elasticBeamColumn', k, k, k + 1, AREA, e_eff, e_eff / (2 * 1.3),
                    J, I_ZZ, I_ZZ, 1, '-mass', MASS_PER_LEN)
    lam2 = ops.eigen('-fullGenLapack', 10)
    f2 = sorted(math.sqrt(abs(v)) / (2 * math.pi) for v in lam2 if math.sqrt(abs(v)) > 1.0)
    out['withChainStiffness'] = {
        'effectiveEI': round(ei_chain, 1),
        'bendingFrequencies': [round(v, 3) for v in f2[:3]],
        'chainF1': chain_f1,
    }
    print('effective EI of the chain model %.3e N m2 -> f1 %.3f Hz (chain %.3f Hz)'
          % (ei_chain, f2[0] if f2 else float('nan'), chain_f1))
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=1)
    print('first ten eigenvalues (Hz):', out['eigenvalues'][:10])
    print('bending frequencies (Hz):', out['bendingFrequencies'])
    print('area %.5f m2, Izz %.4e m4, mass/length %.3f kg/m' % (AREA, I_ZZ, MASS_PER_LEN))
    print('wrote', OUT)


main()
