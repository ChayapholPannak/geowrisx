"""Build the GeoWrisX smart 6-compartment pill organizer and export a GLB.

Run headless:
  blender -b --factory-startup --python tools/build_pillbox.py -- <outdir>

Units are metres, Z up in Blender (the glTF exporter converts to Y up).
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector

# ---------------------------------------------------------------- arguments
argv = sys.argv
outdir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if "--" in argv:
    rest = argv[argv.index("--") + 1:]
    if rest:
        outdir = rest[0]
MODEL_DIR = os.path.join(outdir, "model")
IMG_DIR = os.path.join(outdir, "img")
os.makedirs(MODEL_DIR, exist_ok=True)
os.makedirs(IMG_DIR, exist_ok=True)

# ---------------------------------------------------------------- reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 1.0

# ---------------------------------------------------------------- palette
COL = {
    "shell":   (0.72, 0.69, 0.62, 1),
    "shell2":  (0.65, 0.62, 0.555, 1),
    "teal":    (0.012, 0.155, 0.205, 1),
    "mint":    (0.20, 0.50, 0.46, 1),
    "ink":     (0.015, 0.05, 0.065, 1),
    "lid":     (0.95, 0.99, 0.98, 1.0),
    "metal":   (0.72, 0.75, 0.76, 1),
    "gold":    (0.85, 0.68, 0.30, 1),
    "pcb":     (0.03, 0.18, 0.20, 1),
    "chip":    (0.10, 0.11, 0.12, 1),
    "bat":     (0.20, 0.28, 0.42, 1),
    "pillA":   (1.00, 0.38, 0.02, 1),
    "pillB":   (0.97, 0.93, 0.80, 1),
    "pillC":   (0.88, 0.10, 0.06, 1),
    "pillD":   (0.04, 0.62, 0.30, 1),
    "pillE":   (0.05, 0.26, 0.95, 1),
    "pillF":   (0.48, 0.16, 0.92, 1),
    "led":     (0.10, 0.95, 0.72, 1),
}


def mat(name, color, rough=0.45, metal=0.0, emit=None, emit_strength=0.0,
        alpha=1.0, transmission=0.0, ior=1.45, thin=False):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["IOR"].default_value = ior
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if transmission and "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if thin and "Thin Wall" in bsdf.inputs:
        bsdf.inputs["Thin Wall"].default_value = True
    if emit is not None:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emit
            bsdf.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0 or transmission > 0.0:
        m.blend_method = "BLEND"
        m.use_backface_culling = False
    return m


M = {
    "shell":  mat("Shell", COL["shell"], 0.52),
    "shell2": mat("ShellInner", COL["shell2"], 0.65),
    "teal":   mat("TealTrim", COL["teal"], 0.35),
    "mint":   mat("MintAccent", COL["mint"], 0.40),
    "ink":    mat("Ink", COL["ink"], 0.55),
    "lid":    mat("FrostedLid", COL["lid"], 0.04, alpha=0.09, transmission=0.0, ior=1.49),
    "metal":  mat("Metal", COL["metal"], 0.28, metal=0.9),
    "gold":   mat("Gold", COL["gold"], 0.30, metal=0.85),
    "pcb":    mat("PCB", COL["pcb"], 0.55),
    "chip":   mat("Chip", COL["chip"], 0.40, metal=0.35),
    "bat":    mat("Battery", COL["bat"], 0.48),
    "led":    mat("LED", COL["led"], 0.30, emit=COL["led"], emit_strength=9.0),
}
for k in ("pillA", "pillB", "pillC", "pillD", "pillE", "pillF"):
    M[k] = mat("Pill_" + k[-1], COL[k], 0.30)


def link(ob):
    if ob.name not in scene.collection.objects:
        scene.collection.objects.link(ob)


def apply_mods(ob):
    bpy.context.view_layer.objects.active = ob
    for mod in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            ob.modifiers.remove(mod)


def rounded_box(name, size, radius=0.0015, loc=(0, 0, 0), material=None,
                segments=4, bevel=True):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel and radius > 0:
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width = radius
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(40)
        mod.use_clamp_overlap = True
        apply_mods(ob)
    if material:
        ob.data.materials.append(material)
    return ob


def cylinder(name, radius, depth, loc, material, vertices=48, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius,
                                        depth=depth, location=loc,
                                        rotation=rotation)
    ob = bpy.context.object
    ob.name = name
    if material:
        ob.data.materials.append(material)
    return ob


def sphere(name, radius, loc, material, seg=32, ring=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring,
                                         radius=radius, location=loc)
    ob = bpy.context.object
    ob.name = name
    if material:
        ob.data.materials.append(material)
    return ob


def text_mesh(name, body, size, loc, material, rotation=(0, 0, 0)):
    bpy.ops.object.text_add(location=loc, rotation=rotation)
    ob = bpy.context.object
    ob.name = name
    ob.data.body = body
    ob.data.size = size
    ob.data.align_x = "CENTER"
    ob.data.align_y = "CENTER"
    ob.data.extrude = 0.00012
    ob.data.bevel_depth = 0.0
    bpy.ops.object.convert(target="MESH")
    ob = bpy.context.object
    if material:
        ob.data.materials.append(material)
    return ob


def look_at(ob, target):
    d = Vector(target) - ob.location
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


# ---------------------------------------------------------------- dimensions
W, D = 0.140, 0.080            # footprint
BASE_H = 0.026                 # compartment tray
COVER_H = 0.0052
WALL = 0.0032
FLOOR = 0.0032
COLS, ROWS = 3, 2
GAP = 0.0022                   # gap between cells
inner_w = (W - 2 * 0.004 - (COLS - 1) * GAP) / COLS
inner_d = (D - 2 * 0.004 - (ROWS - 1) * GAP) / ROWS
Z0 = 0.0
TRAY_TOP = BASE_H

# ---------------------------------------------------------------- body tray
body = rounded_box("Body", (W, D, BASE_H), 0.0075,
                   (0, 0, BASE_H / 2), M["shell"], segments=6)

# cut the six wells
for r in range(ROWS):
    for c in range(COLS):
        cx = -W / 2 + 0.004 + inner_w / 2 + c * (inner_w + GAP)
        cy = -D / 2 + 0.004 + inner_d / 2 + r * (inner_d + GAP)
        well = rounded_box(f"Cut_{r}{c}", (inner_w, inner_d, BASE_H),
                           0.0035, (cx, cy, FLOOR + BASE_H / 2), None, segments=4)
        mod = body.modifiers.new("Bool", "BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        mod.object = well
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(well, do_unlink=True)

# inner liner so the cut faces read as a different plastic
liner = rounded_box("TrayLiner", (W - 0.001, D - 0.001, 0.0034),
                    0.006, (0, 0, 0.0017), M["shell2"], segments=4)
# compartment floor pads
for r in range(ROWS):
    for c in range(COLS):
        cx = -W / 2 + 0.004 + inner_w / 2 + c * (inner_w + GAP)
        cy = -D / 2 + 0.004 + inner_d / 2 + r * (inner_d + GAP)
        rounded_box(f"Pad_{r}{c}", (inner_w - 0.0016, inner_d - 0.0016, 0.0012),
                    0.0008, (cx, cy, FLOOR + 0.0006), M["shell2"], segments=2)

# ---------------------------------------------------------------- cell lids + numbers + pills
PILLS = {
    1: [("A", 0.0064), ("B", 0.0058)],
    2: [("C", 0.0068), ("D", 0.0054)],
    3: [("E", 0.0062)],
    4: [("B", 0.0066), ("F", 0.0052)],
    5: [("A", 0.0054), ("C", 0.0058), ("D", 0.0050)],
    6: [("F", 0.0064), ("E", 0.0056)],
}
CELL_ORIGIN = {}
n = 1
for r in range(ROWS):
    for c in range(COLS):
        cx = -W / 2 + 0.004 + inner_w / 2 + c * (inner_w + GAP)
        cy = -D / 2 + 0.004 + inner_d / 2 + r * (inner_d + GAP)
        CELL_ORIGIN[n] = (cx, cy)

        # translucent flip lid, slightly proud of the rim
        lid = rounded_box(f"Compartment_{n}",
                          (inner_w - 0.0006, inner_d - 0.0006, 0.0016),
                          0.0006, (cx, cy, TRAY_TOP - 0.0002), M["lid"], segments=3)
        lid["cell"] = n

        # number on the lid
        t = text_mesh(f"Number_{n}", str(n), 0.0145,
                      (cx, cy - inner_d * 0.26, TRAY_TOP + 0.0009), M["ink"])
        t.rotation_euler = (0, 0, 0)

        # capsules
        pills = PILLS[n]
        yy = cy - 0.002
        for i, (letter, rad) in enumerate(pills):
            px = cx - inner_w * 0.20 + (i % 2) * inner_w * 0.30
            py = yy + (i // 2) * 0.009
            pz = FLOOR + rad + 0.0012
            length = rad * 2.4
            cyl = cylinder(f"Pill_{n}_{i}", rad, length,
                           (px, py, pz), M["pill" + letter],
                           rotation=(0, math.radians(90), 0))
            for side in (-1, 1):
                s = sphere(f"PillCap_{n}_{i}_{side}", rad,
                           (px + side * length / 2, py, pz), M["pill" + letter])
                s.scale = (1, 1, 1)
            # split band
            band = cylinder(f"PillBand_{n}_{i}", rad * 1.01, 0.0012,
                            (px, py, pz), M["shell"], rotation=(0, math.radians(90), 0))
        n += 1

# ---------------------------------------------------------------- front LED bar + branding
rounded_box("LED_Recess", (0.086, 0.004, 0.0032), 0.0012,
            (0, -D / 2 + 0.0006, TRAY_TOP - 0.0075), M["ink"], segments=3)
led = rounded_box("LED_Bar", (0.082, 0.0022, 0.0020), 0.0008,
                  (0, -D / 2 - 0.0002, TRAY_TOP - 0.0075), M["led"], segments=2)

# brand mark on the front (small hexagon plate)
hexplate = cylinder("BrandPlate", 0.0048, 0.0009,
                    (W / 2 - 0.014, -D / 2 - 0.0002, TRAY_TOP - 0.0075),
                    M["teal"], vertices=6, rotation=(math.radians(90), 0, 0))

# ---------------------------------------------------------------- base / electronics bay
base = rounded_box("BaseShell", (W - 0.002, D - 0.002, 0.0085), 0.006,
                   (0, 0, -0.00425), M["shell"], segments=5)
seam = rounded_box("Seam", (W - 0.0012, D - 0.0012, 0.0012), 0.005,
                   (0, 0, -0.0001), M["ink"], segments=4)

port = rounded_box("Port_USBC", (0.0092, 0.0038, 0.0026), 0.0012,
                   (W / 2 - 0.001, 0.012, -0.0045), M["ink"], segments=3)
port_in = rounded_box("Port_USBC_Inner", (0.0076, 0.0024, 0.0011), 0.0005,
                      (W / 2 + 0.0012, 0.012, -0.0045), M["metal"], segments=2)

for i, (fx, fy) in enumerate([(-1, -1), (1, -1), (-1, 1), (1, 1)]):
    cylinder(f"Foot_{i+1}", 0.0034, 0.0016,
             (fx * (W / 2 - 0.012), fy * (D / 2 - 0.012), -0.0093),
             M["teal"], vertices=24)

# internals (hidden under the base panel, shown in x-ray / cutaway renders)
pcb = rounded_box("PCB", (0.062, 0.030, 0.0016), 0.0006,
                  (-0.032, 0, -0.0105), M["pcb"], segments=2)
esp = rounded_box("ESP32_Module", (0.018, 0.017, 0.0022), 0.0006,
                  (-0.020, 0, -0.0086), M["metal"], segments=2)
shield = rounded_box("ESP32_Shield", (0.0155, 0.0145, 0.0011), 0.0004,
                     (-0.020, 0, -0.00745), M["chip"], segments=2)
for i, (bx, by) in enumerate([(-0.052, -0.007), (-0.052, 0.007),
                              (-0.040, -0.009), (-0.040, 0.009)]):
    rounded_box(f"Comp_{i+1}", (0.0055, 0.0045, 0.0018), 0.0004,
                (bx, by, -0.0085), M["chip"], segments=2)
lipo = rounded_box("Battery_LiPo", (0.048, 0.026, 0.0072), 0.0025,
                   (0.030, 0, -0.0125), M["bat"], segments=3)
lipo_tape = rounded_box("Battery_Tape", (0.010, 0.0265, 0.0074), 0.001,
                        (0.030, 0, -0.0125), M["shell"], segments=2)

# AA backup bay (two cells) at the back, visible through the base
aa_y = D / 2 - 0.012
for i, ax in enumerate((-0.030, 0.008)):
    cylinder(f"Battery_AA_{i+1}", 0.0072, 0.036, (ax, aa_y, -0.0165),
             M["bat"], vertices=32, rotation=(0, math.radians(90), 0))
    cylinder(f"Battery_AA_Tip_{i+1}", 0.0032, 0.0016,
             (ax + 0.0185, aa_y, -0.0165), M["gold"], vertices=24,
             rotation=(0, math.radians(90), 0))

battery_cover = rounded_box("BatteryCover", (W - 0.006, D / 2 - 0.008, 0.0012),
                            0.003, (0, D / 4 - 0.002, -0.0186), M["shell2"], segments=3)

# ---------------------------------------------------------------- magnetic cover
cover = bpy.data.objects.new("Lid_Cover", None)
scene.collection.objects.link(cover)
cover.empty_display_size = 0.01

cover_shell = rounded_box("Cover_Shell", (W, D, COVER_H), 0.0075,
                          (0, 0, 0), M["shell"], segments=6)
cover_rim = rounded_box("Cover_Rim", (W - 0.004, D - 0.004, 0.0018), 0.006,
                        (0, 0, -COVER_H / 2 - 0.0004), M["shell2"], segments=4)
cover_logo = text_mesh("Cover_Logo", "GeoWrisX", 0.0090,
                       (0, 0.002, COVER_H / 2 + 0.0016), M["teal"])
cover_tag = text_mesh("Cover_Tag", "SMART DOSE", 0.0034,
                      (0, -0.016, COVER_H / 2 + 0.0016), M["teal"])

for ob in (cover_shell, cover_rim, cover_logo, cover_tag):
    ob.parent = cover

# magnets: four in the cover, four in the body rim
for i, (mx, my) in enumerate([(-1, -1), (1, -1), (-1, 1), (1, 1)]):
    m1 = cylinder(f"Magnet_Cover_{i+1}", 0.0022, 0.0014,
                  (mx * (W / 2 - 0.010), my * (D / 2 - 0.010), -COVER_H / 2 - 0.0002),
                  M["metal"], vertices=20)
    m1.parent = cover
    cylinder(f"Magnet_Body_{i+1}", 0.0022, 0.0012,
             (mx * (W / 2 - 0.010), my * (D / 2 - 0.010), TRAY_TOP + 0.0002),
             M["metal"], vertices=20)
    cylinder(f"Magnet_Ring_{i+1}", 0.0031, 0.0008,
             (mx * (W / 2 - 0.010), my * (D / 2 - 0.010), TRAY_TOP + 0.0001),
             M["teal"], vertices=20)

# ---------------------------------------------------------------- stackable feet recess on top
cover_recess = rounded_box("Cover_Recess", (W - 0.020, D - 0.020, 0.0009),
                           0.004, (0, 0, COVER_H / 2 + 0.0002), M["shell2"], segments=2)
cover_recess.parent = cover

# ---------------------------------------------------------------- organisation: collection per part
def move_to_collection(ob, coll):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    coll.objects.link(ob)


all_coll = scene.collection
print("MODEL objects:", len(all_coll.objects))

# ---------------------------------------------------------------- place the cover on top before export
cover.location = (0, 0, TRAY_TOP + COVER_H / 2 + 0.0004)
bpy.context.view_layer.update()

# ---------------------------------------------------------------- export
glb = os.path.join(MODEL_DIR, "geowrisx.glb")
bpy.ops.export_scene.gltf(
    filepath=glb,
    export_format="GLB",
    export_apply=True,
    export_yup=True,
    export_materials="EXPORT",
    export_cameras=False,
    export_lights=False,
    use_selection=False,
)
print("EXPORTED", glb, os.path.getsize(glb))

# ---------------------------------------------------------------- hero positioning helper
# (cover already placed on top; the render script lifts it for hero shots)

# save the blend next to the tools folder for later renders
blend = os.path.join(outdir, "tools", "pillbox.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend)
print("SAVED", blend)
