"""解析函数定义：模型、梯度与约束。

模型和绘图脚本共用这里的公式，保证仿真结果与等值线图一致。
所有函数都支持 numpy 数组（向量化）。
"""
from __future__ import annotations

import numpy as np


# ---------------------------------------------------------------------------
# 1) 二次抛物面（OpenMDAO 官方入门算例的经典形式）
#    f = (x - 3)^2 + x*y + (y + 4)^2 - 3
#    最优解 x* = 20/3, y* = -22/3, f* = -82/3
# ---------------------------------------------------------------------------
def paraboloid(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    return (x - 3.0) ** 2 + x * y + (y + 4.0) ** 2 - 3.0


def paraboloid_grad(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    return 2.0 * (x - 3.0) + y, x + 2.0 * (y + 4.0)


# ---------------------------------------------------------------------------
# 2) Rosenbrock 香蕉谷函数
#    f = (1 - x)^2 + 100*(y - x^2)^2,  f* = 0 at (1, 1)
# ---------------------------------------------------------------------------
def rosenbrock(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    return (1.0 - x) ** 2 + 100.0 * (y - x ** 2) ** 2


def rosenbrock_grad(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    dfdx = -2.0 * (1.0 - x) - 400.0 * x * (y - x ** 2)
    dfdy = 200.0 * (y - x ** 2)
    return dfdx, dfdy


# ---------------------------------------------------------------------------
# 3) 圆域约束二次规划
#    min f = (x-2)^2 + (y-2)^2   s.t.  x^2 + y^2 <= 1
#    最优解 (sqrt(2)/2, sqrt(2)/2), f* = 2*(2 - sqrt(2)/2)^2
# ---------------------------------------------------------------------------
def disk(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    return (x - 2.0) ** 2 + (y - 2.0) ** 2


def disk_grad(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    return 2.0 * (x - 2.0), 2.0 * (y - 2.0)


def disk_con(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    return x * x + y * y - 1.0


def disk_con_grad(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    return 2.0 * x, 2.0 * y


# ---------------------------------------------------------------------------
# 4) Sellar 多学科优化问题（Sellar, Batill & Renaud, 1996）
#    y1 = z1^2 + z2 + x - 0.2*y2
#    y2 = sqrt(y1) + z1 + z2
#    min obj = x^2 + z2 + y1 + exp(-y2)
#    s.t. g1 = 3.16 - y1 <= 0,  g2 = y2 - 24 <= 0
# ---------------------------------------------------------------------------
SELLAR_FSTAR = 3.183393951730385


def sellar_objective(x, z1, z2, y1, y2):
    x = np.asarray(x, dtype=float)
    z2 = np.asarray(z2, dtype=float)
    y1 = np.asarray(y1, dtype=float)
    y2 = np.asarray(y2, dtype=float)
    return x ** 2 + z2 + y1 + np.exp(-y2)
