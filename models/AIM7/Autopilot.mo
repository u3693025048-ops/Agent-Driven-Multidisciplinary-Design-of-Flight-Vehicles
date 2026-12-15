within AIM7;
package Autopilot "replaceable control laws"
  model TwoLoop "rate loop + acceleration loop"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real Kq = 0.589;
    parameter Real Kr = 0.53;
    parameter Real Ka = 0.0027;
    parameter Real Ki = 0.0016;
    parameter Real d_max = 0.2618;
    RealInput a_cmd[3] annotation(Placement(transformation(extent={{-110,30},{-90,50}})));
    RealInput a_meas[3] annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealInput rate[3] annotation(Placement(transformation(extent={{-110,-50},{-90,-30}})));
    RealOutput delta[3] annotation(Placement(transformation(extent={{90,-10},{110,10}})));
  protected
    Real Iz_int(start = 0), Iy_int(start = 0), qc, rc;
  equation
    der(Iz_int) = a_cmd[3] - a_meas[3];
    der(Iy_int) = a_cmd[2] - a_meas[2];
    qc = Ka*(a_cmd[3] - a_meas[3]) + Ki*Iz_int;
    rc = Ka*(a_cmd[2] - a_meas[2]) + Ki*Iy_int;
    delta = {max(-d_max, min(d_max, -0.5*rate[1])),
             max(-d_max, min(d_max, Kq*(qc - rate[2]))),
             max(-d_max, min(d_max, Kr*(rc - rate[3])))};
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/autopilot.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end TwoLoop;

  model RateOnly "rate loop only"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real Kq = 0.589;
    parameter Real Kr = 0.53;
    parameter Real d_max = 0.2618;
    RealInput a_cmd[3] annotation(Placement(transformation(extent={{-110,30},{-90,50}})));
    RealInput a_meas[3] annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealInput rate[3] annotation(Placement(transformation(extent={{-110,-50},{-90,-30}})));
    RealOutput delta[3] annotation(Placement(transformation(extent={{90,-10},{110,10}})));
  equation
    delta = {max(-d_max, min(d_max, -0.5*rate[1])),
             max(-d_max, min(d_max, Kq*(0.02*a_cmd[3] - rate[2]))),
             max(-d_max, min(d_max, Kr*(0.02*a_cmd[2] - rate[3])))};
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/autopilot.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end RateOnly;
end Autopilot;
