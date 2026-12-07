r"""Build 4 multi-occupation PBR Crowd NPC GLB models in Blender 5.1 for XIALIFORNIA.

Run via:
  "E:\Steam\steamapps\common\Blender\blender.exe" --background --python tools\assets\build_npcs.py

Outputs:
  frontend/public/models/npcs/npc_casual.glb    (滨海游客 / 海边休闲 / 晨跑)
  frontend/public/models/npcs/npc_commuter.glb  (地铁上班族 / 商务白领 / 学生 / 市民)
  frontend/public/models/npcs/npc_rider.glb     (外卖骑手 / 快递员)
  frontend/public/models/npcs/npc_staff.glb     (机场 / 码头 / 地铁工作人员)
  frontend/public/models/npcs/manifest.json

All NPCs stand ~1.74 m tall with feet grounded at z = 0, facing Blender -Y (= Three.js +Z forward),
optimized for GPU InstancedMesh rendering (~600-900 tris each) with distinct multi-part silhouettes.
"""

import json
import math
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BLD_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "buildings"))
if BLD_DIR not in sys.path:
    sys.path.insert(0, BLD_DIR)

from bl_kit import (
    reset_scene,
    make_mat,
    make_empty,
    add_box,
    add_cyl,
    add_sphere,
    add_loft,
    add_tube,
    export_glb,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "frontend", "public", "models", "npcs")


def _oval(rx, ry, z, n=10, y_off=0.0):
    return [(rx * math.cos(2 * math.pi * k / n), y_off + ry * math.sin(2 * math.pi * k / n), z) for k in range(n)]


def _build_base_human(name, skin_hex, hair_hex, top_hex, pants_hex, shoe_hex, shorts=False, stride=0.14):
    """Build a crisp stylized ~1.74 m human base mesh facing Blender -Y (Three.js +Z)."""
    reset_scene()
    skin = make_mat(f"{name}_skin", skin_hex, roughness=0.58)
    hair = make_mat(f"{name}_hair", hair_hex, roughness=0.65)
    top = make_mat(f"{name}_top", top_hex, roughness=0.62)
    pants = make_mat(f"{name}_pants", pants_hex, roughness=0.70)
    shoe = make_mat(f"{name}_shoe", shoe_hex, roughness=0.45)
    belt = make_mat(f"{name}_belt", 0x1e2228, roughness=0.50)

    root = make_empty(name)

    # Torso loft (z = 0.84..1.42)
    torso_rings = [
        _oval(0.155, 0.100, 0.84),
        _oval(0.165, 0.108, 1.04),
        _oval(0.195, 0.118, 1.32),
        _oval(0.115, 0.085, 1.44),
    ]
    add_loft("Torso", torso_rings, mat=top, smooth=True, parent=root, uv=None)
    add_cyl("Belt", 0.162, 0.05, segments=12, loc=(0.0, 0.0, 0.86), mat=belt, parent=root, uv=None)
    add_box("Pelvis", (0.30, 0.19, 0.13), loc=(0.0, 0.0, 0.80), mat=pants, parent=root, uv=None)

    # Neck & head (z = 1.44..1.72)
    add_cyl("Neck", 0.054, 0.10, segments=10, loc=(0.0, 0.0, 1.47), mat=skin, parent=root, uv=None)
    add_sphere("Head", 0.122, u_segs=14, v_segs=10, loc=(0.0, -0.005, 1.595), scale=(0.94, 1.02, 1.08), mat=skin, parent=root, uv=None)
    add_sphere("Hair", 0.125, u_segs=12, v_segs=8, loc=(0.0, 0.018, 1.620), scale=(0.98, 0.96, 0.95), mat=hair, parent=root, uv=None)

    # Arms in subtle natural walking pose
    for sx, swing in ((-1, stride), (1, -stride)):
        sh = (sx * 0.225, 0.0, 1.35)
        el = (sx * 0.245, swing * 0.45, 1.08)
        ha = (sx * 0.235, swing * 0.95 - 0.03, 0.84)
        add_tube(f"UpperArm_{sx}", [sh, el], 0.052, segments=8, mat=top, parent=root)
        add_tube(f"ForeArm_{sx}", [el, ha], 0.044, segments=8, mat=skin if shorts else top, parent=root)
        add_sphere(f"Hand_{sx}", 0.044, u_segs=8, v_segs=6, loc=ha, mat=skin, parent=root, uv=None)

    # Legs in natural walking stride (grounded at z = 0)
    for sx, swing in ((-1, -stride), (1, stride)):
        hip = (sx * 0.102, 0.0, 0.78)
        knee = (sx * 0.102, swing * 0.55, 0.44)
        ankle = (sx * 0.102, swing * 0.95, 0.09)
        add_tube(f"Thigh_{sx}", [hip, knee], 0.072, segments=8, mat=pants, parent=root)
        add_tube(f"Shin_{sx}", [knee, ankle], 0.056, segments=8, mat=skin if shorts else pants, parent=root)
        add_box(f"Shoe_{sx}", (0.105, 0.24, 0.095), loc=(sx * 0.102, ankle[1] - 0.04, 0.048), mat=shoe, parent=root, uv=None)

    return root, {"skin": skin, "hair": hair, "top": top, "pants": pants, "shoe": shoe}


