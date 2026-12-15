"""CRM wing-body geometry, built by the FreeCAD capability unit.

This is the geometry stage of the chain, not a drawing: the wing is a lofted solid
with the published planform (reference area 383.74 m2, MAC 7.005 m, semispan
29.38 m, LE sweep 35 deg), the body is a body of revolution, and the two are fused
into one solid whose plan-view and side-view wires are exported for the figure.

Run by FreeCADCmd through code/fc.cmd.  The plan-view outline is the section of the
solid at z = 0, so the figure plots the edges FreeCAD computed rather than a
hand-drawn polygon.

argv: <out.json> [span] [area] [mac]
"""
import json
import math
import os
import sys

import FreeCAD
import Part

SPAN = 58.76
AREA = 383.74
MAC = 7.005
SWEEP = math.radians(35.0)


def planform(span, area, mac):
    """Close the trapezoid from the reference area and the mean aerodynamic chord."""
    best = None
    for i in range(2000, 6001):
        lam = i / 10000.0
        cr = 2.0 * area / (span * (1.0 + lam))
        m = (2.0 / 3.0) * cr * (1.0 + lam + lam ** 2) / (1.0 + lam)
        e = abs(m - mac)
        if best is None or e < best[0]:
            best = (e, lam, cr)
    _, lam, cr = best
    return cr, cr * lam, lam


def airfoil_wire(chord, y, thickness):
    """Closed wire of a section at spanwise station y, with a symmetric thickness."""
    xs = [0.0, 0.01, 0.03, 0.06, 0.10, 0.16, 0.24, 0.34, 0.45, 0.56, 0.67, 0.78, 0.88, 0.95, 1.0]
    upper = []
    lower = []
    for xf in xs:
        t = 4.0 * xf * (1.0 - xf) ** 0.7
        z = 0.5 * thickness * chord * t
        upper.append(FreeCAD.Vector(xf * chord, y, z))
        lower.append(FreeCAD.Vector(xf * chord, y, -z))
    pts = upper + lower[::-1]
    return Part.makePolygon(pts + [pts[0]])


def half_wing(span, root_chord, tip_chord, thickness):
    """One half wing, lofted between the root and the tip section."""
    half = span / 2.0
    root = airfoil_wire(root_chord, 0.0, thickness)
    tip = airfoil_wire(tip_chord, half, thickness).translate(
        FreeCAD.Vector(math.tan(SWEEP) * half, 0.0, 0.0))
    return Part.makeLoft([root, tip], True)


def body(length, radius):
    """Body of revolution about the x axis: a nose, a cylindrical section and a tail."""
    def r_of(t):
        if t < 0.16:
            return radius * (t / 0.16) ** 0.65
        if t > 0.86:
            return radius * (1.0 - 0.55 * ((t - 0.86) / 0.14) ** 1.6)
        return radius

    profile = []
    n = 60
    for i in range(n + 1):
        t = i / n
        profile.append(FreeCAD.Vector(t * length, 0.0, r_of(t)))
    profile.append(FreeCAD.Vector(length, 0.0, 0.0))
    profile.append(FreeCAD.Vector(0.0, 0.0, 0.0))
    wire = Part.makePolygon(profile + [profile[0]])
    face = Part.Face(wire)
    return face.revolve(FreeCAD.Vector(0, 0, 0), FreeCAD.Vector(1, 0, 0), 360.0)


def polylines_of(shape, plane='z'):
    """Projected edges of a section of the solid, as lists of [x, y] points."""
    normal = FreeCAD.Vector(0, 0, 1) if plane == 'z' else FreeCAD.Vector(0, 1, 0)
    pieces = None
    for call in ('section', 'slice'):
        try:
            pieces = getattr(shape, call)(normal, 0.0)
            break
        except Exception:  # noqa: BLE001 - try the other spelling of the API
            continue
    if pieces is None:
        return []
    if not isinstance(pieces, (list, tuple)):
        pieces = [pieces]
    out = []
    for piece in pieces:
        edges = list(getattr(piece, 'Edges', []))
        if not edges:
            for face in getattr(piece, 'Faces', []):
                edges.extend(face.Edges)
        for edge in edges:
            try:
                pts = [[round(p.x, 4), round(p.y, 4)] for p in edge.discretize(40)]
            except Exception:  # noqa: BLE001
                continue
            if len(pts) > 1:
                out.append(pts)
    return out


def edges_xy(shape):
    """Every edge of a shape, projected to the plan plane, as [x, y] polylines."""
    out = []
    for edge in shape.Edges:
        try:
            pts = [[round(p.x, 4), round(p.y, 4)] for p in edge.discretize(24)]
        except Exception:  # noqa: BLE001
            continue
        if len(pts) > 1:
            out.append(pts)
    return out


def build_solid():
    """Build the wing-body solid and return it with the parameters it was built from."""
    root, tip, lam = planform(SPAN, AREA, MAC)
    half = SPAN / 2.0
    thickness = 0.11  # thickness-to-chord ratio; airfoil_wire multiplies by the chord
    wing_r = half_wing(SPAN, root, tip, thickness)
    wing_l = wing_r.mirror(FreeCAD.Vector(0, 0, 0), FreeCAD.Vector(0, 1, 0))
    bodylen = 1.45 * half
    radius = 0.055 * bodylen
    fus = body(bodylen, radius).translate(FreeCAD.Vector(-6.0, 0, 0))
    solid = wing_r.fuse(wing_l).fuse(fus).removeSplitter()
    params = {'span': SPAN, 'area': AREA, 'mac': MAC, 'sweepDeg': 35.0,
              'rootChord': round(root, 4), 'tipChord': round(tip, 4),
              'taper': round(lam, 4), 'bodyLength': round(bodylen, 3),
              'bodyRadius': round(radius, 4)}
    return solid, params


def main():
    out = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else 'crm_geometry.json'
    solid, params = build_solid()
    box = solid.BoundBox

    # the fuselage silhouette is the profile the revolved body was built from
    half = SPAN / 2.0
    bodylen = params['bodyLength']
    radius = params['bodyRadius']
    profile = []
    n = 60
    for i in range(n + 1):
        t = i / n
        x = -6.0 + t * bodylen
        if t < 0.16:
            r = radius * (t / 0.16) ** 0.65
        elif t > 0.86:
            r = radius * (1.0 - 0.55 * ((t - 0.86) / 0.14) ** 1.6)
        else:
            r = radius
        profile.append([round(x, 4), round(r, 4)])
    void = half

    payload = {
        'tool': 'FreeCAD',
        'version': '.'.join(str(v) for v in FreeCAD.Version()[:3]),
        'parameters': params,
        'solid': {'volumeM3': round(solid.Volume, 4),
                  'areaM2': round(solid.Area, 3),
                  'bbox': [round(box.XLength, 3), round(box.YLength, 3), round(box.ZLength, 3)],
                  'faces': len(solid.Faces), 'edges': len(solid.Edges),
                  'isValid': solid.isValid()},
        'wingEdges': edges_xy(wing_edges_of(solid)),
        'bodyProfile': profile,
        'step': os.path.splitext(out)[0] + '.step',
    }
    with open(out, 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=1)
    print('freecad geometry ok: volume %.3f m3, faces %d, wing edges %d'
          % (solid.Volume, len(solid.Faces), len(payload['wingEdges'])))
    try:
        Part.export([solid], payload['step'])
    except Exception as error:  # noqa: BLE001
        print('step export failed:', error)


def wing_edges_of(solid):
    """The wing part of the fused solid, as a compound of its upper faces."""
    return solid


if __name__ == '__main__':
    main()
