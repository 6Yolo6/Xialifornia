import pickle
import time

import numpy as np
from PIL import Image, ImageDraw

from airport_layout import layout as airport_layout
from xl_common import (CACHE, CELL, E_MAX, E_MIN, FINE, FINE_H, FINE_W, N_MAX, N_MIN, OUT, SEA_HIGH, fwd, sample_grid,
                       write_pack)

CHUNK2 = 2048.0
NCX = int((E_MAX - E_MIN) / CHUNK2)
NCZ = int((N_MAX - N_MIN) / CHUNK2)

CLASS = {
    "motorway": 0, "trunk": 1, "primary": 2, "secondary": 3, "tertiary": 4, "unclassified": 5, "residential": 5,
    "living_street": 6, "service": 6, "pedestrian": 7, "footway": 8, "path": 8, "steps": 8, "cycleway": 9,
    "track": 10, "busway": 3, "bus_guideway": 3,
}
BASE_WIDTH = {0: 13.0, 1: 11.5, 2: 12.0, 3: 10.0, 4: 8.0, 5: 6.0, 6: 4.2, 7: 7.0, 8: 2.4, 9: 3.0, 10: 3.2, 11: 4.5}
F_BRIDGE, F_TUNNEL, F_ONEWAY, F_CAR, F_BIKE, F_FOOT, F_PALM, F_LINK, F_DECK, F_LIT, F_CONCEPT, F_STEPS = (
    1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048)
GRADE = 0.055


