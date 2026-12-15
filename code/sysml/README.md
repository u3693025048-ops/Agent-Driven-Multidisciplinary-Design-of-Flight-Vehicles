# 麻雀导弹「结构—控制」总体架构模型（Gaphor）

依据 `关键耦合因素.csv` 前六项，用 Gaphor 3.3.2 建立 SysML 总体架构模型，
含三张图：需求图、模块定义图、参数（约束）视图。

![需求图](png/AIM-7%20Coupling%20Architecture/01_Requirements_coupling_factors.png)

## 一、需求图（01 Requirements）

顶层 `REQ-000` 派生六条需求，与 CSV 编号一一对应：

| 需求 | CSV | 量化判据 |
| --- | --- | --- |
| REQ-101 一阶弯曲频率与控制带宽匹配 | ★1 结构—控制 | f1 ≥ 4ωc；ωc 处相位滞后 < 15° |
| REQ-102 舵机回差与死区 | ★2 结构—控制 | 等效死区 < 0.3°；裕度下降 < 3 dB；无极限环 |
| REQ-103 质心/惯量与配平能力 | ★3 结构—控制 | 配平舵偏 < 70% 可用偏度 |
| REQ-104 静稳定裕度 | ★4 气动—控制 | 静稳定度 3%–8%；增益裕度 ≥ 6 dB |
| REQ-105 制导/控制时标分离 | ★5 控制—制导 | ωg/ωc ≥ 3–5 |
| REQ-106 推力偏心干扰 | ★6 推力—控制 | 姿态偏差 < 0.5° |

每条需求用 `«deriveReqt»` 从顶层派生，模型中保留 Id 与 Text（含判据原文）。

## 二、模块定义图（02 Block Definition）

`Sparrow Missile System` 组合分解为六个分系统，与上面六项耦合因素的分析对象对应：

| 模块 | 对应耦合面 |
| --- | --- |
| Airframe Structure | 结构（蒙皮/框/隔框/纵向筋，EI、质量、f1） |
| Servo Actuation | 舵机（电机/减速器/传动链，带宽、回差、刚度） |
| Flight Control | 控制（速率回路、增益、稳定裕度） |
| Guidance | 制导（导引头、导引律、ωg） |
| Propulsion | 推进（推力曲线、偏心 e、偏斜 ε） |
| Aerodynamics | 气动（C_Nα、C_ma、C_md、静稳定度） |

组合关系为 `«composite»`（整体—部分），模型里是真实 Association + Property 端。

![模块定义](png/AIM-7%20Coupling%20Architecture/02_Block_Definition_system_architecture.png)

## 三、参数（约束）视图（03 Parametric）

六个约束块，每块给出约束表达式与参数清单：

| 约束块 | 表达式 | 参数 |
| --- | --- | --- |
| Ct-FrequencyBandwidth | f1 ≥ 4·ωc；lag(ωc) < 15° | f1, ωc, lag |
| Ct-BacklashMargin | deadzone < 0.3°；dGM < 3 dB | backlash, N(A), dGM |
| Ct-TrimAuthority | δ_trim < 0.7·δ_max | m, x_cg, Iz, δ_max |
| Ct-StaticMargin | 3% ≤ SM ≤ 8%；GM ≥ 6 dB | x_cp, x_cg, C_Nα, C_ma |
| Ct-TimeScale | ωg/ωc ≥ 3 | ωg, ωc |
| Ct-ThrustOffset | θ_err(e, ε, T) < 0.5° | e, ε, T |

![参数视图](png/AIM-7%20Coupling%20Architecture/03_Parametric_constraint_and_binding.png)

## 四、Gaphor 3.3.2 的实际限制（重要）

探测确认该版本的能力边界：

- **没有 parametric 图类型**。`gaphor.SysML.modelinglanguage` 只注册了
  `bdd / ibd / pkg / req / act / sd / stm / uc / generic`。元模型里虽有
  `ParametricDiagram`、`ConstraintBlock`、`BindingConnector` 类，但没有对应的图类型与图元
  （`diagramitems` 里只有 Block/Requirement/Property/ProxyPort 及五种关系线）。
- 因此第三张图是 **BDD 图承载约束块**：`ConstraintBlock` 被 BlockItem 渲染成 `«block»`，
  约束表达式与参数写进块名以保证信息完整；**没有 binding connector 连线**。
- 需求图的 `«deriveReqt»` 线是**按坐标摆放**的（Gaphor 的 connector 规则在 headless
  环境下无法通过 `Connector(...)` 触发，采用 `Handle.pos` 直接定位），个别线会与方框交叠，
  在 Gaphor 里拖动即可整理。

## 五、文件与复现

| 文件 | 说明 |
| --- | --- |
| `missile_architecture.gaphor` | Gaphor 模型（XML，40 KB，99 个元素） |
| `build_model.py` | 建模脚本（在 Gaphor 进程内运行） |
| `png/` | 三张图的 PNG（另有 PDF 可 `-f pdf` 导出） |

```bat
cd sysml
E:\software\Gaphor\gaphor.exe exec build_model.py
E:\software\Gaphor\gaphor.exe export -f png -o png missile_architecture.gaphor
```

打开编辑：直接 `E:\software\Gaphor\gaphor.exe missile_architecture.gaphor`。

> 若要严格符合 SysML 参数图语义（约束属性 + binding connector 绑定到值属性），
> 需换用支持 parametric 的工具（如 Cameo/MagicDraw、Capella 的物理架构视角），
> 或升级 Gaphor 到提供该图类型的版本后再补。
