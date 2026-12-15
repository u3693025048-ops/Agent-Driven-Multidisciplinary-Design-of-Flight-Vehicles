"""Fluid-domain mesh of the airframe, in SU2 format, with the boundary markers
the aerodynamic config expects.

argv[1] = work directory. Builds the airframe from the design vector, subtracts
it from a far-field box, tags the airframe imprint `wall` and the outer box
`farfield`, meshes the fluid volume and writes `fluid.su2` (Gmsh's SU2 writer, so
the physical groups become SU2 markers).
"""
import json
import os
import sys
import traceback

WORK = sys.argv[1]


def load():
    with open(os.path.join(WORK, 'job.json'), 'r', encoding='utf-8') as handle:
        return json.load(handle)


def save(payload):
    with open(os.path.join(WORK, 'result.json'), 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)


def build_fluid(design, lc_factor):
    import gmsh

    ln = float(design['ln'])
    D = float(design['D'])
    xf = float(design['xf'])
    Sf = float(design['Sf'])
    L = 3.16 + ln
    body = max(0.2, L - ln)
    root = (Sf / 4.0 * 2.0) ** 0.5
    span = max(0.05, (1.02 - D) / 2.0)
    wall_lc = max(0.006, D / 10.0) * lc_factor

    gmsh.initialize()
    gmsh.option.setNumber('General.Terminal', 0)
    gmsh.model.add('fluid')
    occ = gmsh.model.occ

    # nose cone: tip radius D*0.06 at x=0 opening to the body radius at x=ln
    occ.addCone(0, 0, 0, ln, 0, 0, D * 0.06, D / 2.0, tag=1)
    occ.addCylinder(ln, 0, 0, body, 0, 0, D / 2.0, tag=2)
    body_tags = [1, 2]
    for index in range(4):
        tag = 10 + index
        occ.addBox(xf, -0.004, D / 2.0 * 0.9, root, 0.008, span, tag=tag)
        occ.rotate([(3, tag)], xf, 0.0, 0.0, 0.0, 0.0, 1.0,
                   index * 3.141592653589793 / 2.0)
        body_tags.append(tag)
    occ.fuse([(3, 1)], [(3, t) for t in body_tags[1:]])
    occ.synchronize()
    airframe = [(3, t) for (_, t) in gmsh.model.getEntities(3)]

    # Far field placed at ~30 body diameters laterally and 2.5 body lengths ahead
    # and behind: a tighter box produces a real but blocked solution, which shows
    # up as an order-of-magnitude drag error rather than as a solver failure.
    pad_x = max(10.0, 2.5 * L)
    pad_yz = max(3.0, 30.0 * D)
    box = occ.addBox(-pad_x, -pad_yz, -pad_yz, L + 2 * pad_x, 2 * pad_yz, 2 * pad_yz)
    occ.synchronize()
    box_surfaces = set(t for (_, t) in gmsh.model.getBoundary([(3, box)], oriented=False))
    box_volume = [(3, box)]

    cut, cut_map = occ.cut(box_volume, airframe)
    occ.synchronize()

    # Classify the fluid boundary geometrically: every face that lies on one of the
    # six far-field planes is the far field, everything else is the airframe
    # imprint. This does not depend on the OCC map layout, which differs between
    # Gmsh builds.
    xmin, xmax = -pad_x, L + pad_x
    ymin, ymax = -pad_yz, pad_yz
    eps = 1e-5 * max(pad_x, pad_yz, L)
    farfield, wall = [], []
    for _, tag in gmsh.model.getEntities(2):
        x0, y0, z0, x1, y1, z1 = gmsh.model.getBoundingBox(2, tag)
        on_far_field = (
            abs(x0 - xmin) < eps or abs(x1 - xmax) < eps
            or abs(y0 - ymin) < eps or abs(y1 - ymax) < eps
            or abs(z0 - ymin) < eps or abs(z1 - ymax) < eps
        )
        (farfield if on_far_field else wall).append(tag)
    if not farfield or not wall:
        raise RuntimeError('cut did not produce both boundary sets (%d far, %d wall)'
                           % (len(farfield), len(wall)))

    wall_group = gmsh.model.addPhysicalGroup(2, sorted(wall))
    gmsh.model.setPhysicalName(2, wall_group, 'wall')
    far_group = gmsh.model.addPhysicalGroup(2, sorted(farfield))
    gmsh.model.setPhysicalName(2, far_group, 'farfield')

    fluid = [(3, t) for (_, t) in gmsh.model.getEntities(3)]
    # The SU2 writer emits only elements that belong to a physical group, so the
    # volume needs its own group in addition to the two surface markers.
    fluid_group = gmsh.model.addPhysicalGroup(3, [t for (_, t) in fluid])
    gmsh.model.setPhysicalName(3, fluid_group, 'fluid')
    # Graded size field: fine on the airframe imprint, coarse in the far field.
    # A single global size cannot span the 200:1 length-scale ratio here.
    distance = gmsh.model.mesh.field.add('Distance')
    gmsh.model.mesh.field.setNumbers(distance, 'SurfacesList', sorted(wall))
    threshold = gmsh.model.mesh.field.add('Threshold')
    gmsh.model.mesh.field.setNumber(threshold, 'InField', distance)
    gmsh.model.mesh.field.setNumber(threshold, 'SizeMin', wall_lc)
    gmsh.model.mesh.field.setNumber(threshold, 'SizeMax', max(0.8, 20.0 * wall_lc))
    gmsh.model.mesh.field.setNumber(threshold, 'DistMin', 0.25)
    gmsh.model.mesh.field.setNumber(threshold, 'DistMax', 3.0)
    gmsh.model.mesh.field.setAsBackgroundMesh(threshold)
    gmsh.option.setNumber('Mesh.MeshSizeExtendFromBoundary', 0)
    gmsh.option.setNumber('Mesh.MeshSizeFromPoints', 0)
    gmsh.option.setNumber('Mesh.MeshSizeFromCurvature', 0)
    gmsh.option.setNumber('Mesh.ElementOrder', 1)
    gmsh.option.setNumber('Mesh.Algorithm3D', 10)
    gmsh.model.mesh.generate(3)
    tets = _count(gmsh)
    if tets == 0:
        gmsh.option.setNumber('Mesh.Algorithm3D', 6)
        gmsh.option.setNumber('Mesh.MeshSizeMax', max(0.5, 12.0 * wall_lc))
        gmsh.model.mesh.generate(3)
        tets = _count(gmsh)
    if tets == 0:
        raise RuntimeError('3D fluid fill produced no tetrahedra (nodes=%d)'
                           % len(gmsh.model.mesh.getNodes()[0]))

    nodes, _, _ = gmsh.model.mesh.getNodes()
    types, tags, _ = gmsh.model.mesh.getElements(3)
    tet_tags = []
    for kind, t in zip(types, tags):
        if kind == 4:
            tet_tags = list(t)
    qualities = list(gmsh.model.mesh.getElementQualities(tet_tags, 'minSICN')) if tet_tags else []

    path = os.path.join(WORK, 'fluid.su2')
    gmsh.option.setNumber('Mesh.Format', 42)   # SU2
    gmsh.write(path)
    markers = [gmsh.model.getPhysicalName(2, tag) for (_, tag) in gmsh.model.getPhysicalGroups(2)]
    version = gmsh.option.getString('General.Version')
    gmsh.finalize()
    return {
        'tool': 'Gmsh',
        'gmshVersion': version,
        'mode': 'fluid domain',
        'nodes': int(len(nodes)),
        'tets': int(tets),
        'quality': {
            'min': float(min(qualities)) if qualities else None,
            'mean': float(sum(qualities) / len(qualities)) if qualities else None,
        },
        'markers': markers,
        'wallFacets': len(wall),
        'farfieldFacets': len(farfield),
        'wallSize': wall_lc,
        'meshFile': os.path.basename(path),
        'meshBytes': os.path.getsize(path),
        'domain': {'padX': pad_x, 'padYZ': pad_yz, 'length': L},
    }


def _count(gmsh):
    types, tags, _ = gmsh.model.mesh.getElements(3)
    return sum(len(t) for kind, t in zip(types, tags) if kind == 4)


def main():
    job = load()
    refinement = float(job.get('refinement', 1.0))
    stats = build_fluid(job['design'], 1.0 / max(0.5, min(2.0, refinement)))
    save(stats)


try:
    main()
except Exception:  # noqa: BLE001
    save({'error': traceback.format_exc()[-1800:]})
    sys.exit(1)
