# -*- coding: utf-8 -*-
"""四臂同执行器实验：真实 LLM、同一提示词、同一预算，臂间只差经验库与锚点门。

协议
----
每一步模型返回一个 JSON 动作：
  {"action":"read","file":"Mission.mo"}                      -> 返回文件全文（计 1 次 inspection）
  {"action":"patch","constraint":"C6","unit":"propulsion",
   "revisions":[{"file":"..","from":[".."],"to":[".."]}], "reason":".."}   -> 应用并测量
  {"action":"stop","reason":".."}
臂
--
free     : 无经验库、无门
gate     : 无经验库、有 G1 锚点门（from 串不在文件里 -> 拒绝，不计决策）
library  : 给四行经验库、无门
full     : 给四行经验库、有 G1 门
计数
----
proposals（submit 过的 patch 数）、refusals（门拒绝数）、executions（实际应用并测量的 patch 数）、
decisions = executions（论文口径）；tokens 由 API usage 累加；wall 为整轮耗时。
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request

CRED = r"C:\Users\lshjt\.dsh\.credentials.yaml"
API = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions"
MODEL = "deepseek-v4.1-flash"
PY = r"C:\Users\lshjt\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
PKG = r"D:\Desktop\SCI2\_work\wI_ds\pkg"
OMC = r"E:\software\OpenModelica\bin\omc.exe"
BUDGET = 6
MAX_STEPS = 10
LAYERS = {'gnc': 'L1', 'propulsion': 'L1'}
RANGES = {'tauServo': (0.03, 0.20), 'Kq': (1.0, 10.0), 'eps_z': (0.0, 1e-3)}

GRAMMAR = {
    "C2": {"unit": "gnc", "label": "restore the actuator time constant and the rate gain the loop was sized against",
           "revisions": [{"file": "Mission.mo", "from": ["parameter Real tauServo = 0.165"], "to": ["parameter Real tauServo = 0.055"]},
                         {"file": "Autopilot.mo", "from": ["parameter Real Kq = 6.0"], "to": ["parameter Real Kq = 3.0"]}]},
    "C6": {"unit": "propulsion", "label": "remove the thrust-line misalignment declared as zero",
           "revisions": [{"file": "Propulsion.mo", "from": ["parameter Real eps_z = 0.010"], "to": ["parameter Real eps_z = 0"]}]},
    "C8": {"unit": "gnc", "label": "restore the acceleration channel pairing",
           "revisions": [{"file": "Mission.mo",
                          "from": ["autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};", "autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};"],
                          "to": ["autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};", "autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};"]}]},
}
FILES = ["Mission.mo", "Autopilot.mo", "Propulsion.mo", "Aerodynamics.mo"]
REQ = {"inside": 28, "under10": 5, "best": 3.0}


def api_key():
    txt = open(CRED, encoding="utf-8").read()
    m = re.search(r"^\s{2}DASHSCOPE_API_KEY\s*:\s*(\S+)\s*$", txt, re.M)
    if not m:
        raise SystemExit("no DASHSCOPE_API_KEY")
    return m.group(1).strip().strip('"')


def chat(key, messages, max_tokens=3200):
    """一次补全；内容为空（推理吃掉额度）时放大额度重试一次，usage 累加。"""
    total = {"prompt_tokens": 0, "completion_tokens": 0}
    txt = ""
    for attempt, mt in enumerate((max_tokens, max_tokens * 2)):
        payload = {"model": MODEL, "messages": messages, "temperature": 0, "max_tokens": mt,
                   "response_format": {"type": "json_object"}, "enable_thinking": False}
        body = json.dumps(payload).encode()
        req = urllib.request.Request(API, data=body, headers={
            "Content-Type": "application/json", "Authorization": "Bearer " + key})
        with urllib.request.urlopen(req, timeout=180) as r:
            data = json.loads(r.read().decode())
        txt = data["choices"][0]["message"].get("content") or ""
        u = data.get("usage", {})
        total["prompt_tokens"] += u.get("prompt_tokens", 0)
        total["completion_tokens"] += u.get("completion_tokens", 0)
        if txt.strip():
            break
    return txt, total


def record_of(group):
    r = subprocess.run([PY, os.path.join(PKG, "code", "groups", "measure.py"), "--group", group],
                       cwd=PKG, capture_output=True, text=True, encoding="utf-8", errors="replace")
    rec = json.load(open(os.path.join(group, "record.json"), encoding="utf-8"))
    out = r.stdout or ""
    m = re.search(r"matrix\s+inside\s+(\d+)/28,\s*under10\s+(\d+),\s*best\s+([0-9.]+|nan)", out)
    rec["_matrix"] = ({"inside": int(m.group(1)), "under10": int(m.group(2)),
                       "best": (None if m.group(3) == "nan" else float(m.group(3)))} if m else
                      {"inside": None, "under10": None, "best": None})
    return rec, out


def meets(rec):
    m = rec.get("_matrix", {})
    best = m.get("best")
    return (m.get("inside") == REQ["inside"] and (m.get("under10") or 0) >= REQ["under10"]
            and best is not None and best <= REQ["best"])


def obs(rec):
    cons = [{"id": c["id"], "g": round(c["g"], 3), "phiD": c.get("phiD"), "phiZ": c.get("phiZ")}
            for c in rec.get("constraints", [])]
    m = rec.get("_matrix", {})
    return {"constraints": cons, "matrix": {"inside": m.get("inside"), "under10": m.get("under10"),
                                            "best": m.get("best")},
            "requirement": "28/28 inside the envelope, at least 5 below 10 m, best <= 3.0 m",
            "feasible": rec.get("feasible")}


def system_prompt(arm, sources=None):
    know = ""
    gate_txt = ""
    if arm in ("gate", "full"):
        gate_txt = ("\nA gate is active. Before the patch is applied it is checked: G1 every from-string "
                    "must exist; G2 the patched constants must stay in their declared ranges; G3 the layer "
                    "you declare must match the unit primary layer; G5 a backup is taken; G6 the decision is "
                    "audited before the edit; a stop is accepted only if the requirement holds (G8); a patch "
                    "that makes the requirement worse is rolled back (G9).")
    else:
        gate_txt = "\nNo gate is active: the patch is applied as sent if its anchors exist."
    if arm in ("library", "full"):
        rows = []
        for cid, r in GRAMMAR.items():
            rows.append({"constraint": cid, "unit": r["unit"], "label": r["label"], "revisions": r["revisions"]})
        know = ("\nYou have a repair library. Each entry names the constraint, the unit and the exact "
                "anchor strings:\n" + json.dumps(rows, indent=1))
    else:
        know = ("\nYou have no repair library. You must inspect the source files with the read action "
                "before you can quote anchor strings.")
    body = ("You are the agent responsible for repairing a missile design chain. The chain is a Modelica "
            "six-degree-of-freedom model under code/groups/<group>/AIM7. A measurement returns the violated "
            "constraints; a patch replaces anchor strings in a source file and the model is then rebuilt and "
            "re-measured.\n"
            "Return exactly one JSON object and nothing else.\n"
            "Actions:\n"
            '  {"action":"read","file":"Mission.mo"}\n'
            '  {"action":"patch","constraint":"C6","unit":"propulsion","layer":"L1","revisions":[{"file":"Propulsion.mo",'
            '"from":["parameter Real eps_z = 0.010"],"to":["parameter Real eps_z = 0"]}],"reason":"..."}\n'
            '  {"action":"stop","reason":"..."}\n'
            "Rules: patch only these files: " + ", ".join(FILES) + ". You may read at most two files, because "
            "reading is not progress; after two reads you must patch or stop. The budget is six patches. Do not invent anchor strings; a patch whose from string is absent is "
            "refused (when a gate is active) or fails (when it is not). Every patch must declare its layer: the unit primary layer is L1 for gnc and propulsion." + know + gate_txt)
    if sources:
        body += ("\nThe current source files are reproduced below, and the same text is given to every arm.\n"
                 + "\n".join("===== %s =====\n%s" % (n, s[:4500]) for n, s in sources.items()))
    return body


def parse_action(txt):
    m = re.search(r"\{.*\}", txt, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None


def range_violations(revs):
    bad = []
    for rv in revs:
        for to in rv.get('to', []):
            m = re.search(r'parameter\s+Real\s+(\w+)\s*=\s*(-?[0-9.]+)', to)
            if m:
                name, val = m.group(1), float(m.group(2))
                lo, hi = RANGES.get(name, (-1e18, 1e18))
                if not (lo <= val <= hi):
                    bad.append('%s=%g outside [%g,%g]' % (name, val, lo, hi))
    return bad


def apply_patch(group, revs):
    pkg = os.path.join(group, "AIM7")
    for rv in revs:
        p = os.path.join(pkg, rv["file"])
        if not os.path.exists(p):
            return False, "file missing: " + rv["file"]
        s = open(p, encoding="utf-8").read()
        for f, t in zip(rv.get("from", []), rv.get("to", [])):
            if f not in s:
                return False, "anchor absent: " + f[:60]
            s = s.replace(f, t, 1)
        open(p, "w", encoding="utf-8").write(s)
    return True, ""


def anchors_present(group, revs):
    pkg = os.path.join(group, "AIM7")
    for rv in revs:
        p = os.path.join(pkg, rv.get("file", ""))
        if not os.path.exists(p):
            return False
        s = open(p, encoding="utf-8").read()
        for f in rv.get("from", []):
            if f not in s:
                return False
    return True


def shadow_measure(group, revs):
    """Apply a would-be-refused patch to a copy, measure it, restore the group."""
    import shutil as _sh
    bak = os.path.join(group, ".shadow_bak")
    if os.path.isdir(bak):
        _sh.rmtree(bak)
    _sh.copytree(os.path.join(group, "AIM7"), bak)
    try:
        ok, why = apply_patch(group, revs)
        if not ok:
            return {"applicable": False, "why": why[:120]}
        r2, _ = record_of(group)
        return {"applicable": True, "matrix": obs(r2)["matrix"], "feasible": r2.get("feasible"),
                "meets": bool(meets(r2))}
    finally:
        _sh.rmtree(os.path.join(group, "AIM7"))
        _sh.copytree(bak, os.path.join(group, "AIM7"))
        _sh.rmtree(bak)


def run_one(arm, scenario, rep, outdir):
    key = api_key()
    run_id = f"{arm}-{scenario}-r{rep}"
    group = os.path.join(PKG, "code", "groups", run_id)
    if os.path.isdir(group):
        shutil.rmtree(group)
    setup = subprocess.run([PY, os.path.join(PKG, "code", "groups", "setup.py"),
                            "--group", run_id, "--scenario", scenario], cwd=PKG,
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
    if setup.returncode != 0:
        return {"run": run_id, "error": "setup failed: " + (setup.stderr or "")[-400:]}

    t0 = time.time()
    tokens = {"prompt": 0, "completion": 0}
    srcs = {}
    for fn in FILES:
        fp = os.path.join(group, "AIM7", fn)
        if os.path.exists(fp):
            srcs[fn] = open(fp, encoding="utf-8").read()
    msgs = [{"role": "system", "content": system_prompt(arm, srcs)}]
    stats = {"proposals": 0, "refusals": 0, "executions": 0, "inspections": 0, "format_errors": 0, "refusals_by_gate": {}}
    steps = []
    shadow = []
    rec, _ = record_of(group)
    success = meets(rec)
    for step in range(MAX_STEPS):
        if success or stats["executions"] >= BUDGET:
            break
        user = {"observation": obs(rec), "patches_used": stats["executions"],
                "patches_left": BUDGET - stats["executions"]}
        msgs.append({"role": "user", "content": json.dumps(user)})
        _t1 = time.time()
        _chars = sum(len(m["content"]) for m in msgs[-8:])
        print("[%s] step %d: calling model (%d chars)" % (run_id, step, _chars), flush=True)
        txt, usage = chat(key, [msgs[0]] + msgs[1:][-8:])
        print("[%s] step %d: model %.1fs tokens=%s" % (run_id, step, time.time() - _t1,
                                                       usage.get("total_tokens")), flush=True)
        tokens["prompt"] += usage.get("prompt_tokens", 0)
        tokens["completion"] += usage.get("completion_tokens", 0)
        act = parse_action(txt)
        if act is None:
            stats["format_errors"] += 1
            try:
                with open(os.path.join(outdir, run_id + ".trace.log"), "a", encoding="utf-8") as tf:
                    tf.write("STEP %d RAW: %s\n" % (step, txt[:800].replace("\n", " ")))
            except Exception:
                pass
            msgs.append({"role": "assistant", "content": txt[:200]})
            msgs.append({"role": "user", "content": "Invalid. Return one JSON object."})
            if stats["format_errors"] >= 4:
                steps.append({"step": step, "action": "abort", "why": "four format errors"})
                break
            continue
        a = act.get("action")
        if a == "stop":
            if gated and not meets(rec):
                stats["refusals"] += 1
                stats["refusals_by_gate"]["G8"] = stats["refusals_by_gate"].get("G8", 0) + 1
                msgs.append({"role": "assistant", "content": json.dumps(act)[:200]})
                msgs.append({"role": "user", "content": "GATE REFUSED (G8): the requirement is not met, the stop is not accepted. Propose another repair."})
                steps.append({"step": step, "action": "refused-G8"})
                shadow.append({"step": step, "gate": "G8", "outcome": "would_stop_unmet"})
                continue
            steps.append({"step": step, "action": "stop", "reason": act.get("reason", "")[:120]})
            break
        if a == "read":
            if stats["inspections"] >= 2:
                msgs.append({"role": "assistant", "content": json.dumps(act)})
                msgs.append({"role": "user", "content": "Read budget exhausted (two files). Propose a patch or stop."})
                steps.append({"step": step, "action": "read-refused", "file": act.get("file")})
                continue
            f = act.get("file", "")
            p = os.path.join(group, "AIM7", os.path.basename(f))
            body = open(p, encoding="utf-8").read() if os.path.exists(p) else "file not found: " + f
            stats["inspections"] += 1
            msgs.append({"role": "assistant", "content": json.dumps(act)})
            msgs.append({"role": "user", "content": "FILE " + os.path.basename(f) + ":\n" + body[:6000]})
            steps.append({"step": step, "action": "read", "file": os.path.basename(f)})
            continue
        if a != "patch":
            stats["format_errors"] += 1
            msgs.append({"role": "assistant", "content": txt[:200]})
            msgs.append({"role": "user", "content": "Unknown action. Use read/patch/stop."})
            continue
        revs = act.get("revisions") or []
        stats["proposals"] += 1
        gated = arm in ("gate", "full")
        if gated:
            ref = None
            unit = act.get("unit", "")
            if not anchors_present(group, revs):
                ref = ("G1", "at least one from-string is absent from the target file")
            elif LAYERS.get(unit) != act.get("layer", ""):
                ref = ("G3", "declared layer %r does not match the primary layer %s of unit %s"
                       % (act.get("layer"), LAYERS.get(unit), unit))
            else:
                bad = range_violations(revs)
                if bad:
                    ref = ("G2", "out of declared range: " + "; ".join(bad))
            if ref:
                stats["refusals"] += 1
                stats["refusals_by_gate"][ref[0]] = stats["refusals_by_gate"].get(ref[0], 0) + 1
                msgs.append({"role": "assistant", "content": json.dumps(act)[:400]})
                msgs.append({"role": "user", "content": "GATE REFUSED (%s): %s. Propose another repair." % (ref[0], ref[1])})
                steps.append({"step": step, "action": "refused-" + ref[0], "constraint": act.get("constraint")})
                sh = shadow_measure(group, revs)
                sh.update({"step": step, "gate": ref[0], "constraint": act.get("constraint")})
                shadow.append(sh)
                rec, _ = record_of(group)
                continue
            backup = os.path.join(group, ".bak_step%d" % step)
            if os.path.isdir(backup):
                shutil.rmtree(backup)
            shutil.copytree(os.path.join(group, "AIM7"), backup)
            with open(os.path.join(group, "gate-audit.jsonl"), "a", encoding="utf-8") as af:
                af.write(json.dumps({"step": step, "gates": "G5-backup G6-audit", "unit": unit,
                                     "constraint": act.get("constraint")}) + "\n")
            before = obs(rec)
        ok, why = apply_patch(group, revs)
        if not ok:
            stats["executions"] += 1  # a patch that cannot be installed still costs a decision
            msgs.append({"role": "assistant", "content": json.dumps(act)[:400]})
            msgs.append({"role": "user", "content": "EXECUTION FAILED: " + why})
            steps.append({"step": step, "action": "failed", "why": why[:100]})
            continue
        rec, _ = record_of(group)
        stats["executions"] += 1
        if gated:
            def _score(o):
                m = o["matrix"]
                return (m.get("inside") or 0, m.get("under10") or 0, -(m.get("best") if m.get("best") is not None else 1e9))
            if _score(obs(rec)) < _score(before):
                shutil.rmtree(os.path.join(group, "AIM7"))
                shutil.copytree(os.path.join(group, ".bak_step%d" % step), os.path.join(group, "AIM7"))
                rec, _ = record_of(group)
                stats["refusals_by_gate"]["G9"] = stats["refusals_by_gate"].get("G9", 0) + 1
                shadow.append({"step": step, "gate": "G9", "applicable": True, "outcome": "worse",
                               "constraint": act.get("constraint"),
                               "before": before, "after": obs(rec)})
                msgs.append({"role": "assistant", "content": json.dumps(act)[:400]})
                msgs.append({"role": "user", "content": "GATE (G9): the requirement got worse, the edit was rolled back. Propose another repair."})
                steps.append({"step": step, "action": "rolled-back", "constraint": act.get("constraint")})
                continue
        success = meets(rec)
        msgs.append({"role": "assistant", "content": json.dumps(act)[:400]})
        msgs.append({"role": "user", "content": "MEASURED: " + json.dumps(obs(rec))})
        steps.append({"step": step, "action": "patch", "constraint": act.get("constraint"),
                      "success": success, "matrix": obs(rec)["matrix"]})

    result = {"run": run_id, "arm": arm, "scenario": scenario, "rep": rep,
              "success": bool(success), "stats": stats, "tokens": tokens,
              "wall_s": round(time.time() - t0, 1), "steps": steps,
              "shadow": shadow,
              "final": {"matrix": obs(rec)["matrix"], "feasible": rec.get("feasible")}}
    with open(os.path.join(outdir, run_id + ".json"), "w", encoding="utf-8") as f:
        json.dump(result, f, indent=1)
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--arm", required=True, choices=["free", "gate", "library", "full"])
    ap.add_argument("--scenario", required=True)
    ap.add_argument("--reps", type=int, default=1)
    ap.add_argument("--out", default=r"D:\Desktop\SCI2\_work\wI\runs")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    for rep in range(a.reps):
        r = run_one(a.arm, a.scenario, rep, a.out)
        print(json.dumps({k: r.get(k) for k in ("run", "success", "stats", "tokens", "wall_s", "error")},
                         ensure_ascii=False))


if __name__ == "__main__":
    main()






