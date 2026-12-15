# -*- coding: utf-8 -*-
"""Run SU2 with Paraview (legacy VTK) output for flow visualisation."""
import os, shutil, subprocess
WORK = r"code\crm\out\flow_viz"
TEMPLATE = r"code\aero\su2_cases\Ma0.60_a0.0\config.cfg"
MESH = r"code\crm\out\wing_poly_fine.su2"
SU2 = r"E:\software\su2\bin\SU2_CFD.exe"
os.makedirs(WORK, exist_ok=True)
shutil.copyfile(MESH, os.path.join(WORK, "wing.su2"))
vals = {"MACH_NUMBER":"0.8500","AOA":"8.000","FREESTREAM_PRESSURE":"22632.1","FREESTREAM_TEMPERATURE":"216.65",
        "REF_AREA":"383.74","REF_LENGTH":"7.005","REF_ORIGIN_MOMENT_X":"0.0","MESH_FILENAME":"wing.su2",
        "MARKER_EULER":"( wing )","MARKER_FAR":"( farfield )","MARKER_SYM":"( symmetry )",
        "MARKER_MONITORING":"( wing )","MARKER_PLOTTING":"( wing )","ITER":"800","CONV_STARTITER":"10",
        "CONV_RESIDUAL_MINVAL":"-7.0","MGLEVEL":"3","MGCYCLE":"W_CYCLE","CFL_NUMBER":"1.0","CFL_ADAPT":"YES",
        "CFL_ADAPT_PARAM":"( 0.5, 1.0, 2.0, 200.0 )",
        "OUTPUT_FILES":"( RESTART, PARAVIEW, SURFACE_PARAVIEW )",
        "VOLUME_FILENAME":"flow","SURFACE_FILENAME":"surface_flow",
        "HISTORY_OUTPUT":"( ITER, RMS_RES, AERO_COEFF )","SCREEN_OUTPUT":"( INNER_ITER, RMS_DENSITY, LIFT, DRAG )"}
lines = open(TEMPLATE, encoding="utf-8", errors="replace").read().splitlines(); out=[]; seen=set()
for line in lines:
    s=line.strip()
    if "=" in s and not s.startswith("%"):
        k=s.split("=",1)[0].strip().upper()
        if k in vals: out.append(f"{k}= {vals[k]}"); seen.add(k); continue
    out.append(line)
for k,v in vals.items():
    if k not in seen: out.append(f"{k}= {v}")
open(os.path.join(WORK,"config.cfg"),"w",encoding="utf-8").write("\n".join(out)+"\n")
r=subprocess.run([SU2,"config.cfg"],cwd=WORK,capture_output=True,text=True,timeout=1800)
print("exit",r.returncode, (r.stdout or "")[-300:])
print([f for f in os.listdir(WORK) if f.endswith(('.vtk','.dat','.csv'))])
