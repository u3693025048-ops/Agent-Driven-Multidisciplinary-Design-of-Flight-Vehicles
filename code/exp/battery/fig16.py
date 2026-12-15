# -*- coding: utf-8 -*-
"""Figure 16: success rates with Wilson 95 % intervals.

(a) main battery: 20 runs per arm (from runs/ and ../reflection_baseline/runs);
(b) aligned cross-model set: 12 runs per arm per model (from cross_model/).
Writes fig16.png next to this file.
"""
import glob, json, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))


def wilson(k, n, z=1.96):
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, c - h), min(1.0, c + h)


def load(pattern):
    out = []
    for f in glob.glob(pattern):
        if "summary" in os.path.basename(f):
            continue
        d = json.load(open(f, encoding="utf-8"))
        if isinstance(d, dict) and "arm" in d:
            out.append(d)
    return out


main = load(os.path.join(HERE, "runs", "*.json")) + \
       load(os.path.join(HERE, "..", "reflection_baseline", "runs", "*.json"))
cross_dirs = {"deepseek": "ds_t06", "qwen": "qwen_t06", "kimi": "kimi"}
cross = {m: load(os.path.join(HERE, "cross_model", d, "*.json")) for m, d in cross_dirs.items()}

plt.rcParams.update({"font.family": "serif", "font.size": 8.5, "axes.labelsize": 9,
                     "axes.titlesize": 9, "xtick.labelsize": 8, "ytick.labelsize": 8,
                     "legend.fontsize": 7.5, "axes.linewidth": 0.7})
fig, ax = plt.subplots(1, 2, figsize=(7.4, 3.05))

arms = ["free", "gate", "library", "lib+gate", "reflection"]
keys = ["free", "gate", "library", "full", "reflect"]
col = ["#3b3b3b", "#9aa6b2", "#7f9a76", "#1b3d6d", "#c47f3a"]
k = [sum(1 for r in main if r.get("arm") == key and r.get("success")) for key in keys]
x = np.arange(len(arms))
p = np.array(k) / 20.0
lo = np.array([wilson(kk, 20)[0] for kk in k]); hi = np.array([wilson(kk, 20)[1] for kk in k])
ax[0].bar(x, p, 0.62, color=col, edgecolor="black", linewidth=0.4)
ax[0].errorbar(x, p, yerr=[p - lo, hi - p], fmt="none", ecolor="black", elinewidth=0.8, capsize=2.4)
for xi, kk in zip(x, k):
    ax[0].text(xi, wilson(kk, 20)[1] + 0.035, "%d/20" % kk, ha="center", va="bottom", fontsize=7.5)
ax[0].set_xticks(x); ax[0].set_xticklabels(arms, rotation=18, ha="right")
ax[0].set_ylim(0, 1.16); ax[0].set_yticks([0, 0.25, 0.5, 0.75, 1.0]); ax[0].set_yticklabels(["0", "25", "50", "75", "100"])
ax[0].set_ylabel("success rate (%)")
ax[0].set_title("(a) main battery (20 runs per arm)")

models = ["deepseek", "qwen", "kimi"]
arms4 = ["free", "gate", "library", "full"]
lab4 = {"free": "free agent", "gate": "gate only", "library": "library only", "full": "library + gate"}
col4 = {"free": "#3b3b3b", "gate": "#9aa6b2", "library": "#7f9a76", "full": "#1b3d6d"}
xm = np.arange(len(models)); w = 0.19
for i, arm in enumerate(arms4):
    kk = [sum(1 for r in cross[m] if r.get("arm") == arm and r.get("success")) for m in models]
    y = np.array(kk) / 12.0
    lo = np.array([wilson(k2, 12)[0] for k2 in kk]); hi = np.array([wilson(k2, 12)[1] for k2 in kk])
    ax[1].bar(xm + (i - 1.5) * w, y, w, color=col4[arm], edgecolor="black", linewidth=0.4, label=lab4[arm])
    ax[1].errorbar(xm + (i - 1.5) * w, y, yerr=[y - lo, hi - y], fmt="none", ecolor="black",
                   elinewidth=0.7, capsize=1.8)
ax[1].set_xticks(xm); ax[1].set_xticklabels(models)
ax[1].set_ylim(0, 1.16); ax[1].set_yticks([0, 0.25, 0.5, 0.75, 1.0]); ax[1].set_yticklabels(["0", "25", "50", "75", "100"])
ax[1].set_title("(b) aligned cross-model set (12 runs per arm)")
h, l = ax[1].get_legend_handles_labels()
fig.legend(h, l, loc="lower center", ncol=4, frameon=False, bbox_to_anchor=(0.5, -0.02))
fig.tight_layout(rect=(0, 0.09, 1, 1))
out = os.path.join(HERE, "fig16.png")
fig.savefig(out, dpi=600, bbox_inches="tight", facecolor="white")
print("wrote", out)
