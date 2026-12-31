r"""Build 22 iconic Xiamen landmark, bridge, airport & coastal GLB models in Blender 5.1 with packed PBR textures.

Run via:
  "E:\Steam\steamapps\common\Blender\blender.exe" --background --python tools\buildings\build_landmarks.py

Outputs:
  frontend/public/models/landmarks/<id>.glb
  frontend/public/models/landmarks/manifest.json

Coordinates are anchored to real OpenStreetMap building centroids/landmarks from
frontend/public/data/ (buildings.bin & city.json). The 3D architectural geometry
is original procedural modeling by this project, not extracted from commercial maps.
"""

import json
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
    mat_classic_facade,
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


def build_twin_towers():
    """Shimao Straits Tower (厦门双子塔 A 300m + B 261m + podium), dual curved sails."""
    reset_scene()
    glass_a = mat_curtain_wall("emit_night_twin_glass", glass_hex=0x2d6688, mullion_hex=0xd4dfe8,
                               cols=8, rows=10, lit_prob=0.42, emit_strength=1.6, seed=101, size=256)
    mullion = make_mat("alu_mullion", 0xd4dde5, roughness=0.28, metallic=0.65)
    podium_stone = mat_granite("podium_stone", stone_hex=0xdad4c8, seam_hex=0xa59e92, rows=6, cols=4, seed=102)
    podium_glass = mat_curtain_wall("emit_night_podium_glass", glass_hex=0x244e6a, mullion_hex=0xd0dbe4,
                                    cols=6, rows=4, lit_prob=0.65, emit_strength=1.5, seed=103, size=256)
    emit_band = make_mat("emit_night_gold", 0xffe4a8, roughness=0.3, metallic=0.1, emission=0xffd27a, emission_strength=1.8)
    emit_crown = make_mat("emit_night_cyan", 0xaee8ff, roughness=0.25, metallic=0.2, emission=0x7ad6ff, emission_strength=2.2)

    def make_sail_tower(name, cx, cy, height, yaw_rad, lean_sign):
        grp = make_empty(name, loc=(cx, cy, 0.0))
        grp.rotation_euler = (0.0, 0.0, yaw_rad)
        n_rings = 18
        n_pts = 20
        rings = []
        for r in range(n_rings):
            t = r / (n_rings - 1)
            z = -6.0 + t * (height + 6.0)
            # Sail profile: swells at mid-height, tapers smoothly toward top
            bulge = 1.0 + 0.14 * math.sin(t * math.pi) - 0.56 * (t ** 1.9)
            rx = 26.5 * bulge
            ry = 16.5 * (1.0 - 0.42 * (t ** 1.5))
            # Subtle graceful sail curve
            curve_y = lean_sign * 4.5 * math.sin(t * math.pi * 0.9)
            ring = []
            for s in range(n_pts):
                a = 2.0 * math.pi * s / n_pts
                # Pointed sail tips along +-X
                px = math.cos(a) * rx
                py = math.sin(a) * ry * (1.0 - 0.22 * (math.cos(a) ** 2)) + curve_y
                # Slanted dramatic crown cut at top
                z_cut = z
                if t > 0.82:
                    frac = (t - 0.82) / 0.18
                    z_cut += (px / max(rx, 1.0)) * 22.0 * frac * lean_sign
                ring.append((px, py, z_cut))
            rings.append(ring)
        add_loft(name + "_glass", rings, mat=glass_a, cap_bottom=True, cap_top=True, smooth=True,
                 parent=grp, uv="cyl", uv_scale=(4.0, 0.028))

        # Architectural vertical aluminum ribs (10 vertical fins wrapping the sail)
        for s_idx in range(0, n_pts, 2):
            rib_pts = [
                (rings[r][s_idx][0] * 1.018, rings[r][s_idx][1] * 1.018, rings[r][s_idx][2])
                for r in range(n_rings)
            ]
            add_tube(f"{name}_rib_{s_idx}", rib_pts, radius=0.45, segments=5, mat=mullion, parent=grp)

        # Horizontal structural refuge/lighting bands every ~40 m
        for r in (4, 8, 12, 15, 16):
            band_ring0 = [(p[0] * 1.02, p[1] * 1.02, p[2] - 1.1) for p in rings[r]]
            band_ring1 = [(p[0] * 1.02, p[1] * 1.02, p[2] + 1.1) for p in rings[r]]
            mat_b = emit_crown if r >= 15 else emit_band
            add_loft(f"{name}_band_{r}", [band_ring0, band_ring1], mat=mat_b, cap_bottom=False, cap_top=False, smooth=True, parent=grp, uv=None)

        # Top sculptural crown fin
        top_ring = rings[-1]
        crown0 = [(p[0] * 0.96, p[1] * 0.96, p[2]) for p in top_ring]
        crown1 = [(p[0] * 0.82, p[1] * 0.65, p[2] + 9.0) for p in top_ring]
        add_loft(name + "_crown", [crown0, crown1], mat=mullion, cap_bottom=False, cap_top=True, smooth=True, parent=grp, uv=None)
        tip = max(top_ring, key=lambda p: p[2])
        red_beacon = make_mat("emit_night_red", 0xff3b2f, roughness=0.2, emission=0xff2a1f, emission_strength=3.0)
        add_sphere(name + "_beacon", 1.1, u_segs=8, v_segs=6, loc=(tip[0] * 0.8, tip[1] * 0.65, tip[2] + 10.2), mat=red_beacon, parent=grp, uv=None)
        return grp

    # Exact relative OSM offsets around midpoint (-1643.9, 9049.8):
    # Three.js (dx, dz) -> Blender (dx, -dz)
    # A tower: (-52.9, -54.3) Three -> (-52.9, +54.3) Blender
    # B tower: (+52.9, +54.3) Three -> (+52.9, -54.3) Blender
    ang = math.radians(-45.0)
    make_sail_tower("TowerA", -52.9, 54.3, 300.0, ang, 1.0)
    make_sail_tower("TowerB", 52.9, -54.3, 261.0, ang, -1.0)

    # Connecting modern podium mall between A and B
    pod = make_empty("Podium", loc=(0.0, 0.0, 0.0))
    pod.rotation_euler = (0.0, 0.0, ang)
    add_box("Podium_Base", (132.0, 48.0, 26.0), loc=(0.0, 0.0, 7.0), mat=podium_stone, bevel=1.4, parent=pod, uv_scale=0.05)
    add_box("Podium_Glass", (126.0, 50.2, 14.0), loc=(0.0, 0.0, 12.0), mat=podium_glass, bevel=0.8, parent=pod, uv_scale=(0.04, 0.06))
    add_box("Podium_Canopy", (136.0, 54.0, 2.2), loc=(0.0, 0.0, 20.5), mat=mullion, bevel=0.4, parent=pod, uv=None)
    add_box("Podium_Glow", (128.0, 50.8, 1.2), loc=(0.0, 0.0, 19.0), mat=emit_band, parent=pod, uv=None)
    add_box("Podium_Awning", (28.0, 10.0, 0.8), loc=(0.0, -28.0, 8.2), mat=mullion, bevel=0.15, parent=pod, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "twin_towers.glb"))
    info.update({
        "id": "twin_towers",
        "name": "世茂海峡大厦（厦门双子塔）",
        "x": -1643.9,
        "z": 9049.8,
        "yOffset": 0.0,
        "rotY": 0.0,
        "visRadius": 22000,
        "replaceZones": [[-1697, 8995, 38], [-1591, 9104, 38], [-1653, 9056, 34]],
        "source": "OSM way A/B 塔坐标锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_bagua_building():
    """Scale-correct Gulangyu Organ Museum guided by OSM and public photographs."""
    reset_scene()
    root = make_empty("BaguaBuilding")

    stone = mat_granite("bagua_limestone", stone_hex=0xc8c3b8, seam_hex=0x9c958a, rows=7, cols=5, seed=2101)
    facade = make_mat("bagua_lime_plaster", 0xd7cfbf, roughness=0.82)
    red_brick = mat_minnan_brick("bagua_waterwheel_brick", brick_hex=0x94493d, mortar_hex=0xc6b8a8,
                                 rows=10, cols=7, seed=2103)
    dome_tile = mat_roof_tile("bagua_crimson_dome_tiles", tile_hex=0xb53c32, groove_hex=0x76251f,
                              cols=18, rows=12, roughness=0.38, metallic=0.04, seed=2104)
    trim = make_mat("bagua_painted_limestone", 0xe3ded4, roughness=0.55)
    trim_shadow = make_mat("bagua_recess_shadow", 0x41434a, roughness=0.48)
    timber = make_mat("bagua_window_sash", 0x49372f, roughness=0.52)
    glass = make_mat("emit_night_bagua_glass", 0x64717a, roughness=0.20,
                     emission=0xffd8a4, emission_strength=0.42)
    finial = make_mat("bagua_bronze_finial", 0x8e7140, roughness=0.34, metallic=0.68)

    def tuscan_column(name, x, y, base, height, radius):
        shaft_h = height - 0.72
        add_box(name + "_plinth", (radius * 2.65, radius * 2.65, 0.30),
                loc=(x, y, base + 0.15), mat=trim, bevel=0.04, parent=root, uv=None)
        add_cyl(name + "_base_torus", radius * 1.22, 0.20, segments=20,
                loc=(x, y, base + 0.40), mat=trim, parent=root, uv=None)
        add_cyl(name + "_shaft", radius, shaft_h, segments=24,
                loc=(x, y, base + 0.54 + shaft_h * 0.5), mat=trim,
                r_top=radius * 0.91, parent=root, uv=None)
        add_cyl(name + "_neck", radius * 1.14, 0.22, segments=20,
                loc=(x, y, base + height - 0.29), mat=trim, parent=root, uv=None)
        add_box(name + "_abacus", (radius * 2.65, radius * 2.65, 0.34),
                loc=(x, y, base + height - 0.17), mat=trim, bevel=0.035, parent=root, uv=None)

    # Site plinth, raised gallery and the broad front stair.
    add_box("StoneTerrace", (59.0, 39.0, 2.2), loc=(0.0, 0.0, 1.1),
            mat=stone, bevel=0.25, parent=root, uv_scale=0.14)
    for step in range(7):
        width = 15.0 + step * 0.7
        depth = 0.8
        z = 0.33 + step * 0.29
        y = -24.1 + step * 0.8
        add_box("EntranceStep_" + str(step), (width, depth, 0.36), loc=(0, y, z),
                mat=stone, bevel=0.035, parent=root, uv_scale=0.18)
    gallery_columns = [(-23.5 + i * 7.82, -17.1) for i in range(7)]
    gallery_columns += [(-23.5 + i * 7.82, 17.1) for i in range(7)]
    gallery_columns += [(-27.4, -10.2 + i * 6.8) for i in range(4)]
    gallery_columns += [(27.4, -10.2 + i * 6.8) for i in range(4)]
    for idx, (x, y) in enumerate(gallery_columns):
        tuscan_column("GalleryPier_" + str(idx), x, y, 2.18, 3.82, 0.34)

    # Main three-storey volume uses the published 53.3 m by 33 m proportions.
    width, depth = 50.5, 30.0
    base, top = 2.2, 15.55
    add_box("ThreeStoreyMasonry", (width, depth, top - base), loc=(0, 0, (top + base) * 0.5),
            mat=facade, bevel=0.22, parent=root, uv_scale=(0.075, 0.09))
    add_box("LowerStringCourse", (51.0, 30.5, 0.42), loc=(0, 0, 8.55),
            mat=trim, bevel=0.06, parent=root, uv=None)
    add_box("UpperStringCourse", (51.0, 30.5, 0.38), loc=(0, 0, 12.08),
            mat=trim, bevel=0.05, parent=root, uv=None)

    def facade_window(name, side, along, center_z):
        window_w, window_h = 1.66, 2.34
        if side in ("front", "back"):
            sign = -1 if side == "front" else 1
            face = sign * (depth * 0.5 + 0.055)
            pane = (window_w - 0.20, 0.11, window_h - 0.18)
            location = (along, face, center_z)
            add_box(name + "_opening", (window_w + 0.26, 0.15, window_h + 0.25),
                    (along, face - sign * 0.035, center_z), mat=trim_shadow, parent=root, uv=None)
            add_box(name + "_glass", pane, location, mat=glass, parent=root, uv=None)
            for sx in (-1, 0, 1):
                add_box(name + "_sash_v" + str(sx), (0.075, 0.16, window_h - 0.16),
                        (along + sx * window_w * 0.36, face + sign * 0.07, center_z), mat=timber, parent=root, uv=None)
            add_box(name + "_sash_h", (window_w - 0.12, 0.16, 0.075),
                    (along, face + sign * 0.075, center_z), mat=timber, parent=root, uv=None)
            add_box(name + "_sill", (window_w + 0.30, 0.34, 0.16),
                    (along, face + sign * 0.12, center_z - window_h * 0.5), mat=trim, parent=root, uv=None)
            for sx in (-1, 1):
                add_box(name + "_jamb" + str(sx), (0.105, 0.24, window_h + 0.10),
                        (along + sx * window_w * 0.5, face + sign * 0.11, center_z), mat=trim, parent=root, uv=None)
        else:
            sign = -1 if side == "left" else 1
            face = sign * (width * 0.5 + 0.055)
            pane = (0.11, window_w - 0.20, window_h - 0.18)
            location = (face, along, center_z)
            add_box(name + "_opening", (0.15, window_w + 0.26, window_h + 0.25),
                    (face - sign * 0.035, along, center_z), mat=trim_shadow, parent=root, uv=None)
            add_box(name + "_glass", pane, location, mat=glass, parent=root, uv=None)
            for sy in (-1, 0, 1):
                add_box(name + "_sash_v" + str(sy), (0.16, 0.075, window_h - 0.16),
                        (face + sign * 0.07, along + sy * window_w * 0.36, center_z), mat=timber, parent=root, uv=None)
            add_box(name + "_sash_h", (0.16, window_w - 0.12, 0.075),
                    (face + sign * 0.075, along, center_z), mat=timber, parent=root, uv=None)
            add_box(name + "_sill", (0.34, window_w + 0.30, 0.16),
                    (face + sign * 0.12, along, center_z - window_h * 0.5), mat=trim, parent=root, uv=None)
            for sy in (-1, 1):
                add_box(name + "_jamb" + str(sy), (0.24, 0.105, window_h + 0.10),
                        (face + sign * 0.11, along + sy * window_w * 0.5, center_z), mat=trim, parent=root, uv=None)

    for floor, z in enumerate((4.05, 8.35, 12.65)):
        for idx, x in enumerate((-20.5, -14.0, -7.0, 0.0, 7.0, 14.0, 20.5)):
            if floor != 0 or x != 0.0:
                facade_window("FrontWin_" + str(floor) + "_" + str(idx), "front", x, z)
            facade_window("BackWin_" + str(floor) + "_" + str(idx), "back", x, z)
        for idx, y in enumerate((-8.2, -2.8, 2.8, 8.2)):
            facade_window("LeftWin_" + str(floor) + "_" + str(idx), "left", y, z)
            facade_window("RightWin_" + str(floor) + "_" + str(idx), "right", y, z)

    # Arched double-leaf entrance and the two-storey Tuscan loggia.
    front_face = -(depth * 0.5 + 0.10)
    add_box("EntryRecess", (4.35, 0.18, 3.85), (0.0, front_face, 4.12), mat=trim_shadow, parent=root, uv=None)
    for side in (-1, 1):
        add_box("EntryDoor_" + str(side), (1.75, 0.18, 3.15),
                (side * 0.91, front_face - 0.12, 3.94), mat=timber, bevel=0.05, parent=root, uv=None)
        add_box("EntryPanel_" + str(side), (1.13, 0.08, 2.32),
                (side * 0.91, front_face - 0.23, 3.90), mat=stone, bevel=0.04, parent=root, uv=None)
        add_cyl("EntryPull_" + str(side), 0.055, 0.08, segments=10,
                loc=(side * 0.18, front_face - 0.31, 3.85), rot=(math.pi * 0.5, 0, 0), mat=finial, parent=root, uv=None)
    add_box("EntryLimestoneLintel", (4.65, 0.48, 0.42), (0.0, front_face - 0.10, 6.04), mat=trim, parent=root, uv=None)
    add_box("EntryTransom", (3.58, 0.10, 0.48), (0.0, front_face - 0.20, 5.77), mat=glass, parent=root, uv=None)
    front_cols = (-20.0, -12.0, -4.0, 4.0, 12.0, 20.0)
    for side in (-1, 1):
        for idx, x in enumerate(front_cols):
            tuscan_column("Loggia_" + str(side) + "_" + str(idx), x, side * 16.25, 6.0, 9.2, 0.55)
    for side in (-1, 1):
        for idx, y in enumerate((-10.0, -3.4, 3.4, 10.0)):
            tuscan_column("LoggiaEnd_" + str(side) + "_" + str(idx), side * 25.6, y, 6.0, 9.2, 0.50)

    # Symmetric triangular gable ends sit above the stone loggia.
    for side in (-1, 1):
        y0 = side * 17.08
        y1 = side * 16.52
        ring0 = [(-10.7, y0, 15.73), (10.7, y0, 15.73), (0.0, y0, 18.0)]
        ring1 = [(-10.7, y1, 15.73), (10.7, y1, 15.73), (0.0, y1, 18.0)]
        add_loft("ClassicalGable_" + str(side), [ring0, ring1], mat=trim,
                 smooth=False, parent=root, uv=None)

    # Cornice and the brick waterwheel frieze visible beneath the outer roof line.
    for idx, x in enumerate([v * 1.05 for v in range(-23, 24, 2)]):
        for side in (-1, 1):
            add_box("WaterwheelFront_" + str(idx) + "_" + str(side), (0.34, 0.20, 0.42),
                    (x, side * 15.05, 15.52), mat=red_brick if idx % 2 else trim, parent=root, uv=None)
    for idx, y in enumerate([v * 1.0 for v in range(-13, 14, 2)]):
        for side in (-1, 1):
            add_box("WaterwheelSide_" + str(idx) + "_" + str(side), (0.20, 0.34, 0.42),
                    (side * 25.5, y, 15.52), mat=red_brick if idx % 2 else trim, parent=root, uv=None)
    add_box("MainCornice", (53.3, 33.0, 0.62), loc=(0, 0, 15.95),
            mat=trim, bevel=0.11, parent=root, uv=None)
    add_box("TerracottaRoofEdge", (54.0, 33.7, 0.42), loc=(0, 0, 16.39),
            mat=red_brick, bevel=0.08, parent=root, uv_scale=0.12)

    # Low octagonal roof tiers, octagonal lantern drum and eight-ribbed red dome.
    oct_phase = math.pi / 8.0
    for tier, (radius, z, height) in enumerate(((16.3, 16.62, 0.62), (14.3, 17.23, 0.62), (12.5, 17.84, 0.72))):
        add_cyl("OctagonalRoofTier_" + str(tier), radius, height, segments=8,
                loc=(0, 0, z), mat=dome_tile if tier == 2 else red_brick,
                smooth=False, parent=root, uv_scale=(8.0, 0.14))
        add_cyl("OctagonalTierTrim_" + str(tier), radius + 0.28, 0.16, segments=8,
                loc=(0, 0, z - height * 0.5 + 0.12), mat=trim, smooth=False, parent=root, uv=None)

    drum_radius = 10.7
    drum_base, drum_top = 18.55, 21.05
    add_cyl("OctagonalDomeDrum", drum_radius, drum_top - drum_base, segments=8,
            loc=(0, 0, (drum_base + drum_top) * 0.5), mat=facade, smooth=False,
            parent=root, uv="cyl", uv_scale=(8.0, 0.11))
    for idx in range(8):
        angle = oct_phase + idx * math.pi / 4.0
        x, y = math.cos(angle) * drum_radius * 0.985, math.sin(angle) * drum_radius * 0.985
        add_cyl("DrumPilaster_" + str(idx), 0.26, drum_top - drum_base - 0.22, segments=12,
                loc=(x, y, (drum_base + drum_top) * 0.5), mat=trim, parent=root, uv=None)
        face_angle = angle + math.pi / 4.0
        nx, ny = math.cos(face_angle), math.sin(face_angle)
        tangent = (-ny, nx)
        center_x, center_y = nx * (drum_radius * 0.92), ny * (drum_radius * 0.92)
        win_angle = face_angle + math.pi * 0.5
        wx, wy = tangent[0] * 1.15, tangent[1] * 1.15
        add_box("DrumRecess_" + str(idx), (1.95, 0.16, 2.05),
                (center_x, center_y, 19.72), rot=(0, 0, win_angle), mat=trim_shadow, parent=root, uv=None)
        add_box("DrumWindow_" + str(idx), (1.30, 0.12, 1.72),
                (center_x + wx * 0.08, center_y + wy * 0.08, 19.76), rot=(0, 0, win_angle), mat=glass, parent=root, uv=None)
        add_box("DrumMullion_" + str(idx), (0.08, 0.17, 1.66),
                (center_x + wx * 0.16, center_y + wy * 0.16, 19.76), rot=(0, 0, win_angle), mat=timber, parent=root, uv=None)
    add_cyl("DomeDrumCornice", drum_radius + 0.58, 0.38, segments=8,
            loc=(0, 0, drum_top + 0.08), mat=trim, smooth=False, parent=root, uv=None)

    dome_rings = []
    dome_top = 26.2
    dome_height = dome_top - (drum_top + 0.27)
    for ring in range(13):
        t = ring / 12.0
        ring_radius = drum_radius * math.cos(t * math.pi * 0.5)
        ring_z = dome_top - dome_height + dome_height * math.sin(t * math.pi * 0.5)
        dome_rings.append([
            (math.cos(2 * math.pi * idx / 32.0) * ring_radius,
             math.sin(2 * math.pi * idx / 32.0) * ring_radius, ring_z)
            for idx in range(32)
        ])
    add_loft("CrimsonHemisphericalDome", dome_rings, mat=dome_tile,
             cap_bottom=False, cap_top=True, smooth=True, parent=root, uv="cyl", uv_scale=(12.0, 0.20))
    rib_mat = make_mat("bagua_dome_ribs", 0x9c3028, roughness=0.45)
    for idx in range(8):
        point = 2 * math.pi * idx / 8.0
        pts = []
        for ring in range(12):
            t = ring / 12.0
            radius = (drum_radius + 0.10) * math.cos(t * math.pi * 0.5)
            z = dome_top - dome_height + dome_height * math.sin(t * math.pi * 0.5)
            pts.append((math.cos(point) * radius, math.sin(point) * radius, z))
        pts.append((0.0, 0.0, dome_top))
        add_tube("DomeRib_" + str(idx), pts, radius=0.12, segments=5, mat=rib_mat, parent=root)

    add_cyl("DomeFinialFoot", 0.34, 0.15, segments=12, loc=(0, 0, 26.25), mat=trim, parent=root, uv=None)
    add_cyl("DomeFinial", 0.075, 0.40, segments=10, loc=(0, 0, 26.40), mat=finial, r_top=0.025, parent=root, uv=None)

    meshes = [obj for obj in root.children if obj.type == "MESH"]
    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.join()
        bpy.context.view_layer.objects.active.name = "BaguaArchitecture"

    info = export_glb(os.path.join(OUT_DIR, "bagua_building.glb"))
    info["referenceDimensions"] = {"facadeWidthMeters": 53.3, "depthMeters": 33.0, "overallHeightMeters": 26.6}
    info.update({
        "id": "bagua_building",
        "name": "八卦楼（鼓浪屿风琴博物馆）",
        "x": -3720.8,
        "z": 7737.8,
        "yOffset": 0.0,
        "rotY": math.radians(46.0),
        "visRadius": 14000,
        "replaceZones": [[-3721, 7738, 38]],
        "source": "OSM way/164652578 footprint + 53.3 x 33 x 26.6 m measured dimensions and architectural details from Southeast Network/Xiamen Daily (https://xm.fjsen.com/wap/2024-09/26/content_31744720_0.htm) + Wikimedia Commons CC0 photograph (https://commons.wikimedia.org/wiki/File:%E8%BF%9C%E7%9C%BA%E5%85%AB%E5%8D%A6%E6%A5%BC001.jpg); original Blender geometry",
    })
    return info


def build_nanputuo_hall():
    """Nanputuo Temple Main Hall (大雄宝殿) + Wanshou White Pagoda (万寿塔)."""
    reset_scene()
    marble = mat_granite("temple_granite", stone_hex=0xe2ddd2, seam_hex=0xb8b1a4, rows=6, cols=4, seed=301)
    pillar_red = make_mat("vermilion", 0x9c231c, roughness=0.45)
    wall_ochre = mat_minnan_brick("temple_ochre_wall", brick_hex=0xcf9b4c, mortar_hex=0xe7d9be, rows=10, cols=5, seed=302)
    roof_gold = mat_roof_tile("glazed_gold_tile", tile_hex=0xd99026, groove_hex=0x8d5710, cols=16, rows=12, roughness=0.26, metallic=0.18, seed=303)
    ridge_orn = make_mat("ridge_ornament", 0xe8b546, roughness=0.3, metallic=0.2)
    pagoda_white = mat_granite("pagoda_stone", stone_hex=0xefebe2, seam_hex=0xcbc4b8, rows=8, cols=4, seed=304)
    bronze = make_mat("bronze", 0x4c4032, roughness=0.4, metallic=0.65)
    beam_paint = make_mat("dougong_paint", 0x1e5c4a, roughness=0.48)
    lantern_glow = make_mat("emit_night_warm", 0xffcf77, roughness=0.3, emission=0xffaa33, emission_strength=1.8)

    root = make_empty("Nanputuo")
    # Main Hall platform & stairs
    add_box("Terrace", (34.0, 24.0, 8.5), loc=(0, 0, -1.5), mat=marble, bevel=0.25, parent=root, uv_scale=0.14)
    add_box("HallBody", (24.0, 15.0, 7.2), loc=(0, 0, 6.2), mat=wall_ochre, parent=root, uv_scale=0.14)
    add_box("DougongFrieze", (25.6, 16.6, 0.85), loc=(0, 0, 9.35), mat=beam_paint, parent=root, uv=None)
    # Front & back vermilion pillars
    for sx in (-11.0, -6.6, -2.2, 2.2, 6.6, 11.0):
        for sy in (-8.4, 8.4):
            add_cyl(f"Pillar_{int(sx)}_{int(sy)}", 0.42, 7.2, segments=12, loc=(sx, sy, 6.2), mat=pillar_red, parent=root, uv=None)
            add_cyl(f"PillarBase_{int(sx)}_{int(sy)}", 0.62, 0.55, segments=10, loc=(sx, sy, 2.9), mat=marble, parent=root, uv=None)
    # Entrance glowing doors & gold plaque
    add_box("DoorGlow", (8.0, 0.4, 4.4), loc=(0, -7.6, 5.0), mat=lantern_glow, parent=root)
    add_box("Plaque", (4.6, 0.3, 1.5), loc=(0, -8.8, 9.3), mat=ridge_orn, parent=root)
    # Double-tier Minnan swallowtail roof
    add_minnan_roof("RoofLower", 26.5, 17.5, 9.6, 4.2, eave_overhang=2.8, ridge_ratio=0.66, swallowtail=1.4, roof_mat=roof_gold, ridge_mat=ridge_orn, parent=root)
    add_box("Clerestory", (18.5, 10.5, 2.8), loc=(0, 0, 13.6), mat=pillar_red, parent=root)
    add_minnan_roof("RoofUpper", 19.0, 11.0, 14.8, 5.2, eave_overhang=2.4, ridge_ratio=0.58, swallowtail=2.0, roof_mat=roof_gold, ridge_mat=ridge_orn, parent=root)
    # Front courtyard bronze incense tripod
    add_cyl("IncenseBase", 1.8, 1.2, segments=8, loc=(0, -15.5, 0.4), mat=marble, parent=root)
    add_cyl("IncenseBowl", 1.3, 1.8, segments=12, loc=(0, -15.5, 1.9), mat=bronze, r_top=1.5, parent=root)
    add_box("Stairs", (9.0, 4.0, 2.6), loc=(0, -13.0, 1.2), mat=marble, parent=root)

    # Wanshou Pagoda at exact OSM offset from (-861.6, 8500.3) -> (-891.9, 8511.3):
    # Three.js (-30.3, +11.0) -> Blender (-30.3, -11.0)
    pag = make_empty("WanshouPagoda", loc=(-30.3, -11.0, -1.5), parent=root)
    add_cyl("PagPlinth", 6.5, 6.0, segments=8, loc=(0, 0, -1.0), mat=marble, smooth=False, parent=pag)
    add_cyl("PagBase", 5.2, 2.6, segments=8, loc=(0, 0, 3.2), mat=pagoda_white, smooth=False, parent=pag)
    z = 4.5
    for tier in range(9):
        rad = 4.2 * (1.0 - tier * 0.068)
        h_t = 1.65 * (1.0 - tier * 0.03)
        add_cyl(f"PagTier_{tier}", rad, h_t, segments=8, loc=(0, 0, z + h_t * 0.5), mat=pagoda_white, r_top=rad * 0.94, smooth=False, parent=pag)
        add_cyl(f"PagEave_{tier}", rad * 1.34, 0.55, segments=8, loc=(0, 0, z + h_t + 0.15), mat=marble, r_top=rad * 0.86, smooth=False, parent=pag)
        z += h_t + 0.25
    add_cyl("PagSpire", 0.9, 3.4, segments=8, loc=(0, 0, z + 1.6), mat=ridge_orn, r_top=0.08, parent=pag)

    info = export_glb(os.path.join(OUT_DIR, "nanputuo_hall.glb"))
    info.update({
        "id": "nanputuo_hall",
        "name": "南普陀寺（大雄宝殿与万寿塔）",
        "x": -861.6,
        "z": 8500.3,
        "yOffset": 0.0,
        "rotY": 0.0,
        "visRadius": 6500,
        "replaceZones": [[-892, 8511, 16], [-832, 8483, 24]],
        "source": "OSM way/151181439 & 万寿塔锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_nanxun_building():
    """Jimei Nanxun Building (集美学村 · 南薰楼), iconic Jiageng architecture."""
    reset_scene()
    granite = mat_granite("jiageng_granite", stone_hex=0xaca69c, seam_hex=0x7c766d, rows=6, cols=4, seed=401)
    cream = mat_classic_facade("emit_night_nanxun_wall", wall_hex=0xefe6d5, win_hex=0x344a5c,
                               cols=5, rows=4, lit_prob=0.52, emit_strength=1.35, seed=402)
    red_brick = mat_minnan_brick("minnan_brick", brick_hex=0xad4430, mortar_hex=0xded6c8, rows=12, cols=6, seed=403)
    green_tile = mat_roof_tile("jiageng_green_roof", tile_hex=0x1e7d58, groove_hex=0x104732, cols=16, rows=12, roughness=0.26, metallic=0.14, seed=404)
    ridge_cream = make_mat("ridge_stone", 0xe5dfd0, roughness=0.5)
    win_glow = make_mat("emit_night_warm", 0xffe0a0, roughness=0.25, emission=0xffc96b, emission_strength=1.4)

    root = make_empty("NanxunBuilding")
    # Granite podium base
    add_box("Base", (60.0, 18.0, 9.0), loc=(0, 0, -2.0), mat=granite, bevel=0.3, parent=root, uv_scale=0.12)

    # Central 13-story Jiageng tower ("Western suit")
    add_box("CenterBody", (18.0, 15.5, 36.0), loc=(0, 0, 20.5), mat=cream, bevel=0.3, parent=root, uv_scale=(0.075, 0.082))
    # Red brick vertical corner pilasters
    for sx in (-8.8, 8.8):
        for sy in (-7.6, 7.6):
            add_box(f"Pilaster_{int(sx)}_{int(sy)}", (1.5, 1.5, 36.0), loc=(sx, sy, 20.5), mat=red_brick, parent=root, uv_scale=0.18)
    # Horizontal floor stringcourses & glowing window strips
    for fl in range(11):
        fz = 5.0 + fl * 3.0
        add_box(f"Band_{fl}", (18.6, 16.1, 0.35), loc=(0, 0, fz - 1.2), mat=granite, parent=root)
        add_box(f"WinStrip_{fl}", (14.2, 15.8, 1.35), loc=(0, 0, fz), mat=win_glow, parent=root)
    # Crown double Minnan green glazed roof ("Minnan straw hat")
    add_minnan_roof("CenterRoof1", 19.5, 17.0, 38.4, 4.0, eave_overhang=2.4, swallowtail=1.5, roof_mat=green_tile, ridge_mat=ridge_cream, parent=root)
    add_box("CenterTopBox", (12.5, 10.5, 3.8), loc=(0, 0, 42.6), mat=red_brick, parent=root)
    add_minnan_roof("CenterRoof2", 13.0, 11.0, 44.4, 4.8, eave_overhang=2.2, swallowtail=2.0, roof_mat=green_tile, ridge_mat=ridge_cream, parent=root)

    # Symmetrical East & West 5-story wings
    for sx in (-1, 1):
        wx = sx * 19.5
        add_box(f"Wing_{sx}", (21.0, 13.5, 16.5), loc=(wx, 0, 10.75), mat=cream, bevel=0.2, parent=root, uv_scale=(0.08, 0.082))
        for fl in range(5):
            fz = 4.6 + fl * 3.0
            add_box(f"WingWin_{sx}_{fl}", (17.5, 13.8, 1.3), loc=(wx, 0, fz), mat=win_glow, parent=root)
        # Front colonnade pillars
        for k in range(5):
            px = wx - 8.0 + k * 4.0
            add_cyl(f"WingCol_{sx}_{k}", 0.35, 16.0, segments=8, loc=(px, -7.2, 10.5), mat=cream, parent=root)
        add_minnan_roof(f"WingRoof_{sx}", 21.5, 14.2, 19.0, 4.4, eave_overhang=2.0, swallowtail=1.4, roof_mat=green_tile, ridge_mat=ridge_cream, loc=(wx, 0, 0), parent=root)

    info = export_glb(os.path.join(OUT_DIR, "nanxun_building.glb"))
    info.update({
        "id": "nanxun_building",
        "name": "集美学村 · 南薰楼（嘉庚建筑）",
        "x": -170.2,
        "z": -5289.9,
        "yOffset": 0.0,
        "rotY": 0.0,
        "visRadius": 12000,
        "replaceZones": [[-170, -5290, 36]],
        "source": "OSM 南薰楼坐标锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_sunlight_rock():
    """Gulangyu Sunlight Rock (日光岩) granite summit boulders + hexagonal viewing pavilion."""
    reset_scene()
    rock_mat = mat_granite("granite_rock", stone_hex=0x91887c, seam_hex=0x665f56, rows=4, cols=3, seed=501)
    rock_dark = mat_granite("granite_dark", stone_hex=0x736b61, seam_hex=0x4f4942, rows=3, cols=3, seed=502)
    stone = mat_granite("carved_stone", stone_hex=0xd2cbc0, seam_hex=0xa59e92, rows=6, cols=4, seed=503)
    pillar_red = make_mat("vermilion", 0xa0261e, roughness=0.45)
    roof_green = mat_roof_tile("pavilion_green", tile_hex=0x1e7d58, groove_hex=0x114934, cols=14, rows=10, roughness=0.28, metallic=0.14, seed=504)
    stele_red = make_mat("cliff_inscription", 0xb8291e, roughness=0.5)
    lantern = make_mat("emit_night_warm", 0xffd584, roughness=0.3, emission=0xffb84d, emission_strength=1.8)

    root = make_empty("SunlightRock")
    # Faceted angular coastal granite crags
    boulders = [
        ((0.0, 0.0, -3.0), (10.8, 9.2, 8.2), 11, rock_dark),
        ((-4.6, 2.2, 1.8), (6.8, 5.6, 5.4), 22, rock_mat),
        ((4.8, -1.9, 1.6), (6.6, 5.4, 5.2), 33, rock_mat),
        ((0.4, 0.8, 4.2), (7.2, 6.4, 4.2), 44, rock_mat),
        ((-2.4, -3.8, 2.8), (5.2, 4.4, 4.0), 55, rock_dark),
        ((3.2, 3.6, 2.0), (4.6, 4.2, 4.4), 66, rock_dark),
    ]
    for idx, (loc, sc, sd, m) in enumerate(boulders):
        add_rock(f"Boulder_{idx}", 1.0, loc=loc, scale=sc, subdivisions=2, jagged=0.25, seed=sd, mat=m, parent=root)
    add_box("CliffTablet", (2.8, 0.35, 1.8), loc=(0.0, -5.9, 5.4), rot=(math.radians(-12), 0, 0), mat=stone, bevel=0.05, parent=root)
    add_box("CliffCarve", (2.2, 0.42, 1.2), loc=(0.0, -5.95, 5.4), rot=(math.radians(-12), 0, 0), mat=stele_red, parent=root, uv=None)

    # Summit viewing deck & stone parapet
    add_cyl("Deck", 5.8, 1.2, segments=12, loc=(0, 0, 7.6), mat=stone, smooth=False, parent=root)
    for i in range(12):
        a = i * math.pi / 6.0
        add_box(f"Post_{i}", (0.35, 0.35, 1.15), loc=(math.cos(a) * 5.4, math.sin(a) * 5.4, 8.75), mat=stone, parent=root)

    # Hexagonal Minnan pavilion on top
    pav_r = 3.4
    for i in range(6):
        a = i * math.pi / 3.0
        add_cyl(f"PavPillar_{i}", 0.22, 4.2, segments=8, loc=(math.cos(a) * pav_r, math.sin(a) * pav_r, 10.3), mat=pillar_red, parent=root)
    # Curved hexagonal roof
    roof_rings = []
    for st in range(5):
        t = st / 4.0
        rad = (pav_r + 1.4) * (1.0 - t * 0.94)
        z = 12.2 + 3.4 * (t ** 1.35) + (1.0 - t) ** 1.8 * 0.65
        roof_rings.append([(math.cos(i * math.pi / 3.0) * rad, math.sin(i * math.pi / 3.0) * rad, z) for i in range(6)])
    add_loft("PavRoof", roof_rings, mat=roof_green, smooth=False, parent=root, uv="cyl", uv_scale=(6.0, 0.28))
    add_sphere("Lantern", 0.45, u_segs=10, v_segs=8, loc=(0, 0, 11.7), mat=lantern, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "sunlight_rock_pavilion.glb"))
    info.update({
        "id": "sunlight_rock_pavilion",
        "name": "鼓浪屿 · 日光岩顶亭",
        "x": -3827.1,
        "z": 8347.6,
        "yOffset": 0.0,
        "rotY": 0.0,
        "visRadius": 10000,
        "replaceZones": [],
        "source": "OSM node/1762860367 锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_hulishan_fort():
    """Hulishan Fortress (胡里山炮台) granite rampart + 28cm Krupp coastal cannon."""
    reset_scene()
    granite = mat_granite("fort_granite", stone_hex=0x918a7e, seam_hex=0x5e584f, rows=6, cols=4, seed=601)
    stone_trim = mat_granite("fort_trim", stone_hex=0xbcb4a6, seam_hex=0x8d867a, rows=5, cols=4, seed=602)
    iron = make_mat("krupp_iron", 0x262a2e, roughness=0.38, metallic=0.82)
    brass = make_mat("krupp_brass", 0xb88f38, roughness=0.32, metallic=0.78)

    root = make_empty("HulishanFort")
    # Deep fortress terrace & circular cannon emplacement
    add_cyl("FortBase", 15.5, 7.5, segments=24, loc=(0, 0, -1.75), mat=granite, smooth=False, parent=root)
    # Curved granite rampart wall (240 deg arc facing seaward -Y)
    for i in range(15):
        a = math.radians(-200 + i * 16)
        px, py = math.cos(a) * 14.0, math.sin(a) * 14.0
        add_box(f"Wall_{i}", (4.2, 2.2, 3.6), loc=(px, py, 3.5), rot=(0, 0, a + math.pi / 2), mat=granite, parent=root)
        if i % 2 == 0:
            add_box(f"Merlon_{i}", (2.1, 2.3, 1.0), loc=(px, py, 5.7), rot=(0, 0, a + math.pi / 2), mat=stone_trim, parent=root)

    # Central stone gun mount ring
    add_cyl("GunRing", 5.8, 1.3, segments=20, loc=(0, 0, 2.6), mat=stone_trim, smooth=False, parent=root)
    add_cyl("TrackRing", 5.1, 0.35, segments=20, loc=(0, 0, 3.35), mat=iron, smooth=True, parent=root)

    # 28cm Krupp Coastal Cannon aimed seaward (-Y in Blender = +Z South in Three.js)
    gun = make_empty("KruppCannon", loc=(0, 0, 3.5), parent=root)
    # Carriage cheeks & turntable
    add_box("Turntable", (3.2, 6.2, 0.7), loc=(0, 0.2, 0.35), mat=iron, bevel=0.08, parent=gun)
    for sx in (-1.0, 1.0):
        add_box(f"Cheek_{int(sx)}", (0.45, 4.4, 2.2), loc=(sx, 0.4, 1.6), mat=iron, bevel=0.06, parent=gun)
    # Tapered 13 m Krupp barrel pitched up 11 deg toward -Y
    pitch = math.radians(11.0)
    barrel_grp = make_empty("BarrelGrp", loc=(0, 0.5, 2.4), parent=gun)
    barrel_grp.rotation_euler = (-pitch, 0.0, 0.0)
    # Align cylinder along -Y by rotating X +90 deg
    add_cyl("Breech", 0.72, 3.2, segments=18, loc=(0, 1.6, 0), rot=(math.pi / 2, 0, 0), mat=iron, r_top=0.66, parent=barrel_grp)
    add_cyl("MidBarrel", 0.64, 4.5, segments=18, loc=(0, -2.1, 0), rot=(math.pi / 2, 0, 0), mat=iron, r_top=0.48, parent=barrel_grp)
    add_cyl("MuzzleTube", 0.48, 5.2, segments=18, loc=(0, -6.9, 0), rot=(math.pi / 2, 0, 0), mat=iron, r_top=0.38, parent=barrel_grp)
    add_cyl("MuzzleRing", 0.46, 0.45, segments=18, loc=(0, -9.4, 0), rot=(math.pi / 2, 0, 0), mat=brass, parent=barrel_grp)
    add_cyl("BreechCap", 0.65, 0.55, segments=16, loc=(0, 3.3, 0), rot=(math.pi / 2, 0, 0), mat=brass, parent=barrel_grp)
    for y_hoop, r_hoop in [(0.1, 0.71), (-1.2, 0.65), (-3.8, 0.56), (-5.6, 0.49)]:
        add_cyl(f"Hoop_{int(abs(y_hoop)*10)}", r_hoop, 0.35, segments=18, loc=(0, y_hoop, 0), rot=(math.pi / 2, 0, 0), mat=brass, parent=barrel_grp, uv=None)
    for sx in (-1.35, 1.35):
        add_cyl(f"GearWheel_{int(sx*10)}", 0.48, 0.14, segments=14, loc=(sx, 0.6, 1.5), rot=(0, math.pi / 2, 0), mat=brass, parent=gun, uv=None)
    # Curved steel gun shield
    add_box("Shield", (3.6, 0.25, 2.5), loc=(0, -1.8, 2.3), rot=(math.radians(18), 0, 0), mat=iron, bevel=0.05, parent=gun)

    info = export_glb(os.path.join(OUT_DIR, "hulishan_fort.glb"))
    info.update({
        "id": "hulishan_fort",
        "name": "胡里山炮台（克虏伯海岸大炮）",
        "x": 160.4,
        "z": 9798.2,
        "yOffset": 0.0,
        "rotY": math.radians(-20.0),
        "visRadius": 6000,
        "replaceZones": [[160, 9798, 40]],
        "source": "OSM node/3126479317 锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_coastal_pavilion():
    """Xialifornia coastal boardwalk viewing pavilion + surfboard rack for all 10 sunset spots."""
    reset_scene()
    cedar = mat_wood_deck("cedar_deck", wood_hex=0xa5744a, groove_hex=0x4f3520, planks=12, seed=701)
    teak = make_mat("teak_bench", 0x764c2c, roughness=0.65)
    steel = make_mat("white_steel", 0xedf1f5, roughness=0.32, metallic=0.5)
    canopy = make_mat("sail_canopy", 0xfaf7f0, roughness=0.62)
    surf_coral = make_mat("surf_coral", 0xf25c43, roughness=0.22, metallic=0.05)
    surf_teal = make_mat("surf_teal", 0x18b7a5, roughness=0.22, metallic=0.05)
    surf_sun = make_mat("surf_sun", 0xf6b92b, roughness=0.22, metallic=0.05)
    warm_led = make_mat("emit_night_warm", 0xffe0a0, roughness=0.25, emission=0xffbf5e, emission_strength=2.4)

    root = make_empty("CoastalPavilion")
    # Cedar boardwalk deck + deep support pilings (for sloped sandy beaches)
    add_box("Deck", (8.2, 4.8, 0.36), loc=(0, 0, 0.32), mat=cedar, bevel=0.04, parent=root, uv_scale=(0.25, 0.25))
    for sx in (-3.6, 0.0, 3.6):
        for sy in (-2.0, 2.0):
            add_cyl(f"Piling_{int(sx)}_{int(sy)}", 0.16, 3.6, segments=8, loc=(sx, sy, -1.6), mat=teak, parent=root)

    # Angled modern white steel posts
    post_locs = [(-3.5, -1.8), (3.5, -1.8), (-3.5, 1.8), (3.5, 1.8)]
    for i, (px, py) in enumerate(post_locs):
        h = 3.6 if py < 0 else 2.85
        add_cyl(f"Post_{i}", 0.09, h, segments=10, loc=(px, py, 0.45 + h * 0.5), mat=steel, parent=root)

    # Sculpted wave-curved sail shade canopy (higher on seaward -Y side)
    rings = []
    for j in range(5):
        v = -1.0 + 2.0 * j / 4.0
        y = v * 2.35
        ring = []
        for i in range(7):
            u = -1.0 + 2.0 * i / 6.0
            x = u * 4.1
            z = 3.55 - 0.38 * v + 0.28 * math.cos(u * math.pi * 0.7)
            ring.append((x, y, z))
        # Extrude thin canopy strip by storing top & bottom rows separately via loft along X
        rings.append(ring)
    # Build canopy slab using 2-layer grid via thin boxes or lofted strips
    for j in range(4):
        for i in range(6):
            p00, p10 = rings[j][i], rings[j][i + 1]
            p01, p11 = rings[j + 1][i], rings[j + 1][i + 1]
            cx = (p00[0] + p10[0] + p01[0] + p11[0]) * 0.25
            cy = (p00[1] + p10[1] + p01[1] + p11[1]) * 0.25
            cz = (p00[2] + p10[2] + p01[2] + p11[2]) * 0.25
            tilt_x = math.atan2((p01[2] + p11[2] - p00[2] - p10[2]) * 0.5, 1.18)
            tilt_y = -math.atan2((p10[2] + p11[2] - p00[2] - p01[2]) * 0.5, 1.37)
            add_box(f"Canopy_{j}_{i}", (1.42, 1.22, 0.09), loc=(cx, cy, cz), rot=(tilt_x, tilt_y, 0), mat=canopy, parent=root)

    # Warm coastal string-light bar under front eave
    add_cyl("LightBar", 0.055, 7.2, segments=8, loc=(0, -1.8, 3.72), rot=(0, math.pi / 2, 0), mat=warm_led, parent=root)

    # Ocean-facing wooden bench
    add_box("BenchSeat", (3.6, 0.62, 0.1), loc=(-0.8, 0.5, 0.92), mat=teak, bevel=0.02, parent=root)
    add_box("BenchBack", (3.6, 0.08, 0.45), loc=(-0.8, 0.8, 1.22), rot=(math.radians(-12), 0, 0), mat=teak, bevel=0.02, parent=root)
    for lx in (-2.2, 0.6):
        add_box(f"BenchLeg_{int(lx)}", (0.12, 0.55, 0.45), loc=(lx, 0.5, 0.68), mat=steel, parent=root)

    # California surfboard rack on right side of deck (3 colorful surfboards!)
    add_box("RackBase", (1.6, 0.5, 0.1), loc=(2.6, 0.7, 0.54), mat=teak, parent=root)
    add_box("RackBar", (1.6, 0.08, 0.08), loc=(2.6, 0.7, 1.45), mat=teak, parent=root)
    for k, (ox, m, tilt) in enumerate([(2.15, surf_coral, -0.08), (2.6, surf_teal, 0.02), (3.05, surf_sun, 0.09)]):
        sb = add_sphere(f"Surfboard_{k}", 1.0, u_segs=12, v_segs=10, loc=(ox, 0.7, 1.65), scale=(0.24, 0.045, 1.12), mat=m, smooth=True, parent=root)
        sb.rotation_euler = (math.radians(-10), tilt, math.radians(15))

    info = export_glb(os.path.join(OUT_DIR, "coastal_pavilion.glb"))
    info.update({
        "id": "coastal_pavilion",
        "name": "厦利福尼亚滨海观景亭",
        "reusable": True,
        "source": "Blender 5.1 程序化建模（布置于 10 处观景点）",
    })
    return info


def build_xiamen_tower_green():
    """Xiamen Green Development New Era Plaza (厦门绿发新时代广场, 340m, Xiamen's tallest)."""
    reset_scene()
    glass = mat_curtain_wall("emit_night_green_glass", glass_hex=0x2a5c7e, mullion_hex=0xd2dde6,
                             cols=8, rows=10, lit_prob=0.44, emit_strength=1.6, seed=801, size=256)
    steel = make_mat("supertall_steel", 0xcbd5df, roughness=0.28, metallic=0.68)
    emit_crown = make_mat("emit_night_cyan", 0xb8ecff, roughness=0.25, emission=0x7ad6ff, emission_strength=2.2)
    emit_belt = make_mat("emit_night_warm", 0xffe4aa, roughness=0.3, emission=0xffd27a, emission_strength=1.5)

    root = make_empty("XiamenTowerGreen")
    # Tapered chamfered octagonal diamond tower rising to 340 m
    n_rings = 14
    rings = []
    for r in range(n_rings):
        t = r / (n_rings - 1)
        z = -4.0 + t * 344.0
        scale = 1.0 - 0.34 * (t ** 1.45)
        a = 27.5 * scale
        c = 19.0 * scale
        pts = [
            (a, c), (c, a), (-c, a), (-a, c),
            (-a, -c), (-c, -a), (c, -a), (a, -c),
        ]
        rings.append([(p[0], p[1], z) for p in pts])
    add_loft("TowerShaft", rings, mat=glass, smooth=False, parent=root, uv="cyl", uv_scale=(6.0, 0.025))

    # 8 corner steel mega-columns
    for i in range(8):
        pts = [(r[i][0] * 1.02, r[i][1] * 1.02, r[i][2]) for r in rings]
        add_tube(f"CornerCol_{i}", pts, radius=0.65, segments=6, mat=steel, parent=root)

    # Mechanical belt floors & illuminated crown
    for r in (3, 6, 9, 11):
        r0 = [(p[0] * 1.025, p[1] * 1.025, p[2] - 1.5) for p in rings[r]]
        r1 = [(p[0] * 1.025, p[1] * 1.025, p[2] + 1.5) for p in rings[r]]
        add_loft(f"Belt_{r}", [r0, r1], mat=emit_belt if r < 11 else emit_crown, cap_bottom=False, cap_top=False, smooth=False, parent=root)

    top = rings[-1]
    crown_top = [(p[0] * 0.72, p[1] * 0.72, p[2] + 16.0) for p in top]
    add_loft("Crown", [top, crown_top], mat=emit_crown, cap_bottom=False, cap_top=True, smooth=False, parent=root)
    add_box("Podium", (64.0, 64.0, 22.0), loc=(0, 0, 7.0), mat=steel, bevel=1.0, parent=root)

    info = export_glb(os.path.join(OUT_DIR, "xiamen_tower_green.glb"))
    info.update({
        "id": "xiamen_tower_green",
        "name": "厦门绿发新时代广场（340 m）",
        "x": -2983.9,
        "z": 5810.8,
        "yOffset": 0.0,
        "rotY": math.radians(45.0),
        "visRadius": 22000,
        "replaceZones": [[-2984, 5811, 36]],
        "source": "OSM 厦门绿发新时代广场锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_haicang_bridge():
    """Haicang Bridge (海沧大桥): iconic 648 m main-span twin-portal suspension bridge towers & cables."""
    reset_scene()
    concrete = mat_granite("bridge_concrete", stone_hex=0xd4d6d8, seam_hex=0xadb2b8, rows=8, cols=4, seed=901)
    steel_deck = make_mat("bridge_steel", 0x5c6875, roughness=0.45, metallic=0.65)
    cable_mat = make_mat("suspension_cable", 0xdce4ec, roughness=0.32, metallic=0.72)
    hanger_mat = make_mat("hanger_steel", 0xc4ced8, roughness=0.35, metallic=0.65)
    emit_gold = make_mat("emit_night_bridge", 0xffdf9a, roughness=0.25, emission=0xffc254, emission_strength=2.4)
    emit_red = make_mat("emit_night_beacon", 0xff3b2f, roughness=0.2, emission=0xff2a1f, emission_strength=3.2)

    root = make_empty("HaicangBridge")
    tower_xs = (-324.0, 324.0)
    col_y = 19.5
    tower_top_z = 142.0
    deck_z = 21.0

    for t_idx, tx in enumerate(tower_xs):
        tgrp = make_empty(f"PortalTower_{t_idx}", loc=(tx, 0.0, 0.0), parent=root)
        for sy in (-1, 1):
            py = sy * col_y
            add_box(f"PileCap_{t_idx}_{sy}", (18.0, 14.0, 16.0), loc=(0.0, py, -4.0), mat=concrete, bevel=1.2, parent=tgrp, uv_scale=0.06)
            leg_rings = []
            for k in range(6):
                f = k / 5.0
                z = 4.0 + f * (tower_top_z - 4.0)
                hx = 4.6 * (1.0 - 0.34 * f)
                hy = 3.6 * (1.0 - 0.28 * f)
                leg_rings.append([(-hx, py - hy, z), (hx, py - hy, z), (hx, py + hy, z), (-hx, py + hy, z)])
            add_loft(f"PylonLeg_{t_idx}_{sy}", leg_rings, mat=concrete, smooth=False, parent=tgrp, uv="box", uv_scale=0.05)
            add_box(f"Saddle_{t_idx}_{sy}", (7.6, 5.8, 3.6), loc=(0.0, py, tower_top_z + 1.4), mat=steel_deck, bevel=0.35, parent=tgrp, uv=None)
            add_sphere(f"Beacon_{t_idx}_{sy}", 1.15, u_segs=8, v_segs=6, loc=(0.0, py, tower_top_z + 4.4), mat=emit_red, parent=tgrp, uv=None)
            add_box(f"TowerLED_{t_idx}_{sy}", (0.8, 0.6, 118.0), loc=(0.0, py + sy * 3.1, 80.0), mat=emit_gold, parent=tgrp, uv=None)

        add_box(f"BeamLow_{t_idx}", (6.2, col_y * 2.0, 4.8), loc=(0.0, 0.0, 12.0), mat=concrete, bevel=0.3, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamMid_{t_idx}", (5.4, col_y * 2.0, 5.2), loc=(0.0, 0.0, 78.0), mat=concrete, bevel=0.35, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamTop_{t_idx}", (5.2, col_y * 2.0, 6.4), loc=(0.0, 0.0, 132.0), mat=concrete, bevel=0.4, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamTopLED_{t_idx}", (5.5, col_y * 1.85, 0.9), loc=(0.0, 0.0, 135.4), mat=emit_gold, parent=tgrp, uv=None)

    for s_idx, ax in enumerate((-555.0, 555.0)):
        for sy in (-1, 1):
            add_box(f"Anchorage_{s_idx}_{sy}", (26.0, 12.0, 28.0), loc=(ax, sy * col_y, 8.0), mat=concrete, bevel=0.8, parent=root, uv_scale=0.06)

    def cable_z(x):
        if abs(x) <= 324.0:
            u = x / 324.0
            return 34.0 + (tower_top_z + 1.2 - 34.0) * (u * u)
        u = (abs(x) - 324.0) / (555.0 - 324.0)
        return (tower_top_z + 1.2) * (1.0 - u) + 21.0 * u - 14.0 * math.sin(u * math.pi)

    xs_main = [-555.0 + i * (1110.0 / 48.0) for i in range(49)]
    for sy in (-1, 1):
        py = sy * col_y
        pts_cable = [(x, py, cable_z(x)) for x in xs_main]
        add_tube(f"MainCable_{sy}", pts_cable, radius=0.95, segments=8, mat=cable_mat, parent=root)
        pts_led = [(x, py, cable_z(x) + 1.15) for x in xs_main]
        add_tube(f"CableLED_{sy}", pts_led, radius=0.38, segments=5, mat=emit_gold, parent=root)
        for x in range(-522, 523, 27):
            if abs(abs(x) - 324) < 16:
                continue
            cz = cable_z(float(x))
            h_len = cz - deck_z
            if h_len > 2.5:
                add_cyl(f"Hanger_{sy}_{x}", 0.16, h_len, segments=6, loc=(float(x), py, deck_z + h_len * 0.5), mat=hanger_mat, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "haicang_bridge.glb"))
    info.update({
        "id": "haicang_bridge",
        "name": "海沧大桥（悬索桥双索塔与主缆）",
        "x": -3225.0,
        "z": 2537.5,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": -math.radians(1.25),
        "visRadius": 26000,
        "replaceZones": [],
        "source": "OSM 海沧大桥双向主跨坐标锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_xiamen_convention():
    """Xiamen International Conference & Exhibition Center (厦门国际会展中心) iconic wave-wing metal roof."""
    reset_scene()
    roof_metal = mat_metal_cladding("conv_wave_roof", panel_hex=0xe2e8ee, seam_hex=0x8d9ca8, cols=8, rows=12, metallic=0.56, roughness=0.26, seed=911)
    curtain = mat_curtain_wall("emit_night_conv_glass", glass_hex=0x295f82, mullion_hex=0xd4dfe8,
                               cols=8, rows=6, lit_prob=0.52, emit_strength=1.55, seed=912, size=256)
    granite = mat_granite("conv_plaza", stone_hex=0xd6d1c6, seam_hex=0xa39c90, rows=6, cols=4, seed=913)
    steel_white = make_mat("conv_steel", 0xf0f4f8, roughness=0.34, metallic=0.45)
    emit_cyan = make_mat("emit_night_conv_led", 0x9ce2ff, roughness=0.22, emission=0x56c8ff, emission_strength=2.2)
    emit_gold = make_mat("emit_night_conv_gold", 0xffe09a, roughness=0.25, emission=0xffc14d, emission_strength=1.9)

    root = make_empty("XiamenConvention")
    add_box("PlazaPodium", (336.0, 144.0, 9.0), loc=(0, 0, -1.5), mat=granite, bevel=0.8, parent=root, uv_scale=0.05)
    for st in range(4):
        add_box(f"EntryStep_{st}", (120.0, 4.0, 0.7), loc=(0.0, -74.0 - st * 3.5, 2.4 - st * 0.65), mat=granite, parent=root, uv_scale=0.1)

    add_box("MainHallGlass", (306.0, 114.0, 21.0), loc=(0, 0, 13.5), mat=curtain, bevel=0.6, parent=root, uv_scale=(0.032, 0.055))
    add_box("AtriumHall", (92.0, 130.0, 27.0), loc=(0, 0, 16.5), mat=curtain, bevel=1.0, parent=root, uv_scale=(0.036, 0.055))

    nx, ny = 25, 11
    grid = []
    for r in range(ny):
        v = -1.0 + 2.0 * r / (ny - 1)
        y = v * 76.0
        row = []
        for c in range(nx):
            u = -1.0 + 2.0 * c / (nx - 1)
            x = u * 176.0
            center_dome = 11.5 * math.exp(-((u * 2.8) ** 2))
            wing_wave = 4.2 * math.cos(u * math.pi * 2.2) * (1.0 - 0.3 * abs(u))
            transverse_arch = 5.2 * (1.0 - v * v) + 2.8 * (abs(v) ** 2.6)
            z = 26.0 + center_dome + wing_wave + transverse_arch
            row.append((x, y, z))
        grid.append(row)
    add_surface_grid("WaveWingRoof", grid, mat=roof_metal, smooth=True, thickness=2.4, parent=root, uv_scale=(0.025, 0.025))

    for sy, mat_e in ((-1, emit_cyan), (1, emit_gold)):
        pts = [(grid[0 if sy < 0 else -1][c][0], grid[0 if sy < 0 else -1][c][1], grid[0 if sy < 0 else -1][c][2] - 1.6) for c in range(nx)]
        add_tube(f"RoofLED_{sy}", pts, radius=0.65, segments=6, mat=mat_e, parent=root)

    for sy in (-1, 1):
        py = sy * 66.0
        for k in range(-7, 8):
            px = k * 21.0
            u = px / 176.0
            z_top = 24.5 + 11.5 * math.exp(-((u * 2.8) ** 2)) + 4.2 * math.cos(u * math.pi * 2.2) * (1.0 - 0.3 * abs(u)) + 2.6
            add_tube(f"VColL_{sy}_{k}", [(px, py, 3.0), (px - 3.6, py + sy * 3.0, z_top)], radius=0.52, segments=6, mat=steel_white, parent=root)
            add_tube(f"VColR_{sy}_{k}", [(px, py, 3.0), (px + 3.6, py + sy * 3.0, z_top)], radius=0.52, segments=6, mat=steel_white, parent=root)

    info = export_glb(os.path.join(OUT_DIR, "xiamen_convention.glb"))
    info.update({
        "id": "xiamen_convention",
        "name": "厦门国际会展中心（海浪双翼展馆）",
        "x": 7953.0,
        "z": 5569.2,
        "yOffset": 0.0,
        "rotY": -math.radians(113.7),
        "visRadius": 18000,
        "replaceZones": [[7953, 5569, 95]],
        "source": "OSM way 会展中心主馆轮廓锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_xmu_jiageng():
    """Xiamen University Jiageng Main Building Complex (厦门大学嘉庚主楼群 · 颂恩楼)."""
    reset_scene()
    granite = mat_granite("xmu_granite", stone_hex=0xb8b2a6, seam_hex=0x878177, rows=6, cols=4, seed=921)
    facade = mat_classic_facade("emit_night_xmu_wall", wall_hex=0xf2e9d8, win_hex=0x324b5e,
                                cols=6, rows=5, lit_prob=0.50, emit_strength=1.45, seed=922, size=256)
    red_brick = mat_minnan_brick("xmu_red_brick", brick_hex=0xaf432e, mortar_hex=0xe2dacb, rows=12, cols=6, seed=923)
    green_tile = mat_roof_tile("xmu_green_tile", tile_hex=0x1b7c56, groove_hex=0x0f4731, cols=16, rows=12, roughness=0.25, metallic=0.14, seed=924)
    ridge = make_mat("xmu_ridge", 0xe8e2d4, roughness=0.48)
    col_cream = make_mat("xmu_col", 0xf0e9dc, roughness=0.55)
    emit_crown = make_mat("emit_night_xmu_crown", 0xffe09c, roughness=0.25, emission=0xffc152, emission_strength=2.0)

    root = make_empty("XmuJiageng")
    add_box("ComplexBase", (196.0, 32.0, 9.0), loc=(0, 0, -1.5), mat=granite, bevel=0.35, parent=root, uv_scale=0.08)

    add_box("SongenTower", (32.0, 24.0, 62.0), loc=(0, 0, 34.0), mat=facade, bevel=0.35, parent=root, uv_scale=(0.06, 0.068))
    for sx in (-15.8, 15.8):
        for sy in (-11.8, 11.8):
            add_box(f"TowerCorner_{int(sx)}_{int(sy)}", (2.4, 2.4, 62.0), loc=(sx, sy, 34.0), mat=red_brick, parent=root, uv_scale=0.15)
    for z_band in (18.0, 36.0, 54.0, 64.5):
        add_box(f"TowerBelt_{int(z_band)}", (33.4, 25.4, 0.75), loc=(0, 0, z_band), mat=granite, parent=root, uv_scale=0.1)
    add_box("TowerGlowRing", (32.8, 24.8, 0.9), loc=(0, 0, 65.5), mat=emit_crown, parent=root, uv=None)
    add_minnan_roof("SongenRoof1", 34.0, 26.0, 65.0, 6.2, eave_overhang=3.2, swallowtail=2.2, roof_mat=green_tile, ridge_mat=ridge, parent=root)
    add_box("SongenCrownBox", (20.0, 14.0, 5.2), loc=(0, 0, 72.2), mat=red_brick, parent=root, uv_scale=0.14)
    add_minnan_roof("SongenRoof2", 21.0, 15.0, 74.6, 5.6, eave_overhang=2.6, swallowtail=2.5, roof_mat=green_tile, ridge_mat=ridge, parent=root)

    wing_specs = [
        (-44.0, 38.0, 22.0, 30.0),
        (44.0, 38.0, 22.0, 30.0),
        (-81.0, 30.0, 20.0, 22.0),
        (81.0, 30.0, 20.0, 22.0),
    ]
    for idx, (wx, ww, wd, wh) in enumerate(wing_specs):
        add_box(f"WingBody_{idx}", (ww, wd, wh), loc=(wx, 0.0, 3.0 + wh * 0.5), mat=facade, bevel=0.25, parent=root, uv_scale=(0.065, 0.072))
        for sx in (-1, 1):
            add_box(f"WingTrim_{idx}_{sx}", (1.8, wd + 0.4, wh), loc=(wx + sx * (ww * 0.5 - 0.7), 0.0, 3.0 + wh * 0.5), mat=red_brick, parent=root, uv_scale=0.15)
        n_cols = 6 if ww > 32 else 5
        for k in range(n_cols):
            cx = wx - ww * 0.42 + k * (ww * 0.84 / (n_cols - 1))
            add_cyl(f"WingCol_{idx}_{k}", 0.42, 6.2, segments=10, loc=(cx, -wd * 0.5 - 1.4, 6.1), mat=col_cream, parent=root, uv=None)
        add_box(f"VerandaRoof_{idx}", (ww + 1.0, 3.4, 0.65), loc=(wx, -wd * 0.5 - 1.2, 9.3), mat=granite, parent=root, uv_scale=0.12)
        add_minnan_roof(f"WingRoof_{idx}", ww + 1.0, wd + 1.0, 3.0 + wh, 5.2 if wh > 25 else 4.6,
                        eave_overhang=2.4, swallowtail=1.6, roof_mat=green_tile, ridge_mat=ridge, loc=(wx, 0.0, 0.0), parent=root)

    info = export_glb(os.path.join(OUT_DIR, "xmu_jiageng.glb"))
    info.update({
        "id": "xmu_jiageng",
        "name": "厦门大学 · 嘉庚主楼群（颂恩楼）",
        "x": -971.5,
        "z": 8933.8,
        "yOffset": 0.0,
        "rotY": -math.radians(-154.5),
        "visRadius": 14000,
        "replaceZones": [[-972, 8934, 48]],
        "source": "OSM 厦大嘉庚主楼群坐标锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_xiangan_t1_roof():
    """Xiang'an International Airport T1 sweeping triple-tiered Minnan-eave winged roof (attached at local cx=260, y=30)."""
    reset_scene()
    roof_silver = mat_metal_cladding("t1_roof_metal", panel_hex=0xe8edf2, seam_hex=0x9ba8b5, cols=10, rows=16, metallic=0.58, roughness=0.25, seed=931)
    soffit_wood = mat_wood_deck("t1_soffit_wood", wood_hex=0xb98552, groove_hex=0x6e4a2a, planks=12, seed=932)
    skylight = mat_curtain_wall("emit_night_t1_sky", glass_hex=0x488cb4, mullion_hex=0xdce6ee, cols=6, rows=12, lit_prob=0.72, emit_strength=1.25, seed=933)
    steel_white = make_mat("t1_tree_steel", 0xf2f5f8, roughness=0.30, metallic=0.52)
    emit_blue = make_mat("emit_night_t1_blue", 0xa8e4ff, roughness=0.2, emission=0x4cc4ff, emission_strength=2.2)

    root = make_empty("XianganT1Roof")
    def build_tier(name, hx, hy, z_base, rise, lift_edge, mat_top, thick):
        nx, ny = 15, 25
        grid = []
        for r in range(ny):
            v = -1.0 + 2.0 * r / (ny - 1)
            y = v * hy
            wing_curve = 3.2 * (abs(v) ** 2.4) + 5.5 * math.exp(-((v * 2.6) ** 2))
            row = []
            for c in range(nx):
                u = -1.0 + 2.0 * c / (nx - 1)
                x = u * hx
                arch_x = rise * math.cos(u * math.pi * 0.5) + lift_edge * (abs(u) ** 2.8)
                z = z_base + arch_x + wing_curve
                row.append((x, y, z))
            grid.append(row)
        add_surface_grid(name, grid, mat=mat_top, smooth=True, thickness=thick, parent=root, uv_scale=(0.02, 0.02))
        return grid

    g_low = build_tier("RoofTierLower", 98.0, 336.0, 1.4, 5.2, 4.6, roof_silver, 1.8)
    build_tier("RoofTierMid", 72.0, 265.0, 6.2, 6.4, 3.8, roof_silver, 1.8)
    build_tier("RoofTierCrown", 42.0, 175.0, 11.4, 5.8, 3.2, roof_silver, 1.6)

    add_box("SoffitLandside", (24.0, 620.0, 0.6), loc=(-80.0, 0.0, 1.8), mat=soffit_wood, parent=root, uv_scale=(0.06, 0.04))
    add_box("SoffitAirside", (24.0, 620.0, 0.6), loc=(80.0, 0.0, 1.8), mat=soffit_wood, parent=root, uv_scale=(0.06, 0.04))
    add_box("RidgeSkylight", (14.0, 320.0, 1.4), loc=(0.0, 0.0, 21.8), mat=skylight, bevel=0.3, parent=root, uv_scale=(0.08, 0.03))

    for side_idx, col_i in ((0, 0), (1, -1)):
        pts = [(g_low[r][col_i][0], g_low[r][col_i][1], g_low[r][col_i][2] - 1.2) for r in range(len(g_low))]
        add_tube(f"EaveLED_{side_idx}", pts, radius=0.55, segments=5, mat=emit_blue, parent=root)

    for sx in (-1, 1):
        px = sx * 84.0
        for y in range(-270, 271, 60):
            add_cyl(f"TreeBase_{sx}_{y}", 0.95, 20.0, segments=10, loc=(px, float(y), -20.0), mat=steel_white, r_top=0.78, parent=root, uv=None)
            for dx, dy in ((-5.5, -6.5), (-5.5, 6.5), (5.5, -6.5), (5.5, 6.5)):
                add_tube(f"TreeBr_{sx}_{y}_{int(dx)}_{int(dy)}", [(px, float(y), -10.5), (px + dx, float(y) + dy, 2.6)],
                         radius=0.38, segments=6, mat=steel_white, parent=root)

    info = export_glb(os.path.join(OUT_DIR, "xiangan_t1_roof.glb"))
    info.update({
        "id": "xiangan_t1_roof",
        "name": "翔安国际机场 T1 闽南重檐大屋顶（模拟外立面）",
        "reusable": True,
        "airportAttach": True,
        "source": "基于公开规划“大厝出挑、白鹭展翅”意象 + Blender 5.1 程序化建模（挂载于模拟 T1 主楼屋顶）",
    })
    return info


def build_jimei_bridge():
    """Jimei Bridge (集美大桥): twin coastal cable-stayed portal towers & fan stays spanning the main sea channel."""
    reset_scene()
    concrete = mat_granite("jimei_concrete", stone_hex=0xdce0e4, seam_hex=0xb4bcc4, rows=8, cols=4, seed=941)
    steel_trim = mat_metal_cladding("jimei_steel", panel_hex=0x5f6e7c, seam_hex=0x3f4b56, cols=6, rows=8, metallic=0.62, roughness=0.34, seed=942)
    cable_mat = make_mat("jimei_cable", 0xe6eef5, roughness=0.28, metallic=0.72)
    emit_gold = make_mat("emit_night_jimei_gold", 0xffe29e, roughness=0.22, emission=0xffc252, emission_strength=2.5)
    emit_blue = make_mat("emit_night_jimei_blue", 0x7fd8ff, roughness=0.22, emission=0x2cb7ff, emission_strength=2.6)
    emit_red = make_mat("emit_night_beacon", 0xff3b2f, roughness=0.2, emission=0xff2a1f, emission_strength=3.2)

    root = make_empty("JimeiBridge")
    tower_xs = (-160.0, 160.0)
    col_y = 27.0
    deck_z = 39.5
    tower_top_z = 122.0

    for t_idx, tx in enumerate(tower_xs):
        tgrp = make_empty(f"JimeiTower_{t_idx}", loc=(tx, 0.0, 0.0), parent=root)
        for sy in (-1, 1):
            py = sy * col_y
            add_box(f"PileCap_{t_idx}_{sy}", (18.0, 14.0, 20.0), loc=(0.0, py, -2.0), mat=concrete, bevel=1.2, parent=tgrp, uv_scale=0.06)
            add_box(f"Cutwater_{t_idx}_{sy}", (20.5, 11.0, 5.5), loc=(0.0, py, 8.0), mat=steel_trim, bevel=0.8, parent=tgrp, uv_scale=0.08)
            leg_rings = []
            for k in range(7):
                f = k / 6.0
                z = 8.0 + f * (tower_top_z - 8.0)
                hx = 4.4 * (1.0 - 0.34 * f)
                hy = 3.4 * (1.0 - 0.28 * f)
                inward = 0.0 if z < 66.0 else 2.2 * ((z - 66.0) / (tower_top_z - 66.0)) ** 1.4
                cy = py - sy * inward
                leg_rings.append([(-hx, cy - hy, z), (hx, cy - hy, z), (hx, cy + hy, z), (-hx, cy + hy, z)])
            add_loft(f"PylonLeg_{t_idx}_{sy}", leg_rings, mat=concrete, smooth=False, parent=tgrp, uv="box", uv_scale=0.05)
            crown_y = py - sy * 2.2
            add_box(f"Cap_{t_idx}_{sy}", (6.8, 5.4, 3.2), loc=(0.0, crown_y, tower_top_z + 1.4), mat=steel_trim, bevel=0.35, parent=tgrp, uv=None)
            add_sphere(f"Beacon_{t_idx}_{sy}", 1.15, u_segs=8, v_segs=6, loc=(0.0, crown_y, tower_top_z + 4.4), mat=emit_red, parent=tgrp, uv=None)
            add_box(f"LedGold_{t_idx}_{sy}", (0.7, 0.55, 102.0), loc=(0.0, py + sy * 2.9, 64.0), mat=emit_gold, parent=tgrp, uv=None)

        add_box(f"BeamLow_{t_idx}", (5.8, col_y * 2.0, 4.6), loc=(0.0, 0.0, 26.0), mat=concrete, bevel=0.35, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamMid_{t_idx}", (5.0, (col_y - 0.5) * 2.0, 5.0), loc=(0.0, 0.0, 74.0), mat=concrete, bevel=0.4, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamTop_{t_idx}", (4.8, (col_y - 2.0) * 2.0, 6.0), loc=(0.0, 0.0, 112.0), mat=concrete, bevel=0.45, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamBlueLED_{t_idx}", (5.2, (col_y - 2.2) * 1.9, 1.0), loc=(0.0, 0.0, 115.2), mat=emit_blue, parent=tgrp, uv=None)
        add_box(f"BeamMidLED_{t_idx}", (5.3, (col_y - 0.8) * 1.9, 0.8), loc=(0.0, 0.0, 76.7), mat=emit_gold, parent=tgrp, uv=None)

        for sy in (-1, 1):
            for side in (-1, 1):
                for k in range(1, 10):
                    anchor_x = side * (16.0 + k * 14.8)
                    anchor_y = sy * 24.5
                    top_z = 80.0 + (k - 1) * 4.1
                    inw = 2.2 * max(0.0, (top_z - 66.0) / (tower_top_z - 66.0)) ** 1.4
                    top_y = sy * (col_y - inw)
                    add_tube(f"Stay_{t_idx}_{sy}_{side}_{k}", [(0.0, top_y, top_z), (anchor_x, anchor_y, deck_z + 0.6)],
                             radius=0.22, segments=6, mat=cable_mat, parent=tgrp)

    info = export_glb(os.path.join(OUT_DIR, "jimei_bridge.glb"))
    info.update({
        "id": "jimei_bridge",
        "name": "集美大桥（海上双斜拉门形索塔与拉索）",
        "x": 2492.0,
        "z": -5968.0,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": -math.radians(47.4),
        "visRadius": 26000,
        "replaceZones": [],
        "source": "OSM 集美大桥海上主跨双幅桥面坐标锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_xinglin_bridge():
    """Xinglin Bridge (杏林大桥): iconic twin diamond/A-frame cable-stayed sea pylons across Xinglin Bay."""
    reset_scene()
    concrete = mat_granite("xinglin_concrete", stone_hex=0xe2e4e6, seam_hex=0xb6bcc2, rows=8, cols=4, seed=945)
    steel_dark = make_mat("xinglin_steel", 0x4c5864, roughness=0.42, metallic=0.68)
    cable_mat = make_mat("xinglin_cable", 0xe8eff6, roughness=0.28, metallic=0.72)
    emit_gold = make_mat("emit_night_xinglin_gold", 0xffd98a, roughness=0.22, emission=0xffb83d, emission_strength=2.6)
    emit_cyan = make_mat("emit_night_xinglin_cyan", 0x70e5ff, roughness=0.22, emission=0x26c6ff, emission_strength=2.5)
    emit_red = make_mat("emit_night_beacon", 0xff3b2f, roughness=0.2, emission=0xff2a1f, emission_strength=3.2)

    root = make_empty("XinglinBridge")
    tower_xs = (-180.0, 180.0)
    deck_z = 37.0
    top_z = 128.0

    leg_profile = [
        (6.0, 23.0, 4.4, 3.4),
        (24.0, 23.5, 4.2, 3.3),
        (42.0, 23.0, 4.0, 3.2),
        (58.0, 21.8, 3.8, 3.0),
        (82.0, 14.5, 3.5, 2.8),
        (106.0, 7.2, 3.2, 2.6),
        (top_z, 2.6, 2.8, 2.5),
    ]

    for t_idx, tx in enumerate(tower_xs):
        tgrp = make_empty(f"XinglinTower_{t_idx}", loc=(tx, 0.0, 0.0), parent=root)
        for sy in (-1, 1):
            add_box(f"PileCap_{t_idx}_{sy}", (19.0, 14.0, 18.0), loc=(0.0, sy * 23.0, -2.0), mat=concrete, bevel=1.1, parent=tgrp, uv_scale=0.06)
            rings = []
            led_pts = []
            for z, y_abs, hx, hy in leg_profile:
                cy = sy * y_abs
                rings.append([(-hx, cy - hy, z), (hx, cy - hy, z), (hx, cy + hy, z), (-hx, cy + hy, z)])
                led_pts.append((0.0, cy + sy * (hy + 0.35), z))
            add_loft(f"DiamondLeg_{t_idx}_{sy}", rings, mat=concrete, smooth=False, parent=tgrp, uv="box", uv_scale=0.05)
            add_tube(f"LedRib_{t_idx}_{sy}", led_pts, radius=0.38, segments=6, mat=emit_gold, parent=tgrp)

        add_box(f"ApexCap_{t_idx}", (6.8, 10.6, 7.5), loc=(0.0, 0.0, top_z + 2.5), mat=concrete, bevel=0.5, parent=tgrp, uv_scale=0.08)
        add_box(f"ApexFinial_{t_idx}", (4.2, 6.2, 6.5), loc=(0.0, 0.0, top_z + 8.5), mat=steel_dark, bevel=0.35, parent=tgrp, uv=None)
        add_sphere(f"Beacon_{t_idx}", 1.25, u_segs=8, v_segs=6, loc=(0.0, 0.0, top_z + 13.0), mat=emit_red, parent=tgrp, uv=None)
        add_box(f"BeamLow_{t_idx}", (5.6, 46.0, 4.4), loc=(0.0, 0.0, 24.0), mat=concrete, bevel=0.35, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamMid_{t_idx}", (4.8, 39.0, 4.8), loc=(0.0, 0.0, 66.0), mat=concrete, bevel=0.35, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamHigh_{t_idx}", (4.4, 19.0, 4.2), loc=(0.0, 0.0, 98.0), mat=concrete, bevel=0.35, parent=tgrp, uv_scale=0.08)
        add_box(f"BeamMidLED_{t_idx}", (5.1, 36.0, 0.9), loc=(0.0, 0.0, 68.7), mat=emit_cyan, parent=tgrp, uv=None)
        add_box(f"BeamHighLED_{t_idx}", (4.7, 17.5, 0.8), loc=(0.0, 0.0, 100.3), mat=emit_cyan, parent=tgrp, uv=None)

        for sy in (-1, 1):
            for side in (-1, 1):
                for k in range(1, 11):
                    anchor_x = side * (16.0 + k * 15.6)
                    anchor_y = sy * 18.5
                    top_cable_z = 84.0 + (k - 1) * 4.3
                    frac = (top_cable_z - 58.0) / (top_z - 58.0)
                    top_cable_y = sy * (21.8 * (1.0 - frac) + 2.6 * frac)
                    add_tube(f"Stay_{t_idx}_{sy}_{side}_{k}", [(0.0, top_cable_y, top_cable_z), (anchor_x, anchor_y, deck_z + 0.6)],
                             radius=0.22, segments=6, mat=cable_mat, parent=tgrp)

    info = export_glb(os.path.join(OUT_DIR, "xinglin_bridge.glb"))
    info.update({
        "id": "xinglin_bridge",
        "name": "杏林大桥（双钻石A形跨海斜拉索塔）",
        "x": -1860.3,
        "z": -4550.0,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": -math.radians(24.87),
        "visRadius": 26000,
        "replaceZones": [],
        "source": "OSM 杏林大桥海上主跨双幅桥面坐标锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_xiangan_bridge():
    """Xiang'an Bridge (翔安大桥 / 第二东通道): sculptural coastal steel wave-arch main span gateway."""
    reset_scene()
    white_steel = mat_metal_cladding("xiangan_arch_steel", panel_hex=0xeef3f8, seam_hex=0xa8b6c4, cols=8, rows=12, metallic=0.62, roughness=0.24, seed=949)
    pier_conc = mat_granite("xiangan_pier", stone_hex=0xcfd6de, seam_hex=0xa4aeb8, rows=8, cols=4, seed=950)
    hanger_mat = make_mat("xiangan_hanger", 0xdce6f0, roughness=0.3, metallic=0.72)
    emit_cyan = make_mat("emit_night_xiangan_cyan", 0x6cecff, roughness=0.2, emission=0x1fd4ff, emission_strength=2.8)
    emit_gold = make_mat("emit_night_xiangan_gold", 0xffe29e, roughness=0.22, emission=0xffbe4a, emission_strength=2.3)
    emit_red = make_mat("emit_night_beacon", 0xff3b2f, roughness=0.2, emission=0xff2a1f, emission_strength=3.2)

    root = make_empty("XianganBridge")
    deck_z = 39.5
    arch_half_span = 210.0
    arch_y = 24.5

    for sy in (-1, 1):
        pts_arch = []
        pts_led = []
        n_seg = 36
        for i in range(n_seg + 1):
            u = -1.0 + 2.0 * (i / n_seg)
            x = u * arch_half_span
            h_curve = math.cos(u * math.pi * 0.5) ** 1.15
            z = 16.0 + 88.0 * h_curve
            inward = 7.5 * (h_curve ** 1.7)
            y = sy * (arch_y - inward)
            pts_arch.append((x, y, z))
            pts_led.append((x, y + sy * 1.9, z + 0.6))

        add_tube(f"WaveArchRib_{sy}", pts_arch, radius=2.35, segments=12, mat=white_steel, parent=root)
        add_tube(f"WaveArchLED_{sy}", pts_led, radius=0.55, segments=6, mat=emit_cyan, parent=root)

        for i in range(4, n_seg - 3, 2):
            ax, ay, az = pts_arch[i]
            if az > deck_z + 5.0:
                add_tube(f"ArchHanger_{sy}_{i}", [(ax, ay, az - 1.5), (ax, sy * 22.0, deck_z + 0.5)],
                         radius=0.24, segments=6, mat=hanger_mat, parent=root)

        for sx in (-1, 1):
            px = sx * arch_half_span
            add_box(f"ThrustPier_{sx}_{sy}", (22.0, 13.0, 28.0), loc=(px, sy * arch_y, 2.0), mat=pier_conc, bevel=1.2, parent=root, uv_scale=0.06)
            fin_rings = []
            for k in range(5):
                f = k / 4.0
                fz = 16.0 + f * 58.0
                hx = 3.8 * (1.0 - 0.55 * f)
                hy = 3.0 * (1.0 - 0.45 * f)
                fin_rings.append([(px - hx, sy * arch_y - hy, fz), (px + hx, sy * arch_y - hy, fz),
                                  (px + hx, sy * arch_y + hy, fz), (px - hx, sy * arch_y + hy, fz)])
            add_loft(f"GatewayFin_{sx}_{sy}", fin_rings, mat=white_steel, smooth=False, parent=root, uv="box", uv_scale=0.06)
            add_box(f"FinLED_{sx}_{sy}", (0.8, 0.5, 50.0), loc=(px, sy * (arch_y + 2.8), 44.0), mat=emit_gold, parent=root, uv=None)
            add_sphere(f"Beacon_{sx}_{sy}", 1.15, u_segs=8, v_segs=6, loc=(px, sy * arch_y, 76.5), mat=emit_red, parent=root, uv=None)

    for u in (-0.52, -0.26, 0.0, 0.26, 0.52):
        x = u * arch_half_span
        h_curve = math.cos(u * math.pi * 0.5) ** 1.15
        z = 16.0 + 88.0 * h_curve
        y_span = (arch_y - 7.5 * (h_curve ** 1.7)) * 2.0
        add_box(f"CrossStrut_{int(u*100)}", (2.4, y_span, 2.2), loc=(x, 0.0, z), mat=white_steel, bevel=0.3, parent=root, uv=None)
        add_box(f"CrossStrutLED_{int(u*100)}", (2.7, y_span * 0.88, 0.65), loc=(x, 0.0, z + 1.3), mat=emit_cyan, parent=root, uv=None)

    add_sphere("CrownBeacon", 1.35, u_segs=8, v_segs=6, loc=(0.0, 0.0, 107.2), mat=emit_red, parent=root, uv=None)
    for sx in (-1, 1):
        add_box(f"PierTieLow_{sx}", (7.0, arch_y * 2.0, 4.8), loc=(sx * arch_half_span, 0.0, 24.0), mat=pier_conc, bevel=0.4, parent=root, uv_scale=0.08)

    info = export_glb(os.path.join(OUT_DIR, "xiangan_bridge.glb"))
    info.update({
        "id": "xiangan_bridge",
        "name": "翔安大桥（海浪钢箱拱门跨海主跨）",
        "x": 7381.8,
        "z": -4600.4,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": math.radians(42.36),
        "visRadius": 28000,
        "replaceZones": [],
        "source": "OSM 翔安大桥深水主航道双幅桥面坐标锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_zhongshan_arcade():
    """Zhongshan Road (中山路步行街): Nanyang Qilou baroque entrance archway & flanking historic arcade streetscape."""
    reset_scene()
    cream_wall = mat_classic_facade("emit_night_zs_qilou_cream", wall_hex=0xf3e4c8, win_hex=0x2d4354, cols=4, rows=4, lit_prob=0.68, emit_strength=1.45, seed=961)
    blush_wall = mat_classic_facade("emit_night_zs_qilou_blush", wall_hex=0xeccbc2, win_hex=0x2c4050, cols=4, rows=4, lit_prob=0.65, emit_strength=1.45, seed=962)
    ochre_wall = mat_classic_facade("emit_night_zs_qilou_ochre", wall_hex=0xe8cf9c, win_hex=0x2d4455, cols=4, rows=4, lit_prob=0.65, emit_strength=1.45, seed=963)
    arch_cream = make_mat("zs_arch_cream", 0xf4e6cc, roughness=0.58)
    arch_blush = make_mat("zs_arch_blush", 0xebd0c6, roughness=0.58)
    arch_gold = make_mat("zs_arch_gold", 0xd6a64a, roughness=0.32, metallic=0.55)
    red_brick = mat_minnan_brick("zs_minnan_brick", brick_hex=0xa84330, mortar_hex=0xdfd6c7, rows=12, cols=6, seed=964)
    granite = mat_granite("zs_granite", stone_hex=0xc8c0b4, seam_hex=0x8e867c, rows=6, cols=4, seed=965)
    tile_green = mat_roof_tile("zs_green_tile", tile_hex=0x1d7a58, groove_hex=0x104a34, cols=14, rows=10, seed=966)
    dark_iron = make_mat("zs_wrought_iron", 0x252c34, roughness=0.42, metallic=0.65)
    emit_shop = make_mat("emit_night_zs_shop", 0xffdfa2, roughness=0.25, emission=0xffc468, emission_strength=2.3)
    emit_plaque = make_mat("emit_night_zs_plaque", 0x9c1b18, roughness=0.28, emission=0xffb84a, emission_strength=1.9)
    emit_lantern = make_mat("emit_night_zs_lantern", 0xe82d20, roughness=0.3, emission=0xff4826, emission_strength=2.8)
    emit_neon_gold = make_mat("emit_night_zs_neon_gold", 0xffe49e, roughness=0.2, emission=0xffb838, emission_strength=2.5)
    emit_neon_cyan = make_mat("emit_night_zs_neon_cyan", 0x8ef2ff, roughness=0.2, emission=0x2ad8ff, emission_strength=2.2)

    root = make_empty("ZhongshanRoadQilou")

    arch_x = 22.5
    arch_grp = make_empty("NanyangArchway", loc=(arch_x, 0.0, 0.0), parent=root)
    for sy in (-1, 1):
        py = sy * 6.9
        add_box(f"ArchPlinth_{sy}", (2.6, 2.5, 2.2), loc=(0.0, py, 1.1), mat=granite, bevel=0.12, parent=arch_grp, uv_scale=0.18)
        add_box(f"ArchPier_{sy}", (2.1, 2.0, 8.6), loc=(0.0, py, 5.5), mat=arch_cream, bevel=0.1, parent=arch_grp, uv=None)
        for dx in (-0.85, 0.85):
            add_cyl(f"ArchCol_{sy}_{dx}", 0.28, 7.6, segments=10, loc=(dx, py - sy * 0.95, 5.4), mat=granite, parent=arch_grp, uv=None)
        add_box(f"WingPier_{sy}", (1.6, 1.6, 6.8), loc=(0.0, sy * 10.6, 3.4), mat=red_brick, bevel=0.08, parent=arch_grp, uv_scale=0.18)
        add_box(f"WingLintel_{sy}", (1.7, 3.8, 1.2), loc=(0.0, sy * 8.8, 6.8), mat=arch_cream, bevel=0.08, parent=arch_grp, uv=None)
        add_minnan_roof(f"WingRoof_{sy}", 2.8, 4.4, 7.4, 1.5, eave_overhang=0.45, roof_mat=tile_green, ridge_mat=granite, loc=(0.0, sy * 8.8, 0.0), parent=arch_grp)

    add_box("MainLintel", (2.4, 15.8, 2.2), loc=(0.0, 0.0, 9.5), mat=arch_cream, bevel=0.14, parent=arch_grp, uv=None)
    add_box("MainCornice", (3.0, 16.8, 0.55), loc=(0.0, 0.0, 10.75), mat=granite, bevel=0.08, parent=arch_grp, uv_scale=0.16)
    add_box("PedimentBody", (1.9, 9.6, 2.0), loc=(0.0, 0.0, 11.95), mat=arch_blush, bevel=0.15, parent=arch_grp, uv=None)
    add_box("PedimentTrim", (2.05, 10.2, 0.28), loc=(0.0, 0.0, 13.0), mat=arch_gold, bevel=0.04, parent=arch_grp, uv=None)
    add_cyl("PedimentCrest", 1.55, 1.75, segments=16, loc=(0.0, 0.0, 13.05), rot=(0.0, math.pi * 0.5, 0.0), mat=arch_cream, parent=arch_grp, uv=None)
    add_sphere("PedimentFinial", 0.36, u_segs=10, v_segs=8, loc=(0.0, 0.0, 14.85), mat=arch_gold, parent=arch_grp, uv=None)
    add_box("ArchPlaque", (2.6, 6.6, 1.35), loc=(0.0, 0.0, 9.55), mat=emit_plaque, bevel=0.08, parent=arch_grp, uv=None)
    add_box("ArchPlaqueFrame", (2.45, 7.0, 1.65), loc=(0.0, 0.0, 9.55), mat=emit_neon_gold, bevel=0.08, parent=arch_grp, uv=None)
    for ly in (-3.6, -1.2, 1.2, 3.6):
        add_sphere(f"ArchLantern_{ly}", 0.42, u_segs=10, v_segs=8, loc=(0.0, ly, 7.65), scale=(1.0, 1.0, 1.25), mat=emit_lantern, parent=arch_grp, uv=None)

    bay_specs = [
        (-19.5, 9.2, 13.8, cream_wall, emit_neon_gold),
        (-10.0, 9.0, 15.6, blush_wall, emit_neon_cyan),
        (-0.6, 9.2, 14.4, ochre_wall, emit_neon_gold),
        (8.8, 9.0, 16.2, red_brick, emit_neon_gold),
        (15.6, 4.4, 13.4, cream_wall, emit_neon_cyan),
    ]
    for sy in (-1, 1):
        front_y = sy * 7.4
        depth = 7.2
        body_cy = sy * (7.4 + depth * 0.5)
        for b_idx, (bx, bw, bh, wall_mat, neon_mat) in enumerate(bay_specs):
            bgrp = make_empty(f"Qilou_{sy}_{b_idx}", loc=(bx, 0.0, 0.0), parent=root)
            add_box(f"ShopCore_{sy}_{b_idx}", (bw - 0.15, depth - 2.1, 4.4),
                    loc=(0.0, sy * (7.4 + 2.1 + (depth - 2.1) * 0.5), 2.2), mat=granite, parent=bgrp, uv_scale=0.16)
            add_box(f"ShopGlass_{sy}_{b_idx}", (bw - 1.2, 0.35, 3.1),
                    loc=(0.0, sy * (7.4 + 2.05), 1.85), mat=emit_shop, parent=bgrp, uv=None)
            n_cols = 3 if bw > 6.0 else 2
            for ci in range(n_cols + 1):
                cx = -bw * 0.48 + ci * (bw * 0.96 / n_cols)
                add_box(f"ColPier_{sy}_{b_idx}_{ci}", (0.62, 0.68, 4.4), loc=(cx, front_y + sy * 0.34, 2.2),
                        mat=granite, bevel=0.05, parent=bgrp, uv_scale=0.2)
            add_box(f"ColBeam_{sy}_{b_idx}", (bw, 0.95, 0.85), loc=(0.0, front_y + sy * 0.45, 4.55),
                    mat=cream_wall if wall_mat is red_brick else wall_mat, bevel=0.06, parent=bgrp, uv_scale=0.14)
            up_h = bh - 4.6
            add_box(f"UpperBody_{sy}_{b_idx}", (bw - 0.08, depth, up_h), loc=(0.0, body_cy, 4.6 + up_h * 0.5),
                    mat=wall_mat, bevel=0.06, parent=bgrp, uv_scale=0.09)
            add_box(f"BalcSlab_{sy}_{b_idx}", (bw - 0.6, 0.95, 0.25), loc=(0.0, front_y - sy * 0.42, 4.95),
                    mat=granite, parent=bgrp, uv=None)
            add_box(f"BalcRail_{sy}_{b_idx}", (bw - 0.8, 0.08, 0.95), loc=(0.0, front_y - sy * 0.82, 5.5),
                    mat=dark_iron, parent=bgrp, uv=None)
            add_box(f"Cornice_{sy}_{b_idx}", (bw + 0.12, depth + 0.35, 0.5), loc=(0.0, body_cy, bh + 0.25),
                    mat=granite, bevel=0.06, parent=bgrp, uv_scale=0.14)
            add_box(f"Parapet_{sy}_{b_idx}", (bw - 0.3, 0.65, 1.35), loc=(0.0, front_y + sy * 0.35, bh + 1.1),
                    mat=wall_mat, bevel=0.08, parent=bgrp, uv_scale=0.12)
            add_cyl(f"GableArch_{sy}_{b_idx}", min(2.1, bw * 0.25), 0.72, segments=14,
                    loc=(0.0, front_y + sy * 0.36, bh + 1.65), rot=(math.pi * 0.5, 0.0, 0.0),
                    mat=cream_wall if wall_mat is red_brick else granite, parent=bgrp, uv=None)
            if b_idx < 4:
                add_box(f"NeonSign_{sy}_{b_idx}", (0.28, 1.15, 3.8), loc=(bw * 0.34, front_y - sy * 0.78, 7.6),
                        mat=neon_mat, bevel=0.04, parent=bgrp, uv=None)

    for lx in (-16.0, -5.0, 6.0, 15.0):
        strand_pts = [(lx, -7.2 + k * 1.8, 8.6 - 0.75 * math.sin((k / 8.0) * math.pi)) for k in range(9)]
        add_tube(f"LanternWire_{int(lx)}", strand_pts, radius=0.04, segments=5, mat=dark_iron, parent=root)
        for k in (2, 4, 6):
            px, py, pz = strand_pts[k]
            add_sphere(f"StreetLantern_{int(lx)}_{k}", 0.34, u_segs=8, v_segs=6, loc=(px, py, pz - 0.35),
                       scale=(1.0, 1.0, 1.22), mat=emit_lantern, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "zhongshan_arcade.glb"))
    info.update({
        "id": "zhongshan_arcade",
        "name": "中山路步行街（南洋骑楼牌坊与历史骑楼街群）",
        "x": -2441.6,
        "z": 7014.3,
        "yOffset": -0.35,
        "groundMode": "terrain",
        "rotY": math.radians(5.23),
        "visRadius": 9000,
        "replaceZones": [[-2442, 7014, 30]],
        "source": "OSM 中山路步行街中心线走向锚定 + Blender 5.1 程序化南洋骑楼建模",
    })
    return info


def build_wuyuan_marina():
    """Wuyuan Bay Marina (五缘湾帆船港): red-white coastal lighthouse, yacht club terrace, teak floating pier & moored sailboats."""
    reset_scene()
    granite = mat_granite("marina_seawall", stone_hex=0xc6bfb4, seam_hex=0x8e877c, rows=6, cols=4, seed=971)
    teak = mat_wood_deck("marina_teak_pier", wood_hex=0xa87648, groove_hex=0x563920, planks=10, seed=972)
    stucco_white = make_mat("marina_white", 0xf4f2ec, roughness=0.42)
    lh_red = make_mat("lighthouse_red", 0xc83226, roughness=0.38)
    ocean_blue = make_mat("marina_navy", 0x16497a, roughness=0.32, metallic=0.18)
    coral_trim = make_mat("marina_coral", 0xe86c4a, roughness=0.38)
    sail_cloth = make_mat("sailboat_sail", 0xf8f6f0, roughness=0.58)
    alum = make_mat("marina_aluminum", 0xd4dde5, roughness=0.25, metallic=0.82)
    glass_dark = make_mat("marina_glass", 0x183c58, roughness=0.12, metallic=0.35)
    emit_beacon = make_mat("emit_night_lighthouse", 0xfff3c4, roughness=0.15, emission=0xffd66b, emission_strength=4.2)
    emit_cafe = make_mat("emit_night_marina_cafe", 0xffe2a8, roughness=0.22, emission=0xffc264, emission_strength=2.2)
    emit_bollard = make_mat("emit_night_pier_lamp", 0xfff0c0, roughness=0.2, emission=0xffcf6e, emission_strength=2.6)

    root = make_empty("WuyuanBayMarina")

    add_box("PromenadeDeck", (56.0, 26.0, 5.8), loc=(0.0, -11.0, 0.4), mat=granite, bevel=0.35, parent=root, uv_scale=0.08)
    add_box("TimberBoardwalk", (52.0, 10.0, 0.35), loc=(0.0, -1.5, 3.45), mat=teak, bevel=0.06, parent=root, uv_scale=0.16)
    for x in range(-24, 25, 4):
        add_cyl(f"PromPost_{x}", 0.08, 1.1, segments=8, loc=(float(x), 1.8, 3.95), mat=alum, parent=root, uv=None)
    add_box("PromRailL", (20.0, 0.1, 0.08), loc=(-15.0, 1.8, 4.45), mat=alum, parent=root, uv=None)
    add_box("PromRailR", (20.0, 0.1, 0.08), loc=(15.0, 1.8, 4.45), mat=alum, parent=root, uv=None)

    lh = make_empty("WuyuanLighthouse", loc=(-15.0, -6.0, 3.3), parent=root)
    add_cyl("LHPlinth", 4.6, 2.2, segments=12, loc=(0.0, 0.0, 1.1), mat=granite, parent=lh, uv=None)
    band_specs = [
        (2.2, 6.2, 3.55, 3.25, stucco_white),
        (6.2, 10.2, 3.25, 2.96, lh_red),
        (10.2, 14.2, 2.96, 2.68, stucco_white),
        (14.2, 18.2, 2.68, 2.42, lh_red),
        (18.2, 22.0, 2.42, 2.18, stucco_white),
    ]
    for bi, (z0, z1, r0, r1, bmat) in enumerate(band_specs):
        rings = [
            [(r0 * math.cos(2 * math.pi * k / 20), r0 * math.sin(2 * math.pi * k / 20), z0) for k in range(20)],
            [(r1 * math.cos(2 * math.pi * k / 20), r1 * math.sin(2 * math.pi * k / 20), z1) for k in range(20)],
        ]
        add_loft(f"LHBand_{bi}", rings, mat=bmat, smooth=True, parent=lh, uv=None)
    add_cyl("LHGallery", 3.1, 0.65, segments=20, loc=(0.0, 0.0, 22.3), mat=granite, parent=lh, uv=None)
    add_cyl("LHRail", 3.0, 0.95, segments=20, loc=(0.0, 0.0, 23.05), mat=alum, parent=lh, uv=None)
    add_cyl("LHBeaconCore", 1.55, 2.4, segments=16, loc=(0.0, 0.0, 23.85), mat=emit_beacon, parent=lh, uv=None)
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        add_cyl(f"LHMullion_{k}", 0.09, 2.6, segments=6, loc=(1.72 * math.cos(a), 1.72 * math.sin(a), 23.85), mat=lh_red, parent=lh, uv=None)
    add_sphere("LHDome", 1.88, u_segs=16, v_segs=10, loc=(0.0, 0.0, 25.15), scale=(1.0, 1.0, 0.85), mat=lh_red, parent=lh, uv=None)
    add_cyl("LHSpire", 0.09, 2.4, segments=8, loc=(0.0, 0.0, 27.6), mat=alum, parent=lh, uv=None)

    cafe = make_empty("YachtClubCafe", loc=(14.0, -10.0, 3.3), parent=root)
    add_box("CafeBase", (17.5, 11.5, 0.45), loc=(0.0, 0.0, 0.22), mat=teak, bevel=0.06, parent=cafe, uv_scale=0.14)
    add_box("CafeHall", (13.0, 7.6, 4.2), loc=(0.0, -1.2, 2.5), mat=stucco_white, bevel=0.12, parent=cafe, uv=None)
    add_box("CafeGlassFront", (11.2, 0.35, 3.0), loc=(0.0, 2.65, 2.2), mat=emit_cafe, parent=cafe, uv=None)
    add_box("CafeRoofSlab", (16.4, 10.6, 0.48), loc=(0.0, 0.2, 4.85), mat=stucco_white, bevel=0.12, parent=cafe, uv=None)
    add_box("CafeOceanStripe", (16.5, 10.7, 0.32), loc=(0.0, 0.2, 5.2), mat=ocean_blue, bevel=0.06, parent=cafe, uv=None)
    for px in range(-7, 8, 2):
        add_box(f"PergolaBeam_{px}", (0.22, 4.2, 0.24), loc=(float(px), 4.0, 4.65), mat=teak, parent=cafe, uv=None)
    for px in (-6.5, 0.0, 6.5):
        add_cyl(f"TerraceCol_{px}", 0.14, 4.3, segments=8, loc=(px, 5.4, 2.45), mat=stucco_white, parent=cafe, uv=None)
    for ux, uy, umat in ((-4.8, 4.2, ocean_blue), (0.2, 4.4, coral_trim), (5.0, 4.1, ocean_blue)):
        add_cyl(f"UmbPole_{ux}", 0.05, 2.5, segments=6, loc=(ux, uy, 1.6), mat=alum, parent=cafe, uv=None)
        add_cyl(f"UmbTop_{ux}", 1.55, 0.25, segments=10, loc=(ux, uy, 2.85), mat=umat, parent=cafe, uv=None)

    add_box("PierRamp", (4.6, 9.0, 0.35), loc=(0.0, 6.0, 2.52), rot=(-0.19, 0.0, 0.0), mat=teak, parent=root, uv_scale=0.16)
    add_box("MainPierDeck", (4.8, 66.0, 0.42), loc=(0.0, 43.0, 1.65), mat=teak, bevel=0.06, parent=root, uv_scale=0.14)
    for py in range(14, 76, 10):
        for sx in (-1, 1):
            add_cyl(f"Piling_{py}_{sx}", 0.34, 8.2, segments=10, loc=(sx * 2.55, float(py), -1.4), mat=granite, parent=root, uv=None)
        add_cyl(f"BollardPost_{py}", 0.12, 0.95, segments=8, loc=(2.05, float(py), 2.3), mat=alum, parent=root, uv=None)
        add_sphere(f"BollardGlow_{py}", 0.2, u_segs=8, v_segs=6, loc=(2.05, float(py), 2.88), mat=emit_bollard, parent=root, uv=None)

    finger_ys = (24.0, 42.0, 60.0)
    for fi, fy in enumerate(finger_ys):
        for sx in (-1, 1):
            add_box(f"FingerDock_{fi}_{sx}", (13.0, 2.1, 0.34), loc=(sx * 8.9, fy, 1.55), mat=teak, bevel=0.05, parent=root, uv_scale=0.16)
            add_cyl(f"FingerPile_{fi}_{sx}", 0.28, 7.8, segments=8, loc=(sx * 15.2, fy, -1.5), mat=granite, parent=root, uv=None)
    add_box("PierHeadT", (20.0, 4.4, 0.45), loc=(0.0, 76.2, 1.65), mat=teak, bevel=0.06, parent=root, uv_scale=0.14)

    def add_sailboat(tag, bx, by, yaw, length=12.5, beam=3.4, stripe_mat=ocean_blue, sail_up=True):
        bgrp = make_empty(tag, loc=(bx, by, 0.7), parent=root)
        bgrp.rotation_euler = (0.0, 0.0, yaw)
        hL = length * 0.5
        hB = beam * 0.5
        hull_rings = [
            [(-hB * 0.42, -hL * 0.85, -0.8), (hB * 0.42, -hL * 0.85, -0.8),
             (hB * 0.55, 0.0, -0.9), (0.0, hL * 0.92, -0.55), (-hB * 0.55, 0.0, -0.9)],
            [(-hB * 0.78, -hL * 0.94, 0.15), (hB * 0.78, -hL * 0.94, 0.15),
             (hB * 0.96, 0.0, 0.18), (0.0, hL * 1.0, 0.45), (-hB * 0.96, 0.0, 0.18)],
            [(-hB * 0.84, -hL * 0.96, 0.95), (hB * 0.84, -hL * 0.96, 0.95),
             (hB * 1.0, 0.0, 1.0), (0.0, hL * 1.06, 1.25), (-hB * 1.0, 0.0, 1.0)],
        ]
        add_loft(f"{tag}_Hull", hull_rings, mat=stucco_white, smooth=True, parent=bgrp, uv=None)
        add_box(f"{tag}_Deck", (beam * 0.72, length * 0.78, 0.12), loc=(0.0, -0.2, 1.06), mat=teak, parent=bgrp, uv_scale=0.2)
        add_box(f"{tag}_Stripe", (beam * 0.92, length * 0.64, 0.22), loc=(0.0, -0.2, 0.65), mat=stripe_mat, parent=bgrp, uv=None)
        add_box(f"{tag}_Cabin", (beam * 0.58, length * 0.42, 0.82), loc=(0.0, -0.6, 1.48), mat=stucco_white, bevel=0.18, parent=bgrp, uv=None)
        add_box(f"{tag}_CabWin", (beam * 0.6, length * 0.34, 0.34), loc=(0.0, -0.5, 1.56), mat=glass_dark, parent=bgrp, uv=None)
        mast_h = length * 1.18
        add_cyl(f"{tag}_Mast", 0.09, mast_h, segments=8, loc=(0.0, 0.6, 1.4 + mast_h * 0.5), mat=alum, parent=bgrp, uv=None)
        add_box(f"{tag}_Spreader", (beam * 0.85, 0.08, 0.08), loc=(0.0, 0.6, 1.4 + mast_h * 0.56), mat=alum, parent=bgrp, uv=None)
        add_cyl(f"{tag}_Boom", 0.07, length * 0.44, segments=8, loc=(0.0, -length * 0.16, 2.35),
                rot=(math.pi * 0.5, 0.0, 0.0), mat=alum, parent=bgrp, uv=None)
        if sail_up:
            sail_pts = [(0.55, 2.4), (-length * 0.38, 2.45), (0.45, 1.2 + mast_h * 0.95)]
            sail_obj = add_prism(f"{tag}_MainSail", sail_pts, -0.04, 0.04, mat=sail_cloth, parent=bgrp, uv=None)
            sail_obj.rotation_euler = (math.pi * 0.5, 0.0, math.pi * 0.5)
            sail_obj.location = (0.0, 0.0, 0.0)

    add_sailboat("Sailboat_W1", -9.5, 31.0, math.radians(-85.0), length=12.8, beam=3.5, stripe_mat=ocean_blue, sail_up=True)
    add_sailboat("Sailboat_E1", 9.8, 31.5, math.radians(88.0), length=12.0, beam=3.3, stripe_mat=coral_trim, sail_up=True)
    add_sailboat("Sailboat_W2", -10.2, 50.0, math.radians(-92.0), length=13.5, beam=3.7, stripe_mat=ocean_blue, sail_up=True)
    add_sailboat("Sailboat_E2", 10.0, 51.0, math.radians(84.0), length=11.6, beam=3.2, stripe_mat=coral_trim, sail_up=False)
    add_sailboat("Sailboat_Tip", 11.5, 70.0, math.radians(78.0), length=14.6, beam=4.0, stripe_mat=ocean_blue, sail_up=True)

    info = export_glb(os.path.join(OUT_DIR, "wuyuan_marina.glb"))
    info.update({
        "id": "wuyuan_marina",
        "name": "五缘湾帆船港（红白海湾灯塔、游艇栈桥与帆船泊位群）",
        "x": 7418.0,
        "z": -975.0,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": 0.0,
        "visRadius": 14000,
        "replaceZones": [],
        "source": "实测五缘湾半岛高程与内湾真实水陆岸线锚定 + Blender 5.1 程序化建模",
    })
    return info


def build_yanwu_deck():
    """Yanwu Bridge Observation Deck (演武大桥观景平台): seaward cantilevered boardwalk, wave-sail tensile canopies & sunset steps."""
    reset_scene()
    concrete = mat_granite("yanwu_marine_concrete", stone_hex=0xd2cec6, seam_hex=0x9c988e, rows=6, cols=4, seed=1011)
    teak = mat_wood_deck("yanwu_boardwalk_teak", wood_hex=0xb47f4e, groove_hex=0x5e3f24, planks=12, seed=1012)
    sail_white = make_mat("yanwu_tensile_sail", 0xf7f5f0, roughness=0.46, metallic=0.04)
    steel_white = make_mat("yanwu_arch_steel", 0xe6ecf2, roughness=0.26, metallic=0.72)
    glass_rail = make_mat("yanwu_glass_rail", 0x7cb8d4, roughness=0.08, metallic=0.22)
    bench_wood = make_mat("yanwu_bench_oak", 0xc48f58, roughness=0.52)
    planter_green = make_mat("yanwu_coastal_shrub", 0x3b7a38, roughness=0.72)
    emit_gold = make_mat("emit_night_yanwu_gold", 0xffe4a6, roughness=0.2, emission=0xffc668, emission_strength=2.8)
    emit_sea_led = make_mat("emit_night_yanwu_ocean", 0x8ae0ff, roughness=0.2, emission=0x4ec4ff, emission_strength=2.2)

    root = make_empty("YanwuObservationDeck")

    deck_z = 8.8
    n_seg = 24
    half_len = 52.0
    top_pts = []
    for i in range(n_seg + 1):
        u = -1.0 + 2.0 * i / n_seg
        x = u * half_len
        bulge = 0.5 * (1.0 + math.cos(u * math.pi))
        y_sea = -7.2 - 9.3 * (bulge ** 0.82)
        y_land = 9.2
        top_pts.append((x, y_land, y_sea))

    slab_grid = []
    wood_grid = []
    for (x, y_land, y_sea) in top_pts:
        slab_row = []
        wood_row = []
        for j in range(5):
            v = j / 4.0
            yy = y_land * (1.0 - v) + y_sea * v
            slab_row.append((x, yy, deck_z - 0.55))
            wood_row.append((x, yy, deck_z + 0.08))
        slab_grid.append(slab_row)
        wood_grid.append(wood_row)
    add_surface_grid("DeckConcreteSlab", slab_grid, mat=concrete, smooth=False, thickness=0.9, parent=root)
    add_surface_grid("DeckTimberTop", wood_grid, mat=teak, smooth=False, thickness=0.14, parent=root)

    for px in (-40.0, -24.0, -8.0, 8.0, 24.0, 40.0):
        u = px / half_len
        bulge = 0.5 * (1.0 + math.cos(u * math.pi))
        y_sea = -7.2 - 9.3 * (bulge ** 0.82)
        for py in (5.2, y_sea + 3.2):
            add_cyl(f"MarinePile_{int(px)}_{int(py)}", 0.82, 13.8, segments=12, loc=(px, py, 1.4), mat=concrete, parent=root, uv=None)
            add_cyl(f"PileCap_{int(px)}_{int(py)}", 1.25, 1.4, segments=12, loc=(px, py, 0.2), mat=concrete, parent=root, uv=None)
        beam_len = abs(5.2 - (y_sea + 3.2)) + 2.6
        add_box(f"UnderBeam_{int(px)}", (1.4, beam_len, 1.15), loc=(px, 0.5 * (5.2 + y_sea + 3.2), deck_z - 1.2),
                mat=concrete, bevel=0.08, parent=root, uv=None)

    sea_curve = [(x, y_sea + 0.25, deck_z + 1.18) for (x, _, y_sea) in top_pts]
    led_curve = [(x, y_sea + 0.15, deck_z - 0.58) for (x, _, y_sea) in top_pts]
    add_tube("SeaHandrailTop", sea_curve, 0.08, segments=8, mat=steel_white, parent=root)
    add_tube("UnderDeckSeaLED", led_curve, 0.14, segments=6, mat=emit_sea_led, parent=root)

    for i in range(n_seg):
        x0, _, ys0 = top_pts[i]
        x1, _, ys1 = top_pts[i + 1]
        mx, my = 0.5 * (x0 + x1), 0.5 * (ys0 + ys1) + 0.25
        dx, dy = x1 - x0, ys1 - ys0
        seg_l = math.hypot(dx, dy)
        yaw = math.atan2(dy, dx)
        add_box(f"GlassPanel_{i}", (seg_l * 0.94, 0.08, 1.02), loc=(mx, my, deck_z + 0.62),
                rot=(0.0, 0.0, yaw), mat=glass_rail, parent=root, uv=None)
        if i % 2 == 0:
            add_cyl(f"RailPost_{i}", 0.06, 1.15, segments=6, loc=(x0, ys0 + 0.25, deck_z + 0.65), mat=steel_white, parent=root, uv=None)
            add_cyl(f"DeckBollard_{i}", 0.11, 0.85, segments=8, loc=(x0, ys0 + 1.35, deck_z + 0.50), mat=steel_white, parent=root, uv=None)
            add_sphere(f"DeckBollardGlow_{i}", 0.16, u_segs=8, v_segs=6, loc=(x0, ys0 + 1.35, deck_z + 0.98), mat=emit_gold, parent=root, uv=None)

    add_box("LandwardParapet", (102.0, 0.45, 1.25), loc=(0.0, 8.95, deck_z + 0.68), mat=concrete, bevel=0.06, parent=root, uv=None)
    add_box("LandwardLEDStrip", (100.0, 0.12, 0.16), loc=(0.0, 8.68, deck_z + 1.05), mat=emit_gold, parent=root, uv=None)

    for si in range(3):
        add_box(f"SunsetStep_{si}", (24.0 - si * 2.2, 1.25, 0.42),
                loc=(0.0, 4.6 - si * 1.15, deck_z + 0.28 + (2 - si) * 0.42),
                mat=bench_wood, bevel=0.05, parent=root, uv=None)
    for px in (-26.0, 26.0):
        add_box(f"PlanterBox_{int(px)}", (8.5, 2.6, 0.72), loc=(px, 4.2, deck_z + 0.44), mat=concrete, bevel=0.08, parent=root, uv=None)
        for kx in (-2.8, 0.0, 2.8):
            add_sphere(f"PlanterShrub_{int(px)}_{int(kx)}", 1.15, u_segs=10, v_segs=8,
                       loc=(px + kx, 4.2, deck_z + 1.15), scale=(1.1, 0.9, 0.62), mat=planter_green, parent=root, uv=None)

    sail_specs = [
        ("SailCenter", 0.0, -4.5, 19.0, 11.0, 6.4, 2.4),
        ("SailWest", -25.0, -2.5, 14.5, 9.2, 5.4, 1.8),
        ("SailEast", 25.0, -2.5, 14.5, 9.2, 5.4, 1.8),
    ]
    for tag, sx, sy, sw, sd, h_base, h_wave in sail_specs:
        grid = []
        for ix in range(9):
            ux = -1.0 + 2.0 * ix / 8.0
            row = []
            for iy in range(7):
                uy = -1.0 + 2.0 * iy / 6.0
                px = sx + ux * sw * 0.5
                py = sy + uy * sd * 0.5
                pz = deck_z + h_base + h_wave * (0.45 * (1.0 - ux * ux) - 0.55 * uy + 0.35 * (ux * ux) * (-uy))
                row.append((px, py, pz))
            grid.append(row)
        add_surface_grid(tag, grid, mat=sail_white, smooth=True, thickness=0.12, parent=root)
        for cx_s in (-1, 1):
            for cy_s in (-1, 1):
                bx = sx + cx_s * sw * 0.44
                by = sy + cy_s * sd * 0.42
                tx = sx + cx_s * sw * 0.50
                ty = sy + cy_s * sd * 0.50
                tz = deck_z + h_base + h_wave * (-0.55 * cy_s + 0.35 * (-cy_s))
                add_tube(f"{tag}_Mast_{cx_s}_{cy_s}", [(bx, by, deck_z + 0.05), (tx, ty, tz)], 0.16, segments=8, mat=steel_white, parent=root)
        add_box(f"{tag}_Uplight", (sw * 0.45, 0.22, 0.14), loc=(sx, sy, deck_z + h_base - 0.15), mat=emit_gold, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "yanwu_deck.glb"))
    info.update({
        "id": "yanwu_deck",
        "name": "演武大桥观景平台",
        "x": -1701.2,
        "z": 9175.7,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": round(-math.radians(45.5), 5),
        "visRadius": 14000,
        "replaceZones": [],
        "source": "实测 OSM 演武大桥(w=47694/w=47451)海侧净空与观景台(w=47607)坐标 + Blender 5.1 程序化建模",
    })
    return info


def build_shapowei_dock():
    """Shapowei Typhoon Shelter & Art West Zone (沙坡尾避风坞与艺术西区): stone harbor basin, Minnan fishing boats & red-brick art lofts."""
    reset_scene()
    granite = mat_granite("shapowei_quay_granite", stone_hex=0xb6afa3, seam_hex=0x7c766b, rows=6, cols=4, seed=1021)
    red_brick = mat_minnan_brick("shapowei_art_brick", brick_hex=0xa64935, mortar_hex=0xcdc2b2, cols=8, rows=12, seed=1022)
    teak = mat_wood_deck("shapowei_boardwalk", wood_hex=0x986b42, groove_hex=0x4c331d, planks=10, seed=1023)
    loft_steel = make_mat("shapowei_black_steel", 0x22262b, roughness=0.38, metallic=0.72)
    plaster_warm = make_mat("shapowei_plaster", 0xebe0ce, roughness=0.62)
    harbor_water = make_mat("shapowei_harbor_water", 0x165a62, roughness=0.09, metallic=0.28)
    wood_hull = make_mat("boat_timber", 0x7b4c28, roughness=0.64)
    boat_red = make_mat("boat_crimson", 0xc83728, roughness=0.45)
    boat_blue = make_mat("boat_cobalt", 0x205d94, roughness=0.45)
    boat_ochre = make_mat("boat_ochre", 0xd6962c, roughness=0.48)
    boat_teal = make_mat("boat_teal", 0x1f8278, roughness=0.45)
    canopy_cream = make_mat("boat_canopy", 0xf2eadc, roughness=0.68)
    emit_loft = make_mat("emit_night_shapowei_win", 0xffe0a2, roughness=0.22, emission=0xffba5c, emission_strength=2.2)
    emit_neon_coral = make_mat("emit_night_neon_coral", 0xff6b5a, roughness=0.18, emission=0xff5240, emission_strength=3.6)
    emit_neon_cyan = make_mat("emit_night_neon_cyan", 0x5ef0e8, roughness=0.18, emission=0x2de0d6, emission_strength=3.4)
    emit_lantern = make_mat("emit_night_harbor_lamp", 0xffd27a, roughness=0.2, emission=0xffb446, emission_strength=3.0)

    root = make_empty("ShapoweiTyphoonShelter")

    add_box("HarborWaterBasin", (74.0, 22.0, 0.20), loc=(0.0, -0.5, 0.56), mat=harbor_water, parent=root, uv=None)
    add_box("NEQuayWall", (74.0, 17.5, 5.2), loc=(0.0, 18.7, 0.20), mat=granite, bevel=0.15, parent=root, uv_scale=0.09)
    add_box("NETimberDeck", (72.0, 6.2, 0.24), loc=(0.0, 13.0, 2.86), mat=teak, bevel=0.05, parent=root, uv_scale=0.16)
    for si in range(4):
        add_box(f"QuayStep_{si}", (10.0, 0.8, 0.48), loc=(-18.0, 9.6 - si * 0.65, 2.4 - si * 0.45), mat=granite, parent=root, uv=None)
    add_box("FloatingTimberJetty", (46.0, 2.8, 0.36), loc=(0.0, -6.5, 0.88), mat=teak, bevel=0.05, parent=root, uv_scale=0.16)
    for px in (-20.0, -8.0, 4.0, 16.0):
        add_cyl(f"JettyPile_{int(px)}", 0.24, 3.8, segments=8, loc=(px, -7.8, 0.4), mat=granite, parent=root, uv=None)

    for px in range(-30, 31, 10):
        add_cyl(f"QuayBollard_{px}", 0.24, 0.62, segments=10, loc=(float(px), 10.6, 3.1), mat=loft_steel, parent=root, uv=None)
        add_cyl(f"QuayLampPost_{px}", 0.08, 4.2, segments=8, loc=(float(px), 10.9, 4.95), mat=loft_steel, parent=root, uv=None)
        add_sphere(f"QuayLamp_{px}", 0.22, u_segs=8, v_segs=6, loc=(float(px), 10.9, 7.15), mat=emit_lantern, parent=root, uv=None)
    for px in range(-30, 30, 10):
        pts = [(px + 10.0 * k / 6.0, 10.9, 6.9 - 0.55 * math.sin(math.pi * k / 6.0)) for k in range(7)]
        add_tube(f"FestoonWire_{px}", pts, 0.03, segments=5, mat=loft_steel, parent=root)
        for bx, by, bz in pts[1:-1]:
            add_sphere(f"FestoonBulb_{int(bx*10)}", 0.11, u_segs=6, v_segs=5, loc=(bx, by, bz - 0.14), mat=emit_lantern, parent=root, uv=None)

    loft_specs = [
        ("ArtLoftWest", -20.5, 19.0, 8.6, 8.2, red_brick, emit_neon_coral),
        ("ArtLoftMid", 0.0, 19.5, 9.2, 9.6, red_brick, emit_neon_cyan),
        ("ArtLoftEast", 21.0, 18.5, 8.4, 7.8, plaster_warm, emit_neon_coral),
    ]
    for tag, lx, bw, bd, bh, wall_mat, neon_mat in loft_specs:
        base_z = 2.75
        add_box(f"{tag}_Body", (bw, bd, bh), loc=(lx, 21.0, base_z + bh * 0.5), mat=wall_mat, bevel=0.10, parent=root, uv_scale=0.14)
        add_box(f"{tag}_Parapet", (bw + 0.5, bd + 0.5, 0.65), loc=(lx, 21.0, base_z + bh + 0.32), mat=loft_steel, bevel=0.05, parent=root, uv=None)
        add_box(f"{tag}_RoofDeck", (bw - 1.2, bd - 1.2, 0.22), loc=(lx, 21.0, base_z + bh + 0.15), mat=teak, parent=root, uv_scale=0.14)
        n_bays = 4
        for bi in range(n_bays):
            wx = lx - bw * 0.36 + (bw * 0.72) * bi / (n_bays - 1)
            for fz in (base_z + 2.1, base_z + 5.6):
                add_box(f"{tag}_WinFrame_{bi}_{int(fz)}", (2.7, 0.28, 2.5), loc=(wx, 21.0 - bd * 0.5 - 0.04, fz), mat=loft_steel, parent=root, uv=None)
                add_box(f"{tag}_WinGlow_{bi}_{int(fz)}", (2.30, 0.18, 2.10), loc=(wx, 21.0 - bd * 0.5 - 0.15, fz), mat=emit_loft, parent=root, uv=None)
        add_box(f"{tag}_SignBack", (5.2, 0.25, 1.35), loc=(lx, 21.0 - bd * 0.5 - 0.35, base_z + bh - 0.6), mat=loft_steel, parent=root, uv=None)
        add_box(f"{tag}_NeonFace", (4.7, 0.14, 0.92), loc=(lx, 21.0 - bd * 0.5 - 0.48, base_z + bh - 0.6), mat=neon_mat, parent=root, uv=None)
        add_box(f"{tag}_Awning", (bw * 0.85, 3.2, 0.16), loc=(lx, 15.2, base_z + 3.4), rot=(0.14, 0.0, 0.0), mat=loft_steel, parent=root, uv=None)
        for ux in (-4.5, 4.5):
            add_cyl(f"{tag}_UmbPole_{int(ux)}", 0.04, 2.4, segments=6, loc=(lx + ux, 13.4, base_z + 1.3), mat=loft_steel, parent=root, uv=None)
            add_cyl(f"{tag}_UmbTop_{int(ux)}", 1.4, 0.24, segments=10, loc=(lx + ux, 13.4, base_z + 2.55), mat=canopy_cream, parent=root, uv=None)

    def add_fishing_boat(tag, bx, by, yaw, length=12.8, beam=3.4, trim_mat=boat_red):
        bgrp = make_empty(tag, loc=(bx, by, 0.72), parent=root)
        bgrp.rotation_euler = (0.0, 0.0, yaw)
        hL, hB = length * 0.5, beam * 0.5
        hull_rings = [
            [(-hB * 0.45, -hL * 0.82, -0.45), (hB * 0.45, -hL * 0.82, -0.45),
             (hB * 0.62, 0.0, -0.52), (0.0, hL * 0.88, -0.22), (-hB * 0.62, 0.0, -0.52)],
            [(-hB * 0.82, -hL * 0.92, 0.35), (hB * 0.82, -hL * 0.92, 0.35),
             (hB * 0.98, 0.0, 0.38), (0.0, hL * 1.0, 0.85), (-hB * 0.98, 0.0, 0.38)],
            [(-hB * 0.88, -hL * 0.96, 0.95), (hB * 0.88, -hL * 0.96, 0.95),
             (hB * 1.04, 0.0, 0.86), (0.0, hL * 1.06, 1.48), (-hB * 1.04, 0.0, 0.86)],
        ]
        add_loft(f"{tag}_Hull", hull_rings, mat=wood_hull, smooth=True, parent=bgrp, uv=None)
        add_box(f"{tag}_StripeL", (0.14, length * 0.78, 0.34), loc=(-hB * 0.96, 0.0, 0.72), mat=trim_mat, parent=bgrp, uv=None)
        add_box(f"{tag}_StripeR", (0.14, length * 0.78, 0.34), loc=(hB * 0.96, 0.0, 0.72), mat=trim_mat, parent=bgrp, uv=None)
        add_box(f"{tag}_Deck", (beam * 0.82, length * 0.76, 0.14), loc=(0.0, -0.2, 0.68), mat=teak, parent=bgrp, uv=None)
        add_box(f"{tag}_Cabin", (beam * 0.64, length * 0.30, 1.75), loc=(0.0, -hL * 0.24, 1.60), mat=plaster_warm, bevel=0.06, parent=bgrp, uv=None)
        add_box(f"{tag}_CabinWin", (beam * 0.56, length * 0.22, 0.72), loc=(0.0, -hL * 0.24, 1.88), mat=emit_loft, parent=bgrp, uv=None)
        add_box(f"{tag}_CabinRoof", (beam * 0.74, length * 0.36, 0.18), loc=(0.0, -hL * 0.24, 2.55), mat=trim_mat, parent=bgrp, uv=None)
        add_box(f"{tag}_Canopy", (beam * 0.72, length * 0.26, 0.14), loc=(0.0, hL * 0.22, 2.25), mat=canopy_cream, parent=bgrp, uv=None)
        add_cyl(f"{tag}_Mast", 0.09, 6.4, segments=8, loc=(0.0, hL * 0.06, 3.85), mat=wood_hull, parent=bgrp, uv=None)
        add_cyl(f"{tag}_Yard", 0.05, 3.2, segments=6, loc=(0.0, hL * 0.06, 5.4), rot=(0.0, math.pi * 0.5, 0.0), mat=wood_hull, parent=bgrp, uv=None)
        add_sphere(f"{tag}_DeckLantern", 0.20, u_segs=8, v_segs=6, loc=(0.0, hL * 0.06, 5.25), mat=emit_lantern, parent=bgrp, uv=None)

    add_fishing_boat("Boat_01", -24.0, 3.2, math.radians(-82), length=13.2, beam=3.5, trim_mat=boat_red)
    add_fishing_boat("Boat_02", -7.5, 2.2, math.radians(-96), length=11.8, beam=3.2, trim_mat=boat_blue)
    add_fishing_boat("Boat_03", 10.0, 3.0, math.radians(84), length=12.6, beam=3.4, trim_mat=boat_ochre)
    add_fishing_boat("Boat_04", 24.5, -1.2, math.radians(-102), length=11.4, beam=3.1, trim_mat=boat_teal)

    info = export_glb(os.path.join(OUT_DIR, "shapowei_dock.glb"))
    info.update({
        "id": "shapowei_dock",
        "name": "沙坡尾避风坞与艺术西区",
        "x": -1768.0,
        "z": 8692.0,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": round(-math.radians(45.0), 5),
        "visRadius": 12000,
        "replaceZones": [],
        "source": "实测 OSM 沙坡尾避风坞水域航道与周边路网净空 + Blender 5.1 程序化建模",
    })
    return info


def build_zengcuoan_gate():
    """Zengcuoan Cultural Village Archway & Fishing Village Entry (曾厝垵文创村牌坊): 3-bay Minnan swallowtail archway & side cafes."""
    reset_scene()
    granite = mat_granite("zca_plinth_granite", stone_hex=0xd2cbc0, seam_hex=0x9a9387, rows=6, cols=4, seed=1031)
    red_brick = mat_minnan_brick("zca_minnan_brick", brick_hex=0xb84a32, mortar_hex=0xd8cebf, cols=8, rows=12, seed=1032)
    tile_orange = mat_roof_tile("zca_swallowtail_tile", tile_hex=0xc84c28, groove_hex=0x822c14, cols=16, rows=12, roughness=0.30, seed=1033)
    vermilion = make_mat("zca_vermilion_col", 0xa82820, roughness=0.40)
    ridge_white = make_mat("zca_lime_ridge", 0xf2ede2, roughness=0.55)
    gold_trim = make_mat("zca_gold_plaque", 0xe6b446, roughness=0.24, metallic=0.78)
    plaque_navy = make_mat("zca_plaque_board", 0x162b40, roughness=0.32, metallic=0.18)
    wood_warm = mat_wood_deck("zca_timber", wood_hex=0x8e5d34, groove_hex=0x462b16, planks=8, seed=1034)
    awning_stripe = make_mat("zca_coastal_awning", 0x26748c, roughness=0.58)
    awning_coral = make_mat("zca_coral_awning", 0xe06848, roughness=0.58)
    emit_lantern = make_mat("emit_night_zca_lantern", 0xff4c28, roughness=0.22, emission=0xff5c26, emission_strength=3.2)
    emit_gold = make_mat("emit_night_zca_gold", 0xffe4a0, roughness=0.22, emission=0xffc660, emission_strength=2.6)
    emit_shop = make_mat("emit_night_zca_shop", 0xffe6b2, roughness=0.24, emission=0xffc264, emission_strength=2.0)

    root = make_empty("ZengcuoanArchway")

    col_ys = (-10.6, -5.6, 5.6, 10.6)
    for ci, cy in enumerate(col_ys):
        is_main = abs(cy) < 7.0
        h_col = 9.4 if is_main else 6.8
        r_col = 0.52 if is_main else 0.42
        add_box(f"PlinthBase_{ci}", (2.2, 2.2, 2.4), loc=(0.0, cy, 0.0), mat=granite, bevel=0.10, parent=root, uv_scale=0.16)
        add_cyl(f"PlinthDrum_{ci}", r_col * 1.42, 0.72, segments=12, loc=(0.0, cy, 1.45), mat=granite, parent=root, uv=None)
        add_cyl(f"Column_{ci}", r_col, h_col, segments=14, loc=(0.0, cy, 1.6 + h_col * 0.5), mat=vermilion, parent=root, uv=None)
        for sx in (-1, 1):
            add_box(f"Buttress_{ci}_{sx}", (0.95, 0.55, 2.2), loc=(sx * 1.15, cy, 1.1), mat=granite, bevel=0.08, parent=root, uv=None)

    add_box("MainBeamLow", (1.25, 11.4, 0.78), loc=(0.0, 0.0, 8.2), mat=granite, bevel=0.06, parent=root, uv=None)
    add_box("MainBeamMid", (1.15, 11.2, 1.45), loc=(0.0, 0.0, 9.35), mat=red_brick, bevel=0.05, parent=root, uv_scale=0.18)
    add_box("MainBeamTop", (1.45, 11.8, 0.72), loc=(0.0, 0.0, 10.45), mat=vermilion, bevel=0.06, parent=root, uv=None)
    for by in (-4.2, -2.1, 0.0, 2.1, 4.2):
        add_box(f"Dougong_{int(by*10)}", (1.85, 0.55, 0.65), loc=(0.0, by, 10.72), mat=gold_trim, bevel=0.04, parent=root, uv=None)
    for sx in (-1, 1):
        add_box(f"PlaqueFrame_{sx}", (0.28, 4.6, 1.65), loc=(sx * 0.76, 0.0, 9.45), mat=gold_trim, bevel=0.05, parent=root, uv=None)
        add_box(f"{'PlaqueFront' if sx < 0 else 'PlaqueBack'}", (0.18, 4.15, 1.25), loc=(sx * 0.86, 0.0, 9.45), mat=plaque_navy, parent=root, uv=None)
        add_box(f"PlaqueGlowBar_{sx}", (0.14, 3.6, 0.16), loc=(sx * 0.94, 0.0, 10.42), mat=emit_gold, parent=root, uv=None)
        for gx in (-1.35, -0.45, 0.45, 1.35):
            add_box(f"Glyph_{sx}_{int(gx*10)}", (0.10, 0.55, 0.72), loc=(sx * 0.96, gx, 9.45), mat=gold_trim, parent=root, uv=None)

    for sy in (-1, 1):
        ym = sy * 8.1
        add_box(f"SideBeamLow_{sy}", (1.05, 5.1, 0.62), loc=(0.0, ym, 6.2), mat=granite, bevel=0.05, parent=root, uv=None)
        add_box(f"SideBeamPanel_{sy}", (0.92, 4.9, 1.15), loc=(0.0, ym, 7.1), mat=red_brick, parent=root, uv_scale=0.18)
        add_sphere(f"SideLantern_{sy}", 0.42, u_segs=10, v_segs=8, loc=(0.0, ym, 5.25), scale=(1.0, 1.0, 1.25), mat=emit_lantern, parent=root, uv=None)
        add_sphere(f"MainLantern_{sy}", 0.46, u_segs=10, v_segs=8, loc=(0.0, sy * 4.4, 7.25), scale=(1.0, 1.0, 1.25), mat=emit_lantern, parent=root, uv=None)

    add_minnan_roof("CenterRoofMain", width_x=11.6, depth_y=3.4, z_base=11.0, height=3.1,
                    eave_overhang=1.45, ridge_ratio=0.72, swallowtail=1.65,
                    roof_mat=tile_orange, ridge_mat=ridge_white, rot=(0.0, 0.0, math.pi * 0.5), parent=root)
    add_minnan_roof("SideRoofL", width_x=5.4, depth_y=2.8, z_base=7.7, height=2.1,
                    eave_overhang=1.1, ridge_ratio=0.68, swallowtail=1.15,
                    roof_mat=tile_orange, ridge_mat=ridge_white, loc=(0.0, -8.3, 0.0), rot=(0.0, 0.0, math.pi * 0.5), parent=root)
    add_minnan_roof("SideRoofR", width_x=5.4, depth_y=2.8, z_base=7.7, height=2.1,
                    eave_overhang=1.1, ridge_ratio=0.68, swallowtail=1.15,
                    roof_mat=tile_orange, ridge_mat=ridge_white, loc=(0.0, 8.3, 0.0), rot=(0.0, 0.0, math.pi * 0.5), parent=root)

    cottage_specs = [
        ("CottageSW", -6.5, -15.2, 10.5, 6.2, 5.2, awning_stripe),
        ("CottageNW", 7.2, -15.2, 10.0, 6.0, 4.8, awning_coral),
        ("CottageSE", -6.5, 15.2, 10.5, 6.2, 5.0, awning_coral),
        ("CottageNE", 7.2, 15.2, 10.0, 6.0, 5.4, awning_stripe),
    ]
    for tag, cx, cy, cw, cd, ch, awn_mat in cottage_specs:
        sy_dir = 1.0 if cy < 0 else -1.0
        add_box(f"{tag}_Found", (cw + 0.4, cd + 0.4, 2.0), loc=(cx, cy, -0.6), mat=granite, parent=root, uv=None)
        add_box(f"{tag}_Body", (cw, cd, ch), loc=(cx, cy, 0.4 + ch * 0.5), mat=red_brick, bevel=0.06, parent=root, uv_scale=0.14)
        add_box(f"{tag}_ShopWin", (cw * 0.72, 0.25, 2.3), loc=(cx, cy + sy_dir * (cd * 0.5 + 0.05), 1.85), mat=emit_shop, parent=root, uv=None)
        add_box(f"{tag}_Awning", (cw * 0.86, 2.1, 0.14), loc=(cx, cy + sy_dir * (cd * 0.5 + 0.95), 3.35),
                rot=(-sy_dir * 0.22, 0.0, 0.0), mat=awn_mat, parent=root, uv=None)
        add_minnan_roof(f"{tag}_Roof", width_x=cw, depth_y=cd, z_base=0.4 + ch, height=2.2,
                        eave_overhang=0.95, ridge_ratio=0.72, swallowtail=0.9,
                        roof_mat=tile_orange, ridge_mat=ridge_white, loc=(cx, cy, 0.0), parent=root)
        add_box(f"{tag}_Bench", (2.6, 0.75, 0.88), loc=(cx, cy + sy_dir * (cd * 0.5 + 1.4), 0.75), mat=wood_warm, parent=root, uv=None)
        add_sphere(f"{tag}_Lantern", 0.30, u_segs=8, v_segs=6, loc=(cx, cy + sy_dir * (cd * 0.5 + 1.65), 3.05),
                   scale=(1.0, 1.0, 1.2), mat=emit_lantern, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "zengcuoan_gate.glb"))
    info.update({
        "id": "zengcuoan_gate",
        "name": "曾厝垵文创村牌坊",
        "x": 2064.2,
        "z": 10178.1,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": round(-math.radians(-72.1), 5),
        "visRadius": 12000,
        "replaceZones": [[2037, 10180, 22]],
        "source": "实测 OSM 曾厝垵入口村道(w=47986，路宽 6.0m)走向与标高 + Blender 5.1 程序化建模",
    })
    return info


def build_xiamen_bridge():
    """Xiamen Bridge Cross-Sea Gateway Span (厦门大桥跨海门户主跨): twin 62m coastal arch pylons & steel ribs outside dual decks."""
    reset_scene()
    concrete = mat_granite("xmb_pylon_concrete", stone_hex=0xe2e6ea, seam_hex=0xb4bcc4, rows=8, cols=4, seed=1041)
    caisson_stone = mat_granite("xmb_caisson_stone", stone_hex=0xa8a49c, seam_hex=0x76726a, rows=6, cols=4, seed=1042)
    steel_arch = mat_metal_cladding("xmb_arch_steel", panel_hex=0xf2f5f8, seam_hex=0x9aa6b4, cols=6, rows=8, metallic=0.58, roughness=0.26, seed=1043)
    cable_steel = make_mat("xmb_suspender_cable", 0xdce4ec, roughness=0.28, metallic=0.82)
    minnan_red = make_mat("xmb_gateway_red", 0xb83424, roughness=0.36, metallic=0.18)
    dark_steel = make_mat("xmb_dark_trim", 0x2f363e, roughness=0.40, metallic=0.68)
    emit_gold = make_mat("emit_night_xmb_gold", 0xffe29c, roughness=0.18, emission=0xffc25c, emission_strength=3.0)
    emit_cyan = make_mat("emit_night_xmb_cyan", 0x7ae2ff, roughness=0.18, emission=0x42c2ff, emission_strength=2.6)
    emit_nav_r = make_mat("emit_night_nav_red", 0xff3b28, roughness=0.18, emission=0xff2a18, emission_strength=4.2)
    emit_nav_g = make_mat("emit_night_nav_green", 0x2eff88, roughness=0.18, emission=0x1ee672, emission_strength=4.2)

    root = make_empty("XiamenBridgeGateway")

    span_half = 58.0
    lat_y = 16.8
    tower_h = 62.0

    for ti, tx in enumerate((-span_half, span_half)):
        tgrp = make_empty(f"GatewayPortal_{ti}", loc=(tx, 0.0, 0.0), parent=root)
        for sy in (-1, 1):
            py = sy * lat_y
            add_box(f"Caisson_{ti}_{sy}", (14.5, 7.6, 12.2), loc=(0.0, py, -2.4), mat=caisson_stone, bevel=0.45, parent=tgrp, uv_scale=0.06)
            for sx in (-1, 1):
                add_cyl(f"WaveProw_{ti}_{sy}_{sx}", 3.6, 11.6, segments=12, loc=(sx * 7.2, py, -2.6), mat=caisson_stone, parent=tgrp, uv=None)
            nav_mat = emit_nav_r if sy < 0 else emit_nav_g
            add_sphere(f"NavBeacon_{ti}_{sy}", 0.55, u_segs=8, v_segs=6, loc=(0.0, py + sy * 4.2, 4.4), mat=nav_mat, parent=tgrp, uv=None)

            rings = []
            for k in range(8):
                u = k / 7.0
                zc = 3.2 + (tower_h - 3.2) * u
                hx = 3.4 * (1.0 - 0.44 * u)
                hy = 2.6 * (1.0 - 0.36 * u)
                lean_y = py - sy * (1.4 * math.sin(u * math.pi * 0.85))
                rings.append([
                    (-hx, lean_y - hy, zc), (hx, lean_y - hy, zc),
                    (hx, lean_y + hy, zc), (-hx, lean_y + hy, zc),
                ])
            add_loft(f"PylonLeg_{ti}_{sy}", rings, mat=concrete, smooth=False, parent=tgrp, uv="box", uv_scale=(0.08, 0.08))
            add_box(f"PylonLightFin_{ti}_{sy}", (0.45, 0.45, 48.0), loc=(0.0, py + sy * 2.2, 32.0), mat=emit_gold, parent=tgrp, uv=None)
            add_cyl(f"PylonSpire_{ti}_{sy}", 0.28, 7.5, segments=8, loc=(0.0, py - sy * 0.5, tower_h + 3.6), mat=steel_arch, parent=tgrp, uv=None)
            add_sphere(f"AviationBeacon_{ti}_{sy}", 0.45, u_segs=8, v_segs=6, loc=(0.0, py - sy * 0.5, tower_h + 7.5), mat=emit_nav_r, parent=tgrp, uv=None)

        crown_pts = []
        for j in range(13):
            v = -1.0 + 2.0 * j / 12.0
            cy = v * (lat_y - 0.5)
            cz = 44.5 + 3.6 * math.cos(v * math.pi * 0.5) + 1.8 * (v * v * v * v)
            crown_pts.append((0.0, cy, cz))
        add_tube(f"CrownLowerArch_{ti}", crown_pts, 1.35, segments=10, mat=steel_arch, parent=tgrp)
        crown_top = [(0.0, y, z + 3.8) for (_, y, z) in crown_pts]
        add_tube(f"CrownUpperArch_{ti}", crown_top, 1.05, segments=10, mat=minnan_red, parent=tgrp)
        for (_, cy, cz) in crown_pts[1:-1]:
            add_box(f"CrownStrut_{ti}_{int(cy*10)}", (1.1, 0.55, 3.6), loc=(0.0, cy, cz + 1.9), mat=concrete, parent=tgrp, uv=None)
        add_tube(f"CrownNightGlow_{ti}", [(0.0, y, z - 1.3) for (_, y, z) in crown_pts], 0.28, segments=6, mat=emit_gold, parent=tgrp)

    for sy in (-1, 1):
        ay = sy * (lat_y - 0.5)
        arch_pts = []
        n_arch = 24
        for k in range(n_arch + 1):
            u = -1.0 + 2.0 * k / n_arch
            ax = u * span_half
            az = 30.5 + 23.5 * (1.0 - u * u)
            arch_pts.append((ax, ay, az))
        add_tube(f"OuterArchRib_{sy}", arch_pts, 1.15, segments=12, mat=steel_arch, parent=root)
        add_tube(f"OuterArchLED_{sy}", [(x, ay + sy * 0.95, z) for (x, _, z) in arch_pts], 0.24, segments=6, mat=emit_cyan, parent=root)
        add_box(f"OuterTieGirder_{sy}", (span_half * 2.0 + 8.0, 1.25, 1.65), loc=(0.0, ay, 28.0), mat=dark_steel, bevel=0.08, parent=root, uv=None)
        for k in range(2, n_arch - 1, 2):
            ax, _, az = arch_pts[k]
            add_cyl(f"Suspender_{sy}_{k}", 0.14, az - 28.0, segments=6, loc=(ax, ay, 0.5 * (az + 28.0)), mat=cable_steel, parent=root, uv=None)
            add_cyl(f"BridgeLampPole_{sy}_{k}", 0.10, 4.8, segments=6, loc=(ax, ay - sy * 0.9, 30.8), mat=dark_steel, parent=root, uv=None)
            add_sphere(f"BridgeLampGlow_{sy}_{k}", 0.28, u_segs=6, v_segs=5, loc=(ax, ay - sy * 1.4, 33.1), mat=emit_gold, parent=root, uv=None)

    for bx in (-28.0, 0.0, 28.0):
        u = bx / span_half
        bz = 30.5 + 23.5 * (1.0 - u * u)
        add_tube(f"ArchCrossBrace_{int(bx)}", [(bx, -lat_y + 0.5, bz), (bx, lat_y - 0.5, bz)], 0.65, segments=8, mat=steel_arch, parent=root)

    info = export_glb(os.path.join(OUT_DIR, "xiamen_bridge.glb"))
    info.update({
        "id": "xiamen_bridge",
        "name": "厦门大桥跨海主跨",
        "x": -266.5,
        "z": -4379.5,
        "yOffset": 0.0,
        "groundMode": "sea",
        "rotY": round(-math.radians(44.55), 5),
        "visRadius": 18000,
        "replaceZones": [],
        "source": "实测 OSM 厦门大桥双幅跨海段(w=28956 y=10.4m / w=28933 y=27.1m)精确净空 + Blender 5.1 程序化建模",
    })
    return info


def build_jimei_dragon_boat():
    """Jimei Dragon Boat Pond Pavilion & Racing Dragon Boats (集美龙舟池水榭与竞渡龙舟): Jiageng-style emerald-roof pavilion & 3 dragon boats."""
    reset_scene()
    granite = mat_granite("dbp_jiageng_granite", stone_hex=0xdcd5c9, seam_hex=0xa69f92, rows=6, cols=4, seed=1051)
    tile_green = mat_roof_tile("dbp_emerald_tile", tile_hex=0x16805a, groove_hex=0x0d4e36, cols=16, rows=12, roughness=0.24, metallic=0.18, seed=1052)
    vermilion = make_mat("dbp_vermilion", 0xb82c22, roughness=0.38)
    ridge_white = make_mat("dbp_ridge_white", 0xf4efe4, roughness=0.52)
    gold_finial = make_mat("dbp_gold_finial", 0xe8b842, roughness=0.22, metallic=0.82)
    teak = mat_wood_deck("dbp_timber", wood_hex=0x925e34, groove_hex=0x482c16, planks=8, seed=1053)
    boat_red = make_mat("dragon_crimson", 0xd42c22, roughness=0.36)
    boat_gold = make_mat("dragon_amber", 0xe8a424, roughness=0.34)
    boat_azure = make_mat("dragon_azure", 0x1e6eb8, roughness=0.36)
    drum_cream = make_mat("dragon_drum_skin", 0xf2e6cc, roughness=0.55)
    emit_lantern = make_mat("emit_night_dbp_lantern", 0xff5a2c, roughness=0.20, emission=0xff662c, emission_strength=3.2)
    emit_pavilion = make_mat("emit_night_dbp_glow", 0xffe4a8, roughness=0.22, emission=0xffc25c, emission_strength=2.4)

    root = make_empty("JimeiDragonBoatPond")

    pav = make_empty("JiagengWaterPavilion", loc=(0.0, 12.0, 0.0), parent=root)
    add_cyl("IslandBase", 11.8, 3.0, segments=8, loc=(0.0, 0.0, -0.35), mat=granite, parent=pav, uv=None)
    add_cyl("IslandDeck", 10.6, 0.72, segments=8, loc=(0.0, 0.0, 1.48), mat=granite, parent=pav, uv=None)
    add_cyl("PavilionCoreFloor", 7.2, 0.48, segments=8, loc=(0.0, 0.0, 2.02), mat=granite, parent=pav, uv=None)

    for k in range(8):
        a0 = (k + 0.5) * math.pi / 4.0
        a1 = (k + 1.5) * math.pi / 4.0
        r_bal = 9.8
        p0 = (r_bal * math.cos(a0), r_bal * math.sin(a0))
        p1 = (r_bal * math.cos(a1), r_bal * math.sin(a1))
        add_box(f"BalPost_{k}", (0.36, 0.36, 1.25), loc=(p0[0], p0[1], 2.42), mat=granite, bevel=0.04, parent=pav, uv=None)
        add_sphere(f"BalFinial_{k}", 0.24, u_segs=8, v_segs=6, loc=(p0[0], p0[1], 3.15), mat=granite, parent=pav, uv=None)
        if k != 5:
            mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
            seg_l = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
            yaw = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
            add_box(f"BalRailTop_{k}", (seg_l, 0.24, 0.22), loc=(mx, my, 2.85), rot=(0.0, 0.0, yaw), mat=granite, parent=pav, uv=None)
            add_box(f"BalPanel_{k}", (seg_l * 0.9, 0.16, 0.65), loc=(mx, my, 2.28), rot=(0.0, 0.0, yaw), mat=granite, parent=pav, uv=None)

    for k in range(8):
        ang = k * math.pi / 4.0 + math.pi / 8.0
        cx, cy = 6.2 * math.cos(ang), 6.2 * math.sin(ang)
        add_cyl(f"ColBase_{k}", 0.44, 0.65, segments=10, loc=(cx, cy, 2.45), mat=granite, parent=pav, uv=None)
        add_cyl(f"ColShaft_{k}", 0.30, 5.2, segments=12, loc=(cx, cy, 5.15), mat=vermilion, parent=pav, uv=None)
        lx, ly = 6.9 * math.cos(ang), 6.9 * math.sin(ang)
        add_sphere(f"PavLantern_{k}", 0.34, u_segs=8, v_segs=6, loc=(lx, ly, 6.85), scale=(1.0, 1.0, 1.25), mat=emit_lantern, parent=pav, uv=None)

    add_cyl("LowerFrieze", 6.5, 0.95, segments=8, loc=(0.0, 0.0, 7.65), mat=vermilion, parent=pav, uv=None)
    add_cyl("UpperClerestory", 4.4, 2.35, segments=8, loc=(0.0, 0.0, 10.65), mat=emit_pavilion, parent=pav, uv=None)
    for k in range(8):
        ang = k * math.pi / 4.0 + math.pi / 8.0
        add_cyl(f"UpperCol_{k}", 0.22, 2.5, segments=8, loc=(4.45 * math.cos(ang), 4.45 * math.sin(ang), 10.65), mat=vermilion, parent=pav, uv=None)

    def add_octa_roof(tag, r_eave, r_top, z0, z1, upturn=0.95):
        rings = []
        for st in range(7):
            t = st / 6.0
            r = r_eave * ((1.0 - t) ** 0.85) + r_top * (t ** 0.85)
            zc = z0 + (z1 - z0) * (t ** 1.32) + upturn * ((1.0 - t) ** 2.2)
            ring = []
            for k in range(16):
                a = k * math.pi / 8.0
                corner_lift = 0.42 * ((1.0 - t) ** 1.8) if (k % 2 == 0) else 0.0
                rr = r * (1.06 if (k % 2 == 0) else 0.97)
                ring.append((rr * math.cos(a), rr * math.sin(a), zc + corner_lift))
            rings.append(ring)
        add_loft(tag, rings, mat=tile_green, smooth=True, parent=pav, uv="box", uv_scale=(0.16, 0.16))
        for k in range(8):
            a = k * math.pi / 4.0
            pts = []
            for st in range(7):
                t = st / 6.0
                r = (r_eave * ((1.0 - t) ** 0.85) + r_top * (t ** 0.85)) * 1.07
                zc = z0 + (z1 - z0) * (t ** 1.32) + (upturn + 0.42) * ((1.0 - t) ** 2.0) + 0.14
                pts.append((r * math.cos(a), r * math.sin(a), zc))
            add_tube(f"{tag}_Ridge_{k}", pts, 0.13, segments=6, mat=ridge_white, parent=pav)

    add_octa_roof("LowerEmeraldRoof", r_eave=9.4, r_top=4.6, z0=7.55, z1=9.95, upturn=0.85)
    add_octa_roof("UpperEmeraldRoof", r_eave=6.8, r_top=0.35, z0=11.55, z1=15.65, upturn=0.95)
    add_sphere("SpireBase", 0.55, u_segs=10, v_segs=8, loc=(0.0, 0.0, 15.85), mat=gold_finial, parent=pav, uv=None)
    add_cyl("SpireNeedle", 0.14, 2.4, segments=8, loc=(0.0, 0.0, 17.1), mat=gold_finial, parent=pav, uv=None)
    add_sphere("SpireOrb", 0.34, u_segs=10, v_segs=8, loc=(0.0, 0.0, 18.2), mat=gold_finial, parent=pav, uv=None)

    zig_pts = [(9.2, -2.5), (20.5, -2.5), (26.5, 5.5), (38.0, 5.5)]
    for zi in range(len(zig_pts) - 1):
        p0, p1 = zig_pts[zi], zig_pts[zi + 1]
        mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        seg_l = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        yaw = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        add_box(f"ZigDeck_{zi}", (seg_l + 1.4, 3.2, 0.55), loc=(mx, my, 1.42), rot=(0.0, 0.0, yaw), mat=granite, bevel=0.05, parent=pav, uv_scale=0.14)
        for sd in (-1, 1):
            nx, ny = -math.sin(yaw) * sd * 1.45, math.cos(yaw) * sd * 1.45
            add_box(f"ZigRail_{zi}_{sd}", (seg_l, 0.18, 0.85), loc=(mx + nx, my + ny, 2.12), rot=(0.0, 0.0, yaw), mat=granite, parent=pav, uv=None)
        add_cyl(f"ZigPier_{zi}", 0.55, 3.2, segments=8, loc=(p1[0], p1[1], -0.2), mat=granite, parent=pav, uv=None)
        add_sphere(f"ZigLamp_{zi}", 0.24, u_segs=8, v_segs=6, loc=(p1[0], p1[1] + 1.4, 2.75), mat=emit_pavilion, parent=pav, uv=None)

    def add_dragon_boat(tag, bx, by, yaw, hull_mat, accent_mat):
        db = make_empty(tag, loc=(bx, by, 0.08), parent=root)
        db.rotation_euler = (0.0, 0.0, yaw)
        stations = (-11.0, -8.8, -5.0, 0.0, 5.0, 8.8, 11.0)
        widths = (0.18, 0.58, 0.92, 1.05, 0.92, 0.58, 0.18)
        keel_z = (0.65, 0.08, -0.18, -0.24, -0.18, 0.08, 0.72)
        gun_z = (1.12, 0.68, 0.56, 0.54, 0.56, 0.68, 1.24)
        rings = []
        for sx, hw, kz, gz in zip(stations, widths, keel_z, gun_z):
            rings.append([
                (sx, 0.0, kz), (sx, hw * 0.85, (kz + gz) * 0.5),
                (sx, hw, gz), (sx, -hw, gz), (sx, -hw * 0.85, (kz + gz) * 0.5),
            ])
        add_loft(f"{tag}_Hull", rings, mat=hull_mat, smooth=True, parent=db, uv=None)
        add_box(f"{tag}_DeckFloor", (16.5, 1.25, 0.12), loc=(0.0, 0.0, 0.22), mat=teak, parent=db, uv=None)
        for tx in range(-6, 7, 2):
            add_box(f"{tag}_Seat_{tx}", (0.32, 1.65, 0.12), loc=(float(tx), 0.0, 0.45), mat=teak, parent=db, uv=None)
            for sd in (-1, 1):
                add_cyl(f"{tag}_Paddle_{tx}_{sd}", 0.035, 1.85, segments=6,
                        loc=(float(tx), sd * 1.15, 0.42), rot=(sd * 0.55, 0.15, 0.0), mat=accent_mat, parent=db, uv=None)
        neck_pts = [(10.4, 0.0, 0.95), (11.5, 0.0, 1.65), (12.1, 0.0, 2.35), (12.7, 0.0, 2.52)]
        add_tube(f"{tag}_DragonNeck", neck_pts, 0.34, segments=8, mat=hull_mat, parent=db)
        add_sphere(f"{tag}_DragonHead", 0.52, u_segs=10, v_segs=8, loc=(12.85, 0.0, 2.55), scale=(1.35, 0.85, 0.88), mat=gold_finial, parent=db, uv=None)
        for sd in (-1, 1):
            add_cyl(f"{tag}_Horn_{sd}", 0.06, 0.95, segments=6, loc=(12.45, sd * 0.26, 3.15), rot=(sd * 0.35, -0.35, 0.0), mat=gold_finial, parent=db, uv=None)
            add_sphere(f"{tag}_Eye_{sd}", 0.11, u_segs=6, v_segs=5, loc=(12.95, sd * 0.36, 2.75), mat=emit_lantern, parent=db, uv=None)
        tail_pts = [(-10.4, 0.0, 0.92), (-11.6, 0.0, 1.75), (-12.3, 0.0, 2.65), (-11.9, 0.0, 3.25)]
        add_tube(f"{tag}_DragonTail", tail_pts, 0.24, segments=8, mat=gold_finial, parent=db)
        add_cyl(f"{tag}_WarDrum", 0.52, 0.72, segments=12, loc=(6.6, 0.0, 1.05), mat=hull_mat, parent=db, uv=None)
        add_cyl(f"{tag}_DrumHead", 0.50, 0.78, segments=12, loc=(6.6, 0.0, 1.05), mat=drum_cream, parent=db, uv=None)
        add_cyl(f"{tag}_FlagPole", 0.04, 3.2, segments=6, loc=(-6.5, 0.0, 2.05), mat=teak, parent=db, uv=None)
        add_box(f"{tag}_Pennant", (1.6, 0.06, 0.78), loc=(-7.3, 0.0, 3.15), mat=accent_mat, parent=db, uv=None)

    add_dragon_boat("DragonBoat_Crimson", -14.0, -14.0, math.radians(-8), boat_red, boat_gold)
    add_dragon_boat("DragonBoat_Gold", 6.0, -23.5, math.radians(-5), boat_gold, boat_red)
    add_dragon_boat("DragonBoat_Azure", -6.0, -33.0, math.radians(-10), boat_azure, boat_gold)

    info = export_glb(os.path.join(OUT_DIR, "jimei_dragon_boat.glb"))
    info.update({
        "id": "jimei_dragon_boat",
        "name": "集美龙舟池水榭与龙舟",
        "x": -520.0,
        "z": -5248.0,
        "yOffset": 0.0,
        "groundMode": "terrain",
        "rotY": 0.0,
        "visRadius": 14000,
        "replaceZones": [],
        "source": "实测 OSM 集美龙舟池内陆水体(lc=8, y=5.45m)真实范围 + 嘉庚建筑重檐意象 + Blender 5.1 程序化建模",
    })
    return info


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    from build_landmarks_ext import BATCH5_BUILDERS
    try:
        from build_landmarks_ext import BATCH6_BUILDERS
    except ImportError:
        BATCH6_BUILDERS = []

    builders = [
        build_twin_towers,
        build_bagua_building,
        build_nanputuo_hall,
        build_nanxun_building,
        build_sunlight_rock,
        build_hulishan_fort,
        build_coastal_pavilion,
        build_xiamen_tower_green,
        build_haicang_bridge,
        build_xiamen_convention,
        build_xmu_jiageng,
        build_xiangan_t1_roof,
        build_jimei_bridge,
        build_xinglin_bridge,
        build_xiangan_bridge,
        build_zhongshan_arcade,
        build_wuyuan_marina,
        build_yanwu_deck,
        build_shapowei_dock,
        build_zengcuoan_gate,
        build_xiamen_bridge,
        build_jimei_dragon_boat,
        *BATCH5_BUILDERS,
        *BATCH6_BUILDERS,
    ]
    only = None
    if "--only" in sys.argv:
        idx = sys.argv.index("--only")
        if idx + 1 < len(sys.argv):
            only = set(sys.argv[idx + 1].split(","))

    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    existing = {}
    if only and os.path.exists(manifest_path):
        with open(manifest_path, "r", encoding="utf-8") as f:
            for m in json.load(f).get("models", []):
                existing[m["id"]] = m

    manifest = {"generator": "Blender 5.1.1 (tools/buildings/build_landmarks.py)", "models": []}
    for fn in builders:
        fn_id = fn.__name__.replace("build_", "")
        if only and fn_id not in only and fn_id in existing:
            manifest["models"].append(existing[fn_id])
        else:
            manifest["models"].append(fn())

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    total_kb = sum(m["bytes"] for m in manifest["models"]) / 1024.0
    total_tris = sum(m["tris"] for m in manifest["models"])
    print(f"DONE landmarks: {len(manifest['models'])} models, {total_tris} tris, {total_kb:.1f} KB -> {OUT_DIR}")


if __name__ == "__main__":
    main()
