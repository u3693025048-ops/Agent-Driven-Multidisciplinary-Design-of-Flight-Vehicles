"""生成 AIM-7 麻雀的 JSBSim 飞行动力学模型（XML）。

气动数据直接来自 SU2 计算表（aero/aero_table_su2.csv），按对称性补到负攻角。
质量/惯量取自结构模型（sc/modal_results.json）。
推力用 external_reactions 沿弹体 X 轴，由 Python 侧按时序给定。

输出： jsbsim/data/aircraft/aim7/aim7.xml
"""
import csv
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = r"C:\Users\Lenovo\Desktop\SCI2\code\jsbsim\data"
AIRCRAFT_DIR = os.path.join(ROOT, "aircraft", "aim7")
OUT = os.path.join(AIRCRAFT_DIR, "aim7.xml")
CSV_AERO = r"C:\Users\Lenovo\Desktop\SCI2\code\aero\aero_table_su2.csv"
MODAL = r"C:\Users\Lenovo\Desktop\SCI2\code\sc\modal_results.json"

# 参考量（与 SU2 表一致）
S_REF = math.pi * (0.203 / 2.0) ** 2
C_REF = 0.203
SPAN = 1.019
CMDE = 12.0          # 舵效 1/rad（由几何估计，符号待实测校正）


def load_aero():
    rows = list(csv.DictReader(open(CSV_AERO, encoding="utf-8")))
    machs = sorted({float(r["Mach"]) for r in rows})
    alphas = sorted({float(r["alpha_deg"]) for r in rows})
    d = {(float(r["Mach"]), float(r["alpha_deg"])): r for r in rows}
    return machs, alphas, d


def build_table_data(machs, alphas, d, key):
    """生成 2D 表：行=马赫，列=攻角；负攻角按对称性补。"""
    cols = [-a for a in reversed(alphas)] + alphas[1:]
    lines = ["            " + " ".join("%.2f" % c for c in cols)]
    for m in machs:
        vals = []
        for a in cols:
            a_abs = abs(a)
            if a_abs in alphas:
                v = float(d[(m, a_abs)][key])
                vals.append(v if a >= 0 else sign_for(key, v))
            else:
                vals.append(0.0)
        lines.append("            %.3f %s" % (m, " ".join("%.6f" % v for v in vals)))
    return "\n".join(lines)


def sign_for(key, v):
    """CL/CM 为奇函数，CD 为偶函数。"""
    if key in ("CL_delta", "CMz_delta"):
        return -v
    return v


def f(template, **kw):
    return template.format(**kw)


def main():
    os.makedirs(AIRCRAFT_DIR, exist_ok=True)
    modal = json.load(open(MODAL, encoding="utf-8"))
    mass_kg = modal["total_mass_kg"]
    ixx = modal["Ix_kgm2"]
    izz = modal["Iz_kgm2"]
    machs, alphas, d = load_aero()

    cl_tab = build_table_data(machs, alphas, d, "CL_delta")
    cd_tab = build_table_data(machs, alphas, d, "CD_inviscid")
    cm_tab = build_table_data(machs, alphas, d, "CMz_delta")

    xml = TEMPLATE.format(
        mass=mass_kg, ixx=ixx, iyy=izz, izz=izz,
        sw=S_REF, span=SPAN, chord=C_REF, cmde=CMDE,
        cl_table=cl_tab, cd_table=cd_tab, cm_table=cm_tab,
    )
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(xml)
    print("WROTE", OUT, len(xml), "bytes")
    print("mass %.2f kg  Ixx %.4f  Iyy/Izz %.3f kg m2" % (mass_kg, ixx, izz))
    print("aero table: %d mach x %d alpha" % (len(machs), 2 * len(alphas) - 1))


