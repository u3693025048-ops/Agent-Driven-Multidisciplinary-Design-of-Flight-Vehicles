"""AIM-7 弹道的 3D 立体视图（含地面投影与高度垂线）。"""
import csv
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(HERE, "flight_log.csv")
OUT = os.path.join(HERE, "fig_trajectory_3d.png")

F_T, F_L, F_K = 26, 21, 17


def main():
    rows = list(csv.DictReader(open(CSV, encoding="utf-8")))
    d = {k: np.array([float(r[k]) for r in rows]) for k in rows[0]}
    x = d["north_m"] / 1000.0
    y = d["east_m"] / 1000.0
    h = d["h_m"] / 1000.0
    mach = d["mach"]

    fig = plt.figure(figsize=(14, 9))
    ax = fig.add_subplot(111, projection="3d")

    # 地面网格
    gx = np.linspace(0, x[-1], 6)
    gy = np.linspace(-12, 12, 5)
    GX, GY = np.meshgrid(gx, gy)
    ax.plot_wireframe(GX, GY, np.zeros_like(GX), color="0.75", lw=0.6,
                      zorder=1)

    # 地面投影
    ax.plot(x, y, np.zeros_like(x), "--", color="0.45", lw=1.6)
    # 高度垂线
    for i in range(0, len(x), max(1, len(x) // 22)):
        ax.plot([x[i], x[i]], [y[i], y[i]], [0, h[i]], color="0.65",
                lw=0.8, zorder=2)
    # 弹道
    ax.plot(x, y, h, "-", color="0.25", lw=2.0)
    sc = ax.scatter(x, y, h, c=mach, cmap="plasma", s=26, zorder=5)

    # 关键点
    i_ap = int(np.argmax(h))
    for idx, txt, c in [(0, "Launch", "#1f4e9c"),
                        (i_ap, "Apogee", "r"),
                        (len(x) - 1, "Impact", "darkred")]:
        ax.scatter([x[idx]], [y[idx]], [h[idx]], s=200, color=c,
                   edgecolor="white", lw=1.5, zorder=6)
        ax.text(x[idx], y[idx], h[idx] + 1.6, txt, fontsize=F_L, color=c)

    cb = fig.colorbar(sc, ax=ax, pad=0.10, shrink=0.7)
    cb.set_label("Mach number", fontsize=F_L)
    cb.ax.tick_params(labelsize=F_K)

    ax.set_xlabel("North  (km)", fontsize=F_L, labelpad=14)
    ax.set_ylabel("East  (km)", fontsize=F_L, labelpad=14)
    ax.set_zlabel("Altitude  (km)", fontsize=F_L, labelpad=10)
    ax.set_title("AIM-7 ballistic trajectory in 3-D", fontsize=F_T, pad=18)
    ax.set_box_aspect((2.4, 1.0, 1.0))
    ax.view_init(elev=20, azim=-58)
    ax.tick_params(labelsize=F_K)
    fig.tight_layout()
    fig.savefig(OUT, dpi=200, facecolor="white")
    print("saved", OUT)


if __name__ == "__main__":
    main()
