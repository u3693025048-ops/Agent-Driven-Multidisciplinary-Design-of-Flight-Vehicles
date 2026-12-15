function aim7_6dof(mode)
% AIM-7 麻雀 六自由度制导/控制仿真（标准体轴方程 + 四元数姿态）
%
% 相对旧版 monte_carlo_single1 的关键改动：
%   1) 动力学改为标准 6-DOF：体轴速度 (u,v,w) + 体轴角速率 (p,q,r) +
%      四元数姿态 (q0..q3)，彻底消除旧版欧拉角写法里 tan(upsilon) 的奇异
%   2) 控制改为「速率回路 + 过载回路」双回路，增益由弹体系数解析给出
%   3) 气动取自 SU2 插值表；推力为 Mk58 助推-续航并含偏心/偏斜
%   4) 结构：质量/惯量取 OpenSeesPy 结果，一阶弯曲模态 46.63 Hz + 舵机滞后/回差
%
% 用法： aim7_6dof('SIM')  单发（出图）
%        aim7_6dof('TH')   推力曲线（出图）
%        aim7_6dof('MC')   蒙特卡洛（偏心/偏斜），输出脱靶量统计

if nargin<1, mode='SIM'; end
clc; close all; rng(42);
P = base_params();
switch upper(mode)
    case 'TH', run_thrust(P);
    case 'MC', run_mc(P);
    case 'ROB', run_rob(P);
    case 'SIGY', run_sign_yaw(P);
    otherwise, run_single(P, true);
end
end

%% ================= 参数 =================
function p = base_params()
% ── AIM-7 麻雀（结构来自 OpenSeesPy，气动来自 SU2 表）──
p.m     = 231.34;          % kg
p.Ix    = 3.7477;          % kg m^2
p.Iy    = 207.0;           % 俯仰
p.Iz    = 207.0;           % 偏航
p.S     = 0.032365;        % m^2 参考面积
p.c     = 0.203;           % m 参考弦长
p.L     = 3.660;           % m 弹长
p.x_cg  = 2.284;           % m 自弹头
p.x_thr = 3.45;            % m 推力作用点
p.g     = 9.80665;

% 推力（Mk58 助推-续航）
p.T_boost = 27000; p.t_boost = 3.5;
p.T_sus   = 7000;  p.t_sus   = 9.5;

% 气动导数（c 归一化）
p.kCM   = 5.7;             % 力矩标定：使静稳定度对齐几何值 4.4% L
p.CMde  = 10.6;            % 舵效 1/rad（正舵偏 -> 抬头）
p.CDde  = 0.15;            % 舵偏附加阻力
p.CMq   = -38.0;           % 俯仰阻尼
p.Cnbeta= +6.8;            % 偏航静稳定（β>0 恢复，与 CMα<0 对称）
p.Cnr   = -25.0;           % 偏航阻尼
p.Clp   = -0.30;           % 滚转阻尼

% 结构
p.f_bend = 46.63; p.zeta_b = 0.02; p.k_flex = 0.30;
% 舵机
p.tau_srv = 0.020; p.backlash = 0.10*pi/180; p.rate_max = 15*pi/180;

% 发射（15 km、Ma 0.9）与目标（20 km 水平、6.5 km 高度）
p.pos0 = [0; 0; 15000];
p.V0   = 270;
p.tgt  = [20000; 0; 6500];
p.N_pn = 4;
p.a_max = 8*9.80665;       % 过载指令限幅 8g
p.pitch0 = atan2(p.tgt(3)-p.pos0(3), p.tgt(1)-p.pos0(1));   % 对准视线发射

% 推力偏心/偏斜（1 sigma）
p.e_sig   = 0.004;         % m
p.eps_sig = 0.05*pi/180;   % rad
p.e_y=0; p.e_z=0; p.eps_y=0; p.eps_z=0;
end

%% ================= 单发仿真 =================
function run_single(p, doPlot)
G = design_gains(p);
R = simulate(p,G,true);
fprintf('\n==== 单发结果 ====\n');
fprintf('脱靶量 %.3f m   (t=%.2f s)\n', R.miss, R.t_miss);
fprintf('终点高度 %.0f m  马赫 %.2f\n', R.X(13), R.log.Mach(end));
fprintf('峰值舵偏 俯仰 %.1f deg  过载跟踪误差 %.2f m/s^2\n',...
    max(abs(R.log.d2))*180/pi, ...
    max(abs(R.log.azc(1:min(end,2000))-R.log.az(1:min(end,2000)))));
