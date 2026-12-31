r"""Build 8 high-detail PBR vehicle, metro & player avatar GLB assets in Blender 5.1.

Run via:
  "E:\Steam\steamapps\common\Blender\blender.exe" --background --python tools\assets\build_vehicles.py

Coordinate convention:
  Blender -Y -> Three.js +Z (Vehicle Forward)
  Blender +Z -> Three.js +Y (Up; tires/keel aligned to match existing game physics)
  Material named "body_paint" is tinted at runtime for shared bikes/ebikes & variants.
  Node named "DeliveryBox" in ebike.glb is hidden for shared e-bikes.
  Materials named "emit_night*" are modulated automatically by day/night cycle.
"""

import json
import math
import os
import sys
import bpy
import bmesh
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
BL_KIT_DIR = os.path.join(REPO_ROOT, "tools", "buildings")
if BL_KIT_DIR not in sys.path:
    sys.path.insert(0, BL_KIT_DIR)

from bl_kit import (
    reset_scene,
    hex_rgb_srgb,
    make_mat,
    make_tex_mat,
    mat_wood_deck,
    make_empty,
    add_box,
    add_cyl,
    add_sphere,
    add_loft,
    add_tube,
    add_wheel,
    export_glb,
)

OUT_DIR = os.path.join(REPO_ROOT, "frontend", "public", "models", "vehicles")


def mat_license_plate(name="plate_mind", bg_hex=0x114ea8):
    """Blue Chinese license plate ('闽D') texture."""
    # Draw the fictional registration in millimetres so reruns need no platform fonts.
    h, w = 280, 880
    yy, xx = np.mgrid[:h, :w].astype(np.float32) * .5
    rgb = np.empty((h, w, 3), dtype=np.float32)
    rgb[:] = hex_rgb_srgb(bg_hex)
    white = (.96, .97, 1.0)

    def stroke(left, width, points):
        for (x0,y0),(x1,y1) in zip(points,points[1:]):
            dx,dy = x1-x0,y1-y0
            t = np.clip(((xx-left-x0)*dx + (yy-y0)*dy) / (dx*dx+dy*dy), 0, 1)
            rgb[(xx-left-x0-t*dx)**2+(yy-y0-t*dy)**2 < (width*.5)**2] = white

    stroke(0, 3, [(6,6),(434,6),(434,134),(6,134),(6,6)])
    # 闽 D · X L 6 1 8
    for glyph in [[(3,28),(3,92)],[(7,111),(14,101)],[(23,109),(58,109),(58,28),(50,28)],
                  [(16,62),(16,82),(45,82),(45,62),(16,62)],[(30,95),(30,43)],
                  [(13,41),(46,45)],[(42,52),(48,37)]]:
        stroke(20, 5, glyph)
    stroke(96, 9, [(0,31),(0,109),(23,109),(33,97),(33,43),(23,31),(0,31)])
    rgb[(xx-151)**2+(yy-70)**2 < 33] = white
    stroke(173, 9, [(0,109),(34,31)])
    stroke(173, 9, [(0,31),(34,109)])
    stroke(227, 9, [(0,109),(0,31),(30,31)])
    stroke(278, 9, [(29,104),(23,109),(10,109),(0,96),(0,42),(9,31),(24,31),(33,42),(33,64),(25,73),(0,73)])
    stroke(332, 9, [(2,95),(17,109),(17,31)])
    stroke(332, 9, [(3,31),(31,31)])
    stroke(382, 9, [(8,70),(0,80),(0,100),(9,109),(24,109),(33,100),(33,80),(25,70),
                    (8,70),(0,61),(0,40),(9,31),(24,31),(33,40),(33,61),(25,70)])
    rough = np.full((h, w), 0.28, dtype=np.float32)
    return make_tex_mat(name, rgb, rough_gray=rough, metallic=0.18, roughness=0.28)


