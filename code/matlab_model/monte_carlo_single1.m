function monte_carlo_single1()
% 单文件蒙特卡洛仿真 | 修改 RUN_CASE 选择工况
% 'T'目标机动(T0-T3)  'G'交战几何(G0-G4)  'AP'驾驶仪(AP0-AP4)
% 'R'综合鲁棒(R0-R2)  'TH'推力与结构耦合曲线（新增）
%
% 相对原版的物理改动：
%   1) 气动系数改为 SU2 计算得到的插值表（Mach × α），力矩按参考弦长 c=0.203 m 归一化
%   2) 加入结构模型：质量 231.34 kg、Ix 3.75、Iy=Iz 207.0 kg·m²（OpenSeesPy 结构解），
%      并耦合一阶弯曲模态 f1=46.63 Hz（结构-控制 ★1）
%   3) 舵机传动作一级滞后 + 回差死区（结构-控制 ★2）
%   4) 推力改为助推-续航曲线，并计入偏心距 e 与推力线偏斜角 ε（推力-控制 ★6）
clc; close all; rng(42);
RUN_CASE='TH'; SUB_IDX=0; N_MC=100; KILL_R=10;
% RUN_CASE: 'T'|'G'|'AP'|'R' 单类别, 'ALL' 全部类别, 'TH' 推力曲线

%% ── RL_PARAMS_BEGIN ──
rl_w1=7.5; rl_zeta1=0.75; rl_tao1=0.12;
rl_w2=7.5; rl_zeta2=0.75; rl_tao2=0.12;
rl_w3=15; rl_zeta3=0.70; rl_N_pn=4; rl_gama_max_deg=45;
%% ── RL_PARAMS_END ──

global AERO CMD LOG
AERO = load_aero_table();

% 结构模型（OpenSeesPy）: m=231.34kg  Ix=3.7477  Iy=Iz=207.0
% 刚度/弯曲: f1=46.63Hz  f2=116.26Hz  f3(扭转)=136.01Hz
% ── AIM-7 麻雀参数（结构与气动均取自本项目模型）──
%   结构：m=231.34kg  Ix=3.7477  Iy=Iz=207.0（OpenSeesPy 等效梁）
%   气动：SU2 插值表（Mach x alpha），S=0.032365 c=0.203 L=3.66
%   推力：Mk58 助推 27kN/3.5s + 续航 7kN/6s
%   发射：15 km 高空、Ma 0.9（a=295m/s → V0=270m/s）
base=struct('x0',0,'y0',15000,'z0',0,'V0',270,...
    'theta0',0,'phiv0',0,'upsilon0',0,'gama0',0,'phi0',0,...
    'Jx',3.7477,'Jy',207.0,'Jz',207.0,'m',231.34,...
    'S',0.032365,'L',3.660,'c',0.203,'x_cg',2.284,'g',9.8,...
    'T_boost',27000,'t_boost',3.5,'T_sus',7000,'t_sus',9.5,...
    'x_thrust',3.45,'P',7000,'V_ref',750,'h_ref',15000,...
    'e_y',0,'e_z',0,'eps_y',0,'eps_z',0,...
    'f_bend',46.63,'zeta_bend',0.02,'k_flex',0.35,'kCM',5.7,'CMde',10.6,...
    'tau_srv',0.020,'backlash_deg',0.10,'rate_max_deg',15,...
    'T_x0',20000,'T_y0',6500,'T_z0',0,'T_Vx',0,'T_Vy',0,...
    'T_Vz_amp',0,'T_Vz_freq',0.2,'N_pn',rl_N_pn,...
    'CLA_s',1,'CD0_s',1,'mza_s',1,'CZB_s',1,...
    'w1',rl_w1,'zeta1',rl_zeta1,'tao1',rl_tao1,...
    'w2',rl_w2,'zeta2',rl_zeta2,'tao2',rl_tao2,...
    'w3',rl_w3,'zeta3',rl_zeta3,'gama_max_deg',rl_gama_max_deg);

if strcmpi(RUN_CASE,'TH')
    run_thrust_case(base);
    return
end

if strcmpi(RUN_CASE,'SIG')
    run_sign_test(base);
    return
end

if strcmpi(RUN_CASE,'ALL')
    ALL_SUMM={};
    for rc_={'T','G','AP','R'}
        s=run_category(rc_{1},SUB_IDX,N_MC,KILL_R,base);
        ALL_SUMM=[ALL_SUMM, s];
    end
    print_table(ALL_SUMM,N_MC,KILL_R,'T/G/AP/R 全工况');
    return
end
s=run_category(RUN_CASE,SUB_IDX,N_MC,KILL_R,base);
print_table(s,N_MC,KILL_R,RUN_CASE);
end % main

%% ================= 气动插值表 =================
function A=load_aero_table()
f=fullfile(fileparts(mfilename('fullpath')),'aero_table_su2.mat');
if ~isfile(f)
    f=fullfile(fileparts(mfilename('fullpath')),'aero','aero_table_su2.mat');
end
S=load(f);
A.Mach=double(S.Mach(:)'); A.alpha=double(S.alpha_deg(:)');
CL=double(S.CL_delta); CD=double(S.CD_inv); CM=double(S.CMz_delta);
[X,Y]=ndgrid(A.Mach,A.alpha);
A.fCL=griddedInterpolant(X,Y,CL,'linear','linear');
A.fCD=griddedInterpolant(X,Y,CD,'linear','linear');
A.fCM=griddedInterpolant(X,Y,CM,'linear','linear');
A.c=0.203; A.S=0.032365;
fprintf('气动表: %d Mach x %d alpha  (%s)\n',numel(A.Mach),numel(A.alpha),f);
end

