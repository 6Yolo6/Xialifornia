"""Batch 5 & Batch 6 Xiamen hub, outer-district & scenic landmark GLB builders (Blender 5.1).

Imported by tools/buildings/build_landmarks.py to produce the unified landmark manifest.
All coordinates are anchored to verified OpenStreetMap / city.json data with road/building
clearance checks; 3D geometry and procedural PBR textures are 100% original to this project.
"""

import math
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from bl_kit import (
    reset_scene,
    make_mat,
    mat_curtain_wall,
    mat_minnan_brick,
    mat_granite,
    mat_roof_tile,
    mat_wood_deck,
    mat_metal_cladding,
    make_empty,
    add_box,
    add_cyl,
    add_sphere,
    add_rock,
    add_loft,
    add_prism,
    add_surface_grid,
    add_tube,
    add_minnan_roof,
    export_glb,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "frontend", "public", "models", "landmarks")


def _circle_ring(r, z, segs=16, cx=0.0, cy=0.0, sx=1.0, sy=1.0):
    return [
        (cx + r * sx * math.cos(2 * math.pi * i / segs),
         cy + r * sy * math.sin(2 * math.pi * i / segs),
         z)
        for i in range(segs)
    ]


# ==============================================================================
# Batch 5 (8 hubs & outer-district landmarks)
# ==============================================================================

def build_xiamen_north_station():
    """厦门北站：闽南双曲燕尾飞翼高铁主站房（集美区）"""
    reset_scene()
    root = make_empty("XiamenNorthStation")

    granite = mat_granite("xmn_granite", 0xc8c4ba, 0x8e897f, rows=6, cols=6, seed=51)
    roof_white = mat_metal_cladding("xmn_roof_white", 0xedf1f5, 0xa8b4c0, cols=8, rows=10, seed=52)
    steel_dark = make_mat("xmn_steel_dark", 0x2c3948, roughness=0.35, metallic=0.75)
    steel_light = make_mat("xmn_steel_light", 0xdbe3ea, roughness=0.28, metallic=0.68)
    curtain = mat_curtain_wall("xmn_curtain", 0x235a82, 0xc8d5df, cols=10, rows=6, seed=53)
    canopy_glass = make_mat("xmn_skylight", 0x7cb8db, roughness=0.12, metallic=0.25)
    emit_warm = make_mat("emit_night_xmn_warm", 0xffdfa0, roughness=0.3, emission=0xffd27a, emission_strength=2.6)
    emit_cyan = make_mat("emit_night_xmn_cyan", 0x7ee6ff, roughness=0.25, emission=0x58d2ff, emission_strength=2.2)
    emit_red = make_mat("emit_night_xmn_sign", 0xe84838, roughness=0.3, emission=0xff4d3b, emission_strength=2.8)

    add_box("PlinthBase", (138.0, 74.0, 6.5), loc=(0.0, 0.0, -0.25), mat=granite, parent=root)
    add_box("ConcourseDeck", (132.0, 68.0, 1.4), loc=(0.0, 0.0, 3.6), mat=granite, parent=root)
    for sy in (-1, 1):
        for step in range(4):
            add_box(f"Step_{sy}_{step}", (78.0 - step * 2.5, 2.8, 0.65),
                    loc=(0.0, sy * (37.5 + step * 2.2), 2.8 - step * 0.65), mat=granite, parent=root, uv=None)

    add_box("MainConcourseGlass", (116.0, 52.0, 19.5), loc=(0.0, 0.0, 13.8), mat=curtain, parent=root)
    for sy in (-1, 1):
        for z_band in (8.0, 13.5, 19.0):
            add_box(f"WarmBand_{sy}_{int(z_band)}", (106.0, 0.25, 1.45),
                    loc=(0.0, sy * 26.18, z_band), mat=emit_warm, parent=root, uv=None)
        for ix in range(-52, 53, 8):
            add_box(f"Fin_{sy}_{ix}", (0.45, 0.75, 19.5),
                    loc=(float(ix), sy * 26.25, 13.8), mat=steel_light, parent=root, uv=None)
    for sx in (-1, 1):
        for z_band in (9.0, 15.5):
            add_box(f"SideWarm_{sx}_{int(z_band)}", (0.25, 44.0, 1.6),
                    loc=(sx * 58.18, 0.0, z_band), mat=emit_warm, parent=root, uv=None)

    nx, ny = 19, 11
    grid = []
    for ix in range(nx):
        u = (ix / (nx - 1)) * 2.0 - 1.0
        x = u * 72.0
        row = []
        for iy in range(ny):
            v = (iy / (ny - 1)) * 2.0 - 1.0
            y = v * 39.0
            arch_y = (1.0 - v * v) * 5.6
            wing_flare = (u * u) * 7.8 * (0.45 + 0.55 * abs(v))
            mid_dip = -math.cos(u * math.pi * 0.5) * 1.6
            z = 23.8 + arch_y + wing_flare + mid_dip
            row.append((x, y, z))
        grid.append(row)
    add_surface_grid("SwallowtailRoof", grid, mat=roof_white, smooth=True, thickness=1.8, parent=root)

    add_box("SkylightSpine", (92.0, 8.5, 0.9), loc=(0.0, 0.0, 29.8), mat=canopy_glass, parent=root, uv=None)
    for ix in range(-60, 61, 15):
        u = ix / 72.0
        z_mid = 23.8 + 5.6 + (u * u) * 3.5 - math.cos(u * math.pi * 0.5) * 1.6
        add_box(f"RoofRib_{ix}", (0.95, 72.0, 0.9), loc=(float(ix), 0.0, z_mid - 4.2), mat=steel_dark, parent=root, uv=None)

    for sy in (-1, 1):
        pts = []
        for ix in range(nx):
            u = (ix / (nx - 1)) * 2.0 - 1.0
            x = u * 72.0
            z = 23.8 + (u * u) * 7.8 - math.cos(u * math.pi * 0.5) * 1.6 - 0.6
            pts.append((x, sy * 39.2, z))
        add_tube(f"EaveGlow_{sy}", pts, 0.36, segments=8, mat=emit_cyan, parent=root)

    for sy in (-1, 1):
        for ix in (-50, -30, -10, 10, 30, 50):
            u = ix / 72.0
            z_eave = 23.5 + (u * u) * 6.8 - math.cos(u * math.pi * 0.5) * 1.4
            base_pt = (float(ix), sy * 29.5, 4.0)
            fork_pt = (float(ix), sy * 30.8, 12.5)
            add_tube(f"ColTrunk_{sy}_{ix}", [base_pt, fork_pt], 0.95, segments=10, mat=steel_light, parent=root)
            add_tube(f"ColBranchA_{sy}_{ix}", [fork_pt, (ix - 4.2, sy * 34.5, z_eave)], 0.52, segments=8, mat=steel_light, parent=root)
            add_tube(f"ColBranchB_{sy}_{ix}", [fork_pt, (ix + 4.2, sy * 34.5, z_eave)], 0.52, segments=8, mat=steel_light, parent=root)
            add_tube(f"ColBranchC_{sy}_{ix}", [fork_pt, (float(ix), sy * 26.8, z_eave + 1.8)], 0.48, segments=8, mat=steel_light, parent=root)

    for sy in (-1, 1):
        add_box(f"EntryCanopy_{sy}", (48.0, 9.5, 0.85), loc=(0.0, sy * 31.8, 10.6), mat=steel_dark, parent=root, uv=None)
        add_box(f"SignBoard_{sy}", (26.0, 0.6, 3.2), loc=(0.0, sy * 36.7, 12.2), mat=steel_dark, parent=root, uv=None)
        add_box(f"SignGlow_{sy}", (22.0, 0.25, 1.5), loc=(0.0, sy * 37.05, 12.2), mat=emit_red, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "xiamen_north_station.glb"))
    info.update({
        "id": "xiamen_north_station",
        "name": "厦门北站·闽南飞翼站房",
        "x": -3175.4,
        "z": -13263.3,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": 0.0,
        "visRadius": 18000,
        "replaceZones": [],
        "source": "实测 OSM 厦门北站(-3175.4,-13263.3)地理坐标 + 闽南双曲飞翼高铁站意象 + Blender 5.1 程序化建模",
    })
    return info


def build_xiamen_station():
    """厦门火车站：白鹭展翅南站房与站前钟塔（思明区）"""
    reset_scene()
    root = make_empty("XiamenStation")

    granite = mat_granite("xms_granite", 0xd0cbc0, 0x948f84, rows=6, cols=6, seed=55)
    wing_white = mat_metal_cladding("xms_wing_white", 0xf2f5f8, 0xb2bec9, cols=8, rows=8, seed=56)
    steel_blue = make_mat("xms_steel_blue", 0x1e4a73, roughness=0.35, metallic=0.7)
    steel_silver = make_mat("xms_steel_silver", 0xd4dde5, roughness=0.28, metallic=0.68)
    curtain = mat_curtain_wall("xms_curtain", 0x27628e, 0xd0dbe3, cols=10, rows=6, seed=57)
    emit_warm = make_mat("emit_night_xms_warm", 0xffe2a8, roughness=0.3, emission=0xffcf73, emission_strength=2.5)
    emit_cyan = make_mat("emit_night_xms_cyan", 0x7ce6ff, roughness=0.25, emission=0x4ecbff, emission_strength=2.3)
    emit_red = make_mat("emit_night_xms_sign", 0xe84234, roughness=0.3, emission=0xff4738, emission_strength=2.8)

    add_box("StationPlinth", (112.0, 56.0, 4.4), loc=(0.0, 0.0, -0.2), mat=granite, parent=root)
    add_box("PlazaApron", (96.0, 14.0, 0.8), loc=(0.0, -33.0, 1.4), mat=granite, parent=root)

    add_box("MainHallGlass", (92.0, 42.0, 16.5), loc=(0.0, 0.0, 10.2), mat=curtain, parent=root)
    for sy in (-1, 1):
        for zb in (6.5, 11.8, 16.2):
            add_box(f"HallGlow_{sy}_{int(zb)}", (84.0, 0.25, 1.35),
                    loc=(0.0, sy * 21.18, zb), mat=emit_warm, parent=root, uv=None)
        for ix in range(-42, 43, 7):
            add_box(f"HallMullion_{sy}_{ix}", (0.38, 0.65, 16.5),
                    loc=(float(ix), sy * 21.25, 10.2), mat=steel_silver, parent=root, uv=None)

    for side in (-1, 1):
        nx, ny = 12, 9
        grid = []
        for ix in range(nx):
            t = ix / (nx - 1)
            x = side * (1.5 + t * 56.5)
            row = []
            for iy in range(ny):
                v = (iy / (ny - 1)) * 2.0 - 1.0
                y = v * 28.0 * (1.0 - 0.16 * t)
                wing_rise = 18.8 + (t ** 1.35) * 12.2 + (1.0 - v * v) * 2.8
                wing_rise += max(0.0, -v) * (t * 2.4)
                row.append((x, y, wing_rise))
            grid.append(row)
        add_surface_grid(f"EgretWing_{side}", grid, mat=wing_white, smooth=True, thickness=1.5, parent=root)

        lead_pts = []
        for ix in range(nx):
            t = ix / (nx - 1)
            x = side * (1.5 + t * 56.5)
            y = -28.2 * (1.0 - 0.16 * t)
            z = 18.2 + (t ** 1.35) * 12.2 + t * 2.4
            lead_pts.append((x, y, z))
        add_tube(f"WingLight_{side}", lead_pts, 0.34, segments=8, mat=emit_cyan, parent=root)

        for t_col in (0.32, 0.62, 0.88):
            cx = side * (1.5 + t_col * 53.0)
            z_top = 18.4 + (t_col ** 1.35) * 11.8
            for sy in (-1, 1):
                add_tube(f"WingStrut_{side}_{int(t_col*100)}_{sy}",
                         [(cx - side * 2.5, sy * 20.5, 2.0), (cx, sy * 24.5 * (1.0 - 0.14 * t_col), z_top)],
                         0.55, segments=8, mat=steel_silver, parent=root)

    add_box("CenterSpine", (8.0, 50.0, 2.2), loc=(0.0, 0.0, 19.6), mat=steel_blue, parent=root, uv=None)

    add_box("FrontCanopy", (38.0, 10.0, 0.75), loc=(0.0, -25.8, 9.2), mat=steel_blue, parent=root, uv=None)
    add_box("StationSign", (20.0, 0.55, 2.8), loc=(0.0, -30.9, 10.8), mat=steel_blue, parent=root, uv=None)
    add_box("StationSignGlow", (16.5, 0.25, 1.3), loc=(0.0, -31.22, 10.8), mat=emit_red, parent=root, uv=None)

    add_box("ClockPylon", (2.8, 2.8, 20.0), loc=(34.0, -32.0, 11.5), mat=steel_silver, parent=root, uv=None)
    for sy in (-1, 1):
        add_cyl(f"ClockDial_{sy}", 1.35, 0.25, segments=16,
                loc=(34.0, -32.0 + sy * 1.48, 19.2), rot=(math.pi / 2, 0.0, 0.0), mat=emit_warm, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "xiamen_station.glb"))
    info.update({
        "id": "xiamen_station",
        "name": "厦门火车站·白鹭展翅南站房",
        "x": 1125.2,
        "z": 5501.1,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": -math.radians(-130.0),
        "visRadius": 15000,
        "replaceZones": [],
        "source": "实测 OSM 厦门火车站(1125.2,5501.1)地理坐标 + 白鹭展翅南站房意象 + Blender 5.1 程序化建模",
    })
    return info


def build_haicang_bay_plaza():
    """海沧湾公园：海岸双帆雕塑拱门与滨海玻璃咖啡驿站（海沧区首座地标）"""
    reset_scene()
    root = make_empty("HaicangBayPlaza")

    granite = mat_granite("hcb_granite", 0xd5cfc4, 0x9b9488, rows=5, cols=5, seed=61)
    deck = mat_wood_deck("hcb_deck", 0xa9784a, 0x5c3e24, planks=10, seed=62)
    sail_white = mat_metal_cladding("hcb_sail_white", 0xf6f8fa, 0xc3ced8, cols=4, rows=6, seed=63)
    steel_blue = make_mat("hcb_steel_blue", 0x1e6091, roughness=0.3, metallic=0.68)
    steel_chrome = make_mat("hcb_chrome", 0xdce4ec, roughness=0.2, metallic=0.85)
    glass = mat_curtain_wall("hcb_glass", 0x2b7598, 0xd4dde5, cols=6, rows=4, seed=64)
    umbrella_coral = make_mat("hcb_coral", 0xe86b4a, roughness=0.58)
    umbrella_teal = make_mat("hcb_teal", 0x2aa8a8, roughness=0.58)
    emit_cafe = make_mat("emit_night_hcb_cafe", 0xffe0a0, roughness=0.3, emission=0xffca6b, emission_strength=2.4)
    emit_sail = make_mat("emit_night_hcb_sail", 0x6ee4ff, roughness=0.25, emission=0x45ccff, emission_strength=2.2)

    add_cyl("GraniteBase", 18.5, 3.2, segments=28, loc=(0.0, 0.0, -0.8), mat=granite, parent=root)
    add_cyl("TimberDeck", 16.2, 0.45, segments=28, loc=(0.0, 0.0, 1.02), mat=deck, parent=root)
    for k in range(3):
        add_box(f"SeaStep_{k}", (1.8, 18.0 - k * 1.4, 0.35),
                loc=(15.5 + k * 1.6, 0.0, 0.8 - k * 0.32), mat=deck, parent=root, uv=None)

    def make_sail(name, x0, y0, height, chord, yaw, bend):
        nx, nz = 7, 14
        grid = []
        cy, sy = math.cos(yaw), math.sin(yaw)
        for iz in range(nz):
            t = iz / (nz - 1)
            z = 1.2 + t * height
            w = chord * (0.28 + 0.72 * math.sin(t * math.pi * 0.72)) * (1.0 - 0.65 * (t ** 2.2))
            curve_y = math.sin(t * math.pi) * bend
            row = []
            for ix in range(nx):
                u = (ix / (nx - 1)) * 2.0 - 1.0
                lx = u * w * 0.5
                ly = curve_y + (1.0 - u * u) * (1.6 * math.sin(t * math.pi))
                wx = x0 + lx * cy - ly * sy
                wy = y0 + lx * sy + ly * cy
                row.append((wx, wy, z))
            grid.append(row)
        add_surface_grid(name, grid, mat=sail_white, smooth=True, thickness=0.38, parent=root)

    make_sail("MainWindSail", 2.0, 3.8, 28.0, 11.5, math.radians(-18), 3.2)
    make_sail("SecondarySail", 4.5, -5.2, 21.5, 9.2, math.radians(22), -2.6)

    add_tube("MainMast", [(0.8, 1.2, 1.0), (1.8, 3.6, 15.0), (4.2, 6.2, 29.8)], 0.38, segments=10, mat=steel_chrome, parent=root)
    add_tube("SubMast", [(3.5, -2.5, 1.0), (4.6, -5.0, 12.0), (6.5, -7.2, 23.0)], 0.30, segments=10, mat=steel_chrome, parent=root)
    add_tube("MastCrossArch", [(1.6, 3.4, 14.5), (3.2, -0.5, 17.5), (4.5, -4.8, 12.8)], 0.24, segments=8, mat=steel_blue, parent=root)
    add_tube("SailGlowA", [(0.8, 1.2, 2.0), (2.2, 4.0, 15.5), (4.4, 6.4, 29.5)], 0.18, segments=6, mat=emit_sail, parent=root)
    add_tube("SailGlowB", [(3.5, -2.5, 2.0), (4.8, -5.2, 12.2), (6.6, -7.3, 22.8)], 0.15, segments=6, mat=emit_sail, parent=root)
    for pt_a, pt_b in [
        ((4.2, 6.2, 28.5), (12.5, 9.5, 1.2)),
        ((4.2, 6.2, 28.5), (-5.5, 11.5, 1.2)),
        ((6.5, -7.2, 22.0), (12.5, -10.0, 1.2)),
    ]:
        add_tube(f"Cable_{int(pt_b[0])}_{int(pt_b[1])}", [pt_a, pt_b], 0.06, segments=6, mat=steel_chrome, parent=root)

    add_box("CafeCore", (9.5, 13.5, 4.4), loc=(-8.5, 0.0, 3.4), mat=glass, parent=root)
    add_box("CafeGlowFront", (0.22, 11.8, 2.8), loc=(-3.65, 0.0, 3.4), mat=emit_cafe, parent=root, uv=None)
    add_box("CafeRoof", (12.8, 16.5, 0.55), loc=(-7.8, 0.0, 5.9), mat=sail_white, parent=root, uv=None)
    add_box("CafeBlueTrim", (13.0, 16.7, 0.28), loc=(-7.8, 0.0, 5.55), mat=steel_blue, parent=root, uv=None)
    for iy in range(-6, 7, 2):
        add_box(f"PergolaBeam_{iy}", (4.5, 0.22, 0.35), loc=(-1.2, float(iy), 5.65), mat=deck, parent=root, uv=None)
    for k, (ux, uy, umat) in enumerate([(-0.5, 8.8, umbrella_coral), (3.5, 10.2, umbrella_teal), (-0.5, -9.2, umbrella_teal), (4.0, -10.5, umbrella_coral)]):
        add_cyl(f"UmbPole_{k}", 0.06, 2.9, segments=8, loc=(ux, uy, 2.6), mat=steel_chrome, parent=root, uv=None)
        add_cyl(f"UmbTop_{k}", 1.75, 0.45, segments=10, loc=(ux, uy, 3.95), mat=umat, parent=root, uv=None)
        add_cyl(f"Table_{k}", 0.58, 0.85, segments=10, loc=(ux, uy, 1.65), mat=deck, parent=root, uv=None)

    for i in range(12):
        ang = i * (2 * math.pi / 12)
        bx, by = 15.2 * math.cos(ang), 15.2 * math.sin(ang)
        add_cyl(f"Bollard_{i}", 0.14, 1.0, segments=8, loc=(bx, by, 1.7), mat=steel_blue, parent=root, uv=None)
        add_sphere(f"BollardLamp_{i}", 0.16, u_segs=8, v_segs=6, loc=(bx, by, 2.28), mat=emit_cafe, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "haicang_bay_plaza.glb"))
    info.update({
        "id": "haicang_bay_plaza",
        "name": "海沧湾公园·海岸双帆广场",
        "x": -6538.6,
        "z": 4787.5,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": math.radians(15),
        "visRadius": 14000,
        "replaceZones": [],
        "source": "实测 OSM 海沧湾公园(-6538.6,4787.5)绿地坐标 + 厦利福尼亚滨海风帆驿站意象 + Blender 5.1 程序化建模",
    })
    return info


