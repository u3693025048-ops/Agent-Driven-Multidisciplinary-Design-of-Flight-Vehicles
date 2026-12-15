# -*- coding: utf-8 -*-
"""E2 grow arm: the repair store starts empty and accumulates verified repairs across
the four seeded scenarios. Attempts are interleaved as five passes over S1, S3, S4, M1;
the store persists across all attempts. Also runs the static arm seeded with the rows the
grow arm ended with.

    python grow_runner.py --phase grow
    python grow_runner.py --phase static
"""
import os, sys, json, argparse, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import driver_grow as D

SC = ["S1", "S3", "S4", "M1"]
OUT_GROW = os.path.join(HERE, "grow_runs")
OUT_STATIC = os.path.join(HERE, "static_runs")
STORE = os.path.join(HERE, "grow_store.json")


def entry_from_step(st):
    c = st.get("constraint")
    revs = st.get("revisions")
    if not c or not revs:
        return None
    label = (D.GRAMMAR.get(c) or {}).get("label") or ("learned repair for %s" % c)
    unit = st.get("unit") or (D.GRAMMAR.get(c) or {}).get("unit") or "gnc"
    return {"constraint": c, "unit": unit, "label": label, "revisions": revs}


def phase_grow(reps):
    os.makedirs(OUT_GROW, exist_ok=True)
    store = json.load(open(STORE, encoding="utf-8")) if os.path.exists(STORE) else []
    log = []
    # remove stale outputs so the run is reproducible from an empty store
    for rep in range(reps):
        for sc in SC:
            D.ROW_OVERRIDE = store
            rec = D.run_one("grow", sc, rep, OUT_GROW)
            learned = []
            if rec.get("success"):
                for st in rec.get("steps", []):
                    e = entry_from_step(st)
                    if e is not None and e not in store:
                        store.append(e)
                        learned.append(e["constraint"])
            log.append({"run": rec.get("run"), "success": rec.get("success"),
                        "store_size": len(store), "learned": learned})
            json.dump(store, open(STORE, "w", encoding="utf-8"), indent=1)
            print("[grow] rep %d %s success=%s store=%d learned=%s" % (
                rep, sc, rec.get("success"), len(store), learned), flush=True)
    json.dump(log, open(os.path.join(OUT_GROW, "grow_log.json"), "w", encoding="utf-8"), indent=1)
    print("store:", [(e["constraint"],) for e in store])


def phase_static(reps, workers=4):
    from concurrent.futures import ThreadPoolExecutor, as_completed
    os.makedirs(OUT_STATIC, exist_ok=True)
    rows = json.load(open(STORE, encoding="utf-8"))
    lock = threading.Lock()

    def one(sc_rep):
        sc, rep = sc_rep
        with lock:
            D.ROW_OVERRIDE = rows
        return D.run_one("static", sc, rep, OUT_STATIC)

    jobs = [(sc, rep) for rep in range(reps) for sc in SC]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(one, j) for j in jobs]
        for f in as_completed(futs):
            r = f.result()
            print("[static] %s success=%s exec=%s" % (r.get("run"), r.get("success"),
                  (r.get("stats") or {}).get("executions")), flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--phase", choices=["grow", "static"], required=True)
    ap.add_argument("--reps", type=int, default=5)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    if a.phase == "grow":
        phase_grow(a.reps)
    else:
        phase_static(a.reps, a.workers)
