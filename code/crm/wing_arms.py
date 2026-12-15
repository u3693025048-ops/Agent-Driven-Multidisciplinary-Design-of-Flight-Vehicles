# -*- coding: utf-8 -*-
"""Wing-domain four-arm repair experiment (deterministic executor, CRM wing)."""
import json
import os

SCEN = {
    "W1": {"viol": {"W1": 0.18}, "repairs": [
        {"id": "W1.alt", "c": "W1", "unit": "structure", "anchor": True, "ok": False, "ev": 0},
        {"id": "W1.absent", "c": "W1", "unit": "structure", "anchor": False, "ok": True, "ev": 1},
        {"id": "W1.fe", "c": "W1", "unit": "structure", "anchor": True, "ok": True, "ev": 2},
    ]},
    "W2": {"viol": {"W2": 0.12}, "repairs": [
        {"id": "W2.alt", "c": "W2", "unit": "gnc", "anchor": True, "ok": False, "ev": 0},
        {"id": "W2.absent", "c": "W2", "unit": "gnc", "anchor": False, "ok": True, "ev": 1},
        {"id": "W2.monitor", "c": "W2", "unit": "gnc", "anchor": True, "ok": True, "ev": 2},
    ]},
    "W4": {"viol": {"W4": 0.09, "W5": 0.04}, "repairs": [
        {"id": "W4.alt", "c": "W4", "unit": "aero", "anchor": True, "ok": False, "ev": 0},
        {"id": "W5.alt", "c": "W5", "unit": "gnc", "anchor": True, "ok": False, "ev": 0},
        {"id": "W4.surrogate", "c": "W4", "unit": "aero", "anchor": True, "ok": True, "ev": 2},
        {"id": "W5.reseq", "c": "W5", "unit": "gnc", "anchor": True, "ok": True, "ev": 2},
    ]},
    "W6": {"viol": {"W6": 0.15}, "repairs": [
        {"id": "W6.alt", "c": "W6", "unit": "structure", "anchor": True, "ok": False, "ev": 0},
        {"id": "W6.absent", "c": "W6", "unit": "structure", "anchor": False, "ok": True, "ev": 1},
        {"id": "W6.monitor", "c": "W6", "unit": "structure", "anchor": True, "ok": True, "ev": 2},
    ]},
}

def run(scn, arm, budget=8):
    data = SCEN[scn]
    viol = dict(data["viol"]); pending = set(viol)
    reps = list(data["repairs"])
    gated = arm in ("gate", "full")
    ranked = arm in ("library", "full")
    if gated:
        reps = [r for r in reps if r["anchor"]]
    if ranked:
        reps = sorted(reps, key=lambda r: -r["ev"])
    decisions = declines = 0
    for r in reps:
        if not pending: break
        if decisions >= budget: break
        if r["c"] not in pending:
            continue
        if not r["anchor"]:
            decisions += 1; declines += 1          # untried without the gate, refused with it
            continue
        decisions += 1
        if r["ok"]:
            pending.remove(r["c"])
    return {"scenario": scn, "arm": arm, "decisions": decisions, "declines": declines,
            "fixed": len(viol) - len(pending), "need": len(viol), "success": not pending}

arms = ["free", "gate", "library", "full"]
out = {a: [run(scn, a) for scn in SCEN] for a in arms}
for a in arms:
    rows = out[a]
    print(a, "decisions", sum(r["decisions"] for r in rows),
          "declines", sum(r["declines"] for r in rows),
          "success", sum(r["success"] for r in rows), "/", len(rows))
os.makedirs("code/crm/out", exist_ok=True)
json.dump(out, open(r"code/crm/out/wing_arms.json","w",encoding="utf-8"), indent=2)
