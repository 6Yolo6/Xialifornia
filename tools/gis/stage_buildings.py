import pickle
import time

import numpy as np
import shapely
from PIL import Image, ImageDraw
from shapely import wkb

from xl_common import (CACHE, CELL, E_MAX, E_MIN, FINE, FINE_H, FINE_W, N_MAX, N_MIN, OUT, fwd, hash01, sample_grid,
                       sample_nearest, write_pack)

CHUNK2 = 2048.0
NCX = int((E_MAX - E_MIN) / CHUNK2)
NCZ = int((N_MAX - N_MIN) / CHUNK2)
OCC = 8.0
OW, OH = int((E_MAX - E_MIN) / OCC), int((N_MAX - N_MIN) / OCC)
T_GENERIC, T_APART, T_HOUSE, T_COMM, T_IND, T_EDU, T_PUBLIC, T_ROOF, T_HOTEL, T_TRANSIT = range(10)
TYPE_MAP = {
    "apartments": T_APART, "residential": T_APART, "dormitory": T_APART, "house": T_HOUSE, "detached": T_HOUSE,
    "terrace": T_HOUSE, "hut": T_HOUSE, "farm": T_HOUSE, "commercial": T_COMM, "office": T_COMM, "retail": T_COMM,
    "supermarket": T_COMM, "industrial": T_IND, "warehouse": T_IND, "factory": T_IND, "manufacture": T_IND,
    "school": T_EDU, "university": T_EDU, "college": T_EDU, "kindergarten": T_EDU, "roof": T_ROOF, "shed": T_ROOF,
    "carport": T_ROOF, "greenhouse": T_ROOF, "hotel": T_HOTEL, "train_station": T_TRANSIT, "transportation": T_TRANSIT,
    "temple": T_PUBLIC, "church": T_PUBLIC, "public": T_PUBLIC, "hospital": T_PUBLIC, "civic": T_PUBLIC,
    "government": T_PUBLIC, "museum": T_PUBLIC, "stadium": T_PUBLIC, "tulou": T_HOUSE,
}


def num(v):
    try:
        return float(str(v).replace("m", "").split(";")[0].strip())
    except (ValueError, AttributeError):
        return None


def estimate_height(btype, area, dens, seed):
    r = hash01(seed, 11)
    r2 = hash01(seed, 29)
    if btype == T_ROOF:
        return 4.0 + r * 2
    if btype == T_HOUSE:
        return 3.2 * (2 + int(r * 3))
    if btype == T_IND:
        return 9.0 + r * 8
    if btype == T_EDU:
        return 3.6 * (3 + int(r * 4))
    if btype == T_TRANSIT:
        return 14.0 + r * 8
    if btype == T_APART:
        if area < 900:
            floors = 11 + int(r * 22) if dens > 0.35 else 6 + int(r * 6)
        else:
            floors = 6 + int(r * 12)
        return 3.0 * floors
    if btype in (T_COMM, T_HOTEL):
        if area < 2500:
            floors = 6 + int(r * (26 if dens > 0.4 else 8))
        else:
            floors = 3 + int(r * 5)
        return 3.8 * floors
    if area < 110:
        floors = 2 + int(r * 3)
    elif area < 700:
        floors = (5 + int(r * 14)) if (dens > 0.45 and r2 > 0.45) else 3 + int(r * 5)
    elif area < 3000:
        floors = 3 + int(r * 7)
    else:
        floors = 2 + int(r * 4)
    return 3.2 * floors


