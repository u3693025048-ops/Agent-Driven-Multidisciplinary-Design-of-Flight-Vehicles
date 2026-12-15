"""AIM-7 弹道可视化：轨迹剖面、状态时间历程、3D 动画。"""
import csv
import json
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib import animation

HERE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(HERE, "flight_log.csv")
OUT_PROFILE = os.path.join(HERE, "fig_trajectory_profile.png")
OUT_HIST = os.path.join(HERE, "fig_flight_history.png")
OUT_3D = os.path.join(HERE, "fig_trajectory_3d.png")
OUT_GIF = os.path.join(HERE, "aim7_flight.gif")

F_T, F_L, F_K = 26, 21, 17


def load():
    rows = list(csv.DictReader(open(CSV, encoding="utf-8")))
    d = {k: np.array([float(r[k]) for r in rows]) for k in rows[0]}
    return d


def main():
    d = load()
    t = d["t"]
    x = d["north_m"] / 1000.0
    h = d["h_m"] / 1000.0
    mach = d["mach"]

    # ---------------- 图 1：纵向弹道剖面
    fig, ax = plt.subplots(figsize=(14, 7))
    pts = ax.scatter(x, h, c=mach, cmap="plasma", s=8, zorder=3)
    ax.plot(x, h, "-", color="0.6", lw=1.0, zorder=2)
    ax.axhline(0, color="0.3", lw=2)
    cb = fig.colorbar(pts, ax=ax, pad=0.02)
    cb.set_label("Mach number", fontsize=F_L)
    cb.ax.tick_params(labelsize=F_K)

    i_burn = int(np.argmin(np.abs(t - 9.5)))
    i_apogee = int(np.argmax(h))
    ax.plot(x[0], h[0], "o", ms=14, color="#1f4e9c", zorder=4)
    ax.annotate("Launch\n$h$=15 km, Ma 0.9", (x[0], h[0]),
                textcoords="offset points", xytext=(16, -34), fontsize=F_L)
    ax.plot(x[i_burn], h[i_burn], "s", ms=11, color="k", zorder=4)
    ax.annotate("Burnout", (x[i_burn], h[i_burn]),
                textcoords="offset points", xytext=(6, 12), fontsize=F_L)
    ax.plot(x[i_apogee], h[i_apogee], "^", ms=12, color="r", zorder=4)
    ax.annotate("Apogee %.1f km" % h[i_apogee], (x[i_apogee], h[i_apogee]),
                textcoords="offset points", xytext=(10, 8), fontsize=F_L)
    ax.plot(x[-1], h[-1], "X", ms=14, color="darkred", zorder=4)
    ax.annotate("Impact\nrange %.1f km" % x[-1], (x[-1], h[-1]),
                textcoords="offset points", xytext=(-30, 26), fontsize=F_L)
    ax.set_xlabel("Downrange distance  (km)", fontsize=F_L)
    ax.set_ylabel("Altitude  (km)", fontsize=F_L)
    ax.set_title("AIM-7 powered ballistic trajectory (JSBSim)", fontsize=F_T)
    ax.grid(alpha=0.3)
    ax.tick_params(labelsize=F_K)
    ax.set_ylim(-0.5, max(h) * 1.15)
    fig.tight_layout()
    fig.savefig(OUT_PROFILE, dpi=200, facecolor="white")
    print("saved", OUT_PROFILE)

    # ---------------- 图 2：时间历程
    fig2, axes = plt.subplots(2, 2, figsize=(15, 9), sharex=True)
    ax1, ax2 = axes[0]
    ax3, ax4 = axes[1]
    for a, y, ylab, col in [
            (ax1, h, "Altitude  (km)", "#1f4e9c"),
            (ax2, mach, "Mach number", "#c0392b"),
            (ax3, d["qbar_Pa"] / 1000.0, "Dynamic pressure  (kPa)", "#27ae60"),
            (ax4, d["alpha_deg"], "Angle of attack  (deg)", "#8e44ad")]:
        a.plot(t, y, "-", lw=3, color=col)
        a.set_ylabel(ylab, fontsize=F_L)
        a.grid(alpha=0.3)
        a.tick_params(labelsize=F_K)
        a.axvline(9.5, color="0.4", ls=":", lw=1.5)
    ax1.annotate("burnout", (9.5, h.max() * 0.6), fontsize=F_L, color="0.35")
    ax3.set_xlabel("Time  (s)", fontsize=F_L)
    ax4.set_xlabel("Time  (s)", fontsize=F_L)
    fig2.suptitle("AIM-7 flight state history", fontsize=F_T, y=0.98)
    fig2.tight_layout(rect=(0, 0, 1, 0.96))
    fig2.savefig(OUT_HIST, dpi=200, facecolor="white")
    print("saved", OUT_HIST)

    # ---------------- 图 3：3D 弹道
    fig3 = plt.figure(figsize=(13, 9))
    ax = fig3.add_subplot(111, projection="3d")
    ax.plot(x, d["east_m"] / 1000.0, h, color="#1f4e9c", lw=3)
    ax.scatter(x[::40], (d["east_m"] / 1000.0)[::40], h[::40],
               c=mach[::40], cmap="plasma", s=35, zorder=5)
    ax.plot([0, x[-1]], [0, 0], [0, 0], color="0.4", lw=1.5, ls="--")
    ax.set_xlabel("North  (km)", fontsize=F_L, labelpad=12)
    ax.set_ylabel("East  (km)", fontsize=F_L, labelpad=12)
    ax.set_zlabel("Altitude  (km)", fontsize=F_L, labelpad=12)
    ax.set_title("AIM-7 trajectory in 3-D", fontsize=F_T)
    ax.tick_params(labelsize=F_K)
    ax.view_init(elev=18, azim=-62)
    fig3.tight_layout()
    fig3.savefig(OUT_3D, dpi=200, facecolor="white")
    print("saved", OUT_3D)

    # ---------------- 动画
    step = 25
    idx = list(range(0, len(t), step))
    fig4 = plt.figure(figsize=(12, 7))
    axa = fig4.add_subplot(111)
    axa.set_xlim(0, x[-1] * 1.05)
    axa.set_ylim(-0.5, max(h) * 1.12)
    axa.set_xlabel("Downrange distance  (km)", fontsize=F_L)
    axa.set_ylabel("Altitude  (km)", fontsize=F_L)
    axa.grid(alpha=0.3)
    axa.tick_params(labelsize=F_K)
    axa.axhline(0, color="0.3", lw=2)
    line, = axa.plot([], [], "-", color="#1f4e9c", lw=2.5)
    dot, = axa.plot([], [], "o", ms=14, color="r", zorder=5)
    txt = axa.text(0.02, 0.94, "", transform=axa.transAxes, fontsize=F_L,
                   va="top", family="monospace")
    axa.set_title("AIM-7 powered ballistic flight", fontsize=F_T)

    def update(k):
        i = idx[k]
        line.set_data(x[:i + 1], h[:i + 1])
        dot.set_data([x[i]], [h[i]])
        txt.set_text("t = %5.1f s    Ma = %.2f\nh = %5.2f km   q = %5.1f kPa"
                     % (t[i], mach[i], h[i], d["qbar_Pa"][i] / 1000.0))
        return line, dot, txt

    anim = animation.FuncAnimation(fig4, update, frames=len(idx),
                                   interval=40, blit=False)
    anim.save(OUT_GIF, writer=animation.PillowWriter(fps=20), dpi=80)
    print("saved", OUT_GIF)


if __name__ == "__main__":
    main()
