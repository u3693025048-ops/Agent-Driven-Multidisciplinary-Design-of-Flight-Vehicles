within AIM7;
model Mission "top level: three replaceable sub-assemblies"
  parameter Real tgtXYZ[3] = {20000, 0, 6500};

  Sources.FixedTarget tgt annotation(Placement(
    transformation(origin = {-4, -46}, extent = {{-185, 10}, {-155, 40}})));
  Groups.GuidanceLoop guidanceLoop annotation(Placement(
    transformation(extent={{-140,0},{-70,90}})));
  Groups.ControlLoop controlLoop annotation(Placement(
    transformation(extent={{-40,-40},{30,70}})));
  Groups.Plant plant annotation(Placement(
    transformation(origin = {-4, 0}, extent = {{60, -60}, {180, 90}})));
equation
  connect(tgt.tgt, guidanceLoop.tgt) annotation(Line(
    points={{-159,-21},{-148,-21},{-148,65},{-140,65}}, color={0,0,127}, thickness=0.8));
  connect(plant.pos, guidanceLoop.pos) annotation(Line(
    points={{194,60},{190,60},{190,104},{-150,104},{-150,47},{-140,47}},
    color={120,90,0}, thickness=0.8));
  connect(plant.velNED, guidanceLoop.vel) annotation(Line(
    points={{194,34},{186,34},{186,97},{-158,97},{-158,29},{-140,29}},
    color={120,90,0}, thickness=0.8));
  connect(plant.q, guidanceLoop.q) annotation(Line(
    points={{194,7.5},{182,7.5},{182,90},{-166,90},{-166,11},{-140,11}},
    color={120,90,0}, thickness=0.8));
  connect(guidanceLoop.a_pitch, controlLoop.a_pitch) annotation(Line(
    points={{-70,54},{-55,54},{-55,32},{-40,32}}, color={0,0,127}, thickness=0.8));
  connect(guidanceLoop.a_yaw, controlLoop.a_yaw) annotation(Line(
    points={{-70,36},{-48,36},{-48,10},{-40,10}}, color={0,0,127}, thickness=0.8));
  connect(plant.rate, controlLoop.rate) annotation(Line(
    points={{194,-19},{186,-19},{186,-72},{-54,-72},{-54,-18},{-40,-18}},
    color={120,90,0}, thickness=0.8));
  connect(plant.accB, controlLoop.accB) annotation(Line(
    points={{194,-45},{183,-45},{183,-79},{-58,-79},{-58,-43},{-40,-43}},
    color={120,90,0}, thickness=0.8));
  connect(controlLoop.delta, plant.delta) annotation(Line(
    points={{30,10},{45,10},{45,30},{38,30}}, color={0,0,127}, thickness=0.8));
  annotation(
    Diagram(coordinateSystem(preserveAspectRatio=false,
      extent={{-200,-95},{200,120}}, grid={2,2})),
    Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
      graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
        fillColor={255,255,255}, fillPattern=FillPattern.Solid),
        Bitmap(fileName="modelica://AIM7/Resources/Images/vehicle.png",
          extent={{-70,-50},{70,80}}),
        Text(extent={{-90,-96},{90,-62}}, textColor={0,0,127},
          textString="%name")}));
end Mission;
