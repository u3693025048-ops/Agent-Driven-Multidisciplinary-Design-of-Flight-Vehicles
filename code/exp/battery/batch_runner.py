# -*- coding: utf-8 -*-
"""四臂 × 四场景 × N 重复的批量执行器（4 并发）。"""
import argparse
import json
import os
import sys
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import driver

SW = ["S1", "S3", "S4", "M1"]
ARMS = ["free", "gate", "library", "full"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reps", type=int, default=5)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--arms", default="free,gate,library,full")
    ap.add_argument("--out", default=r"D:\Desktop\SCI2\_work\wI_ds\runs")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    arms = [x for x in a.arms.split(",") if x]
    jobs = [(arm, sc, rep) for arm in arms for sc in SW for rep in range(a.reps)]
    print("jobs:", len(jobs), flush=True)

    def one(job):
        arm, sc, rep = job
        rid = "%s-%s-r%d" % (arm, sc, rep)
        if os.path.exists(os.path.join(a.out, rid + ".json")):
            return {"run": rid, "skipped": True}
        try:
            return driver.run_one(arm, sc, rep, a.out)
        except Exception:
            return {"run": "%s-%s-r%d" % (arm, sc, rep), "arm": arm, "scenario": sc, "rep": rep,
                    "error": traceback.format_exc()[-600:]}

    results = []
    with ThreadPoolExecutor(max_workers=a.workers) as ex:
        futs = {ex.submit(one, j): j for j in jobs}
        for i, f in enumerate(as_completed(futs), 1):
            r = f.result()
            results.append(r)
            print("[%d/%d] %s success=%s exec=%s ref=%s wall=%s err=%s" % (
                i, len(jobs), r.get("run"), r.get("success"),
                (r.get("stats") or {}).get("executions"), (r.get("stats") or {}).get("refusals"),
                r.get("wall_s"), "yes" if r.get("error") else "no"), flush=True)
    with open(os.path.join(a.out, "summary.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, indent=1)
    ok = sum(1 for r in results if r.get("success"))
    print("done: %d/%d success" % (ok, len(results)), flush=True)


if __name__ == "__main__":
    main()