function [CL,CD,CM]=aero_lookup(Ma,alpha_deg)
% 二维线性插值（表外按端点钳位）；负攻角按对称性：CL/CM 奇，CD 偶
global AERO
Ma=min(max(Ma,min(AERO.Mach)),max(AERO.Mach));
al=max(min(alpha_deg,max(AERO.alpha)),min(AERO.alpha));
if al < 0
    [CLp,CDp,CMp]=aero_lookup(Ma,-al);
    CL=-CLp; CD=CDp; CM=-CMp; return
end
CL=AERO.fCL(Ma,al);
CD=AERO.fCD(Ma,al);
CM=AERO.fCM(Ma,al);
end

%% ================= 舵效符号标定 =================
function run_sign_test(base)
p=base; p.record=false;
dt=0.001; tt=4; n=round(tt/dt);
for cmddeg=[0 -5]
    XK=[p.V0,p.upsilon0,p.gama0,p.phi0,p.theta0,p.phiv0,0,0,0,p.x0,p.y0,p.z0,0,0,0,0,0,0];
    cmd=cmddeg*pi/180;
    fprintf('\n--- 固定舵偏 %+0.1f deg ---\n',cmddeg);
    fprintf('  t     theta   alpha   wz(deg/s)  d_act(deg)\n');
    for k=1:n
        XK=real(rk4f(XK,dt,p,cmd,0,0));
        if mod(k,round(0.5/dt))==0
            C45=180/pi;
            th=XK(5); up=XK(2); ga=XK(3); ph=XK(4); pv=XK(6);
            bt=asin(max(-1,min(1,cos(th)*(cos(ga)*sin(ph-pv)+sin(up)*sin(ga)*cos(ph-pv))-sin(th)*cos(up)*sin(ga))));
            al=asin(max(-1,min(1,(cos(th)*(sin(up)*cos(ga)*cos(ph-pv)-sin(ga)*sin(ph-pv))-sin(th)*cos(up)*cos(ga))/max(cos(bt),1e-6))));
            fprintf(' %4.1f  %7.2f  %7.2f  %8.2f   %7.2f\n',...
                k*dt, th*C45, al*C45, XK(9)*C45, XK(16)*C45);
        end
    end
end
end

%% ================= 推力曲线 =================
function [P,Ty,Tz]=thrust_curve(t,p)
% 助推-续航：0~t_boost 助推，其后续航，t_sus 后熄火
if t<=p.t_boost
    P=p.T_boost;
elseif t<=p.t_sus
    P=p.T_sus;
else
    P=0;
end
Ty=P*p.eps_y;  Tz=P*p.eps_z;
end

%% ================= 推力耦合曲线工况 =================
function run_thrust_case(base)
global LOG
D2R=pi/180;
% 偏心/偏斜的蒙特卡洛样本
N=16;
e_sig=0.004;      % 偏心距 4 mm (1σ)
eps_sig=0.05*D2R; % 推力线偏斜 0.05°(1σ)
rng(7);
N=4;
E=[e_sig*randn(N,2), eps_sig*randn(N,2)];

fprintf('\n══ 推力-控制耦合：偏心 e=[%.0f,%.0f] mm(1σ)，偏斜 ε=%.2f°(1σ) ══\n',...
    e_sig*1000,e_sig*1000,eps_sig/D2R);

REC=cell(N,1);
for k=1:N
    p=base;
    p.e_y=E(k,1); p.e_z=E(k,2); p.eps_y=E(k,3); p.eps_z=E(k,4);
    p.rec=true; p.dbg=(k==1);
    LOG=[];
    try
        r=sim_s(p);
        REC{k}=struct('log',LOG,'res',r,'e',E(k,:));
        fprintf('  [%2d] e=(%+.1f,%+.1f)mm  ε=(%+.3f,%+.3f)°  峰值姿态偏差 %.3f°  脱靶 %.2f m\n',...
            k,E(k,1)*1000,E(k,2)*1000,E(k,3)/D2R,E(k,4)/D2R,...
            r.max_att_err,r.miss);
    catch ME
        fprintf('  [%2d] ERR %s\n',k,ME.message);
    end
end

plot_thrust_coupling(REC,base);
end

function plot_thrust_coupling(REC,base)
% 英文大字号版：只画与弹道无关的推力耦合量，避免发散轨迹带来的伪像
D2R=pi/180; C45=180/pi;
ok=~cellfun(@isempty,REC); REC=REC(ok); N=numel(REC);
if N==0, warning('无有效算例'); return; end

F_T=24; F_L=20; F_K=16; F_LG=16;
lg=REC{1}.log; t=lg.t;

fig=figure('Name','Thrust-control coupling','Position',[40 40 1600 980],...
    'Color','w');
tl=tiledlayout(2,2,'Padding','compact','TileSpacing','compact');

% (1) 推力曲线
ax1=nexttile; hold(ax1,'on'); grid(ax1,'on'); box(ax1,'on');
plot(ax1,t,lg.P/1000,'b-','LineWidth',3);
xline(ax1,base.t_boost,'--r','LineWidth',2);
xline(ax1,base.t_sus,'--r','LineWidth',2);
text(ax1,base.t_boost+0.3,max(lg.P)/1000*0.92,'Boost end','FontSize',F_L);
text(ax1,base.t_sus+0.3,max(lg.P)/1000*0.75,'Burnout','FontSize',F_L);
xlabel(ax1,'Time (s)','FontSize',F_L);
ylabel(ax1,'Thrust (kN)','FontSize',F_L);
title(ax1,'(a) Thrust profile: boost + sustain','FontSize',F_T);
set(ax1,'FontSize',F_K);

