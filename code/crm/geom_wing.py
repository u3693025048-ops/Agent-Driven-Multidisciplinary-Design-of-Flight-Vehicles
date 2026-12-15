# -*- coding: utf-8 -*-
"""CRM wing geometry: swept tapered wing, NACA 0012 sections, FreeCAD solid."""
import math, os, sys, json
import FreeCAD as App
import Part

WORK = sys.argv[1] if len(sys.argv) > 1 else "."
S = 383.74; b = 58.76; taper = 0.30
cr = 2.0 * S / (b * (1.0 + taper)); ct = cr * taper
b2 = b / 2.0
sweep = math.radians(35.0)
twist_root = math.radians(2.5); twist_tip = math.radians(-1.2)

def naca_points(t=0.12, n=24):
    pts = []
    for i in range(n + 1):
        x = 0.5 * (1.0 - math.cos(math.pi * i / n))
        yt = 5.0 * t * (0.2969 * math.sqrt(x) - 0.1260 * x - 0.3516 * x**2 + 0.2843 * x**3 - 0.1036 * x**4)
        pts.append((x, yt))
    up = [(x, y) for x, y in pts]
    lo = [(x, -y) for x, y in reversed(pts[1:-1])]
    return up + lo

def section_wire(y, chord, twist, le_x):
    pts = []
    for x, z in naca_points():
        xc = (x - 0.25) * chord
        # rotate about the quarter chord in the x-z plane
        tw = -twist  # positive input twist raises the leading edge
        xr = xc * math.cos(tw) - z * chord * math.sin(tw)
        zr = xc * math.sin(tw) + z * chord * math.cos(tw)
        pts.append(App.Vector(le_x + 0.25 * chord + xr, y, zr))
    pts.append(pts[0])
    return Part.makePolygon(pts)

le_tip = b2 * math.tan(sweep)
w_root = section_wire(0.0, cr, twist_root, 0.0)
w_tip = section_wire(b2, ct, twist_tip, le_tip)
loft = Part.makeLoft([w_root, w_tip], True, True)
loft = loft.removeSplitter() if hasattr(loft, "removeSplitter") else loft
solid = Part.makeSolid(loft) if hasattr(Part, "makeSolid") else loft
shape = loft
os.makedirs(WORK, exist_ok=True)
step = os.path.join(WORK, "crm_wing.step")
shape.exportStep(step)
res = {
    "Sref": S, "span": b, "rootChord": cr, "tipChord": ct,
    "sweepDeg": 35.0, "twistRootDeg": 2.5, "twistTipDeg": -1.2,
    "volumeM3": shape.Volume, "areaM2": shape.Area,
    "bbox": [shape.BoundBox.XLength, shape.BoundBox.YLength, shape.BoundBox.ZLength],
    "valid": shape.isValid(), "step": step,
}
with open(os.path.join(WORK, "geometry.json"), "w", encoding="utf-8") as fh:
    json.dump(res, fh, indent=2)
print(json.dumps(res))
