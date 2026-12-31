"""Blender 5.1 procedural modeling helpers, NumPy PBR texture synthesizer, and GLB exporter for XIALIFORNIA.

Coordinate convention (for glTF export with export_yup=True):
  Blender +X  -> Three.js +X (East / Vehicle Left-Right)
  Blender +Z  -> Three.js +Y (Up; ground/tire contact at Z = 0)
  Blender -Y  -> Three.js +Z (South / Vehicle Forward +Z)
"""

import atexit
import math
import os
import shutil
import struct
import tempfile
import zlib
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

_TEX_TMP_DIR = tempfile.mkdtemp(prefix="xl_bl_tex_")
atexit.register(lambda: shutil.rmtree(_TEX_TMP_DIR, ignore_errors=True))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb_srgb(hex_val):
    return (
        ((hex_val >> 16) & 255) / 255.0,
        ((hex_val >> 8) & 255) / 255.0,
        (hex_val & 255) / 255.0,
    )


def hex_rgba(hex_val, alpha=1.0):
    r, g, b = hex_rgb_srgb(hex_val)
    return (_srgb_to_linear(r), _srgb_to_linear(g), _srgb_to_linear(b), alpha)


# ---------------------------------------------------------------------------
# NumPy Procedural PBR Texture Engine (packed directly into GLB as JPEG)
# ---------------------------------------------------------------------------

def _write_png_rgb(filepath, rgb01):
    """Encode HxWx3 float [0,1] array to 8-bit RGB PNG using stdlib zlib."""
    arr = np.flipud(np.clip(np.rint(rgb01 * 255.0), 0, 255).astype(np.uint8))
    h, w = arr.shape[:2]
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    with open(filepath, "wb") as f:
        f.write(png)


def _rgba_image(name, rgb01, colorspace="sRGB"):
    existing = bpy.data.images.get(name)
    if existing is not None:
        return existing
    safe = "".join(ch if ch.isalnum() or ch in ("_", "-") else "_" for ch in name)
    png_path = os.path.join(_TEX_TMP_DIR, f"{safe}.png")
    _write_png_rgb(png_path, rgb01)
    img = bpy.data.images.load(png_path, check_existing=False)
    img.name = name
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def _height_to_normal(height, strength=2.2):
    dx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    dy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return rgb.astype(np.float32)


def _hash2(ix, iy, seed=0):
    ix64 = np.asarray(ix, dtype=np.int64)
    iy64 = np.asarray(iy, dtype=np.int64)
    n = (ix64 * 374761393 + iy64 * 668265263 + int(seed) * 1442695041) & 0x7FFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0x7FFFFFFF
    n = (n ^ (n >> 16)) & 0x7FFFFFFF
    return (n / 2147483647.0).astype(np.float32)


def _value_noise(h, w, cells=16, seed=0):
    ys = np.linspace(0, cells, h, endpoint=False)
    xs = np.linspace(0, cells, w, endpoint=False)
    gx, gy = np.meshgrid(xs, ys)
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)
    fx = gx - ix
    fy = gy - iy
    u = fx * fx * (3.0 - 2.0 * fx)
    v = fy * fy * (3.0 - 2.0 * fy)
    ix1 = (ix + 1) % cells
    iy1 = (iy + 1) % cells
    ix0 = ix % cells
    iy0 = iy % cells
    a = _hash2(ix0, iy0, seed)
    b = _hash2(ix1, iy0, seed)
    c = _hash2(ix0, iy1, seed)
    d = _hash2(ix1, iy1, seed)
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v


