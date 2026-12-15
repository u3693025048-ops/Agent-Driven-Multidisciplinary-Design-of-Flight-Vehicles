"""Structural unit engine: beam modal analysis in OpenSeesPy.

Same interface contract as the MATLAB structural solver: a work directory holding
`job.json` and a `result.json` written back.

The job carries the *section*, not an effective stiffness, because the point of this engine
is to replace the chain's frequency-scaling law with an actual eigenvalue analysis of the
airframe. The section is a hollow circular shell of the declared diameter and skin over the
body length, with the mass distributed along it and both ends free.

job.json
    { "length": m, "diameter": m, "skin": m, "mass": kg, "elements": 60 }
result.json
    { "tool": "OpenSeesPy", "f1": Hz, "f2": Hz, "f3": Hz, "mass": kg,
      "area": m2, "inertia": m4, "massPerLength": kg/m }

Run with the Python 3.9 interpreter that carries OpenSeesPy:
    D:\\Software\\python3.9\\python.exe structure_opensees.py <workDir>
"""
import json
import math
import os
import sys

import openseespy.opensees as ops

WORK = sys.argv[-1]
E_ALUMINIUM = 70.0e9
NU = 0.3
DENSITY = 2700.0


def load():
    with open(os.path.join(WORK, 'job.json'), encoding='utf-8') as f:
        return json.load(f)


def save(payload):
    with open(os.path.join(WORK, 'result.json'), 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=1)


def main():
    job = load()
    length = float(job['length'])
    diameter = float(job['diameter'])
    skin = float(job.get('skin', 0.002))
    mass = float(job['mass'])
    n = int(job.get('elements', 60))

    d_out = diameter
    d_in = max(1e-4, diameter - 2 * skin)
    area = math.pi / 4 * (d_out ** 2 - d_in ** 2)
    inertia = math.pi / 64 * (d_out ** 4 - d_in ** 4)
    # the mass of the model is distributed over the beam, so the effective density follows
    # from the mass and not from the material table
    mu = mass / length
    rho_eff = mu / area
    G = E_ALUMINIUM / (2 * (1 + NU))

    ops.wipe()
    ops.model('basic', '-ndm', 3, '-ndf', 6)
    ops.node(1, 0.0, 0.0, 0.0)
    for k in range(1, n + 1):
        ops.node(k + 1, length * k / n, 0.0, 0.0)
    ops.geomTransf('Linear', 1, 0.0, 1.0, 0.0)
    for k in range(1, n + 1):
        ops.element('elasticBeamColumn', k, k, k + 1, area, E_ALUMINIUM, G,
                    2 * inertia, inertia, inertia, 1, '-mass', mu)

    # a free-free beam has six rigid-body modes, so the stiffness matrix is singular and the
    # shift-invert solver cannot factorise it; the dense generalised solver can
    lam = ops.eigen('-fullGenLapack', 10)
    freqs = sorted(math.sqrt(abs(v)) / (2 * math.pi) for v in lam)
    elastic = [f for f in freqs if f > 0.5]

    save({
        'tool': 'OpenSeesPy',
        'length': length,
        'diameter': diameter,
        'skin': skin,
        'mass': mass,
        'area': area,
        'inertia': inertia,
        'massPerLength': mu,
        'density': rho_eff,
        'elements': n,
        'nodeCount': n + 1,
        'f1': elastic[0] if elastic else None,
        'f2': elastic[1] if len(elastic) > 1 else None,
        'f3': elastic[2] if len(elastic) > 2 else None,
        'frequencies': [round(f, 4) for f in elastic[:5]],
    })
    print('f1 %.3f Hz  f2 %.3f Hz  f3 %.3f Hz  (%d elements, %d nodes)'
          % (elastic[0], elastic[1] if len(elastic) > 1 else -1,
             elastic[2] if len(elastic) > 2 else -1, n, n + 1))


main()
