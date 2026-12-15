# 运行实验（按论文顺序）

所有命令都在**包根目录**执行。输出默认写到 `code/exp/out/`；包内已附一份历史结果在 `data/exp_out/` 便于对照。

## 1. 环境自检

```powershell
python verify_env.py
```

## 2. 核心实验（无需外部 CAE）

| 顺序 | 命令 | 产物 | 论文位置 |
|---|---|---|---|
| 1 | `node code/exp/e1_conditions.mjs` | `e1_conditions.json`（53 工况池） | 4.1 / 条件池 |
| 2 | `node code/exp/e2_optimize.mjs` | `e2_optimize.json`（22 步优化历史） | Figure 14、4.2.2 |
| 3 | `node code/exp/e3_arms.mjs` | `e3_arms.json`（等预算多策略对比） | 4.2.3 / Figure 15 相关 |
| 4 | `node code/exp/e4_ablation.mjs` | `e4_ablation.json`（机制消融） | 4.3 |
| 5 | `node code/exp/library_sim.mjs` | `library_sim.json`（经验库+门禁决策级仿真） | Figure 16/17、Table 5 机制 |
| 6 | `python code/exp/evolution_ablation.py` | `evolution_ablation.json`（10 代演化 + skill 层） | Table 6/7 |
| 7 | `node code/exp/e7_maps.mjs` | `e7_maps.json`（耦合图） | 4.2.3 |
| 8 | `node code/exp/e8_gap.mjs` | `e8_gap.json`（held-out 迁移） | Figure 17 |

一键：`powershell -ExecutionPolicy Bypass -File run_core.ps1`

后续实验（按需）：

```powershell
node code/exp/e5_sweep_faults.mjs
node code/exp/e6_crm.mjs
node code/exp/e3_arms.mjs
node code/exp/e16_revise_model.mjs
node code/exp/e17_controller_revision.mjs
node code/exp/e18_requirements.mjs
node code/exp/e19_profiles.mjs
```

## 3. 自进化经验库 + 门禁 + 分层 skill 的运行时

### 3.1 已有示范组（带预编译 FMU）

```powershell
python code/groups/measure.py --group ab-S1-gate
node code/groups/ctl.mjs --group ab-S1-gate record
node code/groups/ctl.mjs --group ab-S1-gate decide
node code/groups/ctl.mjs --group ab-S1-gate verify
```

`ab-S1-gate` 的 S1 是通道故障：`evidence.mjs` 用签名 C8+C9 选中通道修复；`ctl.mjs` 的 G1 锚点门禁在提出前拒绝锚点缺失的条目；`mdo-audit.jsonl` 是审计先于执行的记录。

`ab-M1-gate` 是混合故障（M1），可以看到多条证据的排序与一次拒绝。

### 3.2 新建组

```powershell
python code/groups/setup.py --group my-S1 --scenario S1
python code/groups/measure.py --group my-S1
node code/groups/ctl.mjs --group my-S1 record
node code/groups/ctl.mjs --group my-S1 decide
```

首次 `measure.py` 会用 `OMC_BIN` 重编 `my-S1/arm.fmu`；不装 OpenModelica 时改用 3.1 的示范组，或把 `models/fmu/arm.fmu` 复制到组目录后跳过 rebuild。

### 3.3 经验库/语法/层映射的代码位置

| 内容 | 文件 |
|---|---|
| 证据选择与排序（经验库） | `code/groups/evidence.mjs` |
| skill 声明、锚点 from/to、unit | `code/groups/repair-grammar.mjs` |
| G1 锚点门禁、审计先行、record/decide/apply/verify | `code/groups/ctl.mjs` |
| 真实评估（6 飞行 + 28 案例矩阵） | `code/groups/measure.py` |
| FMU 构建与单次飞行 | `code/groups/fmu.py` |
| 共享基准 | `code/groups/bench.py` |
| 五层映射（L1/L2/L3/RAG/DEC） | `docs/LAYER_MAP.md`、论文 Table A12 |
| 九门禁规格 | `docs/GATE_MAP.md`、论文 Table A2 |

## 4. 优化算法基准（Figure 13）

```powershell
python -m pip install openmdao
python code/openmdao_opt_study/run_study.py
python code/openmdao_opt_study/plot_results.py
```

四种算法：SLSQP、L-BFGS-B、Nelder-Mead、差分进化；结果已打包在 `data/openmdao_results/`。

## 5. 机翼域（第 5 节）

纯数据：

```powershell
python code/crm/wing_arms.py
python code/crm/wing_opt.py
```

真实链（需要 FreeCAD / Gmsh / SU2）：

```powershell
python code/crm/wing_doe.py
python code/crm/wing_opt.py
python code/crm/make_fig18_composite.py
```

Figure 19（风洞可视化）需要 Blender，渲染文件未打包。

## 6. 重画论文图

```powershell
python code/exp/make_opt_fig.py        # Figure 14
python code/exp/make_ablation_fig.py   # Table 6/7 相关
python code/exp/make_figures.py        # 多张实验图
python code/exp/fig17.py               # Figure 17
```

图表生成脚本会读 `code/exp/out/` 或 `data/exp_out/`；缺数据时先跑第 2 节。

## 7. 产物目录

- `code/exp/out/`：运行时输出（自动创建）
- `code/groups/<group>/`：每组的模型副本、FMU、`record.json`、`mdo-audit.jsonl`
- `data/exp_out/`：打包时的历史结果（只读参考）
