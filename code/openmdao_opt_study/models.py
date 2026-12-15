"""OpenMDAO 组件与模型定义。

每个被优化的组件都会把所有模型调用记录到 ``self.trace``，因此可以在
不依赖 SQLite 记录器的情况下统计真实模型调用次数并绘制收敛曲线。
"""
from __future__ import annotations

import sys
from pathlib import Path

# 让脚本在未安装 openmdao 的机器上也能直接运行（依赖随项目一起提供）
_DEPS = Path(__file__).resolve().parent / "_deps"
if _DEPS.exists() and str(_DEPS) not in sys.path:
    sys.path.insert(0, str(_DEPS))

import numpy as np
import openmdao.api as om

from functions import (
    disk,
    disk_con,
    disk_con_grad,
    disk_grad,
    paraboloid,
    paraboloid_grad,
    rosenbrock,
    rosenbrock_grad,
)


class Paraboloid(om.ExplicitComponent):
    """f = (x-3)^2 + x*y + (y+4)^2 - 3"""

    def setup(self):
        self.add_input("x", 0.0)
        self.add_input("y", 0.0)
        self.add_output("f", 0.0)
        self.declare_partials("f", ["x", "y"])
        self.trace = []

    def compute(self, inputs, outputs):
        x = float(inputs["x"][0])
        y = float(inputs["y"][0])
        f = float(paraboloid(x, y))
        outputs["f"] = f
        self.trace.append((x, y, f))

    def compute_partials(self, inputs, J):
        x = float(inputs["x"][0])
        y = float(inputs["y"][0])
        dfdx, dfdy = paraboloid_grad(x, y)
        J["f", "x"] = dfdx
        J["f", "y"] = dfdy


class Rosenbrock(om.ExplicitComponent):
    """f = (1-x)^2 + 100*(y-x^2)^2"""

    def setup(self):
        self.add_input("x", 0.0)
        self.add_input("y", 0.0)
        self.add_output("f", 0.0)
        self.declare_partials("f", ["x", "y"])
        self.trace = []

    def compute(self, inputs, outputs):
        x = float(inputs["x"][0])
        y = float(inputs["y"][0])
        f = float(rosenbrock(x, y))
        outputs["f"] = f
        self.trace.append((x, y, f))

    def compute_partials(self, inputs, J):
        x = float(inputs["x"][0])
        y = float(inputs["y"][0])
        dfdx, dfdy = rosenbrock_grad(x, y)
        J["f", "x"] = dfdx
        J["f", "y"] = dfdy


class DiskProblem(om.ExplicitComponent):
    """min (x-2)^2 + (y-2)^2  s.t.  x^2 + y^2 - 1 <= 0"""

    def setup(self):
        self.add_input("x", 0.0)
        self.add_input("y", 0.0)
        self.add_output("f", 0.0)
        self.add_output("con", 0.0)
        self.declare_partials("f", ["x", "y"])
        self.declare_partials("con", ["x", "y"])
        self.trace = []

    def compute(self, inputs, outputs):
        x = float(inputs["x"][0])
        y = float(inputs["y"][0])
        f = float(disk(x, y))
        con = float(disk_con(x, y))
        outputs["f"] = f
        outputs["con"] = con
        self.trace.append((x, y, f, con))

    def compute_partials(self, inputs, J):
        x = float(inputs["x"][0])
        y = float(inputs["y"][0])
        dfdx, dfdy = disk_grad(x, y)
        dcdx, dcdy = disk_con_grad(x, y)
        J["f", "x"] = dfdx
        J["f", "y"] = dfdy
        J["con", "x"] = dcdx
        J["con", "y"] = dcdy


# ---------------------------------------------------------------------------
# Sellar 多学科模型
# ---------------------------------------------------------------------------
class SellarDiscipline1(om.ExplicitComponent):
    def setup(self):
        self.add_input("z", val=np.zeros(2))
        self.add_input("x", 0.0)
        self.add_input("y2", 1.0)
        self.add_output("y1", 1.0)
        self.declare_partials("y1", ["z", "x", "y2"])

    def compute(self, inputs, outputs):
        z = inputs["z"]
        outputs["y1"] = z[0] ** 2 + z[1] + inputs["x"][0] - 0.2 * inputs["y2"][0]

    def compute_partials(self, inputs, J):
        z = inputs["z"]
        J["y1", "z"] = np.array([[2.0 * z[0], 1.0]])
        J["y1", "x"] = 1.0
        J["y1", "y2"] = -0.2


class SellarDiscipline2(om.ExplicitComponent):
    def setup(self):
        self.add_input("z", val=np.zeros(2))
        self.add_input("y1", 1.0)
        self.add_output("y2", 1.0)
        self.declare_partials("y2", ["z", "y1"])

    def compute(self, inputs, outputs):
        z = inputs["z"]
        outputs["y2"] = np.sqrt(inputs["y1"][0]) + z[0] + z[1]

    def compute_partials(self, inputs, J):
        J["y2", "z"] = np.array([[1.0, 1.0]])
        J["y2", "y1"] = 0.5 / np.sqrt(inputs["y1"][0])


class SellarObjective(om.ExplicitComponent):
    def setup(self):
        self.add_input("x", 0.0)
        self.add_input("z", val=np.zeros(2))
        self.add_input("y1", 1.0)
        self.add_input("y2", 1.0)
        self.add_output("obj", 0.0)
        self.declare_partials("obj", ["x", "z", "y1", "y2"])

    def compute(self, inputs, outputs):
        x = inputs["x"][0]
        z = inputs["z"]
        y1 = inputs["y1"][0]
        y2 = inputs["y2"][0]
        outputs["obj"] = x ** 2 + z[1] + y1 + np.exp(-y2)

    def compute_partials(self, inputs, J):
        x = inputs["x"][0]
        z = inputs["z"]
        y2 = inputs["y2"][0]
        J["obj", "x"] = 2.0 * x
        J["obj", "z"] = np.array([[0.0, 1.0]])
        J["obj", "y1"] = 1.0
        J["obj", "y2"] = -np.exp(-y2)


class SellarMDA(om.Group):
    """Sellar 两学科耦合系统，使用非线性块 Gauss-Seidel 求解耦合变量。"""

    def setup(self):
        self.add_subsystem("d1", SellarDiscipline1(), promotes=["x", "z", "y1", "y2"])
        self.add_subsystem("d2", SellarDiscipline2(), promotes=["z", "y1", "y2"])
        self.nonlinear_solver = om.NonlinearBlockGS(
            maxiter=50, atol=1e-10, rtol=1e-10, iprint=0
        )
        self.add_subsystem(
            "obj_cmp", SellarObjective(), promotes=["x", "z", "y1", "y2", "obj"]
        )
        self.add_subsystem(
            "con_cmp1", om.ExecComp("con1 = 3.16 - y1"), promotes=["y1", "con1"]
        )
        self.add_subsystem(
            "con_cmp2", om.ExecComp("con2 = y2 - 24.0"), promotes=["y2", "con2"]
        )
        self.set_input_defaults("x", 1.0)
        self.set_input_defaults("z", np.array([5.0, 2.0]))
