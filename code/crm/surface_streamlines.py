# -*- coding: utf-8 -*-
"""Trace dense skin-friction streamlines on the wing surface from SU2 surface data."""
import json, os
import numpy as np
from scipy.spatial import cKDTree

WT = os.path.join("code", "crm", "out", "windtunnel")
surf = np.load(os.path.join("code", "crm", "out", "flow_viz", "surface_flow.npz"))
P = surf["points"].astype(np.float64)
U = surf["Velocity"].astype(np.float64)
Conn = surf["connectivity"].reshape(-1).astype(np.int64)
Offs = surf["offsets"].reshape(-1).astype(np.int64)
# triangles
tris = []
start = 0
for o in Offs:
    ids = Conn[start:o]; start = o
    for k in range(1, len(ids)-1):
        tris.append((ids[0], ids[k], ids[k+1]))
tris = np.array(tris)
# vertex normals
N = np.zeros_like(P)
for a,b,c in tris:
    n = np.cross(P[b]-P[a], P[c]-P[a])
    N[a] += n; N[b] += n; N[c] += n
ln = np.linalg.norm(N, axis=1); ln[ln < 1e-12] = 1.0
N /= ln[:, None]
tree = cKDTree(P)

def tangent(idx):
    v = U[idx]
    n = N[idx]
    vt = v - np.dot(v, n) * n
    return vt, n

def trace(seed_idx, steps=260, dt=0.12):
    ids = [seed_idx]
    p = P[seed_idx].copy()
    vs = []
    for _ in range(steps):
        d, i = tree.query(p)
        if d > 0.6:
            break
        vt, n = tangent(i)
        s = np.linalg.norm(vt)
        if s < 3.0:
            break
        vs.append(float(s))
        p = p + vt / s * dt + n * 0.01
        ids.append(i)
    if len(vs) < 8:
        return None
    pts = [P[i] + N[i] * 0.04 for i in ids]
    return {"points": [[float(q[0]), float(q[1]), float(q[2])] for q in pts], "speed": vs}

# seeds distributed over upper and lower surface
order = np.argsort(P[:,0])
seeds = []
for zsign in (1, -1):
    cand = [i for i in order if P[i,2] * zsign > 0.01 and 1.0 < P[i,0] < 21.0 and 1.0 < abs(P[i,1]) < 28.0]
    if not cand:
        cand = [i for i in order if 1.0 < P[i,0] < 21.0 and 1.0 < abs(P[i,1]) < 28.0]
    step = max(1, len(cand)//220)
    seeds += cand[::step][:220]
lines = []
for s in seeds:
    r = trace(int(s))
    if r:
        lines.append(r)
print("surface streamlines", len(lines), "pts", sum(len(l["points"]) for l in lines))
json.dump(lines, open(os.path.join(WT, "surface_streamlines.json"), "w", encoding="utf-8"))
