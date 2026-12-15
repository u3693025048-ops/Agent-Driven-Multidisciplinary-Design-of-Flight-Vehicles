"""Render the CRM wing-body from FreeCAD to a PNG, without a GUI and without matplotlib.

Route: the solid is built by the geometry capability unit; `TechDraw.projectToSVG`
computes the hidden-line-removed plan projection inside FreeCAD; the fragment's own
coordinate range is measured from its path data and the viewBox is set to it; and
PySide6's QSvgRenderer rasterises the result. Nothing here draws the shape: the
lines are FreeCAD's projection of the FreeCAD solid.

Run with freecadcmd through code/_run.py: argv[1] = output png, argv[2] = width px.
"""
import os
import re
import sys

os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')

import FreeCAD
import TechDraw
from PySide6.QtCore import QByteArray, QRectF
from PySide6.QtGui import QColor, QFont, QGuiApplication, QImage, QPainter, QPen
from PySide6.QtSvg import QSvgRenderer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from crm_freecad import build_solid  # noqa: E402

OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else 'crm_plan.png'
if OUT.endswith('.py'):
    OUT = os.path.join(os.path.dirname(OUT), 'crm_plan.png')
TARGET_PX = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else 3200

# Qt needs a GUI application object for fonts and painters; the offscreen platform
# keeps it headless. FreeCAD may already own a QCoreApplication, in which case the
# existing instance is reused.
APP = QGuiApplication.instance()
if APP is None:
    try:
        APP = QGuiApplication(['crm-render'])
    except Exception as error:  # noqa: BLE001
        print('QGuiApplication unavailable, annotations will be skipped:', error)
        APP = None

NUMBER = re.compile(r'-?\d+(?:\.\d+)?')
PATH_DATA = re.compile(r'd="([^"]+)"')


def svg_fragment(shape, direction, stroke=0.06):
    """FreeCAD's hidden-line-removed projection of the shape, as an SVG fragment.

    The stroke width is set in the drawing's own millimetre units: the default of
    one unit would render as a band tens of pixels wide at this scale.
    """
    fragment = TechDraw.projectToSVG(
        shape, FreeCAD.Vector(*direction), 'NoHiddenLines', 0.02)
    for old in ('stroke-width="1.0"', 'stroke-width="1"', 'stroke-width="2.0"'):
        fragment = fragment.replace(old, 'stroke-width="%s"' % stroke)
    return fragment


def fragment_bounds(fragment):
    """Bounding box of the projected geometry, read from the path data."""
    xs = []
    ys = []
    for data in PATH_DATA.findall(fragment):
        values = [float(v) for v in NUMBER.findall(data)]
        xs.extend(values[0::2])
        ys.extend(values[1::2])
    if not xs or not ys:
        raise SystemExit('the projection returned no path data')
    return min(xs), max(xs), min(ys), max(ys)


def document(fragment, bbox, pad_frac=0.03):
    x0, x1, y0, y1 = bbox
    w = x1 - x0
    h = y1 - y0
    pad = pad_frac * max(w, h)
    # FreeCAD is y-up and SVG is y-down, so the group is flipped and the viewBox
    # covers the flipped range
    vb = f'{x0 - pad} {-y1 - pad} {w + 2 * pad} {h + 2 * pad}'
    return ('<?xml version="1.0" encoding="UTF-8"?>'
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" '
            f'width="{(w + 2 * pad):.1f}mm" height="{(h + 2 * pad):.1f}mm">'
            '<g transform="scale(1,-1)" stroke-linecap="round" stroke-linejoin="round">'
            f'{fragment}</g></svg>'), w, h


def rasterise(svg_text, aspect, path):
    renderer = QSvgRenderer(QByteArray(svg_text.encode('utf-8')))
    if not renderer.isValid():
        raise SystemExit('QSvgRenderer rejected the SVG')
    width_px = TARGET_PX
    height_px = max(1, int(width_px * aspect))
    img = QImage(width_px, height_px, QImage.Format_ARGB32)
    img.fill(QColor(255, 255, 255))
    painter = QPainter(img)
    painter.setRenderHint(QPainter.Antialiasing, True)
    renderer.render(painter, QRectF(0, 0, width_px, height_px))
    painter.end()
    return img


def annotate(img, params, x1, y1):
    """Dimension text placed in the empty corner of the drawing."""
    painter = QPainter(img)
    painter.setRenderHint(QPainter.Antialiasing, True)
    f = QFont('Arial', max(11, img.width() // 95))
    f.setBold(True)
    painter.setFont(f)
    painter.setPen(QPen(QColor(25, 25, 25)))
    lines = [
        f"span {params['span']:.2f} m   semispan {params['span'] / 2:.2f} m",
        f"reference area {params['area']:.2f} m²   MAC {params['mac']:.3f} m",
        f"LE sweep {params['sweepDeg']:.0f}°   taper {params['taper']:.3f}",
        f"root chord {params['rootChord']:.2f} m   tip chord {params['tipChord']:.2f} m",
    ]
    line_h = painter.fontMetrics().height() + 8
    left = int(img.width() * 0.04)
    top = int(img.height() * 0.06)
    for i, text in enumerate(lines):
        painter.drawText(left, top + i * line_h, text)
    painter.end()
    void = x1, y1


def main():
    solid, params = build_solid()
    box = solid.BoundBox
    fragment = svg_fragment(solid, (0, 0, 1))
    bbox = fragment_bounds(fragment)
    svg, w, h = document(fragment, bbox)
    base = os.path.splitext(OUT)[0]
    with open(base + '_plan.svg', 'w', encoding='utf-8') as f:
        f.write(svg)
    side_frag = svg_fragment(solid, (0, 1, 0))
    side_svg, _, _ = document(side_frag, fragment_bounds(side_frag))
    with open(base + '_side.svg', 'w', encoding='utf-8') as f:
        f.write(side_svg)

    img = rasterise(svg, h / w, OUT)
    # dimension text is added by the figure composer (Qt offscreen has no font database)
    if not img.save(OUT, 'PNG'):
        raise SystemExit('could not write the PNG')
    print('rendered %s (%dx%d px) from the FreeCAD projection' % (OUT, img.width(), img.height()))
    print('solid: bbox %.2f x %.2f x %.2f m, faces %d, edges %d'
          % (box.XLength, box.YLength, box.ZLength, len(solid.Faces), len(solid.Edges)))


main()
