# -*- coding: utf-8 -*-
"""CRM wing as an explicit 8-vertex polyhedron, then fluid mesh + SU2 export."""
import math, os
import gmsh
OUT=os.path.join("code","crm","out")
S=383.74; b=58.76; taper=0.30
cr=2.0*S/(b*(1.0+taper)); ct=cr*taper; b2=b/2.0
sweep=math.radians(35.0)
x1=b2*math.tan(sweep)
tr=0.60; tt=0.18
gmsh.initialize(); gmsh.option.setNumber("General.Terminal",0); gmsh.model.add("polywing")
occ=gmsh.model.occ
P=[[0.0,0.0,-tr/2],[cr,0.0,-tr/2],[cr,0.0,tr/2],[0.0,0.0,tr/2],
   [x1,b2,-tt/2],[x1+ct,b2,-tt/2],[x1+ct,b2,tt/2],[x1,b2,tt/2]]
tags=[occ.addPoint(*p) for p in P]
def edge(a,b):
    key=(min(a,b),max(a,b))
    if key not in edges:
        edges[key]=occ.addLine(tags[a],tags[b])
    return edges[key]
edges={}
def face(a,b,c,d):
    loop=occ.addCurveLoop([edge(a,b),edge(b,c),edge(c,d),edge(d,a)])
    return occ.addPlaneSurface([loop])
faces=[face(0,3,2,1), face(4,5,6,7), face(0,1,5,4), face(3,7,6,2), face(0,4,7,3), face(1,2,6,5)]
occ.synchronize()
shell=occ.addSurfaceLoop(faces, sewing=True)
vol=occ.addVolume([shell])
occ.synchronize()
bb=occ.getBoundingBox(3,vol)
print("wing volume bbox",[round(v,3) for v in bb])
box=occ.addBox(-20,0,-20,62,42,40); occ.synchronize()
occ.fragment([(3,box)],[(3,vol)]); occ.synchronize()
fluid=None
for d,t in gmsh.model.getEntities(3):
    bb=occ.getBoundingBox(d,t)
    if bb[3]-bb[0]>50: fluid=(d,t)
for d,t in gmsh.model.getEntities(3):
    if (d,t)!=fluid: occ.remove([(d,t)],True)
occ.synchronize()
wall=[]; sym=[]; far=[]
for d,t in gmsh.model.getEntities(2):
    xs,ys,zs,xe,ye,ze=occ.getBoundingBox(d,t)
    tol=1e-3; near=lambda v,u: abs(v-u)<tol
    if near(ys,0) and near(ye,0): sym.append(t)
    elif (near(xs,-20) and near(xe,-20)) or (near(xs,42) and near(xe,42)) or (near(zs,-20) and near(ze,-20)) or (near(zs,20) and near(ze,20)) or (near(ys,42) and near(ye,42)): far.append(t)
    else: wall.append(t)
print("wall",len(wall),"sym",len(sym),"far",len(far))
for name,ts in (("wing",wall),("symmetry",sym),("farfield",far)): gmsh.model.addPhysicalGroup(2,ts,name=name)
gmsh.model.addPhysicalGroup(3,[fluid[1]],name="fluid")
field = gmsh.model.mesh.field
f1 = field.add("Distance"); field.setNumbers(f1, "SurfacesList", wall); field.setNumber(f1, "Sampling", 300)
f2 = field.add("Threshold"); field.setNumber(f2, "InField", f1)
field.setNumber(f2, "SizeMin", 0.15); field.setNumber(f2, "SizeMax", 6.0)
field.setNumber(f2, "DistMin", 0.05); field.setNumber(f2, "DistMax", 4.0)
field.setAsBackgroundMesh(f2)
gmsh.option.setNumber("Mesh.MeshSizeExtendFromBoundary", 0)
gmsh.option.setNumber("Mesh.MeshSizeFromPoints", 0)
gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 0); gmsh.option.setNumber("Mesh.Algorithm3D",10)
gmsh.model.mesh.generate(3)
print("nodes",len(gmsh.model.mesh.getNodes()[0]),"tets",len(gmsh.model.mesh.getElementsByType(4)[1]))
gmsh.write(os.path.join(OUT,"wing_poly_fine.su2"))
gmsh.finalize()
print("done")