def build_tongan_fantian_temple():
    """同安梵天寺：千年古刹大雄宝殿、三门牌坊与宋代八角花岗岩婆罗门佛塔（同安区首座地标）"""
    reset_scene()
    root = make_empty("TonganFantianTemple")

    granite = mat_granite("ft_granite", 0xb8b1a4, 0x7d776c, rows=6, cols=6, seed=71)
    stone_pagoda = mat_granite("ft_pagoda_stone", 0xa8a196, 0x6f695f, rows=8, cols=6, seed=72)
    brick = mat_minnan_brick("ft_brick", 0xa83b28, 0xd8cfc2, rows=12, cols=6, seed=73)
    pillar_red = make_mat("ft_vermilion", 0x9e221b, roughness=0.42)
    tile_orange = mat_roof_tile("ft_tile_orange", 0xd47620, 0x87440f, cols=16, rows=12, seed=74)
    gold = make_mat("ft_gold", 0xe5b842, roughness=0.25, metallic=0.82)
    bronze = make_mat("ft_bronze", 0x5c4732, roughness=0.38, metallic=0.72)
    emit_lantern = make_mat("emit_night_ft_lantern", 0xffc864, roughness=0.3, emission=0xffb038, emission_strength=2.8)

    add_box("TempleTerrace", (52.0, 44.0, 6.0), loc=(0.0, 0.0, -0.5), mat=granite, parent=root)
    add_box("UpperHallPlatform", (32.0, 22.0, 1.8), loc=(0.0, 6.5, 3.4), mat=granite, parent=root)
    for st in range(5):
        add_box(f"HallStep_{st}", (10.5, 1.4, 0.36), loc=(0.0, -5.2 - st * 1.1, 4.1 - st * 0.36), mat=granite, parent=root, uv=None)

    add_box("HallWalls", (24.0, 15.0, 8.2), loc=(0.0, 6.5, 8.4), mat=brick, parent=root)
    for ix in (-6.5, 0.0, 6.5):
        add_box(f"HallDoorGlow_{int(ix)}", (3.2 if ix == 0 else 2.2, 0.24, 4.4),
                loc=(ix, -1.12, 6.6), mat=emit_lantern, parent=root, uv=None)
    for ix in (-12.5, -7.5, -2.5, 2.5, 7.5, 12.5):
        for sy in (-1, 1):
            add_cyl(f"Col_{int(ix)}_{sy}", 0.42, 7.8, segments=12,
                    loc=(float(ix), 6.5 + sy * 8.6, 8.2), mat=pillar_red, parent=root, uv=None)
    add_minnan_roof("HallLowerRoof", 29.0, 20.0, 12.2, 4.2, eave_overhang=2.8, ridge_ratio=0.72,
                    roof_mat=tile_orange, ridge_mat=gold, loc=(0.0, 6.5, 0.0), parent=root)
    add_box("HallUpperCore", (18.0, 10.5, 3.6), loc=(0.0, 6.5, 16.4), mat=brick, parent=root)
    add_box("UpperClerestoryGlow", (14.0, 0.22, 1.2), loc=(0.0, 1.12, 16.4), mat=emit_lantern, parent=root, uv=None)
    add_minnan_roof("HallUpperRoof", 21.5, 13.8, 18.0, 5.2, eave_overhang=2.4, ridge_ratio=0.58,
                    roof_mat=tile_orange, ridge_mat=gold, loc=(0.0, 6.5, 0.0), parent=root)
    add_sphere("RidgeFinial", 0.72, u_segs=12, v_segs=8, loc=(0.0, 6.5, 23.6), mat=gold, parent=root, uv=None)

    px, py = 19.5, -6.5
    add_prism("PagodaBase", [(3.8 * math.cos(i * math.pi / 4), 3.8 * math.sin(i * math.pi / 4)) for i in range(8)],
              2.4, 5.2, mat=stone_pagoda, loc=(px, py, 0.0), parent=root)
    z_cur = 5.2
    for tier in range(5):
        r_body = 2.85 - tier * 0.36
        h_tier = 3.4 - tier * 0.25
        r_eave = r_body + 1.05
        pts_body = [(r_body * math.cos(i * math.pi / 4), r_body * math.sin(i * math.pi / 4)) for i in range(8)]
        add_prism(f"PagodaShaft_{tier}", pts_body, z_cur, z_cur + h_tier, mat=stone_pagoda, loc=(px, py, 0.0), parent=root)
        ring_lo = _circle_ring(r_eave, z_cur + h_tier - 0.15, segs=8, cx=px, cy=py)
        ring_hi = _circle_ring(r_body * 0.92, z_cur + h_tier + 0.85, segs=8, cx=px, cy=py)
        add_loft(f"PagodaEave_{tier}", [ring_lo, ring_hi], mat=stone_pagoda, smooth=False, parent=root, uv=None)
        for side_i in range(4):
            ang = side_i * math.pi / 2
            add_box(f"PagodaNiche_{tier}_{side_i}", (0.55, 0.22, 1.1),
                    loc=(px + (r_body + 0.06) * math.cos(ang), py + (r_body + 0.06) * math.sin(ang), z_cur + h_tier * 0.5),
                    rot=(0.0, 0.0, ang + math.pi / 2), mat=emit_lantern, parent=root, uv=None)
        z_cur += h_tier + 0.72
    add_cyl("PagodaSpire", 0.18, 4.2, segments=10, loc=(px, py, z_cur + 2.0), mat=gold, parent=root, uv=None)
    add_sphere("PagodaLotus", 0.55, u_segs=10, v_segs=8, loc=(px, py, z_cur + 0.4), mat=gold, parent=root, uv=None)

    add_cyl("IncenseBase", 1.35, 1.2, segments=12, loc=(0.0, -10.5, 3.1), mat=granite, parent=root, uv=None)
    add_cyl("IncenseCauldron", 1.05, 1.8, segments=12, loc=(0.0, -10.5, 4.5), mat=bronze, parent=root, uv=None)
    for gx in (-6.5, -2.5, 2.5, 6.5):
        add_cyl(f"GatePillar_{int(gx*10)}", 0.38, 6.8, segments=10, loc=(gx, -19.5, 5.9), mat=pillar_red, parent=root, uv=None)
    add_box("GateBeam", (15.5, 1.2, 1.1), loc=(0.0, -19.5, 8.8), mat=pillar_red, parent=root, uv=None)
    add_box("GatePlaque", (4.2, 0.35, 1.4), loc=(0.0, -20.15, 8.8), mat=gold, parent=root, uv=None)
    add_minnan_roof("GateRoof", 17.5, 4.8, 9.3, 3.0, eave_overhang=1.4, ridge_ratio=0.65,
                    roof_mat=tile_orange, ridge_mat=gold, loc=(0.0, -19.5, 0.0), parent=root)
    for lx in (-5.0, 5.0):
        add_sphere(f"GateLantern_{int(lx)}", 0.52, u_segs=10, v_segs=8, loc=(lx, -20.2, 7.2), mat=emit_lantern, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "tongan_fantian_temple.glb"))
    info.update({
        "id": "tongan_fantian_temple",
        "name": "同安梵天寺·千年古刹与婆罗门佛塔",
        "x": 5405.4,
        "z": -24675.1,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": math.radians(18),
        "visRadius": 16000,
        "replaceZones": [],
        "source": "实测 OSM 同安梵天寺(5405.4,-24675.1)绿地坐标 + 闽南古刹与宋代婆罗门佛塔意象 + Blender 5.1 程序化建模",
    })
    return info


