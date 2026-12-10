"""Render product stills of the GeoWrisX pill organizer from pillbox.blend.

  blender -b tools/pillbox.blend --python tools/render_pillbox.py -- <imgdir>
"""
import bpy
import math
import os
import sys
from mathutils import Vector

argv = sys.argv
imgdir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "img")
if "--" in argv:
    rest = argv[argv.index("--") + 1:]
    if rest:
        imgdir = rest[0]
os.makedirs(imgdir, exist_ok=True)

scene = bpy.context.scene
D = bpy.data.objects


def get(name):
    return D.get(name)


def hide(names, state=True):
    for n in names:
        ob = get(n)
        if ob:
            ob.hide_render = state
            ob.hide_viewport = state


def show_all():
    for ob in scene.objects:
        ob.hide_render = False
        ob.hide_viewport = False


def look_at(ob, target):
    d = Vector(target) - ob.location
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


# ---------------------------------------------------------------- scene setup
cam_data = bpy.data.cameras.new("RenderCam")
cam = bpy.data.objects.new("RenderCam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = 62
cam_data.sensor_width = 36

world = bpy.data.worlds.new("W") if not scene.world else scene.world
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.92, 0.95, 0.95, 1)
bg.inputs[1].default_value = 0.30

# soft studio rig
def area(name, loc, energy, size, rot):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = size
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    ob.rotation_euler = rot
    scene.collection.objects.link(ob)
    return ob

key = area("Key", (-0.34, -0.40, 0.50), 42, 0.50, (0, 0, 0))
look_at(key, (0, 0, 0.01))
fill = area("Fill", (0.46, -0.30, 0.20), 9, 0.65, (0, 0, 0))
look_at(fill, (0, 0, 0.01))
rim = area("Rim", (0.06, 0.46, 0.42), 26, 0.40, (0, 0, 0))
look_at(rim, (0, 0, 0.02))

# No ground plane: images ship as transparent cut-outs and the page adds a
# theme-aware CSS drop shadow. A shadow catcher in Cycles bakes the world light
# into an opaque grey rectangle, which shows as a panel on dark backgrounds.

# ---------------------------------------------------------------- render config
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8
scene.cycles.transmission_bounces = 8
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.compression = 40
try:
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"
except Exception:
    pass
scene.view_settings.exposure = -0.5

# a light bloom on the LED bar, if this Blender exposes a compositor tree
try:
    tree = scene.compositing_node_group if hasattr(scene, "compositing_node_group") else scene.node_tree
    if tree:
        tree.nodes.clear()
        rl = tree.nodes.new("CompositorNodeRLayers")
        glare = tree.nodes.new("CompositorNodeGlare")
        glare.glare_type = "FOG_GLOW"
        glare.quality = "HIGH"
        glare.threshold = 1.0
        glare.size = 7
        glare.mix = -0.7
        comp = tree.nodes.new("CompositorNodeComposite")
        tree.links.new(rl.outputs["Image"], glare.inputs["Image"])
        tree.links.new(glare.outputs["Image"], comp.inputs["Image"])
except Exception as exc:
    print("compositor skipped:", exc)


def shoot(name, cam_loc, target, lens=62, res=(1200, 900), samples=64, rot=None):
    cam.location = cam_loc
    cam_data.lens = lens
    if rot is None:
        look_at(cam, target)
    else:
        cam.rotation_euler = rot
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.cycles.samples = samples
    scene.render.filepath = os.path.join(imgdir, name)
    bpy.ops.render.render(write_still=True)
    print("RENDERED", scene.render.filepath)


cover = get("Lid_Cover")
cover_z = 0.0
if cover:
    cover_z = cover.location.z

# 1. hero: cover lifted and tilted, six cells visible, cell 3 glowing
show_all()
glow_objs = []
try:
    bpy.ops.mesh.primitive_plane_add(size=0.030, location=(0.0447, -0.0186, 0.0226))
    gplate = bpy.context.object
    gplate.name = "HeroGlowPlate"
    gm = bpy.data.materials.new("HeroGlowMat")
    gm.use_nodes = True
    gb = next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    gb.inputs["Base Color"].default_value = (0.10, 0.95, 0.72, 1)
    gb.inputs["Emission Color"].default_value = (0.10, 0.95, 0.72, 1)
    gb.inputs["Emission Strength"].default_value = 14.0
    gplate.data.materials.append(gm)
    glow_objs.append(gplate)

    gl = bpy.data.lights.new("HeroGlowLight", "POINT")
    gl.energy = 1.4
    gl.color = (0.25, 1.0, 0.85)
    gl.shadow_soft_size = 0.012
    glo = bpy.data.objects.new("HeroGlowLight", gl)
    glo.location = (0.0447, -0.0186, 0.0185)
    scene.collection.objects.link(glo)
    glow_objs.append(glo)
