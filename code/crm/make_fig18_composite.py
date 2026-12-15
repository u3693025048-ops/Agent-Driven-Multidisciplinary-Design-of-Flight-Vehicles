# -*- coding: utf-8 -*-
"""Composite Figure 18: flow viz + planform + CL/CD + Cp map."""
import json, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.gridspec import GridSpec
from matplotlib.patches import Polygon, FancyArrowPatch
from PIL import Image

ROOT = r"C:\Users\Lenovo\Desktop\SCI2"
OUT = os.path.join(ROOT, "code", "crm", "out")
FLOW = os.path.join(OUT, "debug_flowviz3.png")
GEO = json.load(open(os.path.join(OUT, "geometry.json"), encoding="utf-8"))
SW = json.load(open(os.path.join(OUT, "sweep_poly.json"), encoding="utf-8"))
SURF = np.load(os.path.join(OUT, "flow_viz", "surface_flow.npz"))
P = SURF["points"]; CP = SURF["Pressure_Coefficient"].reshape(-1)

alphas = sorted(float(k) for k in SW)
cl = [SW[str(a)]["CL"] for a in alphas]
cd = [SW[str(a)]["CD"] for a in alphas]
alphas.append(8.0); cl.append(0.2553); cd.append(0.0399)

cr = GEO["rootChord"]; ct = GEO["tipChord"]; span = GEO["span"]; b2 = span/2.0
sweep = np.radians(GEO["sweepDeg"]); x1 = b2*np.tan(sweep)

plt.rcParams.update({"font.size": 9, "axes.titlesize": 10, "axes.labelsize": 9,
                     "xtick.labelsize": 8, "ytick.labelsize": 8, "font.family": "DejaVu Sans"})
fig = plt.figure(figsize=(16, 9), dpi=220)
gs = GridSpec(2, 2, figure=fig, wspace=0.16, hspace=0.25, left=0.045, right=0.925, top=0.94, bottom=0.07)

# (a) flow visualisation
ax = fig.add_subplot(gs[0, 0])
ax.imshow(Image.open(FLOW)); ax.axis("off")
ax.set_title("(a) Flow visualization, Ma 0.85, $\\alpha=8^\\circ$", loc="left", fontweight="bold")

# (b) planform: half wing filled, full span dashed
ax = fig.add_subplot(gs[0, 1])
top = [(0, 0), (cr, 0), (x1+ct, b2), (x1, b2)]
bot = [(0, 0), (cr, 0), (x1+ct, -b2), (x1, -b2)]
ax.add_patch(Polygon(bot, closed=True, facecolor="none", edgecolor="#9db7cf", lw=1.0, ls="--"))
ax.add_patch(Polygon(top, closed=True, facecolor="#dce7f2", edgecolor="#1f3b5c", lw=1.2))
ax.set_aspect("equal"); ax.set_xlabel("x [m]"); ax.set_ylabel("y [m]")
ax.set_xlim(-8, 30); ax.set_ylim(-38, 44)
ax.annotate("", xy=(-5.5, -b2), xytext=(-5.5, b2), arrowprops=dict(arrowstyle="<->", color="0.4"))
ax.text(-7.5, 0, f"span {span:.2f} m", rotation=90, va="center", color="0.35", fontsize=8)
ax.annotate("", xy=(0, -3.0), xytext=(cr, -3.0), arrowprops=dict(arrowstyle="<->", color="0.4"))
ax.text(cr/2, -6.5, f"root chord {cr:.2f} m", ha="center", fontsize=8, color="0.35")
ax.annotate("", xy=(x1, b2+2.5), xytext=(x1+ct, b2+2.5), arrowprops=dict(arrowstyle="<->", color="0.4"))
ax.text(x1+ct/2, b2+5.0, f"tip chord {ct:.2f} m", ha="center", fontsize=8, color="0.35")
ax.text(11, -30, "$\\Lambda=35^\\circ$\ntwist +2.5$^\\circ$ / -1.2$^\\circ$", fontsize=8, color="0.3")
ax.text(11, -36, f"$S_{{ref}}$ = {GEO['Sref']:.2f} m$^2$", fontsize=8, color="0.3")
axi = ax.inset_axes([0.02, 0.03, 0.26, 0.16])
xx = np.linspace(0, 1, 120); t = 0.12
yt = 5*t*(0.2969*np.sqrt(xx)-0.1260*xx-0.3516*xx**2+0.2843*xx**3-0.1036*xx**4)
axi.fill_between(xx, yt, -yt, color="#7fa8c9", alpha=0.9)
axi.set_xticks([]); axi.set_yticks([]); axi.set_title("NACA 0012", fontsize=7, pad=1); axi.set_aspect("equal")
ax.set_title("(b) CRM wing planform and section", loc="left", fontweight="bold")

# (c) CL / CD vs alpha
ax = fig.add_subplot(gs[1, 0])
ax.plot(alphas, cl, "o-", color="#1f77b4", lw=1.6, ms=4, label="CL (half model, full $S_{ref}$)")
ax.axhline(0.2553, color="#1f77b4", lw=0.6, ls=":")
ax.annotate("CL=0.255 half model\n(0.51 full wing)", xy=(8, 0.2553), xytext=(2.2, 0.24),
            fontsize=7.5, color="#1f77b4", arrowprops=dict(arrowstyle="->", lw=0.7, color="#1f77b4"))
ax.set_xlabel("incidence $\\alpha$ [deg]"); ax.set_ylabel("$C_L$", color="#1f77b4")
ax.tick_params(axis="y", labelcolor="#1f77b4")
ax.set_xlim(-0.5, 8.5)
ax2 = ax.twinx()
ax2.plot(alphas, cd, "s--", color="#d62728", lw=1.5, ms=3.5, label="CD (Euler)")
ax2.set_ylabel("$C_D$", color="#d62728"); ax2.tick_params(axis="y", labelcolor="#d62728")
ax2.set_ylim(0, 0.045)
ax.set_title("(c) SU2 lift and drag vs incidence", loc="left", fontweight="bold")

# (d) Cp map upper surface
ax = fig.add_subplot(gs[1, 1])
mask = P[:, 2] > 0.0
x = P[mask, 0]; y = P[mask, 1]; cp = CP[mask]
tcf = ax.tricontourf(x, y, cp, levels=36, cmap="coolwarm", vmin=-1.2, vmax=1.2)
cb = fig.colorbar(tcf, ax=ax, fraction=0.04, pad=0.02); cb.set_label("$C_p$", labelpad=4)
ax.set_aspect("equal"); ax.set_xlabel("x [m]"); ax.set_ylabel("y [m]")
ax.set_title("(d) $C_p$ on the upper wing surface", loc="left", fontweight="bold")

fig.savefig(os.path.join(ROOT, "paper", "figures_v20", "fig18_wing_composite.png"), dpi=220)
print("composite saved")