def mat_grille_mesh(name="grille_mesh"):
    """Honeycomb automotive intake grille texture with normal relief."""
    h, w = 128, 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = (yy / 10.0) % 1.0
    stagger = ((yy // 10) % 2) * 0.5
    u2 = ((xx / 12.0) + stagger) % 1.0
    bar = (np.abs(u2 - 0.5) > 0.34) | (np.abs(v - 0.5) > 0.34)
    base = np.where(bar[..., None], np.array([0.22, 0.24, 0.27]), np.array([0.05, 0.06, 0.08])).astype(np.float32)
    height = np.where(bar, 0.85, 0.15).astype(np.float32)
    rough = np.where(bar, 0.32, 0.78).astype(np.float32)
    return make_tex_mat(name, base, rough_gray=rough, height_map=height, metallic=0.55, roughness=0.45, normal_strength=2.2)


def mat_hazard_stripe(name="hazard_stripe"):
    """Red/white reflective chevron safety strip."""
    h, w = 32, 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    band = (((xx + yy * 0.9) // 22) % 2) == 0
    red = np.array([0.88, 0.14, 0.12], dtype=np.float32)
    wh = np.array([0.96, 0.96, 0.96], dtype=np.float32)
    rgb = np.where(band[..., None], red, wh)
    rough = np.full((h, w), 0.22, dtype=np.float32)
    return make_tex_mat(name, rgb, rough_gray=rough, metallic=0.15, roughness=0.22)


def mat_ferry_windows(name="emit_night_ferry_win"):
    """Continuous framed passenger ferry cabin windows with warm night interior glow."""
    h, w = 128, 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h
    u = (xx / 42.0) % 1.0
    is_glass = (v > 0.14) & (v < 0.86) & (u > 0.10) & (u < 0.90)
    frame_rgb = np.array(hex_rgb_srgb(0xe8eef4), dtype=np.float32)
    glass_top = np.array(hex_rgb_srgb(0x132b42), dtype=np.float32)
    glass_bot = np.array(hex_rgb_srgb(0x28567c), dtype=np.float32)
    g_grad = glass_bot * (1.0 - v[..., None]) + glass_top * v[..., None]
    rgb = np.where(is_glass[..., None], g_grad, frame_rgb)
    rough = np.where(is_glass, 0.08, 0.36).astype(np.float32)
    height = np.where(is_glass, 0.25, 0.85).astype(np.float32)
    warm = np.array(hex_rgb_srgb(0xffd792), dtype=np.float32)
    emit = np.where(is_glass[..., None], warm * (0.65 + 0.35 * (1.0 - v[..., None])), 0.0).astype(np.float32)
    return make_tex_mat(
        name, rgb, rough_gray=rough, height_map=height, emit_rgb=emit,
        metallic=0.35, roughness=0.2, emit_strength=1.55, normal_strength=1.6
    )


def mat_airliner_fuselage(name="emit_night_plane_fus"):
    """Xiamen coastal airline livery + oval cabin windows + night window glow."""
    h, w = 256, 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    white = np.array(hex_rgb_srgb(0xf5f8fc), dtype=np.float32)
    belly = np.array(hex_rgb_srgb(0xdbe2ea), dtype=np.float32)
    blue1 = np.array(hex_rgb_srgb(0x1158a6), dtype=np.float32)
    blue2 = np.array(hex_rgb_srgb(0x2c8fe0), dtype=np.float32)
    gold = np.array(hex_rgb_srgb(0xf2a93b), dtype=np.float32)

    rgb = np.where((v < 0.34)[..., None], belly, white).astype(np.float32)
    wave = 0.35 + 0.035 * np.sin(u * math.pi * 2.0 - 0.8)
    m_b1 = (v >= wave - 0.055) & (v < wave)
    m_b2 = (v >= wave) & (v < wave + 0.032)
    m_gold = (v >= wave + 0.032) & (v < wave + 0.044)
    rgb = np.where(m_b1[..., None], blue1, rgb)
    rgb = np.where(m_b2[..., None], blue2, rgb)
    rgb = np.where(m_gold[..., None], gold, rgb)

    win_spacing = 12.0
    local_x = ((xx % win_spacing) / win_spacing - 0.5) * 2.0
    local_y = (v - 0.56) / 0.042
    in_span = (u > 0.15) & (u < 0.80)
    not_gap = ~(((u > 0.44) & (u < 0.47)) | ((u > 0.77) & (u < 0.79)))
    in_win = in_span & not_gap & ((local_x ** 2) * 2.1 + (local_y ** 2) < 0.72)

    glass = np.array(hex_rgb_srgb(0x101c2a), dtype=np.float32)
    rgb = np.where(in_win[..., None], glass, rgb)
    seam = ((xx % 64) < 1.2) | ((yy % 64) < 1.0)
    rgb = np.where((seam & ~in_win)[..., None], rgb * 0.92, rgb)

    rough = np.where(in_win, 0.08, 0.24).astype(np.float32)
    height = np.where(in_win, 0.3, np.where(seam, 0.45, 0.75)).astype(np.float32)
    warm = np.array(hex_rgb_srgb(0xffe0a2), dtype=np.float32)
    emit = np.where(in_win[..., None], warm, 0.0).astype(np.float32)
    return make_tex_mat(
        name, rgb, rough_gray=rough, height_map=height, emit_rgb=emit,
        metallic=0.22, roughness=0.24, emit_strength=1.8, normal_strength=0.9
    )


def build_cockpit(root, trim, chrome, paint):
    """Seats, dashboard and cockpit lining sit inside the recess in LowerBody."""
    hide = make_mat("saddle_leather", 0x653c28, roughness=0.58)

    def pad(name, size, pos, material=trim, radius=0.018, tilt=0):
        return add_box(name, size, loc=pos, rot=(tilt,0,0), mat=material,
                       bevel=min(radius, min(size)*.44), bevel_segs=3, parent=root, uv=None)

    pad("Carpet", (1.39,1.84,.052), (0,.18,.51))
    pad("Console", (.19,1.1,.16), (0,.04,.68), radius=.05)
    pad("Shifter", (.05,.055,.13), (0,-.21,.81), chrome)
    pad("ParcelShelf", (1.31,.78,.058), (0,1.07,.969))
    pad("Bulkhead", (1.36,.075,.46), (0,.765,.74))
    pad("Dashboard", (1.39,.31,.18), (0,-.578,.875), radius=.052)
    pad("DashInlay", (1.31,.019,.012), (0,-.417,.91), chrome, .004)
    pad("Infotainment", (.25,.026,.146), (0,-.405,.966), tilt=.14)
    pad("InstrumentHood", (.425,.24,.127), (-.34,-.488,.955), radius=.055)
    pad("RearMirrorStem", (.025,.08,.058), (0,-.246,1.312))
    pad("RearMirror", (.24,.043,.068), (0,-.208,1.276))
    pad("MirrorInset", (.222,.006,.054), (0,-.185,1.276), chrome, .002)
    pad("Headliner", (1.076,.833,.036), (0,.204,1.344))
    for side in (-1,1):
        x = side*.34
        pad("DoorCard", (.065,1.64,.428), (side*.685,.132,.728))
        pad("SeatBase", (.514,.48,.135), (x,.09,.617), hide, .06)
        pad("SeatBack", (.46,.138,.54), (x,.312,.865), hide, .061, -.192)
        pad("Inlay", (.27,.062,.42), (x,.245,.857), trim, .027, -.192)
        pad("Headrest", (.244,.148,.176), (x,.397,1.214), hide, .055, -.12)
        for edge in (-1,1):
            pad("Bolster", (.104,.154,.423), (x+edge*.188,.24,.856), hide, .046, -.192)
            add_cyl("SeatPost", .009, .11, segments=8, loc=(x+edge*.066,.359,1.131),
                    mat=chrome, parent=root, uv=None)
        # Blend the roof rail into a broad, tapered C-pillar above the rear fender.
        stations = [(.54,.545,1.33,.555,1.30),(.67,.556,1.316,.583,1.228),
                    (.87,.576,1.251,.656,1.063),(1.08,.605,1.154,.682,.946),
                    (1.32,.635,1.057,.694,.945),(1.54,.651,.988,.666,.955)]
        quarter = []
        for y,x0,z0,x1,z1 in stations:
            quarter.append([(side*x,y,z) for x,z in [(x0-.028,z0-.02),(x0,z0+.004),
                            (x0+.018,z0-.012),(x1+.018,z1+.013),(x1,z1),(x1-.032,z1)]])
        add_loft("QuarterPillar", quarter, mat=paint, parent=root, uv=None)
    wheel = [(-.34+.162*math.cos(a), -.263-.049*math.sin(a), .927+.152*math.sin(a))
             for a in np.linspace(0, math.tau, 37)]
    add_tube("SteeringWheel", wheel, .018, segments=8, mat=trim, parent=root)
    pad("SteeringBoss", (.139,.085,.102), (-.34,-.264,.927), radius=.035)
    for i in (0,18,27):
        add_tube("SteeringSpoke", [(-.34,-.264,.927),wheel[i]], .015, segments=6, mat=chrome, parent=root)
    add_tube("Column", [(-.34,-.26,.927),(-.34,-.49,.848)], .044, segments=12, mat=trim, parent=root)



def coupe_rubber():
    """Circumferential grooves, lateral sipes and moulded sidewall ribs."""
    h, w = 1024, 256
    y, x = np.mgrid[:h, :w].astype(np.float32)
    across = np.abs((x + 0.5) / w - 0.5) * 2
    tread = across < .54
    phase = y * 56 / h + .42 * (x > w / 2) + 1.8 * across
    channels = np.minimum(abs(across - .123), abs(across - .367)) < .023
    cuts = (phase % 1.0 < .145) & (across > .045)
    grooves = (channels | cuts) & tread
    ribs = ((abs(across - .74) < .009) | (abs(across - .86) < .012))
    grain = np.random.default_rng(53).uniform(-.024, .024, (h, w)).astype(np.float32)
    value = .151 + grain - .071 * grooves + .015 * ribs - .016 * tread
    rubber = value[..., None] * np.array([.94, .98, 1.0], dtype=np.float32)
    height = .58 + grain - .43 * grooves + .18 * ribs
    return make_tex_mat("tire_rubber", rubber, height_map=height, normal_strength=1.35,
                        roughness=.78)


def coupe_wheel(root, x, y, tire, rim, caliper, trim):
    side = math.copysign(1, x)
    wheel = make_empty(f"Wheel_{int(x*10)}_{int(y*10)}", loc=(x, y, .33), parent=root)
    axle = (0, math.pi / 2, 0)
    angles = np.linspace(0, math.tau, 48, endpoint=False)

    def spin(name, profile, material):
        rings = [[(depth, radius*math.cos(a), radius*math.sin(a)) for a in angles]
                 for depth, radius in profile]
        return add_loft(name, rings, mat=material, parent=wheel, cap_bottom=False, cap_top=False, uv=None)

    shoulder = [(.078,.330), (.098,.326), (.111,.313), (.119,.285), (.120,.253), (.111,.219)]
    profile = [(-d,r) for d,r in reversed(shoulder)] + shoulder
    casing = spin("RadialTire", profile, tire)
    # Split the angular UV seam per face. The outer two bands cover the sidewalls.
    mesh = casing.data
    uv = mesh.uv_layers.new(name="Tread").data
    widths = [.0, .057, .13, .19, .23, .30, .70, .77, .81, .87, .943, 1.]
    for face in mesh.polygons:
        seam = any(i % 48 == 47 for i in face.vertices)
        for loop in face.loop_indices:
            band, j = divmod(mesh.loops[loop].vertex_index, 48)
            uv[loop].uv = (widths[band], 1.0 if seam and j == 0 else j / 48)

    spin("AlloyBarrel", [(-.11,.219),(-.114,.211),(-.094,.203),(.094,.203),(.114,.211),(.11,.219)], rim)
    rotor = make_mat("brake_disc_dark", 0x706e6a, roughness=.36, metallic=.82)
    add_cyl("HalfShaft", .038, .31, segments=12, loc=(-side*.11,0,0), rot=axle,
            mat=trim, parent=wheel, uv=None)
    add_cyl("BrakeRotor", .183, .023, segments=40, loc=(side*.041,0,0), rot=axle,
            mat=rotor, parent=wheel, uv=None)
    add_box("Caliper", (.055,.063,.162), loc=(side*.046,.136,.024), bevel=.012,
            mat=caliper, parent=wheel, uv=None)
    add_cyl("CentreHub", .068, .11, segments=24, loc=(side*.045,0,0), rot=axle,
            mat=rim, parent=wheel, uv=None)
    add_cyl("CentreCap", .031, .009, segments=24, loc=(side*.103,0,0), rot=axle,
            mat=trim, parent=wheel, uv=None)
    for k in range(5):
        a = math.tau * k / 5
        add_cyl("Lug", .007, .012, segments=6, loc=(side*.104,.044*math.cos(a),.044*math.sin(a)),
                rot=axle, mat=trim, parent=wheel, uv=None)
        for branch in (-1, 1):
            rings = []
            for r, d, sweep, half in [(.054,.092,.161,.007),(.10,.108,.148,.011),
                                      (.172,.107,.195,.009),(.213,.098,.244,.015)]:
                b = a + branch*sweep
                rings.append([(side*(d+dx), r*math.cos(b)-half*t*math.sin(b), r*math.sin(b)+half*t*math.cos(b))
                              for dx,t in [(-.019,-1),(.003,-1),(.008,-.65),(.008,.65),(.003,1),(-.019,1)]])
            add_loft("ForgedSpoke", rings, mat=rim, parent=wheel, uv=None)


def build_car():
    """California coastal sport coupe (4.5 m long, forward -Y)."""
    reset_scene()
    paint = make_mat("body_paint", 0x9f241f, roughness=0.18, metallic=0.52)
    trim = make_mat("dark_trim", 0x1b1f25, roughness=0.52, metallic=0.22)
    chrome = make_mat("chrome_trim", 0xe4eaf0, roughness=0.12, metallic=0.95)
    paint_shader = paint.node_tree.nodes.get("Principled BSDF")
    paint_shader.inputs["Coat Weight"].default_value = 0.88
    paint_shader.inputs["Coat Roughness"].default_value = 0.09
    glass = make_mat("cabin_glass", 0x192832, roughness=0.084, metallic=0.32, alpha=0.50)
    glass.surface_render_method = 'BLENDED'
    glass_shader = glass.node_tree.nodes.get("Principled BSDF")
    glass_shader.inputs["Coat Weight"].default_value = 0.9
    glass_shader.inputs["Coat Roughness"].default_value = 0.06
    tire = coupe_rubber()
    rim = make_mat("alloy_rim", 0xdbe2e8, roughness=0.18, metallic=0.88)
    caliper = make_mat("brake_caliper_red", 0xd8201c, roughness=0.28, metallic=0.45)
    grille = mat_grille_mesh("car_grille_tex")
    plate = mat_license_plate("plate_car")
    head_led = make_mat("emit_headlight", 0xfff8e4, roughness=0.12, emission=0xfff2cc, emission_strength=1.45)
    tail_led = make_mat("emit_taillight", 0xd61a1a, roughness=0.16, emission=0xff2222, emission_strength=2.6)

    root = make_empty("Car")
    # Nose, fender shoulders, waist and tail. The hood crown is part of the body.
    sections = [
        (-2.25, 0.68, 0.31, 0.64), (-2.21, 0.77, 0.28, 0.695),
        (-2.08, 0.875, 0.255, 0.755), (-1.80, 0.940, 0.25, 0.819),
        (-1.40, 0.97, 0.25, 0.884), (-1.12, 0.964, 0.25, 0.905),
        (-0.80, 0.95, 0.25, 0.93), (0.05, 0.96, 0.25, 0.94),
        (0.68, 0.963, 0.255, 0.956), (1.18, 0.987, 0.26, 0.987),
        (1.52, 0.98, 0.26, 0.985), (1.96, 0.94, 0.29, 0.96),
        (2.16, 0.863, 0.32, 0.931), (2.24, 0.76, 0.38, 0.86),
    ]
    rings = []
    for y, hw, z0, z1 in sections:
        rise = z1-z0
        flare = 0.05 * math.exp(-((abs(y)-1.38)/0.48)**2)
        side = [(0.84*hw,z0), (0.918*hw,z0+0.042), (0.96*hw,z0+rise*0.32),
                (hw,z0+rise*0.61), (0.995*hw,z0+rise*0.71),
                (0.966*hw,z0+rise*0.84+flare), (0.91*hw,z1-0.051+flare),
                (0.84*hw,z1-0.020+flare), (0.73*hw,z1-0.026),
                (0.56*hw,z1-0.018), (0.49*hw,z1-0.002), (0.42*hw,z1)]
        rings.append([(x,y,z) for x,z in side] + [(0,y,z1+0.012)] +
                     [(-x,y,z) for x,z in reversed(side)])
    shell = add_loft("LowerBody", rings, mat=paint, smooth=True, parent=root, uv=None)
    bpy.context.view_layer.objects.active = shell
    for side in (-1, 1):
        for axle in (-1.36, 1.34):
            cutter = add_cyl("WheelWell", 0.37, 0.55, segments=32, loc=(side * 0.935, axle, 0.33),
                             rot=(0, math.pi / 2, 0), uv=None)
            cut = shell.modifiers.new("Wheel arch", 'BOOLEAN')
            cut.operation = 'DIFFERENCE'
            cut.object = cutter
            bpy.ops.object.modifier_apply(modifier=cut.name)
            bpy.data.objects.remove(cutter, do_unlink=True)
            # Extend the return into the recessed body at the low ends of the arch.
            arch = []
            for i in range(21):
                angle = i * math.pi / 20
                arch.append([(side*x, axle+r*math.cos(angle), 0.33+r*math.sin(angle))
                             for x, r in ((0.80, 0.36), (0.976, 0.36), (0.976, 0.384), (0.80, 0.384))])
            add_loft(f"ArchLip_{side}_{axle}", arch, mat=trim, parent=root, uv=None)
    interior = add_box("CockpitCut", (1.39,1.65,.72), loc=(0,.055,.86), bevel=.06, uv=None)
    cut = shell.modifiers.new("Cockpit", 'BOOLEAN')
    cut.operation = 'DIFFERENCE'
    cut.object = interior
    bpy.context.view_layer.objects.active = shell
    bpy.ops.object.modifier_apply(modifier=cut.name)
    bpy.data.objects.remove(interior, do_unlink=True)
    build_cockpit(root, trim, chrome, paint)
    bevel = shell.modifiers.new("Panel highlights", 'BEVEL')
    bevel.width = 0.012
    bevel.segments = 2
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    # Boolean cuts can leave coincident vertices and an empty cutter slot.
    mesh = bmesh.new()
    mesh.from_mesh(shell.data)
    bmesh.ops.remove_doubles(mesh, verts=list(mesh.verts), dist=0.00001)
    bmesh.ops.triangulate(mesh, faces=[f for f in mesh.faces if len(f.verts) > 4])
    mesh.to_mesh(shell.data)
    mesh.free()
    shell.data.materials.clear()
    shell.data.materials.append(paint)
    bpy.ops.object.select_all(action="DESELECT")
    shell.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.006)
    bpy.ops.object.mode_set(mode="OBJECT")
    cab_sections = [
        (-0.94,0.751,0.895,0.925), (-0.78,0.748,0.895,1.023),
        (-0.36,0.732,0.900,1.313), (-0.23,0.727,0.905,1.369),
        (-0.06,0.725,0.908,1.391), (0.24,0.718,0.914,1.397),
        (0.48,0.714,0.922,1.382), (0.66,0.706,0.929,1.353),
        (0.86,0.695,0.936,1.288), (1.29,0.672,0.949,1.092),
        (1.62,0.648,0.958,0.978),
    ]
    cab_rings, roof, rails = [], [], []
    for y, hw, z0, z1 in cab_sections:
        edge = hw-0.35*(z1-z0)
        crown = min(0.044,(z1-z0)*0.5)
        arc = [(edge*i/8,y,z1-crown*(i/8)**2) for i in range(8,-9,-1)]
        cab_rings.append([(-hw,y,z0),(hw,y,z0)] + arc)
        rails.append(arc[0])
        if -0.23 <= y <= 0.66:
            roof.append([(x,y,z+0.016) for x,y,z in arc] + [(x,y,z-0.002) for x,y,z in reversed(arc)])
    glazing = add_loft("CabinGlass", cab_rings, mat=glass, parent=root, uv=None)
    # Open the bottom of the greenhouse and split normals along the window rubbers.
    panes = bmesh.new()
    panes.from_mesh(glazing.data)
    bmesh.ops.delete(panes, geom=[f for f in panes.faces if f.normal.z < -.85], context='FACES')
    for edge in panes.edges:
        if edge.is_manifold and edge.calc_face_angle() > .61:
            edge.smooth = False
    panes.to_mesh(glazing.data)
    panes.free()
    add_loft("RoofPanel", roof, mat=paint, parent=root, uv=None)
    add_loft("DeckLip", [[(x,y,z-0.025*(x/0.82)**2) for y,z in
             [(2.02,0.942),(2.17,0.932),(2.20,0.973),(2.18,0.981),(2.02,0.955)]]
             for x in (-0.80,-0.71,0,0.71,0.80)], mat=paint, parent=root, uv=None)
    add_loft("SharkFin", [[(x,y,z) for y,z in [(.424,1.381),(.615,1.363),(.579,1.448),
             (.556,1.446),(.524,1.414)]] for x in (-.017,.017)], mat=paint, parent=root, uv=None)

    for sx in (-1, 1):
        # Project the shut line onto the finished door, including the shoulder crease.
        outline = [(-0.76,0.90),(-0.79,0.64),(-0.73,0.44),(-0.62,0.38),
                   (0.64,0.39),(0.77,0.55),(0.81,0.66),(0.89,0.932)]
        seam = []
        for (y0,z0),(y1,z1) in zip(outline, outline[1:]):
            for i in range(8):
                y = y0+(y1-y0)*i/8
                z = z0+(z1-z0)*i/8
                hit, point, _, _ = shell.ray_cast((sx*1.2,y,z),(-sx,0,0))
                if hit:
                    seam.append(tuple(point))
        hood = []
        for y in np.linspace(-2.18, -.875, 26):
            x = sx * (.486 + .147 * (y+2.18))
            hit, point, _, _ = shell.ray_cast((x,y,1.20),(0,0,-1))
            if hit:
                hood.append(tuple(point))
        add_tube(f"HoodSeam_{sx}", hood, .0028, segments=5, mat=trim, parent=root)
        add_tube(f"DoorGap_{sx}", seam, 0.004, segments=5, mat=trim, parent=root)
        add_tube(f"RoofRail_{sx}", [(sx*x,y,z) for x,y,z in rails],
                 0.019, segments=10, mat=paint, parent=root)
        add_tube(f"Pillar_{sx}", [(sx*0.714, 0.48, 0.94), (sx*0.55, 0.48, 1.34)],
                 0.032, segments=6, mat=trim, parent=root)
        add_box(f"MirrorGlass_{sx}", (0.15, 0.012, 0.072), loc=(sx*0.96, -0.375, 0.99),
                mat=chrome, bevel=0.005, parent=root, uv=None)
        add_box(f"WindowTrim_{sx}", (0.03, 1.56, 0.035), loc=(sx * 0.74, 0.12, 0.94), mat=chrome, parent=root, uv=None)
        add_box(f"SideSkirt_{sx}", (0.10, 1.88, 0.09), loc=(sx * 0.93, 0.0, 0.28), mat=trim, bevel=0.02, parent=root, uv=None)
        add_box(f"DoorHandle_{sx}", (0.05, 0.16, 0.04), loc=(sx * 0.954, 0.57, 0.78), mat=chrome, bevel=0.01, parent=root, uv=None)
        add_box(f"MirrorArm_{sx}", (0.23, 0.056, 0.051), loc=(sx * 0.819, -0.45, 0.946), mat=trim, parent=root, uv=None)
        add_box(f"Mirror_{sx}", (0.18, 0.13, 0.10), loc=(sx * 0.96, -0.44, 0.99), mat=paint, bevel=0.035, parent=root, uv=None)

    add_box("Grille", (1.04, 0.085, 0.23), loc=(0, -2.218, 0.462), mat=grille, bevel=0.035,
            parent=root, uv_scale=(1.2, 1.2))
    lower_lip = []
    for x, y in [(-0.857,-2.064),(-0.76,-2.207),(-0.59,-2.26),(0,-2.275),
                 (0.59,-2.26),(0.76,-2.207),(0.857,-2.064)]:
        lower_lip.append([(x,y+dy,z) for dy,z in
                          [(0.095,0.223),(-0.022,0.238),(-0.018,0.261),(0.028,0.276),(0.064,0.347),(0.17,0.34)]])
    add_loft("Splitter", lower_lip, mat=trim, parent=root, uv=None)
    add_box("Diffuser", (1.58, 0.18, 0.18), loc=(0, 2.17, 0.35), mat=trim, bevel=0.02, parent=root, uv=None)
    for sx in (-0.56, -0.44, 0.44, 0.56):
        add_cyl(f"Exhaust_{int(sx*100)}", 0.045, 0.14, segments=12, loc=(sx, 2.24, 0.32), rot=(math.pi / 2, 0, 0), mat=chrome, parent=root, uv=None)
    add_box("RearPlateCarrier", (.464,.057,.159), loc=(0,2.226,.54),
            mat=trim, bevel=.008, parent=root, uv=None)
    for direction, z in [(-1,0.409),(1,0.54)]:
        plaque = add_box(f"Plate_{direction}", (0.44,0.022,0.14), loc=(0,direction*2.264,z),
                         mat=plate, parent=root, uv_scale=(-direction/0.44, 1/0.14))
        for loop in plaque.data.uv_layers.active.data:
            loop.uv.x += 0.5
            loop.uv.y += 0.5
        for x in (-.164,.164):
            for dz in (-.059,.059):
                add_cyl("PlateBolt", .005, .004, segments=8, rot=(math.pi/2,0,0),
                        loc=(x,direction*2.276,z+dz), mat=chrome, parent=root, uv=None)
    for side in (-1,1):
        # The black gasket, polished reflector and clear cover follow the fender sweep.
        lamps = [(.416,-2.251,.619,.018), (.463,-2.250,.628,.048), (.535,-2.245,.635,.058),
                 (.652,-2.224,.652,.06), (.749,-2.191,.674,.051), (.811,-2.135,.697,.032),
                 (.843,-2.086,.708,.008)]
        housing = [[(side*x, y+dy, z+r*h) for dy,h in
                    [(.004,-1),(-.019,-.78),(-.018,.76),(.006,1),(.096,.45),(.094,-.85)]]
                   for x,y,z,r in lamps]
        add_loft(f"LampRecess_{side}", housing, mat=trim, parent=root, uv=None)
        cover = make_mat("optic_cover", 0xadc9da, roughness=.065, metallic=.24, alpha=.135)
        cover.surface_render_method = 'BLENDED'
        clear = [[(side*x, y+dy-.006, z+r*h) for dy,h in
                  [(-.010,-1.06),(-.033,-.82),(-.041,.08),(-.035,.82),(-.009,1.06)]]
                 for x,y,z,r in lamps]
        # Single curved lens surface. The housing provides the rear face.
        optic = add_loft(f"Optic_{side}", clear, mat=cover, parent=root, uv=None,
                         cap_bottom=False, cap_top=False)
        lens = bmesh.new()
        lens.from_mesh(optic.data)
        back = [face for face in lens.faces if all(v.index % 5 in (0,4) for v in face.verts)]
        bmesh.ops.delete(lens, geom=back, context='FACES')
        if sum(face.normal.y for face in lens.faces) > 0:
            bmesh.ops.reverse_faces(lens, faces=list(lens.faces))
        lens.to_mesh(optic.data)
        lens.free()
        add_tube(f"DRL_{side}", [(side*x,y-.023,z+r*.55) for x,y,z,r in lamps],
                 .0048, segments=6, mat=head_led, parent=root)
        add_tube("Reflector", [(side*x,y-.021,z-r*.58) for x,y,z,r in lamps],
                 .003, segments=6, mat=chrome, parent=root)
        for x,y,z in [(.501,-2.268,.624),(.584,-2.256,.633),(.666,-2.242,.646)]:
            for name, radius, offset, material in [("Bezel", .030,.0,chrome), ("Baffle",.024,.002,trim),
                                                  ("Emitter",.013,.004,head_led)]:
                add_cyl(name, radius, .014, segments=16, loc=(side*x,y-offset,z),
                        rot=(math.pi/2,0,0), mat=material, parent=root, uv=None)
        for i in range(4):
            add_box("Marker", (.008,.025,.028-i*.003), loc=(side*(.719+.015*i),-2.224+.008*i,.661+.004*i),
                    rot=(0,.29*side,.42*side), mat=chrome, parent=root, uv=None)
        for i in range(3):
            add_box(f"Intake_{side}_{i}",(0.147,0.042,0.019),loc=(side*0.627,-2.24,0.386+i*0.045),
                    rot=(0,0,side*0.18),mat=trim,bevel=0.006,parent=root,uv=None)
    add_box("TailHousing", (1.50, 0.08, 0.13), loc=(0, 2.205, 0.77), mat=trim, bevel=0.02, parent=root, uv=None)
    add_box("TailLightBar", (1.44, 0.06, 0.07), loc=(0, 2.23, 0.77), mat=tail_led, bevel=0.015, parent=root, uv=None)

    for sx in (-0.86, 0.86):
        for sy in (-1.36, 1.34):
            coupe_wheel(root, sx, sy, tire, rim, caliper, trim)

    # Unwrap the untextured trim together without disturbing the authored tire, plate and grille UVs.
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and not obj.data.uv_layers:
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(54), island_margin=.002)
    bpy.ops.object.mode_set(mode="OBJECT")
    info = export_glb(os.path.join(OUT_DIR, "car.glb"))
    info["id"] = "car"
    return info


def build_van():
    """Modern courier delivery van (4.7 m long, forward -Y)."""
    reset_scene()
    paint = make_mat("body_paint", 0xf2c230, roughness=0.28, metallic=0.28)
    stripe = make_mat("courier_stripe", 0x1b4c7a, roughness=0.32, metallic=0.22)
    trim = make_mat("van_trim", 0x20242a, roughness=0.60, metallic=0.18)
    chrome = make_mat("van_chrome", 0xdde3ea, roughness=0.18, metallic=0.90)
    glass = make_mat("van_glass", 0x152332, roughness=0.08, metallic=0.65)
    tire = make_mat("tire_rubber", 0x16181c, roughness=0.88)
    rim = make_mat("van_rim", 0xcbd2da, roughness=0.24, metallic=0.80)
    caliper = make_mat("van_caliper", 0x4b535e, roughness=0.4, metallic=0.65)
    grille = mat_grille_mesh("van_grille_tex")
    hazard = mat_hazard_stripe("van_hazard_tex")
    plate = mat_license_plate("plate_van")
    head_led = make_mat("emit_headlight", 0xfff6dc, roughness=0.14, emission=0xfff0c4, emission_strength=2.8)
    tail_led = make_mat("emit_taillight", 0xcc1818, roughness=0.18, emission=0xff2222, emission_strength=2.2)

    root = make_empty("CourierVan")
    sections = [
        (-2.34, 0.82, 0.34, 0.96),
        (-2.10, 0.92, 0.30, 1.18),
        (-1.42, 0.93, 0.30, 1.98),
        (-0.85, 0.94, 0.30, 2.13),
        (1.95,  0.94, 0.30, 2.13),
        (2.34,  0.90, 0.34, 2.05),
    ]
    rings = []
    for y, hw, z0, z1 in sections:
        rings.append([
            (-hw * 0.92, y, z0),
            (hw * 0.92, y, z0),
            (hw, y, z0 + 0.35),
            (hw, y, z1 - 0.16),
            (hw * 0.86, y, z1),
            (-hw * 0.86, y, z1),
            (-hw, y, z1 - 0.16),
            (-hw, y, z0 + 0.35),
        ])
    add_loft("VanBody", rings, mat=paint, smooth=True, parent=root, uv=None)

    add_box("Windshield", (1.60, 0.08, 0.80), loc=(0, -1.78, 1.56), rot=(math.radians(38), 0, 0), mat=glass, bevel=0.02, parent=root, uv=None)
    for sx in (-1, 1):
        add_box(f"SideWin_{sx}", (0.05, 0.94, 0.64), loc=(sx * 0.935, -1.16, 1.56), mat=glass, parent=root, uv=None)
        add_box(f"Stripe_{sx}", (0.04, 2.78, 0.44), loc=(sx * 0.94, 0.68, 1.15), mat=stripe, parent=root, uv=None)
        add_box(f"SlideRail_{sx}", (0.035, 1.85, 0.045), loc=(sx * 0.945, 0.85, 1.46), mat=trim, parent=root, uv=None)
        add_box(f"DoorHandle_{sx}", (0.05, 0.16, 0.05), loc=(sx * 0.955, -0.78, 1.12), mat=trim, bevel=0.01, parent=root, uv=None)
        add_box(f"Mirror_{sx}", (0.18, 0.13, 0.26), loc=(sx * 1.03, -1.48, 1.38), mat=trim, bevel=0.025, parent=root, uv=None)
        add_box(f"SideHazard_{sx}", (0.03, 2.60, 0.09), loc=(sx * 0.945, 0.72, 0.56), mat=hazard, parent=root, uv_scale=(0.5, 1.0))

    add_box("RearSeam", (0.03, 0.04, 1.58), loc=(0, 2.34, 1.24), mat=trim, parent=root, uv=None)
    for sx in (-0.42, 0.42):
        add_box(f"RearWin_{int(sx*10)}", (0.64, 0.04, 0.48), loc=(sx, 2.33, 1.68), mat=glass, bevel=0.01, parent=root, uv=None)
    add_box("RearHazard", (1.64, 0.03, 0.10), loc=(0, 2.345, 0.60), mat=hazard, parent=root, uv_scale=(0.6, 1.0))
    add_box("HighBrake", (0.36, 0.05, 0.07), loc=(0, 2.32, 2.02), mat=tail_led, parent=root, uv=None)

    for sx in (-0.68, 0.68):
        add_box(f"RackRail_{int(sx*10)}", (0.06, 2.60, 0.08), loc=(sx, 0.58, 2.22), mat=chrome, bevel=0.01, parent=root, uv=None)
    for ry in (-0.52, 0.58, 1.68):
        add_box(f"RackBar_{int(ry*10)}", (1.42, 0.06, 0.05), loc=(0, ry, 2.24), mat=chrome, parent=root, uv=None)

    add_box("FrontBumper", (1.86, 0.24, 0.28), loc=(0, -2.28, 0.44), mat=trim, bevel=0.04, parent=root, uv=None)
    add_box("RearBumper", (1.86, 0.20, 0.24), loc=(0, 2.31, 0.42), mat=trim, bevel=0.04, parent=root, uv=None)
    add_box("Grille", (1.16, 0.08, 0.30), loc=(0, -2.33, 0.78), mat=grille, bevel=0.015, parent=root, uv_scale=(1.2, 1.2))
    add_cyl("Emblem", 0.08, 0.04, segments=14, loc=(0, -2.37, 0.80), rot=(math.pi / 2, 0, 0), mat=chrome, parent=root, uv=None)
    add_box("PlateFront", (0.44, 0.02, 0.14), loc=(0, -2.40, 0.44), mat=plate, parent=root, uv_scale=(2.2, 7.0))
    add_box("PlateRear", (0.44, 0.02, 0.14), loc=(0, 2.36, 0.86), mat=plate, parent=root, uv_scale=(2.2, 7.0))
    for sx in (-0.68, 0.68):
        add_box(f"Head_{int(sx*10)}", (0.32, 0.08, 0.19), loc=(sx, -2.30, 0.84), mat=head_led, bevel=0.02, parent=root, uv=None)
        add_box(f"Fog_{int(sx*10)}", (0.16, 0.06, 0.09), loc=(sx * 1.02, -2.36, 0.46), mat=head_led, parent=root, uv=None)
        add_box(f"Tail_{int(sx*10)}", (0.19, 0.08, 0.50), loc=(sx * 1.12, 2.33, 0.98), mat=tail_led, bevel=0.02, parent=root, uv=None)
    for sx in (-0.87, 0.87):
        for sy in (-1.45, 1.45):
            add_wheel(f"Wheel_{int(sx*10)}_{int(sy*10)}", 0.34, 0.25, tire, rim, loc=(sx, sy, 0.34), segs=22, spokes=5, caliper_mat=caliper, parent=root)

    info = export_glb(os.path.join(OUT_DIR, "van.glb"))
    info["id"] = "van"
    return info


def build_ebike():
    """Modern urban electric scooter / food delivery e-bike (1.8 m long, forward -Y)."""
    reset_scene()
    paint = make_mat("body_paint", 0x195986, roughness=0.22, metallic=0.38)
    dark = make_mat("scooter_dark", 0x1d2127, roughness=0.58, metallic=0.15)
    seat_mat = make_mat("seat_leather", 0x22252b, roughness=0.68)
    metal = make_mat("chrome_metal", 0xd8dfe6, roughness=0.18, metallic=0.88)
    caliper = make_mat("ebike_caliper", 0xd82a20, roughness=0.3, metallic=0.45)
    tire = make_mat("tire_rubber", 0x16181c, roughness=0.88)
    rubber = make_mat("ebike_grip_rubber", 0x10151a, roughness=0.72)
    frame_black = make_mat("ebike_frame_powdercoat", 0x242a31, roughness=0.43, metallic=0.42)
    signal_amber = make_mat("ebike_turn_signal", 0xff9b25, roughness=0.24, emission=0xff7a12, emission_strength=0.85)
    box_yellow = make_mat("delivery_box", 0xf6c21c, roughness=0.32, metallic=0.06)
    hazard = mat_hazard_stripe("ebike_hazard_tex")
    dash_lcd = make_mat("emit_dash", 0x4de6ff, roughness=0.15, emission=0x2cc8ff, emission_strength=1.4)
    head_led = make_mat("emit_headlight", 0xfff6dc, roughness=0.12, emission=0xffeec2, emission_strength=3.0)
    tail_led = make_mat("emit_taillight", 0xcc1818, roughness=0.18, emission=0xff2222, emission_strength=2.4)

    root = make_empty("EBike")
    add_wheel("WheelFront", 0.26, 0.11, tire, metal, loc=(0, -0.58, 0.26), segs=20, spokes=5, caliper_mat=caliper, parent=root)
    add_wheel("WheelRear",  0.26, 0.12, tire, metal, loc=(0,  0.58, 0.26), segs=20, spokes=5, caliper_mat=caliper, parent=root)

    add_box("Footboard", (0.36, 0.72, 0.14), loc=(0, 0.0, 0.30), mat=dark, bevel=0.03, parent=root, uv=None)
    add_box("SideSkirt", (0.39, 0.68, 0.10), loc=(0, 0.0, 0.32), mat=paint, bevel=0.025, parent=root, uv=None)
    shield = []
    for z, width, mid, depth in [(0.32,0.134,-0.38,0.055),(0.42,0.18,-0.402,0.076),
                                (0.57,0.193,-0.433,0.087),(0.74,0.204,-0.451,0.086),
                                (0.87,0.192,-0.46,0.083),(0.941,0.155,-0.462,0.066),
                                (0.986,0.116,-0.456,0.052)]:
        shield.append([(width*math.cos(a), mid+depth*math.sin(a), z)
                       for a in (math.tau*i/24 for i in range(24))])
    add_loft("FrontShield", shield, mat=paint, parent=root, uv=None)
    for sx in (-1,1):
        add_tube(f"ShieldTrim_{sx}", [ring[14 if sx < 0 else 22] for ring in shield],
                 0.006, segments=6, mat=frame_black, parent=root)
        add_tube(f"Frame_{sx}", [(sx*0.11,-0.43,0.47),(sx*0.136,-0.32,0.337),
                                (sx*0.136,0.09,0.337),(sx*0.13,0.22,0.719),
                                (sx*0.14,0.58,0.722)], 0.024, segments=8, mat=frame_black, parent=root)
        for i in range(6):
            add_box(f"FootGrip_{sx}_{i}", (0.118,0.014,0.006), loc=(sx*0.105,-0.27+0.051*i,0.369),
                    mat=rubber, parent=root, uv=None)
    guard = []
    for i in range(17):
        a = 0.44 + i*2.12/16
        guard.append([(x, -0.58+r*math.cos(a), 0.26+r*math.sin(a)) for x,r in
                      [(-0.08,0.272),(-0.08,0.286),(-0.058,0.302),(0,0.309),
                       (0.058,0.302),(0.08,0.286),(0.08,0.272),(0,0.289)]])
    add_loft("FrontFender", guard, mat=paint, parent=root, uv=None)

    for sx in (-0.09, 0.09):
        add_tube(f"Fork_{int(sx*100)}", [(sx, -0.58, 0.26), (sx, -0.46, 0.96)], 0.023, segments=8, mat=metal, parent=root)
        add_tube(f"RearShock_{int(sx*100)}", [(sx * 1.4, 0.56, 0.28), (sx * 1.3, 0.44, 0.60)], 0.020, segments=8, mat=metal, parent=root)
        add_tube(f"MirrorStem_{int(sx*100)}", [(sx * 2.1, -0.44, 1.01), (sx * 2.7, -0.46, 1.15)], 0.008, segments=6, mat=dark, parent=root)
        add_box(f"MirrorHead_{int(sx*100)}", (0.11, 0.03, 0.065), loc=(sx * 2.8, -0.46, 1.16), mat=dark, bevel=0.012, parent=root, uv=None)
    add_tube("Handlebar", [(-0.32, -0.41, 1.00), (-0.12, -0.46, 0.99), (0.12, -0.46, 0.99), (0.32, -0.41, 1.00)], 0.018, segments=8, mat=dark, parent=root)
    add_box("Dash", (0.18, 0.10, 0.06), loc=(0, -0.47, 1.02), mat=dark, bevel=0.015, parent=root, uv=None)
    add_box("DashLCD", (0.13, 0.06, 0.015), loc=(0, -0.46, 1.055), rot=(math.radians(-20), 0, 0), mat=dash_lcd, parent=root, uv=None)

    add_cyl("HeadlampRing", 0.092, 0.09, segments=16, loc=(0, -0.54, 0.88), rot=(math.pi / 2, 0, 0), mat=metal, parent=root, uv=None)
    add_cyl("Headlamp", 0.076, 0.095, segments=16, loc=(0, -0.555, 0.88), rot=(math.pi / 2, 0, 0), mat=head_led, parent=root, uv=None)

    rear = []
    for y,width,base,top in [(0.09,0.10,0.41,0.58),(0.179,0.156,0.386,0.75),
                             (0.30,0.175,0.413,0.775),(0.48,0.18,0.539,0.781),
                             (0.63,0.167,0.557,0.774),(0.746,0.142,0.611,0.727)]:
        rear.append([(width*math.copysign(abs(math.cos(a))**0.58,math.cos(a)),y,
                      (base+top)/2+(top-base)/2*math.copysign(abs(math.sin(a))**0.58,math.sin(a)))
                     for a in (math.tau*i/20 for i in range(20))])
    add_loft("RearBody", rear, mat=paint, parent=root, uv=None)
    add_box("SeatPan", (0.23, 0.40, 0.075), loc=(0, 0.31, 0.78),
            mat=frame_black, bevel=0.018, parent=root, uv=None)
    saddle_rings = []
    for y, half_width, bottom, crown in ((0.05, 0.11, 0.805, 0.864), (0.19, 0.15, 0.792, 0.898),
                                         (0.40, 0.145, 0.795, 0.904), (0.58, 0.10, 0.812, 0.866)):
        saddle_rings.append([
            (-half_width * 0.68, y, bottom), (-half_width, y, bottom + 0.026),
            (-half_width, y, crown - 0.025), (-half_width * 0.72, y, crown),
            (half_width * 0.72, y, crown), (half_width, y, crown - 0.025),
            (half_width, y, bottom + 0.026), (half_width * 0.68, y, bottom),
        ])
    add_loft("SculptedSeat", saddle_rings, mat=seat_mat, smooth=True, parent=root, uv="box", uv_scale=(0.20, 0.18))
    add_tube("SeatPerimeterSeam", [(-0.085, 0.15, 0.892), (-0.132, 0.26, 0.892), (-0.125, 0.43, 0.894),
                                    (-0.078, 0.53, 0.864), (0.0, 0.56, 0.852), (0.078, 0.53, 0.864),
                                    (0.125, 0.43, 0.894), (0.132, 0.26, 0.892), (0.085, 0.15, 0.892)],
             radius=0.0045, segments=6, mat=frame_black, parent=root)

    # Molded battery side covers, ribbed cooling slots, and an under-seat kick brace.
    for sx in (-1, 1):
        # Keep the step-through floor clear ahead of the seat.
        profile = [(0.055, 0.36), (0.10, 0.61), (0.17, 0.755),
                   (0.37, 0.755), (0.49, 0.60), (0.40, 0.36)]
        rings = [[(sx * x, y, z) for y, z in profile] for x in (0.155, 0.19)]
        add_loft(f"BatterySideFairing_{sx}", rings, mat=paint, smooth=False, parent=root, uv=None)
        for slot in range(3):
            y = 0.16 + slot * 0.075
            add_tube(f"BatteryVent_{sx}_{slot}", [(sx * 0.19, y, 0.585), (sx * 0.19, y + 0.055, 0.565)],
                     radius=0.012, segments=5, mat=frame_black, parent=root)
        add_box(f"BatteryLowerRail_{sx}", (0.055, 0.58, 0.038), loc=(sx * 0.17, 0.05, 0.335),
                mat=frame_black, bevel=0.012, parent=root, uv=None)

    # Cable guides and brake levers stay inside the front wheel envelope.
    for sx in (-1, 1):
        add_cyl(f"HandleGrip_{sx}", 0.028, 0.17, segments=16, loc=(sx * 0.228, -0.433, 0.9954),
                rot=(0, math.pi / 2, 0), mat=rubber, parent=root, uv=None)
        add_tube(f"BrakeLever_{sx}", [(sx * 0.18, -0.42, 1.00), (sx * 0.17, -0.46, 0.96),
                                       (sx * 0.15, -0.51, 0.94)], radius=0.008, segments=6, mat=metal, parent=root)
        add_tube(f"BrakeHose_{sx}", [(sx * 0.27, -0.44, 1.00), (sx * 0.28, -0.36, 0.98),
                                      (sx * 0.20, -0.39, 0.89), (sx * 0.10, -0.49, 0.70)],
                 radius=0.006, segments=5, mat=rubber, parent=root)
        add_tube(f"FrontSignalStem_{sx}", [(sx * 0.16, -0.47, 0.78), (sx * 0.24, -0.505, 0.78)],
                 radius=0.017, segments=8, mat=frame_black, parent=root)
        add_box(f"FrontIndicator_{sx}", (0.10, 0.045, 0.06), loc=(sx * 0.255, -0.515, 0.78),
                mat=signal_amber, bevel=0.012, parent=root, uv=None)

    # Rear rack, passenger grab rail and amber rear indicators.
    for sx in (-1, 1):
        add_tube(f"CargoRackRail_{sx}", [(sx * 0.15, 0.33, 0.91), (sx * 0.19, 0.54, 0.91),
                                          (sx * 0.19, 0.83, 0.91), (sx * 0.13, 0.98, 0.91)],
                 radius=0.018, segments=8, mat=metal, parent=root)
        add_tube(f"RearSignalStem_{sx}", [(sx * 0.12, 0.72, 0.69), (sx * 0.17, 0.76, 0.69)],
                 radius=0.015, segments=8, mat=frame_black, parent=root)
        add_box(f"RearIndicator_{sx}", (0.09, 0.055, 0.055), loc=(sx * 0.18, 0.77, 0.69),
                mat=signal_amber, bevel=0.01, parent=root, uv=None)
        add_tube(f"RackStay_{sx}", [(sx * 0.15, 0.51, 0.71), (sx * 0.19, 0.78, 0.91)],
                 radius=0.014, segments=6, mat=metal, parent=root)
    add_box("TailLight", (0.20, 0.05, 0.07), loc=(0, 0.75, 0.68), mat=tail_led, bevel=0.01, parent=root, uv=None)
    add_box("RearFender", (0.16, 0.22, 0.18), loc=(0, 0.76, 0.48), rot=(math.radians(-25), 0, 0), mat=dark, parent=root, uv=None)

    dbox = make_empty("DeliveryBox", loc=(0, 0.76, 1.125), parent=root)
    add_box("BoxMain", (0.44, 0.42, 0.40), loc=(0, 0, 0), mat=box_yellow, bevel=0.032, parent=dbox, uv=None)
    add_box("BoxLid", (0.46, 0.44, 0.06), loc=(0, 0, 0.21), mat=dark, bevel=0.015, parent=dbox, uv=None)
    add_box("BoxFrontLatch", (0.075, 0.035, 0.095), loc=(0, -0.232, 0.08), mat=metal, bevel=0.012, parent=dbox, uv=None)
    add_box("BoxRearHinge", (0.30, 0.025, 0.055), loc=(0, 0.225, 0.16), mat=metal, bevel=0.006, parent=dbox, uv=None)
    for sx in (-1, 1):
        for y in (-0.17, 0.17):
            add_box(f"BoxCornerBumper_{sx}_{y}", (0.036, 0.08, 0.36), loc=(sx * 0.216, y, 0),
                    mat=frame_black, bevel=0.012, parent=dbox, uv=None)
        add_tube(f"BoxTieDown_{sx}", [(sx * 0.19, -0.17, 0.16), (sx * 0.19, -0.17, 0.25),
                                       (sx * 0.19, 0.15, 0.25), (sx * 0.19, 0.15, 0.16)],
                 radius=0.012, segments=6, mat=dark, parent=dbox)
    add_box("BoxReflectRear", (0.38, 0.02, 0.065), loc=(0, 0.215, 0.05), mat=hazard, parent=dbox, uv_scale=(1.2, 1.0))
    for sx in (-1, 1):
        add_box(f"BoxReflectSide_{sx}", (0.02, 0.34, 0.065), loc=(sx * 0.225, 0, 0.05), mat=hazard, parent=dbox, uv_scale=(1.2, 1.0))

    info = export_glb(os.path.join(OUT_DIR, "ebike.glb"))
    info["id"] = "ebike"
    return info


def build_bicycle():
    """Modern urban / coastal road bicycle (1.75 m long, forward -Y)."""
    reset_scene()
    paint = make_mat("body_paint", 0x12c4a4, roughness=0.22, metallic=0.50)
    dark = make_mat("bike_dark", 0x1c2026, roughness=0.62, metallic=0.15)
    metal = make_mat("bike_metal", 0xdbe2e8, roughness=0.18, metallic=0.90)
    tire = make_mat("tire_rubber", 0x16181c, roughness=0.88)
    head_led = make_mat("emit_headlight", 0xfff5d6, roughness=0.14, emission=0xffeec2, emission_strength=2.4)
    tail_ref = make_mat("emit_taillight", 0xd21818, roughness=0.18, emission=0xff2222, emission_strength=1.8)

    root = make_empty("Bicycle")
    add_wheel("WheelFront", 0.33, 0.055, tire, metal, loc=(0, -0.56, 0.33), segs=22, spokes=6, parent=root)
    add_wheel("WheelRear",  0.33, 0.055, tire, metal, loc=(0,  0.56, 0.33), segs=22, spokes=6, parent=root)

    bb = (0.0, 0.10, 0.31)
    seat_top = (0.0, 0.24, 0.80)
    head_top = (0.0, -0.40, 0.84)
    head_bot = (0.0, -0.44, 0.68)
    rear_hub = (0.0, 0.56, 0.33)
    front_hub = (0.0, -0.56, 0.33)

    add_tube("TopTube", [seat_top, head_top], 0.019, segments=8, mat=paint, parent=root)
    add_tube("DownTube", [bb, head_bot], 0.023, segments=8, mat=paint, parent=root)
    add_tube("SeatTube", [bb, seat_top], 0.020, segments=8, mat=paint, parent=root)
    add_tube("HeadTube", [head_bot, head_top], 0.023, segments=8, mat=paint, parent=root)
    for sx in (-0.055, 0.055):
        add_tube(f"ChainStay_{int(sx*100)}", [(sx * 0.4, bb[1], bb[2]), (sx, rear_hub[1], rear_hub[2])], 0.013, segments=6, mat=paint, parent=root)
        add_tube(f"SeatStay_{int(sx*100)}", [(sx * 0.4, seat_top[1], seat_top[2] - 0.04), (sx, rear_hub[1], rear_hub[2])], 0.012, segments=6, mat=paint, parent=root)
        add_tube(f"FrontFork_{int(sx*100)}", [(sx * 0.5, head_bot[1], head_bot[2]), (sx, front_hub[1], front_hub[2])], 0.014, segments=6, mat=paint, parent=root)

    add_tube("Stem", [head_top, (0.0, -0.44, 1.00)], 0.016, segments=8, mat=metal, parent=root)
    add_tube("Handlebar", [(-0.28, -0.40, 1.02), (-0.12, -0.44, 1.01), (0.12, -0.44, 1.01), (0.28, -0.40, 1.02)], 0.014, segments=8, mat=metal, parent=root)
    for sx in (-1, 1):
        add_tube(f"Grip_{sx}", [(sx * 0.19, -0.42, 1.015), (sx * 0.29, -0.395, 1.022)], 0.019, segments=8, mat=dark, parent=root)
    add_tube("SeatPost", [seat_top, (0.0, 0.27, 0.96)], 0.014, segments=8, mat=metal, parent=root)
    add_box("Saddle", (0.15, 0.27, 0.058), loc=(0, 0.27, 0.99), mat=dark, bevel=0.022, parent=root, uv=None)
    add_cyl("Chainring", 0.098, 0.02, segments=16, loc=(0.045, bb[1], bb[2]), rot=(0, math.pi / 2, 0), mat=metal, parent=root, uv=None)
    add_tube("CrankL", [(-0.04, bb[1], bb[2]), (-0.08, bb[1] + 0.02, bb[2] - 0.14)], 0.010, segments=6, mat=metal, parent=root)
    add_tube("CrankR", [(0.05, bb[1], bb[2]), (0.09, bb[1] - 0.02, bb[2] + 0.14)], 0.010, segments=6, mat=metal, parent=root)
    add_box("PedalL", (0.09, 0.07, 0.022), loc=(-0.11, bb[1] + 0.02, bb[2] - 0.14), mat=dark, parent=root, uv=None)
    add_box("PedalR", (0.09, 0.07, 0.022), loc=(0.12, bb[1] - 0.02, bb[2] + 0.14), mat=dark, parent=root, uv=None)
    add_box("FrontBasket", (0.31, 0.22, 0.18), loc=(0, -0.58, 0.86), mat=dark, bevel=0.016, parent=root, uv=None)
    add_box("BasketRim", (0.33, 0.24, 0.024), loc=(0, -0.58, 0.95), mat=metal, parent=root, uv=None)
    add_cyl("FrontLight", 0.034, 0.045, segments=12, loc=(0, -0.695, 0.86), rot=(math.pi / 2, 0, 0), mat=head_led, parent=root, uv=None)
    add_box("TailReflector", (0.05, 0.03, 0.06), loc=(0, 0.34, 0.90), mat=tail_ref, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "bicycle.glb"))
    info["id"] = "bicycle"
    return info


def build_ferry():
    """Xiamen-Gulangyu double-deck passenger ferry (38 m long, forward -Y, main deck at Z=1.85)."""
    reset_scene()
    hull_blue = make_mat("ferry_blue", 0x155194, roughness=0.30, metallic=0.20)
    waterline = make_mat("waterline_red", 0xa22820, roughness=0.42)
    fender_blk = make_mat("rubber_fender", 0x1a1c20, roughness=0.86)
    super_white = make_mat("ferry_white", 0xf4f7fa, roughness=0.32, metallic=0.10)
    deck_grey = make_mat("deck_nonslip", 0x76808a, roughness=0.82)
    deck_wood = mat_wood_deck("ferry_upper_wood", wood_hex=0xa87a4e, groove_hex=0x5a3e24, planks=12, seed=701)
    win_tex = mat_ferry_windows("emit_night_ferry_win")
    bridge_glass = make_mat("bridge_dark_glass", 0x0f1f30, roughness=0.06, metallic=0.72)
    funnel_red = make_mat("funnel_red", 0xc8352a, roughness=0.34)
    ring_orange = make_mat("lifering_orange", 0xff621a, roughness=0.38)
    nav_red = make_mat("emit_nav_red", 0xff2a2a, roughness=0.15, emission=0xff2020, emission_strength=3.0)
    nav_green = make_mat("emit_nav_green", 0x22ff66, roughness=0.15, emission=0x22ff66, emission_strength=3.0)

    root = make_empty("XiamenFerry")
    hull_sec = [
        (-20.0, 0.14, 0.10, 2.08),
        (-16.5, 2.45, -0.95, 1.98),
        (-11.0, 4.35, -1.10, 1.88),
        (0.0,   4.60, -1.10, 1.85),
        (13.0,  4.45, -1.05, 1.85),
        (17.0,  3.85, -0.60, 1.85),
    ]
    rings = []
    for y, hw, z0, z1 in hull_sec:
        rings.append([
            (-hw * 0.65, y, z0),
            (hw * 0.65, y, z0),
            (hw, y, 0.55),
            (hw * 1.03, y, z1),
            (-hw * 1.03, y, z1),
            (-hw, y, 0.55),
        ])
    add_loft("Hull", rings, mat=hull_blue, smooth=True, parent=root, uv=None)
    add_box("Waterline", (9.24, 26.5, 0.38), loc=(0, 1.0, 0.05), mat=waterline, parent=root, uv=None)
    add_box("RubRail", (9.42, 26.0, 0.22), loc=(0, 1.5, 1.78), mat=fender_blk, bevel=0.04, parent=root, uv=None)
    add_box("MainDeck", (8.8, 30.0, 0.12), loc=(0, 0.5, 1.84), mat=deck_grey, parent=root, uv=None)
    for sx in (-1.4, 1.4):
        add_cyl(f"Bollard_{int(sx*10)}", 0.16, 0.45, segments=10, loc=(sx, -15.2, 2.10), mat=fender_blk, parent=root, uv=None)

    add_box("LowerCabin", (7.6, 21.0, 2.55), loc=(0, 2.2, 3.16), mat=super_white, bevel=0.18, parent=root, uv=None)
    add_box("LowerWin", (7.74, 19.6, 1.15), loc=(0, 2.2, 3.35), mat=win_tex, parent=root, uv_scale=(0.06, 0.85))
    add_box("UpperDeck", (8.3, 24.4, 0.20), loc=(0, 2.0, 4.52), mat=super_white, bevel=0.06, parent=root, uv=None)
    add_box("UpperWoodPromenade", (7.9, 23.4, 0.06), loc=(0, 2.0, 4.64), mat=deck_wood, parent=root, uv_scale=(0.14, 0.14))
    add_box("UpperCabin", (6.2, 13.5, 2.25), loc=(0, 3.0, 5.75), mat=super_white, bevel=0.16, parent=root, uv=None)
    add_box("UpperWin", (6.34, 12.2, 1.00), loc=(0, 3.0, 5.92), mat=win_tex, parent=root, uv_scale=(0.08, 0.95))
    add_box("UpperRoof", (6.9, 15.2, 0.18), loc=(0, 3.0, 6.92), mat=super_white, bevel=0.06, parent=root, uv=None)
    for bx in (-2.4, 2.4):
        for by in (11.2, 12.6):
            add_box(f"Bench_{int(bx)}_{int(by)}", (1.8, 0.48, 0.42), loc=(bx, by, 4.88), mat=deck_wood, bevel=0.02, parent=root, uv_scale=(0.5, 0.5))

    add_box("Bridge", (5.8, 4.8, 2.25), loc=(0, -5.6, 5.75), mat=super_white, bevel=0.14, parent=root, uv=None)
    add_box("BridgeWings", (8.2, 1.8, 0.95), loc=(0, -6.2, 5.18), mat=super_white, bevel=0.06, parent=root, uv=None)
    add_box("BridgeWinFront", (5.6, 0.12, 0.95), loc=(0, -8.02, 6.00), rot=(math.radians(-12), 0, 0), mat=bridge_glass, parent=root, uv=None)
    add_box("BridgeWinSide", (5.92, 3.8, 0.92), loc=(0, -5.8, 6.00), mat=bridge_glass, parent=root, uv=None)
    add_box("BridgeRoof", (6.4, 5.5, 0.18), loc=(0, -5.6, 6.95), mat=super_white, bevel=0.05, parent=root, uv=None)
    add_sphere("NavPort", 0.18, u_segs=8, v_segs=6, loc=(-4.05, -6.4, 5.85), mat=nav_red, parent=root, uv=None)
    add_sphere("NavStbd", 0.18, u_segs=8, v_segs=6, loc=(4.05, -6.4, 5.85), mat=nav_green, parent=root, uv=None)

    add_cyl("Mast", 0.14, 3.8, segments=10, loc=(0, -5.4, 8.85), mat=super_white, r_top=0.08, parent=root, uv=None)
    add_box("RadarBar", (2.6, 0.22, 0.16), loc=(0, -5.4, 10.35), mat=super_white, bevel=0.03, parent=root, uv=None)
    add_cyl("Funnel", 0.80, 2.6, segments=16, loc=(0, 6.5, 8.20), rot=(math.radians(10), 0, 0), mat=funnel_red, r_top=0.62, parent=root, uv=None)
    add_cyl("FunnelBand", 0.74, 0.45, segments=16, loc=(0, 6.66, 8.88), rot=(math.radians(10), 0, 0), mat=super_white, parent=root, uv=None)
    for sx in (-2.6, 2.6):
        add_box(f"LifeRaft_{int(sx)}", (0.75, 1.8, 0.65), loc=(sx, 5.5, 7.32), mat=super_white, bevel=0.14, parent=root, uv=None)

    for sx in (-4.4, 4.4):
        add_box(f"RailMain_{int(sx)}", (0.07, 30.0, 0.08), loc=(sx, 0.5, 2.82), mat=super_white, parent=root, uv=None)
        add_box(f"RailUpper_{int(sx)}", (0.06, 23.0, 0.07), loc=(sx * 0.90, 2.0, 5.55), mat=super_white, parent=root, uv=None)
        for ry in (-6.0, 2.0, 10.0):
            add_cyl(f"LifeRing_{int(sx)}_{int(ry)}", 0.36, 0.12, segments=14, loc=(sx * 0.92, ry, 2.45), rot=(0, math.pi / 2, 0), mat=ring_orange, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "ferry.glb"))
    info["id"] = "ferry"
    return info


