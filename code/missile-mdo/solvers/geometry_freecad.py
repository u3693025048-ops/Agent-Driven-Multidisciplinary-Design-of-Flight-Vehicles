"""Geometry unit engine: parametric airframe in FreeCAD, mass properties, STEP export.

Run by FreeCADCmd (argv[1] = work directory). The script never relies on the
process exit code, which freecadcmd does not propagate for script exceptions: it
always writes result.json, and the caller treats a missing file as a failure.
"""
import json
import math
import os
import sys
import traceback

import FreeCAD
import Part

# freecadcmd passes argv[0] = executable, argv[1] = this script, argv[-1] = work dir
WORK = sys.argv[-1]


def load():
    path = os.path.join(WORK, 'job.json')
    if not os.path.exists(path):
        # freecadcmd passes the script as argv[1]; the work directory is argv[-1]
        path = os.path.join(sys.argv[-1], 'job.json')
    with open(path, 'r', encoding='utf-8') as handle:
        return json.load(handle)


def save(payload):
    target = WORK if os.path.isdir(WORK) else sys.argv[-1]
    with open(os.path.join(target, 'result.json'), 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)


def build(design):
    ln = float(design['ln'])
    D = float(design['D'])
    Sf = float(design['Sf'])
    xf = float(design['xf'])
    L = 3.16 + ln

    body_len = max(0.2, L - ln)
    # Part primitives point along +Z; rotate the body onto the +X axis (metres -> mm
    # is handled by FreeCAD's unit system, so the values are passed in mm).
    # nose cone: tip radius D*0.06 at x=0 opening to the body radius at x=ln
    nose = Part.makeCone(D * 0.06 * 1000, D / 2.0 * 1000, ln * 1000)
    nose.rotate(FreeCAD.Vector(0, 0, 0), FreeCAD.Vector(0, 1, 0), 90)
    tube = Part.makeCylinder(D / 2.0 * 1000, body_len * 1000)
    tube.rotate(FreeCAD.Vector(0, 0, 0), FreeCAD.Vector(0, 1, 0), 90)
    tube.translate(FreeCAD.Vector(ln * 1000, 0, 0))
    solids = [nose, tube]

    # four fins: a thin plate per plane, sized from the declared fin area
    root = math.sqrt(max(1e-4, Sf / 4.0) * 2.0) * 1000
    tip = root * 0.42
    span = max(0.05, (1.02 - D) / 2.0) * 1000
    thickness = 8.0
    for index in range(4):
        fin = Part.makeBox(root, thickness, span)
        fin.translate(FreeCAD.Vector(xf * 1000, -thickness / 2.0, D / 2.0 * 1000))
        fin.rotate(FreeCAD.Vector(xf * 1000, 0, 0), FreeCAD.Vector(1, 0, 0), 90.0 * index)
        solids.append(fin)

    shape = solids[0]
    for part in solids[1:]:
        shape = shape.fuse(part)
    shape = shape.removeSplitter()
    return shape, {'L': L, 'bodyLen': body_len, 'root': root, 'tip': tip, 'span': span}


def main():
    job = load()
    design = job['design']
    shape, geom = build(design)

    solids = list(shape.Solids) or [shape]
    volume = sum(float(s.Volume) for s in solids)          # mm^3
    area = sum(float(s.Area) for s in solids)              # mm^2
    volume_m3 = volume * 1e-9
    area_m2 = area * 1e-6

    # volume-weighted centroid: the mass centre once the density model is applied
    comx = sum(float(s.CenterOfMass.x) * float(s.Volume) for s in solids) / max(volume, 1e-9)
    xcg_m = comx * 1e-3
    # volume moment about the centroid, m^5: the shape descriptor the structural
    # unit needs; the mass inertia itself comes from the MATLAB structure engine
    moment = sum(float(s.Volume) * 1e-9 * ((float(s.CenterOfMass.x) * 1e-3) - xcg_m) ** 2
                 for s in solids)

    step_path = os.path.join(WORK, 'airframe.step')
    try:
        Part.export(solids, step_path)
    except Exception:  # noqa: BLE001 - the STEP export is a by-product
        step_path = ''

    save({
        'tool': 'FreeCAD',
        'freecadVersion': '.'.join(str(v) for v in FreeCAD.Version()[:3]),
        'geometry': geom,
        'volumeM3': volume_m3,
        'wettedAreaM2': area_m2,
        'xcgM': xcg_m,
        'volumeMoment': moment,
        'bbox': {'length': float(shape.BoundBox.XLength) * 1e-3},
        'step': os.path.basename(step_path) if step_path else '',
        'solids': len(solids),
    })


try:
    main()
except Exception:  # noqa: BLE001
    try:
        save({'error': traceback.format_exc()[-1800:]})
    except Exception:  # noqa: BLE001
        pass
    os._exit(3)