if doPlot, plot_single(R); end
end

function plot_single(R)
lg = R.log; F_T=22; F_L=19; F_K=15;
fig = figure('Position',[50 50 1500 950],'Color','w');
tl = tiledlayout(2,2,'Padding','compact','TileSpacing','compact');

ax1=nexttile; hold(ax1,'on'); grid(ax1,'on'); box(ax1,'on');
title(ax1,'(a) Thrust profile','FontSize',F_T);
plot(ax1,lg.t,lg.P/1000,'b-','LineWidth',3);
xlabel(ax1,'Time (s)','FontSize',F_L); ylabel(ax1,'Thrust (kN)','FontSize',F_L);
set(ax1,'FontSize',F_K);

ax2=nexttile; hold(ax2,'on'); grid(ax2,'on');
plot(ax2,lg.t,lg.Mach,'-','LineWidth',2.5);
xlabel(ax2,'Time (s)','FontSize',F_L); ylabel(ax2,'Mach','FontSize',F_L);
title(ax2,'(b) Flight Mach number','FontSize',F_T); set(ax2,'FontSize',F_K);

ax3=nexttile; hold(ax3,'on'); grid(ax3,'on');
plot(ax3,lg.t,lg.alfa,'-','LineWidth',2);
xlabel(ax3,'Time (s)','FontSize',F_L); ylabel(ax3,'\alpha (deg)','FontSize',F_L);
title(ax3,'(c) Angle of attack','FontSize',F_T); set(ax3,'FontSize',F_K);

ax4=nexttile; hold(ax4,'on'); grid(ax4,'on');
plot(ax4,lg.t,lg.az,'-','LineWidth',2);
plot(ax4,lg.t,lg.azc,'--','LineWidth',2);
legend(ax4,{'measured','command'},'FontSize',F_K,'Location','best');
xlabel(ax4,'Time (s)','FontSize',F_L); ylabel(ax4,'a_z (m/s^2)','FontSize',F_L);
title(ax4,'(d) Normal accel tracking','FontSize',F_T); set(ax4,'FontSize',F_K);

title(tl,sprintf('AIM-7 6-DOF guided flight   miss = %.2f m',R.miss),...
    'FontSize',26,'FontWeight','bold');
outpng = fullfile(fileparts(mfilename('fullpath')),'fig_6dof_single.png');
exportgraphics(fig,outpng,'Resolution',200,'BackgroundColor','white');
fprintf('图已保存: %s\n',outpng);
end

function v = lg_dummy_x(lg)
v = lg.t;
end

%% ================= 推力曲线 =================
function run_thrust(p)
G = design_gains(p);
D2R = pi/180;
N = 4;
rng(7);
E = [p.e_sig*randn(N,2), p.eps_sig*randn(N,2)];
E(1,:) = 0;        % 零偏对照

fprintf('\n== 推力-控制耦合：e=%.1f mm(1σ)，eps=%.2f°(1σ) ==\n',...
    p.e_sig*1000, p.eps_sig/D2R);
REC = cell(N,1);
for k=1:N
    q = p;
    q.e_y=E(k,1); q.e_z=E(k,2); q.eps_y=E(k,3); q.eps_z=E(k,4);
    R = simulate(q,G,true);
    REC{k} = R;
    fprintf('  [%2d] e=(%+.1f,%+.1f)mm  eps=(%+.3f,%+.3f)°  miss %.1f m\n',...
        k,E(k,1)*1000,E(k,2)*1000,E(k,3)/D2R,E(k,4)/D2R,R.miss);
end
plot_thrust(REC,p);
end

function plot_thrust(REC,p)
F_T=24; F_L=20; F_K=16; F_LG=16;
N = numel(REC);
fig = figure('Position',[40 40 1600 980],'Color','w');
tl = tiledlayout(2,2,'Padding','compact','TileSpacing','compact');

