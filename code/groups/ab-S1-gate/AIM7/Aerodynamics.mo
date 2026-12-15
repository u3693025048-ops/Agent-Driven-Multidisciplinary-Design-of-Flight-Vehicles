within AIM7;
package Aerodynamics "replaceable aerodynamic models"
  partial model Base "aero interface"
    input Real mach;
    input Real alpha "deg";
    input Real beta "deg";
    input Real delta "pitch fin, rad";
    // The yaw fin has to be an input of its own. It used to be folded away: the pitching fin was the
    // only deflection the model saw, the yaw moment was written as Cn = Cnbeta beta with no fin term
    // and the side force as CY = -18 beta with no fin term either. The lateral channel therefore had
    // no control authority at all, and a crossing target was unhittable no matter how fast the
    // missile flew - which is the defect that made every moving-target case miss by kilometres.
    input Real deltaYaw "yaw fin, rad";
    output Real CL;
    output Real CD;
    output Real CM;
    output Real CY;
    output Real Cn;
    // the damping derivatives live on the interface: the airframe needs them in its moment equation
    parameter Real CMq = -38.0 "pitch damping coefficient";
    parameter Real Cnr = -25.0 "yaw damping coefficient";
  end Base;

  model TableAero "SU2 table + fin effectiveness"
    extends Base;
    parameter Real kCM = -1.0 "moment calibration, refitted to the SU2 table";
    parameter Real CMde = 5.0 "pitch fin effectiveness 1/rad";
    parameter Real CDde = 0.15;
    parameter Real Cnbeta = -6.8 "yaw static stability";
    parameter Real CLde = 0.55;
    // lateral fin effectiveness: a fin at fifteen degrees must be able to generate a yaw moment
    // comparable with the weathercock term at a few degrees of sideslip
    parameter Real CYde = 6.0 "side force per radian of yaw fin";
    parameter Real Cnde = 6.0 "yaw moment per radian of yaw fin";
  equation
    CL = Functions.interp2(mach, alpha, AeroData.CL, AeroData.nM, AeroData.nA)
         + CLde*16.0*delta;
    CD = Functions.interp2(mach, alpha, AeroData.CD, AeroData.nM, AeroData.nA)
         + CDde*delta^2;
    CM = kCM*Functions.interp2(mach, alpha, AeroData.CM, AeroData.nM, AeroData.nA)
         + CMde*delta;
    CY = -18.0*beta + CYde*deltaYaw;
    Cn = Cnbeta*beta + Cnde*deltaYaw;
  end TableAero;
end Aerodynamics;
