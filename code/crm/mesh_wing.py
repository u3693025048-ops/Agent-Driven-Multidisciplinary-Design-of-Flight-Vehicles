# -*- coding: utf-8 -*-
"""CRM wing fluid-domain mesh: Gmsh half model, SU2 export."""
import json, os, sys
import gmsh

STEP = os.path.join("code", "crm", "out", "crm_wing.step")
OUT = os.path.join("code", "crm", "out")
os.makedirs(OUT, exist_ok=True)

gmsh.initialize()
gmsh.option.setNumber("General.Terminal", 1)
gmsh.model.add("crm_wing")

# import the wing solid
gmsh.model.occ.importShapes(STEP)
gmsh.model.occ.synchronize()
wings = [d for d in gmsh.model.getEntities(3)]
assert len(wings) == 1, wings
wing = wings[0]

# far-field half box (y = 0 symmetry plane)
box = gmsh.model.occ.addBox(-20.0, 0.0, -20.0, 62.0, 42.0, 40.0)
gmsh.model.occ.synchronize()
frags, _ = gmsh.model.occ.fragment([(3, box)], [wing])
gmsh.model.occ.synchronize()

# keep the fluid volume: the one whose bbox is the box, not the wing
fluid = None
for dim, tag in gmsh.model.getEntities(3):
    bb = gmsh.model.occ.getBoundingBox(dim, tag)
    dx, dy, dz = bb[3]-bb[0], bb[4]-bb[1], bb[5]-bb[2]
    if dx > 50.0:
        fluid = (dim, tag)
assert fluid is not None
# remove the wing volume from the model so only fluid is meshed
for dim, tag in gmsh.model.getEntities(3):
    if (dim, tag) != fluid:
        gmsh.model.occ.remove([(dim, tag)], True)
gmsh.model.occ.synchronize()

# classify the fluid boundary surfaces
wall, sym, far = [], [], []
for dim, tag in gmsh.model.getEntities(2):
    bb = gmsh.model.occ.getBoundingBox(dim, tag)
    xs, ys, zs = bb[0], bb[1], bb[2]
    xe, ye, ze = bb[3], bb[4], bb[5]
    tol = 1e-3
    near = lambda v, t: abs(v - t) < tol
    planar_y0 = near(ys, 0.0) and near(ye, 0.0)
    planar_far = (near(xs, -20.0) and near(xe, -20.0)) or (near(xs, 42.0) and near(xe, 42.0)) \
        or (near(zs, -20.0) and near(ze, -20.0)) or (near(zs, 20.0) and near(ze, 20.0)) \
        or (near(ys, 42.0) and near(ye, 42.0))
    if planar_y0:
        sym.append(tag)                      # symmetry plane (box face + root cap)
    elif planar_far:
        far.append(tag)                      # outer box faces
    else:
        wall.append(tag)                     # wing surface

print("wall", len(wall), "sym", len(sym), "far", len(far))
gmsh.model.addPhysicalGroup(2, wall, name="wing")
gmsh.model.addPhysicalGroup(2, sym, name="symmetry")
gmsh.model.addPhysicalGroup(2, far, name="farfield")
gmsh.model.addPhysicalGroup(3, [fluid[1]], name="fluid")

# mesh sizes: distance/threshold field, fine near the wing and coarse far away
curves = gmsh.model.getBoundary([(2, t) for t in wall], oriented=False)
curve_tags = [abs(t) for dim, t in curves if dim == 1]
dist = gmsh.model.mesh.field.add("Distance")
gmsh.model.mesh.field.setNumbers(dist, "SurfacesList", wall)
gmsh.model.mesh.field.setNumber(dist, "Sampling", 200)
thr = gmsh.model.mesh.field.add("Threshold")
gmsh.model.mesh.field.setNumber(thr, "InField", dist)
gmsh.model.mesh.field.setNumber(thr, "SizeMin", 0.16)
gmsh.model.mesh.field.setNumber(thr, "SizeMax", 9.0)
gmsh.model.mesh.field.setNumber(thr, "DistMin", 0.06)
gmsh.model.mesh.field.setNumber(thr, "DistMax", 4.0)
gmsh.model.mesh.field.setAsBackgroundMesh(thr)
gmsh.option.setNumber("Mesh.MeshSizeExtendFromBoundary", 0)
gmsh.option.setNumber("Mesh.MeshSizeFromPoints", 0)
gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 0)
gmsh.option.setNumber("Mesh.ElementOrder", 1)
for alg in (10, 6, 1):
    gmsh.option.setNumber("Mesh.Algorithm3D", alg)
    gmsh.model.mesh.generate(3)
    n = len(gmsh.model.mesh.getElementsByType(4)[1])
    print("algorithm", alg, "tets", n)
    if n > 0:
        break

nodes = gmsh.model.mesh.getNodes()[0]
tets = len(gmsh.model.mesh.getElementsByType(4)[1])
wing_tris = 0
for t in wall:
    types, tags, _ = gmsh.model.mesh.getElements(2, t)
    for kind, tg in zip(types, tags):
        if kind == 2: wing_tris += len(tg)
print("nodes", len(nodes), "tets", tets, "wingTriangles", wing_tris)
gmsh.write(os.path.join(OUT, "crm_wing.msh"))
gmsh.write(os.path.join(OUT, "crm_wing.su2"))
gmsh.finalize()
with open(os.path.join(OUT, "mesh.json"), "w", encoding="utf-8") as fh:
    json.dump({"nodes": int(len(nodes)), "tets": int(tets), "wingTriangles": int(wing_tris), "wall": len(wall), "sym": len(sym), "far": len(far)}, fh, indent=2)
print("done")