% (2) 侧向力分量
ax2=nexttile; hold(ax2,'on'); grid(ax2,'on'); box(ax2,'on');
for k=1:N
    plot(ax2,REC{k}.log.t,REC{k}.log.Ty,'-','Color',[0.20 0.45 0.85 0.75],'LineWidth',1.8);
    plot(ax2,REC{k}.log.t,REC{k}.log.Tz,'-','Color',[0.85 0.35 0.20 0.75],'LineWidth',1.8);
end
xlabel(ax2,'Time (s)','FontSize',F_L);
ylabel(ax2,'Side force (N)','FontSize',F_L);
title(ax2,'(b) Misalignment side forces','FontSize',F_T);
legend(ax2,{'T_y','T_z'},'FontSize',F_LG,'Location','northeast');
set(ax2,'FontSize',F_K);

% (3) 干扰力矩
ax3=nexttile; hold(ax3,'on'); grid(ax3,'on'); box(ax3,'on');
for k=1:N
    plot(ax3,REC{k}.log.t,sqrt(REC{k}.log.My.^2+REC{k}.log.Mz.^2),...
        '-','Color',[0.3 0.3 0.3 0.7],'LineWidth',1.8);
end
xlabel(ax3,'Time (s)','FontSize',F_L);
ylabel(ax3,'|M| (N·m)','FontSize',F_L);
title(ax3,'(c) Disturbance moment from eccentricity','FontSize',F_T);
set(ax3,'FontSize',F_K);

% (4) 偏心距 -> 等效配平角（解析，与弹道无关）
ax4=nexttile; hold(ax4,'on'); grid(ax4,'on'); box(ax4,'on');
egrid=linspace(0,10,60)/1000;      % m
cases=[2.5 15000; 4.0 9000];       % [Mach, altitude]
cols=[0.10 0.35 0.75; 0.85 0.35 0.15];
for ic=1:2
    Ma=cases(ic,1); h=cases(ic,2);
    T=288.15-0.0065*h; a=sqrt(1.4*287.05*max(T,216.65));
    V=Ma*a; ro=1.2495*(1-0.0065*h/288.15)^4.25588; q=0.5*ro*V^2;
    CMa=(aero_lookup(Ma,2)-aero_lookup(Ma,0))/(2*pi/180)*base.kCM;
    Mrest=abs(CMa)*q*base.S*base.c;
    dalpha=egrid*base.T_boost/Mrest*C45;
    plot(ax4,egrid*1000,dalpha,'-','Color',cols(ic,:),'LineWidth',3);
    txt{ic}=sprintf('Ma %.1f, h %.0f km',Ma,h/1000);
end
xlabel(ax4,'Thrust eccentricity  e  (mm)','FontSize',F_L);
ylabel(ax4,'Equivalent trim angle (deg)','FontSize',F_L);
title(ax4,'(d) Eccentricity vs trim disturbance','FontSize',F_T);
legend(ax4,txt,'FontSize',F_LG,'Location','northwest');
set(ax4,'FontSize',F_K);

title(tl,'AIM-7 thrust-control and structure-control coupling',...
    'FontSize',28,'FontWeight','bold');
outpng=fullfile(fileparts(mfilename('fullpath')),'fig_thrust_coupling.png');
exportgraphics(fig,outpng,'Resolution',200,'BackgroundColor','white');
fprintf('图已保存: %s\n',outpng);
end

%% ================= 原蒙特卡洛框架 =================
function SUMM=run_category(RUN_CASE,SUB_IDX,N_MC,KILL_R,base)
switch upper(RUN_CASE)
  case 'T'
    SC={struct('name','T1:匀速直飞','T_Vz_amp',0,'T_Vy',0,'T_Vz_freq',0.20),...
        struct('name','T2:低频小幅度机动','T_Vz_amp',25,'T_Vy',12,'T_Vz_freq',0.40),...
        struct('name','T3:中频中等幅度机动','T_Vz_amp',55,'T_Vy',28,'T_Vz_freq',0.75),...
        struct('name','T4:高频较大幅度机动','T_Vz_amp',85,'T_Vy',45,'T_Vz_freq',1.20)};
    sf={'T_Vz_amp',20;'T_Vz_freq',0.20;'T_Vx',20;'T_Vy',15};
  case 'G'
    SC={struct('name','G1:标称几何≈21km','T_x0',15000,'T_y0',4000,'T_z0',7000,'y0',9000,'z0',-2000),...
        struct('name','G2:近距小偏置','T_x0',10000,'T_y0',3500,'T_z0',6000,'y0',5500,'z0',1500),...
        struct('name','G3:近距中等偏置','T_x0',8500,'T_y0',2000,'T_z0',6500,'y0',4000,'z0',2500),...
        struct('name','G4:远距小偏置','T_x0',28000,'T_y0',5000,'T_z0',10000,'y0',8000,'z0',5000),...
        struct('name','G5:远距大偏置','T_x0',23000,'T_y0',2000,'T_z0',14000,'y0',10000,'z0',-3000)};
    sf={'x0',1200;'y0',1200;'z0',1200;'T_x0',2500;'T_y0',800;'T_z0',1500};
  case 'AP'
    SC={struct('name','AP1:全标称','w1',40.0,'zeta1',0.75,'tao1',0.20,'w2',35.0,'zeta2',0.75,'tao2',0.20,'w3',40.0,'zeta3',0.70),...
        struct('name','AP2:时间常数退化','w1',40.0,'zeta1',0.75,'tao1',0.30,'w2',35.0,'zeta2',0.75,'tao2',0.30,'w3',40.0,'zeta3',0.70),...
        struct('name','AP3:轻度退化','w1',34.0,'zeta1',0.62,'tao1',0.24,'w2',29.8,'zeta2',0.62,'tao2',0.24,'w3',34.0,'zeta3',0.58),...
        struct('name','AP4:中度退化','w1',26.0,'zeta1',0.50,'tao1',0.28,'w2',22.8,'zeta2',0.50,'tao2',0.28,'w3',26.0,'zeta3',0.45),...
        struct('name','AP5:重度退化','w1',19.0,'zeta1',0.40,'tao1',0.32,'w2',16.6,'zeta2',0.40,'tao2',0.32,'w3',19.0,'zeta3',0.35)};
    sf={'w1',5.0;'zeta1',0.08;'w2',4.4;'zeta2',0.08};
  case 'R'
    D2R=pi/180;
    SC={struct('name','R1:全标称基准','CD0_s',1.00,'CLA_s',1.00,'mza_s',1.00,'m',231.34),...
        struct('name','R2:多参数综合摄动','CD0_s',1.18,'CLA_s',0.85,'mza_s',0.85,'m',270),...
        struct('name','R3:大初始姿态偏差','CD0_s',1.00,'CLA_s',1.00,'mza_s',1.00,'m',231.34,...
               'theta0',-20*D2R,'phi0',15*D2R,'upsilon0',-15*D2R,'gama0',-12*D2R)};
    sf={'CD0_s',0.12;'CLA_s',0.12;'mza_s',0.12;'m',18;...
        'e_y',0.002;'e_z',0.002;...
        'theta0',7*D2R;'phi0',7*D2R;'upsilon0',7*D2R;'gama0',7*D2R};
