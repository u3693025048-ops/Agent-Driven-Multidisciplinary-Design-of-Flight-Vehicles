"""Render the CRM mission in Blender: four stills along the design mission.

The geometry is the FreeCAD solid, exported as STL by the geometry capability unit
(`crm_stl.py`); this script imports it, builds a cruise environment and renders one
still per mission phase, so that the case-5 mission gets the same kind of storyboard
the missile case has.

Run: blender -b -P build_crm_mission.py -- <stl> <outdir>
"""
import math
import os
import sys

import bpy
from mathutils import Vector

argv = sys.argv
args = argv[argv.index('--') + 1:] if '--' in argv else []
STL = args[0] if args else 'crm.stl'
OUT = args[1] if len(args) > 1 else 'work'
os.makedirs(OUT, exist_ok=True)

RES = (960, 540)
SAMPLES = 24


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def engine():
    scene = bpy.context.scene
    for name in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try:
            scene.render.engine = name
            print('engine:', name)
            return name
        except Exception:  # noqa: BLE001
            continue
    raise SystemExit('no usable render engine')


def sky():
    """A flat sky. The physical sky texture saturates under the Standard view
    transform at this exposure, and a flat colour reads the same at this scale."""
    world = bpy.data.worlds.new('Sky')
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    for node in list(nt.nodes):
        if node.type != 'OUTPUT_WORLD':
            nt.nodes.remove(node)
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_WORLD')
    bg = nt.nodes.new('ShaderNodeBackground')
    bg.inputs['Color'].default_value = (0.30, 0.45, 0.68, 1.0)
    bg.inputs['Strength'].default_value = 0.30
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])


def sun():
    data = bpy.data.lights.new('Sun', type='SUN')
    data.energy = 3.4
    data.angle = math.radians(2.0)
    obj = bpy.data.objects.new('Sun', data)
    bpy.context.collection.objects.link(obj)
    obj.rotation_euler = (math.radians(55), 0, math.radians(35))


def terrain(height=0.0, size=120000.0, scale=0.06, n=320, relief=140.0, hill=1200.0):
    """An undulating land surface: a subdivided grid displaced by a cloud texture, with
    the colour ramp driven by the same field so that ridges read lighter than valleys.
    This is what gives the shot the ground reference the missile storyboard has."""
    mat = bpy.data.materials.new('Terrain')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.92
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 10.0
    noise.inputs['Roughness'].default_value = 0.62
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.34
    ramp.color_ramp.elements[0].color = (0.19, 0.21, 0.13, 1.0)   # dark scrub
    ramp.color_ramp.elements[1].position = 0.66
    ramp.color_ramp.elements[1].color = (0.46, 0.45, 0.29, 1.0)   # dry grass
    mid = ramp.color_ramp.elements.new(0.5)
    mid.color = (0.31, 0.33, 0.20, 1.0)
    nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.55
    nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

    # a subdivided grid, so the displacement has something to move
    step = size / n
    half = size / 2.0
    verts = []
    for j in range(n + 1):
        for i in range(n + 1):
            verts.append((-half + i * step, -half + j * step, 0.0))
    faces = []
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i
            faces.append((a, a + 1, a + n + 2, a + n + 1))
    mesh = bpy.data.meshes.new('Ground')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new('Ground', mesh)
    obj.data.materials.append(mat)
    obj.location.z = height

    relief_tex = bpy.data.textures.new('Relief', type='CLOUDS')
    relief_tex.noise_scale = hill
    relief_tex.noise_depth = 6
    mod = obj.modifiers.new('Displace', 'DISPLACE')
    mod.texture = relief_tex
    mod.strength = relief
    mod.mid_level = 0.5
    try:
        mod.texture_coords = 'GLOBAL'
    except Exception:  # noqa: BLE001
        pass

    bpy.context.collection.objects.link(obj)
    return obj


