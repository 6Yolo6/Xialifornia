import json
import struct
from pathlib import Path

import numpy as np
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[2]
PBF = ROOT / "data" / "osm" / "fujian-latest.osm.pbf"
OUT = ROOT / "frontend" / "public" / "data"
CACHE = ROOT / "data" / "processed"
TERRAIN_DIR = ROOT / "data" / "terrain"
LANDMARK_DIR = ROOT / "data" / "landmarks"

LON0, LAT0 = 118.10, 24.52
PROJ4 = f"+proj=tmerc +lat_0={LAT0} +lon_0={LON0} +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs"
_FWD = Transformer.from_crs("EPSG:4326", PROJ4, always_xy=True)
_INV = Transformer.from_crs(PROJ4, "EPSG:4326", always_xy=True)

CHUNK = 4096.0
CELL = 32.0
FINE = 16.0
TILE = 1024.0
E_MIN, E_MAX = -6 * CHUNK, 9 * CHUNK
N_MIN, N_MAX = -4 * CHUNK, 11 * CHUNK
WORLD_W = E_MAX - E_MIN
WORLD_H = N_MAX - N_MIN
GRID_W = int(WORLD_W / CELL) + 1
GRID_H = int(WORLD_H / CELL) + 1
FINE_W = int(WORLD_W / FINE)
FINE_H = int(WORLD_H / FINE)
TILES_X = int(WORLD_W / TILE)
TILES_Z = int(WORLD_H / TILE)
HEIGHT_UNIT = 0.05
SEA_HIGH = 1.0

DISTRICTS = {
    3243085: ("siming", "思明区"),
    3243083: ("huli", "湖里区"),
    3243084: ("jimei", "集美区"),
    3243082: ("haicang", "海沧区"),
    3243086: ("tongan", "同安区"),
    3243087: ("xiangan", "翔安区"),
}
DISTRICT_ORDER = ["siming", "huli", "jimei", "haicang", "tongan", "xiangan"]


def fwd(lon, lat):
    return _FWD.transform(lon, lat)


def inv(e, n):
    return _INV.transform(e, n)


def lonlat_bbox(margin=0.02):
    corners = [inv(E_MIN, N_MIN), inv(E_MIN, N_MAX), inv(E_MAX, N_MIN), inv(E_MAX, N_MAX)]
    lons = [c[0] for c in corners]
    lats = [c[1] for c in corners]
    return min(lons) - margin, min(lats) - margin, max(lons) + margin, max(lats) + margin


def to_fine_px(e, n):
    return (np.asarray(e) - E_MIN) / FINE, (N_MAX - np.asarray(n)) / FINE


def sample_grid(grid, e, n, res, clamp=True):
    e = np.asarray(e, dtype=np.float64)
    n = np.asarray(n, dtype=np.float64)
    fx = (e - E_MIN) / res
    fy = (N_MAX - n) / res
    h, w = grid.shape
    fx = np.clip(fx, 0, w - 1.001)
    fy = np.clip(fy, 0, h - 1.001)
    ix = fx.astype(np.int64)
    iy = fy.astype(np.int64)
    tx = fx - ix
    ty = fy - iy
    a = grid[iy, ix]
    b = grid[iy, ix + 1]
    c = grid[iy + 1, ix]
    d = grid[iy + 1, ix + 1]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


def sample_nearest(grid, e, n, res):
    fx = ((np.asarray(e) - E_MIN) / res).astype(np.int64)
    fy = ((N_MAX - np.asarray(n)) / res).astype(np.int64)
    h, w = grid.shape
    return grid[np.clip(fy, 0, h - 1), np.clip(fx, 0, w - 1)]


def write_pack(path, header, sections):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    meta = dict(header)
    meta["sections"] = {}
    offset = 0
    blobs = []
    for name, arr in sections.items():
        arr = np.ascontiguousarray(arr)
        raw = arr.tobytes()
        pad = (-len(raw)) % 8
        meta["sections"][name] = {"dtype": arr.dtype.name, "offset": offset, "length": int(arr.size)}
        blobs.append(raw + b"\0" * pad)
        offset += len(raw) + pad
    head = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    head += b" " * ((-(len(head) + 8)) % 8)
    with open(path, "wb") as f:
        f.write(b"XLPK")
        f.write(struct.pack("<I", len(head)))
        f.write(head)
        for blob in blobs:
            f.write(blob)
    return path.stat().st_size


def write_json(path, obj, indent=None):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":") if indent is None else None, indent=indent)
    return path.stat().st_size


def hash01(*vals):
    h = 2166136261
    for v in vals:
        h ^= int(v) & 0xFFFFFFFF
        h = (h * 16777619) & 0xFFFFFFFF
        h ^= h >> 13
        h = (h * 0x5BD1E995) & 0xFFFFFFFF
        h ^= h >> 15
    return h / 4294967296.0
