import json
import math
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import numpy as np
from PIL import Image

from xl_common import TERRAIN_DIR, lonlat_bbox

ZOOM = 12
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"


def tile_xy(lon, lat, z):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


def fetch(args):
    x, y = args
    path = TERRAIN_DIR / "tiles" / f"{ZOOM}_{x}_{y}.png"
    if path.exists() and path.stat().st_size > 100:
        return path
    for attempt in range(4):
        try:
            with urllib.request.urlopen(URL.format(z=ZOOM, x=x, y=y), timeout=40) as r:
                data = r.read()
            path.write_bytes(data)
            return path
        except Exception as ex:
            time.sleep(1 + attempt)
            err = ex
    raise RuntimeError(f"tile {x},{y}: {err}")


def main():
    (TERRAIN_DIR / "tiles").mkdir(parents=True, exist_ok=True)
    w, s, e, n = lonlat_bbox(0.02)
    x0, y0 = tile_xy(w, n, ZOOM)
    x1, y1 = tile_xy(e, s, ZOOM)
    xs = range(int(x0), int(x1) + 1)
    ys = range(int(y0), int(y1) + 1)
    jobs = [(x, y) for y in ys for x in xs]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(fetch, jobs))
    mosaic = np.zeros((len(ys) * 256, len(xs) * 256), dtype=np.float32)
    for x, y in jobs:
        im = np.asarray(Image.open(TERRAIN_DIR / "tiles" / f"{ZOOM}_{x}_{y}.png").convert("RGB"), dtype=np.float32)
        elev = im[:, :, 0] * 256.0 + im[:, :, 1] + im[:, :, 2] / 256.0 - 32768.0
        mosaic[(y - ys[0]) * 256:(y - ys[0] + 1) * 256, (x - xs[0]) * 256:(x - xs[0] + 1) * 256] = elev
    np.save(TERRAIN_DIR / "dem_mosaic.npy", mosaic)
    meta = {
        "source": "Mapzen Terrain Tiles (terrarium) on AWS Open Data", "url": URL, "zoom": ZOOM,
        "tile_x0": xs[0], "tile_y0": ys[0], "tiles_x": len(xs), "tiles_y": len(ys),
        "retrieved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "min": float(mosaic.min()), "max": float(mosaic.max()),
    }
    (TERRAIN_DIR / "dem_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(meta)


if __name__ == "__main__":
    main()
