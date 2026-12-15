# -*- coding: utf-8 -*-
"""Parse SU2 VTU (raw appended) into numpy arrays and compute Cp/velocity."""
import struct, numpy as np, xml.etree.ElementTree as ET, json, os

def parse_vtu(path):
    raw = open(path, 'rb').read()
    text = raw.decode('latin-1')
    root = ET.fromstring(text.split('<AppendedData')[0] + '</VTKFile>')
    piece = root.find('.//Piece')
    npts = int(piece.get('NumberOfPoints')); ncells = int(piece.get('NumberOfCells'))
    base = raw.find(b'<AppendedData encoding="raw">')
    base = raw.find(b'_', base) + 1
    arrays = {}
    for da in root.iter('DataArray'):
        name = da.get('Name') or 'points'
        off = int(da.get('offset')); typ = da.get('type'); nc = int(da.get('NumberOfComponents') or 1)
        pos = base + off
        nbytes = struct.unpack('<Q', raw[pos:pos+8])[0]
        payload = raw[pos+8:pos+8+nbytes]
        dt = {'Float32': np.float32, 'Float64': np.float64, 'Int32': np.int32, 'Int64': np.int64, 'UInt8': np.uint8}[typ]
        arr = np.frombuffer(payload, dtype=dt).reshape(-1, nc)
        arrays[name if name != '' else 'points'] = arr
    return arrays

for f in ('flow.vtu', 'surface_flow.vtu'):
    p = os.path.join('code', 'crm', 'out', 'flow_viz', f)
    a = parse_vtu(p)
    print(f, {k: v.shape for k, v in a.items()})
    np.savez(os.path.join('code', 'crm', 'out', 'flow_viz', f.replace('.vtu', '.npz')), **a)