def build_airliner():
    """Modern twin-engine narrow-body jetliner (42 m long, forward -Y, wheels at Z=0)."""
    reset_scene()
    fus_livery = mat_airliner_fuselage("emit_night_plane_fus")
    fus_white = make_mat("plane_white", 0xf4f7fb, roughness=0.20, metallic=0.24)
    belly_grey = make_mat("plane_grey", 0x9aa4b0, roughness=0.30, metallic=0.48)
    livery_blue = make_mat("xiamen_blue", 0x135ca8, roughness=0.22, metallic=0.32)
    livery_gold = make_mat("xiamen_gold", 0xf2a93b, roughness=0.24, metallic=0.35)
    wing_metal = make_mat("wing_alu", 0xcfd7e0, roughness=0.24, metallic=0.58)
    chrome_lip = make_mat("intake_chrome", 0xe6ecf2, roughness=0.10, metallic=0.95)
    engine_dark = make_mat("engine_intake", 0x1a1f26, roughness=0.42, metallic=0.72)
    cockpit = make_mat("cockpit_glass", 0x0e1824, roughness=0.06, metallic=0.78)
    tire = make_mat("gear_tire", 0x16181c, roughness=0.88)
    beacon = make_mat("emit_beacon", 0xff2828, roughness=0.18, emission=0xff2020, emission_strength=3.2)
    nav_green = make_mat("emit_nav_green", 0x22ff66, roughness=0.15, emission=0x22ff66, emission_strength=3.0)

    root = make_empty("Airliner")
    f_prof = [
        (-20.5, 0.08, 3.25),
        (-19.4, 0.88, 3.35),
        (-17.6, 1.55, 3.50),
        (-15.0, 1.98, 3.60),
        (11.5,  1.98, 3.60),
        (16.5,  1.52, 3.90),
        (20.5,  0.72, 4.25),
        (22.5,  0.14, 4.42),
    ]
    n_seg = 20
    f_rings = []
    for y, rad, zc in f_prof:
        ring = []
        for s in range(n_seg):
            a = 2.0 * math.pi * s / n_seg
            ring.append((math.cos(a) * rad, y, zc + math.sin(a) * rad * 1.04))
        f_rings.append(ring)
    fus_obj = add_loft("Fuselage", f_rings, mat=fus_livery, smooth=True, parent=root, uv=None)
    me = fus_obj.data
    uv_layer = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uv_layer.data[li].uv = ((v.y + 20.5) / 43.0, (v.z - 1.52) / 4.20)

    for idx, (cx, cy, cz, rz) in enumerate([
        (-0.46, -17.55, 4.18,  0.22),
        ( 0.46, -17.55, 4.18, -0.22),
        (-1.12, -17.05, 4.12,  0.72),
        ( 1.12, -17.05, 4.12, -0.72),
    ]):
        add_box(f"CockpitPane_{idx}", (0.76, 0.10, 0.48), loc=(cx, cy, cz), rot=(math.radians(24), 0, rz), mat=cockpit, bevel=0.02, parent=root, uv=None)

    for sx in (-1, 1):
        w_sec = [
            (sx * 1.6,  -3.2,  3.2,  2.70, 0.64),
            (sx * 6.5,  -0.5,  3.8,  2.95, 0.45),
            (sx * 14.5,  4.2,  6.7,  3.35, 0.28),
            (sx * 18.2,  6.8,  8.6,  3.55, 0.18),
            (sx * 19.3,  8.0,  9.4,  5.45, 0.14),
        ]
        w_rings = []
        for x, y_le, y_te, zc, th in w_sec:
            ym = (y_le + y_te) * 0.5
            w_rings.append([
                (x, y_le, zc),
                (x, ym, zc + th * 0.55),
                (x, y_te, zc),
                (x, ym, zc - th * 0.45),
            ])
        add_loft(f"Wing_{sx}", w_rings, mat=wing_metal, smooth=True, parent=root, uv=None)
        add_sphere(f"WingNav_{sx}", 0.18, u_segs=8, v_segs=6, loc=(sx * 18.4, 7.2, 3.65), mat=beacon if sx < 0 else nav_green, parent=root, uv=None)
        for fx, fy, fz in ((sx * 5.2, 3.4, 2.72), (sx * 9.5, 4.8, 2.95), (sx * 13.4, 6.2, 3.16)):
            add_box(f"FlapTrack_{sx}_{int(abs(fx)*10)}", (0.24, 1.6, 0.28), loc=(fx, fy, fz), mat=belly_grey, bevel=0.05, parent=root, uv=None)

        ex = sx * 6.2
        add_box(f"Pylon_{sx}", (0.36, 2.5, 0.92), loc=(ex, -1.4, 2.55), mat=belly_grey, parent=root, uv=None)
        add_cyl(f"EngineCowling_{sx}", 1.14, 3.85, segments=20, loc=(ex, -2.0, 2.02), rot=(math.pi / 2, 0, 0), mat=fus_white, r_top=1.02, parent=root, uv=None)
        add_cyl(f"EngineLip_{sx}", 1.12, 0.26, segments=20, loc=(ex, -3.92, 2.02), rot=(math.pi / 2, 0, 0), mat=chrome_lip, r_top=1.05, parent=root, uv=None)
        add_cyl(f"EngineIntake_{sx}", 0.96, 0.40, segments=20, loc=(ex, -3.76, 2.02), rot=(math.pi / 2, 0, 0), mat=engine_dark, parent=root, uv=None)
        add_cyl(f"FanSpinner_{sx}", 0.26, 0.42, segments=12, loc=(ex, -3.78, 2.02), rot=(math.pi / 2, 0, 0), mat=chrome_lip, r_top=0.04, parent=root, uv=None)
        add_cyl(f"EngineNozzle_{sx}", 0.72, 0.92, segments=16, loc=(ex, 0.16, 2.02), rot=(math.pi / 2, 0, 0), mat=engine_dark, r_top=0.56, parent=root, uv=None)

        ht_sec = [
            (sx * 0.6, 17.0, 21.0, 4.35, 0.26),
            (sx * 6.6, 20.4, 22.2, 4.65, 0.14),
        ]
        ht_rings = []
        for x, y_le, y_te, zc, th in ht_sec:
            ym = (y_le + y_te) * 0.5
            ht_rings.append([(x, y_le, zc), (x, ym, zc + th * 0.5), (x, y_te, zc), (x, ym, zc - th * 0.5)])
        add_loft(f"HStab_{sx}", ht_rings, mat=wing_metal, smooth=True, parent=root, uv=None)

    vf_sec = [
        (4.8, 13.5, 21.2, 0.36),
        (8.6, 17.5, 21.6, 0.24),
        (12.4, 20.2, 22.3, 0.14),
    ]
    vf_rings = []
    for z, y_le, y_te, tw in vf_sec:
        ym = (y_le + y_te) * 0.5
        vf_rings.append([(0, y_le, z), (tw, ym, z), (0, y_te, z), (-tw, ym, z)])
    add_loft("VerticalFin", vf_rings, mat=livery_blue, smooth=True, parent=root, uv=None)
    add_box("TailAccent", (0.56, 3.8, 0.55), loc=(0, 18.8, 8.2), rot=(math.radians(38), 0, 0), mat=livery_gold, parent=root, uv=None)

    for gname, gx, gy, rad in [("NoseGear", 0.0, -13.5, 0.45), ("MainGearL", -3.0, 1.5, 0.55), ("MainGearR", 3.0, 1.5, 0.55)]:
        add_cyl(gname + "_Strut", 0.14, 1.9, segments=10, loc=(gx, gy, 1.35), mat=belly_grey, parent=root, uv=None)
        add_wheel(gname + "_WL", rad, 0.30, tire, belly_grey, loc=(gx - 0.32, gy, rad), segs=18, spokes=4, parent=root)
        add_wheel(gname + "_WR", rad, 0.30, tire, belly_grey, loc=(gx + 0.32, gy, rad), segs=18, spokes=4, parent=root)

    add_sphere("BeaconTop", 0.20, u_segs=8, v_segs=6, loc=(0, -2.0, 5.72), mat=beacon, parent=root, uv=None)
    add_sphere("BeaconBelly", 0.18, u_segs=8, v_segs=6, loc=(0, 1.0, 1.54), mat=beacon, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "airliner.glb"))
    info["id"] = "airliner"
    return info


