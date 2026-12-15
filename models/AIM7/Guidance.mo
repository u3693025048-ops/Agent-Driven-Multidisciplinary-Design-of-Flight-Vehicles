within AIM7;
package Guidance "replaceable guidance laws"
  model PN "proportional navigation"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real N_pn = 4;
    parameter Real a_max = 78.5;
    RealInput pos[3] annotation(Placement(transformation(extent={{-110,30},{-90,50}})));
    RealInput vel[3] annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealInput tgt[3] annotation(Placement(transformation(extent={{-110,-50},{-90,-30}})));
    RealOutput a_cmd[3] annotation(Placement(transformation(extent={{90,-10},{110,10}})));
  protected
    Real R[3], Rm, Vc, Om[3], ax, ay, az;
  equation
    R = tgt - pos;
    Rm = max(sqrt(R[1]^2 + R[2]^2 + R[3]^2), 1);
    Vc = (R[1]*vel[1] + R[2]*vel[2] + R[3]*vel[3])/Rm;
    Om = cross(R, -vel)/Rm^2;
    ax = N_pn*Vc*(Om[2]*R[3]/Rm - Om[3]*R[2]/Rm);
    ay = N_pn*Vc*(Om[3]*R[1]/Rm - Om[1]*R[3]/Rm);
    az = N_pn*Vc*(Om[1]*R[2]/Rm - Om[2]*R[1]/Rm);
    a_cmd = {max(-a_max, min(a_max, ax)), max(-a_max, min(a_max, ay)),
             max(-a_max, min(a_max, az))};
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/guidance.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end PN;

  model Pursuit "pure pursuit (replacement demo)"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real a_max = 78.5;
    parameter Real K = 20;
    RealInput pos[3] annotation(Placement(transformation(extent={{-110,30},{-90,50}})));
    RealInput vel[3] annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealInput tgt[3] annotation(Placement(transformation(extent={{-110,-50},{-90,-30}})));
    RealOutput a_cmd[3] annotation(Placement(transformation(extent={{90,-10},{110,10}})));
  protected
    Real R[3], Rm, Vm;
  equation
    R = tgt - pos;
    Rm = max(sqrt(R[1]^2 + R[2]^2 + R[3]^2), 1);
    Vm = max(sqrt(vel[1]^2 + vel[2]^2 + vel[3]^2), 1);
    a_cmd = {max(-a_max, min(a_max, K*vel[1]/Vm*R[1]/Rm)),
             max(-a_max, min(a_max, K*vel[2]/Vm*R[2]/Rm)),
             max(-a_max, min(a_max, K*vel[3]/Vm*R[3]/Rm))};
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/guidance.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end Pursuit;
end Guidance;
