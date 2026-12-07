"""Build city.json: districts, POIs, landmarks, metro, ferry, airport frame, sunset spots, job anchors."""
import heapq
import json
import pickle
import re
import time
from collections import Counter

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely import STRtree, wkb
from shapely.geometry import LineString, Point

from xl_common import (CACHE, CELL, DISTRICT_ORDER, E_MAX, E_MIN, FINE, LANDMARK_DIR, LAT0, LON0, N_MAX, N_MIN, OUT, PROJ4,
                       fwd, inv, sample_grid, write_json, write_pack)

DRES = 128.0
DW, DH = int((E_MAX - E_MIN) / DRES), int((N_MAX - N_MIN) / DRES)


def R1(v):
    return round(float(v), 1)


def project_geom(g):
    return shapely.transform(g, lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))


def categorize(t):
    tm, hi, le, am, sh = t.get("tourism"), t.get("historic"), t.get("leisure"), t.get("amenity"), t.get("shop")
    if t.get("aeroway") in ("aerodrome", "terminal"):
        return "airport"
    if t.get("railway") == "station":
        return "metro" if (t.get("station") == "subway" or t.get("subway") == "yes") else "rail"
    if am == "ferry_terminal":
        return "ferry"
    if am == "bus_station":
        return "bus"
    if tm in ("museum", "gallery"):
        return "museum"
    if tm == "viewpoint":
        return "viewpoint"
    if tm in ("attraction", "theme_park", "zoo", "aquarium", "artwork", "yes"):
        return "attraction"
    if hi:
        return "historic"
    if t.get("natural") == "beach" or le == "beach_resort":
        return "beach"
    if am == "place_of_worship" or t.get("landuse") == "religious":
        return "temple"
    if le in ("park", "garden", "nature_reserve", "golf_course", "marina", "resort", "water_park"):
        return "park"
    if le in ("stadium", "sports_centre"):
        return "sport"
    if tm in ("hotel", "hostel", "guest_house", "apartment"):
        return "hotel"
    if am in ("restaurant", "fast_food", "food_court"):
        return "food"
    if am in ("cafe", "bar", "pub", "ice_cream"):
        return "cafe"
    if sh in ("mall", "department_store"):
        return "mall"
    if sh:
        return "shop"
    if am in ("university", "college", "school"):
        return "education"
    if am in ("hospital", "clinic"):
        return "hospital"
    if am == "post_office":
        return "post"
    if t.get("office") or am in ("townhall", "bank"):
        return "office"
    if am in ("marketplace", "cinema", "theatre", "arts_centre", "library", "community_centre"):
        return "culture"
    if t.get("man_made") in ("lighthouse", "tower"):
        return "attraction"
    return None