def mat_metro_windows(name="emit_night_metro_win"):
    """Panoramic metro side window & sliding-door strip with warm night interior glow."""
    w, h = 512, 128
    base = np.zeros((h, w, 3), dtype=np.float32)
    emit = np.zeros((h, w, 3), dtype=np.float32)
    rough = np.full((h, w), 0.14, dtype=np.float32)
    base[:, :] = hex_rgb_srgb(0x16222c)
    # 4 pairs of sliding metro doors + panoramic passenger windows between doors
    # Layout along u (0..1): 8 panels alternating [door, win, door, win, door, win, door, win]
    panel_w = w // 8
    for p in range(8):
        x0 = p * panel_w
        x1 = x0 + panel_w
        is_door = (p % 2 == 0)
        # Silver vertical mullion / door seal frame
        base[:, x0:x0 + 3] = hex_rgb_srgb(0xbec8d2)
        rough[:, x0:x0 + 3] = 0.32
        if is_door:
            # Double sliding door with center rubber seam and tall glazed upper panels
            mid = (x0 + x1) // 2
            base[:, mid - 1:mid + 1] = hex_rgb_srgb(0x0c1014)
            # Door glazing windows
            warm_door = np.array(hex_rgb_srgb(0xffd89c), dtype=np.float32) * 0.85
            for dx0, dx1 in ((x0 + 6, mid - 4), (mid + 4, x1 - 6)):
                base[16:106, dx0:dx1] = hex_rgb_srgb(0x1d3446)
                emit[22:102, dx0:dx1] = warm_door
                rough[16:106, dx0:dx1] = 0.08
        else:
            warm_win = np.array(hex_rgb_srgb(0xffe0aa), dtype=np.float32) * 0.95
            base[18:102, x0 + 5:x1 - 5] = hex_rgb_srgb(0x1b3042)
            emit[24:98, x0 + 7:x1 - 7] = warm_win
            rough[18:102, x0 + 5:x1 - 5] = 0.07
    # Dark glossy upper/lower window belt framing
    base[0:14, :] = hex_rgb_srgb(0x131920)
    base[110:128, :] = hex_rgb_srgb(0x131920)
    return make_tex_mat(name, base, rough_gray=rough, emit_rgb=emit,
                        metallic=0.22, emit_strength=1.55)


