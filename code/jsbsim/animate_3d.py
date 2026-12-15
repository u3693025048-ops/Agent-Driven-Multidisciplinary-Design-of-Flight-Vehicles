"""AIM-7 真几何 3D 飞行动画（matplotlib 3D + STL 网格）。

用 sparrow 里的整机 STL 按 JSBSim 记录的姿态沿弹道运动，生成 chase-cam 动画。
弹体在 50 km 尺度下不可见，故按固定倍数放大（图中已标注）。
"""
import csv
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib import animation
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

HERE = os.path.dirname(os.path.abspath(__file__))
STL = r"C:\Users\Lenovo\Desktop\SCI2\code\sparrow\aim7_sparrow.stl"
CSV = os.path.join(HERE, "flight_log.csv")
OUT_GIF = os.path.join(HERE, "aim7_3d_flight.gif")
OUT_PNG = os.path.join(HERE, "fig_3d_flight_snapshot.png")

MISSILE_LEN = 3.660
CG_X = 2.284
SCALE = 220.0          # 视觉放大倍数
VIEW_KM = 7.0          # 相机视窗半宽
N_FRAMES = 110


def read_stl(path):
    with open(path, "rb") as fh:
        fh.read(80)
        n = np.frombuffer(fh.read(4), dtype=np.uint32)[0]
        data = np.frombuffer(fh.read(n * 50), dtype=np.uint8)
    rec = data.reshape(n, 50)
    tri = rec[:, 12:48].copy().view(np.float32).reshape(n, 3, 3)
    return tri.astype(np.float64)


def decimate(tri, target=1400):
    if len(tri) <= target:
        return tri
    idx = np.linspace(0, len(tri) - 1, target).astype(int)
    return tri[idx]


def main():
    tri = read_stl(STL)
    print("STL triangles:", len(tri))
    tri = decimate(tri)
    # STL 单位为 mm -> m，再以质心为旋转中心、缩放到显示尺度
    tri = tri * 0.001
    tri = (tri - np.array([CG_X, 0.0, 0.0])) * SCALE
    # 弹轴 +x 为前，场景 x 为射程、z 为高度；先绕 y 求俯仰

    rows = list(csv.DictReader(open(CSV, encoding="utf-8")))
    d = {k: np.array([float(r[k]) for r in rows]) for k in rows[0]}
    idx = np.linspace(0, len(d["t"]) - 1, N_FRAMES).astype(int)

    x = d["north_m"] / 1000.0
    h = d["h_m"] / 1000.0

    fig = plt.figure(figsize=(12, 7.5), facecolor="#0b1020")
    ax = fig.add_subplot(111, projection="3d", facecolor="#0b1020")
    ax.set_axis_off()

    # 地面网格
    gx = np.arange(0, 60, 5.0)
    gy = np.arange(-12, 12.1, 4.0)
    for gxv in gx:
        ax.plot([gxv, gxv], [gy[0], gy[-1]], [0, 0], color="#1b3a5c", lw=1.0)
    for gyv in gy:
        ax.plot([gx[0], gx[-1]], [gyv, gyv], [0, 0], color="#1b3a5c", lw=1.0)

    polys = Poly3DCollection(tri, facecolor="#c9d4e0", edgecolor="#7a8899",
                             linewidth=0.15, shade=False)
    ax.add_collection3d(polys)

    trail, = ax.plot([], [], [], color="#ffb347", lw=2.5)
    txt = fig.text(0.02, 0.94, "", color="w", fontsize=16, family="monospace")
    fig.text(0.02, 0.03,
             "missile geometry displayed at x%.0f scale" % SCALE,
             color="#8fb3d9", fontsize=11)

    light = np.array([0.4, -0.6, 0.7])
    light = light / np.linalg.norm(light)

    def body_to_scene(th):
        c, s = np.cos(th), np.sin(th)
        # 绕 y 轴（俯仰）：x' = x cos + z sin
        Ry = np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]])
        return Ry

    def update(k):
        i = idx[k]
        th = np.radians(d["theta_deg"][i])
        R = body_to_scene(th)
        v = tri @ R.T
        v[:, 0] += x[i]
        v[:, 2] += h[i]
        polys.set_verts(v)

        # 简易平行光着色
        n = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
        nn = np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
        lam = np.clip((n / nn) @ light, 0.15, 1.0)
        base = np.array([0.82, 0.86, 0.92])
        cols = np.clip(base[None, :] * (0.45 + 0.55 * lam)[:, None], 0, 1)
        polys.set_facecolor(np.c_[cols, np.full(len(cols), 0.98)])

        trail.set_data(x[:i + 1], np.zeros(i + 1))
        trail.set_3d_properties(h[:i + 1])

        ax.set_xlim(x[i] - VIEW_KM, x[i] + VIEW_KM)
        ax.set_ylim(-VIEW_KM, VIEW_KM)
        ax.set_zlim(max(h[i] - VIEW_KM, -0.5), h[i] + VIEW_KM)
        ax.view_init(elev=12, azim=-72)
        txt.set_text("t = %5.1f s    Ma = %.2f    h = %5.2f km"
                     % (d["t"][i], d["mach"][i], h[i]))
        return polys, trail, txt

    # 先渲染一帧存单张
    update(40)
    fig.savefig(OUT_PNG, dpi=150, facecolor=fig.get_facecolor())

    anim = animation.FuncAnimation(fig, update, frames=N_FRAMES,
                                   interval=60, blit=False)
    anim.save(OUT_GIF, writer=animation.PillowWriter(fps=18), dpi=80)
    print("saved", OUT_GIF)
    print("saved", OUT_PNG)


if __name__ == "__main__":
    main()
