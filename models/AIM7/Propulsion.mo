within AIM7;
package Propulsion "propulsion blocks"
  model BoostSustain "boost-sustain with misalignment"
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real T_boost = 27000;
    parameter Real t_boost = 3.5;
    parameter Real T_sus = 7000;
    parameter Real t_sus = 9.5;
    parameter Real x_thr = 3.45;
    parameter Real x_cg = 2.284;
    parameter Real e_y = 0;
    parameter Real e_z = 0;
    parameter Real eps_y = 0;
    parameter Real eps_z = 0;
    RealOutput F[3] annotation(Placement(transformation(extent={{90,10},{110,30}})));
    RealOutput M[3] annotation(Placement(transformation(extent={{90,-30},{110,-10}})));
  protected
    Real P, Ft[3], r[3];
  equation
    P = if time <= t_boost then T_boost elseif time <= t_sus then T_sus else 0;
    Ft = {P, P*eps_y, P*eps_z};
    r = {x_thr - x_cg, e_y, e_z};
    F = Ft;
    M = {r[2]*Ft[3] - r[3]*Ft[2], r[3]*Ft[1] - r[1]*Ft[3],
         r[1]*Ft[2] - r[2]*Ft[1]};
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/thrust.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end BoostSustain;
end Propulsion;