def build_metro_train():
    """Xiamen Metro Type-B streamlined 'Egret' train car (19.2 m).

    Modular front end:
      - Hide 'FlatFront' on lead/tail cab cars (k=3, k=0 rotated 180 deg) to show streamlined 'CabNose'.
      - Hide 'CabNose' on middle passenger cars (k=1, k=2) to show seamless gangway 'FlatFront'.
    Material 'body_paint_metro' is tinted at runtime to match Xiamen Metro Lines 1/2/3/4/6.
    """
    reset_scene()
    shell_white = make_mat("metro_shell_white", 0xeff3f7, roughness=0.24, metallic=0.28)
    roof_silver = make_mat("metro_roof_silver", 0xc8d1da, roughness=0.32, metallic=0.45)
    skirt_dark = make_mat("metro_underframe", 0x2a3038, roughness=0.58, metallic=0.35)
    bogie_steel = make_mat("metro_bogie_steel", 0x22262c, roughness=0.5, metallic=0.65)
    bellows_mat = make_mat("metro_gangway", 0x1e2228, roughness=0.78)
    line_paint = make_mat("body_paint_metro", 0xe23d28, roughness=0.26, metallic=0.22)
    win_strip = mat_metro_windows("emit_night_metro_win")
    cab_glass = make_mat("metro_cab_windshield", 0x0c1622, roughness=0.06, metallic=0.35)
    headlight = make_mat("emit_night_metro_head", 0xfff8e4, roughness=0.1, emission=0xfff2cc, emission_strength=3.8)
    dest_led = make_mat("emit_night_metro_dest", 0xffb84d, roughness=0.2, emission=0xff9e2c, emission_strength=2.6)
    panto_metal = make_mat("metro_pantograph", 0x5c6670, roughness=0.35, metallic=0.75)

    root = make_empty("XiamenMetroCar")
    # Cross-section profile (half-width X vs Z) for contoured Type-B body (W=2.90 m, H=3.32 m)
    def body_ring(y_pos, scale_x=1.0, z_shift=0.0):
        pts = [
            (-1.38, 0.88), (1.38, 0.88),
            (1.45, 1.25), (1.44, 2.78),
            (1.30, 3.16), (0.92, 3.32),
            (-0.92, 3.32), (-1.30, 3.16),
            (-1.44, 2.78), (-1.45, 1.25),
        ]
        return [(px * scale_x, y_pos, pz + z_shift) for px, pz in pts]

    # 1. Common main passenger cabin shell (Y = -6.8 .. +9.35 m)
    main_rings = [body_ring(-6.8), body_ring(-2.0), body_ring(4.0), body_ring(9.35)]
    add_loft("TrainBodyShell", main_rings, mat=shell_white, smooth=True, parent=root, uv=None)
    # Underframe skirt & equipment boxes (Z = 0.42 .. 0.90 m)
    add_box("UnderSkirt", (2.56, 15.8, 0.48), loc=(0.0, 1.25, 0.66), mat=skirt_dark, bevel=0.08, parent=root, uv=None)
    for eq_y in (-3.2, 0.4, 3.6):
        add_box(f"HVACBox_{eq_y}", (2.2, 2.4, 0.42), loc=(0.0, eq_y, 0.56), mat=bogie_steel, bevel=0.05, parent=root, uv=None)

    # Bogies & 8 steel wheels resting cleanly at Z = 0.0 (rail top)
    for b_idx, by in enumerate((-5.8, 5.8)):
        add_box(f"BogieFrame_{b_idx}", (2.15, 2.6, 0.36), loc=(0.0, by, 0.48), mat=bogie_steel, bevel=0.04, parent=root, uv=None)
        for dy in (-0.95, 0.95):
            for sx in (-0.76, 0.76):
                add_cyl(f"Wheel_{b_idx}_{dy}_{sx}", 0.42, 0.14, segments=14,
                        loc=(sx, by + dy, 0.42), rot=(0.0, math.pi * 0.5, 0.0), mat=bogie_steel, parent=root, uv=None)

    # Side panoramic window & sliding-door belt + Xiamen Metro dynamic line-color stripe (Y = -6.7 .. +9.1)
    def map_win_uv(obj, length_y, height_z):
        mesh = obj.data
        if not mesh.uv_layers:
            mesh.uv_layers.new(name="UVMap")
        uv_layer = mesh.uv_layers.active.data
        verts = mesh.vertices
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                co = verts[mesh.loops[li].vertex_index].co
                uv_layer[li].uv = (co.y / length_y + 0.5, co.z / height_z + 0.5)

    for sx in (-1, 1):
        wb = add_box(f"WindowBelt_{sx}", (0.06, 15.6, 1.18), loc=(sx * 1.445, 1.2, 2.18), mat=win_strip, parent=root, uv=None)
        map_win_uv(wb, 15.6, 1.18)
        add_box(f"LineStripeMid_{sx}", (0.07, 15.9, 0.24), loc=(sx * 1.455, 1.2, 1.32), mat=line_paint, parent=root, uv=None)
        add_box(f"RoofTrim_{sx}", (0.07, 15.8, 0.16), loc=(sx * 1.36, 1.2, 2.96), mat=line_paint, parent=root, uv=None)

    # Roof fairing, dual air-conditioning pods & diamond pantograph
    add_box("RoofFairing", (2.18, 15.6, 0.18), loc=(0.0, 1.2, 3.36), mat=roof_silver, bevel=0.06, parent=root, uv=None)
    for ac_y in (-3.6, 4.4):
        add_box(f"RoofAC_{ac_y}", (1.96, 3.2, 0.34), loc=(0.0, ac_y, 3.52), mat=roof_silver, bevel=0.1, parent=root, uv=None)
    # Compact folded scissor pantograph (top at Z = 3.84 m, clears hall ceiling & tunnel shroud)
    add_tube("PantoArm1", [(-0.4, 0.4, 3.46), (0.0, 1.15, 3.68), (0.0, 0.25, 3.82)], radius=0.035, segments=6, mat=panto_metal, parent=root)
    add_tube("PantoArm2", [(0.4, 0.4, 3.46), (0.0, 1.15, 3.68), (0.0, 0.25, 3.82)], radius=0.035, segments=6, mat=panto_metal, parent=root)
    add_box("PantoShoe", (1.28, 0.16, 0.05), loc=(0.0, 0.25, 3.84), mat=panto_metal, parent=root, uv=None)

    # Rear accordion gangway bellows (always present at Y = +9.35 .. +9.75)
    add_box("FlatRearBellows", (2.05, 0.48, 2.35), loc=(0.0, 9.54, 2.02), mat=bellows_mat, bevel=0.06, parent=root, uv=None)

    # 2. Modular Node A: 'FlatFront' (for middle passenger cars k=1, 2; hidden on cab cars)
    flat_f = make_empty("FlatFront", parent=root)
    add_loft("FrontExtShell", [body_ring(-9.35), body_ring(-6.8)], mat=shell_white, smooth=True, parent=flat_f, uv=None)
    add_box("FrontUnderSkirt", (2.56, 2.55, 0.48), loc=(0.0, -8.08, 0.66), mat=skirt_dark, bevel=0.08, parent=flat_f, uv=None)
    add_box("FrontRoofFairing", (2.18, 2.5, 0.18), loc=(0.0, -8.08, 3.36), mat=roof_silver, bevel=0.06, parent=flat_f, uv=None)
    for sx in (-1, 1):
        fwb = add_box(f"FrontWinBelt_{sx}", (0.06, 2.4, 1.18), loc=(sx * 1.445, -8.05, 2.18), mat=win_strip, parent=flat_f, uv=None)
        map_win_uv(fwb, 15.6, 1.18)
        add_box(f"FrontLineStripe_{sx}", (0.07, 2.55, 0.24), loc=(sx * 1.455, -8.08, 1.32), mat=line_paint, parent=flat_f, uv=None)
    add_box("FrontBellows", (2.05, 0.48, 2.35), loc=(0.0, -9.54, 2.02), mat=bellows_mat, bevel=0.06, parent=flat_f, uv=None)

    # 3. Modular Node B: 'CabNose' (streamlined Xiamen Egret cab nose facing -Y = Three +Z!)
    cab = make_empty("CabNose", parent=root)
    cab_rings = [
        body_ring(-6.8, 1.0, 0.0),
        [(-1.34, -8.1, 0.78), (1.34, -8.1, 0.78), (1.40, -8.1, 1.25), (1.36, -8.1, 2.66),
         (1.20, -8.1, 3.06), (0.85, -8.1, 3.24), (-0.85, -8.1, 3.24), (-1.20, -8.1, 3.06),
         (-1.36, -8.1, 2.66), (-1.40, -8.1, 1.25)],
        [(-1.14, -9.15, 0.68), (1.14, -9.15, 0.68), (1.22, -9.15, 1.18), (1.12, -9.02, 2.36),
         (0.95, -8.85, 2.86), (0.65, -8.72, 3.05), (-0.65, -8.72, 3.05), (-0.95, -8.85, 2.86),
         (-1.12, -9.02, 2.36), (-1.22, -9.15, 1.18)],
        [(-0.78, -9.68, 0.68), (0.78, -9.68, 0.68), (0.88, -9.72, 1.12), (0.78, -9.55, 1.85),
         (0.62, -9.28, 2.35), (0.40, -9.08, 2.55), (-0.40, -9.08, 2.55), (-0.62, -9.28, 2.35),
         (-0.78, -9.55, 1.85), (-0.88, -9.72, 1.12)],
    ]
    add_loft("CabShell", cab_rings, mat=shell_white, smooth=True, parent=cab, uv=None)
    # Wrap-around black panoramic driver windshield + destination LED display
    add_box("CabWindshield", (2.12, 0.52, 1.12), loc=(0.0, -9.16, 2.14), rot=(0.38, 0.0, 0.0), mat=cab_glass, bevel=0.14, parent=cab, uv=None)
    add_box("CabDestLED", (1.24, 0.14, 0.24), loc=(0.0, -8.94, 2.74), rot=(0.32, 0.0, 0.0), mat=dest_led, bevel=0.02, parent=cab, uv=None)
    # Sleek lower cowcatcher skirt & coupler cover
    add_box("CabCowcatcher", (2.26, 0.72, 0.44), loc=(0.0, -9.22, 0.56), mat=skirt_dark, bevel=0.12, parent=cab, uv=None)
    # Dynamic line-color Egret-wing swooping cheek livery + LED headlights
    for sx in (-1, 1):
        add_tube(f"CabLivery_{sx}",
                 [(sx * 1.44, -6.8, 1.32), (sx * 1.36, -8.25, 1.38), (sx * 1.06, -9.35, 1.48), (sx * 0.42, -9.68, 1.38)],
                 radius=0.12, segments=8, mat=line_paint, parent=cab)
        add_box(f"CabHeadlight_{sx}", (0.38, 0.16, 0.16), loc=(sx * 0.68, -9.64, 1.14), rot=(0.0, 0.0, sx * -0.25),
                mat=headlight, bevel=0.04, parent=cab, uv=None)
        add_box(f"CabSideWin_{sx}", (0.08, 1.15, 0.96), loc=(sx * 1.39, -7.65, 2.16), mat=cab_glass, bevel=0.04, parent=cab, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "metro_train.glb"))
    info["id"] = "metro_train"
    return info


