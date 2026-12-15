"""Probe the TechDraw headless projection API: signatures and a one-shape attempt."""
import inspect

import FreeCAD
import Part
import TechDraw

for name in ('viewPartAsSvg', 'projectToSVG', 'exportSVGEdges', 'writeDXFView'):
    fn = getattr(TechDraw, name, None)
    if fn is None:
        print(name, '-> missing')
        continue
    try:
        print(name, '->', (fn.__doc__ or '').strip().split('\n')[0][:300])
    except Exception as error:  # noqa: BLE001
        print(name, '-> doc unavailable:', error)

box = Part.makeBox(10, 4, 2)
for attempt in (
    ('viewPartAsSvg(box, path)', lambda: TechDraw.viewPartAsSvg(box, 'C:/Users/Lenovo/Desktop/SCI2/code/exp/out/crm/probe1.svg')),
    ('projectToSVG(box, dir)', lambda: TechDraw.projectToSVG(box, FreeCAD.Vector(0, 0, 1))),
):
    try:
        out = attempt[1]()
        kind = type(out).__name__ if out is not None else 'None'
        text = out if isinstance(out, str) else ''
        print(attempt[0], '-> ok,', kind, (text[:120].replace('\n', ' ') if text else ''))
    except Exception as error:  # noqa: BLE001
        print(attempt[0], '-> failed:', str(error)[:200])

print('svg exists:', __import__('os').path.exists('C:/Users/Lenovo/Desktop/SCI2/code/exp/out/crm/probe1.svg'))
