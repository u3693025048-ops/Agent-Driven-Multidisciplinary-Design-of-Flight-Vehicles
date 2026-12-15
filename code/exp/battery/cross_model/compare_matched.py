# -*- coding: utf-8 -*-
"""Matched-protocol cross-model comparison: all three models at temperature 0.6, same driver, 3 reps.

Reads wI_kimi/runs (kimi, temp 0.6), wI_kimi/runs_ds_t06 and wI_kimi/runs_qwen_t06.
Writes cross_model_matched.json and cross_model_matched.txt.
"""
import glob
import json
import os

import numpy as np

ARMS = ["free", "gate", "library", "full"]
SC = ["S1", "S3", "M1", "S4"]
HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = [
    ("deepseek-v4.1-flash", os.path.join(HERE, "runs_ds_t06")),
    ("qwen3.8-flash", os.path.join(HERE, "runs_qwen_t06")),
    ("kimi-k3.1-pro", os.path.join(HERE, "runs")),
]


def load(runs_dir):
    rows = []
    for f in glob.glob(os.path.join(runs_dir, "*.json")):
        if os.path.basename(f) == "summary.json":
            continue
        try:
            d = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        if "stats" not in d:
            continue
        rows.append(d)
    return rows


def spearman(a, b):
    def rank(v):
        order = sorted(range(len(v)), key=lambda i: v[i])
        r = [0.0] * len(v)
        i = 0
        while i < len(order):
            j = i
            while j + 1 < len(order) and v[order[j + 1]] == v[order[i]]:
                j += 1
            avg = (i + j) / 2.0 + 1.0
            for k in range(i, j + 1):
                r[order[k]] = avg
            i = j + 1
        return r
    ra, rb = rank(a), rank(b)
    ma, mb = np.mean(ra), np.mean(rb)
    num = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    den = (sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb)) ** 0.5
    return num / den if den else float("nan")


def main():
    out = {}
    lines = []
    for name, runs_dir in MODELS:
        rows = load(runs_dir)
        m = {"runs": len(rows), "arms": {}}
        lines.append("== %s  (runs=%d) ==" % (name, len(rows)))
        lines.append("%-8s %4s %7s %6s %8s %8s %10s %8s" % ("arm", "n", "succ", "rate", "exec", "refus", "tokens", "wall_s"))
        for arm in ARMS:
            sel = [r for r in rows if r["arm"] == arm]
            if not sel:
                continue
            succ = sum(1 for r in sel if r.get("success"))
            ex = [r["stats"]["executions"] for r in sel]
            rf = [r["stats"]["refusals"] for r in sel]
            tk = [r["tokens"]["prompt"] + r["tokens"]["completion"] for r in sel]
            wl = [r["wall_s"] for r in sel]
            by_sc = {}
            for sc in SC:
                ss = [r for r in sel if r["scenario"] == sc]
                by_sc[sc] = {"n": len(ss), "succ": sum(1 for r in ss if r.get("success")),
                             "exec": float(np.mean([r["stats"]["executions"] for r in ss])) if ss else None}
            m["arms"][arm] = {
                "n": len(sel), "success": succ, "rate": succ / len(sel),
                "exec_mean": float(np.mean(ex)), "exec_sd": float(np.std(ex, ddof=1)) if len(ex) > 1 else 0.0,
                "ref_mean": float(np.mean(rf)), "ref_sd": float(np.std(rf, ddof=1)) if len(rf) > 1 else 0.0,
                "tok_mean": float(np.mean(tk)), "wall_mean": float(np.mean(wl)),
                "by_scenario": by_sc,
                "errors": sum(1 for r in sel if r.get("error")),
                "temperatures": sorted(set(r.get("temperature", "not-recorded") for r in sel)),
                "providers": sorted(set(r.get("provider", "kimi-batch") for r in sel)),
            }
            v = m["arms"][arm]
            lines.append("%-8s %4d %5d/%-2d %6.2f %8.2f %8.2f %10.0f %8.1f" % (
                arm, v["n"], v["success"], v["n"], v["rate"], v["exec_mean"], v["ref_mean"],
                v["tok_mean"], v["wall_mean"]))
        order = sorted(ARMS, key=lambda a: -m["arms"].get(a, {}).get("rate", -1))
        m["rank_by_rate"] = order
        lines.append("rank by success rate: " + " > ".join(order))
        lines.append("temperatures seen: " + json.dumps(
            {a: m["arms"][a]["temperatures"] for a in m["arms"]}))
        lines.append("")
        out[name] = m

    rates = {name: [out[name]["arms"][a]["rate"] for a in ARMS] for name, _ in MODELS}
    keys = [n for n, _ in MODELS]
    lines.append("pairwise Spearman rho (4-arm success rates):")
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            lines.append("  %-22s vs %-22s rho=%+.2f" % (keys[i], keys[j], spearman(rates[keys[i]], rates[keys[j]])))

    txt = "\n".join(lines)
    print(txt)
    json.dump(out, open(os.path.join(HERE, "cross_model_matched.json"), "w", encoding="utf-8"), indent=1)
    open(os.path.join(HERE, "cross_model_matched.txt"), "w", encoding="utf-8").write(txt)


if __name__ == "__main__":
    main()
