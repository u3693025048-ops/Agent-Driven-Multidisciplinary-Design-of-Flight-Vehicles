package AIM7 "AIM-7 Sparrow guidance and control (modular)"
  extends Modelica.Icons.Package;

  annotation (Documentation(info="<html>
  <p>Modular 6-DOF model of the AIM-7 Sparrow with replaceable
  guidance law, autopilot and aerodynamic database.</p>
  <p>Replaceable components: <code>Guidance.Base</code>,
  <code>Autopilot.Base</code>. Aerodynamics from SU2 (Mach x alpha).</p>
  </html>"));
end AIM7;
