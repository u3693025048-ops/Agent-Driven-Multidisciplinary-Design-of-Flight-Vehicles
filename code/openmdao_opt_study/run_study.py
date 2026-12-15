"""运行全部 OpenMDAO 优化算例，并保存逐次模型调用数据与汇总指标。

用法:
    python run_study.py                # 运行全部算例
    python run_study.py --quick        # 只跑每个算例的 SLSQP（快速自检）
    python run_study.py --cases paraboloid rosenbrock
"""
from __future__ import annotations

import argparse
import contextlib
import io
import json
import os
import platform
import random
import sys
import time
import warnings
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
_DEPS = ROOT / "_deps"
if _DEPS.exists() and str(_DEPS) not in sys.path:
    sys.path.insert(0, str(_DEPS))

import openmdao.api as om  # noqa: E402
import openmdao  # noqa: E402

from config import ALGOS, CASES, DRIVER_CFG, SEED  # noqa: E402
from models import (  # noqa: E402
    DiskProblem,
    Paraboloid,
    Rosenbrock,
    SellarMDA,
)

warnings.filterwarnings("ignore")
os.environ["SimpleGADriver_seed"] = str(SEED)
os.environ["DifferentialEvolutionDriver_seed"] = str(SEED)
np.random.seed(SEED)
random.seed(SEED)


# ---------------------------------------------------------------------------
# 构建问题
# ---------------------------------------------------------------------------
def build_2d(case_key: str, driver: om.Driver):
    case = CASES[case_key]
    prob = om.Problem(reports=False)
    model = prob.model

    if case_key == "paraboloid":
        comp = model.add_subsystem("comp", Paraboloid(), promotes=["*"])
    elif case_key == "rosenbrock":
        comp = model.add_subsystem("comp", Rosenbrock(), promotes=["*"])
    elif case_key == "disk":
        comp = model.add_subsystem("comp", DiskProblem(), promotes=["*"])
    else:  # pragma: no cover
        raise ValueError(case_key)

    model.add_design_var("x", lower=case["bounds"][0][0], upper=case["bounds"][0][1])
    model.add_design_var("y", lower=case["bounds"][1][0], upper=case["bounds"][1][1])
    model.add_objective("f")
    if case_key == "disk":
        model.add_constraint("con", upper=0.0)

    prob.driver = driver
    return prob, comp


def build_sellar(driver: om.Driver, rec_path: Path | None = None):
    prob = om.Problem(reports=False)
    model = prob.model
    model.add_subsystem("mda", SellarMDA(), promotes=["*"])

    model.add_design_var("z", lower=0.0, upper=10.0)
    model.add_design_var("x", lower=0.0, upper=10.0)
    model.add_objective("obj")
    model.add_constraint("con1", upper=0.0)
    model.add_constraint("con2", upper=0.0)

    prob.driver = driver
    if rec_path is not None:
        if rec_path.exists():
            rec_path.unlink()
        driver.add_recorder(om.SqliteRecorder(str(rec_path)))
    return prob, None


# ---------------------------------------------------------------------------
# 驱动配置
# ---------------------------------------------------------------------------
def make_driver(case_key: str, algo: str) -> om.Driver:
    cfg = DRIVER_CFG[case_key]
    if algo in ("SLSQP", "L-BFGS-B", "Nelder-Mead", "COBYLA", "Powell"):
        drv = om.ScipyOptimizeDriver(
            optimizer=algo, tol=cfg["tol"], maxiter=cfg["maxiter"]
        )
        drv.options["disp"] = False
        return drv

    if algo == "GA":
        drv = om.SimpleGADriver()
        drv.options["max_gen"] = cfg["ga"]["max_gen"]
        drv.options["pop_size"] = cfg["ga"]["pop_size"]
        bits = cfg["ga"]["bits"]
        drv.options["bits"] = {
            name: bits for name in ("x", "y", "z") if name in _design_var_names(case_key)
        }
        drv.options["gray"] = bool(cfg["ga"].get("gray", False))
        return drv

    if algo == "DE":
        drv = om.DifferentialEvolutionDriver()
        drv.options["max_gen"] = cfg["de"]["max_gen"]
        drv.options["pop_size"] = cfg["de"]["pop_size"]
        return drv

    raise ValueError(algo)