def build_npc_casual():
    """滨海游客 / 休闲行人：宽檐草帽、墨镜、珊瑚橙夏威夷衬衫、卡其短裤与斜挎帆布包"""
    root, _ = _build_base_human(
        "NpcCasual",
        skin_hex=0xe5b78e,
        hair_hex=0x2a1f18,
        top_hex=0xf0724a,    # California coastal coral shirt
        pants_hex=0xd4be96,  # Khaki beach shorts
        shoe_hex=0xf5f6f8,   # Crisp white sneakers
        shorts=True,
        stride=0.13,
    )
    straw = make_mat("casual_straw", 0xe8d094, roughness=0.72)
    hat_band = make_mat("casual_band", 0x1e6b8c, roughness=0.55)
    shades = make_mat("casual_shades", 0x142636, roughness=0.08, metallic=0.55)
    tote = make_mat("casual_tote", 0xf2ead8, roughness=0.68)
    stripe = make_mat("casual_stripe", 0x24a8a2, roughness=0.55)

    # Wide-brim California sunhat
    add_cyl("HatBrim", 0.23, 0.018, segments=16, loc=(0.0, 0.0, 1.67), mat=straw, parent=root, uv=None)
    add_cyl("HatCrown", 0.128, 0.095, segments=14, loc=(0.0, 0.0, 1.72), mat=straw, parent=root, uv=None)
    add_cyl("HatRibbon", 0.132, 0.025, segments=14, loc=(0.0, 0.0, 1.685), mat=hat_band, parent=root, uv=None)
    # Sunglasses facing -Y
    add_box("Shades", (0.16, 0.03, 0.042), loc=(0.0, -0.122, 1.605), mat=shades, parent=root, uv=None)
    # Tropical teal chest stripe & crossbody canvas tote bag
    add_box("ShirtStripe", (0.34, 0.22, 0.075), loc=(0.0, 0.0, 1.18), mat=stripe, parent=root, uv=None)
    add_tube("ToteStrap", [(-0.14, -0.09, 1.38), (0.18, -0.06, 0.92), (0.17, 0.09, 0.92), (-0.13, 0.09, 1.38)],
             0.014, segments=6, mat=hat_band, parent=root)
    add_box("ToteBag", (0.09, 0.24, 0.26), loc=(0.22, 0.02, 0.84), mat=tote, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "npc_casual.glb"))
    info.update({"id": "npc_casual", "name": "滨海游客与休闲市民", "kinds": ["tourist", "beach", "jogger"]})
    return info


