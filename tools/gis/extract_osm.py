import pickle
import sys
import time

import numpy as np
import osmium
from shapely import wkb
from shapely.geometry import LineString, Polygon
from shapely.ops import linemerge, polygonize, unary_union

from xl_common import CACHE, DISTRICTS, PBF, fwd, lonlat_bbox

ROAD_KEEP = {
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
    "service", "pedestrian", "footway", "path", "steps", "cycleway", "track", "motorway_link", "trunk_link",
    "primary_link", "secondary_link", "tertiary_link", "bus_guideway", "busway",
}
AREA_KEYS = ("building", "natural", "landuse", "leisure", "amenity", "tourism", "aeroway", "waterway", "place",
             "man_made", "historic", "railway", "shop", "office", "public_transport")
POI_KEYS = ("tourism", "historic", "leisure", "amenity", "shop", "railway", "aeroway", "natural", "place",
            "office", "man_made", "public_transport", "highway", "building", "landuse", "bridge", "waterway")
TAG_KEEP = ("name", "name:en", "ref", "highway", "lanes", "oneway", "bridge", "tunnel", "layer", "maxspeed",
            "access", "motor_vehicle", "foot", "bicycle", "junction", "lit", "area", "service", "surface",
            "motorroad", "railway", "construction", "building", "building:levels", "height", "min_height",
            "natural", "landuse", "leisure", "amenity", "tourism", "aeroway", "waterway", "place", "man_made",
            "historic", "shop", "office", "water", "width", "station", "subway", "public_transport", "cuisine",
            "wetland", "tidal", "sport", "religion", "route", "from", "to", "colour", "network", "state",
            "opening_date", "intermittent", "leaf_type", "genus", "species", "embankment", "covered", "ele",
            "wikidata", "addr:street", "addr:housenumber", "operator", "bus", "capacity", "attraction",
            "roof:shape", "building:part", "location", "usage", "boundary", "admin_level")


def keep_tags(t):
    return {k: t[k] for k in TAG_KEEP if k in t}


