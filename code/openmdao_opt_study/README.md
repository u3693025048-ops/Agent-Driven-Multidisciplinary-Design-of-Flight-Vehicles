# OpenMDAO 典型优化算法仿真：模型、数据与曲线

本项目用 **OpenMDAO 3.45.2** 在 4 个典型优化模型上运行了 7 类算法，共 **15 组**优化实验。
每次模型调用（包括线搜索、梯度计算中的调用）都会记录设计变量、目标函数和约束值，因此可以画出
真实的收敛曲线、设计空间搜索路径和约束违反曲线，而不是示意图。

![汇总图](figures/fig5_summary.png)

---

## 1. 快速开始

```powershell
# 在 openmdao_opt_study 目录下
python run_all.py              # 运行全部 15 组仿真 + 生成 5 张图
python plot_results.py         # 仅根据 results/ 重新生成图
```

依赖：Python 3.14.2、OpenMDAO 3.45.2、pydoe 1.8.0、numpy 2.5.1、scipy 1.18.1、
matplotlib 3.11.2、pandas 2.3.3。`requirements.txt` 给出了可安装版本。

项目目录中已附带 `_deps/`（OpenMDAO 与 pydoe 的解压副本），脚本会自动把它加入
`sys.path`，因此在当前机器上无需联网安装即可运行。若要使用自己的环境：

```powershell
pip install -r requirements.txt
# 删除或重命名 _deps/ 后，脚本会使用环境中安装的 openmdao
```

每次完整运行约 6–9 秒（单机、单进程），结果写入 `results/`，图写入 `figures/`。

---

## 2. 四个典型模型

| 算例 | 数学形式 | 最优解 | 考察点 |
|---|---|---|---|
| `paraboloid` | $f=(x-3)^2+xy+(y+4)^2-3$ | $x^*=(20/3,\,-22/3)$，$f^*=-82/3\approx-27.3333$ | 光滑凸二次函数，算法效率基准 |
| `rosenbrock` | $f=(1-x)^2+100(y-x^2)^2$ | $x^*=(1,1)$，$f^*=0$ | 狭长弯曲谷底，考察沿谷底推进能力 |
| `disk` | $\min (x-2)^2+(y-2)^2$，s.t. $x^2+y^2\le 1$ | $x^*=(\sqrt2/2,\sqrt2/2)$，$f^*\approx3.34315$ | 非线性不等式约束，最优解在边界上 |
| `sellar` | 见下 | $f^*\approx3.183394$ | 两学科耦合的 MDO 问题 |

Sellar 多学科模型（Sellar, Batill & Renaud, 1996）：

$$
\begin{aligned}
y_1 &= z_1^2 + z_2 + x - 0.2\,y_2 \\
y_2 &= \sqrt{y_1} + z_1 + z_2 \\
\min\quad \mathrm{obj} &= x^2 + z_2 + y_1 + e^{-y_2} \\
\text{s.t.}\quad g_1 &= 3.16 - y_1 \le 0 \\
g_2 &= y_2 - 24 \le 0 \\
0 \le z_1,z_2,x &\le 10
\end{aligned}
$$

耦合变量 $(y_1,y_2)$ 用 `NonlinearBlockGS`（maxiter=50，atol=rtol=$10^{-10}$）求解。
本项目的 Sellar 最优解为 $z_1=1.977639$、$z_2=0$、$x=0$、$\mathrm{obj}=3.183394$。

所有梯度都由组件内的 `declare_partials` 解析给出，避免有限差分带来的额外调用和噪声；
因此“模型调用次数”主要反映优化器本身的迭代/线搜索代价。

---

## 3. 算法与配置