except Exception as exc:
    print("hero glow skipped:", exc)

if cover:
    cover.location = (-0.019, 0.021, 0.079)
    cover.rotation_euler = (math.radians(11), math.radians(-2), math.radians(13))
shoot("hero.png", (0.188, -0.286, 0.168), (0.0, 0.002, 0.030), lens=60,
      res=(1500, 1100), samples=96)
for ob in glow_objs:
    bpy.data.objects.remove(ob, do_unlink=True)

# 2. top view, cover off: the numbered six-pack
show_all()
hide(["Lid_Cover", "Cover_Shell", "Cover_Rim", "Cover_Logo", "Cover_Tag",
      "Cover_Recess", "Magnet_Cover_1", "Magnet_Cover_2",
      "Magnet_Cover_3", "Magnet_Cover_4"])
shoot("box_top.png", (0.0, -0.0002, 0.52), (0, 0, 0.0), lens=85,
      res=(1200, 1200), samples=72, rot=(0, 0, 0))

# 3. closed box, cover on, 3/4 front
show_all()
if cover:
    cover.location = (0, 0, cover_z)
    cover.rotation_euler = (0, 0, 0)
hide(["PCB", "ESP32_Module", "ESP32_Shield", "Battery_LiPo", "Battery_Tape",
      "Battery_AA_1", "Battery_AA_2", "Battery_AA_Tip_1", "Battery_AA_Tip_2",
      "BatteryCover"])
shoot("box_closed.png", (0.165, -0.245, 0.135), (0.0, 0.0, 0.012), lens=68,
      res=(1200, 900), samples=72)

# 4. back / charging side
shoot("box_back.png", (-0.195, 0.215, 0.155), (0.0, 0.0, 0.008), lens=68,
      res=(1200, 900), samples=64)

# 5. internals: shell goes x-ray, electronics and battery on show
show_all()
hide(["Lid_Cover", "Cover_Shell", "Cover_Rim", "Cover_Logo", "Cover_Tag",
      "Cover_Recess", "Magnet_Cover_1", "Magnet_Cover_2", "Magnet_Cover_3",
      "Magnet_Cover_4", "Body", "TrayLiner", "Pad_00", "Pad_01", "Pad_02",
      "Pad_10", "Pad_11", "Pad_12", "LED_Recess", "LED_Bar", "BrandPlate",
      "Number_1", "Number_2", "Number_3", "Number_4", "Number_5",
      "Number_6", "Compartment_1", "Compartment_2", "Compartment_3",
      "Compartment_4", "Compartment_5", "Compartment_6"])

xr = bpy.data.materials.new("XRayShell")
xr.use_nodes = True
xb = next(n for n in xr.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
xb.inputs["Base Color"].default_value = (0.22, 0.70, 0.72, 1)
xb.inputs["Roughness"].default_value = 0.25
xb.inputs["Alpha"].default_value = 0.12
xr.blend_method = "BLEND"
xr.use_backface_culling = False
base = get("BaseShell")
if base:
    base.data.materials.clear()
    base.data.materials.append(xr)

for ob in scene.objects:
    if ob.name.startswith(("AA_", "BatteryCover", "Pill_", "PillCap_", "PillBand_", "Magnet_")):
        ob.hide_render = True
        ob.hide_viewport = True
for nm in ["Port_USBC", "Port_USBC_Inner", "Foot_1", "Foot_2", "Foot_3", "Foot_4", "Seam"]:
    ob = get(nm)
    if ob:
        ob.hide_render = True
        ob.hide_viewport = True
shoot("box_internals.png", (0.150, -0.205, 0.115), (0.0, -0.002, -0.010), lens=64,
      res=(1200, 900), samples=64)

print("ALL RENDERS DONE")
