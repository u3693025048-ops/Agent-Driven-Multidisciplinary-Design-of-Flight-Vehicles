within AIM7;
package Functions "helper functions"
  function interp2 "bilinear interpolation on the aero grid"
    input Real mach;
    input Real alpha;
    input Real tab[:];
    input Integer nM;
    input Integer nA;
    output Real y;
  protected
    Real m1, m2, a1, a2, tm, ta;
    Integer i, j;
  algorithm
    tm := min(max(mach, AeroData.mach[1]), AeroData.mach[nM]);
    ta := min(max(abs(alpha), AeroData.alpha[1]), AeroData.alpha[nA]);
    i := 1;
    while i < nM and tm > AeroData.mach[i + 1] loop
      i := i + 1;
    end while;
    i := min(i, nM - 1);
    j := 1;
    while j < nA and ta > AeroData.alpha[j + 1] loop
      j := j + 1;
    end while;
    j := min(j, nA - 1);
    m1 := AeroData.mach[i];  m2 := AeroData.mach[i + 1];
    a1 := AeroData.alpha[j]; a2 := AeroData.alpha[j + 1];
    y := (tab[(i - 1)*nA + j]*(m2 - tm)*(a2 - ta)
        + tab[i*nA + j]*(tm - m1)*(a2 - ta)
        + tab[(i - 1)*nA + j + 1]*(m2 - tm)*(ta - a1)
        + tab[i*nA + j + 1]*(tm - m1)*(ta - a1))
        / ((m2 - m1)*(a2 - a1));
    if alpha < 0 then
      y := -y;   // CL/CM 奇对称（CD 由调用方取 abs(alpha)）
    end if;
  end interp2;

  function dcm "body-to-NED direction cosine matrix from quaternion"
    input Real q[4];
    output Real C[3, 3];
  protected
    Real n;
  algorithm
    n := sqrt(q[1]*q[1] + q[2]*q[2] + q[3]*q[3] + q[4]*q[4]);
    C := [1 - 2*(q[3]^2 + q[4]^2)/n^2, 2*(q[2]*q[3] - q[1]*q[4])/n^2,
          2*(q[2]*q[4] + q[1]*q[3])/n^2;
          2*(q[2]*q[3] + q[1]*q[4])/n^2, 1 - 2*(q[2]^2 + q[4]^2)/n^2,
          2*(q[3]*q[4] - q[1]*q[2])/n^2;
          2*(q[2]*q[4] - q[1]*q[3])/n^2, 2*(q[3]*q[4] + q[1]*q[2])/n^2,
          1 - 2*(q[2]^2 + q[3]^2)/n^2];
  end dcm;

  function quatDer "0.5 * omega x q"
    input Real w[3];
    input Real q[4];
    output Real dq[4];
  algorithm
    dq := 0.5*{-w[1]*q[2] - w[2]*q[3] - w[3]*q[4],
                w[1]*q[1] + w[3]*q[3] - w[2]*q[4],
                w[2]*q[1] - w[3]*q[2] + w[1]*q[4],
                w[3]*q[1] + w[2]*q[2] - w[1]*q[3]};
  end quatDer;

  function rho "ISA density up to 20 km"
    input Real h;
    output Real y;
  protected
    Real hh;
  algorithm
    // the model is declared valid to 20 km; a state that leaves that band during a
    // dispersed run must not turn the atmosphere into the fractional power of a negative
    // number, which is what made the solver fail on those samples
    hh := max(min(h, 20000.0), 0.0);
    y := 1.2495*(1 - 0.0065*hh/288.15)^4.25588;
  end rho;

  function soundSpeed
    input Real h;
    output Real a;
  algorithm
    a := sqrt(1.4*287.05*max(288.15 - 0.0065*h, 216.65));
  end soundSpeed;
end Functions;