end

if SUB_IDX>0 && SUB_IDX<=numel(SC); SC=SC(SUB_IDX); end
nsc=numel(SC); RES=cell(nsc,1);
for sc=1:nsc
    fprintf('\n══════ 子工况 %s ══════\n',SC{sc}.name);
    fprintf('  [Run] Hit  Miss(m)  PeakNy(g)  PM(°)   BW(rad/s)  GM(dB)\n');
    res=struct('miss',nan(N_MC,1),'peak_ny',nan(N_MC,1),...
               'pitch_pm',nan(N_MC,1),'pitch_bw',nan(N_MC,1),'pitch_gm',nan(N_MC,1));
    p0=mst(base,SC{sc});
    for k=1:N_MC
        p=anoise(p0,sf);
        try
            r=sim_s(p);
            res.miss(k)=r.miss; res.peak_ny(k)=r.peak_ny;
            res.pitch_pm(k)=r.pitch_pm; res.pitch_bw(k)=r.bw_pitch; res.pitch_gm(k)=r.gm_pitch;
            hit=res.miss(k)<KILL_R;
            fprintf('  [%3d] %-4s %7.2f   %6.2f  %7.1f  %8.2f  %7.2f\n',...
                k,tf2str(hit),res.miss(k),res.peak_ny(k),res.pitch_pm(k),res.pitch_bw(k),res.pitch_gm(k));
        catch ME
            fprintf('  [%3d] ERR: %s\n',k,ME.message);
        end
    end
    RES{sc}=res;
    print_summary(res,KILL_R,SC{sc}.name);
end
plot_results(RES,SC,KILL_R,RUN_CASE);
SUMM={};
for sc=1:nsc
    mv=RES{sc}.miss(~isnan(RES{sc}.miss));
    SUMM{sc}=struct('name',SC{sc}.name,...
        'hr', sum(mv<KILL_R)/numel(mv)*100,...
        'sep',quantile(mv,0.5),...
        'ny', mean(RES{sc}.peak_ny(~isnan(RES{sc}.peak_ny))),...
        'pm', mean(RES{sc}.pitch_pm(~isnan(RES{sc}.pitch_pm))),...
        'bw', mean(RES{sc}.pitch_bw(~isnan(RES{sc}.pitch_bw))),...
        'gm', mean(RES{sc}.pitch_gm(~isnan(RES{sc}.pitch_gm))));
end
end

function print_table(SUMM,N_MC,KILL_R,label)
fprintf('\n╔════════════════════════════════════════════════════════════════════════════════╗\n');
fprintf('║  [%s] 汇总总表  N=%d/子工况   KILL_R=%.0fm\n', label, N_MC, KILL_R);
fprintf('╠════════════════════════════════════════════════════════════════════════════════╣\n');
fprintf('  %-34s %7s %7s %8s %8s %8s %8s\n','子工况','命中率%','SEP(m)','PeakNy(g)','PM(°)','BW(r/s)','GM(dB)');
fprintf('  %s\n',repmat('-',1,80));
for i=1:numel(SUMM)
    s=SUMM{i};
    fprintf('  %-34s %6.1f%% %7.2f %8.2f %8.1f %8.2f %8.1f\n',...
        s.name, s.hr, s.sep, s.ny, s.pm, s.bw, s.gm);
end
fprintf('╚════════════════════════════════════════════════════════════════════════════════╝\n');
end

function s=tf2str(b); if b; s='HIT'; else; s='MISS'; end; end

function print_summary(res,kr,nm)
mv=res.miss(~isnan(res.miss));
ny=res.peak_ny(~isnan(res.peak_ny));
pp=res.pitch_pm(~isnan(res.pitch_pm));
bw=res.pitch_bw(~isnan(res.pitch_bw));
gm=res.pitch_gm(~isnan(res.pitch_gm));
sep=quantile(mv,0.5); hr=sum(mv<kr)/numel(mv)*100;
fprintf('──────────────────────────────────\n');
fprintf('【汇总】%s\n',nm);
fprintf('  命中率(miss<%.0fm): %.1f%%  SEP: %.2fm\n',kr,hr,sep);
fprintf('  峰值法向过载: %.2f±%.2fg  max=%.2fg\n',mean(ny),std(ny),max(ny));
fprintf('  俯仰PM: %.1f±%.1f°  BW: %.2f±%.2f rad/s  GM: %.1f±%.1f dB\n',...
    mean(pp),std(pp),mean(bw),std(bw),mean(gm),std(gm));
