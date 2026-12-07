"""Xiang'an airport concept frame.

Only the runways, taxiways, construction boundary and the metro construction
track come from OpenStreetMap. Terminal, GTC, kerb roads, cargo area and all
interiors are a *game simulation layout* anchored to those OSM features.
"""
import math

import numpy as np

from xl_common import fwd

RUNWAY_REFS = ("07/25", "06/24")


def _proj(pts):
    e, n = fwd(np.array([p[1] for p in pts]), np.array([p[2] for p in pts]))
    return np.column_stack([e, n])


def layout(raw):
    runways = []
    for rec in raw["aero_lines"]:
        t = rec["tags"]
        if t.get("aeroway") == "runway" and t.get("ref") in RUNWAY_REFS:
            p = _proj(rec["pts"])
            runways.append({"ref": t["ref"], "osm_way": rec["id"], "pts": p, "construction": t.get("construction") == "yes"})
    if len(runways) != 2:
        raise RuntimeError("expected two Xiang'an runways in OSM extract")
    north = max(runways, key=lambda r: r["pts"][:, 1].mean())
    south = min(runways, key=lambda r: r["pts"][:, 1].mean())
    d = north["pts"][-1] - north["pts"][0]
    if d[0] < 0:
        d = -d
    u = d / np.linalg.norm(d)
    v = np.array([-u[1], u[0]])
    ends = []
    for rec in raw["rails"].values():
        t = rec["tags"]
        if t.get("railway") == "construction" and t.get("construction") == "subway" and t.get("tunnel") == "yes":
            p = _proj(rec["pts"])
            for q in (p[0], p[-1]):
                ends.append(q)
    mid = (north["pts"].mean(axis=0) + south["pts"].mean(axis=0)) / 2
    ends = np.array(ends)
    dist = np.hypot(ends[:, 0] - mid[0], ends[:, 1] - mid[1])
    near = ends[dist < 600]
    if len(near) == 0:
        raise RuntimeError("no metro construction terminus near airport midline")
    east = near[np.argsort(-(near @ u))[:4]]
    origin = east.mean(axis=0)
    sep = abs((north["pts"].mean(axis=0) - south["pts"].mean(axis=0)) @ v)

    def uv(a, b):
        p = origin + u * a + v * b
        return [float(p[0]), float(p[1])]

    loop = [uv(-190, -340), uv(165, -340), uv(165, 340), uv(-190, 340), uv(-190, -340)]
    approach_end = uv(-190, 0)
    approach_start = uv(-760, 0)
    cargo = uv(-520, -760)
    cargo_road = [uv(-560, 0), uv(-560, -380), cargo]
    return {
        "origin": [float(origin[0]), float(origin[1])],
        "u": [float(u[0]), float(u[1])],
        "v": [float(v[0]), float(v[1])],
        "bearing_deg": float(math.degrees(math.atan2(u[0], u[1]))),
        "runway_separation_m": float(sep),
        "runways": [
            {"ref": r["ref"], "osm_way": r["osm_way"], "role": "north" if r is north else "south",
             "construction": r["construction"], "pts": r["pts"].tolist(),
             "length_m": float(np.hypot(*np.diff(r["pts"], axis=0).T).sum())}
            for r in (north, south)
        ],
        "concept": {
            "loop": loop, "approach": [approach_start, uv(-560, 0), approach_end], "cargo_road": cargo_road, "cargo": cargo,
            "apron": [uv(215, -980), uv(1250, -980), uv(1250, 980), uv(215, 980)],
            "landside": [uv(-640, -420), uv(215, -420), uv(215, 420), uv(-640, 420)],
            "cargo_pad": [uv(-720, -960), uv(-320, -960), uv(-320, -560), uv(-720, -560)],
        },
    }
