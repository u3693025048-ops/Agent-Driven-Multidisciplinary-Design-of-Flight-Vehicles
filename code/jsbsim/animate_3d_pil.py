"""AIM-7 真几何飞行动画（透视投影 + z-buffer 光栅化）。

比画家算法稳：逐像素深度测试，无遮挡穿透问题。
用 sparrow/aim7_sparrow.stl 整机网格，按 JSBSim 记录的姿态沿弹道飞行。
"""
import csv
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
STL = r"C:\Users\Lenovo\Desktop\SCI2\code\sparrow\aim7_sparrow.stl"
CSV = os.path.join(HERE, "flight_log.csv")
OUT_GIF = os.path.join(HERE, "aim7_3d_flight.gif")
OUT_PNG = os.path.join(HERE, "fig_3d_flight_snapshot.png")

W, H = 900, 520
SCALE = 420.0
CG_X = 2.284
N_FRAMES = 80
FPS = 20

SKY_TOP = np.array([8, 20, 46], float)
SKY_HOR = np.array([132, 160, 194], float)
GRID = (78, 104, 90)
BASE = np.array([208, 216, 228], float)


def read_stl(path):
    with open(path, "rb") as fh:
        fh.read(80)
        n = np.frombuffer(fh.read(4), dtype=np.uint32)[0]
        data = np.frombuffer(fh.read(n * 50), dtype=np.uint8)
    rec = data.reshape(n, 50)
    return rec[:, 12:48].copy().view(np.float32).reshape(n, 3, 3).astype(np.float64)


def load_mesh(n_tri=0):
    tri = read_stl(STL)
    if n_tri:
        idx = np.linspace(0, len(tri) - 1, n_tri).astype(int)
        tri = tri[idx]
    tri = tri * 0.001
    return (tri - np.array([CG_X, 0.0, 0.0])) * SCALE * 0.001


def sky_array():
    t = (np.arange(H) / H)[:, None, None]
    return (SKY_TOP[None, None, :] * (1 - t) + SKY_HOR[None, None, :] * t).astype(np.uint8)


def render_mesh(img, zbuf, tris, cam, f, r, u, focal, light):
    P = tris.reshape(-1, 3) - cam
    zc = P @ f
    sx = W * 0.5 + focal * (P @ r) / np.maximum(zc, 1e-6)
    sy = H * 0.5 - focal * (P @ u) / np.maximum(zc, 1e-6)
    sx = sx.reshape(-1, 3)
    sy = sy.reshape(-1, 3)
    zc = zc.reshape(-1, 3)

    cent = tris.mean(axis=1)
    nrm = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    nn = np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12
    lam = np.abs((nrm / nn) @ light)
    shade = 0.35 + 0.65 * lam

    vis = (zc > 0.05).all(axis=1)
    inv = 1.0 / np.maximum(zc, 1e-6)

    for i in np.nonzero(vis)[0]:
        xs, ys, zs = sx[i], sy[i], zc[i]
        x0 = max(int(np.floor(xs.min())), 0)
        x1 = min(int(np.ceil(xs.max())), W - 1)
        y0 = max(int(np.floor(ys.min())), 0)
        y1 = min(int(np.ceil(ys.max())), H - 1)
        if x1 <= x0 or y1 <= y0:
            continue
        area = ((xs[1] - xs[0]) * (ys[2] - ys[0])
                - (xs[2] - xs[0]) * (ys[1] - ys[0]))
        if abs(area) < 1e-9:
            continue
        gx = np.arange(x0, x1 + 1) + 0.5
        gy = np.arange(y0, y1 + 1) + 0.5
        GX, GY = np.meshgrid(gx, gy)

        w0 = ((xs[1] - GX) * (ys[2] - GY) - (xs[2] - GX) * (ys[1] - GY)) / area
        w1 = ((xs[2] - GX) * (ys[0] - GY) - (xs[0] - GX) * (ys[2] - GY)) / area
        w2 = 1.0 - w0 - w1
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any():
            continue
        depth = w0 * inv[i, 0] + w1 * inv[i, 1] + w2 * inv[i, 2]
        sub_z = zbuf[y0:y1 + 1, x0:x1 + 1]
        m = inside & (depth > sub_z)
        if not m.any():
            continue
        fog = np.clip((cent[i][0] * 0 + 1.0) * 0 + (1.0 / depth[m] - 3.0) / 22.0,
                      0.0, 0.82)
        col = BASE[None, :] * shade[i] * (1 - fog)[:, None] + SKY_HOR[None, :] * fog[:, None]
        sub_img = img[y0:y1 + 1, x0:x1 + 1]
        sub_img[m] = np.clip(col, 0, 255).astype(np.uint8)
        sub_z[m] = depth[m]