def main():
    t0 = time.time()
    raw = pickle.load(open(CACHE / "raw.pkl", "rb"))
    roads = pickle.load(open(CACHE / "roads.pkl", "rb"))
    height = np.load(CACHE / "height.npy")
    sd_fine = np.load(CACHE / "sd_fine.npy").astype(np.float32)
    lc = np.load(CACHE / "lc_fine.npy")
    zone = np.load(CACHE / "zone_fine.npy")
    density = np.load(CACHE / "density.npy")

    names = [""]
    name_idx = {"": 0}
    blds = []
    occ_img = Image.new("L", (OW, OH), 0)
    od = ImageDraw.Draw(occ_img)
    skipped = 0
    for a in raw["areas"]:
        t = a["tags"]
        b = t.get("building")
        if not b or b == "no" or t.get("location") == "underground":
            continue
        g = wkb.loads(a["wkb"])
        polys = list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
        for pi, poly in enumerate(polys):
            xy = np.asarray(poly.exterior.coords)
            e, n = fwd(xy[:, 0], xy[:, 1])
            if e.min() < E_MIN + 30 or e.max() > E_MAX - 30 or n.min() < N_MIN + 30 or n.max() > N_MAX - 30:
                continue
            p = shapely.Polygon(np.column_stack([e, n])).simplify(0.7)
            if p.is_empty or p.geom_type != "Polygon" or p.area < 12:
                skipped += 1
                continue
            p = shapely.geometry.polygon.orient(p, 1.0)
            ring = np.asarray(p.exterior.coords)[:-1]
            if len(ring) < 3 or len(ring) > 400:
                skipped += 1
                continue
            btype = TYPE_MAP.get(b, T_GENERIC)
            if t.get("tourism") in ("hotel", "hostel"):
                btype = T_HOTEL
            if t.get("aeroway") == "terminal" or t.get("railway") == "station" or t.get("amenity") in ("ferry_terminal", "bus_station"):
                btype = T_TRANSIT
            if t.get("amenity") in ("place_of_worship", "hospital", "townhall", "arts_centre", "theatre") or t.get("tourism") == "museum" or t.get("historic"):
                btype = T_PUBLIC
            cx, cy = p.centroid.x, p.centroid.y
            dens = float(sample_grid(density, [cx], [cy], 64.0)[0])
            hgt, flag = num(t.get("height")), 1
            if hgt is None:
                lv = num(t.get("building:levels"))
                if lv is not None and lv > 0:
                    hgt, flag = max(3.0, lv * 3.2), 2
                else:
                    hgt, flag = estimate_height(btype, p.area, dens, a["id"] * 4 + pi), 4
            hgt = float(np.clip(hgt, 2.5, 420.0))
            mh = num(t.get("min_height")) or 0.0
            gh = sample_grid(height, ring[:, 0], ring[:, 1], CELL)
            name = t.get("name", "")
            if name not in name_idx:
                name_idx[name] = len(names)
                names.append(name)
            blds.append({"ring": ring, "h": hgt, "base": float(gh.min()), "top": float(gh.mean()) + hgt, "type": btype, "flag": flag,
                         "name": name_idx[name], "cx": cx, "cy": cy, "minh": mh})
            px = (ring[:, 0] - E_MIN) / OCC
            py = (N_MAX - ring[:, 1]) / OCC
            pts = list(zip(px.tolist(), py.tolist()))
            od.polygon(pts, fill=1, outline=1)
            od.line(pts + [pts[0]], fill=1, width=2)
    print("osm buildings", len(blds), "skipped", skipped, "named", len(names) - 1, round(time.time() - t0, 1))

    x, n_arr, rows = roads["x"], roads["n"], roads["rows"]
    # 被机动车道路中心线穿过的 OSM 建筑（收费站罩棚、跨路门楼、BRT 站、桥下建筑等）：
    # OSM 没有给出通行净空，这里统一按“架空罩棚”处理（只渲染顶板、不参与碰撞），避免把道路堵死。
    lines = [shapely.LineString(np.column_stack([x[np.array(nd)], n_arr[np.array(nd)]])) for ck, nd, cls, flags, width, name, layer in rows
             if cls <= 5 and flags & 8 and not flags & 2 and len(nd) >= 2]
    tree = shapely.STRtree(lines)
    polys = [shapely.Polygon(b["ring"]) for b in blds]
    spans = 0
    for bi, li in zip(*tree.query(polys, predicate="intersects")):
        b = blds[bi]
        if b["type"] == T_ROOF or b.get("span"):
            continue
        if polys[bi].intersection(lines[li]).length >= 6.0:
            b["span"] = True
            b["type"] = T_ROOF
            b["h"] = max(b["h"], 6.5)
            spans += 1
    print("osm buildings spanning motor roads -> canopy", spans)
    for ck, nd, cls, flags, width, name, layer in rows:
        if flags & 2:
            continue
        nda = np.array(nd)
        px = (x[nda] - E_MIN) / OCC
        py = (N_MAX - n_arr[nda]) / OCC
        wpx = (width + (10.0 if cls == 11 else 5.0)) / OCC
        od.line(list(zip(px.tolist(), py.tolist())), fill=1, width=max(1, int(round(wpx))))
    apt = roads["airport"]["concept"]
    for key in ("apron", "landside", "cargo_pad"):
        e = np.array(apt[key])
        od.polygon(list(zip(((e[:, 0] - E_MIN) / OCC).tolist(), ((N_MAX - e[:, 1]) / OCC).tolist())), fill=1)
    occ = np.asarray(occ_img, dtype=np.uint8).copy()
    del occ_img, od
    up = lambda a: np.repeat(np.repeat(a, 2, axis=0), 2, axis=1)
    allowed_lc = np.isin(lc, (1, 2, 16, 17))
    blocked = up((sd_fine < 14) | (zone == 255) | ~allowed_lc)
    occ[blocked] = 1
    del blocked
    lc8, zone8 = lc, zone
    print("occupancy ready", round(time.time() - t0, 1), "free share", round(float((occ == 0).mean()), 4))

    boxes = []
    counts = {}

    def try_place(cx, cy, w, d, ang, seed):
        ca, sa = np.cos(ang), np.sin(ang)
        hw, hd = w / 2 + 2.0, d / 2 + 2.0
        for ox, oy in ((0, 0), (hw, hd), (-hw, hd), (hw, -hd), (-hw, -hd), (hw, 0), (-hw, 0), (0, hd), (0, -hd)):
            wx = cx + ox * ca - oy * sa
            wy = cy + ox * sa + oy * ca
            ix = int((wx - E_MIN) / OCC)
            iy = int((N_MAX - wy) / OCC)
            if ix < 2 or iy < 2 or ix >= OW - 2 or iy >= OH - 2 or occ[iy, ix]:
                return False
        rad = np.hypot(hw, hd) + 4.0
        ix0, ix1 = max(0, int((cx - rad - E_MIN) / OCC)), min(OW, int((cx + rad - E_MIN) / OCC) + 1)
        iy0, iy1 = max(0, int((N_MAX - cy - rad) / OCC)), min(OH, int((N_MAX - cy + rad) / OCC) + 1)
        gx = E_MIN + (np.arange(ix0, ix1) + 0.5) * OCC - cx
        gy = N_MAX - (np.arange(iy0, iy1) + 0.5) * OCC - cy
        mx, my = np.meshgrid(gx, gy)
        lx = mx * ca + my * sa
        ly = -mx * sa + my * ca
        # Full-footprint test: the 9 sample points above are only a cheap early-out. A road narrower than
        # the sample spacing can pass between them, so every occupancy cell under the footprint must be free.
        region = occ[iy0:iy1, ix0:ix1]
        if region[(np.abs(lx) < hw) & (np.abs(ly) < hd)].any():
            return False
        inside = (np.abs(lx) < hw + 4.0) & (np.abs(ly) < hd + 4.0)
        region[inside] = 1
        return True

    order = sorted(range(len(rows)), key=lambda i: (rows[i][2], i))
    for ri in order:
        ck, nd, cls, flags, width, name, layer = rows[ri]
        if cls < 2 or cls > 6 or flags & (1 | 2 | 256) or not flags & 8:
            continue
        nda = np.array(nd)
        px, py = x[nda], n_arr[nda]
        seg = np.hypot(np.diff(px), np.diff(py))
        total = float(seg.sum())
        if total < 24:
            continue
        mx, my = float(px.mean()), float(py.mean())
        z = int(sample_nearest(zone8, [mx], [my], FINE)[0])
        l = int(sample_nearest(lc8, [mx], [my], FINE)[0])
        if l not in (1, 2, 16, 17) and z not in (1, 2, 3, 5):
            continue
        dens = float(sample_grid(density, [mx], [my], 64.0)[0])
        s = np.concatenate([[0], np.cumsum(seg)])
        pos = 10.0 + hash01(ri, 3) * 8
        k = 0
        while pos < total - 8:
            seed = ri * 131 + k
            k += 1
            r1, r2, r3 = hash01(seed, 1), hash01(seed, 2), hash01(seed, 5)
            j = min(len(seg) - 1, int(np.searchsorted(s, pos) - 1))
            j = max(j, 0)
            f = (pos - s[j]) / max(seg[j], 1e-6)
            bx = px[j] + (px[j + 1] - px[j]) * f
            by = py[j] + (py[j + 1] - py[j]) * f
            tx, ty = (px[j + 1] - px[j]) / max(seg[j], 1e-6), (py[j + 1] - py[j]) / max(seg[j], 1e-6)
            ang = float(np.arctan2(ty, tx))
            zz = int(sample_nearest(zone8, [bx], [by], FINE)[0])
            ll = int(sample_nearest(lc8, [bx], [by], FINE)[0])
            if zz == 3 or ll == 2:
                kind, w, d, hgt = T_IND, 46 + r1 * 34, 28 + r2 * 22, 9 + r3 * 8
            elif zz == 5 or ll == 17:
                kind, w, d, hgt = T_EDU, 44 + r1 * 26, 15 + r2 * 5, 3.6 * (4 + int(r3 * 3))
            elif zz == 2 or ll == 16 or (cls <= 4 and dens > 0.5 and r1 < 0.3):
                if r2 < 0.42 and dens > 0.3:
                    kind, w, d, hgt = T_COMM, 28 + r1 * 10, 28 + r3 * 10, 3.9 * (14 + int(r3 * (30 if dens > 0.55 else 12)))
                else:
                    kind, w, d, hgt = T_COMM, 38 + r1 * 30, 26 + r3 * 16, 4.5 * (3 + int(r2 * 4))
            elif dens > 0.5:
                if r2 < 0.38:
                    kind, w, d, hgt = T_APART, 24 + r1 * 8, 22 + r3 * 6, 3.0 * (18 + int(r3 * 16))
                else:
                    kind, w, d, hgt = T_APART, 38 + r1 * 22, 13 + r3 * 4, 3.0 * (6 + int(r1 * 7))
            elif dens > 0.24:
                if r2 < 0.14:
                    kind, w, d, hgt = T_APART, 24 + r1 * 6, 22 + r3 * 5, 3.0 * (15 + int(r3 * 14))
                else:
                    kind, w, d, hgt = T_APART, 32 + r1 * 20, 12 + r3 * 4, 3.0 * (5 + int(r1 * 4))
            else:
                kind, w, d, hgt = T_HOUSE, 9 + r1 * 6, 9 + r3 * 5, 3.2 * (2 + int(r2 * 3))
            setback = width / 2 + (4.0 if kind == T_HOUSE else 7.0 + r2 * 5)
            rowsn = 2 if (cls >= 5 and kind in (T_APART, T_HOUSE)) else 1
            for side in (1, -1):
                off = setback + d / 2
                for row in range(rowsn):
                    cx = bx - ty * off * side
                    cy = by + tx * off * side
                    if try_place(cx, cy, w, d, ang, seed):
                        gh = sample_grid(height, [cx - w / 2 * tx, cx + w / 2 * tx, cx], [cy - w / 2 * ty, cy + w / 2 * ty, cy], CELL)
                        slope_ok = float(gh.max() - gh.min()) < 9.0
                        if slope_ok:
                            jitter = 1.0 + (hash01(seed, 40 + side + row * 3) - 0.5) * 0.25
                            boxes.append((cx, cy, w, d, ang, hgt * jitter, float(gh.min()), kind))
                            counts[kind] = counts.get(kind, 0) + 1
                    off += d + (8.0 if kind == T_HOUSE else 16.0 + r1 * 8)
            pos += w + (5.0 if kind == T_HOUSE else 9.0 + r3 * 10)
    print("procedural boxes", len(boxes), counts, round(time.time() - t0, 1))

    def chunk_of(e, n):
        return int((N_MAX - n) / CHUNK2) * NCX + int((e - E_MIN) / CHUNK2)

    blds.sort(key=lambda b: chunk_of(b["cx"], b["cy"]))
    keys = np.array([chunk_of(b["cx"], b["cy"]) for b in blds])
    chunk_start = np.zeros(NCX * NCZ + 1, dtype=np.uint32)
    chunk_start[1:] = np.searchsorted(keys, np.arange(NCX * NCZ), side="right")
    b_start = np.zeros(len(blds) + 1, dtype=np.uint32)
    ring = []
    for i, b in enumerate(blds):
        r = b["ring"]
        ring.append(np.column_stack([r[:, 0], -r[:, 1]]))
        b_start[i + 1] = b_start[i] + len(r)
    ring = np.vstack(ring).astype(np.float32)
    boxes.sort(key=lambda b: chunk_of(b[0], b[1]))
    bkeys = np.array([chunk_of(b[0], b[1]) for b in boxes])
    box_start = np.zeros(NCX * NCZ + 1, dtype=np.uint32)
    box_start[1:] = np.searchsorted(bkeys, np.arange(NCX * NCZ), side="right")
    ba = np.array([b[:7] for b in boxes], dtype=np.float32)
    ba[:, 1] *= -1
    ba[:, 4] = -ba[:, 4]
    size = write_pack(OUT / "buildings.bin", {
        "kind": "buildings", "chunk": CHUNK2, "chunksX": NCX, "chunksZ": NCZ, "originX": E_MIN, "originZ": -N_MAX, "names": names,
        "types": ["generic", "apartments", "house", "commercial", "industrial", "education", "public", "roof", "hotel", "transit"],
        "heightFlags": {"osm_height": 1, "osm_levels": 2, "estimated": 4},
        "note": "ring/* are OpenStreetMap footprints; box/* are procedural infill generated by tools/gis/stage_buildings.py and are NOT OSM data",
    }, {
        "chunkStart": chunk_start, "bStart": b_start, "ring": ring.ravel(),
        "bHeight": np.array([b["h"] for b in blds], dtype=np.float32), "bBase": np.array([b["base"] for b in blds], dtype=np.float32),
        "bType": np.array([b["type"] for b in blds], dtype=np.uint8), "bFlag": np.array([b["flag"] for b in blds], dtype=np.uint8),
        "bName": np.array([b["name"] for b in blds], dtype=np.uint16),
        "boxStart": box_start, "box": ba.ravel(), "boxType": np.array([b[7] for b in boxes], dtype=np.uint8),
    })
    flags = np.array([b["flag"] for b in blds])
    stats = {"osm_buildings": len(blds), "height_tag": int((flags == 1).sum()), "levels_tag": int((flags == 2).sum()),
             "height_estimated": int((flags == 4).sum()), "procedural_boxes": len(boxes), "named": len(names) - 1, "road_spanning_canopies": spans}
    print("buildings.bin", size, stats)
    with open(CACHE / "buildings_stats.pkl", "wb") as f:
        pickle.dump(stats, f)
    Image.fromarray((occ[::8, ::8] * 255).astype(np.uint8), "L").save(CACHE / "preview_occ.png")


if __name__ == "__main__":
    main()
