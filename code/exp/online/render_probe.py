"""Probe: can freecadcmd render a shape to a PNG without a GUI?

Two routes are tried, both with FreeCAD's own stack:
 1. pivy (Coin3D) offscreen renderer over a tessellation of the BRep;
 2. TechDraw page -> SVG -> QSvgRenderer -> QImage (PySide6).
The probe only reports what is available, so the figure script can pick a route.
"""
import os
import traceback

import FreeCAD
import Part

report = []

# route 1: pivy / Coin
try:
    from pivy import coin
    report.append('pivy: ok, coin %s' % getattr(coin, 'COIN_VERSION', '?'))
    try:
        renderer = coin.SoOffscreenRenderer(400, 300)
        report.append('SoOffscreenRenderer: constructed')
        root = coin.SoSeparator()
        cam = coin.SoPerspectiveCamera()
        root.addChild(cam)
        root.addChild(coin.SoDirectionalLight())
        cube = coin.SoCube()
        root.addChild(cube)
        cam.position.setValue(0, 0, 8)
        cam.pointAt(coin.SbVec3f(0, 0, 0))
        cam.viewAll(root)
        renderer.setSceneGraph(root)
        renderer.setBackgroundColor(coin.SbColor(1, 1, 1))
        img = renderer.render()
        report.append('render(): %s' % ('ok' if img is not None else 'None'))
        renderer.unref()
    except Exception as error:  # noqa: BLE001
        report.append('SoOffscreenRenderer failed: %s' % error)
except Exception as error:  # noqa: BLE001
    report.append('pivy unavailable: %s' % error)

# route 2: TechDraw
try:
    import TechDraw
    report.append('TechDraw: ok')
    report.append('TechDraw members: %s' % ', '.join(
        n for n in dir(TechDraw) if 'rite' in n or 'xport' in n or 'SVG' in n.upper())[:300])
except Exception as error:  # noqa: BLE001
    report.append('TechDraw unavailable: %s' % error)

# route 3: PySide6
try:
    from PySide6 import QtGui, QtSvg
    report.append('PySide6 QtSvg: ok')
except Exception as error:  # noqa: BLE001
    report.append('PySide6 QtSvg unavailable: %s' % error)

# route 4: Part tessellation (the data a renderer would consume)
try:
    box = Part.makeBox(10, 10, 10)
    verts, faces = box.tessellate(0.5)
    report.append('tessellate: %d vertices, %d triangles' % (len(verts), len(faces)))
except Exception as error:  # noqa: BLE001
    report.append('tessellate failed: %s' % error)

print('\n'.join(report))
