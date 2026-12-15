# -*- coding: utf-8 -*-
"""Flat-plate wing control case: same Gmsh/SU2 pipeline, simple geometry."""
import json, os
import gmsh
OUT = os.path.join("code", "crm", "out")
gmsh.initialize(); gmsh.option.setNumber("General.Terminal", 0)
gmsh.model.add("plate")
wing = gmsh.model.occ.addBox(0.0, 0.0, -0.12, 10.0, 29.38, 0.24)
box = gmsh.model.occ.addBox(-20.0, 0.0, -20.0, 62.0, 42.0, 40.0)
gmsh.model.occ.synchronize()
gmsh.model.occ.fragment([(3, box)], [(3, wing)]); gmsh.model.occ.synchronize()
fluid = None
for d, t in gmsh.model.getEntities(3):
    bb = gmsh.model.occ.getBoundingBox(d, t)
    if bb[3]-bb[0] > 50: fluid = (d, t)
for d, t in gmsh.model.getEntities(3):
    if (d, t) != fluid: gmsh.model.occ.remove([(d, t)], True)
gmsh.model.occ.synchronize()
wall, sym, far = [], [], []
for d, t in gmsh.model.getEntities(2):
    xs, ys, zs, xe, ye, ze = gmsh.model.occ.getBoundingBox(d, t)
    tol=1e-3; near=lambda v,u: abs(v-u)<tol
    if near(ys,0) and near(ye,0): sym.append(t)
    elif (near(xs,-20) and near(xe,-20)) or (near(xs,42) and near(xe,42)) or (near(zs,-20) and near(ze,-20)) or (near(zs,20) and near(ze,20)) or (near(ys,42) and near(ye,42)): far.append(t)
    else: wall.append(t)
print("wall",len(wall),"sym",len(sym),"far",len(far))
gmsh.model.addPhysicalGroup(2, wall, name="wing")
gmsh.model.addPhysicalGroup(2, sym, name="symmetry")
gmsh.model.addPhysicalGroup(2, far, name="farfield")
gmsh.model.addPhysicalGroup(3, [fluid[1]], name="fluid")
gmsh.option.setNumber("Mesh.MeshSizeMin", 0.6)
gmsh.option.setNumber("Mesh.MeshSizeMax", 8.0)
gmsh.option.setNumber("Mesh.Algorithm3D", 10)
gmsh.model.mesh.generate(3)
nodes = gmsh.model.mesh.getNodes()[0]
tets = len(gmsh.model.mesh.getElementsByType(4)[1])
print("nodes", len(nodes), "tets", tets)
gmsh.write(os.path.join(OUT, "plate.su2"))
gmsh.finalize()
