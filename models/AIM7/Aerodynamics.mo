within AIM7;
package Aerodynamics "aerodynamic blocks"
  model TableAero "SU2 table + fin effectiveness"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real kCM = 5.7;
    parameter Real CMde = 10.6;
    parameter Real CDde = 0.15;
    parameter Real CLde = 16.0;
    parameter Real Cnbeta = 6.8;
    RealInput mach annotation(Placement(transformation(extent={{-110,70},{-90,90}})));
    RealInput alpha annotation(Placement(transformation(extent={{-110,30},{-90,50}})));
    RealInput beta annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealInput delta annotation(Placement(transformation(extent={{-110,-50},{-90,-30}})));
    RealOutput CL annotation(Placement(transformation(extent={{90,70},{110,90}})));
    RealOutput CD annotation(Placement(transformation(extent={{90,35},{110,55}})));
    RealOutput CM annotation(Placement(transformation(extent={{90,0},{110,20}})));
    RealOutput CY annotation(Placement(transformation(extent={{90,-35},{110,-15}})));
    RealOutput Cn annotation(Placement(transformation(extent={{90,-70},{110,-50}})));
  equation
    CL = Functions.interp2(mach, alpha, AeroData.CL, AeroData.nM, AeroData.nA) + CLde*delta;
    CD = Functions.interp2(mach, alpha, AeroData.CD, AeroData.nM, AeroData.nA) + CDde*delta^2;
    CM = kCM*Functions.interp2(mach, alpha, AeroData.CM, AeroData.nM, AeroData.nA) + CMde*delta;
    CY = -18.0*beta;
    Cn = Cnbeta*beta;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/aero.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end TableAero;
end Aerodynamics;