def simplify_keep(pts, keep, tol):
    n = len(pts)
    out = np.zeros(n, dtype=bool)
    out[0] = out[-1] = True
    out |= keep
    anchors = np.flatnonzero(out)
    stack = [(anchors[i], anchors[i + 1]) for i in range(len(anchors) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        p = pts[a + 1:b]
        d = pts[b] - pts[a]
        length = np.hypot(d[0], d[1])
        if length < 1e-6:
            dist = np.hypot(p[:, 0] - pts[a, 0], p[:, 1] - pts[a, 1])
        else:
            dist = np.abs((p[:, 0] - pts[a, 0]) * d[1] - (p[:, 1] - pts[a, 1]) * d[0]) / length
        k = int(np.argmax(dist))
        if dist[k] > tol:
            m = a + 1 + k
            out[m] = True
            stack.append((a, m))
            stack.append((m, b))
    return out


def main():
    t0 = time.time()
    raw = pickle.load(open(CACHE / "raw.pkl", "rb"))
    height = np.load(CACHE / "height.npy")
    sd_fine = np.load(CACHE / "sd_fine.npy").astype(np.float32)
    apt = airport_layout(raw)

    ways = []
    for rec in raw["roads"]:
        t = rec["tags"]
        hw = t["highway"]
        link = hw.endswith("_link")
        base = hw[:-5] if link else hw
        cls = CLASS.get(base)
        if cls is None:
            continue
        acc = t.get("access")
        if acc in ("no", "private") and cls >= 5:
            continue
        ways.append((rec, cls, link))
    for rec in raw["rails"].values():
        t = rec["tags"]
        if t.get("railway") in ("rail", "light_rail") and t.get("service") not in ("siding", "yard", "spur"):
            ways.append((rec, 11, False))

    usage = {}
    for rec, cls, link in ways:
        ids = [p[0] for p in rec["pts"]]
        for i in ids:
            usage[i] = usage.get(i, 0) + 1
        usage[ids[0]] += 1
        usage[ids[-1]] += 1

    node_index = {}
    nx, nn = [], []
    out_ways = []
    names = [""]
    name_idx = {"": 0}

    def node(osm_id, e, n):
        i = node_index.get(osm_id)
        if i is None:
            i = len(nx)
            node_index[osm_id] = i
            nx.append(e)
            nn.append(n)
        return i

    for rec, cls, link in ways:
        t = rec["tags"]
        ids = np.array([p[0] for p in rec["pts"]], dtype=np.int64)
        e, n = fwd(np.array([p[1] for p in rec["pts"]]), np.array([p[2] for p in rec["pts"]]))
        pts = np.column_stack([e, n])
        inside = (e > E_MIN + 40) & (e < E_MAX - 40) & (n > N_MIN + 40) & (n < N_MAX - 40)
        if not inside.all():
            if not inside.any():
                continue
            idx = np.flatnonzero(inside)
            lo, hi = idx[0], idx[-1] + 1
            if hi - lo < 2 or not inside[lo:hi].all():
                continue
            ids, pts = ids[lo:hi], pts[lo:hi]
        keep = np.array([usage[i] > 1 for i in ids])
        mask = simplify_keep(pts, keep, 0.9 if cls <= 4 else 1.3)
        ids, pts = ids[mask], pts[mask]
        if len(ids) < 2:
            continue
        flags = 0
        bridge = t.get("bridge") not in (None, "no")
        tunnel = t.get("tunnel") in ("yes", "avalanche_protector") and cls != 8
        if bridge:
            flags |= F_BRIDGE
        if tunnel:
            flags |= F_TUNNEL
        oneway = t.get("oneway") in ("yes", "1", "true") or t.get("junction") == "roundabout" or (cls == 0 and t.get("oneway") != "no")
        if oneway:
            flags |= F_ONEWAY
        mv = t.get("motor_vehicle") or t.get("access")
        if cls in (0, 1, 2, 3, 4, 5, 6, 10) and mv not in ("no", "private"):
            flags |= F_CAR
        if cls != 11:
            if cls != 0 and not (cls == 1 and t.get("motorroad") == "yes") and t.get("highway") != "steps" and t.get("bicycle") != "no":
                if not (cls == 0 or (link and t["highway"] == "motorway_link")):
                    flags |= F_BIKE
            if not (cls == 0 or t["highway"] == "motorway_link") and t.get("foot") != "no":
                flags |= F_FOOT
        if link:
            flags |= F_LINK
        if t.get("lit") == "yes" or cls <= 4:
            flags |= F_LIT
        if t.get("highway") == "steps":
            flags |= F_STEPS
        try:
            lanes = int(str(t.get("lanes", "")).split(";")[0])
        except ValueError:
            lanes = 0
        width = BASE_WIDTH[cls]
        if lanes and cls <= 6:
            width = max(3.6, min(26.0, lanes * 3.5 + 1.0))
        elif cls <= 2 and oneway:
            width *= 0.8
        if link:
            width = min(width, 7.0)
        try:
            layer = int(t.get("layer", "0"))
        except ValueError:
            layer = 0
        name = t.get("name", "")
        if name not in name_idx:
            name_idx[name] = len(names)
            names.append(name)
        nodes = [node(int(i), float(p[0]), float(p[1])) for i, p in zip(ids, pts)]
        out_ways.append({"nodes": nodes, "cls": cls, "flags": flags, "width": width, "name": name_idx[name], "layer": layer, "osm": rec["id"]})

    road_xy = np.column_stack([nx, nn])
    car_nodes = np.zeros(len(nx), dtype=bool)
    for w in out_ways:
        if w["cls"] <= 5 and w["flags"] & F_CAR and not w["flags"] & (F_BRIDGE | F_TUNNEL):
            car_nodes[w["nodes"]] = True
    cand = np.flatnonzero(car_nodes)
    start = np.array(apt["concept"]["approach"][0])
    d = np.hypot(road_xy[cand, 0] - start[0], road_xy[cand, 1] - start[1])
    link_node = int(cand[np.argmin(d)])
    apt["concept"]["link_distance_m"] = float(d.min())
    apt["concept"]["link_osm_node_xy"] = [float(road_xy[link_node, 0]), float(road_xy[link_node, 1])]
    print("airport link to OSM road node at", round(float(d.min())), "m")
    synth = -1

    def synth_way(coords, cls, width, first_node=None, last_node=None, name="", oneway=False):
        nonlocal synth
        nodes = []
        for k, (e, n) in enumerate(coords):
            if k == 0 and first_node is not None:
                nodes.append(first_node)
                continue
            if k == len(coords) - 1 and last_node is not None:
                nodes.append(last_node)
                continue
            key = ("c", round(e, 1), round(n, 1))
            i = node_index.get(key)
            if i is None:
                i = len(nx)
                node_index[key] = i
                nx.append(float(e))
                nn.append(float(n))
            nodes.append(i)
        if name not in name_idx:
            name_idx[name] = len(names)
            names.append(name)
        fl = F_CAR | F_BIKE | F_FOOT | F_LIT | F_CONCEPT | (F_ONEWAY if oneway else 0)
        out_ways.append({"nodes": nodes, "cls": cls, "flags": fl, "width": width, "name": name_idx[name], "layer": 0, "osm": synth})
        synth -= 1
        return nodes

    def dense(coords, step=60.0):
        res = [coords[0]]
        for a, b in zip(coords[:-1], coords[1:]):
            a, b = np.array(a), np.array(b)
            k = max(1, int(np.hypot(*(b - a)) / step))
            for j in range(1, k + 1):
                res.append(tuple(a + (b - a) * j / k))
        return res

    ap = apt["concept"]["approach"]
    lnk = synth_way(dense([tuple(road_xy[link_node]), tuple(ap[0])]), 2, 14.0, first_node=link_node, name="机场大道（模拟连接线）")
    a1 = synth_way(dense([tuple(p) for p in ap]), 2, 16.0, first_node=lnk[-1], name="机场大道（模拟）")
    loop = dense([tuple(p) for p in apt["concept"]["loop"]])
    lp = synth_way(loop[:-1], 3, 14.0, name="航站楼车道边（模拟）", oneway=True)
    synth_way([loop[-2], loop[0]], 3, 14.0, first_node=lp[-1], last_node=lp[0], name="航站楼车道边（模拟）", oneway=True)
    tgt = np.array(ap[-1])
    lp_xy = np.array([[nx[i], nn[i]] for i in lp])
    j = int(np.argmin(np.hypot(lp_xy[:, 0] - tgt[0], lp_xy[:, 1] - tgt[1])))
    synth_way([ap[-1], tuple(lp_xy[j])], 3, 14.0, first_node=a1[-1], last_node=lp[j], name="机场大道（模拟）")
    cr = apt["concept"]["cargo_road"]
    a1_xy = np.array([[nx[i], nn[i]] for i in a1])
    j = int(np.argmin(np.hypot(a1_xy[:, 0] - cr[0][0], a1_xy[:, 1] - cr[0][1])))
    synth_way(dense([tuple(p) for p in cr]), 4, 10.0, first_node=a1[j], name="机场货运路（模拟）")

    x = np.array(nx, dtype=np.float64)
    n_arr = np.array(nn, dtype=np.float64)
    count = len(x)
    terr = sample_grid(height, x, n_arr, CELL)
    sd = sample_grid(sd_fine, x, n_arr, FINE)
    ea, eb = [], []
    for w in out_ways:
        nd = w["nodes"]
        ea.extend(nd[:-1])
        eb.extend(nd[1:])
    ea, eb = np.array(ea), np.array(eb)
    elen = np.hypot(x[ea] - x[eb], n_arr[ea] - n_arr[eb]) + 1e-3

    deg_all = np.zeros(count, dtype=np.int32)
    deg_bridge = np.zeros(count, dtype=np.int32)
    deg_tunnel = np.zeros(count, dtype=np.int32)
    parent = list(range(len(out_ways)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    first_bridge_way = {}
    for wi, w in enumerate(out_ways):
        nd = np.array(w["nodes"])
        np.add.at(deg_all, nd, 1)
        if w["flags"] & F_BRIDGE:
            np.add.at(deg_bridge, nd, 1)
            for i in (w["nodes"][0], w["nodes"][-1]):
                o = first_bridge_way.get(i)
                if o is None:
                    first_bridge_way[i] = wi
                else:
                    parent[find(wi)] = find(o)
        if w["flags"] & F_TUNNEL:
            np.add.at(deg_tunnel, nd, 1)
    comp_len = {}
    for wi, w in enumerate(out_ways):
        if w["flags"] & F_BRIDGE:
            nd = np.array(w["nodes"])
            length = np.hypot(np.diff(x[nd]), np.diff(n_arr[nd])).sum()
            r = find(wi)
            comp_len[r] = comp_len.get(r, 0.0) + length

    base = np.maximum(terr + 0.0, SEA_HIGH + 0.9)
    bridge_only = (deg_bridge == deg_all) & (deg_bridge > 0)
    tunnel_only = (deg_tunnel == deg_all) & (deg_tunnel > 0)
    lift = np.zeros(count)
    for wi, w in enumerate(out_ways):
        if not w["flags"] & F_BRIDGE:
            continue
        nd = np.array(w["nodes"])
        length = comp_len[find(wi)]
        clear = float(np.clip(length * 0.04, 0.4, 6.5))
        lvl = max(1, w["layer"]) if length > 120 else 1
        over_water = terr[nd] < SEA_HIGH + 0.4
        sea = np.clip(-sd[nd], 0, None)
        target = np.where(over_water, SEA_HIGH + clear + np.minimum(32.0, sea * 0.05), terr[nd] + clear * lvl)
        m = bridge_only[nd]
        lift[nd[m]] = np.maximum(lift[nd[m]], target[m] - base[nd[m]])
    lift = np.clip(lift, 0, None)
    for it in range(600):
        prev = lift.copy()
        cand_a = lift[eb] - GRADE * elen
        cand_b = lift[ea] - GRADE * elen
        np.maximum.at(lift, ea, cand_a)
        np.maximum.at(lift, eb, cand_b)
        lift[tunnel_only] = 0
        if np.abs(lift - prev).max() < 0.01:
            break
    h = base + lift
    req = base
    print("bridge ramps converged after", it + 1, "iterations; lifted nodes", int((lift > 0.3).sum()))
    te = np.flatnonzero(tunnel_only[ea] | tunnel_only[eb])
    if len(te):
        ta, tb, tl = ea[te], eb[te], 1.0 / elen[te]
        hh = h.copy()
        hh[tunnel_only] = np.minimum(hh[tunnel_only], 20.0)
        for it in range(6000):
            acc = np.zeros(count)
            wsum = np.zeros(count)
            np.add.at(acc, ta, hh[tb] * tl)
            np.add.at(wsum, ta, tl)
            np.add.at(acc, tb, hh[ta] * tl)
            np.add.at(wsum, tb, tl)
            new = np.where(tunnel_only & (wsum > 0), acc / np.maximum(wsum, 1e-9), hh)
            delta = np.abs(new - hh).max()
            hh = new
            if delta < 0.002:
                break
        cap = np.where(terr < SEA_HIGH - 0.5, terr - 7.0, np.inf)
        hh = np.where(tunnel_only, np.minimum(hh, cap), hh)
        for it2 in range(400):
            prev = hh.copy()
            ca = hh[tb] + GRADE * elen[te]
            cb = hh[ta] + GRADE * elen[te]
            lo = hh.copy()
            np.minimum.at(lo, ta, ca)
            np.minimum.at(lo, tb, cb)
            hh = np.where(tunnel_only, lo, hh)
            if np.abs(hh - prev).max() < 0.01:
                break
        h = hh
        for key in ("翔安隧道", "海沧隧道", "钟鼓山隧道"):
            ids = [i for w in out_ways if key in names[w["name"]] and w["flags"] & F_TUNNEL for i in w["nodes"]]
            if ids:
                ids = np.array(ids)
                print("  ", key, "nodes", len(ids), "terrain min/max", round(float(terr[ids].min()), 1), round(float(terr[ids].max()), 1), "road min/max", round(float(h[ids].min()), 1), round(float(h[ids].max()), 1), "tunnel_only", int(tunnel_only[ids].sum()))
        print("tunnels relaxed", it + 1, it2 + 1, "tunnel nodes", int(tunnel_only.sum()), "deepest", round(float(h[tunnel_only].min()), 1))

    deck_node = np.abs(h - np.maximum(terr, SEA_HIGH + 0.9)) > 0.6
    final_ways = []
    for w in out_ways:
        nd = w["nodes"]
        seg = np.hypot(np.diff(x[nd]), np.diff(n_arr[nd]))
        acc = 0.0
        start_i = 0
        for i in range(1, len(nd)):
            acc += seg[i - 1]
            if acc > 380.0 and i < len(nd) - 1:
                final_ways.append((w, nd[start_i:i + 1]))
                start_i = i
                acc = 0.0
        final_ways.append((w, nd[start_i:]))
    rows = []
    for w, nd in final_ways:
        nda = np.array(nd)
        cx = int((x[nda].mean() - E_MIN) / CHUNK2)
        cz = int((N_MAX - n_arr[nda].mean()) / CHUNK2)
        flags = w["flags"]
        if deck_node[nda].any() or flags & F_TUNNEL:
            flags |= F_DECK
        rows.append((cz * NCX + cx, nd, w["cls"], flags, w["width"], w["name"], w["layer"]))

    islands_coast = None
    name_arr = names
    palm_keys = ("环岛", "滨海", "海堤", "观海", "湾")
    for i, (ck, nd, cls, flags, width, name, layer) in enumerate(rows):
        if cls > 4 or flags & (F_TUNNEL | F_BRIDGE):
            continue
        nda = np.array(nd)
        near_sea = (sd[nda] > 0) & (sd[nda] < 260)
        if near_sea.mean() > 0.6 and (any(k in name_arr[name] for k in palm_keys) or cls <= 3):
            rows[i] = (ck, nd, cls, flags | F_PALM, width, name, layer)
    rows.sort(key=lambda r: r[0])
    chunk_start = np.zeros(NCX * NCZ + 1, dtype=np.uint32)
    keys = np.array([r[0] for r in rows])
    chunk_start[1:] = np.searchsorted(keys, np.arange(NCX * NCZ), side="right")
    way_start = np.zeros(len(rows) + 1, dtype=np.uint32)
    way_nodes = []
    for i, r in enumerate(rows):
        way_nodes.extend(r[1])
        way_start[i + 1] = len(way_nodes)
    nodes_out = np.column_stack([x, -n_arr, h]).astype(np.float32)
    size = write_pack(OUT / "roads.bin", {
        "kind": "roads", "chunk": CHUNK2, "chunksX": NCX, "chunksZ": NCZ, "originX": E_MIN, "originZ": -N_MAX,
        "names": names, "classes": ["motorway", "trunk", "primary", "secondary", "tertiary", "residential", "service",
                                    "pedestrian", "footway", "cycleway", "track", "rail"],
        "flags": {"bridge": F_BRIDGE, "tunnel": F_TUNNEL, "oneway": F_ONEWAY, "car": F_CAR, "bike": F_BIKE, "foot": F_FOOT,
                  "palm": F_PALM, "link": F_LINK, "deck": F_DECK, "lit": F_LIT, "concept": F_CONCEPT, "steps": F_STEPS},
    }, {
        "nodes": nodes_out.ravel(), "wayStart": way_start, "wayNodes": np.array(way_nodes, dtype=np.uint32),
        "wayClass": np.array([r[2] for r in rows], dtype=np.uint8),
        "wayFlags": np.array([r[3] for r in rows], dtype=np.uint16),
        "wayWidth": np.array([min(255, round(r[4] * 8)) for r in rows], dtype=np.uint8),
        "wayName": np.array([r[5] for r in rows], dtype=np.uint16),
        "chunkStart": chunk_start,
    })
    total_km = float(elen.sum() / 1000)
    print("roads.bin", size, "nodes", count, "ways", len(rows), "names", len(names), "km", round(total_km), "palm ways", sum(1 for r in rows if r[3] & F_PALM))

    scale = 2
    mask_major = Image.new("L", (FINE_W * scale, FINE_H * scale), 0)
    mask_minor = Image.new("L", (FINE_W * scale, FINE_H * scale), 0)
    dma, dmi = ImageDraw.Draw(mask_major), ImageDraw.Draw(mask_minor)
    for ck, nd, cls, flags, width, name, layer in rows:
        if flags & F_TUNNEL or cls > 6 and cls != 11:
            continue
        nda = np.array(nd)
        px = (x[nda] - E_MIN) / FINE * scale
        py = (N_MAX - n_arr[nda]) / FINE * scale
        line = list(zip(px.tolist(), py.tolist()))
        if cls <= 2:
            dma.line(line, fill=255, width=3 if cls <= 1 else 2)
        elif cls <= 4:
            dma.line(line, fill=170, width=2)
        else:
            dmi.line(line, fill=120 if cls <= 5 else 70, width=1)
    ma = np.asarray(mask_major.resize((FINE_W, FINE_H), Image.BILINEAR), dtype=np.float32) / 255.0
    mi = np.asarray(mask_minor.resize((FINE_W, FINE_H), Image.BILINEAR), dtype=np.float32) / 255.0
    rgb = np.load(CACHE / "ground_rgb.npy").astype(np.float32)
    cover = np.clip(ma * 0.9 + mi * 0.55, 0, 0.82)[..., None]
    asphalt = np.array([74, 76, 82], dtype=np.float32)
    rgb = rgb * (1 - cover) + asphalt * cover
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB").save(OUT / "ground.jpg", quality=90, subsampling=0)
    print("ground.jpg", (OUT / "ground.jpg").stat().st_size)
    Image.fromarray(np.clip(rgb[::4, ::4], 0, 255).astype(np.uint8), "RGB").save(CACHE / "preview_ground.png")

    with open(CACHE / "roads.pkl", "wb") as f:
        pickle.dump({"x": x, "n": n_arr, "h": h, "terr": terr, "rows": rows, "names": names, "airport": apt,
                     "car_nodes": car_nodes if len(car_nodes) == count else np.concatenate([car_nodes, np.zeros(count - len(car_nodes), dtype=bool)])}, f, protocol=pickle.HIGHEST_PROTOCOL)
    print("roads stage done", round(time.time() - t0, 1))


if __name__ == "__main__":
    main()