def make_tex_mat(name, base_rgb, rough_gray=None, height_map=None, emit_rgb=None,
                 metallic=0.0, roughness=0.5, emit_strength=0.0, normal_strength=1.2,
                 double_sided=False):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    def add_tex(suffix, rgb_arr, colorspace):
        img = _rgba_image(f"tx_{name}_{suffix}", rgb_arr, colorspace)
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        return node

    t_base = add_tex("base", base_rgb, "sRGB")
    nt.links.new(t_base.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_gray is not None:
        r3 = np.repeat(np.clip(rough_gray, 0.04, 1.0)[..., None], 3, axis=-1)
        t_r = add_tex("rough", r3, "Non-Color")
        nt.links.new(t_r.outputs["Color"], bsdf.inputs["Roughness"])

    if height_map is not None:
        n_rgb = _height_to_normal(height_map, strength=normal_strength * 2.2)
        t_n = add_tex("norm", n_rgb, "Non-Color")
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = min(1.0, normal_strength * 0.65)
        nt.links.new(t_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if emit_rgb is not None and emit_strength > 0.0:
        t_e = add_tex("emit", emit_rgb, "sRGB")
        if "Emission Color" in bsdf.inputs:
            nt.links.new(t_e.outputs["Color"], bsdf.inputs["Emission Color"])
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emit_strength
    return mat


def mat_curtain_wall(name, glass_hex=0x2a668a, mullion_hex=0xc4d0d8, cols=8, rows=8,
                     lit_prob=0.40, emit_strength=1.55, seed=7, size=256):
    g_col = np.array(hex_rgb_srgb(glass_hex), dtype=np.float32)
    m_col = np.array(hex_rgb_srgb(mullion_hex), dtype=np.float32)
    y = np.linspace(0, rows, size, endpoint=False)
    x = np.linspace(0, cols, size, endpoint=False)
    gx, gy = np.meshgrid(x, y)
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)
    fx = gx - ix
    fy = gy - iy

    is_mullion = (fx < 0.08) | (fx > 0.94) | (fy < 0.14) | (fy > 0.94)
    is_spandrel = (fy >= 0.14) & (fy < 0.28)
    pane_rnd = _hash2(ix, iy, seed)
    floor_rnd = _hash2(np.zeros_like(ix), iy, seed + 19)

    base = np.zeros((size, size, 3), dtype=np.float32)
    grad = (0.86 + 0.26 * (1.0 - fy))[:, :, None]
    tint = (0.84 + 0.30 * pane_rnd)[:, :, None]
    base[:] = g_col[None, None, :] * grad * tint
    base[is_spandrel] = g_col * 0.56
    base[is_mullion] = m_col

    rough = np.full((size, size), 0.14, dtype=np.float32)
    rough[is_spandrel] = 0.24
    rough[is_mullion] = 0.38

    height = np.full((size, size), 0.25, dtype=np.float32)
    height[is_spandrel] = 0.45
    height[is_mullion] = 0.90

    lit_mask = (~is_mullion) & (~is_spandrel) & (pane_rnd < (lit_prob * (0.65 + 0.7 * floor_rnd)))
    warm_shift = _hash2(ix + 13, iy + 29, seed + 5)
    emit = np.zeros((size, size, 3), dtype=np.float32)
    emit_r = np.where(warm_shift > 0.22, 1.0, 0.80)
    emit_g = np.where(warm_shift > 0.22, 0.82 + 0.10 * warm_shift, 0.90)
    emit_b = np.where(warm_shift > 0.22, 0.52 + 0.14 * warm_shift, 1.0)
    interior_falloff = 0.65 + 0.35 * np.sin(np.clip((fy - 0.28) / 0.66, 0, 1) * math.pi)
    emit[:, :, 0] = np.where(lit_mask, emit_r * interior_falloff, 0.0)
    emit[:, :, 1] = np.where(lit_mask, emit_g * interior_falloff, 0.0)
    emit[:, :, 2] = np.where(lit_mask, emit_b * interior_falloff, 0.0)

    return make_tex_mat(
        name, base, rough_gray=rough, height_map=height, emit_rgb=emit,
        metallic=0.42, emit_strength=emit_strength, normal_strength=0.9,
    )


def mat_minnan_brick(name, brick_hex=0xa8412d, mortar_hex=0xd9d2c5, rows=12, cols=6, seed=11, size=256):
    b_col = np.array(hex_rgb_srgb(brick_hex), dtype=np.float32)
    m_col = np.array(hex_rgb_srgb(mortar_hex), dtype=np.float32)
    y = np.linspace(0, rows, size, endpoint=False)
    x = np.linspace(0, cols, size, endpoint=False)
    gx, gy = np.meshgrid(x, y)
    iy = np.floor(gy).astype(np.int32)
    gx_shift = gx + (iy % 2) * 0.5
    ix = np.floor(gx_shift).astype(np.int32)
    fx = gx_shift - ix
    fy = gy - iy

    mortar = (fx < 0.06) | (fy < 0.10)
    rnd = _hash2(ix, iy, seed)
    fine = _value_noise(size, size, 32, seed + 3)

    base = np.zeros((size, size, 3), dtype=np.float32)
    variation = (0.82 + 0.30 * rnd + 0.08 * (fine - 0.5))[:, :, None]
    base[:] = b_col[None, None, :] * variation
    base[mortar] = m_col * (0.92 + 0.12 * fine[mortar])[:, None]

    rough = np.where(mortar, 0.88, 0.72 + 0.10 * fine).astype(np.float32)
    height = np.where(mortar, 0.15, 0.78 + 0.16 * fine).astype(np.float32)
    return make_tex_mat(name, base, rough_gray=rough, height_map=height, metallic=0.0, normal_strength=1.4)


def mat_granite(name, stone_hex=0x9d968b, seam_hex=0x6f6a61, rows=6, cols=4, seed=23, size=256):
    s_col = np.array(hex_rgb_srgb(stone_hex), dtype=np.float32)
    j_col = np.array(hex_rgb_srgb(seam_hex), dtype=np.float32)
    y = np.linspace(0, rows, size, endpoint=False)
    x = np.linspace(0, cols, size, endpoint=False)
    gx, gy = np.meshgrid(x, y)
    iy = np.floor(gy).astype(np.int32)
    gx_s = gx + (iy % 2) * 0.5
    ix = np.floor(gx_s).astype(np.int32)
    fx = gx_s - ix
    fy = gy - iy

    seam = (fx < 0.04) | (fy < 0.06)
    blk = _hash2(ix, iy, seed)
    speck = _value_noise(size, size, 48, seed + 7)
    coarse = _value_noise(size, size, 12, seed + 13)

    base = np.zeros((size, size, 3), dtype=np.float32)
    base[:] = s_col[None, None, :] * (0.86 + 0.20 * blk + 0.14 * (speck - 0.5) + 0.08 * (coarse - 0.5))[:, :, None]
    base[seam] = j_col * (0.90 + 0.15 * speck[seam])[:, None]

    rough = np.where(seam, 0.92, 0.76 + 0.14 * speck).astype(np.float32)
    height = np.where(seam, 0.18, 0.72 + 0.22 * speck).astype(np.float32)
    return make_tex_mat(name, base, rough_gray=rough, height_map=height, metallic=0.02, normal_strength=1.35)


def mat_roof_tile(name, tile_hex=0x1e805a, groove_hex=0x124d36, cols=16, rows=12,
                  roughness=0.28, metallic=0.14, seed=31, size=256):
    t_col = np.array(hex_rgb_srgb(tile_hex), dtype=np.float32)
    g_col = np.array(hex_rgb_srgb(groove_hex), dtype=np.float32)
    y = np.linspace(0, rows, size, endpoint=False)
    x = np.linspace(0, cols, size, endpoint=False)
    gx, gy = np.meshgrid(x, y)
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)
    fx = gx - ix
    fy = gy - iy

    rib = np.sin(fx * math.pi)
    lap = fy < 0.12
    rnd = _hash2(ix, iy, seed)
    mix_f = np.clip(rib * 0.82 + 0.18, 0.0, 1.0)

    base = g_col[None, None, :] * (1.0 - mix_f[:, :, None]) + t_col[None, None, :] * mix_f[:, :, None]
    base *= (0.90 + 0.18 * rnd)[:, :, None]
    base[lap] *= 0.76

    rough = np.clip(roughness + (1.0 - rib) * 0.18 + lap * 0.15, 0.12, 0.85).astype(np.float32)
    height = np.clip(rib * 0.75 + (1.0 - fy) * 0.22 - lap * 0.25, 0.0, 1.0).astype(np.float32)
    return make_tex_mat(name, base, rough_gray=rough, height_map=height, metallic=metallic, normal_strength=1.5)