def build_npc_commuter():
    """地铁上班族 / 商务白领：深蓝西装外套、白衬衫领带、深灰西裤与手提公文包/双肩包"""
    root, _ = _build_base_human(
        "NpcCommuter",
        skin_hex=0xe8be98,
        hair_hex=0x1e1b18,
        top_hex=0x283e5c,    # Tailored navy commuter blazer
        pants_hex=0x242933,  # Charcoal trousers
        shoe_hex=0x1b1918,   # Dark leather shoes
        shorts=False,
        stride=0.16,
    )
    shirt = make_mat("comm_shirt", 0xf7f8fa, roughness=0.60)
    tie = make_mat("comm_tie", 0xb83232, roughness=0.50)
    briefcase = make_mat("comm_briefcase", 0x3b2a20, roughness=0.42)
    pack = make_mat("comm_pack", 0x343c47, roughness=0.62)
    metal = make_mat("comm_metal", 0xcfd6de, roughness=0.25, metallic=0.8)

    # Crisp white dress shirt front + crimson tie
    add_box("DressShirt", (0.11, 0.04, 0.42), loc=(0.0, -0.102, 1.20), mat=shirt, parent=root, uv=None)
    add_box("Tie", (0.032, 0.02, 0.34), loc=(0.0, -0.122, 1.18), mat=tie, parent=root, uv=None)
    # Slim urban commuter laptop backpack on back (+Y) + leather briefcase in right hand
    add_box("LaptopPack", (0.26, 0.11, 0.34), loc=(0.0, 0.155, 1.16), mat=pack, parent=root, uv=None)
    add_box("Briefcase", (0.08, 0.34, 0.26), loc=(0.28, -0.14, 0.68), mat=briefcase, parent=root, uv=None)
    add_box("BriefcaseClasp", (0.09, 0.06, 0.03), loc=(0.28, -0.14, 0.78), mat=metal, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "npc_commuter.glb"))
    info.update({"id": "npc_commuter", "name": "地铁上班族与城市通勤者", "kinds": ["commuter", "student", "local", "traveller"]})
    return info


def build_npc_rider():
    """外卖骑手 / 快递员：安全头盔、亮黄反光工装夹克、高可视反光条与保温配送背包"""
    root, _ = _build_base_human(
        "NpcRider",
        skin_hex=0xe4b58c,
        hair_hex=0x221d18,
        top_hex=0xf7bf18,    # Signature bright delivery yellow jacket
        pants_hex=0x25303d,  # Dark utility riding pants
        shoe_hex=0x1e2228,   # Sturdy riding sneakers
        shorts=False,
        stride=0.15,
    )
    helmet = make_mat("rider_helmet", 0xf7bf18, roughness=0.22, metallic=0.15)
    visor = make_mat("rider_visor", 0x162430, roughness=0.08, metallic=0.55)
    reflect = make_mat("rider_reflect", 0xdce4ec, roughness=0.20, metallic=0.75)
    box_blue = make_mat("rider_pack_blue", 0x1968b3, roughness=0.45)
    navy = make_mat("rider_navy", 0x1c324a, roughness=0.60)

    # Safety helmet with dark shield visor
    add_sphere("HelmetShell", 0.148, u_segs=14, v_segs=10, loc=(0.0, 0.008, 1.635), scale=(1.02, 1.08, 0.92), mat=helmet, parent=root, uv=None)
    add_box("HelmetVisor", (0.18, 0.06, 0.068), loc=(0.0, -0.132, 1.615), mat=visor, parent=root, uv=None)
    # Navy shoulder yoke & reflective hi-vis chest/back stripes
    add_box("ShoulderYoke", (0.37, 0.22, 0.10), loc=(0.0, 0.0, 1.36), mat=navy, parent=root, uv=None)
    add_box("ReflectBand", (0.36, 0.23, 0.045), loc=(0.0, 0.0, 1.06), mat=reflect, parent=root, uv=None)
    # Insulated thermal food/parcel backpack (+Y)
    add_box("ThermalPack", (0.34, 0.24, 0.38), loc=(0.0, 0.23, 1.15), mat=box_blue, parent=root, uv=None)
    add_box("PackReflect", (0.35, 0.02, 0.05), loc=(0.0, 0.355, 1.18), mat=reflect, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "npc_rider.glb"))
    info.update({"id": "npc_rider", "name": "外卖骑手与城市快递员", "kinds": ["rider", "courier"]})
    return info


