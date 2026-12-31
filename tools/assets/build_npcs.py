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
optimized for GPU InstancedMesh rendering with distinct multi-part silhouettes.
"""

import bpy
import numpy as np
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


def _portrait(root, hair, width):
    """Reduce the packed commuter mesh and bake its albedo into vertex colours for instancing."""
    with bpy.data.libraries.load(os.path.join(SCRIPT_DIR, "commuter.blend")) as (_, target):
        target.objects = ["Face", "Iris"]
    for obj in target.objects:
        bpy.context.collection.objects.link(obj)
        obj.parent = root
        obj.scale.x = width
        if obj.name == "Face":
            face = obj
            bpy.context.view_layer.objects.active = obj
            # Keep the openings around eyes and lips when simplifying the cheeks and neck.
            features = obj.vertex_groups.new(name="Expression")
            features.add([v.index for v in obj.data.vertices if v.co.y < -.075 and
                          (1.58 < v.co.z < 1.612 or 1.504 < v.co.z < 1.526)], .12, "REPLACE")
            reduce = obj.modifiers.new("Street distance", "DECIMATE")
            reduce.ratio = .116
            reduce.vertex_group = features.name
            reduce.invert_vertex_group = True
            reduce.vertex_group_factor = .6
            bpy.ops.object.modifier_apply(modifier=reduce.name)
        mesh = obj.data
        image = next(n.image for n in mesh.materials[0].node_tree.nodes if n.type == "TEX_IMAGE")
        w, h = image.size
        pixels = np.empty(w*h*4, dtype=np.float32)
        image.pixels.foreach_get(pixels)
        pixels = pixels.reshape(h,w,4)
        colors = mesh.color_attributes.new(name="Tint", type="BYTE_COLOR", domain="CORNER")
        for i, loop in enumerate(mesh.uv_layers.active.data):
            u,v = loop.uv
            rgb = pixels[int(v*h) % h, int(u*w) % w, :3]
            # The packed byte images expose sRGB values. GLTF exports COLOR_0 in linear space.
            colors.data[i].color_srgb = (*rgb, 1)
        mesh.uv_layers.remove(mesh.uv_layers.active)
        material = make_mat("Portrait", 0xffffff, roughness=.68)
        tree = material.node_tree
        if not tree.nodes.get("Tint"):
            tint = tree.nodes.new("ShaderNodeVertexColor")
            tint.name = tint.layer_name = "Tint"
            tree.links.new(tint.outputs["Color"], tree.nodes["Principled BSDF"].inputs["Base Color"])
        mesh.materials[0] = material

    # A closed crown fits the simplified skull even without alpha-mapped hair cards.
    rings = []
    for z, rx, ry, drop, sweep in [(1.648,.084,.105,.131,0), (1.670,.087,.111,.089,.003),
                                    (1.705,.078,.098,.045,.008), (1.73,.054,.068,.015,.013),
                                    (1.739,.02,.025,0,.017)]:
        ring = []
        for i in range(20):
            a = math.tau * i / 20
            front = max(0, -math.sin(a))
            temple = abs(math.cos(a))**6
            sideburn = .036 * temple * drop / .131
            hairline = z - drop * max(0, math.sin(a)) - sideburn
            hairline += front * (.006 * math.cos(3*a) - .004 * math.cos(5*a))
            ring.append((width * (rx * math.cos(a) - sweep), .007 + ry * math.sin(a), hairline))
        rings.append(ring)
    rings.insert(0, [(x*.77, y*.77, z+.009) for x,y,z in rings[0]])
    add_loft("Hair", rings, mat=hair, parent=root, uv=None)

    for side in (-1, 1):
        brow = []
        for x, z in [(.013, 1.613), (.027, 1.616), (.041, 1.618), (.055, 1.614)]:
            hit, point, _, _ = face.ray_cast((side*x, -.22, z), (0, 1, 0))
            if hit:
                brow.append((width * point.x, point.y - .001, z))
        if len(brow) > 1:
            add_tube("Brow", brow, .0028, segments=5, mat=hair, parent=root)



def _build_base_human(name, skin_hex, hair_hex, top_hex, pants_hex, shoe_hex, shorts=False, stride=0.14):
    reset_scene()
    skin = make_mat(f"{name}_skin", skin_hex, roughness=.58)
    hair = make_mat(f"{name}_hair", hair_hex, roughness=.65)
    top = make_mat(f"{name}_top", top_hex, roughness=.62)
    pants = make_mat(f"{name}_pants", pants_hex, roughness=.70)
    shoe = make_mat(f"{name}_shoe", shoe_hex, roughness=.45)
    sole = make_mat("Sole", 0x26262a, roughness=.86)
    root = make_empty(name)
    _portrait(root, hair, .93 + stride*.7)

    def garment(label, sections, mat, x=0, segments=8):
        rings = [_oval(w,d,z,segments,y) for z,w,d,y in sections]
        return add_loft(label, rings, mat=mat, loc=(x,0,0), parent=root, uv=None)

    garment("Jacket", [(.813,.18,.123,.007),(.87,.181,.127,.008),(.94,.168,.109,.008),
            (1.005,.171,.114,.005),(1.04,.161,.109,0),(1.26,.193,.127,-.004),
            (1.352,.212,.107,0),(1.407,.178,.091,0),(1.45,.079,.082,.008)], top, segments=12)
    garment("Collar", [(1.402,.093,.091,0),(1.467,.074,.071,.007)], top, segments=10)
    garment("Waist", [(.75,.143,.101,0),(.79,.165,.126,.016),(.88,.16,.113,0)], pants)
    for side in (-1, 1):
        swing = -side * stride
        arm_x = .197*side
        sleeve = [(1.095,.053,.058,swing*.45),(1.161,.062,.074,swing*.38),
                  (1.325,.065,.077,0),(1.377,.052,.062,0),(1.397,.023,.031,0)]
        wrist = [(.884,.039,.046,swing-.038),(.99,.047,.055,swing*.60),
                 (1.065,.051,.06,swing*.51),(1.125,.049,.055,swing*.43)]
        garment("Sleeve", sleeve, top, arm_x)
        garment("Forearm", wrist, skin if shorts else top, arm_x)
        garment("Hand", [(.774,.017,.026,swing-.057),(.826,.029,.045,swing-.045),
                (.86,.026,.047,swing-.038),(.896,.024,.029,swing-.037)], skin, arm_x, 6)

        leg_x = .089*side
        ankle = -swing
        knee = ankle*.54-.029
        garment("Thigh", [(.45,.066,.075,knee),(.52,.071,.083,knee),
                (.698,.081,.098,ankle*.2),(.815,.082,.108,.008)], pants, leg_x)
        garment("Calf", [(.07,.043,.049,ankle),(.136,.046,.052,ankle),
                (.294,.058,.071,ankle*.8),(.41,.055,.055,knee),(.485,.062,.064,knee)],
                skin if shorts else pants, leg_x)
        garment("Sole", [(0,.05,.126,ankle-.045),(.026,.057,.133,ankle-.045)], sole, leg_x, 10)
        garment("Shoe", [(.023,.057,.132,ankle-.045),(.06,.055,.126,ankle-.047),
                (.091,.052,.084,ankle-.007),(.117,.044,.057,ankle+.003)], shoe, leg_x, 10)
    return root


def build_npc_casual():
    """滨海游客 / 休闲行人：宽檐草帽、墨镜、珊瑚橙夏威夷衬衫、卡其短裤与斜挎帆布包"""
    root = _build_base_human(
        "NpcCasual",
        skin_hex=0xe5b78e,
        hair_hex=0x2a1f18,
        top_hex=0x9c4a39,    # California coastal coral shirt
        pants_hex=0xd4be96,  # Khaki beach shorts
        shoe_hex=0xf5f6f8,   # Crisp white sneakers
        shorts=True,
        stride=0.13,
    )
    straw = make_mat("casual_straw", 0xe8d094, roughness=0.72)
    hat_band = make_mat("casual_band", 0x47382e, roughness=0.55)
    shades = make_mat("casual_shades", 0x142636, roughness=0.08, metallic=0.55)
    tote = make_mat("casual_tote", 0xf2ead8, roughness=0.68)
    stripe = make_mat("casual_stripe", 0xd2bc99, roughness=0.55)

    brim = []
    for radius, z in [(.084,1.669),(.155,1.668),(.165,1.662),(.165,1.654),(.092,1.659)]:
        brim.append([(x,y,height-.009*math.cos(2*math.pi*i/8)) for i,(x,y,height) in
                     enumerate(_oval(radius,radius+.022,z,16))])
    add_loft("HatBrim", brim, mat=straw, parent=root, uv=None)
    add_loft("HatCrown", [_oval(w,w+.021,z,14) for w,z in [(.096,1.659),(.092,1.735),
             (.074,1.754),(.061,1.752)]], mat=straw, parent=root, uv=None)
    add_loft("Ribbon", [_oval(.097,.118,z,14) for z in (1.674,1.699)], mat=hat_band, parent=root, uv=None)
    for side in (-1,1):
        add_sphere("Lens", .031, u_segs=8, v_segs=4, scale=(1.07,.28,.75),
                   loc=(side*.038,-.104,1.599), mat=shades, parent=root, uv=None)
        add_tube("Temple", [(side*.062,-.104,1.606),(side*.082,.002,1.60)],
                 .004, segments=4, mat=shades, parent=root)
    add_box("Bridge", (.026,.01,.007), loc=(0,-.11,1.605), mat=shades, parent=root, uv=None)
    add_loft("Stripe", [_oval(w,d,z,12,-.005) for w,d,z in [(.181,.122,1.155),(.189,.128,1.208)]],
             mat=stripe, parent=root, cap_top=False, cap_bottom=False, uv=None)
    add_tube("ToteStrap", [(-.115,0,1.449),(-.106,-.09,1.38),(-.058,-.13,1.258),
             (.037,-.119,1.119),(.145,-.09,.974),(.166,.069,.903),(.04,.115,1.12),(-.074,.116,1.32),
             (-.115,0,1.449)], .011, segments=5, mat=hat_band, parent=root)
    add_box("ToteBag", (.09,.24,.26), loc=(.189,.096,.84), mat=tote, bevel=.027, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "npc_casual.glb"))
    info.update({"id": "npc_casual", "name": "滨海游客与休闲市民", "kinds": ["tourist", "beach", "jogger"]})
    return info


def build_npc_commuter():
    """地铁上班族 / 商务白领：深蓝西装外套、白衬衫领带、深灰西裤与手提公文包/双肩包"""
    root = _build_base_human(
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

    lapel = make_mat("comm_lapel", 0x1d314b, roughness=.49)
    # Cross sections follow the shirt and jacket instead of a rectangular patch.
    def fold(label, sections, mat):
        rings = [[(x - w, y, z), (x, y - .006, z), (x + w, y, z),
                  (x + w, y + .008, z), (x - w, y + .008, z)] for x,y,z,w in sections]
        add_loft(label, rings, mat=mat, parent=root, uv=None)

    fold("DressShirt", [(0,-.127,1.16,.009), (0,-.131,1.26,.044),
                        (0,-.109,1.352,.061), (0,-.079,1.438,.071)], shirt)
    fold("Tie", [(0,-.139,1.18,.007), (0,-.141,1.214,.019), (0,-.141,1.26,.016),
                 (0,-.118,1.352,.011), (0,-.101,1.395,.013)], tie)
    for side in (-1, 1):
        fold("Lapel", [(side*.006,-.124,1.088,.005), (side*.053,-.133,1.26,.021),
                       (side*.103,-.099,1.365,.041), (side*.088,-.091,1.385,.019),
                       (side*.104,-.086,1.401,.024), (side*.068,-.077,1.442,.014)], lapel)
        fold("CollarPoint", [(side*.031,-.121,1.362,.003), (side*.038,-.099,1.407,.026),
                             (side*.059,-.068,1.454,.014)], shirt)
    for z in (1.075, 1.013, .953):
        add_cyl("Button", .008, .007, segments=8, loc=(.006,-.114,z),
                rot=(math.pi/2,0,0), mat=lapel, parent=root, uv=None)
    # Slim urban commuter laptop backpack on back (+Y) + leather briefcase in right hand
    add_box("LaptopPack", (0.26, 0.11, 0.34), loc=(0.0, 0.155, 1.16), mat=pack, parent=root, uv=None)
    add_box("Briefcase", (0.08, 0.34, 0.26), loc=(0.212, -0.191, 0.675), bevel=.014, mat=briefcase, parent=root, uv=None)
    add_box("BriefcaseClasp", (0.09, 0.06, 0.03), loc=(0.221, -0.191, 0.78), mat=metal, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "npc_commuter.glb"))
    info.update({"id": "npc_commuter", "name": "地铁上班族与城市通勤者", "kinds": ["commuter", "student", "local", "traveller"]})
    return info


def build_npc_rider():
    """外卖骑手 / 快递员：安全头盔、亮黄反光工装夹克、高可视反光条与保温配送背包"""
    root = _build_base_human(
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
    add_loft("HelmetShell", [_oval(w,w+.023,z,14) for w,z in
             [(.107,1.604),(.113,1.665),(.087,1.735),(.033,1.768)]], mat=helmet, parent=root, uv=None)
    add_box("HelmetVisor", (.176,.072,.016), loc=(0,-.121,1.625), mat=visor, bevel=.007, parent=root, uv=None)
    add_loft("ShoulderYoke", [_oval(.215,.113,1.35,12),_oval(.18,.098,1.41,12)],
             mat=navy, parent=root, cap_top=False, cap_bottom=False, uv=None)
    add_loft("ReflectBand", [_oval(.178,.119,z,12) for z in (1.04,1.086)], mat=reflect, parent=root,
             cap_top=False, cap_bottom=False, uv=None)
    # Insulated thermal food/parcel backpack (+Y)
    add_box("ThermalPack", (0.34, 0.24, 0.38), loc=(0.0, 0.23, 1.15), mat=box_blue, parent=root, uv=None)
    add_box("PackReflect", (0.35, 0.02, 0.05), loc=(0.0, 0.355, 1.18), mat=reflect, parent=root, uv=None)

    info = export_glb(os.path.join(OUT_DIR, "npc_rider.glb"))
    info.update({"id": "npc_rider", "name": "外卖骑手与城市快递员", "kinds": ["rider", "courier"]})
    return info


def build_npc_staff():
    """机场 / 码头 / 地铁工作人员：大檐制服帽、天蓝制服衬衫、荧光安全马甲与手持对讲机"""
    root = _build_base_human(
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
    add_cyl("CapCrown", 0.109, 0.09, segments=14, loc=(0.0, 0.005, 1.71), mat=cap_navy, parent=root, uv=None)
    add_box("CapPeak", (0.16, 0.10, 0.016), loc=(0.0, -0.135, 1.668), rot=(-0.18, 0.0, 0.0), mat=cap_navy, parent=root, uv=None)
    add_sphere("CapEmblem", 0.020, u_segs=8, v_segs=6, loc=(0.0, -0.105, 1.705), mat=gold, parent=root, uv=None)
    # Neon-lime hi-vis ground-crew vest with silver reflective strips
    add_loft("SafetyVest", [_oval(w,d,z,12) for z,w,d in [(.91,.188,.143),
             (1.05,.18,.135),(1.28,.205,.148),(1.37,.209,.12)]], mat=vest, parent=root, uv=None)
    for z,w in [(1,.19),(1.18,.203)]:
        add_loft("VestReflect", [_oval(w,.151,h,12) for h in (z,z+.037)], mat=reflect,
                 cap_top=False, cap_bottom=False, parent=root, uv=None)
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
