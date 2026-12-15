# 第 5 节 CRM 案例：新的经验库 / 门禁 / 分层 skill

目的：不搬导弹的库和门禁，在 NASA CRM 机翼上重新实例化同一套方法，证明方法适用于非武器领域。

## 1. 设计问题（机翼域）

设计变量（8 个）：
- thetaRoot：根部安装角（deg）
- thetaOuter：外翼扭转/洗流（deg）
- capFront / capRear：前后梁缘条面积（cm²）
- tc：翼型厚度比
- ca：副翼弦长比
- wp：俯仰回路带宽（rad/s）
- wr：滚转回路带宽（rad/s）

目标：12 000 km 任务的 block fuel 最小（Breguet + 气动/结构模型）。

约束（6 条，机翼版耦合约束）：
- W1 一阶弯曲频率 vs 俯仰带宽：f1 >= 4 wp / 2π
- W2 副翼间隙/死区：等效死区 < 0.1°，裕度损失 < 3 dB
- W3 弹性配平权限：δ_trim < 0.7 δ_max
- W4 静稳定裕度：8% <= SM <= 15% MAC，且 GM >= 6 dB
- W5 滚转/俯仰时间尺度分离：wr / wp >= 3
- W6 阵风翼根弯矩：M_root < M_limit

## 2. 新的经验库（机翼条目，signature -> anchor pair）

每条：signature（违反的 W 约束）、unit、file、anchor from/to、evidence、provenance、skill layer。

- W1：structure 的梁/壳模型升级为全翼盒 FE 模态求解（L2）；或把控制综合排到结构之后（resequence，L2）。
- W2：在滚转回路前插入 free-play 监视（insert-check，L1/L2）；或非线性间隙求解（replace-model，L2）。
- W3：用 RANS 矩阵做弹性配平（replace-model，L2）；或配平权限检查（insert-check，L1）。
- W4：替换俯仰力矩代理模型（replace-model，L2）；或提升 tail-off 力矩矩阵（escalate-local，L2）。
- W5：气动更新后重排滚转综合（resequence，L2）；或提升回路综合（escalate-local，L2）。
- W6：翼根阵风载荷监视（insert-check，L1）；或提升阵风工况（escalate-local，L2）。

演化算子沿用六个：add/reinforce/weaken/split/decay/merge；只有门禁通过的修复且测到 requirement 改进才入库。

## 3. 新的门禁（机翼域 G1-G9）

- G1 anchor 存在：from/to 串在机翼源文件中存在。
- G2 unit 有效：机翼单元（geometry/aero/structure/gnc/optimisation）在声明范围内。
- G3 protected + layered：OpenMDAO 驱动 protected 不可命名；每个节点只有一个主层（L1/L2/L3）。
- G4 预算：L1 当量预算。
- G5 可逆：改前备份。
- G6 audit-first：改源码前记录。
- G7 single-flight：同一单元同一时刻一个修复。
- G8 requirement：block fuel/range/margin 必须改进。
- G9 no-regression：其余 W 约束不回退。

## 4. 新的 skill 分层（机翼域）

- L1 compute：FreeCAD 机翼几何、Gmsh 网格、SU2 气动、OpenSeesPy 梁、MATLAB 回路。
- L2 assemble：气动-结构耦合、任务燃油模型、配平装配。
- L3 coordinate：约束搜索/优化、工况选择、判据。
- RAG：CRM 公开数据/实验库；DEC：纯 IF 判据。

## 5. 实验设计（公平性）

四臂：无库/门禁/skill、仅门禁、仅库、完整方法。
- 同一任务、同一底座（deepseek-flash, T=0）、同一提示词、同一工具预算、同一种子。
- 指标：决策数、拒绝数、重复运行可靠性（成功率/方差）、最终 block fuel、W1-W6 margin、是否全达标。
- 真实工具：FreeCAD/Gmsh/SU2/OpenSeesPy/MATLAB/OpenMDAO。

## 6. 当前进度

- 真实 CRM 机翼几何（FreeCAD，水密 STEP）完成。
- Gmsh 流体网格：20 817 节点、177 412 四面体、40 706 翼面三角形。
- SU2 正在用 MGLEVEL=3、CFL=1.0 重跑（此前未收敛、负阻力）；收敛且 CL/CD 物理后再接优化与四臂。
