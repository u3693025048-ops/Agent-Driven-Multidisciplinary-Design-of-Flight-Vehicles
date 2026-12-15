# -*- coding: utf-8 -*-
"""Wing aero DoE: twist / thickness ratio / alpha, SU2 on the explicit polyhedron wing."""
import csv, json, math, os, shutil, subprocess
import gmsh

OUT = os.path.join("code", "crm", "out")
SU2 = r"E:\software\su2\bin\SU2_CFD.exe"
TEMPLATE = r"code/aero/su2_cases/Ma0.60_a0.0/config.cfg"
S = 383.74; b = 58.76; taper = 0.30
CR = 2.0 * S / (b * (1.0 + taper)); CT = CR * taper
B2 = b / 2.0
X1 = B2 * math.tan(math.radians(35.0))
TR0 = 0.60; TT0 = 0.18

def build_mesh(theta_root_deg, theta_outer_deg, tc_scale, path):
    tr = TR0 * tc_scale; tt = TT0 * tc_scale
    thr = math.radians(theta_root_deg); tho = math.radians(theta_outer_deg)
    # quarter-chord points
    qcr = 0.25 * CR; qct = X1 + 0.25 * CT
    def z_off(tw, x, qc): return math.tan(tw) * (qc - x)
    P = [
        [0.0, 0.0, -tr/2 + z_off(thr, 0.0, qcr)],
        [CR, 0.0, -tr/2 + z_off(thr, CR, qcr)],
        [CR, 0.0,  tr/2 + z_off(thr, CR, qcr)],
        [0.0, 0.0,  tr/2 + z_off(thr, 0.0, qcr)],
        [X1, B2, -tt/2 + z_off(tho, X1, qct)],
        [X1+CT, B2, -tt/2 + z_off(tho, X1+CT, qct)],
        [X1+CT, B2,  tt/2 + z_off(tho, X1+CT, qct)],
        [X1, B2,  tt/2 + z_off(tho, X1, qct)],
    ]
    gmsh.initialize(); gmsh.option.setNumber("General.Terminal", 0); gmsh.model.add("w")
    occ = gmsh.model.occ
    tags = [occ.addPoint(*p) for p in P]
    edges = {}
    def edge(a, c):
        key = (min(a, c), max(a, c))
        if key not in edges: edges[key] = occ.addLine(tags[a], tags[c])
        return edges[key]
    def tri(a, b, c):
        loop = occ.addCurveLoop([edge(a, b), edge(b, c), edge(c, a)])
        return occ.addPlaneSurface([loop])
    def quad(a, b, c, d):
        return [tri(a, b, c), tri(a, c, d)]
    faces = []
    for q in ((0,3,2,1), (4,5,6,7), (0,1,5,4), (3,7,6,2), (0,4,7,3), (1,2,6,5)):
        faces += quad(*q)
    occ.synchronize()
    shell = occ.addSurfaceLoop(faces, sewing=True); vol = occ.addVolume([shell]); occ.synchronize()
    box = occ.addBox(-20, 0, -20, 62, 42, 40); occ.synchronize()
    occ.fragment([(3, box)], [(3, vol)]); occ.synchronize()
    fluid = None
    for d, t in gmsh.model.getEntities(3):
        bb = occ.getBoundingBox(d, t)
        if bb[3]-bb[0] > 50: fluid = (d, t)
    for d, t in gmsh.model.getEntities(3):
        if (d, t) != fluid: occ.remove([(d, t)], True)
    occ.synchronize()
    wall, sym, far = [], [], []
    for d, t in gmsh.model.getEntities(2):
        xs, ys, zs, xe, ye, ze = occ.getBoundingBox(d, t)
        tol = 1e-3; near = lambda v, u: abs(v-u) < tol
        if near(ys,0) and near(ye,0): sym.append(t)
        elif (near(xs,-20) and near(xe,-20)) or (near(xs,42) and near(xe,42)) or (near(zs,-20) and near(ze,-20)) or (near(zs,20) and near(ze,20)) or (near(ys,42) and near(ye,42)): far.append(t)
        else: wall.append(t)
    for name, ts in (("wing", wall), ("symmetry", sym), ("farfield", far)):
        gmsh.model.addPhysicalGroup(2, ts, name=name)
    gmsh.model.addPhysicalGroup(3, [fluid[1]], name="fluid")
    gmsh.option.setNumber("Mesh.MeshSizeMin", 0.8)
    gmsh.option.setNumber("Mesh.MeshSizeMax", 9.0)
    gmsh.option.setNumber("Mesh.Algorithm3D", 10)
    gmsh.model.mesh.generate(3)
    gmsh.write(path)
    gmsh.finalize()

