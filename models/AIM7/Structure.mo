within AIM7;
package Structure "flexible body"
  model FlexMode "first bending mode"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real f1 = 46.63;
    parameter Real zeta = 0.02;
    parameter Real k_flex = 0.30;
    RealInput u annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealOutput alpha_flex annotation(Placement(transformation(extent={{90,-10},{110,10}})));
  protected
    Real wb, x(start = 0), xd(start = 0);
  equation
    wb = 2*Modelica.Constants.pi*f1;
    der(x) = xd;
    der(xd) = -2*zeta*wb*xd - wb^2*x + k_flex*u;
    alpha_flex = x;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/flex.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end FlexMode;
end Structure;