| 算法 | 类型 | OpenMDAO 驱动 | 关键设置 | 适用算例 |
|---|---|---|---|---|
| SLSQP | 梯度类，序列二次规划 | `ScipyOptimizeDriver` | tol=$10^{-10}$，maxiter=2000–4000 | 全部 |
| L-BFGS-B | 梯度类，拟牛顿 | `ScipyOptimizeDriver` | 同上 | 抛物面、Rosenbrock |
| Nelder-Mead | 无导数局部，单纯形 | `ScipyOptimizeDriver` | 同上 | 抛物面、Rosenbrock |
| COBYLA | 无导数局部，线性近似 | `ScipyOptimizeDriver` | 同上 | 抛物面、圆域约束、Sellar |
| Powell | 无导数局部，方向集 | `ScipyOptimizeDriver` | 同上 | 抛物面 |
| GA | 全局/群体，二进制遗传算法 | `SimpleGADriver` | max_gen=200，pop=40，20 bit，Gray 编码，$P_c=0.1$，$P_m=0.01$ | 抛物面 |
| DE | 全局/群体，差分进化 | `DifferentialEvolutionDriver` | max_gen=100，pop=20 | 抛物面、Rosenbrock |

随机算法统一用 seed=7：驱动侧通过 `SimpleGADriver_seed` / `DifferentialEvolutionDriver_seed`
环境变量传入，同时固定 NumPy/random 全局种子。`SimpleGADriver` 的部分变异/选择算子直接使用
全局 `np.random`，只设驱动环境变量并不足以复现，必须同时固定全局种子。
`SimpleGADriver` 和 `DifferentialEvolutionDriver` 在 OpenMDAO 3.45 中已标记 deprecated，但功能正常；
项目运行时屏蔽了弃用警告。

**关于 GA 的配置。** 二进制编码 GA 对编码方式很敏感：默认二进制编码在抛物面上 3241 次调用后误差
仍在 $10^{-1}$ 量级；改用 Gray 编码（消除相邻整数的 Hamming 悬崖）并把分辨率提高到 20 bit 后，
误差降到约 $5\times10^{-8}$。代价是需要 8041 次模型调用。

**关于 Rosenbrock 未列 GA。** 预实验表明，同一套 GA 配置在 Rosenbrock 上换用不同随机种子，
最终误差可在 $10^{-5}$ 到 $10^{-1}$ 之间变化（相差约四个数量级）；单条曲线不足以代表 GA 的性能。
因此该算例的全局算法只保留可复现的 DE，局部/无导数算法与 DE 对比。

**关于 BFGS。** OpenMDAO 对设计变量做自动缩放后，BFGS 在本算例上反复出现
line-search precision loss（直接调用 scipy 的 BFGS 只需 10 次迭代），为保证对比公平，
拟牛顿类由 L-BFGS-B 代表，未把 BFGS 纳入正式结果。

---

## 4. 结果

### 4.1 抛物面函数：梯度法 vs 无导数法 vs 全局法

![图 1 抛物面函数](figures/fig1_paraboloid.png)

| 算法 | 模型调用次数 | 最终误差 $\lvert f-f^*\rvert$ | 耗时/s |
|---|---:|---:|---:|
| L-BFGS-B | 8 | 0 | 0.02 |
| SLSQP | 9 | $3.6\times10^{-15}$ | 0.02 |
| COBYLA | 89 | $1.1\times10^{-14}$ | 0.24 |
| Nelder-Mead | 180 | $7.1\times10^{-15}$ | 0.06 |
| Powell | 256 | $3.6\times10^{-15}$ | 0.06 |
| DE | 2421 | $7.1\times10^{-15}$ | 0.49 |
| GA | 8041 | $4.8\times10^{-8}$ | 3.12 |

要点：

- 解析梯度 + 二次模型使 L-BFGS-B/SLSQP 在 8–9 次调用内到达机器精度；这是光滑凸问题的“上限效率”。
- COBYLA 只用 89 次，Nelder-Mead 180 次，Powell 256 次，均达到 $10^{-14}$ 以下；
  无导数局部法在低维光滑问题上依然可靠，但比梯度法多 1–2 个数量级。
- DE 需要 2421 次才能到 $10^{-14}$，GA 需要 8041 次才到 $5\times10^{-8}$；全局算法用数量级更多的
  模型调用换取“不需要梯度、不依赖初值”的鲁棒性。
- 图 1(b) 中 GA/DE 的浅色点是种群采样点，虚线是“历史最优个体”轨迹；虚线出现大跨度跳跃是
  因为最优个体在不同代之间发生了替换，并不代表算法沿直线移动。