def build_tongan_film_city():
    """同安影视城：太和殿皇宫红墙金瓦建筑群与汉白玉须弥座（同安区）"""
    reset_scene()
    root = make_empty("TonganFilmCity")

    marble = mat_granite("tfc_marble", 0xe8e4dc, 0xbab3a6, rows=6, cols=6, seed=76)
    red_wall = mat_minnan_brick("tfc_red_wall", 0x9c241d, 0x7a1c17, rows=12, cols=8, seed=77)
    pillar_crimson = make_mat("tfc_crimson", 0xa81d18, roughness=0.40)
    tile_imperial = mat_roof_tile("tfc_gold_tile", 0xe5a81c, 0x99690b, cols=18, rows=14, seed=78)
    frieze_teal = make_mat("tfc_frieze", 0x1d686b, roughness=0.45)
    gold = make_mat("tfc_gold", 0xf2c144, roughness=0.22, metallic=0.85)
    emit_palace = make_mat("emit_night_tfc_palace", 0xffd678, roughness=0.3, emission=0xffbe45, emission_strength=2.6)

    add_box("TerraceGround", (52.0, 42.0, 4.0), loc=(0.0, 0.0, -1.5), mat=marble, parent=root)
    tiers = [(46.0, 34.0, 1.8, 1.4), (40.0, 28.0, 1.6, 3.1), (34.0, 22.0, 1.5, 4.65)]
    for idx, (tw, td, th, tz) in enumerate(tiers):
        add_box(f"MarbleTier_{idx}", (tw, td, th), loc=(0.0, 2.0, tz), mat=marble, parent=root)
        for ix in range(-int(tw // 2) + 2, int(tw // 2), 4):
            add_box(f"BalPost_{idx}_{ix}", (0.35, 0.35, 1.15),
                    loc=(float(ix), 2.0 - td * 0.5 + 0.35, tz + th * 0.5 + 0.55), mat=marble, parent=root, uv=None)
        add_box(f"BalRail_{idx}", (tw - 1.0, 0.25, 0.25),
                loc=(0.0, 2.0 - td * 0.5 + 0.35, tz + th * 0.5 + 0.95), mat=marble, parent=root, uv=None)

    add_box("ImperialRamp", (5.8, 12.5, 1.0), loc=(0.0, -15.5, 2.7), rot=(math.radians(24), 0.0, 0.0), mat=marble, parent=root, uv=None)
    add_box("ImperialDragonPlaque", (3.2, 10.5, 0.3), loc=(0.0, -15.5, 3.25), rot=(math.radians(24), 0.0, 0.0), mat=gold, parent=root, uv=None)

    add_box("PalaceBody", (28.0, 16.5, 8.6), loc=(0.0, 2.0, 9.7), mat=red_wall, parent=root)
    add_box("ImperialFrieze", (29.2, 17.7, 1.4), loc=(0.0, 2.0, 13.6), mat=frieze_teal, parent=root, uv=None)
    for ix in (-9.0, -4.5, 0.0, 4.5, 9.0):
        add_box(f"PalaceWin_{int(ix*10)}", (2.6, 0.24, 5.2),
                loc=(ix, -6.38, 8.6), mat=emit_palace, parent=root, uv=None)
    for ix in (-14.5, -10.5, -6.5, -2.5, 2.5, 6.5, 10.5, 14.5):
        for sy in (-1, 1):
            add_cyl(f"PalaceCol_{int(ix*10)}_{sy}", 0.46, 8.6, segments=12,
                    loc=(ix, 2.0 + sy * 9.0, 9.7), mat=pillar_crimson, parent=root, uv=None)
    add_minnan_roof("PalaceLowerRoof", 34.5, 22.5, 14.2, 4.4, eave_overhang=3.0, ridge_ratio=0.76,
                    roof_mat=tile_imperial, ridge_mat=gold, loc=(0.0, 2.0, 0.0), parent=root)
    add_box("PalaceUpperCore", (22.0, 12.0, 3.8), loc=(0.0, 2.0, 18.4), mat=frieze_teal, parent=root)
    add_box("PalaceUpperGlow", (18.0, 0.22, 1.3), loc=(0.0, -4.12, 18.5), mat=emit_palace, parent=root, uv=None)
    add_minnan_roof("PalaceUpperRoof", 26.5, 16.0, 20.0, 5.8, eave_overhang=2.6, ridge_ratio=0.62,
                    roof_mat=tile_imperial, ridge_mat=gold, loc=(0.0, 2.0, 0.0), parent=root)
    for sx in (-1, 1):
        add_box(f"Chiwen_{sx}", (0.85, 0.85, 1.8), loc=(sx * 8.2, 2.0, 26.2), mat=gold, parent=root, uv=None)

    for sx in (-1, 1):
        tx, ty = sx * 21.5, -15.5
        add_box(f"WallBastion_{sx}", (7.2, 7.2, 6.0), loc=(tx, ty, 3.0), mat=red_wall, parent=root)
        add_box(f"WatchTower_{sx}", (5.4, 5.4, 4.2), loc=(tx, ty, 8.0), mat=pillar_crimson, parent=root)
        add_box(f"WatchGlow_{sx}", (3.4, 0.22, 2.0), loc=(tx, ty - 2.82, 8.0), mat=emit_palace, parent=root, uv=None)
        add_minnan_roof(f"WatchRoof_{sx}", 7.4, 7.4, 10.0, 3.6, eave_overhang=1.2, ridge_ratio=0.35,
                        roof_mat=tile_imperial, ridge_mat=gold, loc=(tx, ty, 0.0), parent=root)

    info = export_glb(os.path.join(OUT_DIR, "tongan_film_city.glb"))
    info.update({
        "id": "tongan_film_city",
        "name": "同安影视城·太和殿皇宫建筑群",
        "x": 5948.0,
        "z": -24668.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": math.radians(-22),
        "visRadius": 16000,
        "replaceZones": [],
        "source": "实测 OSM 同安影视城东侧净空区(5948.0,-24668.0, 距机动车道38.3m) + 太和殿皇宫影视基地意象 + Blender 5.1 程序化建模",
    })
    return info


def build_dongdu_ferry_terminal():
    """东渡邮轮中心·厦鼓码头海浪弧顶候船大厅（湖里区）"""
    reset_scene()
    root = make_empty("DongduFerryTerminal")

    quay_stone = mat_granite("dd_quay", 0xc8c5bc, 0x8e8b82, rows=6, cols=6, seed=81)
    wave_white = mat_metal_cladding("dd_wave_white", 0xf2f5f8, 0xb0bcc8, cols=8, rows=8, seed=82)
    marine_blue = make_mat("dd_marine_blue", 0x16568e, roughness=0.32, metallic=0.62)
    steel_silver = make_mat("dd_steel", 0xd6dfe7, roughness=0.25, metallic=0.75)
    curtain = mat_curtain_wall("dd_curtain", 0x22668e, 0xcbd7e0, cols=8, rows=4, seed=83)
    emit_hall = make_mat("emit_night_dd_hall", 0xffe2a6, roughness=0.3, emission=0xffcf70, emission_strength=2.4)
    emit_cyan = make_mat("emit_night_dd_cyan", 0x70e4ff, roughness=0.25, emission=0x3cc8ff, emission_strength=2.5)

    add_box("QuayPlinth", (19.0, 34.0, 3.2), loc=(0.0, 0.0, -0.8), mat=quay_stone, parent=root)
    add_box("WaitingHall", (14.5, 28.0, 8.6), loc=(0.8, 0.0, 5.1), mat=curtain, parent=root)
    for sx, xp in ((-1, -6.58), (1, 8.18)):
        for zb in (3.2, 6.8):
            add_box(f"HallGlow_{sx}_{int(zb*10)}", (0.22, 24.5, 1.55),
                    loc=(xp, 0.0, zb), mat=emit_hall, parent=root, uv=None)
        for iy in range(-12, 13, 4):
            add_box(f"HallFin_{sx}_{iy}", (0.45, 0.28, 8.6),
                    loc=(xp + sx * 0.1, float(iy), 5.1), mat=steel_silver, parent=root, uv=None)

    nx, ny = 9, 17
    grid = []
    for ix in range(nx):
        u = (ix / (nx - 1)) * 2.0 - 1.0
        x = u * 11.2
        row = []
        for iy in range(ny):
            v = (iy / (ny - 1)) * 2.0 - 1.0
            y = v * 19.0
            wave = math.cos(v * math.pi * 1.5) * 1.85 + (1.0 - u) * 2.1
            z = 10.0 + wave + (1.0 - u * u) * 0.9
            row.append((x, y, z))
        grid.append(row)
    add_surface_grid("WaveCanopyRoof", grid, mat=wave_white, smooth=True, thickness=0.9, parent=root)

    pts_sea = []
    for iy in range(ny):
        v = (iy / (ny - 1)) * 2.0 - 1.0
        y = v * 19.0
        z = 9.5 + math.cos(v * math.pi * 1.5) * 1.85 + 4.2
        pts_sea.append((-11.3, y, z))
    add_tube("WaveGlowStrip", pts_sea, 0.28, segments=8, mat=emit_cyan, parent=root)
    for iy in (-14, -7, 0, 7, 14):
        v = iy / 19.0
        zt = 9.8 + math.cos(v * math.pi * 1.5) * 1.85 + 3.8
        add_tube(f"SeaCol_{iy}", [(-8.2, float(iy), 0.8), (-10.2, float(iy), zt)], 0.36, segments=8, mat=steel_silver, parent=root)

    add_box("GangwayRoof", (5.5, 6.2, 0.45), loc=(-9.2, -5.0, 4.6), mat=marine_blue, parent=root, uv=None)
    add_box("TerminalSign", (0.5, 15.0, 2.2), loc=(-10.8, 0.0, 11.4), mat=marine_blue, parent=root, uv=None)
    add_box("TerminalSignGlow", (0.22, 12.8, 0.95), loc=(-11.12, 0.0, 11.4), mat=emit_cyan, parent=root, uv=None)

    add_cyl("BeaconTower", 1.15, 17.5, segments=14, loc=(-6.5, 15.8, 9.5), mat=wave_white, parent=root, uv=None)
    add_cyl("BeaconBand", 1.28, 1.8, segments=14, loc=(-6.5, 15.8, 15.2), mat=marine_blue, parent=root, uv=None)
    add_sphere("BeaconLight", 0.72, u_segs=10, v_segs=8, loc=(-6.5, 15.8, 18.8), mat=emit_cyan, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "dongdu_ferry_terminal.glb"))
    info.update({
        "id": "dongdu_ferry_terminal",
        "name": "东渡邮轮中心·厦鼓码头候船大厅",
        "x": -3042.0,
        "z": 4138.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": math.radians(13),
        "visRadius": 14000,
        "replaceZones": [],
        "source": "实测 OSM 东渡客运码头岸线(-3042.0,4138.0, 避让内部车道与登船区) + 海浪弧顶候船大厅意象 + Blender 5.1 程序化建模",
    })
    return info


def build_sanqiutian_pier():
    """鼓浪屿三丘田码头：南洋红砖拱券候船亭、复古钟楼灯塔与海滨大钢琴雕塑（鼓浪屿）"""
    reset_scene()
    root = make_empty("SanqiutianPier")

    granite = mat_granite("sqt_granite", 0xc8c0b3, 0x8e8679, rows=5, cols=5, seed=85)
    deck = mat_wood_deck("sqt_deck", 0x9c6e44, 0x52361f, planks=10, seed=86)
    brick = mat_minnan_brick("sqt_brick", 0xae4330, 0xd9cfc1, rows=12, cols=6, seed=87)
    stucco = make_mat("sqt_stucco", 0xf4ece0, roughness=0.65)
    tile_coral = mat_roof_tile("sqt_tile_coral", 0xc44b2b, 0x7d2c16, cols=14, rows=10, seed=88)
    copper_patina = make_mat("sqt_copper", 0x4b8a78, roughness=0.38, metallic=0.65)
    piano_white = make_mat("sqt_piano_white", 0xf7f8fa, roughness=0.14, metallic=0.1)
    piano_black = make_mat("sqt_piano_black", 0x16181d, roughness=0.22, metallic=0.15)
    gold = make_mat("sqt_gold", 0xe8bd52, roughness=0.25, metallic=0.8)
    emit_warm = make_mat("emit_night_sqt_warm", 0xffdfa0, roughness=0.3, emission=0xffc766, emission_strength=2.6)

    add_box("PierPlinth", (24.0, 18.0, 3.0), loc=(0.0, 0.0, -0.7), mat=granite, parent=root)
    add_box("PromenadeDeck", (22.5, 16.5, 0.35), loc=(0.0, 0.0, 0.96), mat=deck, parent=root)

    add_box("PavilionCore", (14.0, 8.6, 5.4), loc=(-2.5, -1.8, 3.8), mat=brick, parent=root)
    for ix in (-9.2, -5.8, -2.5, 0.8, 4.2):
        add_box(f"ArcadePier_{int(ix*10)}", (0.75, 0.75, 5.4), loc=(ix, 3.4, 3.8), mat=stucco, parent=root, uv=None)
    add_box("ArcadeBeam", (14.6, 1.2, 1.1), loc=(-2.5, 3.4, 6.2), mat=stucco, parent=root, uv=None)
    for ix in (-7.2, -2.5, 2.2):
        add_box(f"ArchWinGlow_{int(ix*10)}", (2.2, 0.22, 3.2), loc=(ix, 2.62, 3.6), mat=emit_warm, parent=root, uv=None)
        add_box(f"ArchWinBack_{int(ix*10)}", (2.2, 0.22, 3.0), loc=(ix, -6.22, 3.6), mat=emit_warm, parent=root, uv=None)
    add_box("RoofCornice", (15.8, 11.8, 0.55), loc=(-2.5, -1.2, 6.75), mat=stucco, parent=root, uv=None)
    add_minnan_roof("PavilionRoof", 16.4, 12.4, 7.0, 3.6, eave_overhang=1.1, ridge_ratio=0.68,
                    roof_mat=tile_coral, ridge_mat=stucco, loc=(-2.5, -1.2, 0.0), parent=root)

    tx, ty = -9.6, 1.5
    add_box("TurretBase", (4.0, 4.0, 10.5), loc=(tx, ty, 6.2), mat=brick, parent=root)
    add_box("TurretCornice", (4.6, 4.6, 0.6), loc=(tx, ty, 11.4), mat=stucco, parent=root, uv=None)
    for dx, dy, rz in ((0, 2.08, 0), (0, -2.08, 0), (2.08, 0, math.pi / 2), (-2.08, 0, math.pi / 2)):
        add_cyl(f"ClockFace_{int(dx*10)}_{int(dy*10)}", 0.88, 0.22, segments=16,
                loc=(tx + dx, ty + dy, 9.6), rot=(math.pi / 2, 0.0, rz), mat=emit_warm, parent=root, uv=None)
    pts_oct = [(1.75 * math.cos(i * math.pi / 4), 1.75 * math.sin(i * math.pi / 4)) for i in range(8)]
    add_prism("LanternRoom", pts_oct, 11.7, 13.8, mat=emit_warm, loc=(tx, ty, 0.0), parent=root)
    add_sphere("CopperDome", 1.95, u_segs=16, v_segs=10, loc=(tx, ty, 13.9), scale=(1.0, 1.0, 1.15), mat=copper_patina, parent=root, uv=None)
    add_cyl("DomeSpire", 0.08, 2.0, segments=8, loc=(tx, ty, 16.5), mat=gold, parent=root, uv=None)

    px, py = 7.6, 2.4
    add_cyl("PianoPedestal", 3.6, 0.5, segments=20, loc=(px, py, 1.35), mat=granite, parent=root, uv=None)
    piano_pts = [(-1.4, -1.5), (1.4, -1.5), (1.4, -0.3), (1.2, 0.8), (0.6, 1.9), (-0.4, 2.3), (-1.2, 1.7), (-1.4, 0.4)]
    add_prism("PianoBody", piano_pts, 2.55, 3.25, mat=piano_white, loc=(px, py, 0.0), parent=root)
    for lx, ly in ((-1.1, -1.2), (1.1, -1.2), (-0.2, 1.8)):
        add_cyl(f"PianoLeg_{int(lx*10)}_{int(ly*10)}", 0.11, 1.1, segments=8, loc=(px + lx, py + ly, 2.05), mat=piano_white, parent=root, uv=None)
    add_box("WhiteKeys", (2.5, 0.55, 0.14), loc=(px, py - 1.55, 2.75), mat=piano_white, parent=root, uv=None)
    for kx in range(-5, 6):
        if kx % 3 == 0:
            continue
        add_box(f"BlackKey_{kx}", (0.11, 0.34, 0.10), loc=(px + kx * 0.21, py - 1.44, 2.86), mat=piano_black, parent=root, uv=None)
    add_prism("PianoLid", piano_pts, 0.0, 0.10, mat=piano_white, loc=(px - 0.55, py, 3.85), rot=(0.0, math.radians(-30), 0.0), parent=root)
    add_cyl("LidProp", 0.035, 1.55, segments=6, loc=(px + 0.95, py + 0.4, 3.85), rot=(0.0, math.radians(15), 0.0), mat=gold, parent=root, uv=None)

    for ix in range(-10, 11, 2):
        add_box(f"RailPost_{ix}", (0.18, 0.18, 1.05), loc=(float(ix), 7.8, 1.65), mat=stucco, parent=root, uv=None)
    add_box("RailTop", (21.0, 0.22, 0.16), loc=(0.0, 7.8, 2.15), mat=stucco, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "sanqiutian_pier.glb"))
    info.update({
        "id": "sanqiutian_pier",
        "name": "鼓浪屿三丘田码头·南洋候船亭与海滨大钢琴",
        "x": -3538.0,
        "z": 7420.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": math.radians(-30),
        "visRadius": 12000,
        "replaceZones": [],
        "source": "实测 OSM 鼓浪屿三丘田码头(-3538.0,7420.0)步行广场 + 南洋红砖拱券与钢琴之岛意象 + Blender 5.1 程序化建模",
    })
    return info


def build_xiangan_atc_gtc():
    """翔安国际机场：95m“白鹭”空管塔台（ATC_Tower）与 GTC 综合交通中心双曲飞翼大屋顶（GTC_Roof）"""
    reset_scene()
    root = make_empty("XianganAtcGtc")

    shell_white = mat_metal_cladding("xa_shell_white", 0xf2f5f8, 0xb4c0cc, cols=8, rows=10, seed=91)
    steel_blue = make_mat("xa_steel_blue", 0x1a5388, roughness=0.30, metallic=0.72)
    steel_dark = make_mat("xa_steel_dark", 0x2a3542, roughness=0.35, metallic=0.75)
    cab_glass = mat_curtain_wall("xa_cab_glass", 0x1c6972, 0xbfd0d8, cols=10, rows=3, seed=92)
    skylight = make_mat("xa_skylight", 0x82c4e6, roughness=0.10, metallic=0.22)
    emit_atc = make_mat("emit_night_xa_atc", 0xd8f8ff, roughness=0.25, emission=0x7ee8ff, emission_strength=2.5)
    emit_gtc = make_mat("emit_night_xa_gtc", 0xffe09e, roughness=0.3, emission=0xffc864, emission_strength=2.4)
    emit_red = make_mat("emit_night_xa_beacon", 0xff3030, roughness=0.2, emission=0xff2a2a, emission_strength=4.0)

    atc = make_empty("ATC_Tower", loc=(0.0, 0.0, 0.0), parent=root)
    add_cyl("ATCPodium", 15.5, 7.0, segments=16, loc=(0.0, 0.0, 3.5), mat=shell_white, parent=atc)
    add_cyl("ATCPodiumTrim", 16.0, 1.2, segments=16, loc=(0.0, 0.0, 6.6), mat=steel_blue, parent=atc, uv=None)

    shaft_rings = []
    zs = [6.0, 16.0, 28.0, 42.0, 54.0, 64.0, 72.0, 75.5]
    rads = [8.2, 6.4, 5.3, 4.9, 5.5, 6.8, 9.2, 11.4]
    for z, r in zip(zs, rads):
        shaft_rings.append(_circle_ring(r, z, segs=20))
    add_loft("ATCShaft", shaft_rings, mat=shell_white, smooth=True, parent=atc)

    for k in range(6):
        base_a = k * (2 * math.pi / 6)
        pts = []
        for z, r in zip(zs, rads):
            ang = base_a + (z / 75.0) * 0.42
            pts.append(((r + 0.65) * math.cos(ang), (r + 0.65) * math.sin(ang), z))
        add_tube(f"EgretFin_{k}", pts, 0.48, segments=8, mat=steel_blue, parent=atc)

    add_cyl("CatwalkDeck", 12.8, 1.0, segments=24, loc=(0.0, 0.0, 76.0), mat=steel_dark, parent=atc, uv=None)
    cab_rings = [_circle_ring(10.6, 76.4, segs=24), _circle_ring(13.2, 84.4, segs=24)]
    add_loft("ControlCabGlass", cab_rings, mat=cab_glass, smooth=False, parent=atc)
    add_cyl("ControlRoomGlow", 11.8, 2.2, segments=20, loc=(0.0, 0.0, 80.2), mat=emit_atc, parent=atc, uv=None)
    for k in range(12):
        ang = k * (2 * math.pi / 12)
        p0 = (10.7 * math.cos(ang), 10.7 * math.sin(ang), 76.4)
        p1 = (13.3 * math.cos(ang), 13.3 * math.sin(ang), 84.4)
        add_tube(f"CabMullion_{k}", [p0, p1], 0.24, segments=6, mat=steel_dark, parent=atc)

    roof_rings = [_circle_ring(15.2, 84.4, segs=24), _circle_ring(14.0, 86.2, segs=24), _circle_ring(8.5, 88.0, segs=24)]
    add_loft("ATCRoofCrown", roof_rings, mat=shell_white, smooth=True, parent=atc)
    add_cyl("ATCRoofGlowRing", 15.35, 0.55, segments=24, loc=(0.0, 0.0, 84.6), mat=emit_atc, parent=atc, uv=None)
    add_cyl("RadomePedestal", 2.8, 2.4, segments=14, loc=(0.0, 0.0, 89.0), mat=steel_dark, parent=atc, uv=None)
    add_sphere("RadomeSphere", 3.4, u_segs=18, v_segs=12, loc=(0.0, 0.0, 92.2), mat=shell_white, parent=atc, uv=None)
    add_cyl("AntennaMast", 0.16, 4.0, segments=8, loc=(0.0, 0.0, 96.5), mat=steel_dark, parent=atc, uv=None)
    add_sphere("AviationBeaconTop", 0.58, u_segs=10, v_segs=8, loc=(0.0, 0.0, 98.5), mat=emit_red, parent=atc, uv=None)
    for k in range(4):
        ang = k * math.pi / 2
        add_sphere(f"AviationBeaconRim_{k}", 0.42, u_segs=8, v_segs=6,
                   loc=(14.6 * math.cos(ang), 14.6 * math.sin(ang), 85.4), mat=emit_red, parent=atc, uv=None)

    gtc = make_empty("GTC_Roof", loc=(0.0, 0.0, 0.0), parent=root)
    nx, ny = 15, 17
    grid = []
    for ix in range(nx):
        u = (ix / (nx - 1)) * 2.0 - 1.0
        x = u * 80.0
        row = []
        for iy in range(ny):
            v = (iy / (ny - 1)) * 2.0 - 1.0
            y = v * 91.0
            arch = (1.0 - u * u) * 5.2
            wing_tip = (v * v) * 6.8 * (0.35 + 0.65 * abs(u))
            z = 1.2 + arch + wing_tip
            row.append((x, y, z))
        grid.append(row)
    add_surface_grid("GTCWingCanopy", grid, mat=shell_white, smooth=True, thickness=1.6, parent=gtc)

    add_box("GTCSkylight", (18.0, 148.0, 1.0), loc=(0.0, 0.0, 6.8), mat=skylight, parent=gtc, uv=None)
    for iy in (-72, -48, -24, 0, 24, 48, 72):
        add_box(f"GTCRib_{iy}", (148.0, 1.2, 1.1), loc=(0.0, float(iy), 0.8), mat=steel_blue, parent=gtc, uv=None)
    for sx in (-1, 1):
        pts = []
        for iy in range(ny):
            v = (iy / (ny - 1)) * 2.0 - 1.0
            y = v * 91.0
            z = 1.0 + (v * v) * 6.8
            pts.append((sx * 80.2, y, z))
        add_tube(f"GTCEaveGlow_{sx}", pts, 0.48, segments=8, mat=emit_gtc, parent=gtc)

    info = export_glb(os.path.join(OUT_DIR, "xiangan_atc_gtc.glb"))
    info.update({
        "id": "xiangan_atc_gtc",
        "name": "翔安机场·白鹭95m空管塔台与GTC飞翼屋顶",
        "airportAttach": True,
        "visRadius": 22000,
        "replaceZones": [],
        "source": "基于公开规划资料与游戏模拟布局(frontend/src/airport/layout.ts)挂载 + Blender 5.1 程序化建模",
    })
    return info


