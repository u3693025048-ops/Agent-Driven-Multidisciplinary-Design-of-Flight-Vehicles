# AIM-7 麻雀 JSBSim 弹道可视化

在本机部署 JSBSim（Python 绑定）运行 AIM-7 的六自由度弹道，并输出轨迹图与动画。

![弹道剖面](fig_trajectory_profile.png)

## 一、部署

```bat
uv pip install --python sc\venv312\Scripts\python.exe jsbsim
```

装的是 **JSBSim 1.3.3**（PyPI wheel，自带 C++ 引擎 `_jsbsim.pyd` 与模型数据），
`jsbsim.FGFDMExec(root_dir)` 即可无头运行，无需单独编译或 GUI。

## 二、弹体模型

`data/aircraft/aim7/aim7.xml` 由 `build_aim7_fdm.py` 自动生成：

| 项 | 来源 / 数值 |
| --- | --- |
| 质量 | 231.34 kg（结构模型 `modal_results.json`） |
| 惯量 | Ixx 3.748、Iyy = Izz 207.0 kg·m² |
| 参考量 | S = 0.032365 m²、c = 0.203 m（与 SU2 表一致） |
| 升力/阻力/俯仰力矩 | SU2 计算表，二维查表（Mach × α，α 按对称性补到 ±6°） |
| 俯仰阻尼 | Cmq = −14（工程估计） |
| 舵效 | Cmδ = +12 /rad，舵偏限 ±15° |
| 推力 | `external_reactions` 沿弹体 X 轴，助推 27 kN/3.5 s + 续航 7 kN/6.0 s |

二维气动表已逐点校验：在 Ma 1.9/α4°、Ma 2.5/α2°、Ma 0.9/α6°、Ma 3.5/α2° 等
工况下，JSBSim 查表结果与 SU2 参考值偏差 **< 0.3%**。

## 三、仿真场景与结果

15 km 高空、Ma 0.9、仰角 12° 发射，姿态保持至 12 s，随后无控惯性飞行。

![状态历程](fig_flight_history.png)

| 指标 | 数值 |
| --- | --- |
| 飞行时间 | 104.0 s |
| 峰值马赫 | **2.45**（烧尽时刻 9.5 s） |
| 弹道顶点 | 16.8 km（t = 26.8 s） |
| 射程 | 50.5 km |
| 峰值动压 | 165 kPa |
| 最大攻角 | 3.7° |

峰值马赫 2.45 与工况表里 A2/B2 的 peakMa 2.47–2.55 吻合，说明气动表 +
推力时序的组合是合理的。

![3D 弹道](fig_trajectory_3d.png)

动画：`aim7_flight.gif`（20 fps，沿弹道推进并实时显示 t / Ma / h / q）。

## 三之二、真几何 3D 动画

![3D 飞行](fig_3d_flight_snapshot.png)

`animate_3d_pil.py` 用 `sparrow/aim7_sparrow.stl` 的**整机网格**（18 864 三角形，
全量不抽稀）沿 JSBSim 记录的位置与俯仰姿态飞行，自写透视投影 + z-buffer 光栅化：

- 追逐视角相机（随速度矢量、含侧向偏移）
- 天空渐变、地面 5 km 网格、距离雾
- 平光着色（法向·光照）、弹体轮廓线
- 尾迹、HUD（t / Ma / h）

输出 `aim7_3d_flight.gif`（80 帧，900×520）。弹体在 50 km 尺度下不可见，
按 **×420** 放大显示，画面左下角已标注。

> 先前用 matplotlib 3D 版本的 `animate_3d.py` 在这套网格上会把面片画成大片平板
> （3D 集合的深度排序问题），已改用 z-buffer 版本，matplotlib 版本仅作留档。


## 四、文件

| 文件 | 说明 |
| --- | --- |
| `build_aim7_fdm.py` | 生成 JSBSim 模型 XML（气动表来自 SU2） |
| `data/aircraft/aim7/aim7.xml` | 弹体模型 |
| `test_fdm.py` | 加载校验 + 气动表逐点比对 |
| `run_aim7_flight.py` | 弹道仿真，输出 `flight_log.csv` |
| `plot_trajectory.py` | 剖面图、状态历程图、动画 |
| `plot_3d.py` | 3D 弹道视图 |
| `flight_log.csv` | 10 394 步完整状态（t / 位置 / Ma / α / q / 推力 / 舵偏） |

## 五、局限

- **质量恒定**：未按推进剂消耗减重（231 kg 全程），会低估末段速度；
  JSBSim 的 external_reactions 不联动质量，需要的话得改用真实发动机模型。
- **无制导**：纯弹道，不含导引头/比例导引，因此不能复现拦截脱靶量。
- **俯仰阻尼取 Cmq = −14**，属工程估计。该弹 Iyy 大、参考弦长小，短周期模态
  本就轻阻尼，烧尽后攻角衰减较慢（图中 12–40 s 的振荡），是这一参数的直接体现。
- 阻力沿用 Euler 表，含闭合喷管腔底阻，偏保守。
