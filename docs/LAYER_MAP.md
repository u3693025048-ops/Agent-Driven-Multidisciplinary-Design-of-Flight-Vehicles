# 分层 skill → 代码位置

两件事要分开看：**层是"修复改的是哪个角色的产物"**，不是工具名；而代码里有另一套也用 L 前缀的
东西（单元的**保真度** L0/L1/L2）。先把两者的表摆出来。

## 一、论文里的五层（skill 层）

来自论文第 3.5 节，原文表格在 `code/exp/patch_v20_tools.py`（`layers_new` 变量），
逐条抄在这里：

| 层 | 工具 | 角色 | 允许 | 禁止 | 条目数 |
|---|---|---|---|---|---|
| L1 atomic | 八个工具全部 | 计算 compute | 调 MATLAB 或 FMU；生成模型与优化代码 | 自建数学模型；判断 | 14 |
| L2 template | FreeCAD, Gmsh, SU2, MATLAB, JSBSim, OpenModelica | 装配 assemble | 连接与接口；一个模板 = 一个可调用单元 | 重算增益；写算法 | 6 |
| L3 scenario | Gaphor, MATLAB, JSBSim, OpenModelica | 编排 orchestrate | 判据与回退；阈值按标识符取 | 数值阈值；模型判断 | 4 |
| RAG | 不直接持有工具，服务八个 | 检索 knowledge | 候选、证据、经验记录 | 改阈值；替换 IF 判定 | 六个库 |
| DEC | 不直接持有工具，读 MATLAB / OpenModelica 的线性化 | 判定 judgment | 对线性化与需求做纯 IF 判断 | 生成代码；调用模型 | 2 |

同文件 `tools_new` 变量是配套的"八工具 × L1/L2/L3 × 门禁"表（Gaphor/FreeCAD/OpenSeesPy/MATLAB/
Gmsh/SU2/JSBSim/OpenModelica），含每个工具在各层算什么、以及对应的门禁行（G1、G4、B1–B8、000004–000006）。

两条使分层可执行的规则（论文原话）：层是角色的属性而非工具的属性，所以一个工具可以出现在多层；
**一个节点只有一个主层，G3 拒绝层与角色不符的条目**。

## 二、代码里的落点

### 1) 能力级 skill 声明 —— `code/groups/repair-grammar.mjs`

这是"库的初始种子"，每行就是一条经验条目，字段正好对应论文 §3.3 的条目定义：

| 论文条目字段 | 代码字段 | 说明 |
|---|---|---|
| signature（哪个约束被违反） | 对象键 `C2` / `C6` / `C8` / `C9` | 一条修复治哪个约束 |
| production（五种补丁生产式之一） | `production: 'revise-model'` | 见下 |
| unit（谁拥有该产物 = 落在哪个单元） | `unit: 'gnc' / 'propulsion'` | **这就是"层"在代码里的载体** |
| 可执行锚点对 | `revisions[].from / to` | 真正能装上的改法 |
| label（人要读的意图） | `label` | 审计与日志用 |

同一约束下可以注册多个备选（例如 C2 既有 `tauServo` 又有 `Kq`），运行时装第一个锚点存在的那个；
都不存在就由执行器 decline，而不是另编一个改法。

### 2) 五种补丁生产式与三级语法 —— `code/missile-mdo/lib/controller.js`

- `TEMPLATES`（第 44 行）：`S` 顺序门禁、`L` 顺序、`A` 双状态、… 这是**战役模板层（L3 编排）**；
- `PRODUCTIONS`（第 51 行）：`insert-check` / `replace-model` / `resequence` /
  `split-sample` / `escalate-local` 五种生产式，每条声明它能作用在哪些单元、是否带 `level: 'L2'`
  （表示这次补丁把该单元提升到高保真实现）；
- `UNIT` 声明（来自 `discipline.js`）：九个能力单元的 `level`（保真度）、`validity`（有效域）、
  `protected`（不可命名）、`digest`（实现指纹）。这是**能力声明层（L1 计算）**。

### 3) 层随条目一起存

`ctl.mjs` 的 `buildPatch()` 把 `candidate.level` 写成 `patch.stigma` 与 `patch.level`，
`controller.applyPatch()` 据此更新 `this.levels[unit]`；
`auditRecord()` 把九个单元的 `{id, level, digest, validity}` 全部写进审计。
所以"同一个工具在不同层持有不同条目"是可回放的，不是约定。

### 4) 机翼域的重实例化

`docs/wing_method.md` 第 4 节给出 CRM 机翼域的分层：L1 计算（FreeCAD 几何、Gmsh 网格、SU2 气动、
OpenSeesPy 梁、MATLAB 回路）、L2 装配（气动-结构耦合、任务燃油、配平装配）、
L3 编排（约束搜索、工况选择、判据）、RAG（CRM 公开数据与实验库）、DEC（纯 IF 判据）。
第 2 节把六条 W 约束映射到"unit + file + 锚点对 + skill layer"。

## 三、别把两套 L 混了

| | 含义 | 取值 | 在哪 |
|---|---|---|---|
| **skill 层** | 修复改的角色的层 | L1 计算 / L2 装配 / L3 编排 / RAG / DEC | 论文表、`patch_v20_tools.py`、`wing_method.md` §4 |
| **单元保真度** | 单元当前的求解精度 | L0 解析 / L1 标定 / L2 高保真求解器 | `discipline.js` 的 `UNITS[].level`、`controller.js` 的 `this.levels` |

一个修复可以在 skill 的 L1（改计算单元）上把某单元从保真度 L1 提到 L2 —— 两句话都成立，
说的是不同的事。论文 4.5.2 的"skill 层消融"动的是前一套（`evolution_ablation.py` 的
`sim_skill`：随机层 / 无门禁 / 有层门禁三臂），不是保真度。

## 四、分层消融的口径（`code/exp/evolution_ablation.py`）

- `layered`：错层的提案在门禁处被拒，拒绝只花一次决策，不执行；
- `no-gate`：错层照执行，再去重试 → 决策/故障 1.30；
- `random-layer`：层分配随机，错层率翻倍到 61.1%，但仍全部被拒 → 决策/故障 1.00。

含义：分层的价值不是"让提案变对"，而是**把错层的代价从一次执行降成一次拒绝**。
实跑输出与论文 Table 7 一致，见 `README.md` 第 2.2 节。
