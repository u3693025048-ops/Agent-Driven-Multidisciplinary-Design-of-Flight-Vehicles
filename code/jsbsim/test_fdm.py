"""校验 JSBSim 模型加载与二维气动表插值（体轴速度直接给定）。"""
import csv
import math
import os

import jsbsim

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "data")
CSV_AERO = r"C:\Users\Lenovo\Desktop\SCI2\code\aero\aero_table_su2.csv"


def atm(h_m):
    if h_m < 11000:
        T = 288.15 - 0.0065 * h_m
        p = 101325.0 * (T / 288.15) ** 5.25588
    else:
        T = 216.65
        p = 22632.0 * math.exp(-9.80665 * (h_m - 11000) / (287.05 * T))
    return p / (287.05 * T), math.sqrt(1.4 * 287.05 * T)


def main():
    rows = list(csv.DictReader(open(CSV_AERO, encoding="utf-8")))
    ref = {(float(r["Mach"]), float(r["alpha_deg"])): r for r in rows}

    fd = jsbsim.FGFDMExec(ROOT)
    fd.set_debug_level(0)
    if not fd.load_model("aim7"):
        print("load failed")
        return

    sw = fd["metrics/Sw-sqft"]
    for mach, alpha in [(1.9, 4.0), (2.5, 2.0), (0.9, 6.0), (3.5, 2.0), (1.9, 0.0)]:
        alt_m = 6500.0
        rho, a = atm(alt_m)
        v = mach * a
        ar = math.radians(alpha)
        fd["ic/h-sl-ft"] = alt_m / 0.3048
        fd["ic/mach"] = mach
        fd["ic/alpha-deg"] = alpha
        fd["ic/theta-deg"] = alpha
        fd["ic/gamma-deg"] = 0.0
        fd["ic/phi-deg"] = 0.0
        fd.run_ic()
        fd.run()
        q = fd["aero/qbar-psf"]
        m_now = fd["velocities/mach"]
        a_now = fd["aero/alpha-deg"]
        cl = fd["aero/coefficient/CL"] / (q * sw)
        cd = fd["aero/coefficient/CD"] / (q * sw)
        cm = fd["aero/coefficient/Cm"] / (q * sw * fd["metrics/cbarw-ft"])
        cl_ref = float(ref[(mach, alpha)]["CL_delta"])
        cd_ref = float(ref[(mach, alpha)]["CD_inviscid"])
        cm_ref = float(ref[(mach, alpha)]["CMz_delta"])
        flag = "OK " if (abs(cl - cl_ref) < 0.02 and abs(cd - cd_ref) < 0.02) else "BAD"
        print("%s Ma %.1f(now %.2f) a %.0f(now %.1f): CL %+.3f/%+.3f  "
              "CD %.3f/%.3f  Cm %+.3f/%+.3f" % (
                  flag, mach, m_now, alpha, a_now, cl, cl_ref, cd, cd_ref,
                  cm, cm_ref))


if __name__ == "__main__":
    main()