def mat_wood_deck(name, wood_hex=0x9d7047, groove_hex=0x4a321e, planks=10, seed=41, size=256):
    w_col = np.array(hex_rgb_srgb(wood_hex), dtype=np.float32)
    g_col = np.array(hex_rgb_srgb(groove_hex), dtype=np.float32)
    y = np.linspace(0, planks, size, endpoint=False)
    x = np.linspace(0, 2, size, endpoint=False)
    gx, gy = np.meshgrid(x, y)
    iy = np.floor(gy).astype(np.int32)
    ix = np.floor(gx + (iy % 2) * 0.5).astype(np.int32)
    fy = gy - iy
    fx = (gx + (iy % 2) * 0.5) - ix

    gap = (fy < 0.06) | (fx < 0.015)
    plank_rnd = _hash2(ix, iy, seed)
    grain = _value_noise(size, size, 24, seed + 5) * 0.6 + _value_noise(size, size, 64, seed + 9) * 0.4

    base = w_col[None, None, :] * (0.84 + 0.24 * plank_rnd + 0.14 * (grain - 0.5))[:, :, None]
    base[gap] = g_col
    rough = np.where(gap, 0.92, 0.62 + 0.18 * grain).astype(np.float32)
    height = np.where(gap, 0.12, 0.75 + 0.16 * grain).astype(np.float32)
    return make_tex_mat(name, base, rough_gray=rough, height_map=height, metallic=0.0, normal_strength=1.1)