def run_case(theta_root, theta_outer, tc_scale, alpha, tag):
    mesh = os.path.join(OUT, f"doe_{tag}.su2")
    build_mesh(theta_root, theta_outer, tc_scale, mesh)
    work = os.path.join(OUT, f"doe_{tag}")
    os.makedirs(work, exist_ok=True)
    shutil.copyfile(mesh, os.path.join(work, "wing.su2"))
    vals = {"MACH_NUMBER":"0.8500","AOA":f"{alpha:.3f}","FREESTREAM_PRESSURE":"22632.1","FREESTREAM_TEMPERATURE":"216.65",
            "REF_AREA":"383.74","REF_LENGTH":"7.005","REF_ORIGIN_MOMENT_X":"0.0","MESH_FILENAME":"wing.su2",
            "MARKER_EULER":"( wing )","MARKER_FAR":"( farfield )","MARKER_SYM":"( symmetry )",
            "MARKER_MONITORING":"( wing )","MARKER_PLOTTING":"( wing )","ITER":"900","CONV_STARTITER":"10",
            "CONV_RESIDUAL_MINVAL":"-6.5","MGLEVEL":"3","MGCYCLE":"W_CYCLE","CFL_NUMBER":"1.0","CFL_ADAPT":"YES",
            "CFL_ADAPT_PARAM":"( 0.5, 1.0, 2.0, 200.0 )","OUTPUT_FILES":"( RESTART )",
            "HISTORY_OUTPUT":"( ITER, RMS_RES, AERO_COEFF )","SCREEN_OUTPUT":"( INNER_ITER, RMS_DENSITY, LIFT, DRAG )"}
    lines = open(TEMPLATE, encoding="utf-8", errors="replace").read().splitlines(); out = []; seen = set()
    for line in lines:
        s = line.strip()
        if "=" in s and not s.startswith("%"):
            k = s.split("=", 1)[0].strip().upper()
            if k in vals: out.append(f"{k}= {vals[k]}"); seen.add(k); continue
        out.append(line)
    for k, v in vals.items():
        if k not in seen: out.append(f"{k}= {v}")
    open(os.path.join(work, "config.cfg"), "w", encoding="utf-8").write("\n".join(out) + "\n")
    r = subprocess.run([SU2, "config.cfg"], cwd=work, capture_output=True, text=True, timeout=1800)
    rec = {"thetaRoot": theta_root, "thetaOuter": theta_outer, "tcScale": tc_scale, "alpha": alpha, "exit": r.returncode}
    hist = os.path.join(work, "history.csv")
    if os.path.exists(hist):
        rows = list(csv.reader(open(hist, encoding="utf-8", errors="replace")))
        if len(rows) > 1:
            hd = [c.strip().strip('"') for c in rows[0]]; last = rows[-1]
            for n in ("CL", "CD", "CMz", "rms[Rho]"):
                if n in hd:
                    try: rec[n] = float(last[hd.index(n)])
                    except ValueError: pass
    return rec

if __name__ == "__main__":
    results = []
    for tc_scale in (0.85, 1.0, 1.15):
        for theta in (-2.0, 0.0, 2.0):
            tag = f"tc{tc_scale:.2f}_t{theta:+.0f}".replace(".", "p").replace("+", "p").replace("-", "m")
            rec = run_case(2.5, theta, tc_scale, 8.0, tag)
            results.append(rec)
            print(rec, flush=True)
    json.dump(results, open(os.path.join(OUT, "doe_wing.json"), "w", encoding="utf-8"), indent=2)