def aircraft(path):
    before = set(bpy.data.objects.keys())
    try:
        bpy.ops.wm.stl_import(filepath=path)
    except Exception:  # noqa: BLE001 - older/newer operator spelling
        bpy.ops.import_mesh.stl(filepath=path)
    new = [bpy.data.objects[n] for n in bpy.data.objects.keys() if n not in before]
    obj = new[0] if new else bpy.context.selected_objects[0]
    obj.name = 'CRMWingBody'
    # the STL is exported in metres by the geometry unit
    obj.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # the solid is built with the nose at -x and the span along y. The cameras below
    # are placed assuming the nose points along +y, so the model is rotated by -90
    # degrees: (x, y) -> (y, -x) sends -x (the nose) to +y. A +90 degree rotation
    # would point the nose backwards and make the swept wing read as swept forward.
    obj.rotation_euler = (0, 0, math.radians(-90))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    mat = bpy.data.materials.new('Skin')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.42, 0.47, 0.54, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.38
    bsdf.inputs['Metallic'].default_value = 0.35
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    dims = obj.dimensions
    print('aircraft loaded: %.1f x %.1f x %.1f m' % (dims.x, dims.y, dims.z))
    return obj


def camera(target, distance, elevation, azimuth, lens=50.0):
    cam_data = bpy.data.cameras.new('Cam')
    cam_data.lens = lens
    # a 9 km ground plane is beyond the default 1 km far clip, which would cut the
    # horizon into a hard line
    cam_data.clip_start = 0.5
    cam_data.clip_end = 40000.0
    cam = bpy.data.objects.new('Cam', cam_data)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    el = math.radians(elevation)
    az = math.radians(azimuth)
    cam.location = Vector((
        target.x + distance * math.cos(el) * math.cos(az),
        target.y + distance * math.cos(el) * math.sin(az),
        target.z + distance * math.sin(el),
    ))
    direction = target - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    return cam


# the four mission phases: position, pitch, roll, distance, elevation, azimuth
PHASES = [
    ('climb', (0.0, 2600.0, 780.0), -14.0, 16.0, 150.0, 6.0, 62.0),
    ('cruise', (0.0, 9000.0, 780.0), 2.0, 0.0, 165.0, 6.0, 58.0),
    ('loiter', (0.0, 15500.0, 780.0), 0.0, -26.0, 158.0, 7.0, 74.0),
    ('descent', (0.0, 21500.0, 780.0), 8.0, 12.0, 155.0, 5.0, 64.0),
]


def main():
    clear()
    eng = engine()
    scene = bpy.context.scene
    scene.render.resolution_x = RES[0]
    scene.render.resolution_y = RES[1]
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    if eng.startswith('BLENDER_EEVEE'):
        scene.eevee.taa_render_samples = SAMPLES
    else:
        scene.cycles.samples = 32
    scene.render.image_settings.file_format = 'PNG'
    try:
        # the default AgX transform desaturates strongly; Standard keeps the
        # authored colours, which is what makes the aircraft read against the ground
        scene.view_settings.view_transform = 'Standard'
        scene.view_settings.look = 'None'
        scene.view_settings.exposure = 0.0
        scene.view_settings.gamma = 1.0
    except Exception as error:  # noqa: BLE001
        print('colour management not set:', error)

    sky()
    sun()
    obj = aircraft(STL)

    for name, pos, pitch, roll, dist, elev, azim in PHASES:
        obj.location = pos
        obj.rotation_euler = (math.radians(roll), math.radians(pitch),
                              obj.rotation_euler.z)
        # ground a few hundred metres below the flight path, as in the missile sheet
        ground = terrain(height=0.0)
        cam = camera(Vector(pos), dist, elev, azim)
        scene.render.filepath = os.path.join(OUT, 'crm_%s.png' % name)
        bpy.ops.render.render(write_still=True)
        print('rendered', name, '->', scene.render.filepath)
        bpy.data.objects.remove(cam, do_unlink=True)
        bpy.data.objects.remove(ground, do_unlink=True)


main()