def mat_metal_cladding(name, panel_hex=0xdbe2e8, seam_hex=0x8d9aa6, cols=6, rows=10,
                       metallic=0.52, roughness=0.30, seed=53, size=256):
    p_col = np.array(hex_rgb_srgb(panel_hex), dtype=np.float32)
    s_col = np.array(hex_rgb_srgb(seam_hex), dtype=np.float32)
    y = np.linspace(0, rows, size, endpoint=False)
    x = np.linspace(0, cols, size, endpoint=False)
    gx, gy = np.meshgrid(x, y)
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)
    fx = gx - ix
    fy = gy - iy

    seam = (fx < 0.045) | (fy < 0.045)
    rnd = _hash2(ix, iy, seed)
    brush = _value_noise(size, size, 32, seed + 11)

    base = p_col[None, None, :] * (0.93 + 0.11 * rnd + 0.04 * (brush - 0.5))[:, :, None]
    base[seam] = s_col
    rough = np.where(seam, 0.62, roughness + 0.08 * rnd).astype(np.float32)
    height = np.where(seam, 0.20, 0.80).astype(np.float32)
    return make_tex_mat(name, base, rough_gray=rough, height_map=height, metallic=metallic, normal_strength=0.85)


def mat_classic_facade(name, wall_hex=0xf2e8d4, win_hex=0x384b5c, cols=4, rows=4,
                       lit_prob=0.55, emit_strength=1.2, seed=67, size=256):
    w_col = np.array(hex_rgb_srgb(wall_hex), dtype=np.float32)
    g_col = np.array(hex_rgb_srgb(win_hex), dtype=np.float32)
    y = np.linspace(0, rows, size, endpoint=False)
    x = np.linspace(0, cols, size, endpoint=False)
    gx, gy = np.meshgrid(x, y)
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)
    fx = gx - ix
    fy = gy - iy

    in_win = (fx > 0.24) & (fx < 0.76) & (fy > 0.18) & (fy < 0.80)
    in_frame = ((fx > 0.20) & (fx < 0.80) & (fy > 0.14) & (fy < 0.84)) & (~in_win)
    muntin = in_win & ((np.abs(fx - 0.50) < 0.03) | (np.abs(fy - 0.50) < 0.03))
    plaster = _value_noise(size, size, 28, seed)
    rnd = _hash2(ix, iy, seed + 2)

    base = w_col[None, None, :] * (0.93 + 0.10 * (plaster - 0.5))[:, :, None]
    base[in_frame] = w_col * 0.82
    base[in_win] = g_col * (0.85 + 0.25 * rnd[in_win])[:, None]
    base[muntin] = w_col * 0.90

    rough = np.where(in_win & (~muntin), 0.18, 0.74).astype(np.float32)
    height = np.where(in_win & (~muntin), 0.20, np.where(in_frame, 0.88, 0.65)).astype(np.float32)

    lit = in_win & (~muntin) & (rnd < lit_prob)
    emit = np.zeros((size, size, 3), dtype=np.float32)
    emit[:, :, 0] = np.where(lit, 1.0, 0.0)
    emit[:, :, 1] = np.where(lit, 0.83, 0.0)
    emit[:, :, 2] = np.where(lit, 0.52, 0.0)

    return make_tex_mat(
        name, base, rough_gray=rough, height_map=height, emit_rgb=emit,
        metallic=0.05, emit_strength=emit_strength, normal_strength=1.1,
    )