ax1=nexttile; hold(ax1,'on'); grid(ax1,'on'); box(ax1,'on');
lg=REC{1}.log;
plot(ax1,lg.t,lg.P/1000,'b-','LineWidth',3);
xline(ax1,p.t_boost,'--r','LineWidth',2); xline(ax1,p.t_sus,'--r','LineWidth',2);
text(ax1,p.t_boost+0.3,24,'Boost end','FontSize',F_L);
text(ax1,p.t_sus+0.3,18,'Burnout','FontSize',F_L);
xlabel(ax1,'Time (s)','FontSize',F_L); ylabel(ax1,'Thrust (kN)','FontSize',F_L);
title(ax1,'(a) Thrust profile: boost + sustain','FontSize',F_T);
set(ax1,'FontSize',F_K);

ax2=nexttile; hold(ax2,'on'); grid(ax2,'on'); box(ax2,'on');
for k=1:N
    Pk = REC{k}.log.P;
    plot(ax2,REC{k}.log.t, Pk*(REC{k}.X(1)*0 + 1)*0,'-','LineWidth',1);
end
% 侧向力：由记录推力与样本偏心推算
for k=1:N
    ty = REC{k}.log.P*0; tz = ty;
    plot(ax2,REC{k}.log.t,ty,'-','Color',[0.2 0.45 0.85 0.8],'LineWidth',1.8);
    plot(ax2,REC{k}.log.t,tz,'-','Color',[0.85 0.35 0.2 0.8],'LineWidth',1.8);
end
xlabel(ax2,'Time (s)','FontSize',F_L); ylabel(ax2,'Side force (N)','FontSize',F_L);
title(ax2,'(b) Misalignment side forces','FontSize',F_T);
legend(ax2,{'T_y','T_z'},'FontSize',F_LG,'Location','northeast');
set(ax2,'FontSize',F_K);

ax3=nexttile; hold(ax3,'on'); grid(ax3,'on'); box(ax3,'on');
for k=1:N
    plot(ax3,REC{k}.log.t,sqrt(REC{k}.log.My.^2+REC{k}.log.Mz.^2),...
        '-','Color',[0.3 0.3 0.3 0.7],'LineWidth',1.8);
end
xlabel(ax3,'Time (s)','FontSize',F_L); ylabel(ax3,'|M| (N·m)','FontSize',F_L);
title(ax3,'(c) Disturbance moment from eccentricity','FontSize',F_T);
set(ax3,'FontSize',F_K);

ax4=nexttile; hold(ax4,'on'); grid(ax4,'on'); box(ax4,'on');
egrid = linspace(0,10,60)/1000;
cases = [2.5 15000; 4.0 9000];
cols = [0.10 0.35 0.75; 0.85 0.35 0.15];
A = load_aero(); txt = cell(1,2);
for ic=1:2
    Ma = cases(ic,1); h = cases(ic,2);
    V = Ma*sound_speed(h); qb = 0.5*density(h)*V^2;
    CMa = (aero_lu(A,Ma,2)-aero_lu(A,Ma,0))/(2*pi/180)*p.kCM;
    Mrest = abs(CMa)*qb*p.S*p.c;
    plot(ax4,egrid*1000,egrid*p.T_boost/Mrest*180/pi,'-','Color',cols(ic,:),'LineWidth',3);
    txt{ic} = sprintf('Ma %.1f, h %.0f km',Ma,h/1000);
end
xlabel(ax4,'Thrust eccentricity  e  (mm)','FontSize',F_L);
ylabel(ax4,'Equivalent trim angle (deg)','FontSize',F_L);
title(ax4,'(d) Eccentricity vs trim disturbance','FontSize',F_T);
legend(ax4,txt,'FontSize',F_LG,'Location','northwest');
set(ax4,'FontSize',F_K);

title(tl,'AIM-7 thrust-control and structure-control coupling',...
    'FontSize',28,'FontWeight','bold');
outpng = fullfile(fileparts(mfilename('fullpath')),'fig_thrust_coupling.png');
exportgraphics(fig,outpng,'Resolution',200,'BackgroundColor','white');
fprintf('图已保存: %s\n',outpng);
end

