# -*- coding: utf-8 -*-
"""Redraw Figure 15: four arms plus the Reflexion-style prompt-memory baseline.

Reads the raw runs in ../battery/runs and ./runs, aggregates per arm and scenario, and
writes fig15.png next to this file. Run from the release root or from this folder.
"""
import glob, json, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = [os.path.join(HERE, "..", "battery", "runs"), os.path.join(HERE, "runs")]
SC = ["S1", "S3", "M1", "S4"]
ARMS = ["free", "gate", "library", "full", "reflect"]
LABEL = {"free": "free agent", "gate": "gate only", "library": "library only",
         "full": "library + gate", "reflect": "reflection"}
COL = {"free": "#3b3b3b", "gate": "#9aa6b2", "library": "#7f9a76", "full": "#1b3d6d",
       "reflect": "#c47f3a"}

rows = []
for d in RUNS:
    for f in glob.glob(os.path.join(d, "*.json")):
        if os.path.basename(f) == "summary.json":
            continue
        r = json.load(open(f, encoding="utf-8"))
        if "stats" in r and "tokens" in r:
            rows.append(r)

S = {}
for arm in ARMS:
    for sc in SC:
        xs = [r for r in rows if r.get("arm") == arm and r.get("scenario") == sc]
        if not xs:
            continue
        ex = [r["stats"]["executions"] for r in xs]
        rf = [r["stats"]["refusals"] for r in xs]
        tk = [(r["tokens"]["prompt"] + r["tokens"]["completion"]) for r in xs]
        wl = [r["wall_s"] for r in xs]
        S[f"{arm}-{sc}"] = {
            "exec_mean": float(np.mean(ex)), "exec_sd": float(np.std(ex, ddof=1)) if len(ex) > 1 else 0.0,
            "ref_mean": float(np.mean(rf)), "ref_sd": float(np.std(rf, ddof=1)) if len(rf) > 1 else 0.0,
            "tok_mean": float(np.mean(tk)), "tok_sd": float(np.std(tk, ddof=1)) if len(tk) > 1 else 0.0,
            "wall_mean": float(np.mean(wl)), "wall_sd": float(np.std(wl, ddof=1)) if len(wl) > 1 else 0.0,
        }

plt.rcParams.update({"font.family": "serif", "font.size": 8.5, "axes.labelsize": 9,
                     "axes.titlesize": 9, "xtick.labelsize": 8, "ytick.labelsize": 8,
                     "legend.fontsize": 7.5, "axes.linewidth": 0.7, "hatch.linewidth": 0.5})
fig, ax = plt.subplots(1, 3, figsize=(7.4, 2.75))
x = np.arange(len(SC)); w = 0.16
for i, arm in enumerate(ARMS):
    m = [S.get(f"{arm}-{s}", {}).get("exec_mean", 0) for s in SC]
    sd = [S.get(f"{arm}-{s}", {}).get("exec_sd", 0) for s in SC]
    ax[0].bar(x + (i - 2) * w, m, w, yerr=sd, capsize=1.8, color=COL[arm], edgecolor="black",
              linewidth=0.4, label=LABEL[arm], error_kw={"elinewidth": 0.7})
    mr = [S.get(f"{arm}-{s}", {}).get("ref_mean", 0) for s in SC]
    ax[1].bar(x + (i - 2) * w, mr, w, color=COL[arm], edgecolor="black", linewidth=0.4,
              hatch="//" if arm in ("gate", "full") else None, label=LABEL[arm])
ax[0].set_xticks(x); ax[0].set_xticklabels(SC); ax[0].set_ylim(0, 7.6)
ax[0].set_ylabel("executions per scenario"); ax[0].set_title("(a) repairs installed (mean, s.d.)")
ax[1].set_xticks(x); ax[1].set_xticklabels(SC)
ax[1].set_ylabel("refusals per scenario"); ax[1].set_title("(b) proposals refused by the gate")
tok = [np.mean([S.get(f"{a}-{s}", {}).get("tok_mean", 0) for s in SC]) for a in ARMS]
wall = [np.mean([S.get(f"{a}-{s}", {}).get("wall_mean", 0) for s in SC]) for a in ARMS]
ax[2].bar(np.arange(len(ARMS)) - 0.2, np.array(tok) / 1000.0, 0.4, color="#1b3d6d", edgecolor="black", linewidth=0.4)
ax2 = ax[2].twinx()
ax2.bar(np.arange(len(ARMS)) + 0.2, wall, 0.4, color="#a33", edgecolor="black", linewidth=0.4)
ax[2].set_xticks(np.arange(len(ARMS)))
ax[2].set_xticklabels(["free", "gate", "library", "lib+gate", "reflection"], rotation=22, ha="right", fontsize=7.5)
ax[2].set_ylabel("tokens (thousand)", color="#1b3d6d"); ax2.set_ylabel("wall clock (s)", color="#a33")
ax[2].set_title("(c) cost per run")
h, l = ax[0].get_legend_handles_labels()
fig.legend(h, l, loc="lower center", ncol=5, frameon=False, bbox_to_anchor=(0.5, -0.03))
fig.tight_layout(rect=(0, 0.05, 1, 1))
out = os.path.join(HERE, "fig15.png")
fig.savefig(out, dpi=600, bbox_inches="tight", facecolor="white")
print("wrote", out)
