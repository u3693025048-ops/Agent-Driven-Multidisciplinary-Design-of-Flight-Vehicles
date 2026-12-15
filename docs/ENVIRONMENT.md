# 目标机器环境

## 必需

| 依赖 | 版本 | 用途 |
|---|---|---|
| Node.js | ≥ 20 | 实验驱动、DSH 插件、控制器 |
| Python | ≥ 3.10（建议 3.12+） | 修复电池测量、演化消融、优化基准、机翼数据 |
| numpy | ≥ 1.26 | 全部 Python 脚本 |
| pandas / matplotlib / scipy | 见 requirements.txt | 优化基准、绘图、敏感性 |
| fmpy | ≥ 0.3.24 | 在 Python 中仿真 FMU（修复电池） |

安装：

```powershell
python -m pip install -r requirements.txt
```

## 可选（按实验需要）

| 工具 | 用途 | 环境变量 | 安装建议 |
|---|---|---|---|
| OpenModelica | 从 `models/AIM7` 重编 FMU | `OPENMODELICA_HOME` 或 `OMC_BIN` | Windows 安装包；`omc.exe` 在 `bin/` |
| FreeCAD | 参数化几何（CRM 机翼/弹体） | `FREECAD_CMD` | `freecadcmd.exe` 无头模式 |
| Gmsh | 面/体网格 | `GMSH_EXE` | 4.x |
| SU2 | Euler/RANS 气动 | `SU2_RUN` | `SU2_CFD.exe` |
| MATLAB | 结构/推进插件 | `MATLAB_BIN` | R2023b+ |
| JSBSim | 六自由度校核 | `JSBSIM_BIN` | 可选 |
| Blender | 风洞/任务动画 | `BLENDER_EXE` | 仅生成图 19 时需要 |

把 `env.example.cmd` 复制为 `env.cmd`，改成目标机路径后 `call env.cmd` 再运行脚本。

> `code/groups/fmu.py` 与 `bench.py` 已改为优先读 `OMC_BIN`，其次 `OPENMODELICA_HOME/bin/omc.exe`，最后回退 `D:\Software\OpenModelica`。其他外部工具由各脚本读取对应环境变量；未设置时脚本会在使用该工具的那一步报错，不影响前置实验。

## DSH 侧

- 插件：`code/missile-mdo`（安装见 README 第三节）。
- 只跑 `code/exp/*.mjs` 时可不装 DSH 插件（它们直接 `import` 插件 lib）。
- 想用 `mdo_*` 工具 / 面板 / `GET /api/missile-mdo/state` 时必须装进目标 profile。

## 网络

- 实验本身不联网；`e3_arms.mjs` 等不调用 LLM。
- 若跑跨模型对比（Figure 18），需要目标机 DSH 配好 `deepseek-flash`、`kimi-k3.1-pro`、`qwen4-max` 路由与密钥。