AP1 = "以 OSM 公交站定位（OSM 无该景点要素）"
AP2 = "以同名地铁站定位"
LANDMARKS = [
    ("zhongshan_road", "中山路步行街", "siming", [("中山路", {"highway": "pedestrian"})]),
    ("shapowei", "沙坡尾", "siming", [("沙坡尾", {"place": None}), ("沙坡尾", {"landuse": None})]),
    ("xmu", "厦门大学", "siming", [("厦门大学", {"amenity": "university"}), ("厦门大学思明校区", {})]),
    ("nanputuo", "南普陀寺", "siming", [("南普陀寺", {}), ("南普陀", {"landuse": "religious"})]),
    ("baicheng", "白城沙滩", "siming", [("白城沙滩", {}), ("@beach_near", "白城校门")]),
    ("hulishan", "胡里山炮台", "siming", [("胡里山炮台", {})]),
    ("zengcuoan", "曾厝垵", "siming", [("曾厝垵", {"place": None})]),
    ("huandao_road", "环岛路", "siming", [("环岛南路", {"highway": None}), ("环岛路", {"highway": None})]),
    ("huangcuo", "黄厝沙滩", "siming", [("黄厝沙滩", {}), ("@beach_near", "黄厝")]),
    ("yefengzhai", "椰风寨", "siming", [("椰风寨", {"tourism": None}), ("椰风寨", {"highway": "bus_stop", "_approx": AP1})]),
    ("conference_center", "厦门国际会展中心", "siming", [("厦门国际会展中心", {}), ("会展中心公交场站", {"_approx": "OSM 无厦门国际会展中心的具名建筑要素，以相邻的“会展中心公交场站”定位"})]),
    ("cruise_center", "厦门国际邮轮中心", "huli", [("邮轮中心", {"railway": "station"}), ("邮轮中心码头", {})]),
    ("wuyuan_bay", "五缘湾", "huli", [("五缘湾游艇港", {}), ("五缘湾", {"natural": None}), ("五缘湾", {"railway": "station", "_approx": AP2})]),
    ("wuyuan_wetland", "五缘湾湿地公园", "huli", [("五缘湾湿地公园", {}), ("湿地公园", {"subway": "yes", "_exact": True, "_approx": "OSM 无具名公园面，以地铁湿地公园站定位"})]),
    ("guanyinshan", "观音山海滨", "siming", [("观音山海滨旅游休闲区", {}), ("观音山", {"railway": "station"})]),
    ("huli_industrial", "湖里工业区", "huli", [("湖里工业区", {}), ("高崎工业园", {"landuse": "industrial", "_approx": "OSM 无“湖里工业区”要素，以区内 landuse=industrial“高崎工业园”代表"})]),
    ("gaoqi_airport", "厦门高崎国际机场", "huli", [("厦门高崎国际机场", {"aeroway": "aerodrome"})]),
    ("huli_commercial", "湖里商业中心", "huli", [("SM城市广场", {}), ("@largest", "commercial", "huli")]),
    ("jimei_school_village", "集美学村", "jimei", [("集美学村", {"railway": "station", "_approx": AP2})]),
    ("dragon_boat_pond", "龙舟池", "jimei", [("龙舟池", {"natural": "water"})]),
    ("jiageng_park", "嘉庚公园", "jimei", [("嘉庚公园", {"leisure": "park"})]),
    ("garden_expo", "园博苑", "jimei", [("园博苑", {"leisure": None}), ("厦门园林博览苑", {}), ("园博苑", {"railway": "station", "_approx": AP2})]),
    ("xinglin_bay", "杏林湾", "jimei", [("杏林湾", {"natural": "water"}), ("杏林湾", {"railway": "station", "_approx": AP2})]),
    ("jimei_software_park", "集美软件园", "jimei", [("集美软件园", {"landuse": None}), ("集美软件园", {"railway": "station", "_approx": AP2})]),
    ("xiamen_north", "厦门北站", "jimei", [("厦门北", {"railway": "station"}), ("厦门北站", {})]),
    ("haicang_bay_park", "海沧湾公园", "haicang", [("海沧湾公园", {"leisure": "park"})]),
    ("haicang_bridge", "海沧大桥", "haicang", [("海沧大桥", {"highway": None})]),
    ("aluohai", "阿罗海城市广场", "haicang", [("阿罗海城市广场", {})]),
    ("tianzhu", "天竺山森林公园", "haicang", [("天竺山森林公园", {}), ("天竺山", {"tourism": "attraction"})]),
    ("songyu", "嵩屿码头", "haicang", [("@ferry_terminal", "嵩屿客运码头")]),
    ("haicang_cbd", "海沧商务区", "haicang", [("海沧商务中心", {"railway": "station", "_approx": AP2})]),
    ("tongan_old_town", "同安老城区", "tongan", [("同安", {"place": "city", "_exact": True}), ("同安孔庙", {})]),
    ("fantian", "梵天寺", "tongan", [("梵天寺", {})]),
    ("film_city", "同安影视城", "tongan", [("同安影视城", {}), ("影视城", {"highway": "bus_stop", "_approx": AP1})]),
    ("fantawild", "方特旅游区", "tongan", [("方特梦幻王国", {})]),
    ("tongan_north_hills", "同安北部山地", "tongan", [("@highest", "tongan")]),
    ("tongan_coast", "同安沿海城镇", "tongan", [("@coast_town", "tongan")]),
    ("xiangan_new_town", "翔安新城", "xiangan", [("翔安新城", {}), ("翔安市民公园", {"railway": "station", "_approx": "OSM 无“翔安新城”要素，以地铁翔安市民公园站定位"})]),
    ("xiangan_airport", "厦门翔安国际机场", "xiangan", [("@airport", "terminal")]),
    ("airport_gtc", "机场综合交通中心 GTC（模拟布局）", "xiangan", [("@airport", "gtc")]),
    ("dadeng", "大嶝岛", "xiangan", [("大嶝街道", {"place": None}), ("大嶝岛", {})]),
    ("xiaodeng", "小嶝岛", "xiangan", [("小嶝码头", {}), ("小嶝岛", {})]),
    ("xiangan_bridge", "翔安大桥", "xiangan", [("翔安大桥", {"highway": None})]),
    ("xiamen_bridge", "厦门大桥", "jimei", [("厦门大桥", {"highway": None})]),
    ("jimei_bridge", "集美大桥", "jimei", [("集美大桥", {"highway": None})]),
    ("xinglin_bridge", "杏林大桥", "jimei", [("杏林大桥", {"highway": None})]),
    ("sunlight_rock", "日光岩", "gulangyu", [("日光岩", {"tourism": "viewpoint"}), ("日光岩", {})]),
    ("shuzhuang", "菽庄花园", "gulangyu", [("菽庄花园", {})]),
    ("piano_museum", "钢琴博物馆", "gulangyu", [("鼓浪屿钢琴博物馆", {}), ("钢琴博物馆", {})]),
    ("gulang_stone", "鼓浪石", "gulangyu", [("鼓浪石", {})]),
    ("bagua", "八卦楼（鼓浪屿风琴博物馆）", "gulangyu", [("八卦楼", {}), ("鼓浪屿风琴博物馆", {"building": None})]),
    ("sanqiutian", "三丘田码头", "gulangyu", [("@ferry_terminal", "三丘田码头")]),
    ("neicuoao", "内厝澳码头", "gulangyu", [("@ferry_terminal", "内厝澳码头")]),
    ("longtou_road", "龙头路", "gulangyu", [("龙头路", {"highway": None})]),
    ("dongdu_terminal", "东渡客运码头", "huli", [("@ferry_terminal", "东渡客运码头")]),
    ("first_pier", "第一码头", "siming", [("@ferry_terminal", "第一码头")]),
    ("lundu", "厦门轮渡码头", "siming", [("@ferry_terminal", "厦门轮渡码头")]),
    ("xiamen_station", "厦门火车站", "siming", [("厦门", {"railway": "station", "_exact": True}), ("厦门火车站", {})]),
]
SPOTS = [("baicheng", "白城沙滩"), ("huandao_road", "环岛路"), ("zengcuoan", "曾厝垵"), ("huangcuo", "黄厝沙滩"), ("yefengzhai", "椰风寨"),
         ("guanyinshan", "观音山"), ("wuyuan_bay", "五缘湾"), ("haicang_bay_park", "海沧湾"), ("xinglin_bay", "杏林湾"), ("dadeng", "大嶝岛海岸")]
FERRY_MAP = [
    (732161922, "dongdu_sanqiutian", "东渡客运码头往返鼓浪屿三丘田码头", "东渡客运码头", "三丘田码头"),
    (732161923, "dongdu_neicuoao", "东渡客运码头往返鼓浪屿内厝澳码头", "东渡客运码头", "内厝澳码头"),
    (732161924, "lundu_sanqiutian", "厦门轮渡码头往返鼓浪屿三丘田码头", "厦门轮渡码头", "三丘田码头"),
    (732161932, "first_neicuoao", "第一码头往返鼓浪屿内厝澳码头（游客）", "第一码头", "内厝澳码头"),
    (1225336324, "songyu_neicuoao", "嵩屿客运码头往返鼓浪屿内厝澳码头", "嵩屿客运码头", "内厝澳码头"),
    (1223367069, "first_songyu", "第一码头往返嵩屿客运码头(公共交通航线)", "第一码头", "嵩屿客运码头"),
    (145411212, "lundu_piano", "厦门轮渡码头至鼓浪屿钢琴码头（居民专线）", "厦门轮渡码头", "钢琴码头"),
    (732244881, "dadeng_xiaodeng", None, "大嶝码头", "小嶝码头"),
]


