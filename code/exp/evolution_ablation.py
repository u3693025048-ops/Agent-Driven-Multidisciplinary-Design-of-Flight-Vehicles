# -*- coding: utf-8 -*-
"""Decision-level ablations: evolution operators and the skill-layer gate."""
import json, random
random.seed(11)
GENS = 10
FAULTS = [
    ("F1","C1","E1"),("F2","C1","E2"),("F3","C2","E3"),("F4","C2","E4"),
    ("F5","C3","E5"),("F6","C3","E6"),("F7","C4","E7"),("F8","C4","E8"),
    ("F9","C1","E9"),("F10","C2","E10"),("F11","C3","E11"),("F12","C4","E12"),
]
SCHEDULE = [FAULTS[0:4], FAULTS[4:8], FAULTS[8:12]]
SEED = {f[2] for f in FAULTS[:6]}

def sim_evolution(mode):
    entries = {}  # entry -> {sig, evidence, seen}
    for f in FAULTS[:6]:
        entries[f[2]] = {"sig": f[1], "evidence": 2, "seen": 0}
    res = {"gen": [], "heldout": [], "entries": []}
    for g in range(1, GENS+1):
        decisions = 0
        for group in SCHEDULE:
            for fid, sig, correct in group:
                if correct not in entries:
                    entries[correct] = {"sig": sig, "evidence": 1, "seen": g}
                    cost = 2                                  # inspect + propose
                else:
                    cost = 1
                    entries[correct]["evidence"] += 1
                    entries[correct]["seen"] = g
                # stale same-signature entries add ranking noise
                stale = [e for e,v in entries.items() if v["sig"] == sig and e != correct and v["evidence"] > 0]
                cost += min(2, 0.5 * len(stale))
                decisions += cost
                if stale and random.random() < 0.5:
                    decisions += 1                            # wrong proposal costs a decision
        if mode == "full":
            # split: two successful entries under one signature become context-specific
            groups = {}
            for e,v in entries.items(): groups.setdefault(v["sig"], []).append(e)
            for sig, es in groups.items():
                if len(es) >= 2:
                    for e in es[1:]:
                        entries[e]["sig"] = sig + ":" + entries[e]["sig"]
            # decay: unseen for 3 generations lose one evidence, zero is removed
            for e in list(entries):
                if g - entries[e]["seen"] >= 3:
                    entries[e]["evidence"] -= 1
                    if entries[e]["evidence"] <= 0:
                        del entries[e]
        if mode == "no-split":
            # decay only
            for e in list(entries):
                if g - entries[e]["seen"] >= 4:
                    entries[e]["evidence"] -= 1
                    if entries[e]["evidence"] <= 0:
                        del entries[e]
        # frozen: no decay, no split; evidence only grows
        res["gen"].append({"generation": g, "decisions": round(decisions, 1)})
        res["entries"].append(len(entries))
        # held-out: F1 seen + F12 unseen
        h = 0
        for fid in ("F1", "F12"):
            f = next(x for x in FAULTS if x[0] == fid)
            if f[2] in entries and entries[f[2]]["evidence"] > 0:
                stale = [e for e,v in entries.items() if v["sig"] == f[1] and e != f[2] and v["evidence"] > 0]
                h += 1 + min(2, 0.5*len(stale))
            else:
                h += 2
        res["heldout"].append({"generation": g, "decisions": round(h, 1)})
    return res

def sim_skill(mode, runs=30):
    wrong = refusals = decisions = attempts = n = 0
    p_correct = 0.7 if mode != "random-layer" else 1/3
    for _ in range(runs):
        for fid, sig, correct in FAULTS:
            n += 1
            if random.random() < p_correct:
                attempts += 1; decisions += 1
            else:
                wrong += 1; attempts += 1
                if mode == "layered" or mode == "random-layer":
                    refusals += 1; decisions += 1          # refused, then retry
                else:
                    decisions += 2                          # execute wrong layer, then retry
    return {"mode": mode, "wrong_layer_rate": round(wrong/n, 3), "refusal_rate": round(refusals/n, 3),
            "attempts_per_fault": round(attempts/n, 2), "decisions_per_fault": round(decisions/n, 3)}

res = {m: sim_evolution(m) for m in ("full", "no-split", "frozen")}
print("=== evolution ===")
for m, r in res.items():
    g = [x["decisions"] for x in r["gen"]]; h = [x["decisions"] for x in r["heldout"]]
    print(m, "gen1/5/10", g[0], g[4], g[9], "held1/5/10", h[0], h[4], h[9], "entries", r["entries"][0], r["entries"][4], r["entries"][9])
skill = [sim_skill(m) for m in ("layered", "no-gate", "random-layer")]
print("=== skill ==="); [print(s) for s in skill]
json.dump({"evolution": res, "skill": skill}, open(r"code\exp\out\evolution_ablation.json", "w"), indent=2)
print("saved")
