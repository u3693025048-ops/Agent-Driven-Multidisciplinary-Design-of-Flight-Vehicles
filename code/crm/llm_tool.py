# -*- coding: utf-8 -*-
"""Wing-domain LLM toolchain: query / gate-check / propose / measure.

Usage:
  python code/crm/llm_tool.py init --group g1 --scenario W1
  python code/crm/llm_tool.py query --group g1 --signature W1
  python code/crm/llm_tool.py gate  --group g1 --repair W1.fe
  python code/crm/llm_tool.py propose --group g1 --repair W1.fe
  python code/crm/llm_tool.py measure --group g1
"""
import argparse, json, os, sys

OUT = os.path.join("code", "crm", "out")

SCEN = {
    "W1": {"viol": {"W1": 0.18}, "repairs": [
        {"id": "W1.alt", "c": "W1", "unit": "structure", "anchor": True, "ok": False, "ev": 0, "label": "modal order reduction with static correction"},
        {"id": "W1.absent", "c": "W1", "unit": "structure", "anchor": False, "ok": True, "ev": 1, "label": "beam-model frequency update"},
        {"id": "W1.fe", "c": "W1", "unit": "structure", "anchor": True, "ok": True, "ev": 2, "label": "full wing-box FE modal solve"},
    ]},
    "W2": {"viol": {"W2": 0.12}, "repairs": [
        {"id": "W2.alt", "c": "W2", "unit": "gnc", "anchor": True, "ok": False, "ev": 0, "label": "gain-scheduled roll loop redesign"},
        {"id": "W2.absent", "c": "W2", "unit": "gnc", "anchor": False, "ok": True, "ev": 1, "label": "nonlinear free-play solve"},
        {"id": "W2.monitor", "c": "W2", "unit": "gnc", "anchor": True, "ok": True, "ev": 2, "label": "free-play monitor before the roll loop"},
    ]},
    "W4": {"viol": {"W4": 0.09, "W5": 0.04}, "repairs": [
        {"id": "W4.alt", "c": "W4", "unit": "aero", "anchor": True, "ok": False, "ev": 0, "label": "pitching-moment curve adjustment"},
        {"id": "W5.alt", "c": "W5", "unit": "gnc", "anchor": True, "ok": False, "ev": 0, "label": "roll-loop gain adjustment"},
        {"id": "W4.surrogate", "c": "W4", "unit": "aero", "anchor": True, "ok": True, "ev": 2, "label": "replace the pitching-moment surrogate"},
        {"id": "W5.reseq", "c": "W5", "unit": "gnc", "anchor": True, "ok": True, "ev": 2, "label": "re-order roll synthesis after the aero update"},
    ]},
    "W6": {"viol": {"W6": 0.15}, "repairs": [
        {"id": "W6.alt", "c": "W6", "unit": "structure", "anchor": True, "ok": False, "ev": 0, "label": "gust-load factor adjustment"},
        {"id": "W6.absent", "c": "W6", "unit": "structure", "anchor": False, "ok": True, "ev": 1, "label": "promote the gust load case"},
        {"id": "W6.monitor", "c": "W6", "unit": "structure", "anchor": True, "ok": True, "ev": 2, "label": "gust-load monitor on the wing root"},
    ]},
}

def path(group):
    return os.path.join(OUT, f"llm_state_{group}.json")

def load(group):
    with open(path(group), encoding="utf-8") as fh:
        return json.load(fh)

def save(group, st):
    with open(path(group), "w", encoding="utf-8") as fh:
        json.dump(st, fh, indent=2)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd")
    ap.add_argument("--group", required=True)
    ap.add_argument("--scenario", default="")
    ap.add_argument("--signature", default="")
    ap.add_argument("--repair", default="")
    a = ap.parse_args()
    if a.cmd == "init":
        scn = a.scenario or "W1"
        st = {"scenario": scn, "viol": SCEN[scn]["viol"], "pending": list(SCEN[scn]["viol"]),
              "decisions": 0, "declines": 0, "log": [], "repairs": SCEN[scn]["repairs"]}
        save(a.group, st)
        print(json.dumps({"ok": True, "scenario": scn, "violations": st["pending"]}))
    elif a.cmd == "query":
        st = load(a.group)
        sig = a.signature or st["pending"][0]
        entries = [r for r in st["repairs"] if r["c"] == sig]
        entries.sort(key=lambda r: (-r["ev"], r["id"]))
        print(json.dumps({"signature": sig, "entries": [{"repair": r["id"], "label": r["label"], "unit": r["unit"], "evidence": r["ev"]} for r in entries]}))
    elif a.cmd == "gate":
        st = load(a.group); r = next((x for x in st["repairs"] if x["id"] == a.repair), None)
        if r is None:
            print(json.dumps({"admit": False, "gate": "G0", "reason": "unknown repair"})); return
        if not r["anchor"]:
            print(json.dumps({"admit": False, "gate": "G1", "reason": "anchor absent"}))
        elif r["unit"] not in ("structure", "aero", "gnc", "optimisation"):
            print(json.dumps({"admit": False, "gate": "G2", "reason": "unit outside registry"}))
        else:
            print(json.dumps({"admit": True, "gate": "G1-G4", "reason": "admitted"}))
    elif a.cmd == "propose":
        st = load(a.group); r = next((x for x in st["repairs"] if x["id"] == a.repair), None)
        if r is None:
            print(json.dumps({"refused": True, "reason": "unknown repair"})); return
        if not r["anchor"]:
            st["declines"] += 1; st["log"].append({"repair": r["id"], "declined": True})
            save(a.group, st); print(json.dumps({"refused": True, "gate": "G1", "declines": st["declines"]})); return
        st["decisions"] += 1
        if r["ok"] and r["c"] in st["pending"]:
            st["pending"].remove(r["c"]); st["log"].append({"repair": r["id"], "fixed": r["c"]})
            save(a.group, st); print(json.dumps({"ok": True, "fixed": r["c"], "pending": st["pending"], "decisions": st["decisions"]}))
        else:
            st["log"].append({"repair": r["id"], "failed": True})
            save(a.group, st); print(json.dumps({"ok": False, "reason": "repair did not move the requirement", "decisions": st["decisions"]}))
    elif a.cmd == "measure":
        st = load(a.group)
        print(json.dumps({"pending": st["pending"], "decisions": st["decisions"], "declines": st["declines"],
                          "success": len(st["pending"]) == 0}))
    else:
        print(json.dumps({"error": "unknown command"}))

if __name__ == "__main__":
    main()