BATCH5_BUILDERS = [
    build_xiamen_north_station,
    build_xiamen_station,
    build_haicang_bay_plaza,
    build_tongan_fantian_temple,
    build_tongan_film_city,
    build_dongdu_ferry_terminal,
    build_sanqiutian_pier,
    build_xiangan_atc_gtc,
]


# ==============================================================================
# Batch 6A (4 remaining iconic scenic landmarks -> 34 total landmark GLBs)
# ==============================================================================

def build_gulangyu_shuzhuang():
    """鼓浪屿菽庄花园：四十四桥凌波海桥、渡月亭与钢琴博物馆听涛轩（鼓浪屿）"""
    reset_scene()
    root = make_empty("GulangyuShuzhuang")

    granite = mat_granite("sz_granite", 0xc4bcb0, 0x8a8276, rows=6, cols=6, seed=101)
    cliff_rock = mat_granite("sz_cliff", 0x91887c, 0x625b52, rows=8, cols=8, seed=102)
    brick = mat_minnan_brick("sz_brick", 0xb44c36, 0xded5c8, rows=12, cols=6, seed=103)
    stucco = make_mat("sz_stucco", 0xf5ede0, roughness=0.62)
    tile_green = mat_roof_tile("sz_tile_green", 0x1f7658, 0x134a37, cols=16, rows=12, seed=104)
    tile_red = mat_roof_tile("sz_tile_red", 0xc24c2e, 0x7a2d1a, cols=14, rows=10, seed=105)
    pillar_red = make_mat("sz_pillar", 0x9e251e, roughness=0.45)
    gold = make_mat("sz_gold", 0xe5b948, roughness=0.25, metallic=0.8)
    emit_warm = make_mat("emit_night_sz_warm", 0xffe09c, roughness=0.3, emission=0xffc660, emission_strength=2.6)

    # 1. Hillside coastal garden terrace (+X landward) & Piano Museum Pavilion (听涛轩)
    add_box("GardenTerrace", (22.0, 20.0, 8.0), loc=(10.0, 0.0, -2.5), mat=granite, parent=root)
    add_box("PianoMuseumLower", (15.0, 11.5, 4.8), loc=(11.5, 0.0, 3.9), mat=brick, parent=root)
    add_box("PianoMuseumUpper", (13.5, 10.0, 4.2), loc=(11.5, 0.0, 8.4), mat=stucco, parent=root)
    # Colonial veranda columns & protruding warm museum windows facing sea (-X)
    for iy in (-5.2, -2.6, 0.0, 2.6, 5.2):
        add_cyl(f"VerandaCol_{int(iy*10)}", 0.24, 8.8, segments=10, loc=(3.8, iy, 5.9), mat=stucco, parent=root, uv=None)
    for iy in (-3.6, 0.0, 3.6):
        add_box(f"MusWinLo_{int(iy*10)}", (0.22, 2.0, 2.6), loc=(3.88, iy, 4.0), mat=emit_warm, parent=root, uv=None)
        add_box(f"MusWinHi_{int(iy*10)}", (0.22, 1.9, 2.4), loc=(4.62, iy, 8.4), mat=emit_warm, parent=root, uv=None)
    add_minnan_roof("PianoMuseumRoof", 16.5, 13.0, 10.4, 4.2, eave_overhang=1.8, ridge_ratio=0.65,
                    roof_mat=tile_red, ridge_mat=stucco, loc=(11.5, 0.0, 0.0), parent=root)

    # 2. Iconic Zigzag Granite "Forty-Four Bridges" (四十四桥) winding seaward (-X) over the waves
    bridge_pts = [
        (1.0, 0.0, 1.4),
        (-5.5, 4.2, 1.2),
        (-13.0, 1.5, 1.0),
        (-19.5, -4.8, 0.9),
        (-27.5, -2.2, 1.1),
        (-33.5, 4.0, 1.2),
    ]
    for i in range(len(bridge_pts) - 1):
        x0, y0, z0 = bridge_pts[i]
        x1, y1, z1 = bridge_pts[i + 1]
        mx, my, mz = (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5
        seg_len = math.hypot(x1 - x0, y1 - y0) + 1.2
        ang = math.atan2(y1 - y0, x1 - x0)
        add_box(f"BridgeDeck_{i}", (seg_len, 3.2, 0.65), loc=(mx, my, mz), rot=(0.0, 0.0, ang), mat=granite, parent=root)
        # Low granite side railings along each bridge span
        nx, ny = -math.sin(ang) * 1.45, math.cos(ang) * 1.45
        for sd in (-1, 1):
            add_box(f"BridgeRail_{i}_{sd}", (seg_len, 0.22, 0.85),
                    loc=(mx + sd * nx, my + sd * ny, mz + 0.72), rot=(0.0, 0.0, ang), mat=stucco, parent=root, uv=None)
        # Deep submerged granite bridge piers reaching down to z = -8m
        add_cyl(f"BridgePier_{i}", 0.95, 9.5, segments=10, loc=(x1, y1, z1 - 4.75), mat=granite, parent=root)
        add_sphere(f"BridgeLamp_{i}", 0.26, u_segs=8, v_segs=6, loc=(x1, y1, z1 + 1.45), mat=emit_warm, parent=root, uv=None)

    # 3. Sea-watching Octagonal Pavilion "Duyue Pavilion" (渡月亭) perched at the far seaward bend
    px, py, pz = -34.5, 4.8, 1.2
    add_cyl("SeaRockBase", 6.2, 9.5, segments=12, loc=(px, py, pz - 4.8), mat=cliff_rock, parent=root)
    pts_oct = [(4.6 * math.cos(i * math.pi / 4), 4.6 * math.sin(i * math.pi / 4)) for i in range(8)]
    add_prism("PavilionDeck", pts_oct, pz - 0.3, pz + 0.6, mat=granite, loc=(px, py, 0.0), parent=root)
    for i in range(8):
        ang = i * math.pi / 4
        add_cyl(f"SeaPavCol_{i}", 0.22, 4.4, segments=10,
                loc=(px + 3.6 * math.cos(ang), py + 3.6 * math.sin(ang), pz + 2.8), mat=pillar_red, parent=root, uv=None)
    # Double-tier octagonal upturned emerald-tile pagoda roof
    r1 = [_circle_ring(5.6, pz + 4.9, segs=8, cx=px, cy=py), _circle_ring(3.2, pz + 6.9, segs=8, cx=px, cy=py)]
    add_loft("SeaPavRoofLo", r1, mat=tile_green, smooth=False, parent=root)
    r2 = [_circle_ring(4.1, pz + 7.1, segs=8, cx=px, cy=py), _circle_ring(0.45, pz + 9.8, segs=8, cx=px, cy=py)]
    add_loft("SeaPavRoofHi", r2, mat=tile_green, smooth=False, parent=root)
    add_sphere("SeaPavFinial", 0.45, u_segs=10, v_segs=8, loc=(px, py, pz + 10.1), mat=gold, parent=root, uv=None)
    add_sphere("SeaPavLantern", 0.55, u_segs=10, v_segs=8, loc=(px, py, pz + 4.3), mat=emit_warm, parent=root, uv=None)

    # Garden moon-gate wall near shore entry
    add_box("MoonGateL", (0.7, 3.2, 4.2), loc=(0.5, -3.2, 3.3), mat=stucco, parent=root, uv=None)
    add_box("MoonGateR", (0.7, 3.2, 4.2), loc=(0.5, 3.2, 3.3), mat=stucco, parent=root, uv=None)
    add_box("MoonGateTop", (0.9, 9.6, 1.1), loc=(0.5, 0.0, 5.4), mat=tile_green, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "gulangyu_shuzhuang.glb"))
    info.update({
        "id": "gulangyu_shuzhuang",
        "name": "鼓浪屿菽庄花园·四十四桥与钢琴博物馆",
        "x": -3622.0,
        "z": 8692.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": math.radians(15),
        "visRadius": 12000,
        "replaceZones": [],
        "source": "实测 OSM 鼓浪屿菽庄花园海滨岸线(-3622.0,8692.0) + 四十四桥藏海借景意象 + Blender 5.1 程序化建模",
    })
    return info


def build_jimei_yuanboyuan():
    """集美园博苑：杏林阁——八角七重檐汉唐阁楼宝塔地标（集美区）"""
    reset_scene()
    root = make_empty("JimeiYuanboyuan")

    granite = mat_granite("yby_granite", 0xcfc8bc, 0x918a7e, rows=6, cols=6, seed=111)
    marble = mat_granite("yby_marble", 0xeae5dc, 0xbcb5a8, rows=6, cols=6, seed=112)
    wall_cream = make_mat("yby_cream", 0xf2e9d8, roughness=0.60)
    pillar_red = make_mat("yby_vermilion", 0x9c231c, roughness=0.42)
    tile_jade = mat_roof_tile("yby_tile_jade", 0x1f6e54, 0x124232, cols=16, rows=12, seed=113)
    gold = make_mat("yby_gold", 0xedb83c, roughness=0.22, metallic=0.85)
    emit_warm = make_mat("emit_night_yby_warm", 0xffd880, roughness=0.3, emission=0xffbe4a, emission_strength=2.8)

    # 1. Grand octagonal double-tier Han-Tang stone podium (z = -2.5..4.6m)
    pts_base1 = [(18.5 * math.cos(i * math.pi / 4), 18.5 * math.sin(i * math.pi / 4)) for i in range(8)]
    pts_base2 = [(14.5 * math.cos(i * math.pi / 4), 14.5 * math.sin(i * math.pi / 4)) for i in range(8)]
    add_prism("PodiumLower", pts_base1, -2.5, 2.2, mat=granite, parent=root)
    add_prism("PodiumUpper", pts_base2, 2.2, 4.6, mat=marble, parent=root)
    # 4 cardinal ceremonial staircases
    for side_i in range(4):
        ang = side_i * math.pi / 2
        cx, cy = 16.5 * math.cos(ang), 16.5 * math.sin(ang)
        add_box(f"Stair_{side_i}", (6.5, 5.2, 4.2), loc=(cx, cy, 1.8), rot=(0.0, 0.0, ang), mat=marble, parent=root, uv=None)

    # 2. Octagonal 7-tier Han-Tang Pagoda Tower "Xinglin Pavilion" (杏林阁, z = 4.6..56m)
    z_cur = 4.6
    for tier in range(7):
        r_core = 9.4 - tier * 0.85
        h_tier = 6.2 - tier * 0.38
        r_eave = r_core + 3.4 - tier * 0.22
        pts_core = [(r_core * math.cos(i * math.pi / 4), r_core * math.sin(i * math.pi / 4)) for i in range(8)]
        add_prism(f"TierCore_{tier}", pts_core, z_cur, z_cur + h_tier, mat=wall_cream, parent=root)
        # Vermilion octagonal veranda columns + glowing warm lattice windows on all 8 faces
        for i in range(8):
            ang = i * math.pi / 4
            mid_ang = ang + math.pi / 8
            add_cyl(f"TierCol_{tier}_{i}", 0.30 - tier * 0.02, h_tier, segments=10,
                    loc=((r_core + 0.85) * math.cos(ang), (r_core + 0.85) * math.sin(ang), z_cur + h_tier * 0.5),
                    mat=pillar_red, parent=root, uv=None)
            # Protruding glowing window panel
            wx = (r_core * 0.93 + 0.12) * math.cos(mid_ang)
            wy = (r_core * 0.93 + 0.12) * math.sin(mid_ang)
            add_box(f"TierWin_{tier}_{i}", (r_core * 0.48, 0.24, h_tier * 0.52),
                    loc=(wx, wy, z_cur + h_tier * 0.48), rot=(0.0, 0.0, mid_ang + math.pi / 2),
                    mat=emit_warm, parent=root, uv=None)

        # Upturned octagonal jade-green roof eave
        z_eave0 = z_cur + h_tier - 0.35
        z_eave1 = z_cur + h_tier + 1.85 - tier * 0.08
        ring_out = _circle_ring(r_eave, z_eave0 + 0.45, segs=8)
        ring_mid = _circle_ring((r_eave + r_core) * 0.52, z_eave0 + 0.95, segs=8)
        ring_in = _circle_ring(r_core * 0.88, z_eave1, segs=8)
        add_loft(f"TierRoof_{tier}", [ring_out, ring_mid, ring_in], mat=tile_jade, smooth=False, parent=root)
        # Golden eave tip glow ring on alternate stories
        for i in range(8):
            ang = i * math.pi / 4
            add_sphere(f"EaveLight_{tier}_{i}", 0.28, u_segs=6, v_segs=5,
                       loc=(r_eave * math.cos(ang), r_eave * math.sin(ang), z_eave0 + 0.35),
                       mat=emit_warm, parent=root, uv=None)
        z_cur = z_eave1 - 0.15

    # 3. Crown pyramidal octagonal spire roof & golden finial (reaching ~56m)
    crown_rings = [
        _circle_ring(5.8, z_cur, segs=8),
        _circle_ring(2.8, z_cur + 3.2, segs=8),
        _circle_ring(0.55, z_cur + 6.4, segs=8),
    ]
    add_loft("CrownRoof", crown_rings, mat=tile_jade, smooth=False, parent=root)
    add_cyl("GoldenSpire", 0.26, 6.5, segments=12, loc=(0.0, 0.0, z_cur + 9.2), mat=gold, parent=root, uv=None)
    for k, rz in enumerate((0.95, 0.72, 0.52)):
        add_sphere(f"SpireBead_{k}", rz, u_segs=12, v_segs=8, loc=(0.0, 0.0, z_cur + 6.8 + k * 1.45), mat=gold, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "jimei_yuanboyuan.glb"))
    info.update({
        "id": "jimei_yuanboyuan",
        "name": "集美园博苑·杏林阁宝塔",
        "x": -3185.6,
        "z": -6990.2,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": 0.0,
        "visRadius": 18000,
        "replaceZones": [],
        "source": "实测 OSM 集美园博苑(-3185.6,-6990.2)绿地坐标 + 杏林阁八角重檐汉唐阁楼意象 + Blender 5.1 程序化建模",
    })
    return info


