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
    h, w = 64, 192
    bg = np.array(hex_rgb_srgb(bg_hex), dtype=np.float32)
    wh = np.array([0.95, 0.96, 0.98], dtype=np.float32)
    rgb = np.zeros((h, w, 3), dtype=np.float32)
    rgb[:, :] = bg
    rgb[4:8, 6:-6] = wh
    rgb[-8:-4, 6:-6] = wh
    rgb[4:-4, 6:10] = wh
    rgb[4:-4, -10:-6] = wh
    glyph_xs = [(18, 36), (44, 60), (74, 88), (94, 108), (114, 128), (134, 148), (154, 168)]
    for idx, (x0, x1) in enumerate(glyph_xs):
        rgb[16:48, x0:x0 + 4] = wh
        rgb[16:20, x0:x1] = wh
        rgb[44:48, x0:x1] = wh
        if idx in (0, 1, 4, 5, 6):
            rgb[16:48, x1 - 4:x1] = wh
        if idx in (0, 3, 4, 5, 6):
            rgb[30:34, x0:x1] = wh
    rgb[29:35, 64:70] = wh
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


def build_car():
    """California coastal sport coupe (4.5 m long, forward -Y)."""
    reset_scene()
    paint = make_mat("body_paint", 0xd9412f, roughness=0.18, metallic=0.52)
    trim = make_mat("dark_trim", 0x1b1f25, roughness=0.52, metallic=0.22)
    chrome = make_mat("chrome_trim", 0xe4eaf0, roughness=0.12, metallic=0.95)
    glass = make_mat("cabin_glass", 0x132130, roughness=0.06, metallic=0.72)
    tire = make_mat("tire_rubber", 0x16181c, roughness=0.88)
    rim = make_mat("alloy_rim", 0xdbe2e8, roughness=0.18, metallic=0.88)
    caliper = make_mat("brake_caliper_red", 0xd8201c, roughness=0.28, metallic=0.45)
    grille = mat_grille_mesh("car_grille_tex")
    plate = mat_license_plate("plate_car")
    head_led = make_mat("emit_headlight", 0xfff8e4, roughness=0.12, emission=0xfff2cc, emission_strength=3.2)
    tail_led = make_mat("emit_taillight", 0xd61a1a, roughness=0.16, emission=0xff2222, emission_strength=2.6)

    root = make_empty("Car")
    sections = [
        (-2.24, 0.70, 0.34, 0.62),
        (-2.06, 0.88, 0.27, 0.76),
        (-1.45, 0.95, 0.25, 0.87),
        (-0.80, 0.95, 0.25, 0.93),
        (0.05,  0.96, 0.25, 0.94),
        (1.18,  0.96, 0.26, 0.97),
        (1.96,  0.91, 0.30, 0.95),
        (2.24,  0.76, 0.38, 0.85),
    ]
    rings = []
    for y, hw, z0, z1 in sections:
        zm = (z0 + z1) * 0.54
        rings.append([
            (-hw * 0.86, y, z0),
            (hw * 0.86, y, z0),
            (hw, y, zm),
            (hw * 0.91, y, z1),
            (-hw * 0.91, y, z1),
            (-hw, y, zm),
        ])
    add_loft("LowerBody", rings, mat=paint, smooth=True, parent=root, uv=None)
    add_box("HoodCrease", (0.86, 1.05, 0.055), loc=(0, -1.42, 0.89), rot=(math.radians(5), 0, 0), mat=paint, bevel=0.025, parent=root, uv=None)
    add_box("RearSpoiler", (1.58, 0.24, 0.06), loc=(0, 2.08, 0.97), rot=(math.radians(-12), 0, 0), mat=trim, bevel=0.02, parent=root, uv=None)

    cab_sections = [
        (-0.88, 0.75, 0.90, 0.95),
        (-0.32, 0.73, 0.90, 1.38),
        (0.58,  0.71, 0.92, 1.37),
        (1.52,  0.66, 0.94, 0.99),
    ]
    cab_rings = []
    for y, hw, z0, z1 in cab_sections:
        top_w = hw * 0.77
        cab_rings.append([(-hw, y, z0), (hw, y, z0), (top_w, y, z1), (-top_w, y, z1)])
    add_loft("CabinGlass", cab_rings, mat=glass, smooth=True, parent=root, uv=None)
    add_box("RoofPanel", (1.12, 0.98, 0.065), loc=(0, 0.14, 1.39), mat=paint, bevel=0.03, parent=root, uv=None)
    add_box("SharkFin", (0.04, 0.16, 0.08), loc=(0, 0.56, 1.44), rot=(math.radians(-18), 0, 0), mat=trim, bevel=0.01, parent=root, uv=None)

    for sx in (-1, 1):
        add_box(f"WindowTrim_{sx}", (0.03, 1.56, 0.035), loc=(sx * 0.74, 0.12, 0.94), mat=chrome, parent=root, uv=None)
        add_box(f"SideSkirt_{sx}", (0.10, 1.88, 0.09), loc=(sx * 0.93, 0.0, 0.28), mat=trim, bevel=0.02, parent=root, uv=None)
        add_box(f"DoorHandle_{sx}", (0.05, 0.16, 0.04), loc=(sx * 0.96, 0.16, 0.78), mat=chrome, bevel=0.01, parent=root, uv=None)
        add_box(f"MirrorArm_{sx}", (0.12, 0.06, 0.04), loc=(sx * 0.86, -0.45, 0.95), mat=trim, parent=root, uv=None)
        add_box(f"Mirror_{sx}", (0.18, 0.13, 0.10), loc=(sx * 0.96, -0.44, 0.99), mat=paint, bevel=0.035, parent=root, uv=None)

    add_box("Grille", (1.20, 0.08, 0.24), loc=(0, -2.22, 0.48), mat=grille, bevel=0.015, parent=root, uv_scale=(1.2, 1.2))
    add_box("GrilleFrame", (1.26, 0.05, 0.03), loc=(0, -2.25, 0.60), mat=chrome, parent=root, uv=None)
    add_box("Splitter", (1.72, 0.26, 0.06), loc=(0, -2.14, 0.25), mat=trim, bevel=0.015, parent=root, uv=None)
    add_box("Diffuser", (1.58, 0.18, 0.18), loc=(0, 2.17, 0.35), mat=trim, bevel=0.02, parent=root, uv=None)
    for sx in (-0.56, -0.44, 0.44, 0.56):
        add_cyl(f"Exhaust_{int(sx*100)}", 0.045, 0.14, segments=12, loc=(sx, 2.24, 0.32), rot=(math.pi / 2, 0, 0), mat=chrome, parent=root, uv=None)
    add_box("PlateFront", (0.44, 0.02, 0.14), loc=(0, -2.26, 0.36), mat=plate, parent=root, uv_scale=(2.2, 7.0))
    add_box("PlateRear", (0.44, 0.02, 0.14), loc=(0, 2.25, 0.54), mat=plate, parent=root, uv_scale=(2.2, 7.0))

    for sx in (-0.65, 0.65):
        add_box(f"HeadHousing_{int(sx*10)}", (0.38, 0.10, 0.14), loc=(sx, -2.13, 0.68), rot=(0, 0, sx * 0.16), mat=trim, bevel=0.02, parent=root, uv=None)
        add_box(f"HeadDRL_{int(sx*10)}", (0.34, 0.06, 0.04), loc=(sx, -2.18, 0.72), rot=(0, 0, sx * 0.16), mat=head_led, parent=root, uv=None)
        for dx in (-0.07, 0.07):
            add_cyl(f"HeadLens_{int(sx*10)}_{int(dx*100)}", 0.042, 0.05, segments=10, loc=(sx + dx, -2.17, 0.66), rot=(math.pi / 2, 0, 0), mat=head_led, parent=root, uv=None)
    add_box("TailHousing", (1.50, 0.08, 0.13), loc=(0, 2.20, 0.77), mat=trim, bevel=0.02, parent=root, uv=None)
    add_box("TailLightBar", (1.44, 0.06, 0.07), loc=(0, 2.23, 0.77), mat=tail_led, bevel=0.015, parent=root, uv=None)

    for sx in (-0.86, 0.86):
        for sy in (-1.36, 1.34):
            add_wheel(f"Wheel_{int(sx*10)}_{int(sy*10)}", 0.33, 0.24, tire, rim, loc=(sx, sy, 0.33), segs=22, spokes=5, caliper_mat=caliper, parent=root)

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
    paint = make_mat("body_paint", 0x1f7ae0, roughness=0.22, metallic=0.38)
    dark = make_mat("scooter_dark", 0x1d2127, roughness=0.58, metallic=0.15)
    seat_mat = make_mat("seat_leather", 0x22252b, roughness=0.68)
    metal = make_mat("chrome_metal", 0xd8dfe6, roughness=0.18, metallic=0.88)
    caliper = make_mat("ebike_caliper", 0xd82a20, roughness=0.3, metallic=0.45)
    tire = make_mat("tire_rubber", 0x16181c, roughness=0.88)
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
    add_box("FrontShield", (0.39, 0.16, 0.66), loc=(0, -0.45, 0.68), rot=(math.radians(-14), 0, 0), mat=paint, bevel=0.048, parent=root, uv=None)
    add_box("FrontFender", (0.16, 0.34, 0.08), loc=(0, -0.58, 0.54), rot=(math.radians(15), 0, 0), mat=paint, bevel=0.02, parent=root, uv=None)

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

    add_box("RearBody", (0.35, 0.66, 0.28), loc=(0, 0.42, 0.62), mat=paint, bevel=0.05, parent=root, uv=None)
    add_box("Seat", (0.30, 0.56, 0.11), loc=(0, 0.34, 0.80), mat=seat_mat, bevel=0.038, parent=root, uv=None)
    add_box("TailLight", (0.20, 0.05, 0.07), loc=(0, 0.75, 0.68), mat=tail_led, bevel=0.01, parent=root, uv=None)
    add_box("RearFender", (0.16, 0.22, 0.18), loc=(0, 0.76, 0.48), rot=(math.radians(-25), 0, 0), mat=dark, parent=root, uv=None)

    dbox = make_empty("DeliveryBox", loc=(0, 0.76, 1.04), parent=root)
    add_box("BoxMain", (0.44, 0.42, 0.40), loc=(0, 0, 0), mat=box_yellow, bevel=0.032, parent=dbox, uv=None)
    add_box("BoxLid", (0.46, 0.44, 0.06), loc=(0, 0, 0.21), mat=dark, bevel=0.015, parent=dbox, uv=None)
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
      - ArmL (-0.265, 0, 1.40) -> Three (-0.265, 1.40, 0)
      - ArmR (+0.265, 0, 1.40) -> Three (+0.265, 1.40, 0)
      - LegL (-0.105, 0, 0.86) -> Three (-0.105, 0.86, 0)
      - LegR (+0.105, 0, 0.86) -> Three (+0.105, 0.86, 0)
    Facing Blender -Y (= Three.js +Z forward).
    """
    reset_scene()
    skin = make_mat("avatar_skin", 0xe6b992, roughness=0.58)
    jacket = make_mat("avatar_jacket", 0xe87342, roughness=0.62)      # Sunset coral coastal overshirt
    tee = make_mat("avatar_tee", 0xf7f5f0, roughness=0.68)            # Crisp coastal white tee
    pants = make_mat("avatar_pants", 0x2a3b4e, roughness=0.72)        # Deep Pacific slate denim
    belt = make_mat("avatar_belt", 0x1c2026, roughness=0.5)
    hair = make_mat("avatar_hair", 0x261d17, roughness=0.65)
    cap_navy = make_mat("avatar_cap", 0x194872, roughness=0.58)       # Xialifornia ocean-blue cap
    pack_dark = make_mat("avatar_backpack", 0x2f3742, roughness=0.65)
    pack_trim = make_mat("avatar_pack_trim", 0xcfd6de, roughness=0.32, metallic=0.6)
    shades_frame = make_mat("avatar_shades_frame", 0x15181d, roughness=0.25, metallic=0.2)
    shades_lens = make_mat("avatar_shades_lens", 0x10364c, roughness=0.06, metallic=0.55)
    shoe_white = make_mat("avatar_shoe_white", 0xf4f5f7, roughness=0.45)
    shoe_accent = make_mat("avatar_shoe_coral", 0xe87342, roughness=0.45)
    watch_band = make_mat("avatar_watch", 0x1e242b, roughness=0.4)

    root = make_empty("PlayerAvatar")
    body = make_empty("Body", loc=(0.0, 0.0, 0.0), parent=root)

    # 1. Contoured athletic torso (Z = 0.84 .. 1.44): white inner tee + open sunset-coral coastal overshirt
    def oval_ring(rx, ry, z, n=14, y_off=0.0):
        return [(rx * math.cos(2 * math.pi * k / n), y_off + ry * math.sin(2 * math.pi * k / n), z) for k in range(n)]

    torso_rings = [
        oval_ring(0.165, 0.108, 0.85),
        oval_ring(0.168, 0.112, 1.00),
        oval_ring(0.195, 0.122, 1.24),
        oval_ring(0.215, 0.118, 1.41),
        oval_ring(0.115, 0.088, 1.46),
    ]
    add_loft("TorsoJacket", torso_rings, mat=jacket, smooth=True, parent=body, uv=None)
    # Front crisp white inner t-shirt panel + overshirt lapels (facing -Y)
    add_box("InnerTee", (0.14, 0.05, 0.50), loc=(0.0, -0.105, 1.15), mat=tee, bevel=0.02, parent=body, uv=None)
    for sx in (-1, 1):
        add_box(f"Lapel_{sx}", (0.065, 0.04, 0.48), loc=(sx * 0.095, -0.112, 1.16), rot=(0.0, 0.0, sx * -0.12),
                mat=jacket, bevel=0.015, parent=body, uv=None)
        # Backpack shoulder straps curving over shoulders
        add_tube(f"PackStrap_{sx}",
                 [(sx * 0.135, 0.115, 1.06), (sx * 0.145, -0.092, 1.24), (sx * 0.135, -0.088, 1.39), (sx * 0.12, 0.10, 1.39)],
                 radius=0.016, segments=6, mat=pack_dark, parent=body)
    add_cyl("WaistBelt", 0.172, 0.055, segments=16, loc=(0.0, 0.0, 0.87), mat=belt, parent=body, uv=None)
    add_box("Pelvis", (0.32, 0.21, 0.14), loc=(0.0, 0.0, 0.82), mat=pants, bevel=0.05, parent=body, uv=None)

    # Sleek urban commuter backpack on back (+Y)
    add_box("BackpackMain", (0.28, 0.13, 0.38), loc=(0.0, 0.175, 1.17), mat=pack_dark, bevel=0.04, parent=body, uv=None)
    add_box("BackpackPocket", (0.22, 0.05, 0.16), loc=(0.0, 0.235, 1.09), mat=pack_dark, bevel=0.02, parent=body, uv=None)
    add_box("BackpackZip", (0.20, 0.02, 0.018), loc=(0.0, 0.258, 1.17), mat=pack_trim, parent=body, uv=None)

    # 2. Neck, smooth sculpted head, California sunglasses & ocean-blue baseball cap
    add_cyl("Neck", 0.058, 0.10, segments=12, loc=(0.0, 0.0, 1.48), mat=skin, parent=body, uv=None)
    add_sphere("Head", 0.128, u_segs=18, v_segs=12, loc=(0.0, -0.006, 1.605), scale=(0.94, 1.02, 1.08), mat=skin, parent=body, uv=None)
    add_sphere("Nose", 0.015, u_segs=8, v_segs=6, loc=(0.0, -0.134, 1.590), scale=(0.85, 0.9, 1.2), mat=skin, parent=body, uv=None)
    for sx in (-1, 1):
        add_sphere(f"Ear_{sx}", 0.024, u_segs=8, v_segs=6, loc=(sx * 0.118, 0.005, 1.60), scale=(0.55, 0.85, 1.2), mat=skin, parent=body, uv=None)
    # Sculpted hair at back/sides + California ocean-blue baseball cap with curved forward visor (-Y)
    add_sphere("HairBack", 0.126, u_segs=14, v_segs=10, loc=(0.0, 0.022, 1.615), scale=(0.98, 0.96, 1.02), mat=hair, parent=body, uv=None)
    add_sphere("CapCrown", 0.134, u_segs=16, v_segs=10, loc=(0.0, 0.002, 1.66), scale=(0.97, 1.04, 0.72), mat=cap_navy, parent=body, uv=None)
    add_box("CapVisor", (0.185, 0.135, 0.018), loc=(0.0, -0.145, 1.655), rot=(-0.12, 0.0, 0.0), mat=cap_navy, bevel=0.008, parent=body, uv=None)
    add_sphere("CapButton", 0.016, u_segs=8, v_segs=6, loc=(0.0, 0.004, 1.755), mat=tee, parent=body, uv=None)
    # Glossy coastal sunglasses
    add_box("ShadesBridge", (0.20, 0.02, 0.016), loc=(0.0, -0.138, 1.622), mat=shades_frame, parent=body, uv=None)
    for sx in (-1, 1):
        add_box(f"ShadesLens_{sx}", (0.070, 0.018, 0.042), loc=(sx * 0.048, -0.141, 1.612), mat=shades_lens, bevel=0.006, parent=body, uv=None)
        add_box(f"ShadesTemple_{sx}", (0.014, 0.125, 0.014), loc=(sx * 0.104, -0.074, 1.622), mat=shades_frame, parent=body, uv=None)

    # 3. Articulated Arms (pivots at shoulder joints X = +-0.265, Z = 1.40; extending downward to Z = -0.60)
    for name, sx in (("ArmL", -1), ("ArmR", 1)):
        arm = make_empty(name, loc=(sx * 0.228, 0.0, 1.385), parent=body)
        add_sphere(f"{name}_Shoulder", 0.062, u_segs=12, v_segs=8, loc=(0.0, 0.0, -0.015), mat=jacket, parent=arm, uv=None)
        upper_rings = [oval_ring(0.058, 0.060, -0.015, 10), oval_ring(0.052, 0.052, -0.26, 10)]
        add_loft(f"{name}_Sleeve", upper_rings, mat=jacket, smooth=True, parent=arm, uv=None)
        fore_rings = [oval_ring(0.046, 0.046, -0.26, 10), oval_ring(0.036, 0.038, -0.51, 10)]
        add_loft(f"{name}_Forearm", fore_rings, mat=skin, smooth=True, parent=arm, uv=None)
        if sx < 0:
            add_cyl("SportWatch", 0.042, 0.032, segments=12, loc=(0.0, 0.0, -0.47), mat=watch_band, parent=arm, uv=None)
        add_sphere(f"{name}_Hand", 0.044, u_segs=10, v_segs=8, loc=(0.0, -0.008, -0.56), scale=(0.82, 0.96, 1.25), mat=skin, parent=arm, uv=None)

    # 4. Articulated Legs (pivots at hip joints X = +-0.105, Z = 0.86; sneaker sole rests cleanly at Z = -0.86 -> world Z=0.0)
    for name, sx in (("LegL", -1), ("LegR", 1)):
        leg = make_empty(name, loc=(sx * 0.105, 0.0, 0.86), parent=body)
        leg_rings = [
            oval_ring(0.084, 0.088, 0.0, 12),
            oval_ring(0.074, 0.078, -0.34, 12),
            oval_ring(0.060, 0.064, -0.71, 12),
        ]
        add_loft(f"{name}_Pant", leg_rings, mat=pants, smooth=True, parent=leg, uv=None)
        add_cyl(f"{name}_Ankle", 0.046, 0.06, segments=10, loc=(0.0, 0.0, -0.74), mat=tee, parent=leg, uv=None)
        # Detailed coastal sneaker (toe pointing forward toward -Y!)
        add_box(f"{name}_ShoeUpper", (0.102, 0.225, 0.078), loc=(0.0, -0.042, -0.798), mat=shoe_white, bevel=0.025, parent=leg, uv=None)
        add_box(f"{name}_ShoeSole", (0.108, 0.238, 0.032), loc=(0.0, -0.044, -0.844), mat=shoe_white, bevel=0.01, parent=leg, uv=None)
        add_box(f"{name}_ShoeAccent", (0.106, 0.085, 0.042), loc=(0.0, 0.018, -0.792), mat=shoe_accent, bevel=0.012, parent=leg, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "player_avatar.glb"))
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
