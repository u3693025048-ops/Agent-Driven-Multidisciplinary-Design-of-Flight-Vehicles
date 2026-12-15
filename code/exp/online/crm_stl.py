"""Export the CRM wing-body solid as STL for the Blender render.

Run with freecadcmd through code/_run.py: argv[1] = output stl.
"""
import os
import sys

import FreeCAD
import Mesh
import Part

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from crm_freecad import build_solid  # noqa: E402

OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else 'crm.stl'


def main():
    solid, params = build_solid()
    mesh = Mesh.Mesh()
    # a 0.05 m deflection keeps the wing leading edge smooth without a huge file
    mesh.addFacets(solid.tessellate(0.05))
    mesh.write(OUT)
    print('wrote %s: %d facets, bbox %.2f x %.2f x %.2f m, span %.2f m'
          % (OUT, len(mesh.Facets), solid.BoundBox.XLength, solid.BoundBox.YLength,
             solid.BoundBox.ZLength, params['span']))


main()
