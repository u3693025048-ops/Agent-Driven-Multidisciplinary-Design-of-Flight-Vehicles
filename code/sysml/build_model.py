"""用 Gaphor 建立麻雀导弹「结构—控制」耦合总体架构模型（最终版）。

三张图：
  01 Requirement Diagram   —— 前 6 项耦合因素的需求与派生关系
  02 Block Definition      —— 系统模块分解
  03 Parametric (constraint) —— 约束块与参数/绑定

运行：  gaphor.exe exec build_model.py
输出：  missile_architecture.gaphor
"""
import inspect
import os
import traceback

OUT_DIR = r"C:\Users\Lenovo\Desktop\SCI2\code\sysml"
MODEL = os.path.join(OUT_DIR, "missile_architecture.gaphor")
LOG = os.path.join(OUT_DIR, "_build_log.txt")
lines = []


def rec(s):
    lines.append(str(s))


def flush():
    with open(LOG, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))


try:
    import gaphor.SysML.sysml as sy
    import gaphor.UML as UML
    import gaphor.storage as gst
    from gaphor.core.modeling import Diagram, ElementFactory
    from gaphor.SysML.blocks import BlockItem
    from gaphor.SysML.requirements import RequirementItem, DeriveReqtItem
    from gaphor.UML.classes import AssociationItem

    factory = ElementFactory()
    rec("imports ok")
except Exception:
    rec("IMPORT_ERR " + traceback.format_exc())
    flush()
    raise SystemExit(1)


def new(cls, **attrs):
    el = factory.create(cls)
    for k, v in attrs.items():
        try:
            setattr(el, k, v)
        except Exception as exc:
            rec("set %s.%s ERR %s" % (cls.__name__, k, exc))
    return el


def diagram(kind, name):
    """按 SysML 图元素类型创建（导出器要求 owner 为 UML Diagram）。"""
    cls = {"req": sy.RequirementDiagram,
           "bdd": sy.BlockDefinitionDiagram,
           "par": sy.ParametricDiagram}[kind]
    d = factory.create(cls)
    d.diagramType = kind
    d.name = name
    return d


def place(item, x, y, w=None, h=None):
    item.matrix.translate(float(x), float(y))
    try:
        if w:
            item.width = float(w)
        if h:
            item.height = float(h)
    except Exception:
        pass
    return item


def box_of(item):
    w = getattr(item, "width", 100.0) or 100.0
    h = getattr(item, "height", 60.0) or 60.0
    x, y = item.matrix.transform_point(0.0, 0.0)
    return (x, y, w, h)


def anchor(item, towards):
    """取朝向 towards 那一侧的边中点。"""
    x, y, w, h = box_of(item)
    cx, cy = x + w / 2.0, y + h / 2.0
    tx, ty = towards
    dx, dy = tx - cx, ty - cy
    if abs(dx) * h >= abs(dy) * w:          # 水平方向更远
        return (x + w, cy) if dx > 0 else (x, cy)
    return (cx, y + h) if dy > 0 else (cx, y)


def route(line_item, src, dst, mode="auto"):
    """按方框朝向设置线段两端坐标（不依赖 gaphas 求解器）。"""
    try:
        sx, sy, sw, sh = box_of(src)
        dx_, dy_, dw, dh = box_of(dst)
        s_mid = (sx + sw / 2.0, sy + sh / 2.0)
        d_mid = (dx_ + dw / 2.0, dy_ + dh / 2.0)
        if mode == "h":
            line_item.head.pos = (sx + sw, s_mid[1]) if d_mid[0] > s_mid[0] else (sx, s_mid[1])
            line_item.tail.pos = (dx_, d_mid[1]) if d_mid[0] > s_mid[0] else (dx_ + dw, d_mid[1])
        else:
            line_item.head.pos = anchor(src, d_mid)
            line_item.tail.pos = anchor(dst, s_mid)
        try:
            line_item.request_update()
        except Exception:
            pass
        return True
    except Exception as exc:
        rec("route ERR %s" % exc)
        return False


