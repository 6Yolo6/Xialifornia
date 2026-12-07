import json
import math
import pickle
import time

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely import STRtree, wkb
from shapely.geometry import LineString, Point, box
from shapely.ops import linemerge, polygonize, unary_union

from xl_common import (CACHE, CELL, E_MAX, E_MIN, FINE, FINE_H, FINE_W, GRID_H, GRID_W, HEIGHT_UNIT, N_MAX, N_MIN,
                       OUT, SEA_HIGH, TERRAIN_DIR, fwd, inv, sample_grid, write_pack)

LC = {"rural": 0, "urban": 1, "industrial": 2, "grass": 3, "forest": 4, "farm": 5, "sand": 6, "wetland": 7,
      "water": 8, "apron": 9, "earth": 10, "rock": 11, "pitch": 12, "scrub": 13, "pier": 14, "airfield": 15,
      "commercial": 16, "campus": 17, "seabed": 20, "seawall": 21}
ZONE_R, ZONE_C, ZONE_I, ZONE_EDU, ZONE_NO = 1, 2, 3, 5, 255

LC_COLOR = {
    0: (116, 128, 84), 1: (150, 146, 136), 2: (132, 132, 134), 3: (98, 138, 72), 4: (52, 92, 52),
    5: (136, 142, 82), 6: (226, 206, 160), 7: (104, 112, 84), 8: (52, 104, 124), 9: (158, 158, 156),
    10: (150, 124, 96), 11: (128, 120, 110), 12: (84, 142, 78), 13: (84, 110, 66), 14: (150, 148, 142),
    15: (118, 140, 86), 16: (160, 156, 150), 17: (140, 148, 124), 20: (150, 150, 122), 21: (126, 122, 114),
}


def project_geom(g):
    return shapely.transform(g, lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))


def classify_area(t):
    nat, lu, le, am, aero = t.get("natural"), t.get("landuse"), t.get("leisure"), t.get("amenity"), t.get("aeroway")
    ww, mm = t.get("waterway"), t.get("man_made")
    if nat == "water" or lu in ("reservoir", "basin") or ww in ("riverbank", "dock"):
        return "water", ZONE_NO, 90
    if mm in ("pier", "breakwater", "groyne", "quay"):
        return "pier", ZONE_NO, 85
    if aero in ("apron", "runway", "taxiway", "helipad"):
        return "apron", ZONE_NO, 80
    if le in ("pitch", "track"):
        return "pitch", ZONE_NO, 75
    if nat in ("beach", "sand", "shoal"):
        return "sand", ZONE_NO, 70
    if nat in ("bare_rock", "scree", "stone", "rock"):
        return "rock", ZONE_NO, 68
    if nat in ("wetland", "mud") or lu in ("aquaculture", "salt_pond"):
        return "wetland", ZONE_NO, 65
    if le in ("park", "garden", "golf_course", "playground") or lu in ("cemetery", "religious", "village_green"):
        return "grass", ZONE_NO, 60
    if nat in ("grassland",) or lu in ("grass", "meadow", "recreation_ground", "flowerbed"):
        return "grass", ZONE_NO, 55
    if nat in ("scrub", "heath", "shrubbery"):
        return "scrub", ZONE_NO, 52
    if nat == "wood" or lu == "forest":
        return "forest", ZONE_NO, 50
    if lu in ("farmland", "orchard", "farmyard", "plant_nursery", "vineyard", "greenhouse_horticulture"):
        return "farm", ZONE_NO, 45
    if lu in ("construction", "brownfield", "landfill", "quarry", "greenfield"):
        return "earth", ZONE_NO, 40
    if lu in ("education",) or am in ("university", "college", "school", "kindergarten"):
        return "campus", ZONE_EDU, 35
    if lu in ("commercial", "retail"):
        return "commercial", ZONE_C, 30
    if lu in ("industrial", "port", "harbour", "railway", "depot", "garages"):
        return "industrial", ZONE_I, 28
    if lu == "residential":
        return "urban", ZONE_R, 25
    if lu == "military":
        return "rural", ZONE_NO, 22
    if aero == "aerodrome":
        return "airfield", ZONE_NO, 20
    return None