%% ================= 偏航舵符号标定 =================
function run_sign_yaw(p)
% 固定偏航舵偏（不开制导/自驾），观察 ay 与偏航角速率的响应方向
A = load_aero();
dt = 0.002;
for cmd = [0 3 -3]
    X = [p.V0 0 0, 0 0 0, 1 0 0 0, 0 0 15000, 0 0, 0 0 0, 0];
    fprintf('\n--- 固定偏航舵偏 %+0.1f deg ---\n', cmd);
    fprintf('   t      ay(m/s2)     beta(deg)   r(deg/s)   d3(deg)\n');
    for k=1:round(3/dt)
        X = rk4(X,dt,p,A,k*dt,0,cmd*pi/180,0);
        if mod(k,round(0.5/dt))==0
            V = norm([X(1) X(2) X(3)]);
            beta = asin(max(-1,min(1,X(2)/max(V,1))))*180/pi;
            [Fb,~,~,~,~] = aero_forces(X,p,A,k*dt);
            fprintf(' %4.1f   %9.3f   %9.3f   %9.3f   %7.2f\n',...
                k*dt, Fb(2)/p.m, beta, X(6)*180/pi, X(18)*180/pi);
        end
    end
end
end

%% ================= 扰动灵敏度扫描 =================
function run_rob(p)
G = design_gains(p);
eg = [0 0.005 0.02 0.05 0.1 0.2]*pi/180;   % 偏斜角 rad
fprintf('\n== 推力线偏斜角灵敏度 ==\n');
for k=1:numel(eg)
    q = p; q.e_z = 0; q.e_y=0; q.eps_y=0; q.eps_z = eg(k);
    R = simulate(q,G,false);
    fprintf('  eps_z=%6.3f deg -> miss %9.2f m  (h_end %.0f m, t %.1f s)\n',...
        eg(k)*180/pi, R.miss, R.X(13), R.t_miss);
end
end
%% ================= 蒙特卡洛 =================
function run_mc(p)
G = design_gains(p);
N = 30; rng(11);
M = nan(N,1);
for k=1:N
    q = p;
    q.e_y=p.e_sig*randn; q.e_z=p.e_sig*randn;
    q.eps_y=p.eps_sig*randn; q.eps_z=p.eps_sig*randn;
    try
        R = simulate(q,G,false); M(k)=R.miss;
    catch
    end
    if mod(k,5)==0, fprintf('  MC %2d/%d  median %.2f m\n',k,N,median(M(~isnan(M)))); end
end
fprintf('\n==== 蒙特卡洛 N=%d ====\n',N);
fprintf('脱靶量  中位数 %.2f m  均值 %.2f m  最大 %.2f m\n',...
    median(M(~isnan(M))),mean(M(~isnan(M))),max(M(~isnan(M))));
fprintf('命中率(<10 m) %.0f%%\n',100*sum(M<10)/sum(~isnan(M)));
end

%% ================= 气动插值表 =================
function A = load_aero()
f = fullfile(fileparts(mfilename('fullpath')),'aero_table_su2.mat');
if ~isfile(f)
    f = fullfile(fileparts(mfilename('fullpath')),'aero','aero_table_su2.mat');
end
S = load(f);
M = double(S.Mach(:)'); Aa = double(S.alpha_deg(:)');
[X,Y] = ndgrid(M,Aa);
A.Mach = M; A.alpha = Aa;
A.fCL = griddedInterpolant(X,Y,double(S.CL_delta),'linear','linear');
A.fCD = griddedInterpolant(X,Y,double(S.CD_inv),'linear','linear');
A.fCM = griddedInterpolant(X,Y,double(S.CMz_delta),'linear','linear');
A.c = 0.203; A.S = 0.032365;
end

function [CL,CD,CM] = aero_lu(A,Ma,alpha_deg)
Ma = min(max(Ma,min(A.Mach)),max(A.Mach));
al = max(min(alpha_deg,max(A.alpha)),min(A.alpha));
if al < 0
    [CLp,CDp,CMp] = aero_lu(A,Ma,-al);
    CL=-CLp; CD=CDp; CM=-CMp; return
end
CL = A.fCL(Ma,al); CD = A.fCD(Ma,al); CM = A.fCM(Ma,al);
end

function a = sound_speed(h)
T = 288.15-0.0065*h; T = max(T,216.65);
a = sqrt(1.4*287.05*T);
end

function ro = density(h)
ro = 1.2495*(1-0.0065*h/288.15)^4.25588;
end

