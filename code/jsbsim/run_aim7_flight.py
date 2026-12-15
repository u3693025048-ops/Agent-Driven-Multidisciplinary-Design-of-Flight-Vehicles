"""AIM-7 麻雀 JSBSim 弹道仿真。

场景：15 km 高空、Ma 0.9、仰角 12° 发射，助推-续航后无控惯性飞行。

气动与质量来自 SU2 表与结构模型；推力按 AIM-7M Mk58 代表性的
助推 27 kN / 3.5 s + 续航 7 kN / 6.0 s 施加，沿弹体 X 轴。

输出： flight_log.csv
"""
import csv
import math
import os

import jsbsim

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "data")
OUT_CSV = os.path.join(HERE, "flight_log.csv")

H_LAUNCH_M = 15000.0
MACH_LAUNCH = 0.9
GAMMA_LAUNCH_DEG = 12.0

T_BOOST = 3.5
T_SUSTAIN = 6.0
F_BOOST_N = 27000.0
F_SUSTAIN_N = 7000.0

DT = 0.01
T_MAX = 200.0
G0 = 9.80665

R_EARTH = 6371000.0


def thrust_n(t):
    if t < T_BOOST:
        return F_BOOST_N
    if t < T_BOOST + T_SUSTAIN:
        return F_SUSTAIN_N
    return 0.0


def main():
    fd = jsbsim.FGFDMExec(ROOT)
    fd.set_debug_level(0)
    if not fd.load_model("aim7"):
        raise SystemExit("load failed")

    fd["ic/h-sl-ft"] = H_LAUNCH_M / 0.3048
    fd["ic/mach"] = MACH_LAUNCH
    fd["ic/alpha-deg"] = 2.0
    fd["ic/theta-deg"] = GAMMA_LAUNCH_DEG + 2.0
    fd["ic/gamma-deg"] = GAMMA_LAUNCH_DEG
    fd["ic/phi-deg"] = 0.0
    fd["ic/psi-true-deg"] = 0.0
    fd.run_ic()

    lat0 = fd["position/lat-gc-deg"]
    lon0 = fd["position/long-gc-deg"]

    rows = []
    t = 0.0
    t_hold = 12.0            # 该时刻后不再控制，进入惯性弹道
    theta_cmd = GAMMA_LAUNCH_DEG + 2.0

    while t < T_MAX:
        h_ft = fd["position/h-sl-ft"]
        if h_ft * 0.3048 <= 0.0:
            break

        thr = thrust_n(t)
        fd["propulsion/thrust-lbs"] = thr / 4.4482216

        if t < t_hold:
            theta = fd["attitude/theta-deg"]
            q_rate = fd["velocities/q-rad_sec"]
            err = theta_cmd - theta
            elev = 0.028 * err - 0.55 * q_rate
            elev = max(-0.8, min(0.8, elev))
        else:
            elev = 0.0
        fd["fcs/elevator-cmd-norm"] = elev

        fd.run()
        t += DT

        h_m = h_ft * 0.3048
        lat = fd["position/lat-gc-deg"]
        lon = fd["position/long-gc-deg"]
        dn = math.radians(lat - lat0) * R_EARTH
        de = math.radians(lon - lon0) * R_EARTH * math.cos(math.radians(lat0))
        rows.append({
            "t": t,
            "h_m": h_m,
            "north_m": dn,
            "east_m": de,
            "range_m": math.hypot(dn, de),
            "vt_ms": fd["velocities/vt-fps"] * 0.3048,
            "mach": fd["velocities/mach"],
            "alpha_deg": fd["aero/alpha-deg"],
            "theta_deg": fd["attitude/theta-deg"],
            "gamma_deg": fd["flight-path/gamma-deg"],
            "qbar_Pa": fd["aero/qbar-psf"] * 47.8803,
            "az_net_g": fd["accelerations/n-pilot-z-norm"],
            "thrust_N": thr,
            "elevator": elev,
        })

    with open(OUT_CSV, "w", encoding="utf-8", newline="\n") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader()
        for r in rows:
            w.writerow({k: (round(v, 4) if isinstance(v, float) else v)
                        for k, v in r.items()})

    last = rows[-1]
    print("飞行时间 %.1f s" % last["t"])
    print("射程 %.1f km  落点高度 %.2f km" % (last["range_m"] / 1000, last["h_m"] / 1000))
    print("峰值马赫 %.2f  峰值动压 %.1f kPa" % (
        max(r["mach"] for r in rows), max(r["qbar_Pa"] for r in rows) / 1000))
    print("最大攻角 %.1f deg" % max(abs(r["alpha_deg"]) for r in rows))
    print("SAMPLE_FLIGHT_OK", OUT_CSV)


if __name__ == "__main__":
    main()