def build_huandao_yefengzhai():
    """环岛路椰风寨：海滨冲浪风帆拱门、加州风救生瞭望塔与冲浪板观浪广场（思明区）"""
    reset_scene()
    root = make_empty("HuandaoYefengzhai")

    deck = mat_wood_deck("yfz_deck", 0xb68452, 0x6b4728, planks=10, seed=121)
    white_steel = mat_metal_cladding("yfz_white", 0xf6f8fa, 0xc2ccd6, cols=4, rows=6, seed=122)
    coral = make_mat("yfz_coral", 0xf06543, roughness=0.45)
    teal = make_mat("yfz_teal", 0x1fb5b0, roughness=0.42)
    mango = make_mat("yfz_mango", 0xffb830, roughness=0.45)
    pink = make_mat("yfz_pink", 0xf26b9c, roughness=0.45)
    wood_post = make_mat("yfz_post", 0x7d5330, roughness=0.68)
    glass = make_mat("yfz_glass", 0x266c8c, roughness=0.10, metallic=0.25)
    emit_warm = make_mat("emit_night_yfz_warm", 0xffe096, roughness=0.3, emission=0xffc254, emission_strength=2.5)
    emit_cyan = make_mat("emit_night_yfz_cyan", 0x72ebff, roughness=0.25, emission=0x40d2ff, emission_strength=2.4)

    # 1. Elevated beachfront timber surf pier deck with deep 5.5m sand pilings (eliminates sloped-beach wedge)
    add_box("BeachDeckRim", (27.8, 19.8, 0.55), loc=(0.0, 0.0, 0.36), mat=wood_post, parent=root)
    add_box("BeachBoardwalk", (27.4, 19.4, 0.32), loc=(0.0, 0.0, 0.78), mat=deck, parent=root)
    for px in (-12.5, -6.25, 0.0, 6.25, 12.5):
        for py in (-8.5, -2.8, 2.8, 8.5):
            add_cyl(f"PierPiling_{int(px*10)}_{int(py*10)}", 0.24, 6.0, segments=8, loc=(px, py, -2.5), mat=wood_post, parent=root, uv=None)
    # Perimeter timber posts & safety railing along seaward sides
    for rx in (-13.2, -9.0, -4.5, 0.0, 4.5, 9.0, 13.2):
        add_box(f"DeckRailPostS_{int(rx*10)}", (0.14, 0.14, 1.05), loc=(rx, -9.45, 1.42), mat=wood_post, parent=root, uv=None)
    add_box("DeckRailTopS", (26.8, 0.12, 0.10), loc=(0.0, -9.45, 1.92), mat=deck, parent=root, uv=None)
    add_box("DeckRailMidS", (26.8, 0.08, 0.08), loc=(0.0, -9.45, 1.45), mat=white_steel, parent=root, uv=None)

    # 2. Twin sweeping 15m coastal surfboard-wave arch ribs + sunlit sail canopy
    for sy in (-3.2, 3.2):
        pts = []
        for i in range(13):
            t = (i / 12) * 2.0 - 1.0  # -1..1 along X
            x = t * 11.5
            z = 0.8 + (1.0 - t * t) * 14.2
            y = sy + math.sin(t * math.pi) * 1.4
            pts.append((x, y, z))
        add_tube(f"WaveArch_{int(sy*10)}", pts, 0.44, segments=10, mat=white_steel, parent=root)
        add_tube(f"WaveArchGlow_{int(sy*10)}", [(p[0], p[1], p[2] - 0.5) for p in pts[2:-2]], 0.16, segments=6, mat=emit_cyan, parent=root)

    # Tensioned colorful sun-sail shades spanning between arches
    for k, (u0, u1, smat) in enumerate([(-0.62, -0.18, coral), (-0.12, 0.32, teal), (0.36, 0.72, mango)]):
        grid = []
        for ix in range(5):
            u = u0 + (u1 - u0) * (ix / 4)
            x = u * 11.5
            z = 0.6 + (1.0 - u * u) * 14.0
            row = []
            for iy in range(4):
                v = (iy / 3) * 2.0 - 1.0
                y = v * 3.4 + math.sin(u * math.pi) * 1.2
                row.append((x, y, z - (1.0 - v * v) * 0.6))
            grid.append(row)
        add_surface_grid(f"SunSail_{k}", grid, mat=smat, smooth=True, thickness=0.14, parent=root)

    # 3. Classic California-Xiamen Beach Lifeguard Watchtower (救生瞭望塔) on east corner
    lx, ly = 10.2, 6.2
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_tube(f"TowerStilt_{sx}_{sy}",
                     [(lx + sx * 1.65, ly + sy * 1.65, 0.7), (lx + sx * 1.25, ly + sy * 1.25, 4.6)],
                     0.14, segments=8, mat=white_steel, parent=root)
    add_box("TowerDeck", (4.2, 4.2, 0.25), loc=(lx, ly, 4.65), mat=deck, parent=root, uv=None)
    add_box("TowerCabin", (2.8, 2.8, 2.5), loc=(lx, ly, 6.0), mat=white_steel, parent=root, uv=None)
    add_box("TowerStripe", (2.88, 2.88, 0.55), loc=(lx, ly, 5.25), mat=coral, parent=root, uv=None)
    add_box("TowerWindows", (2.92, 2.92, 1.05), loc=(lx, ly, 6.4), mat=glass, parent=root, uv=None)
    add_box("TowerRoof", (3.8, 3.8, 0.35), loc=(lx, ly, 7.55), rot=(0.12, 0.0, 0.0), mat=teal, parent=root, uv=None)
    add_sphere("TowerBeacon", 0.28, u_segs=8, v_segs=6, loc=(lx, ly, 8.0), mat=emit_warm, parent=root, uv=None)

    # 4. Surfboard rack & beach coconut-bar kiosk on west corner
    bx, by = -9.6, 5.6
    add_box("BarKiosk", (5.4, 3.6, 3.0), loc=(bx, by, 2.4), mat=white_steel, parent=root, uv=None)
    add_box("BarCounter", (5.8, 1.1, 1.1), loc=(bx, by - 2.1, 1.45), mat=deck, parent=root, uv=None)
    add_box("BarGlow", (4.6, 0.2, 1.1), loc=(bx, by - 1.85, 2.65), mat=emit_warm, parent=root, uv=None)
    add_box("BarRoof", (6.8, 5.2, 0.45), loc=(bx, by - 0.3, 4.2), rot=(0.14, 0.0, 0.0), mat=coral, parent=root, uv=None)

    # Upright vibrant California surfboards lined up on rack!
    board_mats = [coral, teal, mango, pink, teal, coral]
    for idx, bmat in enumerate(board_mats):
        sx = -11.5 + idx * 1.15
        add_sphere(f"Surfboard_{idx}", 0.36, u_segs=10, v_segs=8,
                   loc=(sx, -6.8, 2.25), scale=(0.82, 0.22, 3.8), mat=bmat, parent=root, uv=None)
    add_box("SurfRackBar", (7.2, 0.16, 0.16), loc=(-8.6, -6.5, 1.8), mat=wood_post, parent=root, uv=None)

    # Conical California beach lounge umbrellas & lounger chairs
    for k, (ux, uy, umat) in enumerate([(2.0, -6.8, mango), (7.0, -6.8, teal), (-2.5, -6.8, pink)]):
        add_cyl(f"BeachUmbPole_{k}", 0.05, 2.7, segments=8, loc=(ux, uy, 2.2), mat=white_steel, parent=root, uv=None)
        add_cyl(f"BeachUmbTop_{k}", 1.75, 0.62, segments=12, r_top=0.06, loc=(ux, uy, 3.55), mat=umat, parent=root, uv=None)
        add_cyl(f"BeachUmbCap_{k}", 0.12, 0.14, segments=8, r_top=0.02, loc=(ux, uy, 3.92), mat=white_steel, parent=root, uv=None)
        add_box(f"Lounger_{k}", (1.0, 2.2, 0.32), loc=(ux + 0.8, uy - 0.4, 1.12), mat=white_steel, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "huandao_yefengzhai.glb"))
    info.update({
        "id": "huandao_yefengzhai",
        "name": "环岛路椰风寨·海滨冲浪风帆广场",
        "x": 6505.0,
        "z": 7745.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": math.radians(-45),
        "visRadius": 14000,
        "replaceZones": [],
        "source": "实测 OSM 环岛路椰风寨沙滩(6505.0,7745.0, lc=6 沙滩) + 厦利福尼亚海滨冲浪广场意象 + Blender 5.1 程序化建模",
    })
    return info


def build_wuyuan_wetland_maze():
    """湖里五缘湾湿地公园：水上木栈道迷宫、生态观鸟木亭与黑天鹅荷塘（湖里区）"""
    reset_scene()
    root = make_empty("WuyuanWetlandMaze")

    granite = mat_granite("wwm_granite", 0xb8b3a8, 0x7d7970, rows=6, cols=6, seed=131)
    deck = mat_wood_deck("wwm_deck", 0xa87646, 0x5c3c1e, planks=10, seed=132)
    timber = make_mat("wwm_timber", 0x6e4727, roughness=0.65)
    shingle = mat_roof_tile("wwm_shingle", 0x594230, 0x36271c, cols=14, rows=10, seed=133)
    lagoon = make_mat("wwm_water", 0x1b6d74, roughness=0.08, metallic=0.28)
    reed_green = make_mat("wwm_reed", 0x3b7d3e, roughness=0.72)
    lotus_pink = make_mat("wwm_lotus", 0xf285a8, roughness=0.55)
    swan_black = make_mat("wwm_swan", 0x1a1c22, roughness=0.35)
    swan_beak = make_mat("wwm_beak", 0xd93829, roughness=0.35)
    emit_lantern = make_mat("emit_night_wwm_lantern", 0xffe096, roughness=0.3, emission=0xffc458, emission_strength=2.5)

    # 1. Reflective shallow wetland lagoon basin with stone embankment (40m x 40m)
    add_box("LagoonFoundation", (42.0, 42.0, 3.0), loc=(0.0, 0.0, -1.2), mat=granite, parent=root)
    add_box("LagoonWater", (39.0, 39.0, 0.25), loc=(0.0, 0.0, 0.42), mat=lagoon, parent=root, uv=None)
    # Perimeter stone curbs
    for s in (-1, 1):
        add_box(f"CurbX_{s}", (42.0, 1.4, 0.8), loc=(0.0, s * 20.3, 0.55), mat=granite, parent=root, uv=None)
        add_box(f"CurbY_{s}", (1.4, 39.2, 0.8), loc=(s * 20.3, 0.0, 0.55), mat=granite, parent=root, uv=None)

    # 2. Iconic Zigzag Cypress Wooden Boardwalk Labyrinth over the lagoon
    walkways = [
        ((-19.0, 0.0), (-11.0, 0.0)),
        ((-11.0, 0.0), (-11.0, 11.5)),
        ((-11.0, 11.5), (0.0, 11.5)),
        ((0.0, 11.5), (0.0, 5.5)),
        ((-11.0, 0.0), (-11.0, -12.0)),
        ((-11.0, -12.0), (11.5, -12.0)),
        ((11.5, -12.0), (11.5, 0.0)),
        ((11.5, 0.0), (19.0, 0.0)),
        ((11.5, 0.0), (11.5, 12.0)),
        ((11.5, 12.0), (0.0, 11.5)),
        ((0.0, -12.0), (0.0, -5.5)),
        ((-11.0, 0.0), (-5.5, 0.0)),
        ((11.5, 0.0), (5.5, 0.0)),
    ]
    for idx, ((x0, y0), (x1, y1)) in enumerate(walkways):
        mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5
        length = math.hypot(x1 - x0, y1 - y0) + 2.2
        ang = math.atan2(y1 - y0, x1 - x0)
        add_box(f"Boardwalk_{idx}", (length, 2.3, 0.24), loc=(mx, my, 1.02), rot=(0.0, 0.0, ang), mat=deck, parent=root)
        # Low boardwalk timber stilts & solar post lanterns at junctions
        add_cyl(f"StiltA_{idx}", 0.14, 1.0, segments=6, loc=(x0, y0, 0.52), mat=timber, parent=root, uv=None)
        add_cyl(f"StiltB_{idx}", 0.14, 1.0, segments=6, loc=(x1, y1, 0.52), mat=timber, parent=root, uv=None)

    for k, (lx, ly) in enumerate([(-11, 11.5), (11.5, 12), (-11, -12), (11.5, -12), (-11, 0), (11.5, 0)]):
        add_cyl(f"MazePost_{k}", 0.12, 1.45, segments=8, loc=(lx, ly, 1.75), mat=timber, parent=root, uv=None)
        add_sphere(f"MazeLamp_{k}", 0.20, u_segs=8, v_segs=6, loc=(lx, ly, 2.55), mat=emit_lantern, parent=root, uv=None)

    # 3. Central Two-Story Ecological Birdwatching Timber Pavilion (观鸟木亭)
    pts_hex = [(6.4 * math.cos(i * math.pi / 3), 6.4 * math.sin(i * math.pi / 3)) for i in range(6)]
    add_prism("CentralDeck", pts_hex, 0.5, 1.25, mat=deck, parent=root)
    for i in range(6):
        ang = i * math.pi / 3
        add_cyl(f"PavPillar_{i}", 0.24, 7.6, segments=10,
                loc=(5.2 * math.cos(ang), 5.2 * math.sin(ang), 5.0), mat=timber, parent=root, uv=None)
    # Upper birdwatching gallery floor + wooden handrail
    pts_hex2 = [(5.8 * math.cos(i * math.pi / 3), 5.8 * math.sin(i * math.pi / 3)) for i in range(6)]
    add_prism("UpperDeck", pts_hex2, 4.5, 4.95, mat=deck, parent=root)
    # Double-tier hexagonal timber shingle roof
    r_lo = [_circle_ring(7.4, 5.1, segs=6), _circle_ring(5.0, 6.4, segs=6)]
    add_loft("PavRoofLo", r_lo, mat=shingle, smooth=False, parent=root)
    r_hi = [_circle_ring(6.8, 8.6, segs=6), _circle_ring(0.5, 11.8, segs=6)]
    add_loft("PavRoofHi", r_hi, mat=shingle, smooth=False, parent=root)
    add_sphere("PavLanternLo", 0.45, u_segs=8, v_segs=6, loc=(0.0, 0.0, 3.8), mat=emit_lantern, parent=root, uv=None)
    add_sphere("PavLanternHi", 0.48, u_segs=8, v_segs=6, loc=(0.0, 0.0, 7.8), mat=emit_lantern, parent=root, uv=None)

    # 4. Wetland reed clusters, blooming water lilies & 3 signature Wuyuan Bay Black Swans (黑天鹅)
    for k, (rx, ry) in enumerate([(-15.5, 14.5), (-15.5, -15.0), (15.5, 15.0), (15.5, -14.5), (-5.5, 6.5), (6.5, -6.5)]):
        for j in range(5):
            ang = j * 1.25 + k
            add_cyl(f"Reed_{k}_{j}", 0.08, 1.8 + (j % 3) * 0.4, segments=5,
                    loc=(rx + math.cos(ang) * 0.9, ry + math.sin(ang) * 0.9, 1.2),
                    rot=(0.12 * math.cos(ang), 0.12 * math.sin(ang), 0.0), mat=reed_green, parent=root, uv=None)
        add_cyl(f"LilyPad_{k}", 0.65, 0.08, segments=10, loc=(rx + 1.6, ry - 1.2, 0.56), mat=reed_green, parent=root, uv=None)
        add_sphere(f"Lotus_{k}", 0.24, u_segs=8, v_segs=6, loc=(rx + 1.6, ry - 1.2, 0.72), mat=lotus_pink, parent=root, uv=None)

    for k, (sx, sy, syaw) in enumerate([(-5.2, -5.8, 0.6), (5.8, 6.2, -2.1), (-15.0, 6.0, 1.2)]):
        sw = make_empty(f"BlackSwan_{k}", loc=(sx, sy, 0.56), parent=root)
        sw.rotation_euler = (0.0, 0.0, syaw)
        add_sphere(f"SwanBody_{k}", 0.52, u_segs=10, v_segs=8, loc=(0.0, 0.0, 0.25), scale=(1.45, 0.78, 0.75), mat=swan_black, parent=sw, uv=None)
        add_tube(f"SwanNeck_{k}", [(0.52, 0.0, 0.42), (0.78, 0.0, 0.85), (0.92, 0.0, 1.05), (1.06, 0.0, 0.96)], 0.09, segments=6, mat=swan_black, parent=sw)
        add_box(f"SwanBeak_{k}", (0.22, 0.09, 0.08), loc=(1.18, 0.0, 0.94), mat=swan_beak, parent=sw, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "wuyuan_wetland_maze.glb"))
    info.update({
        "id": "wuyuan_wetland_maze",
        "name": "五缘湾湿地公园·水上迷宫与黑天鹅观鸟亭",
        "x": 7960.0,
        "z": 70.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": 0.0,
        "visRadius": 14000,
        "replaceZones": [],
        "source": "实测 OSM 五缘湾湿地公园东侧净空区(7960.0,70.0) + 水上木栈道迷宫与黑天鹅湿地意象 + Blender 5.1 程序化建模",
    })
    return info


