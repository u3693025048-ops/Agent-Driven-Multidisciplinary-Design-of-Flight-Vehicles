# 门禁 G1–G9 → 代码位置

这个包里**没有单独的 `gate.mjs`**（设计稿 §7 曾设想把 `ctl.mjs` 的 decide/propose 换掉，实际实现
是把门禁做进了提案入口与补丁代数）。九条门禁分布在三处：

| 层 | 文件 | 职责 |
|---|---|---|
| 提案入口 | `code/groups/ctl.mjs` | G1 锚点、G6 审计先行、G7 单飞、记账（decline 不计决策） |
| 补丁代数 | `code/missile-mdo/lib/controller.js` | G2 单元有效、G3 保护单元、G4 预算、G5 逆锚点、G7 \|Vπ\|≤3 |
| 真实量测 | `code/groups/measure.py`、`bench.py`、`fmu.py` | G8 需求合同、G9 不倒退的判据来源 |

返回形态：门禁永远不选方案。`controller.js` 的 `admissible()` / `buildPatch()` 返回
`{ ok: false, reason }`，`ctl.mjs` 把这些候选标成 `x` 并转成 escalate；G1 直接过滤候选集并打印
`gate : G1 refused N proposal(s) whose anchors are absent`。被拒的提案不写决策、不扣预算。

---

## 准入（提案前）

### G1 锚点存在

- **拦截**：编造修复 —— `revisions[].from` 的串必须真的在目标源文件里。
- **代码**：`code/groups/ctl.mjs`
  - `adjudicate()` 内的 `MDO_GATE` 过滤（第 176–194 行）：读 `<group>/AIM7/<file>`，`from` 有一个不在就拒；
  - `apply` 里再核一次（第 266–307 行）：声明的锚点都不适用时 **exit 3**，并且明确不记决策。
- **开关**：`MDO_GATE=1`。这就是四臂里 `gate` 臂与 `none` 臂的唯一差别。
- **实测**：`docs/DEMO_OUTPUT.md`（同一组、同一 record，无门禁选 C2，有门禁拒 2 条改选 C8）。

### G2 单元有效

- **拦截**：在单元声明的有效域外使用修复；`production` 不接受该单元。
- **代码**：`controller.js`
  - `admissible()`（第 443–467 行）：`PRODUCTIONS[].targets` 是否含该单元；
  - `verify()`（第 675 行起）：按 `unit.validity` 的 `mach` / `altitudeKm` 报越域，只告警不否决；
  - 有效域声明在 `discipline.js` 的 `UNITS[].validity`。
- **触发**：每次 `propose()` 与 `apply` 后的 `verify()`。

### G3 保护单元

- **拦截**：改优化器/驱动。
- **代码**：`controller.js` `admissible()`（第 451–454 行）：
  `UNIT_BY_ID[id].protected` → `patch names the protected unit "optimization"`。
  `discipline.js` 里 optimization 单元的 `cost` 标为 `'protected'`，`interfaceClosure()` 也把它当终止节点。

### G4 预算

- **拦截**：成本超过剩余 L1 当量。
- **代码**：`controller.js` `budgetTotal / budgetSpent / budgetRemaining`（第 188–211 行），
  `decide()` 里 `budgetRemaining <= 0` → `terminate`（第 305–307 行）；
  `ctl.mjs --budget`（默认 400）与 `--patch-budget`（默认 6）。
- 每次量测的成本记在 `record.cost.l1`。

### G5 可逆

- **拦截**：无逆锚点的编辑。
- **代码**：可逆性由**锚点对本身**保证 —— `revisions[].to → from` 就是还原路径；
  待执行的改法在写源码前落盘为 `ctl-pending.json`（`ctl.mjs` 第 249 行），
  审计记录里带完整的 `patch.revisions`。
- **说明**：本包里没有独立的"备份拷贝"步骤。论文里"reversibility check writes a backup"
  在这套实现中由逆锚点 + 待执行落盘承担，不是一份并行的文件备份。

---

## 执行（落盘时）

### G6 审计先行

- **拦截**：决策记录没落盘就改源码。
- **代码**：`ctl.mjs` 的 `decide` 分支（第 244–250 行）先 `o.auditRecord(patch)` 追加到
  `mdo-audit.jsonl`，再把 patch 写成 pending；`apply` 才动源码。
- **可检查性**：`controller.auditRecord()`（第 571–587 行）写 `completed:false`，
  `completeAudit()`（第 590–595 行）补 `completed:true`。
  **一条没有完成标记的记录 = 决策与执行之间被打断的那次运行**，ab-* 组里可直接看到这种记录对。

### G7 单飞

- **拦截**：一次改多处、未重测就继续。
- **代码**：`CONTROL.maxPatchSize = 3`（`params.js` 第 128 行）；
  `admissible()` 检查 `|Vπ| ≤ maxPatchSize`；`interfaceClosure()` / `planCoupledRevision()`
  把耦合改动拆成不超过 3 个单元的序列；
  `ctl.mjs` 同一时刻只有一个 pending，`apply` 结束即清空，下一次 `decide` 必须基于新的 `record`。

---

## 完成（收尾时）

### G8 需求合同

- **拦截**：约束可行但 28 案例需求未满足就宣布完成。
- **代码**：`code/groups/measure.py` 的六发电池（static / headon / cross06 / cross09 / lowq / highq）
  与 28 案例矩阵，写出 `record.json` 的 `feasible`、`violation`、`process.matrix`；
  `ctl.mjs` 的 `completeAudit()` 把 `record.feasible` 一起写进审计。
- 约束口径见 `measure.py` 文件头注释（C2 舵机滞后、C6 推力偏斜、C8 侧向权限、C9 通道配对；
  C1/C3/C5 在本域声明为不可测）。

### G9 不倒退

- **拦截**：编辑让需求变差却不回滚。
- **代码**：`ctl.mjs` `apply` 分支（第 313–343 行）改完立刻 `measure()` 复测，
  目标约束未清除则给该 (约束, 单元) 记 `cleared: false`，`tried()`（第 112–117 行）此后不再提案；
  最终 `verify()` 输出 findings。
- **说明**：这是"复测记账 + 退役"形式的 G9，等价于论文的"要求不回退"，
  区别在于它不自动回滚源码，而是让同一单元不再重复消耗决策。

---

## 与四臂实验的对应

| 臂 | 环境变量 | 生效的门禁 | 现场记录 |
|---|---|---|---|
| none | — | 无（G6 仍写审计） | `code/groups/ab-*-none/` |
| gate | `MDO_GATE=1` | G1 | `code/groups/ab-*-gate/` |
| ev | `MDO_EVIDENCE=1` | 无 G1，改用证据排序（`evidence.mjs`） | `code/groups/ab-*-ev/` |

`repair-grammar.mjs` 的四行锚点对就是"库的初始种子"；把 `--ablate nogrammar` 传给 `ctl.mjs`
即换成空的修复表（消融用），`--ablate nopz` 则把流程态置零（`ctl.mjs` 第 141–145 行）。