def main():
    t0 = time.time()
    w, s, e, n = lonlat_bbox(0.03)

    def inbox(lon, lat):
        return w < lon < e and s < lat < n

    raw = {
        "roads": [], "rails": {}, "coast": [], "waterways": [], "areas": [], "nodes": [], "tree_rows": [],
        "ferry_ways": [], "aero_lines": [], "relations": [], "stops": {}, "named": [], "barriers": [],
        "admin_rel": {}, "admin_ways": {},
    }
    need_admin_ways = set()
    for o in osmium.FileProcessor(str(PBF), osmium.osm.RELATION):
        t = o.tags
        if o.id in DISTRICTS:
            mem = [(m.type, m.ref, m.role) for m in o.members]
            raw["admin_rel"][o.id] = mem
            need_admin_ways.update(r for ty, r, ro in mem if ty == "w")
        name = t.get("name") or ""
        if (t.get("route") == "subway" and "厦门" in name) or t.get("route") == "ferry" or \
                (t.get("route_master") == "subway" and "厦门" in name) or t.get("public_transport") == "stop_area":
            raw["relations"].append({"id": o.id, "tags": dict(t), "members": [(m.type, m.ref, m.role) for m in o.members]})
    print("relations", len(raw["relations"]), "admin", len(raw["admin_rel"]), round(time.time() - t0, 1))

    fab = osmium.geom.WKBFactory()
    fp = osmium.FileProcessor(str(PBF)).with_locations().with_areas().with_filter(osmium.filter.EmptyTagFilter())
    stats = {"node": 0, "way": 0, "area": 0, "area_err": 0}
    for o in fp:
        t = o.tags
        if o.is_node():
            lon, lat = o.lon, o.lat
            if not inbox(lon, lat):
                continue
            stats["node"] += 1
            if t.get("railway") in ("stop", "station", "halt") or t.get("public_transport") in ("stop_position", "station"):
                raw["stops"][o.id] = (lon, lat, keep_tags(t))
            if any(k in t for k in POI_KEYS) or "name" in t:
                raw["nodes"].append((o.id, lon, lat, keep_tags(t)))
            continue
        if o.is_way():
            if o.id in need_admin_ways:
                raw["admin_ways"][o.id] = [(nd.lon, nd.lat) for nd in o.nodes if nd.location.valid()]
            hw = t.get("highway")
            rw = t.get("railway")
            is_coast = t.get("natural") == "coastline"
            is_ferry = t.get("route") == "ferry"
            ww = t.get("waterway")
            is_row = t.get("natural") == "tree_row"
            aero = t.get("aeroway")
            if not (hw or rw or is_coast or is_ferry or ww or is_row or aero or t.get("barrier") or "name" in t):
                continue
            try:
                pts = [(nd.ref, nd.lon, nd.lat) for nd in o.nodes if nd.location.valid()]
            except Exception:
                continue
            if len(pts) < 2 or not any(inbox(p[1], p[2]) for p in pts[:: max(1, len(pts) // 8)] + [pts[-1]]):
                continue
            stats["way"] += 1
            tags = keep_tags(t)
            rec = {"id": o.id, "pts": pts, "tags": tags}
            if hw in ROAD_KEEP and t.get("area") != "yes":
                raw["roads"].append(rec)
            if rw and t.get("area") != "yes" and rw not in ("platform", "station", "platform_edge"):
                raw["rails"][o.id] = rec
            if is_coast:
                raw["coast"].append(rec)
            if is_ferry:
                raw["ferry_ways"].append(rec)
            if ww in ("river", "canal", "stream", "drain", "ditch") :
                raw["waterways"].append(rec)
            if is_row:
                raw["tree_rows"].append(rec)
            if aero in ("runway", "taxiway", "taxilane", "jet_bridge", "parking_position"):
                raw["aero_lines"].append(rec)
            closed = pts[0][0] == pts[-1][0]
            if "name" in t and not closed:
                mid = pts[len(pts) // 2]
                raw["named"].append(("w", o.id, t["name"], mid[1], mid[2], tags))
            continue
        if o.is_area():
            if not any(k in t for k in AREA_KEYS) and "name" not in t:
                continue
            try:
                ring0 = next(iter(o.outer_rings()))
                nd0 = ring0[0]
                if not inbox(nd0.lon, nd0.lat):
                    continue
                geom = wkb.loads(fab.create_multipolygon(o), hex=True)
            except Exception:
                stats["area_err"] += 1
                continue
            stats["area"] += 1
            raw["areas"].append({"id": o.orig_id(), "way": o.from_way(), "wkb": geom.wkb, "tags": keep_tags(t)})
    print("pass done", stats, round(time.time() - t0, 1))

    districts = {}
    for rid, mem in raw["admin_rel"].items():
        lines = [LineString(raw["admin_ways"][r]) for ty, r, ro in mem if ty == "w" and r in raw["admin_ways"] and len(raw["admin_ways"][r]) > 1]
        missing = [r for ty, r, ro in mem if ty == "w" and r not in raw["admin_ways"]]
        merged = linemerge(lines)
        parts = list(merged.geoms) if merged.geom_type == "MultiLineString" else [merged]
        closing = []
        opens = [p for p in parts if not p.is_ring]
        if len(opens) == 1:
            closing.append(LineString([opens[0].coords[-1], opens[0].coords[0]]))
        polys = list(polygonize(unary_union(parts + closing)))
        poly = unary_union(polys)
        districts[DISTRICTS[rid][0]] = {"wkb": poly.wkb, "missing_ways": missing, "closed_by_straight_line": bool(closing), "name": DISTRICTS[rid][1], "rel": rid}
        print(DISTRICTS[rid][1], "missing", missing, "closed", bool(closing), "area_deg2", round(poly.area, 5), poly.geom_type)
    raw["districts"] = districts
    del raw["admin_ways"], raw["admin_rel"]

    r = osmium.io.Reader(str(PBF))
    h = r.header()
    raw["header"] = {"timestamp": h.get("osmosis_replication_timestamp"), "sequence": h.get("osmosis_replication_sequence_number"), "generator": h.get("generator")}
    r.close()
    for k, v in raw.items():
        if hasattr(v, "__len__"):
            print(" ", k, len(v))
    with open(CACHE / "raw.pkl", "wb") as f:
        pickle.dump(raw, f, protocol=pickle.HIGHEST_PROTOCOL)
    print("saved", round(time.time() - t0, 1))


if __name__ == "__main__":
    main()