def build_trail_pangui_tower():
    """厦门山海健康步道林海线·盼归塔（环岛南路临海山崖扬帆观景塔）"""
    reset_scene()
    root = make_empty("TrailPanguiTower")

    granite = mat_granite("pg_granite", 0xb8b4ac, 0x7e7a72, rows=6, cols=6, seed=71)
    deck = mat_wood_deck("pg_deck", 0xa97445, 0x6c4322, seed=72)
    white_steel = mat_metal_cladding("pg_white_steel", 0xf2f5f8, 0xc8d2dc, cols=6, rows=8, seed=73)
    champagne = make_mat("pg_champagne", 0xd8cbb4, roughness=0.30, metallic=0.65)
    glass = mat_curtain_wall("pg_glass", 0x2a6d94, 0xdce6ee, cols=8, rows=4, seed=74)
    teak = make_mat("pg_teak", 0x8b562e, roughness=0.58)
    terra = make_mat("pg_terra", 0xa84836, roughness=0.72)
    emit_warm = make_mat("emit_night_pg_warm", 0xffdfa0, roughness=0.25, emission=0xffc864, emission_strength=3.0)

    # 1. 深埋山地花岗岩基座与双层观海挑台（底部延伸至 -10 m 防崖坡穿模/悬空）
    add_cyl("CliffPlinth", 11.8, 11.2, segments=24, loc=(0.0, 0.0, -4.6), mat=granite, parent=root)
    add_cyl("SeaDeck", 13.8, 0.55, segments=28, loc=(0.0, 0.0, 1.25), mat=deck, parent=root)
    add_cyl("InnerPlaza", 8.8, 0.35, segments=24, loc=(0.0, 0.0, 1.65), mat=terra, parent=root)
    # 外挑观海平台 16 根深埋斜撑钢柱与环形玻璃/柚木护栏
    for i in range(16):
        a = 2 * math.pi * i / 16
        cx, cy = 12.6 * math.cos(a), 12.6 * math.sin(a)
        add_cyl(f"DeckStilt_{i}", 0.24, 9.5, segments=8, loc=(cx * 0.88, cy * 0.88, -3.7), mat=white_steel, parent=root, uv=None)
        add_cyl(f"RailPost_{i}", 0.07, 1.15, segments=6, loc=(13.5 * math.cos(a), 13.5 * math.sin(a), 2.1), mat=white_steel, parent=root, uv=None)
    ring_pts = [(13.5 * math.cos(2 * math.pi * i / 32), 13.5 * math.sin(2 * math.pi * i / 32), 2.65) for i in range(33)]
    add_tube("DeckHandrail", ring_pts, 0.08, segments=6, mat=teak, parent=root)
    led_pts = [(13.62 * math.cos(2 * math.pi * i / 32), 13.62 * math.sin(2 * math.pi * i / 32), 1.48) for i in range(33)]
    add_tube("DeckLedRing", led_pts, 0.07, segments=5, mat=emit_warm, parent=root)

    # 2. 标志性白色弯月双翼闭合风帆观景主塔（高 28 m，优雅收拢至扬帆尖顶）
    sail_l, sail_r = [], []
    for k in range(13):
        u = k / 12.0
        half_w = 5.6 * (1.0 - u ** 1.45)
        yy = -2.0 + 2.2 * math.sin(u * math.pi * 0.62)
        zz = 1.5 + 26.5 * u
        sail_l.append((-half_w, yy, zz))
        sail_r.append((half_w, yy, zz))
    add_tube("SailArchL", sail_l, 0.52, segments=10, mat=white_steel, parent=root)
    add_tube("SailArchR", sail_r, 0.52, segments=10, mat=white_steel, parent=root)
    # 脊柱中央白色弧形桅杆与香槟金横向百叶肋条
    spine = [(0.0, -2.8 + 3.0 * math.sin((k / 12.0) * math.pi * 0.58), 1.5 + 26.8 * (k / 12.0)) for k in range(13)]
    add_tube("SailSpine", spine, 0.42, segments=10, mat=white_steel, parent=root)
    for k in range(1, 11):
        u = k / 12.0
        span = max(0.8, 5.6 * (1.0 - u ** 1.45) * 2.0)
        yy = -2.0 + 2.2 * math.sin(u * math.pi * 0.62)
        zz = 1.5 + 26.5 * u
        add_box(f"SailRib_{k}", (span, 0.26, 0.22), loc=(0.0, yy, zz), mat=champagne, parent=root, uv=None)
    # 高空观海玻璃舱（+14 m 悬挑圆盘）+ 中央电梯核心筒
    add_cyl("CoreShaft", 2.1, 15.2, segments=14, loc=(0.0, 0.6, 8.8), mat=white_steel, parent=root)
    add_cyl("SkyPodFloor", 5.8, 0.55, segments=22, loc=(0.0, 1.2, 13.6), mat=white_steel, parent=root)
    add_cyl("SkyPodGlass", 5.3, 3.2, segments=22, loc=(0.0, 1.2, 15.45), mat=glass, parent=root)
    add_cyl("SkyPodRoof", 6.2, 0.48, segments=22, loc=(0.0, 1.2, 17.25), mat=white_steel, parent=root)
    pod_led = [(6.25 * math.cos(2 * math.pi * i / 24), 1.2 + 6.25 * math.sin(2 * math.pi * i / 24), 13.55) for i in range(25)]
    add_tube("SkyPodLed", pod_led, 0.09, segments=5, mat=emit_warm, parent=root)
    # 塔顶发光灯标
    add_sphere("TowerBeacon", 0.55, u_segs=10, v_segs=8, loc=(0.0, 0.2, 28.4), mat=emit_warm, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "trail_pangui_tower.glb"))
    info.update({
        "id": "trail_pangui_tower",
        "name": "山海健康步道林海线·盼归塔",
        "x": 3237.0,
        "z": 10383.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": 0.35,
        "visRadius": 18000,
        "replaceZones": [],
        "source": "实测 OSM 盼归塔 POI 坐标(3237.0,10383.0) + 厦门山海健康步道林海线扬帆观海塔意象 + Blender 5.1 程序化建模",
    })
    return info


def build_trail_spiral_tower():
    """厦门山海健康步道云海线·狐尾山螺旋观景步道塔（和熙楼/步云螺旋坡道 + 海上明珠冠顶意象）"""
    reset_scene()
    root = make_empty("TrailSpiralTower")

    granite = mat_granite("sp_granite", 0xbab6ae, 0x807c74, rows=6, cols=6, seed=75)
    white_steel = mat_metal_cladding("sp_white_steel", 0xf2f5f8, 0xc7d1dc, cols=6, rows=8, seed=76)
    terra_deck = make_mat("sp_terra_deck", 0xa84937, roughness=0.72)
    teak = make_mat("sp_teak", 0x8c5730, roughness=0.58)
    glass = mat_curtain_wall("sp_glass", 0x2a6b92, 0xdde7ef, cols=10, rows=4, seed=77)
    champagne = make_mat("sp_champagne", 0xd8cbb4, roughness=0.30, metallic=0.65)
    emit_warm = make_mat("emit_night_sp_warm", 0xffdfa0, roughness=0.25, emission=0xffc864, emission_strength=3.0)

    # 1. 深埋山地花岗岩圆台基座（-12 m 至 +0.5 m 防山坡悬空）
    add_cyl("HillFoundation", 12.6, 12.5, segments=24, loc=(0.0, 0.0, -5.75), mat=granite, parent=root)
    # 2. 中央玻璃电梯核心筒 + 8 根外围白色钢结构主立柱
    add_cyl("CentralCore", 3.2, 23.0, segments=16, loc=(0.0, 0.0, 11.5), mat=glass, parent=root)
    for i in range(8):
        a = 2 * math.pi * i / 8
        add_cyl(f"OuterCol_{i}", 0.34, 24.0, segments=10, loc=(11.1 * math.cos(a), 11.1 * math.sin(a), 11.2), mat=white_steel, parent=root, uv=None)
        add_cyl(f"InnerCol_{i}", 0.24, 22.5, segments=8, loc=(7.0 * math.cos(a), 7.0 * math.sin(a), 11.0), mat=white_steel, parent=root, uv=None)

    # 3. 3.25 圈真实 3D 连续螺旋坡道（宽 3.4 m 暖陶红防滑步道面 + 白色钢箱梁 + 柚木扶手 + 夜间暖金螺旋灯带）
    steps = 78
    turns = 3.25
    h_start, h_end = 0.6, 21.6
    r_in, r_out = 7.3, 10.7
    grid_top = []
    grid_beam = []
    rail_out, rail_in, led_out = [], [], []
    for k in range(steps + 1):
        t = k / steps
        ang = t * turns * 2 * math.pi
        z = h_start + (h_end - h_start) * t
        ca, sa = math.cos(ang), math.sin(ang)
        grid_top.append([(r_in * ca, r_in * sa, z), (r_out * ca, r_out * sa, z)])
        grid_beam.append([(r_in * ca, r_in * sa, z - 0.52), (r_out * ca, r_out * sa, z - 0.52)])
        rail_out.append(((r_out - 0.06) * ca, (r_out - 0.06) * sa, z + 1.12))
        rail_in.append(((r_in + 0.06) * ca, (r_in + 0.06) * sa, z + 1.12))
        led_out.append(((r_out + 0.06) * ca, (r_out + 0.06) * sa, z - 0.14))
        if k % 2 == 0:
            add_cyl(f"BalOut_{k}", 0.055, 1.16, segments=5, loc=((r_out - 0.06) * ca, (r_out - 0.06) * sa, z + 0.56), mat=white_steel, parent=root, uv=None)
            add_cyl(f"BalIn_{k}", 0.055, 1.16, segments=5, loc=((r_in + 0.06) * ca, (r_in + 0.06) * sa, z + 0.56), mat=white_steel, parent=root, uv=None)
    add_surface_grid("SpiralRampDeck", grid_top, mat=terra_deck, parent=root)
    add_surface_grid("SpiralRampBeam", grid_beam, mat=white_steel, parent=root)
    add_tube("SpiralOuterRim", [(r_out * math.cos(t / steps * turns * 2 * math.pi), r_out * math.sin(t / steps * turns * 2 * math.pi), h_start + (h_end - h_start) * t / steps - 0.22) for t in range(steps + 1)], 0.28, segments=6, mat=white_steel, parent=root)
    add_tube("SpiralHandrailOut", rail_out, 0.075, segments=6, mat=teak, parent=root)
    add_tube("SpiralHandrailIn", rail_in, 0.075, segments=6, mat=teak, parent=root)
    add_tube("SpiralLedRibbon", led_out, 0.07, segments=5, mat=emit_warm, parent=root)

    # 4. 顶层 360° 山海全景玻璃观景阁 + 狐尾山气象明珠球冠
    add_cyl("TopDeck", 11.8, 0.65, segments=24, loc=(0.0, 0.0, 22.0), mat=white_steel, parent=root)
    add_cyl("TopGlassHall", 8.8, 4.0, segments=24, loc=(0.0, 0.0, 24.3), mat=glass, parent=root)
    add_cyl("TopCanopy", 12.2, 0.55, segments=24, loc=(0.0, 0.0, 26.55), mat=white_steel, parent=root)
    top_led = [(12.25 * math.cos(2 * math.pi * i / 28), 12.25 * math.sin(2 * math.pi * i / 28), 26.45) for i in range(29)]
    add_tube("TopCanopyLed", top_led, 0.10, segments=5, mat=emit_warm, parent=root)
    add_cyl("PearlPedestal", 3.6, 2.2, segments=16, loc=(0.0, 0.0, 27.9), mat=champagne, parent=root)
    add_sphere("PearlDome", 3.4, u_segs=18, v_segs=12, loc=(0.0, 0.0, 31.8), mat=white_steel, parent=root)
    add_cyl("PearlSpire", 0.16, 4.5, segments=8, loc=(0.0, 0.0, 36.8), mat=champagne, parent=root, uv=None)
    add_sphere("PearlBeacon", 0.42, u_segs=8, v_segs=6, loc=(0.0, 0.0, 39.2), mat=emit_warm, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "trail_spiral_tower.glb"))
    info.update({
        "id": "trail_spiral_tower",
        "name": "山海健康步道云海线·狐尾山螺旋观景塔",
        "x": -2058.0,
        "z": 3964.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": 0.0,
        "visRadius": 20000,
        "replaceZones": [[-2058, 3964, 24]],
        "source": "实测 OSM 狐尾山海上明珠 POI 坐标(-2058.0,3964.0) + 厦门山海健康步道云海线螺旋步道观景塔意象 + Blender 5.1 程序化建模",
    })
    return info