def build_npc_staff():
    """机场 / 码头 / 地铁工作人员：大檐制服帽、天蓝制服衬衫、荧光安全马甲与手持对讲机"""
    root, _ = _build_base_human(
        "NpcStaff",
        skin_hex=0xe6ba92,
        hair_hex=0x1f1c18,
        top_hex=0x5da4d8,    # Crisp aviation/transit sky-blue uniform shirt
        pants_hex=0x1b2b40,  # Deep navy uniform trousers
        shoe_hex=0x181a1e,   # Uniform shoes
        shorts=False,
        stride=0.11,
    )
    vest = make_mat("staff_vest", 0xb8eb1c, roughness=0.45)       # High-visibility neon lime safety vest
    reflect = make_mat("staff_reflect", 0xe6eef5, roughness=0.18, metallic=0.8)
    cap_navy = make_mat("staff_cap", 0x162b45, roughness=0.50)
    gold = make_mat("staff_badge", 0xf0c238, roughness=0.25, metallic=0.8)
    radio = make_mat("staff_radio", 0x1d2026, roughness=0.40)

    # Transit/aviation peaked uniform cap with gold emblem
    add_cyl("CapCrown", 0.132, 0.075, segments=14, loc=(0.0, 0.005, 1.70), mat=cap_navy, parent=root, uv=None)
    add_box("CapPeak", (0.16, 0.10, 0.016), loc=(0.0, -0.135, 1.668), rot=(-0.18, 0.0, 0.0), mat=cap_navy, parent=root, uv=None)
    add_sphere("CapEmblem", 0.020, u_segs=8, v_segs=6, loc=(0.0, -0.132, 1.705), mat=gold, parent=root, uv=None)
    # Neon-lime hi-vis ground-crew vest with silver reflective strips
    add_box("SafetyVest", (0.36, 0.225, 0.42), loc=(0.0, 0.0, 1.13), mat=vest, parent=root, uv=None)
    add_box("VestReflectLo", (0.37, 0.235, 0.042), loc=(0.0, 0.0, 1.00), mat=reflect, parent=root, uv=None)
    add_box("VestReflectHi", (0.37, 0.235, 0.042), loc=(0.0, 0.0, 1.18), mat=reflect, parent=root, uv=None)
    # Belt walkie-talkie radio with antenna
    add_box("RadioBody", (0.045, 0.065, 0.13), loc=(-0.19, -0.02, 0.90), mat=radio, parent=root, uv=None)
    add_cyl("RadioAntenna", 0.006, 0.14, segments=6, loc=(-0.19, -0.02, 1.02), mat=radio, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "npc_staff.glb"))
    info.update({"id": "npc_staff", "name": "机场与交通枢纽工作人员", "kinds": ["staff"]})
    return info


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    builders = [
        build_npc_casual,
        build_npc_commuter,
        build_npc_rider,
        build_npc_staff,
    ]
    manifest = {"generator": "Blender 5.1.1 (tools/assets/build_npcs.py)", "models": []}
    for fn in builders:
        manifest["models"].append(fn())
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    total_kb = sum(m["bytes"] for m in manifest["models"]) / 1024.0
    total_tris = sum(m["tris"] for m in manifest["models"])
    print(f"DONE npcs: {len(manifest['models'])} models, {total_tris} tris, {total_kb:.1f} KB -> {OUT_DIR}")


if __name__ == "__main__":
    main()
