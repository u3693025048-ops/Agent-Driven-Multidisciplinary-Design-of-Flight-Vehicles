# -*- coding: utf-8 -*-
import json
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

d = json.load(open(r"D:\Desktop\SCI2\_work\m7_out\cep_3.0.json", encoding="utf-8"))
h = d["history"]
steps = [x["step"] for x in h]
f = [x["f"] for x in h]
cep = [x["cep"] for x in h]
miss = [x["miss"] for x in h]
acc = [x["accepted"] for x in h]

fig, ax = plt.subplots(1, 2, figsize=(10.70, 4.60), dpi=200)
pts = ax[0].scatter(steps, f, c=["#1f77b4" if a else "#b0b0b0" for a in acc], s=32, zorder=3)
ax[0].plot(steps, f, color="#444444", lw=1.0, zorder=2)
ax[0].set_xlabel("outer step")
ax[0].set_ylabel("propellant mass J (kg)")
ax[0].set_title("(a) objective", loc="left", fontweight="bold")
ax[0].set_xlim(-0.6, 22.8)
ax[0].grid(alpha=0.25)
ax[1].plot(steps, miss, color="#2ca02c", label="miss distance")
ax[1].plot(steps, cep, color="#d62728", label="CEP")
ax[1].set_xlabel("outer step")
ax[1].set_ylabel("metres")
ax[1].set_title("(b) accuracy", loc="left", fontweight="bold")
ax[1].set_xlim(-0.6, 22.8)
ax[1].grid(alpha=0.25)
# legend for both panels below
from matplotlib.lines import Line2D
handles = [Line2D([0], [0], marker="o", color="w", markerfacecolor="#1f77b4", markersize=7, label="accepted"),
           Line2D([0], [0], marker="o", color="w", markerfacecolor="#b0b0b0", markersize=7, label="rejected"),
           Line2D([0], [0], color="#2ca02c", label="miss distance"),
           Line2D([0], [0], color="#d62728", label="CEP")]
fig.legend(handles=handles, loc="lower center", ncol=4, frameon=False, fontsize=10)
fig.tight_layout(rect=(0, 0.07, 1, 1))
fig.savefig(r"D:\Desktop\SCI2\_work\fig14_new.png", dpi=200)
print("saved", fig.get_size_inches())