def main():
    t0 = time.time()
    raw = pickle.load(open(CACHE / "raw.pkl", "rb"))
    roads = pickle.load(open(CACHE / "roads.pkl", "rb"))
    land = wkb.loads(pickle.load(open(CACHE / "land.pkl", "rb"))["land"])
    height = np.load(CACHE / "height.npy")
    sd_fine = np.load(CACHE / "sd_fine.npy").astype(np.float32)
    apt = roads["airport"]
    land_parts = list(land.geoms) if land.geom_type == "MultiPolygon" else [land]
    land_tree = STRtree(land_parts)

    def island_of(e, n):
        idx = land_tree.query(Point(e, n), predicate="intersects")
        return land_parts[int(idx[0])] if len(idx) else None

    def px_ring(xs, ys):
        return list(zip(((np.asarray(xs) - E_MIN) / DRES).tolist(), ((N_MAX - np.asarray(ys)) / DRES).tolist()))

    # ---------- districts
    dimg = Image.new("L", (DW, DH), 0)
    dd = ImageDraw.Draw(dimg)
    districts = []
    dgeom = {}
    for i, key in enumerate(DISTRICT_ORDER):
        info = raw["districts"][key]
        g = project_geom(wkb.loads(info["wkb"]))
        dgeom[key] = g
        for p in (list(g.geoms) if g.geom_type == "MultiPolygon" else [g]):
            dd.polygon(px_ring(*p.exterior.coords.xy), fill=i + 1)
        simp = g.simplify(60)
        outline = [[[R1(x), R1(-y)] for x, y in p.exterior.coords] for p in (list(simp.geoms) if simp.geom_type == "MultiPolygon" else [simp])]
        on_land = g.intersection(land)
        parts = [q for q in (list(on_land.geoms) if hasattr(on_land, "geoms") else [on_land]) if q.geom_type == "Polygon"]
        lp = max(parts, key=lambda q: q.area).representative_point()
        districts.append({"id": i + 1, "key": key, "name": info["name"], "osmRelation": info["rel"], "outline": outline, "label": [R1(lp.x), R1(-lp.y)],
                          "landAreaKm2": round(sum(q.area for q in parts) / 1e6, 1),
                          "boundaryNote": "OSM 关系缺少一段成员路径，缺口以直线闭合" if info["closed_by_straight_line"] else ""})

    named = []
    for nid, lon, lat, t in raw["nodes"]:
        if "name" in t:
            e, n = fwd(lon, lat)
            named.append({"name": t["name"], "e": e, "n": n, "t": t, "src": f"node/{nid}", "kind": "node", "area": 0.0})
    for a in raw["areas"]:
        t = a["tags"]
        if "name" not in t:
            continue
        g = project_geom(wkb.loads(a["wkb"]))
        rp = g.representative_point()
        named.append({"name": t["name"], "e": rp.x, "n": rp.y, "t": t, "src": ("way/" if a["way"] else "relation/") + str(a["id"]), "kind": "area", "area": g.area})
    for kind, wid, name, lon, lat, t in raw["named"]:
        e, n = fwd(lon, lat)
        named.append({"name": name, "e": e, "n": n, "t": t, "src": f"way/{wid}", "kind": "way", "area": 0.0})
    named = [r for r in named if E_MIN + 100 < r["e"] < E_MAX - 100 and N_MIN + 100 < r["n"] < N_MAX - 100]

    rock = next(r for r in named if r["name"] == "日光岩")
    gly = island_of(rock["e"], rock["n"])
    # 128 m 栅格会把岸边码头判到思明本岛：按岛屿轮廓外扩 160 m 栅格化（鹭江最窄处约 600 m，不会触及本岛）
    dd.polygon(px_ring(*gly.buffer(160).exterior.coords.xy), fill=7)
    c = gly.representative_point()
    districts.append({"id": 7, "key": "gulangyu", "name": "鼓浪屿", "parent": "siming", "outline": [[[R1(x), R1(-y)] for x, y in gly.simplify(8).exterior.coords]],
                      "label": [R1(c.x), R1(-c.y)], "landAreaKm2": round(gly.area / 1e6, 2), "boundaryNote": "由 OSM 海岸线闭合得到的岛屿轮廓；行政上属思明区"})
    dras = np.asarray(dimg, dtype=np.uint8).copy()
    write_pack(OUT / "districts.bin", {"kind": "districts", "width": DW, "height": DH, "cell": DRES, "originX": E_MIN, "originZ": -N_MAX}, {"d": dras})
    DKEYS = ["", *DISTRICT_ORDER, "gulangyu"]
    print("districts", [(d["name"], d["landAreaKm2"]) for d in districts])

    def district_of(e, n):
        ix, iy = int((e - E_MIN) / DRES), int((N_MAX - n) / DRES)
        if 0 <= ix < DW and 0 <= iy < DH:
            return DKEYS[dras[iy, ix]]
        return ""

    # ---------- ferry
    official = json.loads((LANDMARK_DIR / "ferry_official.json").read_text(encoding="utf-8"))
    off_by_title = {r["title"]: r for r in official["routes"]}
    fways = {r["id"]: r for r in raw["ferry_ways"]}
    gcx, gcy = gly.centroid.x, gly.centroid.y
    terminals, ferry_routes = {}, []

    def month_filter(note):
        m = re.search(r"(\d+)月?[至\-—](次年)?(\d+)月", note or "")
        if not m:
            return None
        a, b = int(m.group(1)), int(m.group(3))
        return [k for k in range(1, 13) if (a <= k <= b if a <= b else (k >= a or k <= b))]

    def conv(lst):
        out = []
        for d in lst:
            item = {"t": d["t"]}
            note = d.get("note", "")
            if note:
                item["note"] = note
            months = month_filter(note)
            if months:
                item["months"] = months
            if "周末" in note:
                item["weekendOnly"] = True
            out.append(item)
        return out

    for wid, rid, title, name_a, name_b in FERRY_MAP:
        rec = fways.get(wid)
        if rec is None:
            print("ferry way missing in OSM extract:", wid, rid)
            continue
        e, n = fwd(np.array([p[1] for p in rec["pts"]]), np.array([p[2] for p in rec["pts"]]))
        pts = np.column_stack([e, n])
        if rid != "dadeng_xiaodeng" and np.hypot(pts[0, 0] - gcx, pts[0, 1] - gcy) < np.hypot(pts[-1, 0] - gcx, pts[-1, 1] - gcy):
            pts = pts[::-1]
        if rid == "first_songyu" and pts[0, 0] < pts[-1, 0]:
            pts = pts[::-1]
        terminals.setdefault(name_a, pts[0])
        terminals.setdefault(name_b, pts[-1])
        route = {"id": rid, "name": f"{name_a} ⇄ {name_b}", "from": name_a, "to": name_b, "osmWay": wid, "osmName": rec["tags"].get("name"),
                 "pts": [[R1(x), R1(-y)] for x, y in pts], "lengthM": R1(np.hypot(np.diff(pts[:, 0]), np.diff(pts[:, 1])).sum()),
                 "estimatedGeometry": "fixme" in rec["tags"] or wid == 732161922}
        off = off_by_title.get(title) if title else None
        if off:
            route["official"] = {"title": off["title"], "url": off["url"], "published": off.get("published"), "hours": off.get("hours"), "fare": off.get("fare"),
                                 "durationMin": off.get("duration_min"), "audience": off["audience"], "out": conv(off["departures_out"]), "back": conv(off["departures_back"])}
            route["durationMin"] = off.get("duration_min") or 15
            route["scheduleSource"] = "official_snapshot" if off["departures_out"] else "official_hours_only"
        else:
            route["durationMin"] = max(8, round(route["lengthM"] / 1000 / 18 * 60))
            route["scheduleSource"] = "simulated"
        ferry_routes.append(route)
        print("ferry", rid, round(route["lengthM"]), "m", route["scheduleSource"], route["durationMin"], "min")
    ferry_terminals = [{"name": nm, "x": R1(p[0]), "z": R1(-p[1]), "district": "gulangyu" if nm in ("三丘田码头", "内厝澳码头", "钢琴码头") else district_of(p[0], p[1])} for nm, p in terminals.items()]

    # ---------- landmark resolver
    beaches = [{"geom": project_geom(wkb.loads(a["wkb"])), "id": a["id"], "way": a["way"]} for a in raw["areas"] if a["tags"].get("natural") == "beach"]
    wikidata = {}
    wd_path = LANDMARK_DIR / "wikidata.json"
    if wd_path.exists():
        for it in json.loads(wd_path.read_text(encoding="utf-8"))["items"]:
            if it["label"] and (it["query"] in it["label"] or it["label"] in it["query"]):
                wikidata[it["query"]] = it
    uu, org = np.array(apt["u"]), np.array(apt["origin"])

    def resolve(spec):
        key, disp, dist, queries = spec
        for q in queries:
            if q[0] == "@beach_near":
                anchor = next((r for r in named if r["name"] == q[1]), None) or next((r for r in named if q[1] in r["name"]), None)
                if anchor and beaches:
                    pt = Point(anchor["e"], anchor["n"])
                    b = min(beaches, key=lambda b: b["geom"].distance(pt))
                    gap = b["geom"].distance(pt)
                    if gap < 1500:
                        rp = b["geom"].representative_point()
                        return rp.x, rp.y, ("way/" if b["way"] else "relation/") + str(b["id"]), f"距 OSM 要素“{anchor['name']}”最近的 natural=beach 面（{round(gap)} m）", True
                continue
            if q[0] == "@ferry_terminal":
                if q[1] in terminals:
                    p = terminals[q[1]]
                    return p[0], p[1], "ferry route endpoint", "OSM 轮渡航线端点", False
                continue
            if q[0] == "@airport":
                p = org + uu * (120 if q[1] == "terminal" else -60)
                return p[0], p[1], "concept", "游戏模拟布局：以 OSM 两条在建跑道中线与地铁在建隧道终点为锚点", True
            if q[0] == "@largest":
                cands = [r for r in named if r["kind"] == "area" and r["t"].get("landuse") == q[1] and district_of(r["e"], r["n"]) == q[2]]
                if cands:
                    r = max(cands, key=lambda r: r["area"])
                    return r["e"], r["n"], r["src"], f"该区面积最大的具名 landuse={q[1]}：{r['name']}", True
                continue
            if q[0] == "@highest":
                g = dgeom[q[1]]
                minx, miny, maxx, maxy = g.bounds
                ix0, ix1 = max(4, int((minx - E_MIN) / CELL)), int((maxx - E_MIN) / CELL)
                iy0, iy1 = max(4, int((N_MAX - maxy) / CELL)), int((N_MAX - miny) / CELL)
                sub = height[iy0:iy1, ix0:ix1]
                for k in np.argsort(sub.ravel())[::-1][:6000:30]:
                    iy, ix = divmod(int(k), sub.shape[1])
                    e, n = E_MIN + (ix + ix0) * CELL, N_MAX - (iy + iy0) * CELL
                    if g.contains(Point(e, n)):
                        return e, n, "DEM", f"区内 DEM 最高点（约 {round(float(sub[iy, ix]))} m）", True
                continue
            if q[0] == "@coast_town":
                cands = []
                for r in named:
                    if r["t"].get("railway") == "station" and district_of(r["e"], r["n"]) == q[1]:
                        sdv = float(sample_grid(sd_fine, [r["e"]], [r["n"]], FINE)[0])
                        if 0 < sdv < 2500:
                            cands.append((sdv, r))
                if cands:
                    sdv, r = min(cands, key=lambda c: c[0])
                    return r["e"], r["n"], r["src"], f"区内距海岸最近的轨道站点：{r['name']}（{round(sdv)} m）", True
                continue
            pat, filt = q
            approx, exact = filt.get("_approx"), filt.get("_exact")
            cands = []
            for r in named:
                if not (r["name"] == pat if exact else pat in r["name"]):
                    continue
                ok = all(k.startswith("_") or (k in r["t"] if v is None else r["t"].get(k) == v) for k, v in filt.items())
                if not ok or (r["t"].get("highway") == "bus_stop" and filt.get("highway") != "bus_stop"):
                    continue
                d = district_of(r["e"], r["n"])
                d_ok = d == dist or (dist == "gulangyu" and d == "gulangyu")
                cands.append(((0 if d_ok else 1, 0 if r["name"] == pat else 1, {"area": 0, "way": 1, "node": 2}[r["kind"]], -r["area"]), r))
            if cands:
                r = min(cands, key=lambda c: c[0])[1]
                if r["kind"] == "way" and r["t"].get("highway"):
                    segs = [x for x in named if x["name"] == r["name"] and x["kind"] == "way" and abs(x["e"] - r["e"]) + abs(x["n"] - r["n"]) < 6000]
                    cx, cy = np.mean([s["e"] for s in segs]), np.mean([s["n"] for s in segs])
                    r2 = min(segs, key=lambda s: (s["e"] - cx) ** 2 + (s["n"] - cy) ** 2)
                    return r2["e"], r2["n"], r2["src"], f"OSM 同名路段 {len(segs)} 条的中心路段", False
                return r["e"], r["n"], r["src"], approx or f"OSM 要素“{r['name']}”", bool(approx)
        it = wikidata.get(disp)
        if it:
            e, n = fwd(it["lon"], it["lat"])
            return e, n, "wikidata/" + it["qid"], "Wikidata P625 坐标（CC0）", True
        return None

    landmarks, unresolved, lm_pos = [], [], {}
    for spec in LANDMARKS:
        res = resolve(spec)
        if res is None:
            unresolved.append({"key": spec[0], "name": spec[1], "district": spec[2], "reason": "OSM 与 Wikidata 均无可用坐标，未编造位置"})
            continue
        e, n, src, note, approx = res
        d = "gulangyu" if spec[2] == "gulangyu" else (district_of(e, n) or spec[2])
        lm_pos[spec[0]] = (e, n)
        lon, lat = inv(e, n)
        landmarks.append({"key": spec[0], "name": spec[1], "district": d, "expectedDistrict": spec[2], "x": R1(e), "z": R1(-n),
                          "lon": round(lon, 6), "lat": round(lat, 6), "source": src, "note": note, "approx": approx})
    print("landmarks", len(landmarks), "unresolved", [u["name"] for u in unresolved])
    print("district mismatch", [(m["name"], m["district"], m["expectedDistrict"]) for m in landmarks if m["district"] != m["expectedDistrict"]])
    print("approx", [(m["name"], m["note"]) for m in landmarks if m["approx"]])

    # ---------- POIs
    pois, seen = [], {}
    for r in named:
        cat = categorize(r["t"])
        if cat is None or r["t"].get("highway") == "bus_stop":
            continue
        key = (r["name"], cat)
        if any(abs(pe - r["e"]) + abs(pn - r["n"]) < 260 for pe, pn in seen.get(key, [])):
            continue
        seen.setdefault(key, []).append((r["e"], r["n"]))
        p = {"n": r["name"], "c": cat, "x": R1(r["e"]), "z": R1(-r["n"]), "d": district_of(r["e"], r["n"]), "s": r["src"]}
        if r["t"].get("name:en"):
            p["en"] = r["t"]["name:en"]
        if r["t"].get("cuisine"):
            p["cu"] = r["t"]["cuisine"]
        pois.append(p)
    bridges = {}
    for r in named:
        if r["kind"] == "way" and r["t"].get("bridge") == "yes" and r["t"].get("highway") in ("motorway", "trunk", "primary", "secondary") and "桥" in r["name"]:
            bridges.setdefault(r["name"], []).append(r)
    for name, segs in bridges.items():
        cx, cy = np.mean([s["e"] for s in segs]), np.mean([s["n"] for s in segs])
        s = min(segs, key=lambda s: (s["e"] - cx) ** 2 + (s["n"] - cy) ** 2)
        pois.append({"n": name, "c": "bridge", "x": R1(s["e"]), "z": R1(-s["n"]), "d": district_of(s["e"], s["n"]), "s": s["src"]})
    for m in landmarks:
        pois.append({"n": m["name"], "c": "landmark", "x": m["x"], "z": m["z"], "d": m["district"], "s": m["source"], "k": m["key"]})
    print("pois", len(pois), Counter(p["c"] for p in pois).most_common())

    # ---------- metro
    rails, stops = raw["rails"], raw["stops"]
    G, npos, nflag = {}, {}, {}

    def add_way(rec, cons):
        t = rec["tags"]
        fl = (1 if t.get("tunnel") == "yes" else 2 if t.get("bridge") in ("yes", "viaduct") else 0) | (4 if cons else 0)
        pts = rec["pts"]
        e, n = fwd(np.array([p[1] for p in pts]), np.array([p[2] for p in pts]))
        for i, p in enumerate(pts):
            npos[p[0]] = (float(e[i]), float(n[i]))
            nflag[p[0]] = fl
        for i in range(len(pts) - 1):
            w = float(np.hypot(e[i + 1] - e[i], n[i + 1] - n[i]))
            G.setdefault(pts[i][0], []).append((pts[i + 1][0], w, cons))
            G.setdefault(pts[i + 1][0], []).append((pts[i][0], w, cons))

    for rec in rails.values():
        t = rec["tags"]
        if t.get("railway") == "subway":
            add_way(rec, t.get("construction") == "yes")
        elif t.get("railway") == "construction" and (t.get("construction") == "subway" or "地铁" in (t.get("name") or "")):
            add_way(rec, True)
    gid = np.array(list(npos.keys()))
    gxy = np.array([npos[i] for i in gid])

    def snap(e, n, limit=200.0):
        d = np.hypot(gxy[:, 0] - e, gxy[:, 1] - n)
        k = int(np.argmin(d))
        return int(gid[k]) if d[k] < limit else None

    def path(a, b, allow_cons):
        dist, prev, pq = {a: 0.0}, {}, [(0.0, a)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == b:
                break
            if d > dist.get(u, 1e18):
                continue
            for v, w, cons in G.get(u, ()):
                if cons and not allow_cons:
                    continue
                nd = d + w
                if nd < dist.get(v, 1e18):
                    dist[v] = nd
                    prev[v] = u
                    heapq.heappush(pq, (nd, v))
        if b not in dist:
            return None
        out = [b]
        while out[-1] != a:
            out.append(prev[out[-1]])
        return out[::-1]

    def plen(pp):
        return float(sum(np.hypot(npos[a][0] - npos[b][0], npos[a][1] - npos[b][1]) for a, b in zip(pp[:-1], pp[1:])))

    def clean(nm):
        return nm[:-1] if len(nm) > 2 and nm.endswith("站") and not nm.endswith("北站") and nm != "厦门火车站" else nm

    station_nodes = [(sid, s) for sid, s in stops.items() if s[2].get("railway") == "station" and (s[2].get("station") == "subway" or s[2].get("subway") == "yes")]
    ent_xy = np.array([fwd(lon, lat) for nid, lon, lat, t in raw["nodes"] if t.get("railway") == "subway_entrance"])
    rel_by_ref, colours = {}, {}
    for r in raw["relations"]:
        t = r["tags"]
        if "厦门" not in (t.get("name") or ""):
            continue
        if t.get("colour") and t.get("ref"):
            colours[t["ref"]] = t["colour"]
        if t.get("route") == "subway":
            cnt = sum(1 for ty, ref, role in r["members"] if ty == "n" and "stop" in role)
            if cnt >= 2 and (t["ref"] not in rel_by_ref or cnt > rel_by_ref[t["ref"]][1]):
                rel_by_ref[t["ref"]] = (r, cnt)
    lines = []
    for ref in sorted(rel_by_ref):
        r = rel_by_ref[ref][0]
        seq = []
        for ty, mref, role in r["members"]:
            s = stops.get(mref) if ty == "n" and "stop" in role else None
            if not s:
                continue
            e, n = fwd(s[0], s[1])
            seq.append({"name": clean(s[2].get("name", "?")), "e": e, "n": n, "node": mref if mref in npos else snap(e, n), "inactive": "inactive" in role})
        track, tflag, offs, gaps = [(seq[0]["e"], seq[0]["n"])], [nflag.get(seq[0]["node"], 1)], [0], []
        for i in range(1, len(seq)):
            a, b = seq[i - 1], seq[i]
            pp = path(a["node"], b["node"], False) if a["node"] and b["node"] else None
            if pp and plen(pp) > np.hypot(b["e"] - a["e"], b["n"] - a["n"]) * 2.2 + 400:
                pp = None
            if pp:
                for nid in pp[1:]:
                    track.append(npos[nid])
                    tflag.append(nflag.get(nid, 1))
            else:
                gaps.append(f"{a['name']}-{b['name']}")
                track.append((b["e"], b["n"]))
                tflag.append(1)
            offs.append(len(track) - 1)
        km = sum(np.hypot(p[0] - q[0], p[1] - q[1]) for p, q in zip(track[:-1], track[1:])) / 1000
        lines.append({"ref": ref, "seq": seq, "track": track, "tflag": tflag, "offs": offs, "gaps": gaps, "rel": r["id"], "colour": colours.get(ref, "#888888")})
        print("line", ref, "stations", len(seq), "inactive", [s["name"] for s in seq if s["inactive"]], "pts", len(track), "km", round(km, 1), "straight gaps", gaps)

    line_nodes = {"3": [], "4": []}
    for rec in rails.values():
        for ref in line_nodes:
            if f"{ref}号线" in (rec["tags"].get("name") or ""):
                line_nodes[ref] += [p[0] for p in rec["pts"] if p[0] in npos]
    extensions = {}
    for ln in lines:
        if ln["ref"] not in ("3", "4"):
            continue
        ids = np.array(line_nodes[ln["ref"]])
        dd_ = np.hypot(np.array([npos[i][0] for i in ids]) - apt["origin"][0], np.array([npos[i][1] for i in ids]) - apt["origin"][1])
        if dd_.min() > 600:
            print("line", ln["ref"], "has no track end near the airport anchor")
            continue
        apt_end = int(ids[int(np.argmin(dd_))])
        best = None
        for term in (ln["seq"][0], ln["seq"][-1]):
            pp = path(term["node"], apt_end, True) if term["node"] else None
            if pp and (best is None or plen(pp) < best[1]):
                best = (pp, plen(pp), term)
        if not best:
            print("no construction path to airport for line", ln["ref"])
            continue
        pp, length, term = best
        geom = LineString([npos[i] for i in pp])
        known = {s["name"] for s in ln["seq"]}
        ext = []
        for sid, s in station_nodes:
            nm = clean(s[2].get("name", ""))
            e, n = fwd(s[0], s[1])
            if nm not in known and geom.distance(Point(e, n)) < 90:
                ext.append((geom.project(Point(e, n)), nm, e, n))
        ext.sort()
        end = npos[pp[-1]]
        extensions[ln["ref"]] = {
            "from": term["name"], "atHead": term is ln["seq"][0], "lengthM": R1(length),
            "track": [[R1(npos[i][0]), R1(-npos[i][1])] for i in pp], "tflag": [nflag.get(i, 5) for i in pp],
            "stations": [{"name": nm, "x": R1(e), "z": R1(-n), "along": R1(a), "osmStationNode": True} for a, nm, e, n in ext] +
                        [{"name": "翔安机场", "x": R1(end[0]), "z": R1(-end[1]), "along": R1(length), "osmStationNode": False}],
            "note": "OSM 中 railway=construction 或未纳入运营线路关系的轨道；仅在“机场正式投运模拟”情景运营。中间站按 OSM 车站节点距该轨道 90 m 以内推断（3、4 号线在此段并行），终点站名“翔安机场”为模拟站名。"}
        print("line", ln["ref"], "airport extension from", term["name"], "km", round(length / 1000, 1), "stations", [x[1] for x in ext] + ["翔安机场"],
              "has in-service segments", any(not (nflag.get(i, 4) & 4) for i in pp))

    def st_entrances(e, n):
        d = np.hypot(ent_xy[:, 0] - e, ent_xy[:, 1] - n)
        return [[R1(ent_xy[k, 0]), R1(-ent_xy[k, 1])] for k in np.argsort(d)[:4] if d[k] < 320]

    metro_lines = [{
        "ref": ln["ref"], "name": f"厦门轨道交通{ln['ref']}号线", "colour": ln["colour"], "osmRelation": ln["rel"],
        "stations": [{"name": s["name"], "x": R1(s["e"]), "z": R1(-s["n"]), "at": ln["offs"][i], "inService": not s["inactive"],
                      "district": district_of(s["e"], s["n"]), "entrances": st_entrances(s["e"], s["n"])} for i, s in enumerate(ln["seq"])],
        "track": [[R1(x), R1(-y)] for x, y in ln["track"]], "tflag": ln["tflag"], "straightGaps": ln["gaps"], "extension": extensions.get(ln["ref"]),
    } for ln in lines]
    on_lines = {s["name"] for ln in lines for s in ln["seq"]} | {s["name"] for x in extensions.values() for s in x["stations"]}
    other_stations = []
    for sid, s in station_nodes:
        nm = clean(s[2].get("name", ""))
        e, n = fwd(s[0], s[1])
        if nm not in on_lines and E_MIN < e < E_MAX and N_MIN < n < N_MAX:
            other_stations.append({"name": nm, "x": R1(e), "z": R1(-n), "district": district_of(e, n)})
    print("OSM subway stations not on an exported route relation:", [s["name"] for s in other_stations])
    cons_tracks = []
    for rec in rails.values():
        t = rec["tags"]
        if t.get("railway") == "construction" and (t.get("construction") == "subway" or "地铁" in (t.get("name") or "")):
            e, n = fwd(np.array([p[1] for p in rec["pts"]]), np.array([p[2] for p in rec["pts"]]))
            cons_tracks.append({"name": t.get("name", ""), "pts": [[R1(a), R1(-b)] for a, b in zip(e, n)]})

    # ---------- sunset spots
    coarse = sd_fine[::8, ::8]
    gy, gx = np.gradient(ndimage.gaussian_filter(coarse, 3), 128.0)
    spots = []
    for key, name in SPOTS:
        if key not in lm_pos:
            continue
        e, n = lm_pos[key]
        best = None
        for rad in range(0, 2400, 16):
            for ang in np.linspace(0, 2 * np.pi, 48, endpoint=False):
                pe, pn = e + rad * np.cos(ang), n + rad * np.sin(ang)
                if 6 < float(sample_grid(sd_fine, [pe], [pn], FINE)[0]) < 30 and float(sample_grid(height, [pe], [pn], CELL)[0]) < 9:
                    best = (pe, pn)
                    break
            if best:
                break
        pe, pn = best or (e, n)
        ix, iy = int((pe - E_MIN) / 128.0), int((N_MAX - pn) / 128.0)
        sea_az = (np.degrees(np.arctan2(-gx[iy, ix], gy[iy, ix])) + 360) % 360
        lon, lat = inv(pe, pn)
        spots.append({"key": key, "name": name, "x": R1(pe), "z": R1(-pn), "lon": round(lon, 6), "lat": round(lat, 6), "seawardAzimuth": R1(sea_az),
                      "movedToShoreM": R1(np.hypot(pe - e, pn - n)), "district": district_of(pe, pn)})
    print("spots", [(s["name"], s["seawardAzimuth"], s["movedToShoreM"]) for s in spots])

    # ---------- job anchors
    depots = []
    for dkey in DISTRICT_ORDER:
        cands = sorted([r for r in named if r["kind"] == "area" and r["t"].get("landuse") == "industrial" and district_of(r["e"], r["n"]) == dkey and r["area"] > 20000], key=lambda r: -r["area"])
        for r in cands[:3]:
            depots.append({"name": r["name"], "x": R1(r["e"]), "z": R1(-r["n"]), "district": dkey, "source": r["src"], "kind": "industrial"})
        for r in [r for r in named if r["t"].get("amenity") == "post_office" and district_of(r["e"], r["n"]) == dkey][:3]:
            depots.append({"name": r["name"], "x": R1(r["e"]), "z": R1(-r["n"]), "district": dkey, "source": r["src"], "kind": "post_office"})
    cg = apt["concept"]["cargo"]
    depots.append({"name": "机场货运区（模拟布局）", "x": R1(cg[0]), "z": R1(-cg[1]), "district": "xiangan", "source": "concept", "kind": "airport_cargo"})
    addresses = []
    for r in named:
        t = r["t"]
        if r["kind"] != "area":
            continue
        res = (t.get("landuse") == "residential" and r["area"] > 3000) or t.get("building") in ("apartments", "residential", "dormitory")
        campus = t.get("amenity") in ("university", "college")
        office = t.get("building") in ("office", "commercial") or t.get("landuse") in ("commercial", "retail") or t.get("amenity") == "hospital"
        if res or campus or office:
            addresses.append({"n": r["name"], "x": R1(r["e"]), "z": R1(-r["n"]), "d": district_of(r["e"], r["n"]), "k": "residential" if res else "campus" if campus else "office", "s": r["src"]})
    print("depots", len(depots), Counter(d["district"] for d in depots), "addresses", len(addresses), Counter(a["d"] for a in addresses))

    trees, tree_rows, signals = [], [], []
    palm_words = ("palm", "cocos", "roystonea", "phoenix", "washingtonia", "arec")
    for nid, lon, lat, t in raw["nodes"]:
        if t.get("natural") == "tree" or t.get("highway") == "traffic_signals":
            e, n = fwd(lon, lat)
            if not (E_MIN < e < E_MAX and N_MIN < n < N_MAX):
                continue
            if t.get("natural") == "tree":
                txt = (t.get("genus", "") + t.get("species", "") + t.get("leaf_type", "")).lower()
                trees.append([R1(e), R1(-n), 1 if any(k in txt for k in palm_words) else 0])
            else:
                signals.append([R1(e), R1(-n)])
    for rec in raw["tree_rows"]:
        e, n = fwd(np.array([p[1] for p in rec["pts"]]), np.array([p[2] for p in rec["pts"]]))
        tree_rows.append([[R1(a), R1(-b)] for a, b in zip(e, n)])
    aero = []
    for rec in raw["aero_lines"]:
        k = rec["tags"].get("aeroway")
        if k in ("runway", "taxiway", "taxilane"):
            e, n = fwd(np.array([p[1] for p in rec["pts"]]), np.array([p[2] for p in rec["pts"]]))
            aero.append({"k": k, "ref": rec["tags"].get("ref", ""), "cons": rec["tags"].get("construction") == "yes", "pts": [[R1(a), R1(-b)] for a, b in zip(e, n)]})

    def flip(v):
        if isinstance(v, list) and v and isinstance(v[0], (list, tuple)):
            return [[R1(p[0]), R1(-p[1])] for p in v]
        if isinstance(v, list):
            return [R1(v[0]), R1(-v[1])]
        return R1(v)

    airport = {
        "origin": flip(apt["origin"]), "u": [apt["u"][0], -apt["u"][1]], "v": [apt["v"][0], -apt["v"][1]],
        "bearingDeg": R1(apt["bearing_deg"]), "runwaySeparationM": R1(apt["runway_separation_m"]),
        "runways": [{"ref": r["ref"], "role": r["role"], "osmWay": r["osm_way"], "osmConstruction": r["construction"], "lengthM": R1(r["length_m"]), "pts": flip(r["pts"])} for r in apt["runways"]],
        "concept": {k: flip(v) for k, v in apt["concept"].items()},
        "note": "跑道、滑行道、工地范围、地铁在建轨道来自 OpenStreetMap；航站楼、GTC、车道边、货运区及全部室内为游戏模拟布局，并非真实平面。",
    }
    road_km = sum(float(np.hypot(np.diff(roads["x"][np.array(r[1])]), np.diff(roads["n"][np.array(r[1])])).sum()) for r in roads["rows"] if r[2] != 11) / 1000
    meta = {
        "projection": {"type": "tmerc", "lon0": LON0, "lat0": LAT0, "k": 1, "ellps": "WGS84", "proj4": PROJ4, "worldAxes": "x = east (m), z = -north (m), y = up (m)"},
        "bounds": {"minX": E_MIN, "maxX": E_MAX, "minZ": -N_MAX, "maxZ": -N_MIN},
        "osm": {"file": "fujian-latest.osm.pbf", "source": "https://download.geofabrik.de/asia/china/fujian.html", "replicationTimestamp": raw["header"]["timestamp"],
                "replicationSequence": raw["header"]["sequence"], "license": "ODbL 1.0", "attribution": "© OpenStreetMap contributors"},
        "stats": {**pickle.load(open(CACHE / "buildings_stats.pkl", "rb")), "pois": len(pois), "landmarks": len(landmarks), "landmarksUnresolved": len(unresolved), "roadKm": round(road_km)},
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }
    city = {"meta": meta, "districts": districts, "landmarks": landmarks, "landmarksUnresolved": unresolved, "pois": pois, "spots": spots,
            "metro": {"lines": metro_lines, "otherStations": other_stations, "constructionTracks": cons_tracks,
                      "note": "线路、站序、换乘关系取自 OSM route=subway 关系；inactive 成员标记为未运营；机场延伸段取自在建/未启用轨道，仅在“机场正式投运模拟”情景启用。"},
            "ferry": {"routes": ferry_routes, "terminals": ferry_terminals, "officialSource": official["source"], "retrievedAt": official["retrieved_at"],
                      "disclaimer": official["disclaimer"], "notices": [{"title": x["title"], "published": x["published"], "url": x["url"], "text": x["text"][:600]} for x in official["notices"][:8]],
                      "aliasNote": "OSM 中的“厦鼓码头”（邮轮中心旁）对应官网“东渡客运码头”；“嵩鼓码头”对应“嵩屿客运码头”。"},
            "airport": airport, "aeroways": aero, "jobs": {"depots": depots, "addresses": addresses}, "trees": trees, "treeRows": tree_rows, "signals": signals}
    size = write_json(OUT / "city.json", city)
    write_json(LANDMARK_DIR / "landmarks_resolved.json", {"landmarks": landmarks, "unresolved": unresolved}, indent=1)
    print("city.json", size, "road km", round(road_km), "done", round(time.time() - t0, 1))


if __name__ == "__main__":
    main()
