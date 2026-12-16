# SCI2 论文实验便携包

> **Release v1.3.1 (2026-12-15)** — 与本稿修订配套的归档版本。英文说明见 `README_EN.md`，版本与增量见 `VERSION`、`RELEASE_NOTES.md`；`checksums.sha256` 列出全部文件校验和。本版包含 372 条运行记录（四臂主电池 128、三模型跨模型集 144、Reflexion 提示记忆基线 20、空库生长/匹配静态集 40、门禁反事实阴影集 40），以及 D = 0.203 m 链优化、SU2 机翼修复点、模型版本与溯源记录。

自进化经验库 + 设计门禁 + 分层 skill 的论文实验代码、模型和数据，用于迁移到另一台电脑的 DeepSeek Harness 上复跑。

包内代码保持工作区原布局（`code/`、`data/`、`models/`），因此实验驱动的相对导入（`../missile-mdo/lib/...`）可以直接工作。**所有命令都在包根目录执行**，脚本用 `process.cwd()` 定位路径。

## 一、包内容

| 目录 | 内容 |
|---|---|
| `code/missile-mdo/` | DSH 插件：九个学科能力单元 + 双状态动态编排控制器 + `mdo_*` 工具 + 面板 |
| `code/exp/` | 论文实验驱动（E1–E19）、经验库/门禁决策级仿真、库演化与 skill 层消融、绘图脚本 |
| `code/exp/battery/` | 四臂 FMU 电池（4 臂 × 4 场景 × 8 次，共 128 条记录）、三模型跨模型对齐集（144 条，温度 0.6）、空库生长/匹配静态集（20 + 20 条）、门禁反事实阴影集（40 条），以及 as-run 组文件 |
| `code/exp/reflection_baseline/` | Reflexion 风格提示记忆基线：运行器、20 条原始记录与逐场景反思记忆 |
| `code/exp/m7/` | D = 0.203 m 链优化、CEP 扫描、起点/有限差分检查与推进剂-CEP 扫描 |
| `code/exp/wing_repair/` | 实测的 SU2 机翼修复点 |
| `code/groups/` | 修复域运行时：`ctl.mjs`（record/decide/apply/verify，G1 锚点门禁 + 审计先行）、`evidence.mjs`（经验库证据与排序）、`repair-grammar.mjs`（skill 声明/锚点）、`measure.py`（真实 FMU 评估）、`setup.py`、`bench.py`、`fmu.py` |
| `code/groups/ab-S1-gate/`、`ab-M1-gate/` | 两个已跑通的示范组（含 `record.json`、`mdo-audit.jsonl`、预编译 `arm.fmu`） |
| `code/crm/` | 机翼域：CRM 几何/网格/SU2 脚本、DoE、优化、四臂实验、图 18/19 生成脚本 |
| `code/openmdao_opt_study/` | 四种优化算法基准（SLSQP / L-BFGS-B / Nelder-Mead / DE），Figure 13 |
| `code/sysml/`、`code/matlab_model/`、`code/jsbsim/`、`code/structure/` | 需求模型、结构模型、六自由度模型与结构数据 |
| `models/` | AIM7 Modelica 包（`models/AIM7`）、预编译 FMU（`models/fmu/arm.fmu`） |
| `data/latest/` | 10 个关键结果 JSON（含主电池统计与 wing 数据） |
| `data/exp_out/` | 已跑出的实验输出（E1–E19、library_sim、evolution_ablation） |
| `data/openmdao_results/` | 优化基准的逐次调用 CSV（Figure 13 的原始数据） |
| `docs/` | 环境、运行步骤、图-数据对应、日志模式、28 工况、E3 种子、故障定义、主电池统计与运行指纹、模型版本、溯源、参考文献核查、门控/层映射、移植说明 |

## 二、快速开始

前置：**Node.js ≥ 20**、**Python ≥ 3.12**。

```powershell
cd SCI2_paper_experiments_pkg_v1.3.1
python -m pip install -r requirements.txt
python verify_env.py
```

`verify_env.py` 会检查 Node/Python 版本、`numpy/pandas/matplotlib/scipy/fmpy`、可选工具（OpenModelica/FreeCAD/Gmsh/SU2/MATLAB/JSBSim/Blender）以及包内关键文件。

### 最小可运行实验（不需要任何外部 CAE 工具）

```powershell
# 经验库 + 门禁的决策级仿真（秒级，输出 code/exp/out/library_sim.json）
node code/exp/library_sim.mjs

# 自进化/分层 skill 消融（10 代，秒级）
python code/exp/evolution_ablation.py

# 53 工况池
node code/exp/e1_conditions.mjs

# 链级优化（Figure 14 的数据）
node code/exp/e2_optimize.mjs

# 四臂 / 编排对比与消融
node code/exp/e3_arms.mjs
node code/exp/e4_ablation.mjs

# 耦合图与 held-out 迁移
node code/exp/e7_maps.mjs
node code/exp/e8_gap.mjs
```

一键串跑前四类（Node/Python 自动识别）：