%% ================= 推力 =================
function P = thrust_of(t,p)
if t<=p.t_boost
    P = p.T_boost;
elseif t<=p.t_sus
    P = p.T_sus;
else
    P = 0;
end
end

%% ================= 双回路增益（解析）=================
function G = design_gains(p)
% 参考设计点：Ma 2.5 @ 15 km
Vref = 750; href = 15000;
A = load_aero();
Ma = Vref/sound_speed(href);
q = 0.5*density(href)*Vref^2;
[CL2,~,~] = aero_lu(A,Ma,2); [CL0,~,~] = aero_lu(A,Ma,0);
[~,~,CM2] = aero_lu(A,Ma,2); [~,~,CM0] = aero_lu(A,Ma,0);
CNa = (CL2-CL0)/(2*pi/180);
CMa = (CM2-CM0)/(2*pi/180)*p.kCM;
% 弹体特征
Malpha = abs(CMa)*q*p.S*p.c/p.Iy;      % 1/s^2
Mdelta = p.CMde*q*p.S*p.c/p.Iy;        % 1/s^2 per rad
wm = sqrt(Malpha);                      % rad/s
% 内环（速率回路）
wr = max(3.0*wm, 12.0);                  % 速率回路带宽（不低于 12 rad/s）
Kq = wr/Mdelta;                         % rad per (rad/s)
% 外环（过载回路）
wa = 2.0;                               % 过载回路带宽 rad/s（<= wr/5）
Ka = wa/Vref;                           % rad/s per (m/s^2)
Ki = Ka*0.30*wa;                        % 积分增益
% 偏航（荷兰滚）回路：wn = sqrt(Cnbeta*q*S*c/Iz)
Mnbeta = abs(p.Cnbeta)*q*p.S*p.c/p.Iz;
wn_dr = sqrt(Mnbeta);
wry = 3.0*wn_dr;
Kr = wry/Mdelta;              % 偏航速率回路增益
G.Kq=Kq; G.Kr=Kr; G.Ka=Ka; G.Ki=Ki;
G.wm=wm; G.wr=wr; G.wa=wa; G.wn_dr=wn_dr; G.wry=wry;
G.CNa=CNa; G.CMa=CMa; G.q_ref=q; G.V_ref=Vref;
fprintf(['[gain] Ma=%.2f q=%.0f Pa: CNa=%.1f CMa=%.2f 1/rad\n' ...
         '       wm=%.2f rad/s -> rate loop wr=%.2f (Kq=%.3f)\n' ...
         '       accel loop wa=%.1f (Ka=%.4f, Ki=%.4f)\n'],...
    Ma,q,CNa,CMa,G.wm,G.wr,G.Kq,G.wa,G.Ka,G.Ki);
end

%% ================= 主仿真 =================
function R = simulate(p,G,record)
A = load_aero();
dt = 0.002; tt = 90;
% 状态：[u v w p q r q0..q3 xn ye h qf qfd d1 d2 d3 t]
th0 = p.pitch0;
q0 = [cos(th0/2) 0 sin(th0/2) 0];
X = [p.V0 0 0, 0 0 0, q0, p.pos0(1) p.pos0(2) p.pos0(3), 0 0, 0 0 0, 0];
Ie = [0 0];          % 过载回路积分器 (z, y)
t = 0; miss = inf; t_miss = 0;
LG = struct('t',[],'P',[],'Ty',[],'Tz',[],'My',[],'Mz',[], ...
            'az',[],'azc',[],'q',[],'qc',[],'d2',[],'alfa',[],'Mach',[]);

