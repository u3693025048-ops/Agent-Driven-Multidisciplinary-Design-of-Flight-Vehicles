# MATLAB 制导/控制仿真文件（AIM-7）

从 `SCI2\code` 复制出来的独立可运行副本，配套 `aero_table_su2.mat`。

## 文件

| 文件 | 说明 |
| --- | --- |
| `aim7_6dof.m` | **主模型**：标准 6-DOF（四元数姿态）+ 速率/过载双回路 + PN 制导 |
| `aero_table_su2.mat` | SU2 气动插值表（Mach × α，12×4，含 CL/CD/CM） |
| `monte_carlo_single1.m` | 早期改版：AIM-7 参数 + SU2 表 + 结构/推力模型（旧欧拉角动力学，留档） |
| `monte_carlo_single1_orig.m` | 原始脚本备份 |

## aim7_6dof.m 用法

```matlab
cd('C:\Users\Lenovo\Desktop\SCI2\code\matlab_model')
aim7_6dof('SIM')   % 单发制导，出 fig_6dof_single.png
aim7_6dof('TH')    % 推力曲线（偏心/偏斜），出 fig_thrust_coupling.png
aim7_6dof('MC')    % 蒙特卡洛，出 fig_mc_miss.png + mc_miss.csv
aim7_6dof('SIGY')  % 偏航舵符号标定（固定舵偏看 ay 响应）
aim7_6dof('ROB')   % 扰动灵敏度扫描
```

## 模型要点

### 动力学（标准 6-DOF，无奇异）
状态：体轴速度 `u,v,w`、体轴角速率 `p,q,r`、四元数 `q0..q3`、位置 `x,y,h`，
外加弯曲模态 `qf,qfd`、舵机 `d1,d2,d3`、时间。

```
du = r v − q w + Fx/m + gx
dv = p w − r u + Fy/m + gy
dw = q u − p v + Fz/m + gz
dp = (Mx + (Iy−Iz) q r)/Ix       （q、r 同理）
dq = 0.5 · Ω(ω) ⊗ q              （四元数，归一化）
```

旧版用欧拉角 + `tan(υ)`，攻角一大就发散；新版彻底消除该奇异。

### 气动（SU2 插值表）
`CL/CD/CM` 由 `griddedInterpolant(Mach, α)` 双线性插值；负攻角按对称性
（CL/CM 奇、CD 偶）。力矩按参考弦长 c = 0.203 m 归一化，并用 `kCM = 5.7`
把静稳定度标定到几何值 4.4% 全长（SU2 原始静稳定度仅 0.75%，网格偏粗所致）。

### 控制（速率 + 过载双回路，解析增益）

| 通道 | 增益 | 取值 |
| --- | --- | --- |
| 俯仰速率回路 | ωr = max(3ωm, 12) → Kq | 0.589 |
| 偏航速率回路 | ωn_dr = √(Cnβ·q·S·c/Iz) → Kr | 0.53 |
| 过载回路 | Ka = wa/V_ref，Ki = 0.3·wa·Ka | 0.0027 / 0.0016 |

设计点 Ma 2.54 @ 15 km：ωm = 1.93 rad/s、ωn_dr = 3.6 rad/s。

### 推力（Mk58 助推-续航 + 偏心/偏斜）
27 kN / 3.5 s 助推 + 7 kN / 6 s 续航；偏心 e、偏斜 ε 产生侧向力与干扰力矩。

## 已验证结果

| 项 | 结果 |
| --- | --- |
| 无扰动单发 | 脱靶 **0.72 m**（终端 Ma 2.49，命中 6.5 km 目标） |
| 偏心 e_z 0–5 mm | 0.3–0.85 m |
| 偏斜 ε_z 0–0.2° | 0.1–1.0 m |
| 带偏心/偏斜 4 例 | 0.4–1.0 m |
| 蒙特卡洛 N=30 | 中位数 **0.60 m**，命中率（<10 m）**90%**，最大 1.69 km |

## 踩过的坑（复用者注意）

1. **舵机通道串线**：`ddz`(俯仰) 曾接到偏航舵，俯仰通道无控制量。
2. **偏航静稳定符号**：`Cnβ` 必须为正（β>0 → 恢复力矩），写成负值会导致 yaw 发散。
3. **侧向力为零**：`Fy` 曾恒为 0，偏航回路无法工作。
4. **制导指令坐标系**：h-up 与 NED(z 向下) 之间必须翻 z 分量，否则导弹朝反方向飞。
5. **`aero_lu` 多输出**：只取第一个输出会把 CL 当成 CM。
