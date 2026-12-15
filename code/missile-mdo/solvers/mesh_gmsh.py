"""Mesh unit engine: Gmsh volume mesh of the parametric airframe.

argv[1] = work directory; reads job.json, writes result.json and missile.msh.

The unit meshes the airframe solids themselves. The fluid mesh the SU2 unit runs
on is the calibrated project mesh, because a flow solution has to be compared
against the same discretisation over the whole campaign; this engine is what
certifies that the parametric geometry stays mesher-valid as the design moves.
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


def build_and_mesh(design, lc_factor, include_fins=True):
    import gmsh

    ln = float(design['ln'])
    D = float(design['D'])
    xf = float(design['xf'])
    Sf = float(design['Sf'])
    L = 3.16 + ln
    body = max(0.2, L - ln)
    root = (Sf / 4.0 * 2.0) ** 0.5
    span = max(0.05, (1.02 - D) / 2.0)
    lc = max(0.006, D / 10.0) * lc_factor

    gmsh.initialize()
    gmsh.option.setNumber('General.Terminal', 0)
    gmsh.model.add('airframe')
    occ = gmsh.model.occ

    # nose cone: tip radius D*0.06 at x=0 opening to the body radius at x=ln
    occ.addCone(0, 0, 0, ln, 0, 0, D * 0.06, D / 2.0, tag=1)
    occ.addCylinder(ln, 0, 0, body, 0, 0, D / 2.0, tag=2)
    tags = [1, 2]
    if include_fins:
        for index in range(4):
            tag = 10 + index
            # the root is buried inside the body so the union has no coplanar faces
            occ.addBox(xf, -0.004, D / 2.0 * 0.9, root, 0.008, span, tag=tag)
            occ.rotate([(3, tag)], xf, 0.0, 0.0, 0.0, 0.0, 1.0,
                       index * 3.141592653589793 / 2.0)
            tags.append(tag)
    occ.fuse([(3, 1)], [(3, t) for t in tags[1:]])
    occ.synchronize()

    volumes = [(3, t) for (_, t) in gmsh.model.getEntities(3)]
    for dimtag in volumes:
        gmsh.model.mesh.setSize(gmsh.model.getBoundary([dimtag], False), lc)
    gmsh.option.setNumber('Mesh.MeshSizeMax', lc * 3.0)
    gmsh.option.setNumber('Mesh.ElementOrder', 1)
    gmsh.option.setNumber('Mesh.Algorithm3D', 10)
    gmsh.model.mesh.generate(3)
    tets = _count_tets(gmsh)
    if tets == 0:
        gmsh.option.setNumber('Mesh.Algorithm3D', 6)
        gmsh.option.setNumber('Mesh.MeshSizeMax', lc * 6.0)
        gmsh.model.mesh.generate(3)
        tets = _count_tets(gmsh)
    if tets == 0:
        gmsh.model.mesh.generate(2)

    node_tags, _, _ = gmsh.model.mesh.getNodes()
    surface_types, surface_tags, _ = gmsh.model.mesh.getElements(2)
    triangles = 0
    for kind, tags_of_type in zip(surface_types, surface_tags):
        if kind == 2:
            triangles += len(tags_of_type)
    element_types, element_tags, _ = gmsh.model.mesh.getElements(3)
    tet_tags = []
    for kind, tags_of_type in zip(element_types, element_tags):
        if kind == 4:
            tet_tags = list(tags_of_type)
    qualities = gmsh.model.mesh.getElementQualities(tet_tags, 'minSICN') if tet_tags else []
    quality = {
        'min': float(min(qualities)) if len(qualities) else None,
        'mean': float(sum(qualities) / len(qualities)) if len(qualities) else None,
    }
    path = os.path.join(WORK, 'missile.msh')
    gmsh.write(path)
    version = gmsh.option.getString('General.Version')
    gmsh.finalize()
    return {
        'tool': 'Gmsh',
        'gmshVersion': version,
        'nodes': int(len(node_tags)),
        'tets': int(len(tet_tags)),
        'triangles': int(triangles),
        'volumes': len(volumes),
        'volumeFill': 'tetrahedra' if tet_tags else 'surface only',
        'quality': quality,
        'lc': lc,
        'length': L,
        'meshFile': os.path.basename(path),
        'meshBytes': os.path.getsize(path),
    }


def _count_tets(gmsh):
    types, tags, _ = gmsh.model.mesh.getElements(3)
    return sum(len(t) for kind, t in zip(types, tags) if kind == 4)


def main():
    job = load()
    refinement = float(job.get('refinement', 1.0))
    factor = 1.0 / max(0.5, min(2.0, refinement))
    try:
        stats = build_and_mesh(job['design'], factor, include_fins=True)
        stats['finsIncluded'] = True
    except Exception as with_fins:  # noqa: BLE001 - the fin union can be invalid
        # A fin root that self-intersects leaves the OCC solid unmешаble; the body
        # of revolution is then meshed on its own and the omission is recorded.
        stats = build_and_mesh(job['design'], factor, include_fins=False)
        stats['finsIncluded'] = False
        stats['finUnionError'] = str(with_fins)[-400:]
    save(stats)


try:
    main()
except Exception:  # noqa: BLE001
    save({'error': traceback.format_exc()[-1800:]})
    sys.exit(1)