try:
    pkg = new(UML.Package, name="AIM-7 Coupling Architecture")

    # ================================================================ 需求图
    req_d = diagram("req", "01 Requirements - coupling factors")

    REQS = [
        ("REQ-000", "Missile coupling requirements",
         "The missile shall satisfy the six coupling requirements below.\n"
         "Source: key coupling factors (items 1-6).", 40, 40),
        ("REQ-101", "1st bending frequency vs control bandwidth",
         "f1 >= 4 * wc, and phase lag at wc < 15 deg.  [structure-control #1]",
         520, 40),
        ("REQ-102", "Servo backlash and dead zone",
         "Equivalent dead zone < 0.3 deg; margin drop < 3 dB; no limit cycle.\n"
         "[structure-control #2]", 520, 190),
        ("REQ-103", "CG, inertia and trim authority",
         "Trim deflection < 70 % of available deflection.\n[structure-control #3]",
         520, 340),
        ("REQ-104", "Static stability margin",
         "Static margin 3-8 % of reference length; gain margin >= 6 dB.\n"
         "[aero-control #4]", 520, 490),
        ("REQ-105", "Guidance / control time-scale separation",
         "wg / wc >= 3-5; bounded handover transient.  [control-guidance #5]",
         520, 640),
        ("REQ-106", "Thrust misalignment disturbance",
         "Attitude deviation < 0.5 deg for e and eps.  [thrust-control #6]",
         520, 790),
    ]
    req_items = {}
    for rid, name, text, x, y in REQS:
        r = new(sy.Requirement, name="%s %s" % (rid, name), text=text)
        try:
            r.externalId = rid
        except Exception:
            pass
        req_items[rid] = place(req_d.create(RequirementItem, subject=r), x, y, 340, 120)
    rec("requirements=%d" % len(req_items))

    for rid in [k for k in req_items if k != "REQ-000"]:
        rel = new(sy.DeriveReqt)
        try:
            rel.client = req_items["REQ-000"].subject
            rel.supplier = req_items[rid].subject
        except Exception as exc:
            rec("derive ERR %s" % exc)
        it = req_d.create(DeriveReqtItem, subject=rel)
        route(it, req_items["REQ-000"], req_items[rid], mode="h")

    # ================================================================ 模块定义
    bdd = diagram("bdd", "02 Block Definition - system architecture")

    system = new(sy.Block, name="Sparrow Missile System")
    sys_item = place(bdd.create(BlockItem, subject=system), 560, 30, 300, 90)

    MODS = [
        ("Airframe Structure", 40, 230),
        ("Servo Actuation", 400, 230),
        ("Flight Control", 760, 230),
        ("Guidance", 1120, 230),
        ("Propulsion", 400, 470),
        ("Aerodynamics", 760, 470),
    ]
    mod_items = {}
    for name, x, y in MODS:
        b = new(sy.Block, name=name)
        mod_items[name] = place(bdd.create(BlockItem, subject=b), x, y, 280, 90)

    for name, x, y in MODS:
        assoc = factory.create(UML.Association)
        e1 = new(UML.Property, name="whole")
        e2 = new(UML.Property, name=name.split()[0].lower())
        e1.aggregation = "composite"
        e1.type = system
        e2.type = mod_items[name].subject
        for e in (e1, e2):
            for setter in ("ownedEnd", "memberEnd", "navigableOwnedEnd"):
                try:
                    setattr(assoc, setter, e)
                    break
                except Exception:
                    continue
        ai = bdd.create(AssociationItem, subject=assoc)
        route(ai, sys_item, mod_items[name])
    rec("blocks=%d" % (1 + len(mod_items)))

    # ================================================================ 约束（参数）视图
    par = diagram("par", "03 Parametric - constraint and binding")

    CONSTRAINTS = [
        ("Ct-FrequencyBandwidth", "f1 >= 4*wc ; lag(wc) < 15deg",
         ["f1:Hz", "wc:rad/s", "lag:deg"], 40, 40),
        ("Ct-BacklashMargin", "deadzone < 0.3deg ; dGM < 3dB",
         ["backlash:deg", "N(A):-", "dGM:dB"], 420, 40),
        ("Ct-TrimAuthority", "delta_trim < 0.7*delta_max",
         ["m:kg", "x_cg:m", "Iz:kgm2", "delta_max:deg"], 800, 40),
        ("Ct-StaticMargin", "3% <= SM <= 8% ; GM >= 6dB",
         ["x_cp:m", "x_cg:m", "C_Na:1/rad", "C_ma:1/rad"], 40, 340),
        ("Ct-TimeScale", "wg/wc >= 3",
         ["wg:rad/s", "wc:rad/s"], 420, 340),
        ("Ct-ThrustOffset", "theta_err(e,eps,T) < 0.5deg",
         ["e:mm", "eps:deg", "T:N"], 800, 340),
    ]
    for name, expr, params, x, y in CONSTRAINTS:
        cb = new(sy.ConstraintBlock, name="%s\n{%s}\nparams: %s" % (name, expr, ", ".join(params)))
        place(par.create(BlockItem, subject=cb), x, y, 340, 140)
        for p in params:
            prop = new(UML.Property, name=p)
            for setter in ("ownedAttribute", "attribute"):
                try:
                    setattr(cb, setter, prop)
                    break
                except Exception:
                    continue
    rec("constraints=%d" % len(CONSTRAINTS))

    # ================================================================ 保存
    for d in (req_d, bdd, par):
        ok = False
        for setter in ("owner",):
            try:
                setattr(d, setter, pkg)
                ok = True
                break
            except Exception:
                pass
        if not ok:
            try:
                pkg.ownedDiagram = d
                ok = True
            except Exception as exc:
                rec("diagram owner ERR %s" % exc)
        rec("diagram %s owner set=%s" % (d.name, ok))

    
    with open(MODEL, "w", encoding="utf-8") as fh:
        gst.save(fh, factory)
    rec("saved %d bytes" % os.path.getsize(MODEL))
except Exception:
    rec("BUILD_ERR " + traceback.format_exc())

flush()
print("BUILD_DONE")