def _design_var_names(case_key: str):
    return ("x", "y") if case_key in ("paraboloid", "rosenbrock", "disk") else ("x", "z")


# ---------------------------------------------------------------------------
# 数据整理
# ---------------------------------------------------------------------------
def _best_so_far(f: np.ndarray):
    n = len(f)
    idx = np.empty(n, dtype=int)
    best = 0
    for i in range(n):
        if f[i] < f[best]:
            best = i
        idx[i] = best
    return idx


def trace_to_frame(trace, case_key: str) -> pd.DataFrame:
    arr = np.asarray(trace, dtype=float)
    n = len(arr)
    df = pd.DataFrame({"eval": np.arange(1, n + 1)})
    if case_key in ("paraboloid", "rosenbrock"):
        df["x"], df["y"], df["f"] = arr[:, 0], arr[:, 1], arr[:, 2]
    elif case_key == "disk":
        df["x"], df["y"], df["f"], df["con"] = arr[:, 0], arr[:, 1], arr[:, 2], arr[:, 3]
    else:  # pragma: no cover
        raise ValueError(case_key)

    ib = _best_so_far(df["f"].to_numpy())
    df["fbest"] = df["f"].to_numpy()[ib]
    df["xbest"] = df["x"].to_numpy()[ib]
    df["ybest"] = df["y"].to_numpy()[ib]
    return df


def cases_to_frame(case_reader_path: Path) -> pd.DataFrame:
    cr = om.CaseReader(str(case_reader_path))
    cases = cr.get_cases("driver")
    rows = []
    for k, case in enumerate(cases):
        z = np.asarray(case.get_val("z")).ravel()
        rows.append(
            {
                "eval": k + 1,
                "x": float(np.asarray(case.get_val("x")).ravel()[0]),
                "z1": float(z[0]),
                "z2": float(z[1]),
                "obj": float(np.asarray(case.get_val("obj")).ravel()[0]),
                "con1": float(np.asarray(case.get_val("con1")).ravel()[0]),
                "con2": float(np.asarray(case.get_val("con2")).ravel()[0]),
            }
        )
    df = pd.DataFrame(rows)
    ib = _best_so_far(df["obj"].to_numpy())
    df["fbest"] = df["obj"].to_numpy()[ib]
    return df