def make_mat(name, color, roughness=0.55, metallic=0.0, emission=None, emission_strength=0.0,
             alpha=1.0, double_sided=False):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    rgba = hex_rgba(color, alpha) if isinstance(color, int) else color
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
    if emission is not None and emission_strength > 0.0:
        ec = hex_rgba(emission, 1.0) if isinstance(emission, int) else emission
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = ec
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def apply_box_uv(obj, scale_u=0.08, scale_v=None):
    if scale_v is None:
        scale_v = scale_u
    mesh = obj.data
    if not mesh or not mesh.polygons:
        return obj
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    verts = mesh.vertices
    for poly in mesh.polygons:
        nx, ny, nz = abs(poly.normal.x), abs(poly.normal.y), abs(poly.normal.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if nz >= nx and nz >= ny:
                u, v = co.x * scale_u, co.y * scale_v
            elif nx >= ny:
                u, v = co.y * scale_u, co.z * scale_v
            else:
                u, v = co.x * scale_u, co.z * scale_v
            uv_layer[li].uv = (u, v)
    return obj


def apply_cyl_uv(obj, u_tiles=4.0, v_scale=0.04, center=(0.0, 0.0)):
    mesh = obj.data
    if not mesh or not mesh.polygons:
        return obj
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    verts = mesh.vertices
    cx, cy = center
    for poly in mesh.polygons:
        angles = []
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            angles.append(math.atan2(co.y - cy, co.x - cx))
        if max(angles) - min(angles) > math.pi:
            angles = [a + 2.0 * math.pi if a < 0 else a for a in angles]
        for li, a in zip(poly.loop_indices, angles):
            co = verts[mesh.loops[li].vertex_index].co
            u = (a / (2.0 * math.pi)) * u_tiles
            v = co.z * v_scale
            uv_layer[li].uv = (u, v)
    return obj


def link_mesh(name, mesh, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False, parent=None,
              uv=None, uv_scale=0.08):
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    if uv == "box":
        if isinstance(uv_scale, (tuple, list)):
            apply_box_uv(obj, uv_scale[0], uv_scale[1])
        else:
            apply_box_uv(obj, uv_scale)
    elif uv == "cyl":
        if isinstance(uv_scale, (tuple, list)):
            apply_cyl_uv(obj, uv_scale[0], uv_scale[1])
        else:
            apply_cyl_uv(obj, 4.0, uv_scale)
    return obj


def make_empty(name, loc=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.location = loc
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def add_box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, bevel=0.0, bevel_segs=2,
            parent=None, uv="box", uv_scale=0.12):
    bm = bmesh.new()
    sx, sy, sz = size
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sy, sz, 1.0)))
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            offset_type="OFFSET",
            segments=bevel_segs,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_mesh(name, mesh, mat, loc, rot, smooth=(bevel > 0.0), parent=parent, uv=uv, uv_scale=uv_scale)


