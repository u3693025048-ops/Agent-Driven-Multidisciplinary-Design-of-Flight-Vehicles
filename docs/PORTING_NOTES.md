# 移植说明（相对原工作区改了什么）

## 已做的适配

1. **布局保持工作区结构**：`code/`、`data/`、`models/` 的相对位置不变，`code/exp/*.mjs` 里的 `import '../missile-mdo/lib/...'`、`process.cwd()` 拼接在包根执行时照常工作。
2. **OpenModelica 路径参数化**：`code/groups/fmu.py`、`code/groups/bench.py` 原来硬编码 `D:\Software\OpenModelica\bin\omc.exe`，现改为：
   - `OMC_BIN`（优先）
   - `OPENMODELICA_HOME/bin/omc.exe`（其次）
   - 原路径（回退）
3. **只保留运行必需文件**：去掉了 `node_modules`、`_deps`（vendored OpenMDAO）、`__pycache__`、crm 渲染输出（网格/图片/视频）、组目录里的 build 日志与重复 FMU。
4. **预编译 FMU**：`models/fmu/arm.fmu` 与两个示范组自带的 `arm.fmu`，使修复电池在没装 OpenModelica 时也能跑测量。
5. **数据快照**：`data/exp_out/`、`data/openmdao_results/`、`data/latest/` 是打包时的结果，可直接画图；重跑会覆盖 `code/exp/out/`，不影响快照。

## 没打包的内容

| 内容 | 原因 | 目标机如何补 |
|---|---|---|
| SU2 / FreeCAD / Gmsh / MATLAB / OpenModelica / JSBSim / Blender 二进制 | 体积与许可 | 按 `docs/ENVIRONMENT.md` 安装并设环境变量 |
| CRM 网格、SU2 解、渲染图、Blender 场景 | 体积 | `code/crm/*.py` 重新生成 |
| `code/openmdao_opt_study/_deps` | vendored OpenMDAO | `pip install openmdao` |
| `code/groups/` 其余约 70 个历史组目录 | 体积 | 用 `setup.py` + `measure.py` 重跑；示范组已保留 |
| 论文 docx/pdf/图 | 与实验代码无关 | 从论文交付目录单独拷贝 |

## 运行注意

- **必须从包根目录运行**：脚本用 `process.cwd()` 计算 `code/exp/out`、`code/missile-mdo` 等路径。
- 插件若装进 DSH profile，`engineLayout({ packageDir })` 要传**绝对路径**，否则会去 `<workDir>/solvers` 找求解器并报 `no result.json (exit 2)`。
- 修复电池首次 `measure.py` 要重编 FMU 时，Windows 上需 `OMC_BIN` 指向 `omc.exe`，且 `bin` 目录在 DLL 搜索路径里（`fmu.py` 已自动 `os.add_dll_directory`）。
- `measure.py` 的 `record` 只做测量；`ctl.mjs apply` 会改写模型源并重编 FMU，属于真实修复动作，跑之前建议复制一份组目录。

## 已知限制

- `code/exp/` 里部分历史绘图/改稿脚本（`patch_v20_*`、`fix_*` 等）**没有打包**，因为它们只用于生成论文稿，不属于实验复现。
- `code/groups/` 的 `setup.py`/`bench.py` 参数以原工作区为准；不同故障场景的组名见 `docs/EXPERIMENT_MATRIX_legacy.md`。
- 跨模型实验（Figure 18）依赖目标机 DSH 的模型路由与密钥，代码在但环境需自备。