def build_trail_wanshi_damiangjin():
    """厦门山海健康步道林海线·万石沧海“大面筋”螺旋观景塔（俯瞰上李水库与环岛海景）"""
    reset_scene()
    root = make_empty("TrailWanshiDamiangjin")

    granite = mat_granite("dmj_granite", 0xbdb7ad, 0x7e796f, rows=6, cols=6, seed=81)
    ivory_steel = mat_metal_cladding("dmj_ivory_steel", 0xf5f1e8, 0xc9c2b6, cols=8, rows=8, metallic=0.32, roughness=0.34, seed=82)
    soffit_cream = make_mat("dmj_soffit_cream", 0xebe4d6, roughness=0.46, metallic=0.14)
    champagne = make_mat("dmj_champagne", 0xd8c39e, roughness=0.28, metallic=0.72)
    terra_deck = make_mat("dmj_terra_deck", 0xb4533c, roughness=0.72)
    teak = mat_wood_deck("dmj_teak", 0x9c673b, 0x5c391d, planks=10, seed=83)
    glass = mat_curtain_wall("dmj_glass", 0x2c6e92, 0xdce6ee, cols=10, rows=4, seed=84)
    glass_rail = make_mat("dmj_glass_rail", 0x7bc2dc, roughness=0.10, metallic=0.22)
    pine_dark = make_mat("dmj_pine_dark", 0x235933, roughness=0.78)
    pine_mid = make_mat("dmj_pine_mid", 0x357541, roughness=0.74)
    bougain = make_mat("dmj_bougain", 0xd42c68, roughness=0.58)
    emit_gold = make_mat("emit_night_dmj_gold", 0xffe4a8, roughness=0.22, emission=0xffc458, emission_strength=3.2)
    emit_warm = make_mat("emit_night_dmj_warm", 0xfff0c8, roughness=0.20, emission=0xffd278, emission_strength=2.6)

    # 1. 深埋山地花岗岩多级挡墙基座（延伸至 -16 m，完全消除半山腰斜坡悬空）
    add_cyl("SlopeDeepPlinth", 15.8, 17.2, segments=28, loc=(0.0, 0.0, -7.8), mat=granite, parent=root)
    add_cyl("PlazaStepLower", 16.6, 1.4, segments=28, loc=(0.0, 0.0, 0.25), mat=granite, parent=root)
    add_cyl("PlazaTimberDeck", 13.8, 0.45, segments=28, loc=(0.0, 0.0, 1.15), mat=teak, parent=root)
    # 中庭枯山水巨石与苍松/三角梅花境
    for bi, (bx, by, br) in enumerate([(-2.8, 2.2, 1.5), (3.1, -1.8, 1.3), (0.6, 3.2, 1.1), (-1.4, -3.0, 1.2)]):
        add_rock(f"AtriumRock_{bi}", br, loc=(bx, by, 1.45), scale=(1.2, 0.9, 0.65), subdivisions=2, mat=granite, parent=root)
    for ti, (tx, ty, th, tmat) in enumerate([
        (-4.0, 1.4, 3.8, pine_dark), (3.6, 2.1, 3.2, pine_mid), (-2.2, -3.5, 2.8, bougain), (2.4, -3.2, 3.5, pine_dark),
    ]):
        add_cyl(f"AtriumTrunk_{ti}", 0.16, th * 0.6, segments=6, loc=(tx, ty, 1.3 + th * 0.3), mat=teak, parent=root, uv=None)
        add_sphere(f"AtriumCrown_{ti}", 1.35 + (ti % 2) * 0.3, u_segs=10, v_segs=8, loc=(tx, ty, 1.3 + th * 0.68), scale=(1.2, 1.1, 0.72), mat=tmat, parent=root, uv=None)

    # 2. 中央观光玻璃电梯井 + 10 组标志性双曲斜交白色钢结构立柱（支撑螺旋大面筋）
    add_cyl("GlassLiftCore", 2.35, 31.2, segments=16, loc=(0.0, 0.0, 15.8), mat=glass, parent=root)
    add_cyl("LiftCoreCap", 2.85, 0.75, segments=16, loc=(0.0, 0.0, 31.6), mat=ivory_steel, parent=root)
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        add_box(f"LiftFin_{k}", (0.16, 0.42, 30.8), loc=(2.42 * math.cos(a), 2.42 * math.sin(a), 15.8), rot=(0.0, 0.0, a), mat=champagne, parent=root, uv=None)

    n_diag = 10
    for i in range(n_diag):
        a0 = 2.0 * math.pi * i / n_diag
        for twist_dir in (-1, 1):
            pts = []
            for st in range(13):
                u = st / 12.0
                ang = a0 + twist_dir * 0.52 * u
                rr = 8.4 - 1.3 * math.sin(u * math.pi) + 2.2 * (u ** 1.35)
                zz = 0.8 + 28.6 * u
                pts.append((rr * math.cos(ang), rr * math.sin(ang), zz))
            add_tube(f"DiagCol_{i}_{twist_dir}", pts, 0.24, segments=8, mat=ivory_steel, parent=root)

    # 3. 核心造型：4.5 圈雕塑感渐变外扩“大面筋”连续螺旋钢箱梁步道（高 28.6 m，外径 12.2 m → 15.8 m 优雅收放）
    steps = 136
    turns = 4.5
    z_start, z_end = 1.2, 29.8

    def spiral_r(t):
        # 下宽稳重 -> 中腰微收 -> 上层大气外挑的经典“大面筋”螺旋雕塑轮廓
        r_out = 12.6 - 0.85 * math.sin(t * math.pi) + 3.1 * (t ** 1.28)
        r_in = r_out - 3.85
        return r_in, r_out

    deck_grid = []
    ribbon_outer_grid = []
    ribbon_soffit_grid = []
    glass_out_grid = []
    rail_out_pts, rail_in_pts = [], []
    led_outer_pts, led_soffit_pts = [], []

    for k in range(steps + 1):
        t = k / steps
        ang = t * turns * 2.0 * math.pi
        z = z_start + (z_end - z_start) * t
        r_in, r_out = spiral_r(t)
        ca, sa = math.cos(ang), math.sin(ang)

        # 顶面陶红防滑健康步道
        deck_grid.append([
            (r_in * ca, r_in * sa, z),
            ((r_in + 0.35) * ca, (r_in + 0.35) * sa, z + 0.02),
            ((r_out - 0.35) * ca, (r_out - 0.35) * sa, z + 0.02),
            (r_out * ca, r_out * sa, z),
        ])
        # 外侧雕塑白钢大弧面围裙（标志性“大面筋”厚实螺旋丝带外立面，高 1.48 m 并带柔美弧肚）
        ribbon_outer_grid.append([
            ((r_out + 0.04) * ca, (r_out + 0.04) * sa, z + 0.22),
            ((r_out + 0.36) * ca, (r_out + 0.36) * sa, z - 0.24),
            ((r_out + 0.24) * ca, (r_out + 0.24) * sa, z - 0.78),
            ((r_out - 0.38) * ca, (r_out - 0.38) * sa, z - 1.26),
        ])
        # 底部流线型内收钢箱梁底板（仰视时极具雕塑层次感）
        ribbon_soffit_grid.append([
            ((r_out - 0.38) * ca, (r_out - 0.38) * sa, z - 1.26),
            ((r_in + 0.55) * ca, (r_in + 0.55) * sa, z - 1.18),
            (r_in * ca, r_in * sa, z - 0.45),
            (r_in * ca, r_in * sa, z),
        ])
        # 外侧通透玻璃栏板
        glass_out_grid.append([
            ((r_out - 0.06) * ca, (r_out - 0.06) * sa, z + 0.22),
            ((r_out - 0.06) * ca, (r_out - 0.06) * sa, z + 1.16),
        ])

        rail_out_pts.append(((r_out - 0.06) * ca, (r_out - 0.06) * sa, z + 1.22))
        rail_in_pts.append(((r_in + 0.08) * ca, (r_in + 0.08) * sa, z + 1.18))
        led_outer_pts.append(((r_out + 0.38) * ca, (r_out + 0.38) * sa, z - 0.28))
        led_soffit_pts.append(((r_out - 0.30) * ca, (r_out - 0.30) * sa, z - 1.24))

        # 护栏立柱与外沿香槟金雕塑竖向格栅装饰肋
        if k % 3 == 0:
            add_cyl(f"OutPost_{k}", 0.055, 1.22, segments=5, loc=((r_out - 0.06) * ca, (r_out - 0.06) * sa, z + 0.62), mat=ivory_steel, parent=root, uv=None)
            add_cyl(f"InPost_{k}", 0.055, 1.18, segments=5, loc=((r_in + 0.08) * ca, (r_in + 0.08) * sa, z + 0.60), mat=ivory_steel, parent=root, uv=None)
        if k % 2 == 0:
            add_box(f"GoldRib_{k}", (0.14, 0.22, 1.05), loc=((r_out + 0.34) * ca, (r_out + 0.34) * sa, z - 0.52), rot=(0.0, 0.0, ang), mat=champagne, parent=root, uv=None)

    add_surface_grid("DmjSpiralDeck", deck_grid, mat=terra_deck, smooth=True, parent=root)
    add_surface_grid("DmjSculptRibbonOuter", ribbon_outer_grid, mat=ivory_steel, smooth=True, parent=root)
    add_surface_grid("DmjSculptRibbonSoffit", ribbon_soffit_grid, mat=soffit_cream, smooth=True, parent=root)
    add_surface_grid("DmjOuterGlassRail", glass_out_grid, mat=glass_rail, smooth=True, thickness=0.04, parent=root)
    add_tube("DmjOuterHandrail", rail_out_pts, 0.085, segments=6, mat=teak, parent=root)
    add_tube("DmjInnerHandrail", rail_in_pts, 0.075, segments=6, mat=teak, parent=root)
    add_tube("DmjLedRibbonOuter", led_outer_pts, 0.09, segments=5, mat=emit_gold, parent=root)
    add_tube("DmjLedRibbonSoffit", led_soffit_pts, 0.075, segments=5, mat=emit_warm, parent=root)

    # 4. 顶层 360°“万石沧海”悬挑环形天空观景平台（中空天眼 + 雕塑飘带遮阳弧环 + 望海长椅）
    z_top = z_end + 0.35
    n_ring = 36
    top_ring_grid = []
    top_fascia_grid = []
    top_rail_pts = []
    top_led_pts = []
    for i in range(n_ring + 1):
        a = 2.0 * math.pi * i / n_ring
        ca, sa = math.cos(a), math.sin(a)
        r_o, r_i = 16.5, 7.6
        top_ring_grid.append([(r_i * ca, r_i * sa, z_top), (r_o * ca, r_o * sa, z_top)])
        top_fascia_grid.append([
            (r_o * ca, r_o * sa, z_top + 0.15),
            ((r_o + 0.45) * ca, (r_o + 0.45) * sa, z_top - 0.35),
            ((r_o - 0.45) * ca, (r_o - 0.45) * sa, z_top - 1.15),
            (r_i * ca, r_i * sa, z_top - 0.85),
        ])
        top_rail_pts.append(((r_o - 0.12) * ca, (r_o - 0.12) * sa, z_top + 1.25))
        top_led_pts.append(((r_o + 0.48) * ca, (r_o + 0.48) * sa, z_top - 0.35))
        if i % 6 == 0 and i < n_ring:
            # 观景长椅与望远镜柱
            bx, by = 13.8 * ca, 13.8 * sa
            add_box(f"TopBench_{i}", (0.68, 2.8, 0.48), loc=(bx, by, z_top + 0.28), rot=(0.0, 0.0, a), mat=teak, bevel=0.05, parent=root, uv=None)
            if i in (0, 12, 24):
                sx, sy = 15.6 * ca, 15.6 * sa
                add_cyl(f"ScopeStand_{i}", 0.08, 1.35, segments=6, loc=(sx, sy, z_top + 0.68), mat=champagne, parent=root, uv=None)
                add_cyl(f"ScopeTube_{i}", 0.11, 0.55, segments=8, loc=(sx, sy, z_top + 1.42), rot=(math.pi * 0.5, 0.0, a + math.pi * 0.5), mat=champagne, parent=root, uv=None)
    add_surface_grid("TopOculusDeck", top_ring_grid, mat=teak, smooth=False, thickness=0.22, parent=root)
    add_surface_grid("TopOculusFascia", top_fascia_grid, mat=ivory_steel, smooth=True, parent=root)
    add_tube("TopHandrail", top_rail_pts, 0.09, segments=6, mat=teak, parent=root)
    add_tube("TopCrownLed", top_led_pts, 0.11, segments=6, mat=emit_gold, parent=root)

    # 顶部浪花飘带雕塑弧环冠顶（象征“万石沧海”海浪与山岚）
    wave_pts = []
    wave_led = []
    for i in range(49):
        a = 2.0 * math.pi * i / 48.0
        rr = 14.2 + 1.4 * math.sin(a * 2.0)
        zz = z_top + 4.2 + 1.55 * math.sin(a * 2.0 + 0.6)
        wave_pts.append((rr * math.cos(a), rr * math.sin(a), zz))
        wave_led.append(((rr + 0.18) * math.cos(a), (rr + 0.18) * math.sin(a), zz - 0.25))
        if i % 8 == 0 and i < 48:
            add_tube(f"CrownPillar_{i}", [(14.6 * math.cos(a), 14.6 * math.sin(a), z_top), (rr * math.cos(a), rr * math.sin(a), zz)], 0.18, segments=6, mat=ivory_steel, parent=root)
    add_tube("CrownWaveRing", wave_pts, 0.34, segments=10, mat=ivory_steel, parent=root)
    add_tube("CrownWaveLed", wave_led, 0.09, segments=6, mat=emit_gold, parent=root)

    # 5. 西侧对接林海线高架的短引桥与底层弧形观景石阶入口（精准贴合山坡、无外悬突兀构件）
    a_w = math.radians(162.0)
    ca, sa = math.cos(a_w), math.sin(a_w)
    r0, r1 = 12.0, 17.8
    mx, my = 0.5 * (r0 + r1) * ca, 0.5 * (r0 + r1) * sa
    add_box("ApproachBeam_West", (r1 - r0, 3.6, 0.58), loc=(mx, my, 6.2), rot=(0.0, 0.0, a_w), mat=ivory_steel, bevel=0.06, parent=root, uv=None)
    add_box("ApproachDeck_West", (r1 - r0, 3.2, 0.12), loc=(mx, my, 6.54), rot=(0.0, 0.0, a_w), mat=terra_deck, parent=root, uv=None)
    add_cyl("ApproachPier_West", 0.38, 18.0, segments=8, loc=(16.2 * ca, 16.2 * sa, -2.8), mat=ivory_steel, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "trail_wanshi_damiangjin.glb"))
    info.update({
        "id": "trail_wanshi_damiangjin",
        "name": "山海健康步道林海线·万石沧海（大面筋）",
        "x": 2891.5,
        "z": 8696.2,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": 0.42,
        "visRadius": 22000,
        "replaceZones": [],
        "source": "实测 OSM 万石沧海 POI 坐标(2891.5,8696.2) + 林海线网红螺旋观景塔“大面筋”雕塑意象 + Blender 5.1 程序化建模",
    })
    return info


