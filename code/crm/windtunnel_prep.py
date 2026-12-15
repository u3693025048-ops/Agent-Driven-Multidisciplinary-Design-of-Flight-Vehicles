# -*- coding: utf-8 -*-
"""Prepare wind-tunnel visualisation data: wing surface PLY with Cp colours and streamlines."""
import json, os
import numpy as np
from scipy.spatial import cKDTree
import matplotlib.cm as cm

OUT = os.path.join("code", "crm", "out", "windtunnel")
os.makedirs(OUT, exist_ok=True)
surf = np.load(os.path.join("code", "crm", "out", "flow_viz", "surface_flow.npz"))
vol = np.load(os.path.join("code", "crm", "out", "flow_viz", "flow.npz"))

# ---- wing surface PLY with Cp-based vertex colours
pts = surf["points"].astype(np.float64)
conn = surf["connectivity"].reshape(-1).astype(np.int64)
offs = surf["offsets"].reshape(-1).astype(np.int64)
cp = surf["Pressure_Coefficient"].reshape(-1).astype(np.float64)
cmin, cmax = -1.8, 1.2
norm = np.clip((cp - cmin) / (cmax - cmin), 0.0, 1.0)
rgb = (cm.coolwarm(norm)[:, :3] * 255).astype(np.uint8)
tris = []
start = 0
for i, o in enumerate(offs):
    ids = conn[start:o]
    start = o
    for k in range(1, len(ids) - 1):
        tris.append((ids[0], ids[k], ids[k + 1]))
with open(os.path.join(OUT, "wing_cp.ply"), "w", encoding="ascii") as fh:
    fh.write("ply\nformat ascii 1.0\n")
    fh.write(f"element vertex {len(pts)}\n")
    fh.write("property float x\nproperty float y\nproperty float z\n")
    fh.write("property uchar red\nproperty uchar green\nproperty uchar blue\n")
    fh.write(f"element face {len(tris)}\nproperty list uchar int vertex_indices\nend_header\n")
    for p, c in zip(pts, rgb):
        fh.write(f"{p[0]:.5f} {p[1]:.5f} {p[2]:.5f} {c[0]} {c[1]} {c[2]}\n")
    for t in tris:
        fh.write(f"3 {t[0]} {t[1]} {t[2]}\n")
print("wing ply", len(pts), len(tris))

# ---- streamlines through the volume field (inverse-distance interpolation)
P = vol["points"].astype(np.float64)
U = vol["Velocity"].astype(np.float64)
tree = cKDTree(P)

def velocity(p):
    d, idx = tree.query(p, k=6)
    w = 1.0 / (d + 1e-6)
    w /= w.sum()
    return (U[idx] * w[:, None]).sum(axis=0)

def integrate(seed, dt=0.12, steps=420):
    pts = [np.array(seed, dtype=float)]
    spd = []
    p = np.array(seed, dtype=float)
    for _ in range(steps):
        v = velocity(p)
        s = np.linalg.norm(v)
        spd.append(float(s))
        if s < 1e-3:
            break
        k1 = v / s
        p2 = p + k1 * dt
        v2 = velocity(p2); s2 = np.linalg.norm(v2)
        if s2 < 1e-3:
            break
        p = p + 0.5 * (k1 + v2 / s2) * dt
        if p[0] > 26.0 or p[0] < -12.0 or abs(p[1]) > 34.0 or abs(p[2]) > 10.0:
            break
        pts.append(p.copy())
    return [[float(q[0]), float(q[1]), float(q[2])] for q in pts], spd

lines = []
for z in (0.35, 0.9, 1.6, 2.4):
    for y in (2.0, 5.5, 9.0, 12.5, 16.0, 19.5, 23.0, 26.5):
        pts, spd = integrate([-8.0, y, z])
        if len(pts) > 8:
            lines.append({"points": pts, "speed": spd})
print("streamlines", len(lines), "pts", sum(len(l["points"]) for l in lines))
json.dump(lines, open(os.path.join(OUT, "streamlines.json"), "w", encoding="utf-8"))
