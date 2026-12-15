within AIM7;
package Groups "sub-assemblies, one diagram page each"
  model GuidanceLoop "guidance law + NED/body conversion"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    RealInput pos[3] annotation(Placement(
      transformation(extent={{-125,-5},{-105,15}})));
    RealInput vel[3] annotation(Placement(
      transformation(extent={{-125,-45},{-105,-25}})));
    RealInput q[4] annotation(Placement(
      transformation(extent={{-125,-85},{-105,-65}})));
    RealInput tgt[3] annotation(Placement(
      transformation(extent={{-125,35},{-105,55}})));
    RealOutput a_pitch annotation(Placement(
      transformation(origin = {-4, 0}, extent = {{105, 10}, {125, 30}}), iconTransformation(extent = {{105, 10}, {125, 30}})));
    RealOutput a_yaw annotation(Placement(
      transformation(origin = {-4, 0}, extent = {{105, -30}, {125, -10}}), iconTransformation(extent = {{105, -30}, {125, -10}})));
    replaceable Guidance.PN guidance annotation(Placement(
      transformation(origin = {-6, -22}, extent = {{-70, -10}, {-10, 60}})));
    Frames.BodyCmd frameCmd annotation(Placement(
      transformation(extent={{25,-30},{85,40}})));
  equation
    guidance.pos = pos;
    guidance.vel = vel;
    connect(tgt, guidance.tgt);
    connect(guidance.a_cmd, frameCmd.a_ned);
    connect(q, frameCmd.q);
    a_pitch = frameCmd.a_pitch;
    a_yaw = frameCmd.a_yaw;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}}),
        graphics={
          Rectangle(extent={{ -100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/guidance.png",
            extent={{ -80,-50},{80,80}}),
          Text(extent={{ -96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end GuidanceLoop;

  model ControlLoop "autopilot + servo + accel conversion"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    RealInput a_pitch annotation(Placement(
      transformation(origin = {4, 36}, extent = {{-125, 20}, {-105, 40}}), iconTransformation(extent = {{-125, 20}, {-105, 40}})));
    RealInput a_yaw annotation(Placement(
      transformation(origin = {4, 36}, extent = {{-125, -20}, {-105, 0}}), iconTransformation(extent = {{-125, -20}, {-105, 0}})));
    RealInput rate[3] annotation(Placement(
      transformation(origin = {4, 36}, extent = {{-125, -70}, {-105, -50}}), iconTransformation(extent = {{-125, -70}, {-105, -50}})));
    RealInput accB[3] annotation(Placement(
      transformation(origin = {4, 36}, extent = {{-125, -115}, {-105, -95}}), iconTransformation(extent = {{-125, -115}, {-105, -95}})));
    RealOutput delta[3] annotation(Placement(
      transformation(origin = {-4, 14}, extent = {{105, -20}, {125, 0}}), iconTransformation(extent = {{105, -20}, {125, 0}})));
    Frames.Accel frameMeas annotation(Placement(
      transformation(origin = {-8, 92}, extent = {{-70, -105}, {-20, -55}})));
    replaceable Autopilot.TwoLoop autopilot annotation(Placement(
      transformation(extent={{0,-20},{60,50}})));
    Actuator.Servo servo annotation(Placement(
      transformation(origin = {-78, -80}, extent = {{80, -20}, {140, 50}})));
  equation
    autopilot.a_cmd = {0, a_yaw, a_pitch};
    autopilot.a_meas = {0, frameMeas.a_yaw, frameMeas.a_pitch};
    connect(accB, frameMeas.accB);
    connect(rate, autopilot.rate);
    connect(autopilot.delta, servo.u);
    delta = servo.y;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}}),
        graphics={
          Rectangle(extent={{ -100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/autopilot.png",
            extent={{ -80,-50},{80,80}}),
          Text(extent={{ -96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end ControlLoop;

  model Plant "aero + propulsion + structure + 6-DOF"
    import Modelica.Blocks.Interfaces.RealInput;
    import Modelica.Blocks.Interfaces.RealOutput;
    RealInput delta[3] annotation(Placement(
      transformation(extent={{-140,10},{-120,30}})));
    RealOutput pos[3] annotation(Placement(
      transformation(extent={{120,50},{140,70}})));
    RealOutput velNED[3] annotation(Placement(
      transformation(extent={{120,15},{140,35}})));
    RealOutput q[4] annotation(Placement(
      transformation(extent={{120,-20},{140,0}})));
    RealOutput rate[3] annotation(Placement(
      transformation(extent={{120,-55},{140,-35}})));
    RealOutput accB[3] annotation(Placement(
      transformation(extent={{120,-90},{140,-70}})));
    Aerodynamics.TableAero aero annotation(Placement(
      transformation(extent={{-95,-55},{-35,15}})));
    Propulsion.BoostSustain thrust annotation(Placement(
      transformation(extent={{-95,25},{-35,85}})));
    Structure.FlexMode flex annotation(Placement(
      transformation(extent={{-20,-75},{30,-25}})));
    SixDOF vehicle annotation(Placement(
      transformation(extent={{40,-80},{100,80}})));
  equation
    connect(delta, vehicle.delta);
    connect(delta[2], aero.delta);
    connect(delta[2], flex.u);
    connect(vehicle.machOut, aero.mach);
    connect(vehicle.alphaOut, aero.alpha);
    connect(vehicle.betaOut, aero.beta);
    connect(aero.CL, vehicle.CL);
    connect(aero.CD, vehicle.CD);
    connect(aero.CM, vehicle.CM);
    connect(aero.CY, vehicle.CY);
    connect(aero.Cn, vehicle.Cn);
    connect(thrust.F, vehicle.Ft);
    connect(thrust.M, vehicle.Mt);
    connect(flex.alpha_flex, vehicle.alpha_flex);
    pos = vehicle.pos;
    velNED = vehicle.velNED;
    q = vehicle.qOut;
    rate = vehicle.rate;
    accB = vehicle.accB;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}}),
        graphics={
          Rectangle(extent={{ -100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/vehicle.png",
            extent={{ -80,-50},{80,80}}),
          Text(extent={{ -96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end Plant;
end Groups;
