within AIM7;
package Frames "coordinate conversions"
  model BodyCmd "NED accel -> body channels"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    RealInput a_ned[3] annotation(Placement(transformation(extent={{-110,5},{-90,25}})));
    RealInput q[4] annotation(Placement(transformation(extent={{-110,-45},{-90,-25}})));
    RealOutput a_pitch annotation(Placement(transformation(extent={{90,20},{110,40}})));
    RealOutput a_yaw annotation(Placement(transformation(extent={{90,-40},{110,-20}})));
  protected
    Real Cb[3, 3], ab[3];
  equation
    Cb = Functions.dcm(q);
    ab = transpose(Cb)*{a_ned[1], a_ned[2], -a_ned[3]};
    a_pitch = -ab[3];
    a_yaw = ab[2];
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/frames.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end BodyCmd;

  model Accel "body accel -> channels"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    RealInput accB[3] annotation(Placement(transformation(extent={{-110,-10},{-90,10}})));
    RealOutput a_pitch annotation(Placement(transformation(extent={{90,20},{110,40}})));
    RealOutput a_yaw annotation(Placement(transformation(extent={{90,-40},{110,-20}})));
  equation
    a_pitch = -accB[3];
    a_yaw = accB[2];
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/frames.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end Accel;
end Frames;
