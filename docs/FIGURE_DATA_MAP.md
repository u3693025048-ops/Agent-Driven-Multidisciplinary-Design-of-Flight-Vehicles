# 图 / 表 → 脚本 → 数据

| 论文元素 | 脚本 / 来源 | 数据文件 | 外部依赖 |
|---|---|---|---|
| Figure 13（四算法收敛与 Rosenbrock 路径） | `code/openmdao_opt_study/run_study.py`、`plot_results.py` | `data/openmdao_results/*.csv` | openmdao（仅重跑时需要） |
| Figure 14（优化历史：J、CEP、脱靶量） | `code/exp/e2_optimize.mjs`、`make_opt_fig.py` | `data/exp_out/e2_optimize.json` | 无 |
| Table 5、Figure 15（四臂修复电池） | `code/groups/measure.py` + `ctl.mjs`（示范组 `ab-S1-gate`、`ab-M1-gate` 的 `record.json`、`mdo-audit.jsonl`） | 各组记录；历史汇总见 `data/exp_out/group_tokens.json` | numpy、fmpy；重编 FMU 需 OpenModelica |
| Figure 16（决策数随代数） | `code/exp/library_sim.mjs`、`make_figures.py` | `data/exp_out/library_sim.json` | 无 |
| Figure 17（held-out 场景） | `code/exp/library_sim.mjs`、`fig17.py` 或 `e8_gap.mjs` | `data/exp_out/library_sim.json`、`e8_gap.json` | 无 |
| Table 6（自进化消融） | `code/exp/evolution_ablation.py` | `data/exp_out/evolution_ablation.json` | numpy |
| Table 7（skill 层消融） | `code/exp/evolution_ablation.py` | 同上 | numpy |
| Figure 18（三个基础模型） | 各组跨模型运行（`dyn-M1-kimi`、`dyn-M1-qwen` 等）+ `group_tokens.json` | `data/exp_out/group_tokens.json` | 目标机 DSH 配好三家模型路由与密钥 |
| Figure 19（CRM 风洞可视化） | `code/crm/windtunnel_prep.py`、`blender_windtunnel.py` | 未打包渲染文件 | Blender |
| 第 5 节机翼四臂 / 优化 | `code/crm/wing_arms.py`、`wing_opt.py`、`wing_doe.py` | `data/latest/wing_arms.json`、`wing_opt.json`、`doe_wing.json` | FreeCAD、Gmsh、SU2 |
| 图 1–12（模型/流程图） | `code/sysml/build_model.py`、`code/om2/*`、`code/crm/*` 等 | 模型源文件在 `models/` | 对应工具 |

说明：

- 图表脚本若找不到 `code/exp/out/` 中的数据，会退化为读取 `data/exp_out/` 或直接报缺文件；先按 `docs/RUN_EXPERIMENTS.md` 跑第 2 节。
- 图 13 的“四算法”指 SLSQP、L-BFGS-B、Nelder-Mead、差分进化，与论文正文一致。
- 图 19 的 mp4/png 未打包（体积大、且依赖 Blender 场景）；需要时在目标机重跑 `blender_windtunnel.py`。