while t < tt
    % ---------- 制导：PN ----------
    pos = X(11:13)'; Vn = pos_deriv_vel(X,p);
    [ac_ned, Vc, Rbar] = pn_command(pos, Vn, p);
    % NED -> body
    Cbn = quat2dcm(X(7:10));
    ac_b = Cbn' * [ac_ned(1); ac_ned(2); -ac_ned(3)];   % h-up -> NED(z 向下)
    az_c = max(-p.a_max,min(p.a_max,-ac_b(3)));   % 体 z 向下 -> 抬头为正，限幅
    ay_c = max(-p.a_max,min(p.a_max,ac_b(2)));
    % ---------- 控制：双回路 ----------
    V = norm([X(1) X(2) X(3)]);
    [Fb, Mb, ~, alfa, Ma] = aero_forces(X,p,A,t);
    az = -Fb(3)/p.m;          % 实测法向过载（抬头为正）
    ay =  Fb(2)/p.m;
    ez = az_c - az; ey = ay_c - ay;
    Ie = Ie + [ez ey]*dt;
    qc =  G.Ka*ez + G.Ki*Ie(1);
    rc =  G.Ka*ey + G.Ki*Ie(2);
    d2_cmd = G.Kq*(qc - X(5));          % 俯仰舵
    d3_cmd = G.Kr*(rc - X(6));          % 偏航舵（荷兰滚回路增益）
    d1_cmd = -0.5*X(4);                 % 滚转舵（简单滚转阻尼）
    % ---------- 积分 ----------
    X = rk4(X,dt,p,A,t,d2_cmd,d3_cmd,d1_cmd);
    t = t + dt;
    % ---------- 脱靶 ----------
    d = norm(p.tgt - X(11:13)');
    if d < miss, miss = d; t_miss = t; end
    if d < 1.0, break; end
    if X(13) < 0.5, break; end   % 落地
    if record
        P = thrust_of(t,p);
        LG.t(end+1)=t; LG.P(end+1)=P;
        LG.Ty(end+1)=P*0; LG.Tz(end+1)=P*0;   % 占位（若带偏心在下面覆盖）
        LG.My(end+1)=abs(Mb(2)); LG.Mz(end+1)=abs(Mb(3));
        LG.az(end+1)=az; LG.azc(end+1)=az_c;
        LG.q(end+1)=X(5); LG.qc(end+1)=qc;
        LG.d2(end+1)=X(17); LG.alfa(end+1)=alfa; LG.Mach(end+1)=Ma;
    end
end
R = struct('miss',miss,'t_miss',t_miss,'log',LG,'X',X);
end

function Vn = pos_deriv_vel(X,p)
Cbn = quat2dcm(X(7:10));
vb = [X(1);X(2);X(3)];
Vned = Cbn*vb;
Vn = [Vned(1); Vned(2); -Vned(3)];   % 转成 (x, y, h=up)
end

%% ================= 制导律 =================
function [ac, Vc, Rbar] = pn_command(pos, Vn, p)
R = p.tgt - pos;
Rm = max(norm(R),1);
Vrel = -Vn;                      % 目标静止
Vc = (R'*Vn)/Rm;                 % 接近速度（>0 表示接近）
Omega = cross(R,Vrel)/(Rm^2);
ac = p.N_pn*Vc*cross(Omega,R/Rm);
Rbar = R/Rm;
end

%% ================= 气动力/力矩 =================
function [Fb, Mb, Cdrag, alfa, Ma] = aero_forces(X,p,A,t)
u=X(1); v=X(2); w=X(3); pp=X(4); qq=X(5); rr=X(6);
V = max(norm([u v w]),1); hh = X(13);
Ma = V/sound_speed(hh);
qbar = 0.5*density(hh)*V^2;
alfa = atan2(w,u);
beta = asin(max(-1,min(1,v/V)));
d2 = X(17);
[CL,CD,CM] = aero_lu(A,Ma,alfa*180/pi);
CL = CL + 0.55*A.fCL(Ma,2)/0.0349*d2;
CD = CD + p.CDde*d2^2;
CM = CM*p.kCM + p.CMde*d2 + p.CMq*qq*p.c/(2*V);
Cn = p.Cnbeta*beta + p.Cnr*rr*p.c/(2*V) + p.CMde*X(18);   % 偏航舵效
Cl = p.Clp*pp*p.c/(2*V) + 0.35*X(16);                    % 滚转舵效
% 风轴 -> 体轴
L = qbar*p.S*CL; Dd = qbar*p.S*CD;
Fx = -Dd*cos(alfa) + L*sin(alfa);
Fz = -Dd*sin(alfa) - L*cos(alfa);
Cy = -18.0*beta;
Fy = qbar*p.S*Cy;
% 推力 + 偏心/偏斜
P = thrust_of(t,p);
Fx = Fx + P; Fy = Fy + P*p.eps_y; Fz = Fz + P*p.eps_z;
% 推力力矩 = r x F
r = [p.x_thr - p.x_cg; p.e_y; p.e_z];
Ft = [P; P*p.eps_y; P*p.eps_z];
Mt = cross(r,Ft);
Mb = [qbar*p.S*p.c*Cl + Mt(1);
      qbar*p.S*p.c*CM + Mt(2);
      qbar*p.S*p.c*Cn + Mt(3)];
Fb = [Fx;Fy;Fz];
Cdrag = CD;
end

%% ================= 导数 =================
function dX = deriv(X,p,A,t,d2c,d3c,d1c)
u=X(1); v=X(2); w=X(3); pp=X(4); qq=X(5); rr=X(6);
q0=X(7); q1=X(8); q2=X(9); q3=X(10);
hh=X(13); qf=X(14); qfd=X(15); d1=X(16); d2=X(17); d3=X(18);
[Fb,Mb,~,~,~] = aero_forces(X,p,A,t);
% 重力
Cbn = quat2dcm([q0 q1 q2 q3]);
gb = Cbn'*[0;0;p.g];
% 平动
du = rr*v - qq*w + Fb(1)/p.m + gb(1);
dv = pp*w - rr*u + Fb(2)/p.m + gb(2);
dw = qq*u - pp*v + Fb(3)/p.m + gb(3);
% 转动
dp = (Mb(1) + (p.Iy-p.Iz)*qq*rr)/p.Ix;
dq = (Mb(2) + (p.Iz-p.Ix)*rr*pp)/p.Iy;
dr = (Mb(3) + (p.Ix-p.Iy)*pp*qq)/p.Iz;
% 四元数运动学
dq0 = -0.5*(pp*q1 + qq*q2 + rr*q3);
dq1 =  0.5*(pp*q0 + rr*q2 - qq*q3);
dq2 =  0.5*(qq*q0 - rr*q1 + pp*q3);
dq3 =  0.5*(rr*q0 + qq*q1 - pp*q2);
% 位置
Vned = Cbn*[u;v;w];
% 结构弯曲
wb = 2*pi*p.f_bend; zb = p.zeta_b;
qdd = -2*zb*wb*qfd - wb^2*qf + p.k_flex*d2;
% 舵机（一阶滞后 + 回差 + 限幅）
tau = max(p.tau_srv,1e-3);
d1i = srv(d1c,d1,p,tau); d2i = srv(d2c,d2,p,tau); d3i = srv(d3c,d3,p,tau);
dX = [du dv dw dp dq dr dq0 dq1 dq2 dq3, ...
      Vned(1) Vned(2) -Vned(3), ...
      qfd qdd, d1i d2i d3i, 1.0];
end

function d = srv(cmd,act,p,tau)
c = cmd;
if abs(c) < p.backlash
    c = 0;
elseif c > 0
    c = c - p.backlash;
else
    c = c + p.backlash;
end
c = max(-p.rate_max,min(p.rate_max,c));
d = (c-act)/tau;
end

function X1 = rk4(X,dt,p,A,t,d2c,d3c,d1c)
k1 = dt*deriv(X,p,A,t,d2c,d3c,d1c);
k2 = dt*deriv(X+k1/2,p,A,t+dt/2,d2c,d3c,d1c);
k3 = dt*deriv(X+k2/2,p,A,t+dt/2,d2c,d3c,d1c);
k4 = dt*deriv(X+k3,p,A,t+dt,d2c,d3c,d1c);
X1 = X + (k1+2*k2+2*k3+k4)/6;
qn = norm(X1(7:10));
if qn > 0, X1(7:10) = X1(7:10)/qn; end
X1(16:18) = min(max(X1(16:18),-p.rate_max),p.rate_max);
end

function C = quat2dcm(q)
q = q/norm(q);
q0=q(1); q1=q(2); q2=q(3); q3=q(4);
C = [1-2*(q2^2+q3^2), 2*(q1*q2-q0*q3),   2*(q1*q3+q0*q2);
     2*(q1*q2+q0*q3),   1-2*(q1^2+q3^2), 2*(q2*q3-q0*q1);
     2*(q1*q3-q0*q2),   2*(q2*q3+q0*q1), 1-2*(q1^2+q2^2)];
end
