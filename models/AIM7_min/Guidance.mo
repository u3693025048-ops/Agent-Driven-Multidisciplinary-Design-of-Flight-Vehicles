within AIM7;
package Guidance "replaceable guidance laws"
  partial model Base "guidance interface"
    parameter Real N_pn = 3.0;
    parameter Real a_max = 200.0 "command limit (m/s^2)";
    input Real pos[3];
    input Real vel[3] "missile NED velocity (x, y, h-up)";
    // The closing velocity and the line-of-sight rate are properties of the *relative* motion.
    // Using the missile velocity alone is correct only against a stationary target, which is why the
    // defect went unseen: as soon as the target moves the law chases a sightline that is rotating at
    // the wrong rate and the miss jumps to hundreds of metres.
    input Real tgtVel[3] "target NED velocity (x, y, h-up)";
    input Real tgt[3];
    output Real a_cmd[3];
  end Base;

  model PN "proportional navigation on the relative motion"
    extends Base;
    Real R[3];
    Real Rm;
    Real Vc;
    Real Vrel[3];
    Real Omega[3];
  equation
    R = tgt - pos;
    Rm = max(sqrt(R[1]^2 + R[2]^2 + R[3]^2), 1);
    Vrel = vel - tgtVel;
    Vc = (R[1]*Vrel[1] + R[2]*Vrel[2] + R[3]*Vrel[3])/Rm;
    Omega = cross(R, -Vrel)/Rm^2;
    a_cmd = {max(-a_max, min(a_max, N_pn*Vc*(Omega[2]*R[3]/Rm - Omega[3]*R[2]/Rm))),
             max(-a_max, min(a_max, N_pn*Vc*(Omega[3]*R[1]/Rm - Omega[1]*R[3]/Rm))),
             max(-a_max, min(a_max, N_pn*Vc*(Omega[1]*R[2]/Rm - Omega[2]*R[1]/Rm)))};
  end PN;

  model PNH "proportional navigation with a heading-error term"
    extends Base;
    parameter Real K_head = 1.0 "heading-error gain";
    Real R[3];
    Real Rm;
    Real Vc;
    Real Vn;
    Real Vrel[3];
    Real Omega[3];
    Real rHat[3];
    Real vHat[3];
    Real perp[3];
    Real aPn[3];
  equation
    R = tgt - pos;
    Rm = max(sqrt(R[1]^2 + R[2]^2 + R[3]^2), 1);
    Vrel = vel - tgtVel;
    Vn = max(sqrt(Vrel[1]^2 + Vrel[2]^2 + Vrel[3]^2), 1);
    Vc = (R[1]*Vrel[1] + R[2]*Vrel[2] + R[3]*Vrel[3])/Rm;
    Omega = cross(R, -Vrel)/Rm^2;
    rHat = R/Rm;
    vHat = Vrel/Vn;
    perp = vHat - (vHat[1]*rHat[1] + vHat[2]*rHat[2] + vHat[3]*rHat[3])*rHat;
    aPn = {N_pn*Vc*(Omega[2]*R[3]/Rm - Omega[3]*R[2]/Rm),
           N_pn*Vc*(Omega[3]*R[1]/Rm - Omega[1]*R[3]/Rm),
           N_pn*Vc*(Omega[1]*R[2]/Rm - Omega[2]*R[1]/Rm)};
    a_cmd = {max(-a_max, min(a_max, aPn[1] - K_head*Vn*perp[1])),
             max(-a_max, min(a_max, aPn[2] - K_head*Vn*perp[2])),
             max(-a_max, min(a_max, aPn[3] - K_head*Vn*perp[3]))};
  end PNH;

  model Pursuit "pure pursuit (for replacement demo)"
    extends Base;
    Real R[3];
    Real Rm;
    Real Vrel[3];
  equation
    R = tgt - pos;
    Rm = max(sqrt(R[1]^2 + R[2]^2 + R[3]^2), 1);
    Vrel = vel - tgtVel;
    a_cmd = {max(-a_max, min(a_max, 20*Vrel[1]/max(sqrt(Vrel[1]^2 + Vrel[2]^2 + Vrel[3]^2), 1)
                             * R[1]/Rm)),
             max(-a_max, min(a_max, 20*Vrel[2]/max(sqrt(Vrel[1]^2 + Vrel[2]^2 + Vrel[3]^2), 1)
                             * R[2]/Rm)),
             max(-a_max, min(a_max, 20*Vrel[3]/max(sqrt(Vrel[1]^2 + Vrel[2]^2 + Vrel[3]^2), 1)
                             * R[3]/Rm))};
  end Pursuit;
end Guidance;