### 4.2 Rosenbrock 函数：狭长谷底

![图 2 Rosenbrock 函数](figures/fig2_rosenbrock.png)

| 算法 | 模型调用次数 | 最终误差 $\lvert f-f^*\rvert$ | 耗时/s |
|---|---:|---:|---:|
| L-BFGS-B | 47 | $2.1\times10^{-15}$ | 0.05 |
| SLSQP | 51 | $5.8\times10^{-12}$ | 0.03 |
| Nelder-Mead | 250 | $6.8\times10^{-22}$ | 0.05 |
| DE | 2021 | $1.8\times10^{-14}$ | 0.42 |

要点：

- 谷底是弯曲的窄带，但本算例只有 2 个设计变量，局部算法仍能在 50 次左右沿谷底到达最优点；
  Nelder-Mead 的 250 次调用换来 $10^{-22}$ 的精度，说明单纯形在低维弯曲谷底上并不“笨”。
- DE 用 2021 次调用获得 $10^{-14}$，主要价值是全局性：它的初始种群覆盖整个 $[-2,2]^2$，
  不依赖初值 $(-1.2,1)$ 的选择；图 2(a) 中虚线轨迹的跳跃对应种群最优个体的更新。
- 这条曲线也说明：**全局算法并不总是更“准”**。在低维、可微、初值合理的场景，局部算法用 1/40
  的调用量就能得到更高精度；全局算法的优势在于多峰、初值未知或需要跳出局部解的场景。

### 4.3 圆域约束二次规划：约束边界

![图 3 圆域约束二次规划](figures/fig3_constrained_disk.png)

| 算法 | 模型调用次数 | 最终误差 $\lvert f-f^*\rvert$ | 最终约束违反 | 耗时/s |
|---|---:|---:|---:|---:|
| SLSQP | 30 | $3.9\times10^{-10}$ | $2.1\times10^{-10}$ | 0.03 |
| COBYLA | 83 | $8.9\times10^{-16}$ | 0 | 0.21 |

要点：

- 无约束最优解是 $(2,2)$，在圆外；SLSQP 的路径先奔向 $(2,2)$，撞到约束边界后沿边界回到
  $(0.7071,0.7071)$。图 3(c) 的约束违反曲线清楚显示了这次“先违反、后修复”的过程。
- COBYLA 不显式使用梯度，路径更贴近可行域，但需要 83 次调用；它最终的约束违反为 0，
  目标误差为 $10^{-15}$ 量级。
- 约束问题的评价不能只看目标函数：SLSQP 的 $f$ 误差 $3.9\times10^{-10}$、约束违反
  $2.1\times10^{-10}$，在工程容差内可认为同时满足；若把约束违反单独画出来，
  可以看到无导数法在迭代中会反复穿越约束边界（图 3(c) 的锯齿）。

### 4.4 Sellar 多学科优化

![图 4 Sellar 多学科优化](figures/fig4_sellar.png)

| 算法 | 模型调用次数 | 最终目标 | 误差 | 耗时/s |
|---|---:|---:|---:|---:|
| SLSQP | 14 | 3.183394 | $7.8\times10^{-11}$ | 0.70 |
| COBYLA | 32 | 3.183394 | $7.8\times10^{-9}$ | 1.07 |

要点：

- Sellar 的目标函数需要先求解两个学科的耦合；每次优化器调用都包含一次 MDA 求解。
  SLSQP 只用 14 次调用就收敛，COBYLA 用 32 次；两者都到达 $z_1=1.977639$、$z_2\approx0$、$x\approx0$。
- 图 4(b) 中 SLSQP 的 $z_1$ 从 5 快速下降到 2 附近，$z_2$ 从 2 降到 0，$x$ 从 1 降到 0；
  COBYLA 的轨迹是阶梯状且更晚才稳定，符合无导数方法在耦合系统中的行为。
