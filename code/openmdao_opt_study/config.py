"""算例与算法配置。"""
from __future__ import annotations

import math

# 已知最优解（用于计算收敛误差）
FSTAR_PARABOLOID = -82.0 / 3.0
FSTAR_ROSENBROCK = 0.0
FSTAR_DISK = 2.0 * (2.0 - math.sqrt(2.0) / 2.0) ** 2
FSTAR_SELLAR = 3.183393951730385

CASES = {
    "paraboloid": {
        "cn": "抛物面函数（无约束）",
        "short": "Paraboloid",
        "kind": "2d",
        "fstar": FSTAR_PARABOLOID,
        "xstar": (20.0 / 3.0, -22.0 / 3.0),
        "start": (1.0, 1.0),
        "bounds": ((-20.0, 20.0), (-20.0, 20.0)),
        "algos": ["SLSQP", "L-BFGS-B", "Nelder-Mead", "COBYLA", "Powell", "GA", "DE"],
        "xlim": (-4.0, 14.0),
        "ylim": (-14.0, 8.0),
        "tol": 1e-4,
        "note": "光滑凸二次函数，用于比较梯度法、无导数局部法与全局算法。",
    },
    "rosenbrock": {
        "cn": "Rosenbrock 香蕉谷（无约束）",
        "short": "Rosenbrock",
        "kind": "2d",
        "fstar": FSTAR_ROSENBROCK,
        "xstar": (1.0, 1.0),
        "start": (-1.2, 1.0),
        "bounds": ((-2.0, 2.0), (-2.0, 2.0)),
        "algos": ["SLSQP", "L-BFGS-B", "Nelder-Mead", "DE"],
        "xlim": (-2.0, 2.0),
        "ylim": (-2.0, 2.0),
        "tol": 1e-4,
        "note": "狭长弯曲谷底，用于检验算法沿谷底推进的能力。",
    },
    "disk": {
        "cn": "圆域约束二次规划",
        "short": "Constrained disk",
        "kind": "2d",
        "fstar": FSTAR_DISK,
        "xstar": (math.sqrt(2.0) / 2.0, math.sqrt(2.0) / 2.0),
        "start": (0.0, 0.0),
        "bounds": ((-2.0, 2.0), (-2.0, 2.0)),
        "algos": ["SLSQP", "COBYLA"],
        "xlim": (-1.6, 1.6),
        "ylim": (-1.6, 1.6),
        "tol": 1e-4,
        "note": "带非线性不等式约束，最优解位于约束边界上。",
    },
    "sellar": {
        "cn": "Sellar 多学科优化（MDO）",
        "short": "Sellar MDO",
        "kind": "sellar",
        "fstar": FSTAR_SELLAR,
        "start": {"x": 1.0, "z": (5.0, 2.0)},
        "algos": ["SLSQP", "COBYLA"],
        "tol": 1e-3,
        "note": "两个耦合学科 + 非线性块 Gauss-Seidel 求解，检验 MDO 场景。",
    },
}

ALGOS = {
    "SLSQP": {
        "cn": "SLSQP",
        "family": "梯度类",
        "color": "#1f4e79",
        "marker": "o",
        "file": "slsqp",
    },
    "L-BFGS-B": {
        "cn": "L-BFGS-B",
        "family": "梯度类",
        "color": "#2e8b57",
        "marker": "s",
        "file": "lbfgsb",
    },
    "Nelder-Mead": {
        "cn": "Nelder-Mead",
        "family": "无导数局部",
        "color": "#e07b00",
        "marker": "^",
        "file": "nelder_mead",
    },
    "COBYLA": {
        "cn": "COBYLA",
        "family": "无导数局部",
        "color": "#c0392b",
        "marker": "v",
        "file": "cobyla",
    },
    "Powell": {
        "cn": "Powell",
        "family": "无导数局部",
        "color": "#7b4fa0",
        "marker": "D",
        "file": "powell",
    },
    "GA": {
        "cn": "遗传算法 GA",
        "family": "全局/群体",
        "color": "#8b5a2b",
        "marker": "P",
        "file": "ga",
    },
    "DE": {
        "cn": "差分进化 DE",
        "family": "全局/群体",
        "color": "#008c95",
        "marker": "X",
        "file": "de",
    },
}

# 每个算例的求解器预算。局部算法到达容差即停止；GA/DE 使用固定预算。
DRIVER_CFG = {
    "paraboloid": {
        "tol": 1e-10,
        "maxiter": 3000,
        "ga": {"max_gen": 200, "pop_size": 40, "bits": 20, "gray": True},
        "de": {"max_gen": 120, "pop_size": 20},
    },
    "rosenbrock": {
        "tol": 1e-10,
        "maxiter": 4000,
        "ga": {"max_gen": 200, "pop_size": 40, "bits": 20, "gray": True},
        "de": {"max_gen": 100, "pop_size": 20},
    },
    "disk": {
        "tol": 1e-10,
        "maxiter": 3000,
        "ga": {"max_gen": 200, "pop_size": 40, "bits": 20, "gray": True},
        "de": {"max_gen": 100, "pop_size": 20},
    },
    "sellar": {
        "tol": 1e-9,
        "maxiter": 2000,
        "ga": {"max_gen": 200, "pop_size": 40, "bits": 20, "gray": True},
        "de": {"max_gen": 100, "pop_size": 20},
    },
}

SEED = 7