def add_cyl(name, radius, depth, segments=16, loc=(0, 0, 0), rot=(0, 0, 0), mat=None,
            r_top=None, cap=True, smooth=True, parent=None, uv="cyl", uv_scale=(3.0, 0.12)):
    bm = bmesh.new()
    r1 = radius
    r2 = radius if r_top is None else r_top
    bmesh.ops.create_cone(
        bm,
        cap_ends=cap,
        cap_tris=False,
        segments=segments,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_mesh(name, mesh, mat, loc, rot, smooth=smooth, parent=parent, uv=uv, uv_scale=uv_scale)


def add_sphere(name, radius, u_segs=16, v_segs=10, loc=(0, 0, 0), scale=(1, 1, 1),
               mat=None, smooth=True, parent=None, uv="cyl", uv_scale=(4.0, 0.12)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u_segs, v_segments=v_segs, radius=radius)
    if scale != (1, 1, 1):
        bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_mesh(name, mesh, mat, loc, (0, 0, 0), smooth=smooth, parent=parent, uv=uv, uv_scale=uv_scale)


def add_rock(name, radius, loc=(0, 0, 0), scale=(1.0, 1.0, 1.0), subdivisions=2,
             jagged=0.22, seed=1, mat=None, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    for v in bm.verts:
        p = v.co
        n1 = math.sin(p.x * 0.42 + seed * 1.7) * math.cos(p.y * 0.37 - seed * 0.9) * math.sin(p.z * 0.51 + seed * 2.3)
        n2 = math.cos(p.x * 0.95 - p.z * 0.85 + seed * 3.1) * 0.45
        factor = 1.0 + jagged * (n1 + n2)
        v.co = Vector((p.x * scale[0] * factor, p.y * scale[1] * factor, p.z * scale[2] * factor))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_mesh(name, mesh, mat, loc, (0, 0, 0), smooth=False, parent=parent, uv="box", uv_scale=0.07)


def add_loft(name, rings, mat=None, cap_bottom=True, cap_top=True, smooth=True,
             loc=(0, 0, 0), rot=(0, 0, 0), parent=None, uv="box", uv_scale=0.08):
    """Create a closed lofted mesh from a list of 3D vertex rings (all same length)."""
    bm = bmesh.new()
    bm_rings = []
    for ring in rings:
        bm_rings.append([bm.verts.new(Vector(p)) for p in ring])
    n_pts = len(bm_rings[0])
    for r_idx in range(len(bm_rings) - 1):
        r0 = bm_rings[r_idx]
        r1 = bm_rings[r_idx + 1]
        for i in range(n_pts):
            j = (i + 1) % n_pts
            try:
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            except ValueError:
                pass
    if cap_bottom and n_pts >= 3:
        try:
            bm.faces.new(list(reversed(bm_rings[0])))
        except ValueError:
            pass
    if cap_top and n_pts >= 3:
        try:
            bm.faces.new(bm_rings[-1])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_mesh(name, mesh, mat, loc, rot, smooth=smooth, parent=parent, uv=uv, uv_scale=uv_scale)


def add_prism(name, pts_2d, z0, z1, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False,
              parent=None, uv="box", uv_scale=0.08):
    r0 = [(x, y, z0) for x, y in pts_2d]
    r1 = [(x, y, z1) for x, y in pts_2d]
    return add_loft(name, [r0, r1], mat=mat, cap_bottom=True, cap_top=True, smooth=smooth,
                    loc=loc, rot=rot, parent=parent, uv=uv, uv_scale=uv_scale)


def add_surface_grid(name, grid_pts, mat=None, smooth=True, thickness=0.0, loc=(0, 0, 0),
                     rot=(0, 0, 0), parent=None, uv_scale=(0.04, 0.04)):
    bm = bmesh.new()
    nr = len(grid_pts)
    nc = len(grid_pts[0])
    verts = [[bm.verts.new(Vector(grid_pts[r][c])) for c in range(nc)] for r in range(nr)]
    for r in range(nr - 1):
        for c in range(nc - 1):
            try:
                bm.faces.new((verts[r][c], verts[r][c + 1], verts[r + 1][c + 1], verts[r + 1][c]))
            except ValueError:
                pass
    if thickness > 0.0:
        ret = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
        extruded_verts = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMVert)]
        for v in extruded_verts:
            v.co.z -= thickness
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_mesh(name, mesh, mat, loc, rot, smooth=smooth, parent=parent, uv="box", uv_scale=uv_scale)