```powershell
powershell -ExecutionPolicy Bypass -File run_core.ps1
```

### 修复电池（经验库 + 门禁，真实 FMU）

需要 `numpy` 和 `fmpy`；示范组已带 `arm.fmu`，**不装 OpenModelica 也能跑测量**：

```powershell
python code/groups/measure.py --group ab-S1-gate
node code/groups/ctl.mjs --group ab-S1-gate record
node code/groups/ctl.mjs --group ab-S1-gate decide
node code/groups/ctl.mjs --group ab-S1-gate verify
```

新建一个组（需要 OpenModelica 重建 FMU）：

```powershell
python code/groups/setup.py --group my-S1 --scenario S1   # 生成组目录与模型副本
python code/groups/measure.py --group my-S1               # 首次运行会调用 omc 建 FMU
node code/groups/ctl.mjs --group my-S1 record
node code/groups/ctl.mjs --group my-S1 decide
```

### 优化算法基准（Figure 13）

```powershell
python -m pip install openmdao
python code/openmdao_opt_study/run_study.py
python code/openmdao_opt_study/plot_results.py
```

已附 `results/*.csv` 和 `meta.json`，不重跑也能直接画图。

### 机翼域（第 5 节）

纯数据复现（不需要 CAE）：

```powershell
python code/crm/wing_arms.py           # 四臂结果
python code/crm/wing_opt.py               # 读 data/latest 的 DoE 结果
```

真实链（DoE、SU2、优化）需要 FreeCAD + Gmsh + SU2：

```powershell
python code/crm/wing_doe.py
python code/crm/wing_opt.py
python code/crm/make_fig18_composite.py
```

## 三、装到 DeepSeek Harness

把 `code/missile-mdo` 作为本地 bundle 装进目标机器的 desktop profile：

```text
plugin_manager install_bundle link:<包路径>/code/missile-mdo
```

或在 profile 的 `package.json` 依赖里加：

```json
"@local/missile-mdo": "link:<包路径>/code/missile-mdo"
```

然后调用 `plugin_manager set_bundle` 启用，重启 DSH。装好后可用 `mdo_registry`、`mdo_state`、`mdo_panel`、`mdo_campaign` 等工具；`GET /api/missile-mdo/state` 提供面板状态。

> 注意：插件里 `engineLayout({ packageDir })` 必须传**绝对路径**，否则会去 `<workDir>/solvers` 找求解器并报 `no result.json`。`code/exp/*.mjs` 已经用 `process.cwd()+code/missile-mdo` 传参，从包根目录运行即可。

## 四、外部工具（可选）

| 工具 | 用途 | 环境变量 |
|---|---|---|
| OpenModelica | 重编 AIM7 FMU | `OPENMODELICA_HOME` / `OMC_BIN` |
| FreeCAD | 参数化几何 | `FREECAD_CMD` |
| Gmsh | 网格 | `GMSH_EXE` |
| SU2 | Euler/RANS 气动 | `SU2_RUN` |
| MATLAB | 结构/推进插件 | `MATLAB_BIN` |
| JSBSim | 六自由度校核 | `JSBSIM_BIN` |
| Blender | 风洞/任务动画（未打包渲染文件） | `BLENDER_EXE` |

`env.example.cmd` 给出模板；不设置时 `fmu.py`/`bench.py` 回退到 `D:\Software\OpenModelica`，其他工具只在对应脚本里按环境变量查找。

## 五、数据与图

见 `docs/FIGURE_DATA_MAP.md`（图/表 → 脚本 → 数据文件 → 依赖工具）。要点：

- Figure 14 ← `e2_optimize.mjs` / `data/exp_out/e2_optimize.json` / `make_opt_fig.py`
- Figure 15 + Table 5 ← `code/groups` 修复电池日志（`record.json`、`mdo-audit.jsonl`）
- Figure 16/17 ← `library_sim.mjs` / `library_sim.json`
- Table 6/7 ← `evolution_ablation.py` / `evolution_ablation.json`
- Figure 13 ← `openmdao_opt_study/`（四算法基准）
- Figure 18 ← CRM 机翼链（`wing_doe.py`、`wing_opt.py`、`make_fig18_composite.py`）

## 六、移植说明

- 只打包了**代码、模型源文件、预编译 FMU、结果数据**；SU2/FreeCAD/Gmsh/MATLAB/OpenModelica/Blender 的二进制与 crm 渲染大文件（网格、图片、视频）**未打包**，需在目标机安装后重新生成。
- `groups/fmu.py` 与 `groups/bench.py` 的 OpenModelica 路径已改为读环境变量（原路径作为回退）。
- 实验驱动依赖 `process.cwd()`；**不要**从其他目录直接 `node code/exp/e3_arms.mjs`，会找不到相对模块。
- `code/exp/out/` 会在运行时自动创建；包内预置输出在 `data/exp_out/`，可用来对比。

## 七、校验

```powershell
python verify_env.py
```

`checksums.sha256` 记录每个文件的 SHA-256，可用 `Get-FileHash` 或 `sha256sum -c` 校验完整性。
