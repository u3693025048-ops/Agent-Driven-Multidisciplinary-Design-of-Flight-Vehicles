within AIM7;
package Propulsion "replaceable thrust models"
  partial model Base "thrust model interface"
    parameter Real T_boost = 27000;
    parameter Real t_boost = 3.5;
    parameter Real T_sus = 7000;
    parameter Real t_sus = 9.5;
    parameter Real e_y = 0 "lateral eccentricity (m)";
    parameter Real e_z = 0;
    parameter Real eps_y = 0 "angular misalignment (rad)";
    parameter Real eps_z = 0;
    input Real time;
    output Real F[3] "thrust force in body axes (N)";
    output Real M[3] "thrust moment about CG (N.m)";
  end Base;

  model BoostSustain "Mk58 boost-sustain with misalignment"
    extends Base;
    parameter Real x_thr = 3.45 "thrust application point (m)";
    parameter Real x_cg = 2.284;
    Real P;
  protected
    Real r[3];
    Real Ft[3];
  equation
    P = if time <= t_boost then T_boost
        elseif time <= t_sus then T_sus
        else 0;
    Ft = {P, P*eps_y, P*eps_z};
    r = {x_thr - x_cg, e_y, e_z};
    F = Ft;
    M = {(r[2]*Ft[3] - r[3]*Ft[2]),
         (r[3]*Ft[1] - r[1]*Ft[3]),
         (r[1]*Ft[2] - r[2]*Ft[1])};
  end BoostSustain;

  model ConstantThrust "simple constant-thrust variant"
    extends Base;
    parameter Real T_const = 10000;
    equation
    F = {if time <= t_sus then T_const else 0, 0, 0};
    M = zeros(3);
  end ConstantThrust;
end Propulsion;