def add_tube(name, points, radius, segments=10, mat=None, cap=True, smooth=True, parent=None):
    """Sweep a circular cross-section along a 3D polyline."""
    pts = [Vector(p) for p in points]
    rings = []
    for idx, p in enumerate(pts):
        if idx == 0:
            t = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = ((pts[idx + 1] - pts[idx]).normalized() + (pts[idx] - pts[idx - 1]).normalized()).normalized()
        if t.length < 1e-6:
            t = Vector((0, 0, 1))
        up = Vector((0, 0, 1)) if abs(t.z) < 0.92 else Vector((1, 0, 0))
        u = t.cross(up).normalized()
        v = t.cross(u).normalized()
        rad = radius[idx] if isinstance(radius, (list, tuple)) else radius
        ring = []
        for s in range(segments):
            ang = 2.0 * math.pi * s / segments
            ring.append(p + (u * math.cos(ang) + v * math.sin(ang)) * rad)
        rings.append(ring)
    return add_loft(name, rings, mat=mat, cap_bottom=cap, cap_top=cap, smooth=smooth, parent=parent, uv=None)


def add_wheel(name, radius, width, tire_mat, rim_mat, loc=(0, 0, 0), segs=22, spokes=5,
              caliper_mat=None, parent=None):
    """Build a realistic tire + alloy barrel + spokes + brake disc/caliper aligned with Blender X axle."""
    grp = make_empty(name, loc=loc, parent=parent)
    rot_x = (0.0, math.pi / 2.0, 0.0)
    hw = width * 0.5
    inner_r = radius * 0.62
    profile = [
        (-hw * 0.85, inner_r),
        (-hw, radius * 0.82),
        (-hw * 0.92, radius),
        (hw * 0.92, radius),
        (hw, radius * 0.82),
        (hw * 0.85, inner_r),
    ]
    rings = []
    for x_off, rad in profile:
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            ring.append((x_off, math.cos(a) * rad, math.sin(a) * rad))
        rings.append(ring)
    add_loft(name + "_tire", rings, mat=tire_mat, cap_bottom=False, cap_top=False, smooth=True, parent=grp, uv=None)
    disc_mat = make_mat("brake_disc_dark", 0x3b4048, roughness=0.42, metallic=0.85)
    add_cyl(name + "_disc", inner_r * 0.82, width * 0.35, segments=segs, rot=rot_x, mat=disc_mat, smooth=True, parent=grp, uv=None)
    add_cyl(name + "_hub", inner_r * 0.28, width * 0.86, segments=14, rot=rot_x, mat=rim_mat, smooth=True, parent=grp, uv=None)
    add_cyl(name + "_lip", inner_r * 0.99, width * 0.78, segments=segs, rot=rot_x, mat=rim_mat, cap=False, smooth=True, parent=grp, uv=None)
    for k in range(spokes):
        a = 2.0 * math.pi * k / spokes
        sy = math.cos(a) * inner_r * 0.48
        sz = math.sin(a) * inner_r * 0.48
        add_box(f"{name}_sp{k}", (width * 0.80, inner_r * 0.86, inner_r * 0.14),
                loc=(0, sy, sz), rot=(a, 0, 0), mat=rim_mat, parent=grp, uv=None)
    if caliper_mat is not None:
        add_box(name + "_cal", (width * 0.52, inner_r * 0.34, inner_r * 0.48),
                loc=(0, inner_r * 0.48, inner_r * 0.12), mat=caliper_mat, bevel=0.01, parent=grp, uv=None)
    return grp