- 这个算例说明 OpenMDAO 的 MDO 工作流：`Group` 内用非线性求解器收敛耦合，外层用优化驱动
  调整设计变量；目标/约束的梯度可以通过伴随或解析偏导传播，不必对 MDA 做有限差分。

### 4.5 全部 15 组结果

![图 5 汇总](figures/fig5_summary.png)

| 算例 | 算法 | 调用次数 | 最终 $f$ | $\lvert f-f^*\rvert$ | 耗时/s |
|---|---|---:|---:|---:|---:|
| 抛物面 | SLSQP | 9 | -27.333333 | $3.6\times10^{-15}$ | 0.02 |
| 抛物面 | L-BFGS-B | 8 | -27.333333 | 0 | 0.02 |
| 抛物面 | Nelder-Mead | 180 | -27.333333 | $7.1\times10^{-15}$ | 0.06 |
| 抛物面 | COBYLA | 89 | -27.333333 | $1.1\times10^{-14}$ | 0.24 |
| 抛物面 | Powell | 256 | -27.333333 | $3.6\times10^{-15}$ | 0.06 |
| 抛物面 | GA | 8041 | -27.333333 | $4.8\times10^{-8}$ | 3.12 |
| 抛物面 | DE | 2421 | -27.333333 | $7.1\times10^{-15}$ | 0.49 |
| Rosenbrock | SLSQP | 51 | $5.8\times10^{-12}$ | $5.8\times10^{-12}$ | 0.03 |
| Rosenbrock | L-BFGS-B | 47 | $2.1\times10^{-15}$ | $2.1\times10^{-15}$ | 0.05 |
| Rosenbrock | Nelder-Mead | 250 | $6.8\times10^{-22}$ | $6.8\times10^{-22}$ | 0.05 |
| Rosenbrock | DE | 2021 | $1.8\times10^{-14}$ | $1.8\times10^{-14}$ | 0.42 |
| 圆域约束 | SLSQP | 30 | 3.343146 | $3.9\times10^{-10}$ | 0.03 |
| 圆域约束 | COBYLA | 83 | 3.343146 | $8.9\times10^{-16}$ | 0.21 |
| Sellar | SLSQP | 14 | 3.183394 | $7.8\times10^{-11}$ | 0.70 |
| Sellar | COBYLA | 32 | 3.183394 | $7.8\times10^{-9}$ | 1.07 |

合计 13 532 次模型调用，单进程总墙钟时间约 7 秒。墙钟时间受 OpenMDAO 报告/驱动开销影响较大，
更适合作为量级参考；**模型调用次数**是更公平的算法成本指标。

---

## 5. 主要结论

1. **光滑低维问题上，梯度法是效率天花板。** 抛物面 8–9 次、Rosenbrock 47–51 次即可到
   $10^{-11}$ 以下；无导数局部法需要 1–2 个数量级更多调用，全局法需要 2–3 个数量级。
2. **无导数局部法仍然很实用。** COBYLA/Nelder-Mead/Powell 在 2–3 维问题上用几十到几百次
   调用就能达到 $10^{-14}$，适合梯度难以获得或代码只能“黑箱”调用的场景。
3. **全局算法的价值在鲁棒性，不在精度/成本。** DE 在抛物面上用 2421 次调用达到 $10^{-14}$，
   在 Rosenbrock 上用 2021 次达到 $10^{-14}$；GA 需要 8041 次才到 $5\times10^{-8}$，且对编码/种子敏感。
   若问题多峰、初值未知，这些额外代价是值得的；若问题是凸的、初值合理，局部法更划算。
4. **约束问题要同时看目标与可行性。** SLSQP 会短暂进入不可行域再修复，COBYLA 更贴近可行域
   但迭代更多；最终两者都满足约束，工程上应同时报告目标误差和约束违反量。
5. **MDO 场景中，优化器与耦合求解器是两层循环。** Sellar 的 14 次优化调用背后是 14 次（或更多）
   MDA 求解；在 OpenMDAO 中把耦合收敛交给 `NonlinearBlockGS`，外层优化器只“看到”收敛后的响应，
   这是典型的分层 MDO 工作流。

---

## 6. 复现性与局限