def build_shangli_reservoir():
    """厦门上李水库公园（1925 百年花岗岩重力拱坝 + 阶梯叠水溢洪道 + 启闭机房石屋 + 湖畔木栈道 + 翠湖八角亭 + 三角梅花境）"""
    reset_scene()
    root = make_empty("ShangliReservoirPark")

    # 材质库：百年风化条石花岗岩、浅灰檐口石、深柚木亲水栈道、青灰瓦、红砖、翠玉水潭、白浪飞瀑、苍松、草坪、三角梅
    dam_stone = mat_granite("sl_dam_granite", 0x9e978b, 0x625d54, rows=8, cols=5, seed=91)
    trim_stone = mat_granite("sl_trim_granite", 0xc8c2b6, 0x8b857a, rows=6, cols=4, seed=92)
    plaster_warm = make_mat("sl_house_plaster", 0xede2cc, roughness=0.58)
    red_brick = mat_minnan_brick("sl_minnan_brick", 0xa84733, 0xd4cab9, rows=10, cols=6, seed=93)
    roof_terra = mat_roof_tile("sl_roof_terra", 0xa8482c, 0x682816, cols=16, rows=12, roughness=0.42, seed=94)
    roof_slate = mat_roof_tile("sl_roof_slate", 0x3b4854, 0x222a33, cols=16, rows=12, roughness=0.38, seed=95)
    teak = mat_wood_deck("sl_teak_deck", 0x9b683e, 0x54341c, planks=12, seed=96)
    vermilion = make_mat("sl_vermilion", 0x8f2f24, roughness=0.45)
    iron_dark = make_mat("sl_iron_dark", 0x252b32, roughness=0.38, metallic=0.72)
    brass = make_mat("sl_brass", 0xcfa44e, roughness=0.28, metallic=0.78)
    water_jade = make_mat("sl_water_jade", 0x186e68, roughness=0.08, metallic=0.22)
    water_foam = make_mat("sl_water_foam", 0xdcf4f2, roughness=0.22, metallic=0.05)
    meadow_green = make_mat("sl_meadow_green", 0x4b8a42, roughness=0.84)
    pine_dark = make_mat("sl_pine_dark", 0x225631, roughness=0.78)
    pine_bright = make_mat("sl_pine_bright", 0x3b7d44, roughness=0.74)
    bougain_mag = make_mat("sl_bougain_mag", 0xd62a66, roughness=0.56)
    bougain_coral = make_mat("sl_bougain_coral", 0xe85a46, roughness=0.58)
    emit_lamp = make_mat("emit_night_sl_lamp", 0xffe4a8, roughness=0.20, emission=0xffc25c, emission_strength=3.0)
    emit_win = make_mat("emit_night_sl_win", 0xffe6b2, roughness=0.22, emission=0xffc668, emission_strength=2.2)

    # 坐标系约定：Z=0 对齐水库水面 70.2 m；+Y 朝向东北水库湖面，-Y 朝向西南山谷大草坪，X 沿百年弧形大坝走向
    dam_half = 60.0
    n_dam = 28

    def dam_arc_y(x):
        u = x / dam_half
        return 7.8 * (1.0 - u * u)

    # 1. 百年花岗岩重力拱坝实心闭合 3D 放样主墙（顶面 Z=+2.1 m，底部深埋至 Z=-22.0 m，完全防水密闭无背面剔除）
    dam_rings = []
    dam_cornice_pts = []
    for i in range(n_dam + 1):
        x = -dam_half + 2.0 * dam_half * i / n_dam
        yc = dam_arc_y(x)
        dam_rings.append([
            (x, yc + 2.6, -22.0),
            (x, yc + 2.2, 0.0),
            (x, yc + 2.0, 2.05),
            (x, yc - 2.8, 2.05),
            (x, yc - 3.7, 0.0),
            (x, yc - 7.8, -7.8),
            (x, yc - 13.8, -22.0),
        ])
        dam_cornice_pts.append((x, yc - 3.05, 1.68))
    add_loft("DamSolidArchWall", dam_rings, mat=dam_stone, cap_bottom=True, cap_top=True, smooth=False, parent=root, uv="box", uv_scale=(0.06, 0.06))
    add_tube("DamCorniceMolding", dam_cornice_pts, 0.34, segments=6, mat=trim_stone, parent=root)
    # 坝顶浅灰条石步行道面层
    crest_rings = []
    for i in range(n_dam + 1):
        x = -dam_half + 2.0 * dam_half * i / n_dam
        yc = dam_arc_y(x)
        crest_rings.append([
            (x, yc + 2.15, 1.98), (x, yc + 2.15, 2.26),
            (x, yc - 2.95, 2.26), (x, yc - 2.95, 1.98),
        ])
    add_loft("DamCrestDeckSolid", crest_rings, mat=trim_stone, cap_bottom=True, cap_top=True, smooth=False, parent=root, uv="box", uv_scale=(0.12, 0.12))
    # 坝体两端嵌入山体的侧封墩，确保无空洞
    for sx in (-1, 1):
        add_box(f"DamAbutment_{sx}", (10.5, 17.5, 25.0), loc=(sx * (dam_half + 2.2), -4.2, -9.8), mat=dam_stone, bevel=0.35, parent=root, uv_scale=0.06)
        add_box(f"DamAbutCap_{sx}", (11.1, 18.1, 0.55), loc=(sx * (dam_half + 2.2), -4.2, 2.75), mat=trim_stone, bevel=0.08, parent=root, uv_scale=0.08)

    # 上游光滑碧玉库水衔接面与曲岸石砌护坡（消除水库大坝近岸 32 m 地形水体锯齿）
    lake_pts = [
        (-58.0, 1.5), (-32.0, 6.2), (0.0, 8.6), (32.0, 6.2), (56.0, 2.5),
        (62.0, 22.0), (54.0, 68.0), (18.0, 74.0), (-26.0, 64.0), (-56.0, 34.0),
    ]
    add_prism("ReservoirSmoothWater", lake_pts, -0.35, 0.18, mat=water_jade, parent=root, uv=None)

    # 2. 大坝下游立面 11 道古典花岗岩扶壁肋柱、檐口石线、雕花石栏杆与铸铁复古路灯
    rail_up_pts, rail_dn_pts = [], []
    for i in range(n_dam + 1):
        x = -dam_half + 2.0 * dam_half * i / n_dam
        yc = dam_arc_y(x)
        slope_ang = math.atan2(-15.6 * x / (dam_half * dam_half), 1.0)
        rail_up_pts.append((x, yc + 1.92, 3.25))
        rail_dn_pts.append((x, yc - 2.68, 3.25))
        if i % 2 == 0 and 1 <= i <= n_dam - 1:
            # 坝顶双侧花岗岩望柱
            add_box(f"BalPostUp_{i}", (0.34, 0.34, 1.15), loc=(x, yc + 1.92, 2.75), rot=(0.0, 0.0, slope_ang), mat=trim_stone, bevel=0.04, parent=root, uv=None)
            add_box(f"BalPostDn_{i}", (0.34, 0.34, 1.15), loc=(x, yc - 2.68, 2.75), rot=(0.0, 0.0, slope_ang), mat=trim_stone, bevel=0.04, parent=root, uv=None)
            # 每隔 4 格立一盏百年复古双头铸铁路灯
            if i % 4 == 0:
                add_cyl(f"DamLampPole_{i}", 0.075, 3.4, segments=8, loc=(x, yc - 2.68, 4.85), mat=iron_dark, parent=root, uv=None)
                add_box(f"DamLampArm_{i}", (0.12, 0.95, 0.08), loc=(x, yc - 2.68, 6.42), rot=(0.0, 0.0, slope_ang), mat=iron_dark, parent=root, uv=None)
                for sd in (-1, 1):
                    add_sphere(f"DamLampGlow_{i}_{sd}", 0.22, u_segs=8, v_segs=6, loc=(x, yc - 2.68 + sd * 0.42, 6.60), mat=emit_lamp, parent=root, uv=None)
        # 下游面扶壁肋柱（避开中央溢洪道区域）
        if i % 2 == 0 and abs(x) > 13.5 and abs(x) < dam_half - 3.0:
            add_box(f"Buttress_{i}", (1.25, 2.4, 18.0), loc=(x, yc - 6.2, -6.5), rot=(-0.44, 0.0, slope_ang), mat=trim_stone, bevel=0.08, parent=root, uv_scale=0.08)

    add_tube("CrestRailUp", rail_up_pts, 0.12, segments=6, mat=trim_stone, parent=root)
    add_tube("CrestRailDn", rail_dn_pts, 0.12, segments=6, mat=trim_stone, parent=root)

    # 3. 中央阶梯式花岗岩溢洪道（6 孔石拱闸墩 + 复古手轮启闭机 + 9 级白浪跌水瀑布 + 坝底碧玉消力池）
    for pi in range(-3, 4):
        px = pi * 3.8
        yc = dam_arc_y(px)
        add_box(f"SpillPier_{pi}", (0.95, 5.2, 3.8), loc=(px, yc - 0.4, 2.0), mat=trim_stone, bevel=0.06, parent=root, uv_scale=0.1)
        if pi < 3:
            gx = px + 1.9
            gyc = dam_arc_y(gx)
            add_box(f"SluiceArchLintel_{pi}", (3.6, 4.9, 0.55), loc=(gx, gyc - 0.4, 1.98), mat=trim_stone, bevel=0.05, parent=root, uv_scale=0.1)
            add_box(f"SluiceBeam_{pi}", (3.2, 0.35, 0.35), loc=(gx, gyc + 1.2, 3.50), mat=iron_dark, parent=root, uv=None)
            add_cyl(f"SluiceScrew_{pi}", 0.05, 1.5, segments=6, loc=(gx, gyc + 1.2, 3.05), mat=brass, parent=root, uv=None)
            add_cyl(f"SluiceWheel_{pi}", 0.38, 0.08, segments=12, loc=(gx, gyc + 1.2, 3.82), mat=iron_dark, parent=root, uv=None)

    # 8 级阶梯跌水堰 + 闪亮白浪水帘（从 Z=+0.9 m 跌落至 Z=-7.0 m 碧玉消力潭）
    for st in range(8):
        u = st / 7.0
        sz = 0.8 - u * 7.8
        sy = 4.2 - u * 10.6
        add_box(f"SpillStep_{st}", (22.6, 2.3, 1.25), loc=(0.0, sy, sz), mat=dam_stone, bevel=0.05, parent=root, uv_scale=0.1)
        add_box(f"SpillWater_{st}", (20.8, 1.5, 0.14), loc=(0.0, sy - 0.50, sz + 0.66), mat=water_foam, parent=root, uv=None)
        add_box(f"SpillDrop_{st}", (20.2, 0.22, 1.12), loc=(0.0, sy - 1.15, sz + 0.10), mat=water_foam, parent=root, uv=None)
    # 溢洪道两侧石砌导水翼墙
    for sd in (-1, 1):
        add_box(f"SpillWingWall_{sd}", (1.35, 14.5, 10.5), loc=(sd * 11.8, -1.8, -3.5), rot=(-0.48, 0.0, 0.0), mat=trim_stone, bevel=0.08, parent=root, uv_scale=0.08)

    # 4. 北坝肩历史建筑：1925 百年水坝启闭机房（闽南-欧式花岗岩红瓦石屋）
    house = make_empty("HistoricValveHouse", loc=(-41.0, 3.2, 2.15), parent=root)
    house.rotation_euler = (0.0, 0.0, 0.22)
    add_box("HousePlinth", (11.2, 8.2, 4.8), loc=(0.0, 0.0, -2.0), mat=dam_stone, bevel=0.12, parent=house, uv_scale=0.1)
    add_box("HouseBody", (9.8, 6.8, 4.6), loc=(0.0, 0.0, 2.5), mat=plaster_warm, bevel=0.08, parent=house, uv=None)
    add_box("HouseDado", (10.0, 7.0, 1.35), loc=(0.0, 0.0, 0.9), mat=dam_stone, bevel=0.05, parent=house, uv_scale=0.12)
    add_box("HouseCornerTrim", (10.05, 7.05, 0.32), loc=(0.0, 0.0, 4.85), mat=trim_stone, parent=house, uv=None)
    for wx in (-2.8, 0.0, 2.8):
        add_box(f"HouseWinF_{int(wx)}", (1.45, 0.24, 2.1), loc=(wx, -3.42, 2.75), mat=emit_win, parent=house, uv=None)
        add_box(f"HouseWinB_{int(wx)}", (1.45, 0.24, 2.1), loc=(wx, 3.42, 2.75), mat=emit_win, parent=house, uv=None)
    add_minnan_roof("HouseRoof", width_x=10.0, depth_y=7.0, z_base=4.95, height=2.6, eave_overhang=1.1,
                    ridge_ratio=0.68, swallowtail=0.55, roof_mat=roof_terra, ridge_mat=trim_stone, parent=house)

    # 5. 下游高台碧玉消力池、石砌驳岸与架空拱形观坝木桥（标高 Z=-6.8 m，完全高于实测山谷地形不穿模）
    pool_basin = add_cyl("PlungePoolBasin", 18.2, 6.2, segments=28, loc=(0.0, -17.5, -9.8), mat=dam_stone, parent=root)
    pool_basin.scale = (1.28, 0.78, 1.0)
    pool_w = add_cyl("PlungePoolWater", 16.8, 0.38, segments=28, loc=(0.0, -17.5, -6.72), mat=water_jade, parent=root)
    pool_w.scale = (1.26, 0.76, 1.0)
    pool_f = add_cyl("PlungePoolFoam", 10.6, 0.22, segments=22, loc=(0.0, -9.8, -6.48), mat=water_foam, parent=root)
    pool_f.scale = (1.12, 0.42, 1.0)
    # 环池自然景石
    for ri in range(14):
        a = math.pi + math.pi * ri / 13.0
        rx = 21.8 * math.cos(a)
        ry = -17.5 + 13.5 * math.sin(a)
        add_rock(f"PoolRock_{ri}", 1.6 + (ri % 3) * 0.45, loc=(rx, ry, -6.4), scale=(1.35, 1.0, 0.65), subdivisions=2, mat=dam_stone, parent=root)

    # 下游观坝拱形石木人行桥（优雅跨越消力池出口，正对百年大坝与瀑布）
    br_pts_l, br_pts_r = [], []
    br_grid = []
    for k in range(17):
        u = -1.0 + 2.0 * k / 16.0
        bx = u * 17.5
        bz = -6.2 + 2.45 * (1.0 - u * u)
        br_grid.append([(bx, -33.2, bz), (bx, -29.6, bz)])
        br_pts_l.append((bx, -33.1, bz + 1.08))
        br_pts_r.append((bx, -29.7, bz + 1.08))
    add_surface_grid("ValleyArchBridgeDeck", br_grid, mat=teak, smooth=True, thickness=0.48, parent=root)
    add_tube("ValleyBridgeRailL", br_pts_l, 0.09, segments=6, mat=teak, parent=root)
    add_tube("ValleyBridgeRailR", br_pts_r, 0.09, segments=6, mat=teak, parent=root)
    for bx in (-15.5, -5.5, 5.5, 15.5):
        add_box(f"ValleyBridgePier_{int(bx)}", (1.6, 3.9, 9.5), loc=(bx, -31.4, -10.8), mat=dam_stone, bevel=0.1, parent=root, uv=None)
    for bx in (-8.5, 8.5):
        add_cyl(f"BridgeLampP_{int(bx)}", 0.07, 2.3, segments=6, loc=(bx, -29.7, -3.5), mat=iron_dark, parent=root, uv=None)
        add_sphere(f"BridgeLampG_{int(bx)}", 0.20, u_segs=8, v_segs=6, loc=(bx, -29.7, -2.2), mat=emit_lamp, parent=root, uv=None)

    # 6. 上游碧玉湖畔曲折亲水木栈道 + 无缝连接水上圆形观景挑台 + 湖中生态浮岛与木舟
    bw_grid = []
    bw_rail_in, bw_rail_out = [], []
    bw_center = []
    n_bw = 26
    for i in range(n_bw + 1):
        u = i / n_bw
        bx = 38.0 + 14.0 * math.sin(u * math.pi * 0.85) + 4.0 * u
        by = 6.5 + 58.0 * u
        bz = 0.72
        bw_center.append((bx, by))
        bw_grid.append([(bx - 1.75, by, bz), (bx + 1.75, by, bz)])
        bw_rail_in.append((bx - 1.68, by, bz + 1.08))
        bw_rail_out.append((bx + 1.68, by, bz + 1.08))
        if i % 3 == 0:
            for sd in (-1, 1):
                add_cyl(f"BwPile_{i}_{sd}", 0.16, 4.8, segments=6, loc=(bx + sd * 1.4, by, -1.6), mat=dam_stone, parent=root, uv=None)
        if i % 5 == 0:
            add_cyl(f"BwBollard_{i}", 0.09, 0.9, segments=6, loc=(bx - 1.45, by, bz + 0.45), mat=iron_dark, parent=root, uv=None)
            add_sphere(f"BwGlow_{i}", 0.15, u_segs=6, v_segs=5, loc=(bx - 1.45, by, bz + 0.98), mat=emit_lamp, parent=root, uv=None)
    add_surface_grid("LakesideBoardwalk", bw_grid, mat=teak, smooth=False, thickness=0.22, parent=root)
    add_tube("BwRailIn", bw_rail_in, 0.075, segments=6, mat=teak, parent=root)
    add_tube("BwRailOut", bw_rail_out, 0.075, segments=6, mat=teak, parent=root)

    # 水上圆形观景挑台 + 精确对齐木栈道中点的连接引桥（零脱节）
    bw_mid_x, bw_mid_y = bw_center[n_bw // 2]
    ov_x, ov_y = bw_mid_x - 20.5, bw_mid_y + 1.5
    add_cyl("OverwaterDeck", 7.8, 0.36, segments=24, loc=(ov_x, ov_y, 0.78), mat=teak, parent=root)
    add_cyl("OverwaterRim", 8.1, 0.28, segments=24, loc=(ov_x, ov_y, 0.56), mat=trim_stone, parent=root)
    for i in range(8):
        a = 2.0 * math.pi * i / 8.0
        add_cyl(f"OvPile_{i}", 0.22, 5.2, segments=8, loc=(ov_x + 6.4 * math.cos(a), ov_y + 6.4 * math.sin(a), -1.8), mat=dam_stone, parent=root, uv=None)
    ov_rail = [(ov_x + 7.6 * math.cos(2 * math.pi * i / 24), ov_y + 7.6 * math.sin(2 * math.pi * i / 24), 1.92) for i in range(25)]
    add_tube("OvHandrail", ov_rail, 0.075, segments=6, mat=teak, parent=root)
    ldx, ldy = bw_mid_x - ov_x, bw_mid_y - ov_y
    l_len = math.hypot(ldx, ldy)
    l_ang = math.atan2(ldy, ldx)
    lmx, lmy = 0.5 * (ov_x + bw_mid_x), 0.5 * (ov_y + bw_mid_y)
    add_box("OvLinkBridge", (l_len - 5.0, 3.2, 0.24), loc=(lmx, lmy, 0.76), rot=(0.0, 0.0, l_ang), mat=teak, parent=root, uv_scale=0.16)
    for sd in (-1, 1):
        nx, ny = -math.sin(l_ang) * sd * 1.48, math.cos(l_ang) * sd * 1.48
        add_box(f"OvLinkRail_{sd}", (l_len - 7.5, 0.10, 0.92), loc=(lmx + nx, lmy + ny, 1.32), rot=(0.0, 0.0, l_ang), mat=teak, parent=root, uv=None)
    # 湖中生态浮岛与观景木舟
    eco_b = add_cyl("EcoIslandBase", 4.6, 0.55, segments=14, loc=(10.0, 26.0, 0.26), mat=meadow_green, parent=root)
    eco_b.scale = (1.3, 0.85, 1.0)
    for ei, (ex, ey, er) in enumerate([(8.8, 25.5, 1.15), (11.2, 26.6, 1.35), (10.1, 27.4, 0.95)]):
        add_rock(f"EcoIslandBush_{ei}", er, loc=(ex, ey, 1.05), scale=(1.2, 1.0, 0.72), subdivisions=2, jagged=0.18, seed=ei + 5, mat=pine_bright, parent=root)
    add_box("LakeBoatHull", (5.4, 1.45, 0.52), loc=(19.5, 31.0, 0.30), rot=(0.0, 0.0, 0.55), mat=teak, bevel=0.18, parent=root, uv=None)

    # 7. 南坝头湖畔精致八角重檐亭——“翠湖亭”
    pav = make_empty("CuihuPavilion", loc=(49.0, 9.5, 2.2), parent=root)
    add_cyl("PavPlinth", 7.2, 5.2, segments=8, loc=(0.0, 0.0, -2.3), mat=dam_stone, parent=pav)
    add_cyl("PavFloor", 6.4, 0.45, segments=8, loc=(0.0, 0.0, 0.45), mat=trim_stone, parent=pav)
    for k in range(8):
        a = k * math.pi / 4.0 + math.pi / 8.0
        cx, cy = 4.5 * math.cos(a), 4.5 * math.sin(a)
        add_cyl(f"PavCol_{k}", 0.22, 4.1, segments=10, loc=(cx, cy, 2.65), mat=vermilion, parent=pav, uv=None)
        add_box(f"PavBench_{k}", (0.55, 2.2, 0.45), loc=(4.2 * math.cos(a), 4.2 * math.sin(a), 0.9), rot=(0.0, 0.0, a), mat=teak, parent=pav, uv=None)
    # 翠湖亭精致八角攒尖黛瓦亭顶 + 暖金灯笼
    pav_rings = []
    for st in range(7):
        t = st / 6.0
        r = 6.9 * ((1.0 - t) ** 0.85) + 0.25 * t
        zc = 4.6 + 3.8 * (t ** 1.28) + 0.65 * ((1.0 - t) ** 2.2)
        ring = []
        for k in range(16):
            a = k * math.pi / 8.0
            rr = r * (1.07 if k % 2 == 0 else 0.96)
            lift = 0.34 * ((1.0 - t) ** 1.8) if k % 2 == 0 else 0.0
            ring.append((rr * math.cos(a), rr * math.sin(a), zc + lift))
        pav_rings.append(ring)
    add_loft("PavRoof", pav_rings, mat=roof_slate, smooth=True, parent=pav, uv="box", uv_scale=(0.18, 0.18))
    add_sphere("PavFinial", 0.38, u_segs=10, v_segs=8, loc=(0.0, 0.0, 8.65), mat=brass, parent=pav, uv=None)
    add_sphere("PavLantern", 0.48, u_segs=10, v_segs=8, loc=(0.0, 0.0, 3.85), scale=(1.0, 1.0, 1.25), mat=emit_lamp, parent=pav, uv=None)

    # 8. 精致多层建筑造景树群（有机叠簇苍松 + 花岗岩树池 + 纤细三角梅花簇，告别圆球塑料感）
    trees = [
        (-51.0, -5.5, 0.8, 6.4, 2.5, pine_dark, False),
        (-33.5, -7.2, -1.8, 5.6, 2.2, pine_bright, False),
        (35.5, -6.5, -1.6, 6.0, 2.4, pine_dark, False),
        (55.5, 2.5, 1.6, 6.6, 2.6, pine_bright, False),
        (-46.5, 10.2, 1.6, 5.8, 2.3, pine_dark, False),
        (-21.5, -27.5, -6.4, 5.8, 2.3, pine_bright, True),
        (21.5, -27.5, -6.4, 5.6, 2.2, pine_dark, True),
    ]
    for ti, (tx, ty, tz, th, tr, tmat, with_blossom) in enumerate(trees):
        add_cyl(f"TreeTrunk_{ti}", 0.20, th * 0.62, segments=7, loc=(tx, ty, tz + th * 0.31), r_top=0.11, mat=teak, parent=root, uv=None)
        for ci, (ox, oy, oz, sc) in enumerate([
            (0.0, 0.0, 0.76, 1.0), (0.55, 0.28, 0.68, 0.72), (-0.48, -0.32, 0.70, 0.68), (0.15, -0.45, 0.84, 0.58),
        ]):
            add_rock(f"TreeFoliage_{ti}_{ci}", tr * sc * 0.68, loc=(tx + ox * tr * 0.65, ty + oy * tr * 0.65, tz + th * oz),
                     scale=(1.22, 1.15, 0.62), subdivisions=2, jagged=0.18, seed=ti * 7 + ci + 1, mat=tmat, parent=root)
        if with_blossom:
            add_rock(f"TreeBlossom_{ti}", tr * 0.42, loc=(tx + 0.5, ty - 0.4, tz + th * 0.82),
                     scale=(1.1, 1.0, 0.55), subdivisions=2, jagged=0.22, seed=ti + 31, mat=bougain_coral, parent=root)
    # 坝头精致石砌花池与三角梅花丛（小巧多簇，叶花相间）
    for fi, (fx, fy, fz, fmat) in enumerate([
        (-30.5, 3.1, 2.25, bougain_mag), (-26.5, 3.8, 2.25, bougain_coral),
        (31.5, 3.3, 2.25, bougain_mag), (35.5, 2.7, 2.25, bougain_coral),
        (43.2, 7.6, 2.35, bougain_mag), (53.2, 14.2, 2.35, bougain_coral),
    ]):
        add_box(f"PlanterCurb_{fi}", (2.6, 1.4, 0.55), loc=(fx, fy, fz + 0.15), mat=trim_stone, bevel=0.05, parent=root, uv=None)
        add_rock(f"PlanterLeaf_{fi}", 0.85, loc=(fx, fy, fz + 0.62), scale=(1.35, 0.85, 0.55), subdivisions=2, jagged=0.18, seed=fi + 11, mat=pine_dark, parent=root)
        for bi, (bx, by) in enumerate([(-0.55, 0.1), (0.05, -0.15), (0.58, 0.12)]):
            add_rock(f"PlanterBloom_{fi}_{bi}", 0.42, loc=(fx + bx, fy + by, fz + 0.92), scale=(1.15, 0.95, 0.68), subdivisions=1, jagged=0.22, seed=fi * 5 + bi, mat=fmat, parent=root)

    info = export_glb(os.path.join(OUT_DIR, "shangli_reservoir.glb"))
    info.update({
        "id": "shangli_reservoir",
        "name": "上李水库公园（百年花岗岩拱坝与湖畔景观）",
        "x": 2222.0,
        "z": 8085.0,
        "yOffset": 70.2,
        "groundMode": "sea",
        "rotY": -0.90,
        "visRadius": 22000,
        "replaceZones": [],
        "source": "实测 OSM 上李水库公园(way/164682511)库面高程 70.2m 与西南百年条石大坝落差带(2222,8085) + Blender 5.1 程序化精致建模",
    })
    return info


BATCH6_BUILDERS = [
    build_gulangyu_shuzhuang,
    build_jimei_yuanboyuan,
    build_huandao_yefengzhai,
    build_wuyuan_wetland_maze,
    build_trail_pangui_tower,
    build_trail_spiral_tower,
    build_trail_wanshi_damiangjin,
    build_shangli_reservoir,
]
