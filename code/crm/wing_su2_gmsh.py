# -*- coding: utf-8 -*-
"""CRM wing built natively in Gmsh (thruSections), fluid mesh + SU2 export."""
import json, math, os
import gmsh

OUT = os.path.join("code", "crm", "out")
S = 383.74; b = 58.76; taper = 0.30
cr = 2.0 * S / (b * (1.0 + taper)); ct = cr * taper
b2 = b / 2.0
sweep = math.radians(35.0)
twist_root = math.radians(2.5); twist_tip = math.radians(-1.2)

def naca_points(t=0.12, n=24):
    pts=[]
    for i in range(n+1):
        x=0.5*(1-math.cos(math.pi*i/n))
        yt=5*t*(0.2969*math.sqrt(x)-0.1260*x-0.3516*x**2+0.2843*x**3-0.1036*x**4)
        pts.append((x,yt))
    return [(x,y) for x,y in pts] + [(x,-y) for x,y in reversed(pts[1:-1])]

def section_tags(y, chord, twist, le_x):
    tags=[]
    tw=-twist
    for x,z in naca_points():
        xc=(x-0.25)*chord
        xr=xc*math.cos(tw)-z*chord*math.sin(tw)
        zr=xc*math.sin(tw)+z*chord*math.cos(tw)
        tags.append(gmsh.model.occ.addPoint(le_x+0.25*chord+xr, y, zr))
    return tags

gmsh.initialize(); gmsh.option.setNumber("General.Terminal", 0)
gmsh.model.add("wing")
tags0 = section_tags(0.0, cr, twist_root, 0.0)
tags1 = section_tags(b2, ct, twist_tip, b2*math.tan(sweep))
def section_loop(tags):
    lines = [gmsh.model.occ.addLine(tags[i], tags[i + 1]) for i in range(len(tags) - 1)]
    lines.append(gmsh.model.occ.addLine(tags[-1], tags[0]))
    return gmsh.model.occ.addCurveLoop(lines)
wire0 = section_loop(tags0)
wire1 = section_loop(tags1)
gmsh.model.occ.synchronize()
loft = gmsh.model.occ.addThruSections([wire0, wire1], makeSolid=True, makeRuled=True)
gmsh.model.occ.synchronize()
if isinstance(loft, int):
    loft_tags = [(3, loft)]
elif loft and isinstance(loft[0], int):
    loft_tags = [(3, t) for t in loft]
else:
    loft_tags = list(loft)
print("loft tags", loft_tags)
box = gmsh.model.occ.addBox(-20.0, 0.0, -20.0, 62.0, 42.0, 40.0)
gmsh.model.occ.synchronize()
gmsh.model.occ.fragment([(3, box)], loft_tags); gmsh.model.occ.synchronize()
fluid=None
for d,t in gmsh.model.getEntities(3):
    bb=gmsh.model.occ.getBoundingBox(d,t)
    if bb[3]-bb[0]>50: fluid=(d,t)
for d,t in gmsh.model.getEntities(3):
    if (d,t)!=fluid: gmsh.model.occ.remove([(d,t)],True)
gmsh.model.occ.synchronize()
wall=[]; sym=[]; far=[]
for d,t in gmsh.model.getEntities(2):
    xs,ys,zs,xe,ye,ze=gmsh.model.occ.getBoundingBox(d,t)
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
print("nodes", len(gmsh.model.mesh.getNodes()[0]), "tets", len(gmsh.model.mesh.getElementsByType(4)[1]))
gmsh.write(os.path.join(OUT, "wing_gmsh.su2"))
gmsh.finalize()
print("done")