TEMPLATE = """<?xml version="1.0"?>
<fdm_config name="AIM7" version="2.0" release="ALPHA">
  <fileheader>
    <author>MDO study</author>
    <filecreationdate>2026-12-06</filecreationdate>
    <version>0.1</version>
    <description>AIM-7 Sparrow point-mass/longitudinal flight model</description>
    <note>
      Aerodynamics taken from SU2 Euler solutions on the FreeCAD geometry.
      Mass and inertia from the OpenSeesPy equivalent-beam model.
      Thrust is applied as an external reaction along the body axis.
    </note>
  </fileheader>

  <metrics>
    <wingarea unit="M2"> {sw:.6f} </wingarea>
    <wingspan unit="M"> {span:.4f} </wingspan>
    <chord unit="M"> {chord:.4f} </chord>
    <htailarea unit="M2"> 0.0 </htailarea>
    <htailarm unit="M"> 0.0 </htailarm>
    <vtailarea unit="M2"> 0.0 </vtailarea>
    <vtailarm unit="M"> 0.0 </vtailarm>
    <location name="AERORP" unit="M"><x>0</x><y>0</y><z>0</z></location>
    <location name="EYEPOINT" unit="M"><x>-1.8</x><y>0</y><z>0</z></location>
    <location name="VRP" unit="M"><x>0</x><y>0</y><z>0</z></location>
  </metrics>

  <mass_balance>
    <ixx unit="KG*M2"> {ixx:.4f} </ixx>
    <iyy unit="KG*M2"> {iyy:.4f} </iyy>
    <izz unit="KG*M2"> {izz:.4f} </izz>
    <emptywt unit="KG"> {mass:.3f} </emptywt>
    <location name="CG" unit="M"><x>0</x><y>0</y><z>0</z></location>
  </mass_balance>

  <ground_reactions/>

  <external_reactions>
    <property>propulsion/thrust-lbs</property>
    <force name="thrust" frame="BODY">
      <function><property>propulsion/thrust-lbs</property></function>
      <location unit="M"><x>0</x><y>0</y><z>0</z></location>
      <direction><x>1</x><y>0</y><z>0</z></direction>
    </force>
  </external_reactions>

  <propulsion/>

  <flight_control name="FGFCS">
    <channel name="pitch">
      <pure_gain name="elevator scale">
        <input>fcs/elevator-cmd-norm</input>
        <gain>0.2618</gain>
        <output>fcs/elevator-pos-rad</output>
      </pure_gain>
    </channel>
  </flight_control>

  <aerodynamics>
    <axis name="LIFT">
      <function name="aero/coefficient/CL">
        <description>Lift coefficient from SU2 table</description>
        <product>
          <property>aero/qbar-psf</property>
          <property>metrics/Sw-sqft</property>
          <table>
            <independentVar lookup="row">velocities/mach</independentVar>
            <independentVar lookup="column">aero/alpha-deg</independentVar>
            <tableData>
{cl_table}
            </tableData>
          </table>
        </product>
      </function>
    </axis>

    <axis name="DRAG">
      <function name="aero/coefficient/CD">
        <description>Drag coefficient from SU2 table</description>
        <product>
          <property>aero/qbar-psf</property>
          <property>metrics/Sw-sqft</property>
          <table>
            <independentVar lookup="row">velocities/mach</independentVar>
            <independentVar lookup="column">aero/alpha-deg</independentVar>
            <tableData>
{cd_table}
            </tableData>
          </table>
        </product>
      </function>
    </axis>

    <axis name="PITCH">
      <function name="aero/coefficient/Cm">
        <description>Pitching moment from SU2 table</description>
        <product>
          <property>aero/qbar-psf</property>
          <property>metrics/Sw-sqft</property>
          <property>metrics/cbarw-ft</property>
          <table>
            <independentVar lookup="row">velocities/mach</independentVar>
            <independentVar lookup="column">aero/alpha-deg</independentVar>
            <tableData>
{cm_table}
            </tableData>
          </table>
        </product>
      </function>
      <function name="aero/coefficient/Cmq">
        <description>Pitch damping</description>
        <product>
          <property>aero/qbar-psf</property>
          <property>metrics/Sw-sqft</property>
          <property>metrics/cbarw-ft</property>
          <property>velocities/q-aero-rad_sec</property>
          <property>metrics/cbarw-ft</property>
          <quotient>
            <value>2.0</value>
            <property>velocities/vt-fps</property>
          </quotient>
          <value>-14.0</value>
        </product>
      </function>
      <function name="aero/coefficient/Cmde">
        <description>Elevator pitch effectiveness</description>
        <product>
          <property>aero/qbar-psf</property>
          <property>metrics/Sw-sqft</property>
          <property>metrics/cbarw-ft</property>
          <property>fcs/elevator-pos-rad</property>
          <value>{cmde:.2f}</value>
        </product>
      </function>
    </axis>
  </aerodynamics>
</fdm_config>
"""


if __name__ == "__main__":
    main()