def project_pts(pts, cam, f, r, u, focal):
    P = pts - cam
    zc = P @ f
    sx = W * 0.5 + focal * (P @ r) / np.maximum(zc, 1e-6)
    sy = H * 0.5 - focal * (P @ u) / np.maximum(zc, 1e-6)
    return sx, sy, zc


def main():
    mesh = load_mesh()
    rows = list(csv.DictReader(open(CSV, encoding="utf-8")))
    d = {k: np.array([float(r[k]) for r in rows]) for k in rows[0]}
    idx = np.linspace(0, len(d["t"]) - 1, N_FRAMES).astype(int)

    focal = W * 1.15
    light = np.array([0.35, -0.5, 0.78])
    light /= np.linalg.norm(light)
    sky = sky_array()

    try:
        font = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 22)
        font_s = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 15)
    except Exception:
        font = font_s = ImageFont.load_default()

    frames = []
    for k, i in enumerate(idx):
        x = d["north_m"][i] / 1000.0
        h = d["h_m"][i] / 1000.0
        th = math.radians(d["theta_deg"][i])
        gam = math.radians(d["gamma_deg"][i])

        c, s = math.cos(th), math.sin(th)
        Ry = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        V = (mesh @ Ry.T) + np.array([x, 0.0, h])

        fwd = np.array([math.cos(gam), 0.0, math.sin(gam)])
        cam = np.array([x, 0.0, h]) - fwd * 3.4 + np.array([0.0, 1.3, 0.9])
        f = np.array([x, 0.0, h]) - cam
        f /= np.linalg.norm(f)
        r = np.cross(f, np.array([0.0, 0.0, 1.0]))
        r /= np.linalg.norm(r)
        u = np.cross(r, f)

        img = np.repeat(sky, W, axis=1).copy()
        zbuf = np.zeros((H, W))

        # 地面网格（抛物线地平线以下）
        gmin = math.floor(max(x - 14, 0) / 5) * 5
        segs = []
        for gx in np.arange(gmin, x + 16, 5.0):
            segs.append((np.array([gx, -16.0, 0.0]), np.array([gx, 16.0, 0.0])))
        for gy in np.arange(-16.0, 16.1, 4.0):
            segs.append((np.array([max(x - 14.0, 0.0), gy, 0.0]),
                         np.array([x + 16.0, gy, 0.0])))
        pil = Image.fromarray(img)
        dr = ImageDraw.Draw(pil)
        for a, b in segs:
            sx, sy, zc = project_pts(np.array([a, b]), cam, f, r, u, focal)
            if (zc <= 0.05).any():
                continue
            dr.line([(sx[0], sy[0]), (sx[1], sy[1])], fill=GRID, width=1)

        # 尾迹（先画，随后由弹体遮挡）
        n0 = max(0, i - 900)
        trail = np.stack([d["north_m"][n0:i + 1] / 1000.0,
                          np.zeros(i + 1 - n0),
                          d["h_m"][n0:i + 1] / 1000.0], axis=1)
        if len(trail) > 1:
            sx, sy, zc = project_pts(trail, cam, f, r, u, focal)
            for j in range(len(sx) - 1):
                if zc[j] > 0.3 and zc[j + 1] > 0.3:
                    dr.line([(sx[j], sy[j]), (sx[j + 1], sy[j + 1])],
                            fill=(255, 176, 70), width=2)

        img = np.array(pil)
        render_mesh(img, zbuf, V, cam, f, r, u, focal, light)

        pil = Image.fromarray(img)
        dr = ImageDraw.Draw(pil)
        dr.text((16, 8), "t = %5.1f s    Ma = %.2f    h = %5.2f km"
                % (d["t"][i], d["mach"][i], h), font=font, fill=(232, 238, 246))
        dr.text((16, H - 30), "airframe geometry shown at x%.0f scale" % SCALE,
                font=font_s, fill=(150, 176, 206))
        dr.text((W - 165, 10), "JSBSim 6-DOF", font=font_s, fill=(120, 150, 190))

        frames.append(pil)
        if k == 40:
            pil.save(OUT_PNG)

    frames[0].save(OUT_GIF, save_all=True, append_images=frames[1:],
                   duration=int(1000 / FPS), loop=0, optimize=True)
    print("saved", OUT_GIF)
    print("saved", OUT_PNG)


if __name__ == "__main__":
    main()