- **随机性**：GA/DE 用固定种子 7；单次运行不能代表随机算法的分布。若用于论文级比较，建议每个
  随机算法跑 10–30 个种子，报告中位数/均值与置信带。GA 在 Rosenbrock 上的种子敏感性已在第 3 节说明。
- **单进程、无并行**：OpenMDAO 的并行（PETSc/MPI）和并行 DOE 未启用；墙钟时间只反映本机单进程。
- **模型调用计数**：二维算例通过组件 `compute()` 的调用次数统计，包含线搜索/梯度评估；
  Sellar 通过驱动记录器统计每次优化器调用的模型求解次数。两者都是“模型执行次数”的一致口径。
- **未使用 pyOptSparse/pymoo**：本机没有安装 pyOptSparse（SNOPT/NLPQL 等商业优化器）和 pymoo；
  因此只使用 OpenMDAO 内置的 scipy 驱动与自带的 GA/DE 驱动。`SimpleGADriver`/`DifferentialEvolutionDriver`
  在 3.45 已 deprecated，长期项目建议迁移到 `pymooDriver`。
- **BFGS**：因自动缩放坐标下的 line-search precision loss 未纳入，拟牛顿类以 L-BFGS-B 代表。
- **Sellar 的约束**：只使用文档中的标准两条不等式约束；若加入更多学科约束，最优解和调用次数会变化。

---

## 7. 文件与数据字典

```
openmdao_opt_study/
├─ run_all.py            # 一键运行
├─ run_study.py          # 定义并运行 15 组优化，写 results/
├─ plot_results.py       # 读取 results/，生成 figures/
├─ models.py             # OpenMDAO 组件（抛物面、Rosenbrock、圆域约束、Sellar）
├─ functions.py          # 解析函数、梯度、约束（模型与绘图共用）
├─ config.py             # 算例、算法、驱动配置
├─ requirements.txt
├─ _deps/                # 随项目附带的 OpenMDAO 3.45.2 + pydoe（可删除）
├─ results/
│  ├─ summary.csv        # 15 组汇总指标
│  ├─ meta.json          # 版本、环境、配置、日志尾部
│  ├─ paraboloid__*.csv  # 逐次模型调用数据
│  ├─ rosenbrock__*.csv
│  ├─ disk__*.csv
│  └─ sellar__*.csv
└─ figures/
   ├─ fig1_paraboloid.png
   ├─ fig2_rosenbrock.png
   ├─ fig3_constrained_disk.png
   ├─ fig4_sellar.png
   └─ fig5_summary.png
```

**`results/summary.csv` 列**：`case, case_cn, algo, algo_cn, family, evals, driver_iters,
f_final, f_best, f_star, abs_err, rel_err, feasible, con_final, converged, status, time_s,
x_final, y_final, z1_final, z2_final, xstart, ystart`。

**二维逐次数据列**：`eval, x, y, f, [con], fbest, xbest, ybest`。
`fbest` 是截至当前调用的历史最优目标值，`xbest/ybest` 对应该最优值的位置。

**Sellar 逐次数据列**：`eval, x, z1, z2, obj, con1, con2, fbest`。
Sellar 的驱动记录器只保存设计变量和响应，因此没有保存中间耦合变量 $y_1,y_2$。

---

## 8. 参考

1. Gray, J. S., Hwang, J. T., Martins, J. R. R. A., Moore, K. T., & Naylor, B. A. (2019).
   OpenMDAO: An open-source framework for multidisciplinary design, analysis, and optimization.
   *Structural and Multidisciplinary Optimization*, 59, 1075–1104.
2. Sellar, R. S., Batill, S. M., & Renaud, J. E. (1996). Response surface based, concurrent
   subspace optimization for multidisciplinary system design. *AIAA Paper 96-0714*.
3. Rosenbrock, H. H. (1960). An automatic method for finding the greatest or least value of a
   function. *The Computer Journal*, 3(3), 175–184.
4. OpenMDAO Documentation: Sellar Problem, Paraboloid Tutorial, ScipyOptimizeDriver,
   SimpleGADriver / DifferentialEvolutionDriver.
