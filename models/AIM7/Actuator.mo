within AIM7;
package Actuator "servo blocks"
  model Servo "lag + backlash + rate limit"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real tau = 0.020;
    parameter Real backlash = 0.10*Modelica.Constants.pi/180;
    parameter Real rateMax = 15*Modelica.Constants.pi/180;
    parameter Real dMax = 15*Modelica.Constants.pi/180;
    RealInput u[3] annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealOutput y[3] annotation(Placement(transformation(extent={{90,-10},{110,10}})));
  protected
    Real us[3];
  equation
    for i in 1:3 loop
      us[i] = noEvent(if abs(u[i]) < backlash then 0
                      elseif u[i] > 0 then u[i] - backlash
                      else u[i] + backlash);
      der(y[i]) = max(-rateMax, min(rateMax, (us[i] - y[i])/tau));
    end for;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/servo.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end Servo;
end Actuator;
