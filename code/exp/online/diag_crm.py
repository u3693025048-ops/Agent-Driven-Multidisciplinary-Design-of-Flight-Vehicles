"""Diagnose the two parts of the CRM solid: bounding boxes and volumes."""
import sys

import FreeCAD
import Part

sys.path.insert(0, 'C:/Users/Lenovo/Desktop/SCI2/code/exp/online')
import crm_freecad as g  # noqa: E402

root, tip, lam = g.planform(g.SPAN, g.AREA, g.MAC)
wing = g.half_wing(g.SPAN, root, tip, 0.11 * root)
bod = g.body(1.45 * g.SPAN / 2, 0.055 * 1.45 * g.SPAN / 2)

for name, shape in (('wing_r', wing), ('body', bod)):
    b = shape.BoundBox
    print('%-8s bbox %.2f x %.2f x %.2f  volume %.1f  faces %d  valid %s'
          % (name, b.XLength, b.YLength, b.ZLength, shape.Volume,
             len(shape.Faces), shape.isValid()))

# cross-section of the body at three stations
for x in (2.0, 15.0, 30.0):
    sec = bod.section(FreeCAD.Vector(1, 0, 0), x)
    b = sec.BoundBox
    print('body section at x=%.1f: %.2f x %.2f' % (x, b.YLength, b.ZLength))

print('root chord %.3f, tip chord %.3f, taper %.3f' % (root, tip, lam))