fprintf('──────────────────────────────────\n');
end

function plot_results(RES,SC,kr,rc)
nsc=numel(SC); c=lines(nsc);
figure('Name',sprintf('MC工况%s',rc),'Position',[40 40 1300 800]);
for sc=1:nsc
    mv=RES{sc}.miss(~isnan(RES{sc}.miss));
    subplot(2,3,1); hold on;
    histogram(mv,12,'FaceAlpha',0.5,'DisplayName',SC{sc}.name);
    subplot(2,3,2); hold on;
    mv2=sort(mv); plot(mv2,(1:numel(mv2))'/numel(mv2),'LineWidth',2,'Color',c(sc,:),'DisplayName',SC{sc}.name);
    subplot(2,3,4); hold on;
    ny=RES{sc}.peak_ny(~isnan(RES{sc}.peak_ny));
    histogram(ny,12,'FaceAlpha',0.5,'DisplayName',SC{sc}.name);
    subplot(2,3,5); hold on;
    pp=RES{sc}.pitch_pm(~isnan(RES{sc}.pitch_pm));
    histogram(pp,12,'FaceAlpha',0.5,'DisplayName',SC{sc}.name);
end
subplot(2,3,1); xline(kr,'--r'); xlabel('脱靶量(m)'); title('脱靶量分布'); legend('FontSize',7); grid on;
subplot(2,3,2); xline(kr,'--r'); xlabel('脱靶量(m)'); ylabel('CDF'); title('CDF'); legend('FontSize',7); grid on;
subplot(2,3,3); krs=[5,10,15,20,30,50]; Pk=zeros(numel(krs),nsc);
for sc=1:nsc; mv=RES{sc}.miss(~isnan(RES{sc}.miss));
    for ki=1:numel(krs); Pk(ki,sc)=sum(mv<krs(ki))/numel(mv)*100; end; end
bar(krs,Pk,'grouped'); xlabel('杀伤半径(m)'); ylabel('%'); title('命中概率'); grid on;
subplot(2,3,4); xlabel('峰值法向过载(g)'); title('法向过载分布'); legend('FontSize',7); grid on;
subplot(2,3,5); xlabel('俯仰PM(°)'); title('俯仰相位裕度PM分布'); legend('FontSize',7); grid on;
subplot(2,3,6); hold on; grid on;
for sc=1:nsc
    bw=RES{sc}.pitch_bw(:); gm=RES{sc}.pitch_gm(:); ok=~isnan(bw)&~isnan(gm);
    scatter(bw(ok),gm(ok),10,c(sc,:),'filled','MarkerFaceAlpha',0.5,'DisplayName',SC{sc}.name);
end
xlabel('带宽BW(rad/s)'); ylabel('幅值裕度GM(dB)'); title('BW-GM散点'); legend('FontSize',7);
sgtitle(sprintf('工况%s | N=%d/子工况',rc,numel(RES{1}.miss)),'FontSize',10);
end

% ======== 局部函数 ========
function p=mst(b,s); p=b; fn=fieldnames(s); for i=1:numel(fn); p.(fn{i})=s.(fn{i}); end; end
function p=anoise(p,sf)
for i=1:size(sf,1); f=sf{i,1}; if isfield(p,f); p.(f)=p.(f)+sf{i,2}*randn; end; end
end

function res=sim_s(p)
global CMD LOG
dt=0.001; tt=70; t=0;
% 状态: 1V 2ups 3gam 4phi 5theta 6phiv 7wx 8wy 9wz 10x 11y 12z
%       13 q_bend 14 qdot_bend 15 delta_roll 16 delta_pitch 17 delta_yaw
XK=[p.V0,p.upsilon0,p.gama0,p.phi0,p.theta0,p.phiv0,0,0,0,p.x0,p.y0,p.z0,0,0,0,0,0,0];
CMD=[0,0,0];
T=[p.T_x0;p.T_y0;p.T_z0];
gs=cg(p);
cs=struct('Ee_ay',0,'Ee_az',0,'ul',p.upsilon0,'pl',p.phi0,'ddx',0,'ddy',0,'ddz',0);
mn=inf; mp=inf; pny=0; i=0; maxatt=0;
if isfield(p,'rec')&&p.rec
    LOG=struct('t',[],'P',[],'Ty',[],'Tz',[],'Mx',[],'My',[],'Mz',[],...
        'att_err',[],'qflex',[],'delta_srv',[]);
end
while t<tt
    i=i+1; t=t+dt;
    XK=real(rk4f(XK,dt,p,cs.ddz,cs.ddy,cs.ddx));
    TVz=p.T_Vz_amp*cos(p.T_Vz_freq*t);
    T=T+[p.T_Vx;p.T_Vy;TVz]*dt;
    [N1,N2,G1,G2,gc]=gf(T(1),T(2),T(3),XK,p.T_Vx,p.T_Vy,TVz,p.N_pn);
    [~,~,~,cs,ny]=cf(XK,N1,N2,G1,G2,gc,gs,dt,cs,p);
    pny=max(pny,ny);
    % 姿态偏差（推力-控制 ★6 判据）
    [P,Ty,Tz,Mx,My,Mz]=thrust_forces(XK,p,XK(18));
    att_err=att_error(XK,p,Mx,My,Mz);
    maxatt=max(maxatt,att_err);
    if isfield(p,'rec')&&p.rec
        LOG.t(end+1)=t; LOG.P(end+1)=P; LOG.Ty(end+1)=Ty; LOG.Tz(end+1)=Tz;
        LOG.Mx(end+1)=Mx; LOG.My(end+1)=My; LOG.Mz(end+1)=Mz;
        LOG.att_err(end+1)=att_err;
        LOG.qflex(end+1)=XK(13); LOG.delta_srv(end+1)=XK(16);
    end
    if isfield(p,'dbg')&&p.dbg&&abs(mod(t,2.0))<dt
        fprintf('   t=%5.1f V=%5.0f y=%6.0f z=%6.0f th=%6.1f al=%5.1f ddz=%6.1f R=%7.0f\n',...
            t,XK(1),XK(11),XK(12),XK(5)*57.3,XK(5)*57.3-XK(3)*57.3,XK(16)*57.3,...
            norm(XK(10:12)'-T));
    end
    mn2=norm(XK(10:12)'-T);
    if mn2<mn; mn=mn2; tm=t; end
    if mn2<5; break; end
    if i>10&&mn2>mp&&mn2>mn*1.5; break; end
    mp=mn2;
end
res=struct('miss',mn,'t_impact',tm,'peak_ny',pny,...
    'pitch_pm',gs.pm_pitch,'bw_pitch',gs.bw_pitch,'gm_pitch',gs.gm_pitch,...
    'max_att_err',maxatt);
end

%% ================= 推力（偏心+偏斜）=================
function [P,Ty,Tz,Mx,My,Mz]=thrust_forces(XK,p,t)
[P,Ty,Tz]=thrust_curve(t,p);
% 推力作用点相对质心：x 向 (x_thrust - x_cg)，侧向偏心 e
rx=p.x_thrust-p.x_cg;  ry=p.e_y;  rz=p.e_z;
Fx=P; Fy=Ty; Fz=Tz;
Mx=ry*Fz-rz*Fy;
My=rz*Fx-rx*Fz;
Mz=rx*Fy-ry*Fx;
end

function e=att_error(XK,p,Mx,My,Mz)
% 推力干扰力矩与气动恢复力矩平衡所需的等效偏角（度）
global AERO
V=XK(1); y=XK(11);
ro=ra(y); q=0.5*ro*V^2;
a_snd=sqrt(1.4*287.05*max(288.15-0.0065*y,216.65)); Ma=V/a_snd;
CMa=(aero_lookup(Ma,2)-aero_lookup(Ma,0))/(2*pi/180)*p.kCM;
Mrest=abs(CMa)*q*p.S*p.c+1e-6;
e=min(30,sqrt(My^2+Mz^2)/Mrest*57.3);
end

function ro=ra(y); ro=1.2495*(1-0.0065*y/288.15)^4.25588; end

%% ================= 自动驾驶仪增益 =================
function g=cg(p)
global AERO
C45=180/pi; V=p.V_ref; y=p.h_ref; S=p.S; L=p.L; c=p.c;
Jz=p.Jz; Jy=p.Jy; Jx=p.Jx; m=p.m;
ro=ra(y); q=0.5*ro*V^2;
a_ref=sqrt(1.4*287.05*max(288.15-0.0065*y,216.65));
Ma_ref=V/a_ref;
[~,~,~]=aero_lookup(Ma_ref,0);
CL2=aero_lookup(Ma_ref,2); CL0=aero_lookup(Ma_ref,0);
CM2=aero_lookup(Ma_ref,2); CM0=aero_lookup(Ma_ref,0);
CNa=(CL2-CL0)/(2/C45);           % 1/rad
CMa=(CM2-CM0)/(2/C45)*p.kCM;     % 1/rad（按几何静稳定度标定）
CMde=p.CMde;                     % 舵效 1/rad（c 归一化工程值）
CLde=0.55*CNa;
mza=CMa*p.mza_s; CLA=CNa*p.CLA_s;
% 俯仰
aa=-mza*q*S*c/Jz; adz=-CMde*q*S*c/Jz;
ba=(p.P+CLA*q*S)/m/V; bdz=CLde*q*S/m/V;
wm=sqrt(max(aa,1e-3)); Tm_=1/wm; zm=ba/2*Tm_;
kdu=-(adz*ba-aa*bdz)/aa; A2=-bdz/(adz*ba-aa*bdz);
Tdu=adz/(adz*ba-aa*bdz); KACT=-1; w1=p.w1; z1=p.zeta1; tao=p.tao1;
M0v=w1^2/wm^2/tao; M1v=(tao+2*z1/w1)*M0v-1; M2v=(1/w1^2+2*z1*tao/w1)*M0v-2*zm/wm;
J=KACT*kdu*[Tdu V*A2 0;1 0 Tdu;0 V 1]; x2=J\[M2v;M1v;M0v];
g.Kg=x2(1); g.KA=x2(2); g.WI=x2(3); g.KDC=g.WI/g.KA/V+1;
% 偏航（按对称性复用俯仰系数）
ab=-mza*q*S*c/Jy; ady=-CMde*q*S*c/Jy;
bb=(p.P+abs(CNa)*q*S)/m/V; bdy=CLde*q*S/m/V;
wp=sqrt(max(ab,1e-3)); Tp_=1/wp; zp=bb/2*Tp_;
kdp=-(ady*bb-ab*bdy)/ab; A2p=-bdy/(ady*bb-ab*bdy);
Tdp=ady/(ady*bb-ab*bdy); w2=p.w2; z2=p.zeta2; tao=p.tao2;
M0p=w2^2/wp^2/tao; M1p=(tao+2*z2/w2)*M0p-1; M2p=(1/w2^2+2*z2*tao/w2)*M0p-2*zp/wp;
Jp=KACT*kdp*[Tdp -V*A2p 0;1 0 Tdp;0 -V 1]; x2p=Jp\[M2p;M1p;M0p];
g.Kgp=x2p(1); g.KAp=x2p(2); g.WIp=x2p(3); g.KDCp=-g.WIp/g.KAp/V+1;
% 滚转
cdx=-(-0.30)*q*S*c/Jx; w3=p.w3; z3=p.zeta3;
g.Kgama=w3^2/(-KACT*cdx); g.Kwx=(0-2*z3*w3)/(KACT*cdx); g.KACT=KACT;
g.CNa=CNa; g.CMa=CMa;
% 鲁棒性指标
try
    M0_ol=KACT*kdu*(g.WI+g.KA*V);
    M1_ol=KACT*kdu*(g.Kg+g.WI*Tdu);
    M2_ol=KACT*kdu*(g.Kg*Tdu+g.KA*V*A2);
    HGp=tf([M2_ol M1_ol M0_ol],[Tm_^2 2*Tm_*zm 1 0]);
    [gm_v,pm_v]=margin(HGp);
    g.pm_pitch=pm_v; g.gm_pitch=20*log10(abs(gm_v));
    g.bw_pitch=bandwidth(feedback(HGp,1));
catch; g.pm_pitch=NaN; g.gm_pitch=NaN; g.bw_pitch=NaN; end
end

%% ================= 气动力系数（SU2 插值表）=================
function c=af(XK,p,bt,al)
C45=180/pi; V=XK(1); wx=XK(7); wy=XK(8); wz=XK(9);
L=p.L; c_=p.c; S=p.S;
y=XK(11); ro=ra(y); q=0.5*ro*V^2;
a_snd=sqrt(1.4*287.05*max(288.15-0.0065*y,216.65)); Ma=V/a_snd;
dr=XK(15); dp=XK(16); dy=XK(17);       % 实际舵偏（含滞后/回差）
qflex=XK(13);
alpha_tot=al + p.k_flex*qflex;          % 结构弯曲附加攻角 (★1)
[CL,CD,CM]=aero_lookup(Ma,alpha_tot*C45);
CNa=aero_lookup(Ma,2); CN0=aero_lookup(Ma,0); CNa=(CNa-CN0)/(2/C45);
CLde=0.55*CNa; CMde=p.CMde;
CMq=-38.0;                              % 俯仰阻尼（c 归一化，几何估计）
CD=p.CD0_s*CD;
c=[CD,...
   CL+CLde*dp,...
   0.0,...
   -0.30*dr,...
   CM*p.mza_s*p.kCM-CMde*dp+CMq*wz*c_/(2*max(V,1)),...
   0.0];
end

%% ================= 六自由度方程 =================
function dXK=df(XK,p,ddz,ddy,ddx)
g0=p.g; m=p.m; S=p.S; L=p.L; c_=p.c; P0=p.P;
Jx=p.Jx; Jy=p.Jy; Jz=p.Jz;
V=XK(1);up=XK(2);ga=XK(3);ph=XK(4);th=XK(5);pv=XK(6);
wx=XK(7);wy=XK(8);wz=XK(9);y=XK(11);
bt=asin(max(-1,min(1,cos(th)*(cos(ga)*sin(ph-pv)+sin(up)*sin(ga)*cos(ph-pv))-sin(th)*cos(up)*sin(ga))));
al=asin(max(-1,min(1,(cos(th)*(sin(up)*cos(ga)*cos(ph-pv)-sin(ga)*sin(ph-pv))-sin(th)*cos(up)*cos(ga))/max(cos(bt),1e-6))));
gv=asin(max(-1,min(1,1/max(cos(th),1e-6)*(cos(al)*sin(bt)*sin(up)-sin(al)*sin(bt)*cos(ga)*cos(up)+cos(bt)*sin(ga)*cos(up)))));
ro=ra(y); qbar=0.5*ro*V^2;
c=af(XK,p,bt,al);
Fx=c(1)*qbar*S; Fy=c(2)*qbar*S; Fz=c(3)*qbar*S;
Mx=c(4)*qbar*S*c_; My=c(5)*qbar*S*c_; Mz=c(6)*qbar*S*c_;
% 推力（含偏心与偏斜）
[P,Ty,Tz,Mt_x,Mt_y,Mt_z]=thrust_forces(XK,p,XK(18));
Fx=Fx+P; Fy=Fy+Ty; Fz=Fz+Tz;
Mx=Mx+Mt_x; My=My+Mt_y; Mz=Mz+Mt_z;
dv=(P*cos(al)*cos(bt)-c(1)*qbar*S-m*g0*sin(th))/m;
dth=(P*(sin(al)*cos(gv)+cos(al)*sin(bt)*sin(gv))+Fy*cos(gv)-Fz*sin(gv)-m*g0*cos(th))/(m*V);
dpv=-(P*(sin(al)*sin(gv)-cos(al)*sin(bt)*cos(gv))+Fy*sin(gv)+Fz*cos(gv))/(m*V*max(cos(th),1e-6));
dwx=(Mx-(Jz-Jy)*wy*wz)/Jx; dwy=(My-(Jx-Jz)*wx*wz)/Jy; dwz=(Mz-(Jy-Jx)*wy*wx)/Jz;
dup=wy*sin(ga)+wz*cos(ga);
dph=(wy*cos(ga)-wz*sin(ga))/max(cos(up),1e-6);
dga=wx-tan(up)*(wy*cos(ga)-wz*sin(ga));
% ---- 结构一阶弯曲模态（结构-控制 ★1）
wb=2*pi*p.f_bend; zb=p.zeta_bend;
q_b=XK(13); qd_b=XK(14); d_pitch=XK(16);
qdd_b=-2*zb*wb*qd_b-wb^2*q_b+p.k_flex*1.0*d_pitch;
% ---- 舵机一阶滞后（结构-控制 ★2）
% 注意：XK(15)=roll, XK(16)=pitch, XK(17)=yaw；命令 ddx=roll, ddz=pitch, ddy=yaw
tau=max(p.tau_srv,1e-3);
d_srv=[(ddx_cmd_lim(ddx,p)-XK(15))/tau, ...
       (ddx_cmd_lim(ddz,p)-XK(16))/tau, ...
       (ddx_cmd_lim(ddy,p)-XK(17))/tau];
dXK=[dv,dup,dga,dph,dth,dpv,dwx,dwy,dwz,...
     V*cos(th)*cos(pv),V*sin(th),-V*cos(th)*sin(pv),...
     qd_b,qdd_b,d_srv(1),d_srv(2),d_srv(3),1.0];
end

function v=ddx_cmd_lim(cmd,p)
% 回差死区 + 限幅
dz=max(p.backlash_deg,0)/2*pi/180;
if abs(cmd)<dz; v=0; elseif cmd>0; v=cmd-dz; else; v=cmd+dz; end
lim=p.rate_max_deg*pi/180; v=max(-lim,min(lim,v));
end

function XK1=rk4f(XK,dt,p,ddz,ddy,ddx)
k1=dt*df(XK,p,ddz,ddy,ddx); k2=dt*df(XK+k1/2,p,ddz,ddy,ddx);
k3=dt*df(XK+k2/2,p,ddz,ddy,ddx); k4=dt*df(XK+k3,p,ddz,ddy,ddx);
XK1=XK+(k1+2*k2+2*k3+k4)/6;
end

function [N1,N2,G1,G2,gc]=gf(Tx,Ty,Tz,XK,TVx,TVy,TVz,Np)
g0=9.8; V=XK(1);up=XK(2);ga=XK(3);ph=XK(4);th=XK(5);pv=XK(6);
x=XK(10);y=XK(11);z=XK(12);
Vax=V*cos(th)*cos(pv); Vay=V*sin(th); Vaz=-V*cos(th)*sin(pv);
R=max(norm([x-Tx,y-Ty,z-Tz]),0.1);
Vrx=TVx-Vax; Vry=TVy-Vay; Vrz=TVz-Vaz;
qy=((Tz-z)*Vrx-(Tx-x)*Vrz)/R^2; qz=((Tx-x)*Vry-(Ty-y)*Vrx)/R^2;
Vc=-(Vrx*(Tx-x)+Vry*(Ty-y)+Vrz*(Tz-z))/R;
ayb=cos(up)*cos(ga)*Np*Vc*qz+(sin(up)*sin(ph)*cos(ga)+cos(ph)*sin(ga))*(-Np*Vc*qy);
azb=-cos(up)*sin(ga)*Np*Vc*qz+(cos(ph)*cos(ga)-sin(up)*sin(ph)*sin(ga))*(-Np*Vc*qy);
gc=0; N1=ayb/g0; N2=azb/g0;
G1=cos(up)*cos(ga); G2=-cos(up)*sin(ga);
end

function [ddx,ddy,ddz,cs,ny]=cf(XK,N1,N2,G1,G2,gc,gs,dt,cs,p)
C45=180/pi; g0=p.g; m=p.m; S=p.S; L=p.L;
V=XK(1);up=XK(2);ga=XK(3);ph=XK(4);th=XK(5);pv=XK(6);wx=XK(7);y=XK(11);
bt=asin(max(-1,min(1,cos(th)*(cos(ga)*sin(ph-pv)+sin(up)*sin(ga)*cos(ph-pv))-sin(th)*cos(up)*sin(ga))));
al=asin(max(-1,min(1,(cos(th)*(sin(up)*cos(ga)*cos(ph-pv)-sin(ga)*sin(ph-pv))-sin(th)*cos(up)*cos(ga))/max(cos(bt),1e-6))));
ro=ra(y); q=0.5*ro*V^2;
c=af(XK,p,bt,al);
Fx=c(1)*q*S; Fy=c(2)*q*S; Fz=c(3)*q*S;
T=[cos(al)*cos(bt) sin(al) -cos(al)*sin(bt);-sin(al)*cos(bt) cos(al) sin(al)*sin(bt);sin(bt) 0 cos(bt)];
Fb=T*[-Fx;Fy;Fz]; ayb=Fb(2)/m; azb=Fb(3)/m;
ny=sqrt(ayb^2+azb^2)/g0;
ayc=N1*g0+G1*g0; eay=gs.KDC*ayc-ayb-(gs.KDC-1)*G1*g0;
ddz=gs.KACT*(-gs.WI*up+(cs.Ee_ay+gs.KA*eay*dt)-gs.Kg/dt*(up-cs.ul));
ddz=max(-15/C45,min(15/C45,ddz));
cs.Ee_ay=cs.Ee_ay+gs.KA*eay*dt; cs.ul=up;
azc=N2*g0+G2*g0; eaz=gs.KDCp*azc-azb-(gs.KDCp-1)*G2*g0;
ddy=gs.KACT*(-gs.WIp*ph+(cs.Ee_az+gs.KAp*eaz*dt)-gs.Kgp/dt*(ph-cs.pl));
ddy=ddy-0.003*wx*ayb; ddy=max(-15/C45,min(15/C45,ddy));
cs.Ee_az=cs.Ee_az+gs.KAp*eaz*dt; cs.pl=ph;
ddx=gs.KACT*(gs.Kgama*(gc-ga)-gs.Kwx*wx);
ddx=max(-15/C45,min(15/C45,ddx));
cs.ddx=ddx; cs.ddy=ddy; cs.ddz=ddz;
end
