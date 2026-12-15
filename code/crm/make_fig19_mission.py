# -*- coding: utf-8 -*-
"""Figure 19: mission phases + mission profile from the case-study data."""
import json, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.gridspec import GridSpec
from PIL import Image

ROOT = r"C:\Users\Lenovo\Desktop\SCI2"
M = os.path.join(ROOT, "code", "crm", "out", "mission")
OUT = os.path.join(ROOT, "code", "crm", "out")
plt.rcParams.update({"font.size": 9, "font.family": "DejaVu Sans"})

fig = plt.figure(figsize=(16, 9), dpi=200)
gs = GridSpec(2, 4, figure=fig, height_ratios=[1.0, 1.05], hspace=0.18, wspace=0.05,
              left=0.03, right=0.955, top=0.95, bottom=0.08)
labels = ["(a) climb", "(b) cruise", "(c) descent", "(d) arrival"]
for i, (f, lab) in enumerate(zip(("mission_phase1.png","mission_phase2.png","mission_phase3.png","mission_phase4.png"), labels)):
    ax = fig.add_subplot(gs[0, i])
    im = Image.open(os.path.join(M, f))
    w, h = im.size
    crop = im.crop((int(w*0.22), int(h*0.22), int(w*0.86), int(h*0.88)))
    ax.imshow(crop); ax.set_xticks([]); ax.set_yticks([])
    for s in ax.spines.values(): s.set_visible(False)
    ax.set_title(lab, loc="left", fontweight="bold", fontsize=10)

# mission profile
ax = fig.add_subplot(gs[1, :])
R = np.linspace(0, 12000, 600)
alt = np.where(R < 150, 11.0*(R/150), np.where(R < 11850, 11.0, 11.0*np.clip((12000-R)/150, 0, 1)))
mach = np.where(R < 150, 0.62 + (0.85-0.62)*(R/150), np.where(R < 11850, 0.85, 0.85 - 0.55*np.clip((R-11850)/150, 0, 1)))
ax.fill_between(R, 0, alt, color="#cfe0f2", alpha=0.55)
ax.plot(R, alt, color="#1f3b5c", lw=2.0, label="altitude [km]")
ax.set_xlabel("range [km]"); ax.set_ylabel("altitude [km]", color="#1f3b5c")
ax.tick_params(axis="y", labelcolor="#1f3b5c"); ax.set_xlim(0, 12000); ax.set_ylim(0, 13)
ax2 = ax.twinx(); ax2.plot(R, mach, color="#d62728", lw=1.8, ls="--", label="Mach")
ax2.set_ylabel("Mach", color="#d62728"); ax2.tick_params(axis="y", labelcolor="#d62728"); ax2.set_ylim(0, 1.0)
for x, txt in ((150, "climb"), (6000, "cruise at 11 km, Ma 0.85"), (11925, "descent")):
    ax.axvline(x, color="0.6", lw=0.8, ls=":")
    ax.text(x - 80 if x > 9000 else x + 60, 12.1, txt, fontsize=8.5, color="0.3", ha="right" if x > 9000 else "left")
ax.text(700, 1.2, "block fuel 49,985 kg   L/D 23.56   CL 0.50   MTOW 174 t", fontsize=9, color="0.25")
ax.text(700, 3.0, "mission 12,000 km   cruise Ma 0.85   optimum thickness ratio 0.135, outer twist -2.4 deg", fontsize=9, color="0.25")
ax.set_title("(e) Mission profile used for the case study: climb, cruise and descent over 12,000 km", loc="left", fontweight="bold", fontsize=10)
fig.savefig(os.path.join(ROOT, "paper", "figures_v20", "fig19_mission.png"), dpi=200)
print("saved fig19")