def add_minnan_roof(name, width_x, depth_y, z_base, height, eave_overhang=2.2, ridge_ratio=0.58,
                    swallowtail=1.4, roof_mat=None, ridge_mat=None, loc=(0, 0, 0), rot=(0, 0, 0), parent=None):
    """Curved Minnan hip-and-gable (歇山燕尾脊) roof with upturned corner eaves and curved ridge."""
    grp = make_empty(name, loc=loc, parent=parent)
    grp.rotation_euler = rot
    hx = width_x * 0.5 + eave_overhang
    hy = depth_y * 0.5 + eave_overhang
    rx = width_x * 0.5 * ridge_ratio

    rings = []
    n_steps = 6
    for st in range(n_steps):
        t = st / (n_steps - 1)
        zc = z_base + height * (t ** 1.38)
        cx = hx * (1.0 - t) + rx * t
        cy = hy * (1.0 - t) + 0.22 * t
        upturn = (1.0 - t) ** 1.65 * (height * 0.24)
        ring = [
            (-cx, -cy, zc + upturn),
            (-cx * 0.5, -cy, zc + upturn * 0.20),
            (0.0, -cy, zc),
            (cx * 0.5, -cy, zc + upturn * 0.20),
            (cx, -cy, zc + upturn),
            (cx, 0.0, zc + upturn * 0.35),
            (cx, cy, zc + upturn),
            (cx * 0.5, cy, zc + upturn * 0.20),
            (0.0, cy, zc),
            (-cx * 0.5, cy, zc + upturn * 0.20),
            (-cx, cy, zc + upturn),
            (-cx, 0.0, zc + upturn * 0.35),
        ]
        rings.append(ring)
    add_loft(name + "_tiles", rings, mat=roof_mat, cap_bottom=True, cap_top=True, smooth=True,
             parent=grp, uv="box", uv_scale=(0.14, 0.14))

    eave_mat = make_mat("minnan_eave_trim", 0xc8a468, roughness=0.58)
    add_box(name + "_fascia", (hx * 1.92, hy * 1.92, max(0.28, height * 0.08)),
            loc=(0, 0, z_base - 0.12), mat=eave_mat, parent=grp, uv=None)

    ridge_pts = []
    segs = 11
    for i in range(segs):
        u = -1.0 + 2.0 * i / (segs - 1)
        x = u * (rx + swallowtail * 0.92)
        lift = (abs(u) ** 2.5) * swallowtail
        ridge_pts.append((x, 0.0, z_base + height + 0.25 + lift))
    add_tube(name + "_ridge", ridge_pts, radius=max(0.22, height * 0.07), segments=8, mat=ridge_mat or roof_mat, parent=grp)
    for sx in (-1, 1):
        for sy in (-1, 1):
            c_pts = [
                (sx * rx, 0.0, z_base + height + 0.15),
                (sx * (rx + hx) * 0.5, sy * hy * 0.52, z_base + height * 0.42),
                (sx * (hx + 0.35), sy * (hy + 0.35), z_base + height * 0.26),
                (sx * (hx + 0.65), sy * (hy + 0.65), z_base + height * 0.42),
            ]
            add_tube(f"{name}_hip_{sx}_{sy}", c_pts, radius=max(0.16, height * 0.045), segments=6, mat=ridge_mat or roof_mat, parent=grp)
    return grp


def scene_stats():
    verts = 0
    tris = 0
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and obj.data:
            verts += len(obj.data.vertices)
            for p in obj.data.polygons:
                tris += max(0, len(p.vertices) - 2)
    return verts, tris


def export_glb(filepath, *, export_extras=False):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    verts, tris = scene_stats()
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_extras=export_extras,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_image_format="JPEG",
        export_jpeg_quality=82,
    )
    size_bytes = os.path.getsize(filepath)
    print(f"[GLB] {os.path.basename(filepath)}: {verts} verts, {tris} tris, {size_bytes / 1024:.1f} KB")
    return {"file": os.path.basename(filepath), "verts": verts, "tris": tris, "bytes": size_bytes}