def build_player_avatar():
    """Modern California-coastal stylized player character (1.77 m) with exact PersonRig joint hierarchy.

    Joint pivots (Blender -> Three.js):
      - Body (0, 0, 0)
      - ArmL (-0.228, 0, 1.385) -> Three (-0.228, 1.385, 0)
      - ArmR (+0.228, 0, 1.385) -> Three (+0.228, 1.385, 0)
      - LegL (-0.105, 0, 0.86) -> Three (-0.105, 0.86, 0)
      - LegR (+0.105, 0, 0.86) -> Three (+0.105, 0.86, 0)
    Facing Blender -Y (= Three.js +Z forward).
    """
    reset_scene()
    skin = make_mat("avatar_skin", 0xc59072, roughness=0.60)
    tee = make_mat("avatar_tee", 0xe5dfd3, roughness=0.68)            # Crisp coastal white tee
    pants = make_mat("avatar_pants", 0x2a3b4e, roughness=0.72)        # Deep Pacific slate denim
    belt = make_mat("avatar_belt", 0x1c2026, roughness=0.5)
    cap_navy = make_mat("avatar_cap", 0x15324e, roughness=0.58)       # Xialifornia ocean-blue cap
    pack_dark = make_mat("avatar_backpack", 0x2f3742, roughness=0.65)
    pack_trim = make_mat("avatar_pack_trim", 0xcfd6de, roughness=0.32, metallic=0.6)
    shades_frame = make_mat("avatar_shades_frame", 0x15181d, roughness=0.25, metallic=0.2)
    shades_lens = make_mat("avatar_shades_lens", 0x10364c, roughness=0.06, metallic=0.55)
    shoe_white = make_mat("avatar_shoe_white", 0xf4f5f7, roughness=0.45)
    shoe_accent = make_mat("avatar_shoe_coral", 0x973d29, roughness=0.45)
    watch_band = make_mat("avatar_watch", 0x1e242b, roughness=0.4)

    root = make_empty("PlayerAvatar")
    body = make_empty("Body", loc=(0.0, 0.0, 0.0), parent=root)

    def oval_ring(rx, ry, z, n=14, y_off=0.0):
        return [(rx * math.cos(2 * math.pi * k / n), y_off + ry * math.sin(2 * math.pi * k / n), z) for k in range(n)]

    for sx in (-1, 1):
        # Route the straps from the lower anchor around the ribs and over the shoulder.
        path = [(0.126,0.154,1.045),(0.174,0.072,1.08),(0.187,-0.006,1.11),
                (0.164,-0.085,1.174),(0.140,-0.119,1.27),(0.133,-0.113,1.34),
                (0.133,-0.092,1.395),(0.135,-0.045,1.426),(0.137,0.013,1.435),
                (0.130,0.078,1.423),(0.121,0.127,1.39),(0.101,0.154,1.325)]
        # Flatten the strap across the shoulder, keeping the padded face outwards.
        webbing = []
        for i,(x,y,z) in enumerate(path):
            _,y0,z0 = path[max(i-1,0)]
            _,y1,z1 = path[min(i+1,len(path)-1)]
            pitch = math.atan2(z1-z0, y1-y0)
            webbing.append([(sx*(x+width), y-depth*math.sin(pitch), z+depth*math.cos(pitch))
                            for width,depth in [(-.024,0),(-.022,.006),(0,.008),(.022,.006),
                                                (.024,0),(.022,-.005),(-.022,-.005)]])
        add_loft(f"PackStrap_{sx}", webbing, mat=pack_dark, parent=body, uv=None)
        for edge in (1,3):
            add_tube(f"Binding_{sx}_{edge}", [ring[edge] for ring in webbing],
                     .0016, segments=5, mat=belt, parent=body)
        for h in (1.235,1.25):
            add_box(f"StrapAdjuster_{sx}", (.051,.017,.006), loc=(sx*.147,-.119,h),
                    mat=belt, bevel=.002, bevel_segs=1, parent=body, uv=None)
    add_loft("WaistBelt", [oval_ring(0.17, 0.119, z, 24) for z in (0.848, 0.891)], mat=belt, parent=body, uv=None)
    add_box("Pelvis", (0.32, 0.21, 0.14), loc=(0.0, 0.0, 0.82), mat=pants, bevel=0.05, parent=body, uv=None)

    # Sleek urban commuter backpack on back (+Y)
    for sx in (-1, 1):
        add_tube(f"PackPiping_{sx}", [(sx*0.116, 0.233, 1.025), (sx*0.116, 0.235, 1.31),
                                     (sx*0.094, 0.235, 1.337), (0, 0.235, 1.337)],
                 0.005, segments=6, mat=belt, parent=body)
        add_box(f"PackSidePocket_{sx}", (0.045, 0.112, 0.155), loc=(sx*0.136, 0.175, 1.085),
                mat=pack_dark, bevel=0.018, parent=body, uv=None)
        add_box(f"PocketBinding_{sx}", (0.048, 0.114, 0.014), loc=(sx*0.136, 0.175, 1.153),
                mat=belt, bevel=0.006, parent=body, uv=None)
    add_box("BackpackMain", (0.28, 0.13, 0.38), loc=(0.0, 0.175, 1.17), mat=pack_dark, bevel=0.04, parent=body, uv=None)
    add_box("BackpackPocket", (0.22, 0.05, 0.16), loc=(0.0, 0.235, 1.09), mat=pack_dark, bevel=0.02, parent=body, uv=None)
    add_box("BackpackZip", (0.20, 0.016, 0.009), loc=(0.0, 0.254, 1.165), mat=pack_trim, parent=body, uv=None)
    add_box("ZipPull", (0.014, 0.011, 0.046), loc=(0.074, 0.264, 1.148), rot=(0, -0.18, 0),
            mat=shoe_accent, bevel=0.003, bevel_segs=1, parent=body, uv=None)
    add_tube("PackHandle", [(-0.052, 0.171, 1.34), (-0.043, 0.17, 1.389), (0, 0.17, 1.396),
                            (0.043, 0.17, 1.389), (0.052, 0.171, 1.34)],
             radius=0.009, segments=6, mat=pack_dark, parent=body)
    add_box("PackPatch", (0.067, 0.009, 0.055), loc=(0, 0.240, 1.263), mat=shoe_accent,
            bevel=0.004, bevel_segs=1, parent=body, uv=None)
    for sx in (-1, 1):
        add_box(f"PatchSlot_{sx}", (0.006, 0.004, 0.028), loc=(sx * 0.012, 0.245, 1.263),
                mat=pack_dark, parent=body, uv=None)

    # The CC0 commuter head is already fitted in metres, with its own skin and hair UVs.
    head = make_empty("HeadPivot", loc=(0.0, 0.0, 1.505), parent=body)
    with bpy.data.libraries.load(os.path.join(SCRIPT_DIR, "commuter.blend")) as (source, target):
        target.objects = source.objects
    for part in target.objects:
        bpy.context.collection.objects.link(part)
        if part.name == "Shirt":
            # Store the soft shoulder mask in the second UV channel across the GLB round trip.
            weights = part.data.color_attributes["SleeveWeight"]
            layer = part.data.uv_layers.new(name="SleeveMask")
            for loop in part.data.loops:
                layer.data[loop.index].uv = (weights.data[loop.vertex_index].color[0], 0)
            part.data.color_attributes.remove(weights)
            part.parent = body
        else:
            part.parent = head

    crown = [(1.638,0.088,0.111),(1.654,0.091,0.114),(1.692,0.089,0.109),
             (1.725,0.077,0.095),(1.746,0.052,0.065),(1.758,0.017,0.018)]
    add_loft("CapCrown", [oval_ring(w,d,z,32) for z,w,d in crown], mat=cap_navy, parent=head, uv=None)
    for i in range(6):
        a = math.pi*i/3
        add_tube(f"CapSeam_{i}", [(w*math.cos(a),d*math.sin(a),z) for z,w,d in crown],
                 0.0014, segments=5, mat=cap_navy, parent=head)
    visor = []
    for i in range(-10,11):
        u = i/10
        top = 1.657 - 0.021*u*u
        nose_y = -0.188 + 0.079*u*u
        visor.append([(0.087*u, y, top+dz) for y,dz in
                      [(-0.028,0),(nose_y,-0.013),(nose_y,-0.019),(-0.028,-0.006)]])
    add_loft("CapVisor", visor, mat=cap_navy, parent=head, uv=None)
    add_sphere("CapButton", 0.011, u_segs=12, v_segs=6, loc=(0,0,1.759), scale=(1,1,0.70),
               mat=cap_navy, parent=head, uv=None)
    wave = [(i*0.006, -0.110+0.004*(i/4)**2, 1.693+0.005*math.sin(i*math.pi/4)) for i in range(-4,5)]
    add_tube("CapWaveMark", wave, 0.0026, segments=6, mat=tee, parent=head)
    add_tube("ShadesBridge", [(-0.013,-0.118,1.608),(0,-0.121,1.612),(0.013,-0.118,1.608)],
             0.003, segments=6, mat=shades_frame, parent=head)
    for sx in (-1,1):
        lens = []
        for i in range(24):
            a = math.tau*i/24
            x = 0.039 + 0.031*math.copysign(abs(math.cos(a))**0.72, math.cos(a))
            z = 1.603 + 0.020*math.copysign(abs(math.sin(a))**0.75, math.sin(a))
            lens.append((sx*x, -0.121+0.021*(x/0.070)**2, z))
        add_loft(f"ShadesLens_{sx}", [lens, [(x,y+0.004,z) for x,y,z in lens]],
                 mat=shades_lens, parent=head, uv=None)
        add_tube(f"LensRim_{sx}", lens+[lens[0]], 0.0025, segments=6, mat=shades_frame, parent=head)
        add_tube(f"ShadesTemple_{sx}", [(sx*0.069,-0.101,1.611),(sx*0.085,-0.077,1.612),
                                        (sx*0.086,0.004,1.609),(sx*0.083,0.018,1.593)],
                 0.0035, segments=7, mat=shades_frame, parent=head)
    # Clamp temples around the ear roots and tuck the hairline below the brim.
    for part in head.children:
        if part.name.startswith(("Cap",)):
            part.scale.x = 1.04
            part.scale.y = 1.065
            part.location.y += 0.002
        if part.name.startswith(("Shades", "LensRim")):
            part.location.y += 0.006
            part.location.z -= 0.004
    # Keep the neutral silhouette while pitching the head about the top of the neck.
    for part in head.children:
        part.location.z -= head.location.z

    # Hands remain rigid on each grip while the shirt deforms across the shoulder.
    for name, sx in (("ArmL", -1), ("ArmR", 1)):
        arm = make_empty(name, loc=(sx * 0.228, 0.0, 1.385), parent=body)
        forearm = [(0.024, -0.457), (0.030, -0.49), (0.033, -0.53)]
        add_loft(f"{name}_Forearm", [oval_ring(r, r, z, 12) for r, z in forearm],
                 mat=skin, parent=arm, uv=None)
        if sx < 0:
            add_cyl("SportWatch", 0.042, 0.032, segments=12, loc=(0.0, 0.0, -0.505), mat=watch_band, parent=arm, uv=None)
        add_loft(f"{name}_Hand", [oval_ring(rx,ry,z,12,y) for rx,ry,z,y in
                 [(0.032,0.031,-0.51,0),(0.039,0.036,-0.543,-0.005),
                  (0.042,0.034,-0.567,-0.008),(0.037,0.023,-0.586,-0.01)]],
                 mat=skin, parent=arm, uv=None)
        for i in range(4):
            x = sx*(i-1.5)*0.018
            tip = -0.607+0.003*(i-1)**2
            add_tube(f"{name}_Finger_{i}",[(x,-0.028,-0.56),(x,-0.027,tip+0.014),
                                          (x,-0.01,tip),(x,0.011,tip+0.008),(x,0.016,tip+0.022)],
                     radius=0.009,segments=7,mat=skin,parent=arm)
        add_tube(f"{name}_Thumb",[(-sx*0.026,-0.01,-0.538),(-sx*0.038,-0.027,-0.555),
                                  (-sx*0.028,-0.04,-0.578),(-sx*0.012,-0.04,-0.585)],
                 radius=0.012,segments=8,mat=skin,parent=arm)

    # Contacts are measured in vehicle-local metres, +Z forward after glTF export.
    # Hip height, distance behind centre, torso pitch, grip height and grip reach.
    seats = {"ebike": (0.965, 0.18, 0.445, 0.9954, 0.433),
             "bicycle": (1.10, 0.21, 0.64, 1.018, 0.411)}
    riding = {}
    for kind, (hip, back, lean, grip_y, grip_z) in seats.items():
        # Rotate the torso about the hips and reach the grip with the centre of the hand.
        down = hip + 0.525 * math.cos(lean) - grip_y
        reach = back + grip_z - 0.525 * math.sin(lean)
        length = math.sqrt(down ** 2 + reach ** 2 - 0.008 ** 2)
        riding[kind] = {
            "lean": lean, "armPitch": math.atan2(0.008, length) - math.atan2(reach, down) - lean,
            "armScale": length / 0.56,
            "height": hip - 0.86 * math.cos(lean), "forward": -back - 0.86 * math.sin(lean),
        }

    def pant_ring(forward, drop, radius, pitch):
        # Cross sections turn with the knee so the outside of the bend stays rounded.
        return [(x, y * math.cos(pitch) - forward, -drop - y * math.sin(pitch))
                for x, y, _ in oval_ring(radius, radius + 0.004, 0, 12)]

    # The two shape keys deform only the pants. The rigid foot follows their cuff.
    for name, sx in (("LegL", -1), ("LegR", 1)):
        leg = make_empty(name, loc=(sx * 0.105, 0.0, 0.86), parent=body)
        foot = make_empty(f"{name}_Foot", parent=leg)
        profile = [(0, 0.084), (0.05, 0.083), (0.25, 0.078), (0.31, 0.075),
                   (0.35, 0.074), (0.39, 0.073), (0.47, 0.069), (0.68, 0.061), (0.71, 0.060)]
        pant = add_loft(f"{name}_Pant", [pant_ring(0, d, r, 0) for d, r in profile],
                        mat=pants, smooth=True, parent=leg, uv=None)
        pant.shape_key_add(name="Basis")
        for kind, (hip, back, *_) in seats.items():
            # Sole contact is 6 cm ahead of the ankle. Pedals sit at opposite crank heights.
            if kind == "ebike":
                sole_x, sole_y, sole_z = sx * 0.105, 0.37, 0.15
                bend = [(0, 0, 1.51), (0.055, 0.005, 1.51), (0.25, 0.020, 1.48),
                        (0.307, 0.029, 1.30), (0.340, 0.052, 0.78), (0.350, 0.095, 0.12),
                        (0.338, 0.165, -0.19)]
            elif sx < 0:
                sole_x, sole_y, sole_z = -0.11, 0.181, -0.12
                bend = [(0, 0, 0.30), (0.015, 0.05, 0.30), (0.070, 0.26, 0.25),
                        (0.084, 0.33, 0.17), (0.090, 0.38, 0.04), (0.087, 0.43, -0.11),
                        (0.074, 0.51, -0.16)]
            else:
                sole_x, sole_y, sole_z = 0.12, 0.461, -0.08
                bend = [(0, 0, 1.13), (0.045, 0.022, 1.13), (0.239, 0.119, 1.11),
                        (0.295, 0.150, 0.95), (0.318, 0.184, 0.30), (0.310, 0.225, -0.40),
                        (0.273, 0.277, -0.70)]
            lateral = sole_x - sx * 0.105
            forward = sole_z + back - 0.06
            drop = hip - sole_y - 0.15
            bend.extend([(forward, drop - 0.03, 0), (forward, drop, 0)])
            key = pant.shape_key_add(name=kind, from_mix=False)
            key.value = 0.0  # Export the neutral gait, never the sum of both riding poses.
            for i, (z, y, pitch) in enumerate(bend):
                shift = lateral * profile[i][0] / profile[-1][0]
                for j, (px, py, pz) in enumerate(pant_ring(z, y, profile[i][1], pitch)):
                    key.data[i * 12 + j].co = (px + shift, py, pz)
            riding[kind][name] = [lateral, 0.71 - drop, forward]
        add_cyl(f"{name}_Ankle", 0.046, 0.06, segments=10, loc=(0.0, 0.0, -0.74), mat=tee, parent=foot, uv=None)
        # Wider forefoot, tapered heel and a raised instep. The sole keeps the original ground plane.
        footprint = [(-0.044, 0.060), (-0.053, 0.028), (-0.050, -0.050), (-0.056, -0.101),
                     (-0.048, -0.142), (-0.029, -0.160), (0.0, -0.165), (0.029, -0.160),
                     (0.048, -0.142), (0.056, -0.101), (0.050, -0.050), (0.053, 0.028),
                     (0.044, 0.060), (0.023, 0.075), (-0.023, 0.075)]

        def shoe_ring(scale, height, toe_drop=0):
            return [(x * scale, (y + 0.04) * scale - 0.04, height - toe_drop * max(0, -y - 0.04))
                    for x, y in footprint]

        add_loft(f"{name}_ShoeSole", [shoe_ring(0.96, -0.86), shoe_ring(1, -0.853),
                 shoe_ring(1, -0.835), shoe_ring(0.97, -0.83)], mat=shoe_white, parent=foot, uv=None)
        add_loft(f"{name}_ShoeUpper", [shoe_ring(0.95, -0.832), shoe_ring(0.95, -0.80, 0.09),
                 shoe_ring(0.82, -0.758, 0.33), shoe_ring(0.55, -0.746, 0.35)],
                 mat=shoe_white, parent=foot, uv=None)
        add_box(f"{name}_HeelTab", (0.056, 0.022, 0.048), loc=(0, 0.058, -0.78),
                mat=shoe_accent, bevel=0.006, bevel_segs=1, parent=foot, uv=None)
        for i in range(3):
            add_box(f"{name}_Lace_{i}", (0.061, 0.009, 0.007),
                    loc=(0, -0.060 - 0.018 * i, -0.751 - 0.007 * i), rot=(0.34, 0, 0),
                    mat=shoe_accent, parent=foot, uv=None)

    body["riding"] = riding
    info = export_glb(os.path.join(OUT_DIR, "player_avatar.glb"), export_extras=True)
    info["id"] = "player_avatar"
    return info


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    builders = [
        build_car,
        build_van,
        build_ebike,
        build_bicycle,
        build_ferry,
        build_airliner,
        build_metro_train,
        build_player_avatar,
    ]
    manifest = {"generator": "Blender 5.1.1 (tools/assets/build_vehicles.py)", "models": []}
    for fn in builders:
        manifest["models"].append(fn())
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    total_kb = sum(m["bytes"] for m in manifest["models"]) / 1024.0
    total_tris = sum(m["tris"] for m in manifest["models"])
    print(f"DONE vehicles: {len(manifest['models'])} models, {total_tris} tris, {total_kb:.1f} KB -> {OUT_DIR}")


if __name__ == "__main__":
    main()
