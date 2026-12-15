within AIM7;
model SixDOF "rigid 6-DOF airframe"
  import Modelica.Blocks.Interfaces.RealInput;
  import Modelica.Blocks.Interfaces.RealOutput;
  parameter Real m = 231.34;
  parameter Real Ix = 3.7477;
  parameter Real Iy = 207.0;
  parameter Real Iz = 207.0;
  parameter Real S = 0.032365;
  parameter Real c = 0.203;
  parameter Real g = 9.80665;
  parameter Real pos0[3] = {0, 0, 15000};
  parameter Real pitch0 = -0.402;

  RealInput CL annotation(Placement(transformation(extent={{-110,58},{-90,78}})));
  RealInput CD annotation(Placement(transformation(extent={{-110,33},{-90,53}})));
  RealInput CM annotation(Placement(transformation(extent={{-110,8},{-90,28}})));
  RealInput CY annotation(Placement(transformation(extent={{-110,-17},{-90,3}})));
  RealInput Cn annotation(Placement(transformation(extent={{-110,-42},{-90,-22}})));
  RealInput Ft[3] annotation(Placement(transformation(extent={{-110,-92},{-90,-72}})));
  RealInput Mt[3] annotation(Placement(transformation(extent={{-110,-117},{-90,-97}})));
  RealInput alpha_flex annotation(Placement(transformation(extent={{-110,-62},{-90,-42}})));
  RealInput delta[3] annotation(Placement(transformation(extent={{-110,83},{-90,103}})));

  RealOutput pos[3] annotation(Placement(transformation(extent={{90,58},{110,78}})));
  RealOutput velNED[3] annotation(Placement(transformation(extent={{90,33},{110,53}})));
  RealOutput rate[3] annotation(Placement(transformation(extent={{90,8},{110,28}})));
  RealOutput accB[3] annotation(Placement(transformation(extent={{90,-17},{110,3}})));
  RealOutput qOut[4] annotation(Placement(transformation(extent={{90,-42},{110,-22}})));
  RealOutput machOut annotation(Placement(transformation(extent={{90,-67},{110,-47}})));
  RealOutput alphaOut annotation(Placement(transformation(extent={{90,-92},{110,-72}})));
  RealOutput betaOut annotation(Placement(transformation(extent={{90,-117},{110,-97}})));

  Real u[3](start = {270, 0, 0});
  Real w[3](start = {0, 0, 0});
  Real q[4](start = {cos(pitch0/2), 0, sin(pitch0/2), 0});
  Real V, alpha, beta, mach, qbar, Cb[3, 3], gb[3], Fb[3], Mb[3];
equation
  V = sqrt(u[1]^2 + u[2]^2 + u[3]^2);
  alpha = atan2(u[3], u[1]) + alpha_flex;
  beta = asin(max(-1, min(1, u[2]/max(V, 1e-3))));
  mach = V/max(Functions.soundSpeed(pos[3]), 1);
  qbar = 0.5*Functions.rho(pos[3])*V^2;
  Cb = Functions.dcm(q);
  gb = transpose(Cb)*{0, 0, g};
  Fb = {-CD*qbar*S*cos(alpha) + CL*qbar*S*sin(alpha),
        CY*qbar*S,
        -CD*qbar*S*sin(alpha) - CL*qbar*S*cos(alpha)} + Ft;
  Mb = {0.3*delta[1]*qbar*S*c, CM*qbar*S*c, Cn*qbar*S*c} + Mt;
  der(u) = cross(w, u) + (Fb + m*gb)/m;
  der(w) = {(Mb[1] - (Iz - Iy)*w[2]*w[3])/Ix,
            (Mb[2] - (Ix - Iz)*w[3]*w[1])/Iy,
            (Mb[3] - (Iy - Ix)*w[1]*w[2])/Iz};
  der(q) = Functions.quatDer(w, q);
  der(pos) = {Cb[1, 1]*u[1] + Cb[1, 2]*u[2] + Cb[1, 3]*u[3],
              Cb[2, 1]*u[1] + Cb[2, 2]*u[2] + Cb[2, 3]*u[3],
             -(Cb[3, 1]*u[1] + Cb[3, 2]*u[2] + Cb[3, 3]*u[3])};
  velNED = {Cb[1, 1]*u[1] + Cb[1, 2]*u[2] + Cb[1, 3]*u[3],
            Cb[2, 1]*u[1] + Cb[2, 2]*u[2] + Cb[2, 3]*u[3],
           -(Cb[3, 1]*u[1] + Cb[3, 2]*u[2] + Cb[3, 3]*u[3])};
  rate = w;
  accB = Fb/m;
  qOut = q;
  machOut = mach;
  alphaOut = alpha*180/Modelica.Constants.pi;
  betaOut = beta*180/Modelica.Constants.pi;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/vehicle.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
end SixDOF;