def draw_geom(draw, g, value, res, hole_value=None):
    polys = list(g.geoms) if g.geom_type in ("MultiPolygon", "GeometryCollection") else [g]
    for p in polys:
        if p.geom_type != "Polygon" or p.is_empty:
            continue
        xs, ys = p.exterior.coords.xy
        px = (np.asarray(xs) - E_MIN) / res
        py = (N_MAX - np.asarray(ys)) / res
        draw.polygon(list(zip(px.tolist(), py.tolist())), fill=value)
        if hole_value is not None:
            for ring in p.interiors:
                xs, ys = ring.coords.xy
                px = (np.asarray(xs) - E_MIN) / res
                py = (N_MAX - np.asarray(ys)) / res
                draw.polygon(list(zip(px.tolist(), py.tolist())), fill=hole_value)


def build_land(raw):
    lines = []
    for rec in raw["coast"]:
        lon = np.array([p[1] for p in rec["pts"]])
        lat = np.array([p[2] for p in rec["pts"]])
        e, n = fwd(lon, lat)
        lines.append(LineString(np.column_stack([e, n])))
    merged = linemerge(lines)
    parts = list(merged.geoms) if merged.geom_type == "MultiLineString" else [merged]
    frame = box(E_MIN - 1500, N_MIN - 1500, E_MAX + 1500, N_MAX + 1500)
    clipped = []
    for p in parts:
        c = p.intersection(frame)
        if not c.is_empty:
            clipped.append(c)
    net = unary_union(clipped + [frame.boundary])
    polys = list(polygonize(net))
    tree = STRtree(polys)
    votes = np.zeros(len(polys))
    for line in parts:
        coords = np.asarray(line.coords)
        step = max(1, (len(coords) - 1) // 24)
        for k in range(0, len(coords) - 1, step):
            a, b = coords[k], coords[k + 1]
            d = b - a
            length = math.hypot(d[0], d[1])
            if length < 2:
                continue
            mid = (a + b) / 2
            nrm = np.array([-d[1], d[0]]) / length
            for sign in (1, -1):
                pt = Point(*(mid + nrm * sign * 1.0))
                for idx in tree.query(pt, predicate="intersects"):
                    votes[idx] += sign
    land = [polys[i] for i in range(len(polys)) if votes[i] > 0]
    undecided = [i for i in range(len(polys)) if votes[i] == 0]
    print("land polys", len(land), "sea", int((votes < 0).sum()), "undecided", len(undecided), "coast parts", len(parts))
    return unary_union(land)


def build_dem():
    meta = json.loads((TERRAIN_DIR / "dem_meta.json").read_text(encoding="utf-8"))
    mosaic = np.load(TERRAIN_DIR / "dem_mosaic.npy")
    e = E_MIN + np.arange(GRID_W) * CELL
    n = N_MAX - np.arange(GRID_H) * CELL
    ee, nn = np.meshgrid(e, n)
    lon, lat = inv(ee.ravel(), nn.ravel())
    z = meta["zoom"]
    scale = 2 ** z * 256
    px = (lon + 180.0) / 360.0 * scale - meta["tile_x0"] * 256 - 0.5
    py = (1.0 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2.0 * scale - meta["tile_y0"] * 256 - 0.5
    dem = ndimage.map_coordinates(mosaic, [py, px], order=1, mode="nearest").reshape(GRID_H, GRID_W)
    return dem.astype(np.float32)


def corner_average(fine):
    padded = np.pad(fine, 1, mode="edge")
    acc = padded[0:-1:2, 0:-1:2] + padded[1::2, 0:-1:2] + padded[0:-1:2, 1::2] + padded[1::2, 1::2]
    return (acc * 0.25)[:GRID_H, :GRID_W]


def road_density(raw):
    classes = {"residential", "living_street", "service", "tertiary", "secondary", "primary", "pedestrian", "unclassified"}
    res = 64.0
    w, h = int((E_MAX - E_MIN) / res), int((N_MAX - N_MIN) / res)
    acc = np.zeros((h, w), dtype=np.float32)
    for rec in raw["roads"]:
        hw = rec["tags"].get("highway")
        if hw not in classes:
            continue
        lon = np.array([p[1] for p in rec["pts"]])
        lat = np.array([p[2] for p in rec["pts"]])
        e, n = fwd(lon, lat)
        seg = np.hypot(np.diff(e), np.diff(n))
        total = seg.sum()
        if total < 1:
            continue
        cnt = max(2, int(total / 20))
        s = np.concatenate([[0], np.cumsum(seg)])
        t = np.linspace(0, total, cnt)
        xe, xn = np.interp(t, s, e), np.interp(t, s, n)
        ix = ((xe - E_MIN) / res).astype(int)
        iy = ((N_MAX - xn) / res).astype(int)
        ok = (ix >= 0) & (ix < w) & (iy >= 0) & (iy < h)
        weight = 0.5 if hw in ("service", "unclassified") else 1.0
        np.add.at(acc, (iy[ok], ix[ok]), weight * total / cnt)
    dens = ndimage.gaussian_filter(acc, 3.0)
    ref = np.percentile(dens[dens > 1], 97)
    return np.clip(dens / ref, 0, 1).astype(np.float32)


def main():
    t0 = time.time()
    raw = pickle.load(open(CACHE / "raw.pkl", "rb"))
    land = build_land(raw)
    print("land built", round(time.time() - t0, 1))

    areas = []
    for a in raw["areas"]:
        cls = classify_area(a["tags"])
        if cls is None:
            continue
        g = project_geom(wkb.loads(a["wkb"]))
        if g.is_empty or not g.is_valid:
            g = g.buffer(0)
        areas.append((cls, g, a))
    areas.sort(key=lambda x: (x[0][2], -x[1].area))
    print("classified areas", len(areas))

    dem = build_dem()
    dem_a = ndimage.gaussian_filter(dem, 2.2)
    dem_b = ndimage.gaussian_filter(dem, 1.0)
    wgt = np.clip((dem_a - 15.0) / 25.0, 0, 1)
    wgt = wgt * wgt * (3 - 2 * wgt)
    dem_s = dem_a * (1 - wgt) + dem_b * wgt

    force_land = []
    airports = []
    for cls, g, a in areas:
        t = a["tags"]
        if cls[0] == "pier":
            force_land.append(g.buffer(1.5))
        if t.get("aeroway") == "aerodrome" or (t.get("landuse") == "construction" and "机场" in (t.get("name") or "")):
            airports.append(g)
            force_land.append(g)
    aero_lines = []
    for rec in raw["aero_lines"]:
        kind = rec["tags"].get("aeroway")
        if kind not in ("runway", "taxiway", "taxilane"):
            continue
        lon = np.array([p[1] for p in rec["pts"]])
        lat = np.array([p[2] for p in rec["pts"]])
        e, n = fwd(lon, lat)
        ln = LineString(np.column_stack([e, n]))
        width = 60.0 if kind == "runway" else 26.0
        aero_lines.append((kind, ln.buffer(width / 2 + (60 if kind == "runway" else 14), cap_style="flat" if False else "round"), ln.buffer(width / 2, cap_style="flat")))
    airfield_zone = unary_union(airports + [b for k, b, s in aero_lines]) if (airports or aero_lines) else None
    if airfield_zone is not None:
        force_land.append(airfield_zone)

    img = Image.new("L", (FINE_W, FINE_H), 0)
    drw = ImageDraw.Draw(img)
    draw_geom(drw, land, 1, FINE, 0)
    for g in force_land:
        draw_geom(drw, g, 1, FINE)
    low_water, high_water = [], []
    for cls, g, a in areas:
        if cls[0] != "water" or g.area < 150:
            continue
        rp = g.representative_point()
        elev = float(sample_grid(dem_a, [rp.x], [rp.y], CELL)[0])
        (low_water if elev < 4.0 else high_water).append(g)
    for rec in raw["waterways"]:
        t = rec["tags"]
        if t.get("waterway") not in ("river", "canal") or t.get("tunnel"):
            continue
        lon = np.array([p[1] for p in rec["pts"]])
        lat = np.array([p[2] for p in rec["pts"]])
        e, n = fwd(lon, lat)
        try:
            width = float(str(t.get("width", "")).split()[0])
        except Exception:
            width = 14.0 if t["waterway"] == "river" else 8.0
        ln = LineString(np.column_stack([e, n]))
        mid = ln.interpolate(0.5, normalized=True)
        elev = float(sample_grid(dem_a, [mid.x], [mid.y], CELL)[0])
        (low_water if elev < 4.0 else high_water).append(ln.buffer(max(6.0, width) / 2))
    for g in low_water:
        draw_geom(drw, g, 0, FINE, 1)
    for g in force_land:
        if g.geom_type in ("Polygon", "MultiPolygon") and g.area < 4e5:
            draw_geom(drw, g, 1, FINE)
    land_mask = np.asarray(img, dtype=np.uint8) > 0
    del img, drw
    print("masks", len(low_water), len(high_water), round(time.time() - t0, 1))

    d_in = ndimage.distance_transform_edt(land_mask).astype(np.float32)
    d_out = ndimage.distance_transform_edt(~land_mask).astype(np.float32)
    sd_fine = (d_in - d_out) * FINE
    sd_fine -= np.sign(sd_fine) * FINE * 0.5
    del d_in, d_out
    print("sdf", round(time.time() - t0, 1))

    lc_img = Image.new("L", (FINE_W, FINE_H), 0)
    zone_img = Image.new("L", (FINE_W, FINE_H), 0)
    dl, dz = ImageDraw.Draw(lc_img), ImageDraw.Draw(zone_img)
    for cls, g, a in areas:
        name, zone, _ = cls
        if name == "water":
            continue
        if name == "rural" and zone == ZONE_NO:
            draw_geom(dz, g, zone, FINE)
            continue
        draw_geom(dl, g, LC[name], FINE)
        draw_geom(dz, g, zone, FINE)
    for kind, buf, strip in aero_lines:
        draw_geom(dl, buf, LC["airfield"], FINE)
        draw_geom(dz, buf, ZONE_NO, FINE)
    from airport_layout import layout as airport_layout
    from shapely.geometry import Polygon as _Poly
    apt = airport_layout(raw)
    draw_geom(dl, _Poly(apt["concept"]["apron"]), LC["apron"], FINE)
    draw_geom(dl, _Poly(apt["concept"]["landside"]), LC["commercial"], FINE)
    draw_geom(dl, _Poly(apt["concept"]["cargo_pad"]), LC["apron"], FINE)
    for key in ("apron", "landside", "cargo_pad"):
        draw_geom(dz, _Poly(apt["concept"][key]), ZONE_NO, FINE)
    for kind, buf, strip in aero_lines:
        draw_geom(dl, strip, LC["apron"], FINE)
    for g in high_water:
        draw_geom(dl, g, LC["water"], FINE)
        draw_geom(dz, g, ZONE_NO, FINE)
    lc = np.asarray(lc_img, dtype=np.uint8).copy()
    zone = np.asarray(zone_img, dtype=np.uint8).copy()
    del lc_img, zone_img

    density = road_density(raw)
    dens_fine = ndimage.zoom(density, 4, order=1)[:FINE_H, :FINE_W]
    dem_fine = ndimage.zoom(dem_s, 2, order=1)[:FINE_H, :FINE_W]
    gy, gx = np.gradient(dem_s, CELL)
    slope = np.hypot(gx, gy)
    slope_fine = ndimage.zoom(slope, 2, order=1)[:FINE_H, :FINE_W]
    unset = lc == 0
    lc[unset & ((dem_fine > 70) | (slope_fine > 0.2))] = LC["forest"]
    lc[unset & (lc == 0) & (dens_fine > 0.22)] = LC["urban"]
    seawall = (sd_fine > 0) & (sd_fine < 14) & (lc != LC["sand"]) & (lc != LC["wetland"]) & (lc != LC["pier"]) & (dem_fine < 12)
    lc[seawall] = LC["seawall"]
    lc[sd_fine <= 0] = LC["seabed"]
    zone[sd_fine < 8] = ZONE_NO
    zone[slope_fine > 0.3] = ZONE_NO

    sdv = corner_average(sd_fine)
    lc_grid = np.pad(lc, 1, mode="edge")[0:-1:2, 0:-1:2][:GRID_H, :GRID_W]
    beach = ndimage.gaussian_filter(np.isin(lc, (LC["sand"], LC["wetland"])).astype(np.float32), 2.0)
    beach_v = np.clip(corner_average(beach) * 1.6, 0, 1)
    slope_land = 0.3 * (1 - beach_v) + 0.035 * beach_v
    base = np.maximum(dem_s, 3.0)
    h_land = np.minimum(base, SEA_HIGH + slope_land * np.maximum(sdv, 0))
    depth = np.where(sdv > -90, SEA_HIGH + 0.045 * sdv, -3.05 - 0.006 * (np.abs(sdv) - 90))
    h_sea = np.maximum(depth, -16.0)
    height = np.where(sdv > 0, h_land, h_sea).astype(np.float32)

    if high_water:
        id_img = Image.new("I", (GRID_W, GRID_H), 0)
        did = ImageDraw.Draw(id_img)
        big = [g for g in high_water if g.area > 3000]
        for i, g in enumerate(big):
            draw_geom(did, g, i + 1, CELL)
        ids = np.asarray(id_img, dtype=np.int32)
        if ids.max() > 0:
            idx = np.arange(1, len(big) + 1)
            med = ndimage.median(height, ids, idx)
            lut = np.concatenate([[0], med])
            flat = lut[ids]
            m = ids > 0
            height[m] = flat[m] - 0.4
    if airfield_zone is not None:
        zones = list(airfield_zone.geoms) if airfield_zone.geom_type == "MultiPolygon" else [airfield_zone]
        for zg in zones:
            if zg.area < 2e5:
                continue
            mimg = Image.new("L", (GRID_W, GRID_H), 0)
            draw_geom(ImageDraw.Draw(mimg), zg.buffer(40), 255, CELL)
            m = np.asarray(mimg, dtype=np.float32) / 255.0
            inside = m > 0.5
            target = max(4.5, float(np.median(np.maximum(dem_s, 3.0)[inside & (sdv > 60)])) if (inside & (sdv > 60)).any() else 4.5)
            target = min(target, 12.0)
            wsoft = ndimage.gaussian_filter(m, 2.5)
            shore = np.clip((sdv - 4) / 30.0, 0, 1)
            wsoft = wsoft * shore
            height[:] = height * (1 - wsoft) + target * wsoft
            print("airfield flatten", round(zg.area / 1e6, 2), "km2 ->", round(target, 2), "m")

    enc = np.clip(np.round(height / HEIGHT_UNIT), -32767, 32767).astype(np.int16)
    size = write_pack(OUT / "height.bin", {
        "kind": "height", "width": GRID_W, "height": GRID_H, "cell": CELL, "unit": HEIGHT_UNIT,
        "originX": E_MIN, "originZ": -N_MAX, "seaHigh": SEA_HIGH,
    }, {"h": enc})
    print("height.bin", size, "min", float(height.min()), "max", float(height.max()))

    lc_grid2 = np.pad(lc, 1, mode="edge")[1:-1:2, 1:-1:2][:GRID_H - 1, :GRID_W - 1]
    write_pack(OUT / "landcover.bin", {"kind": "landcover", "width": lc_grid2.shape[1], "height": lc_grid2.shape[0], "cell": CELL,
                                         "originX": E_MIN, "originZ": -N_MAX, "classes": LC}, {"lc": lc_grid2})

    rng = np.random.default_rng(7)
    noise = ndimage.gaussian_filter(rng.standard_normal((FINE_H, FINE_W)).astype(np.float32), 1.6)
    noise = noise / (noise.std() + 1e-6)
    noise2 = ndimage.gaussian_filter(rng.standard_normal((FINE_H // 8, FINE_W // 8)).astype(np.float32), 2.0)
    noise2 = ndimage.zoom(noise2 / (noise2.std() + 1e-6), 8, order=1)[:FINE_H, :FINE_W]
    lut = np.zeros((256, 3), dtype=np.float32)
    for k, c in LC_COLOR.items():
        lut[k] = c
    rgb = lut[lc]
    rgb = rgb * (1.0 + 0.05 * noise[..., None] + 0.06 * noise2[..., None])
    soft = np.stack([ndimage.gaussian_filter(rgb[..., i], 0.8) for i in range(3)], axis=-1)
    np.save(CACHE / "ground_rgb.npy", np.clip(soft, 0, 255).astype(np.uint8))

    np.save(CACHE / "height.npy", height)
    np.save(CACHE / "sd_fine.npy", sd_fine.astype(np.float16))
    np.save(CACHE / "lc_fine.npy", lc)
    np.save(CACHE / "zone_fine.npy", zone)
    np.save(CACHE / "density.npy", density)
    np.save(CACHE / "slope.npy", slope.astype(np.float32))
    with open(CACHE / "land.pkl", "wb") as f:
        pickle.dump({"land": land.wkb, "airfield": airfield_zone.wkb if airfield_zone is not None else None}, f)
    prev = Image.fromarray(np.clip(soft[::4, ::4], 0, 255).astype(np.uint8), "RGB")
    prev.save(CACHE / "preview_ground.png")
    hs = np.clip((height[::2, ::2] + 16) / 60.0, 0, 1)
    Image.fromarray((hs * 255).astype(np.uint8), "L").save(CACHE / "preview_height.png")
    print("terrain stage done", round(time.time() - t0, 1))


if __name__ == "__main__":
    main()
