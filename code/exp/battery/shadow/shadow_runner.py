# -*- coding: utf-8 -*-
"""Run the two gated arms with the shadow counterfactual logging."""
import os, sys, json
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import driver_shadow as D

SC = ["S1", "S3", "S4", "M1"]
ARMS = ["gate", "full"]
OUT = os.path.join(HERE, "shadow_runs")


def one(job):
    arm, sc, rep = job
    return D.run_one(arm, sc, rep, OUT)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    jobs = [(a, s, r) for a in ARMS for s in SC for r in range(5)]
    with ThreadPoolExecutor(max_workers=4) as ex:
        futs = [ex.submit(one, j) for j in jobs]
        for f in as_completed(futs):
            r = f.result()
            print("[shadow] %s success=%s ref=%s shadow=%d" % (
                r.get("run"), r.get("success"), (r.get("stats") or {}).get("refusals"),
                len(r.get("shadow", []))), flush=True)