def _run_one(case_key: str, algo: str, results_dir: Path) -> dict:
    case = CASES[case_key]
    driver = make_driver(case_key, algo)
    rec_path = results_dir / f"_cases_{case_key}_{algo}.sqlite"

    if case["kind"] == "2d":
        prob, comp = build_2d(case_key, driver)
        prob.setup()
        prob.set_val("x", case["start"][0])
        prob.set_val("y", case["start"][1])
        comp.trace.clear()
    else:
        prob, _ = build_sellar(driver, rec_path)
        prob.setup()
        prob.set_val("x", case["start"]["x"])
        prob.set_val("z", list(case["start"]["z"]))

    prob.set_solver_print(level=0)

    log = io.StringIO()
    t0 = time.perf_counter()
    with contextlib.redirect_stdout(log):
        prob.run_driver()
    wall = time.perf_counter() - t0
    prob.cleanup()

    if case["kind"] == "2d":
        df = trace_to_frame(comp.trace, case_key)
        f_final = float(np.asarray(prob.get_val("f")).ravel()[0])
        x_final = float(np.asarray(prob.get_val("x")).ravel()[0])
        y_final = float(np.asarray(prob.get_val("y")).ravel()[0])
        con_final = (
            float(np.asarray(prob.get_val("con")).ravel()[0])
            if case_key == "disk"
            else np.nan
        )
        z1_final = z2_final = np.nan
        feasible = con_final <= 1e-6 if case_key == "disk" else True
    else:
        df = cases_to_frame(rec_path)
        f_final = float(np.asarray(prob.get_val("obj")).ravel()[0])
        x_final = float(np.asarray(prob.get_val("x")).ravel()[0])
        z = np.asarray(prob.get_val("z")).ravel()
        z1_final, z2_final = float(z[0]), float(z[1])
        y_final = np.nan
        con_final = max(
            float(np.asarray(prob.get_val("con1")).ravel()[0]),
            float(np.asarray(prob.get_val("con2")).ravel()[0]),
        )
        feasible = con_final <= 1e-5
        if rec_path.exists():
            rec_path.unlink()

    df.to_csv(results_dir / f"{case_key}__{ALGOS[algo]['file']}.csv", index=False)

    abs_err = abs(f_final - case["fstar"])
    rel_err = abs_err / max(abs(case["fstar"]), 1e-12)
    converged = bool(abs_err <= case["tol"] and feasible)
    if converged:
        status = "已收敛"
    elif feasible and abs_err <= max(1e-2, case["tol"] * 100):
        status = "近似收敛"
    else:
        status = "未收敛"
    if "Optimization FAILED" in log.getvalue():
        status += "；求解器报告失败"

    row = {
        "case": case_key,
        "case_cn": case["cn"],
        "algo": algo,
        "algo_cn": ALGOS[algo]["cn"],
        "family": ALGOS[algo]["family"],
        "evals": int(len(df)),
        "driver_iters": int(driver.iter_count),
        "f_final": f_final,
        "f_best": float(df["fbest"].iloc[-1]),
        "f_star": case["fstar"],
        "abs_err": abs_err,
        "rel_err": rel_err,
        "feasible": bool(feasible),
        "con_final": con_final,
        "converged": converged,
        "status": status,
        "time_s": wall,
        "x_final": x_final,
        "y_final": y_final,
        "z1_final": z1_final,
        "z2_final": z2_final,
        "xstart": case["start"][0] if case["kind"] == "2d" else case["start"]["x"],
        "ystart": case["start"][1] if case["kind"] == "2d" else np.nan,
    }
    tail = [ln for ln in log.getvalue().splitlines() if ln.strip()][-2:]
    row["_log_tail"] = " | ".join(tail)
    return row


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cases", nargs="*", default=None, choices=list(CASES))
    parser.add_argument("--algos", nargs="*", default=None, choices=list(ALGOS))
    parser.add_argument("--outdir", default=str(ROOT / "results"))
    args = parser.parse_args()

    results_dir = Path(args.outdir)
    results_dir.mkdir(parents=True, exist_ok=True)

    case_keys = args.cases or list(CASES)
    rows = []
    for case_key in case_keys:
        algos = args.algos or CASES[case_key]["algos"]
        for algo in algos:
            print(f"[run] {case_key:12s} {algo:12s} ...", end="", flush=True)
            try:
                row = _run_one(case_key, algo, results_dir)
            except Exception as exc:  # pragma: no cover
                print(f" FAILED: {type(exc).__name__}: {exc}")
                raise
            print(
                f" f={row['f_final']:.6g}  err={row['abs_err']:.2e}  "
                f"evals={row['evals']:5d}  t={row['time_s']:6.2f}s  {row['status']}"
            )
            rows.append(row)

    summary = pd.DataFrame(rows)
    log_tails = summary.pop("_log_tail").tolist()
    summary.to_csv(results_dir / "summary.csv", index=False, float_format="%.12g")

    meta = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "openmdao": openmdao.__version__,
        "python": sys.version.split()[0],
        "platform": platform.platform(),
        "seed": SEED,
        "cases": {
            k: {
                "cn": v["cn"],
                "fstar": v["fstar"],
                "start": v["start"],
                "bounds": v.get("bounds"),
                "algos": v["algos"],
            }
            for k, v in CASES.items()
        },
        "driver_cfg": DRIVER_CFG,
        "logs": log_tails,
    }
    (results_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
    )

    cols = ["case", "algo", "evals", "f_final", "abs_err", "feasible", "converged", "status", "time_s"]
    print("\n" + summary[cols].to_string(index=False))
    print(f"\n已保存 {len(summary)} 组结果到 {results_dir}")


if __name__ == "__main__":
    main()
