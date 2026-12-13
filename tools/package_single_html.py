import base64
import gzip
import json
import os
import re
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT / "frontend"
DIST_SINGLE = FRONTEND_DIR / "dist-single"
RELEASE_DIR = ROOT / "release"
VERSION = json.loads((FRONTEND_DIR / "package.json").read_text(encoding="utf-8"))["version"]
OUT_HTML = RELEASE_DIR / f"Xialifornia-Playtest-v{VERSION}.html"

MIME_MAP = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".bin": "application/octet-stream",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".wasm": "application/wasm",
}

WORKER_SHIM = r"""
const __xlVfsBlobs = new Promise((resolve) => {
  const onInit = (ev) => {
    if (ev.data && ev.data.__xlVfsInit) {
      self.removeEventListener("message", onInit);
      if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
      resolve(ev.data.blobs || Object.create(null));
    }
  };
  self.addEventListener("message", onInit);
});
const __xlOrigFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const raw = typeof input === "string" ? input : (input && input.url) || String(input || "");
  if (!raw.startsWith("blob:") && !raw.startsWith("data:")) {
    const clean = raw.split(/[?#]/)[0];
    const m = clean.match(/(\/(?:data|models)\/.+)$/) || (/^(?:data|models)\//.test(clean) ? [null, "/" + clean] : null);
    if (m) {
      const key = decodeURIComponent(m[1]);
      const blobs = await __xlVfsBlobs;
      const b = blobs[key];
      if (b) {
        return new Response(b, {
          status: 200,
          headers: { "Content-Type": b.type || "application/octet-stream", "Content-Length": String(b.size) },
        });
      }
    }
  }
  return __xlOrigFetch(input, init);
};
"""

BOOTSTRAP_JS = r"""
(async function () {
  const splash = document.getElementById("xl-boot");
  const msgEl = document.getElementById("xl-boot-msg");
  const setMsg = (t) => { if (msgEl) msgEl.textContent = t; };

  try {
    try {
      localStorage.setItem("__xl_probe", "1");
      localStorage.removeItem("__xl_probe");
    } catch {
      const mem = new Map();
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        value: {
          getItem: (k) => (mem.has(String(k)) ? mem.get(String(k)) : null),
          setItem: (k, v) => { mem.set(String(k), String(v)); },
          removeItem: (k) => { mem.delete(String(k)); },
          clear: () => { mem.clear(); },
          key: (i) => Array.from(mem.keys())[i] ?? null,
          get length() { return mem.size; },
        },
      });
    }

    if (typeof DecompressionStream === "undefined") {
      throw new Error("当前浏览器版本过旧，不支持 DecompressionStream。请使用最新版 Chrome 或 Microsoft Edge 打开。");
    }

    setMsg("正在解压离线资源包（35 MB 厦门地理数据与 3D 模型）…");
    const packEl = document.getElementById("xl-pack");
    const b64 = (packEl ? packEl.textContent : "").replace(/\s+/g, "");
    if (packEl) packEl.textContent = "";

    let gzStream;
    try {
      const res = await fetch("data:application/octet-stream;base64," + b64);
      gzStream = res.body;
    } catch {
      const binStr = atob(b64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      gzStream = new Blob([bytes]).stream();
    }

    const rawBuf = await new Response(gzStream.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const dv = new DataView(rawBuf);
    const headerLen = dv.getUint32(0, true);
    const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(rawBuf, 4, headerLen)));

    const vfs = new Map();
    const dataBlobs = Object.create(null);
    const blobUrls = new Map();
    let offset = 4 + headerLen;
    for (const [path, mime, size] of manifest) {
      const blob = new Blob([new Uint8Array(rawBuf, offset, size)], { type: mime });
      offset += size;
      vfs.set(path, blob);
      if (path.startsWith("/data/")) dataBlobs[path] = blob;
    }

    function resolveVfsPath(raw) {
      const s = typeof raw === "string" ? raw : (raw && raw.url) || String(raw || "");
      if (!s || s.startsWith("blob:") || s.startsWith("data:")) return null;
      const clean = s.split(/[?#]/)[0];
      const m = clean.match(/(\/(?:data|models)\/.+)$/);
      if (m) {
        const p = decodeURIComponent(m[1]);
        if (vfs.has(p)) return p;
      }
      if (/^(?:data|models)\//.test(clean)) {
        const p = "/" + decodeURIComponent(clean);
        if (vfs.has(p)) return p;
      }
      return null;
    }

    function getBlobUrl(path) {
      let u = blobUrls.get(path);
      if (!u) {
        u = URL.createObjectURL(vfs.get(path));
        blobUrls.set(path, u);
      }
      return u;
    }

    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const key = resolveVfsPath(input);
      if (key) {
        const b = vfs.get(key);
        return new Response(b, {
          status: 200,
          headers: { "Content-Type": b.type || "application/octet-stream", "Content-Length": String(b.size) },
        });
      }
      return origFetch(input, init);
    };

    const imgSrcDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (imgSrcDesc && imgSrcDesc.set) {
      Object.defineProperty(HTMLImageElement.prototype, "src", {
        configurable: true,
        enumerable: imgSrcDesc.enumerable,
        get: imgSrcDesc.get,
        set(val) {
          const key = resolveVfsPath(val);
          return imgSrcDesc.set.call(this, key ? getBlobUrl(key) : val);
        },
      });
    }
    const origSetAttr = HTMLImageElement.prototype.setAttribute;
    HTMLImageElement.prototype.setAttribute = function (name, val) {
      if (String(name).toLowerCase() === "src") {
        const key = resolveVfsPath(val);
        if (key) return origSetAttr.call(this, name, getBlobUrl(key));
      }
      return origSetAttr.call(this, name, val);
    };

    const workerBlobUrl = URL.createObjectURL(vfs.get("/__app__/worker.js"));
    window.__XL_WORKER_URL = workerBlobUrl;

    const NativeWorker = window.Worker;
    window.Worker = function (scriptURL, options) {
      const s = String(scriptURL || "");
      const isChunkWorker = s === workerBlobUrl || s.includes("chunk.worker");
      let opts = options;
      if (isChunkWorker && opts && opts.type === "module") {
        opts = Object.assign({}, opts, { type: "classic" });
      }
      const w = new NativeWorker(isChunkWorker ? workerBlobUrl : scriptURL, opts);
      if (isChunkWorker) {
        w.postMessage({ __xlVfsInit: true, blobs: dataBlobs });
      }
      return w;
    };
    window.Worker.prototype = NativeWorker.prototype;

    setMsg("正在启动 3D 引擎…");
    const mainBlobUrl = URL.createObjectURL(vfs.get("/__app__/index.js"));
    await import(mainBlobUrl);
    if (splash) splash.remove();
  } catch (err) {
    console.error("[Xialifornia SingleHTML Boot Error]", err);
    if (msgEl) {
      msgEl.style.color = "#ff8f8f";
      msgEl.textContent = "启动失败：" + (err && err.message ? err.message : String(err));
    }
  }
})();
"""


def build_single_dist() -> None:
    env = os.environ.copy()
    env["XL_SINGLEFILE"] = "1"
    cmd = ["npx.cmd" if os.name == "nt" else "npx", "vite", "build"]
    print("Running single-chunk Vite build...")
    subprocess.run(cmd, cwd=FRONTEND_DIR, env=env, check=True)


def main() -> int:
    if "--skip-build" not in sys.argv:
        build_single_dist()

    assets_dir = DIST_SINGLE / "assets"
    if not assets_dir.is_dir():
        print(f"[ERROR] Missing {assets_dir}", file=sys.stderr)
        return 1

    js_files = sorted(assets_dir.glob("index-*.js"))
    worker_files = sorted(assets_dir.glob("chunk.worker-*.js"))
    css_files = sorted(assets_dir.glob("index-*.css"))
    if len(js_files) != 1 or len(worker_files) != 1 or len(css_files) != 1:
        print(f"[ERROR] Unexpected assets: js={js_files}, worker={worker_files}, css={css_files}", file=sys.stderr)
        return 1

    main_js = js_files[0].read_text(encoding="utf-8")
    worker_js = worker_files[0].read_text(encoding="utf-8")
    css_text = css_files[0].read_text(encoding="utf-8")

    # Replace `new URL("/assets/chunk.worker-xxxx.js",import.meta.url)` with `window.__XL_WORKER_URL`
    worker_url_re = re.compile(r'new URL\(["\']/assets/chunk\.worker-[^"\']+\.js["\']\s*,\s*import\.meta\.url\)')
    main_js_patched, n_rep = worker_url_re.subn("window.__XL_WORKER_URL", main_js)
    if n_rep != 1:
        print(f"[ERROR] Expected 1 worker URL replacement, got {n_rep}", file=sys.stderr)
        return 1

    full_worker_js = WORKER_SHIM.lstrip() + "\n" + worker_js

    entries: list[tuple[str, str, bytes]] = [
        ("/__app__/index.js", "application/javascript; charset=utf-8", main_js_patched.encode("utf-8")),
        ("/__app__/worker.js", "application/javascript; charset=utf-8", full_worker_js.encode("utf-8")),
    ]

    for folder in ("data", "models"):
        base = DIST_SINGLE / folder
        if not base.is_dir():
            print(f"[ERROR] Missing {base}", file=sys.stderr)
            return 1
        for p in sorted(base.rglob("*")):
            if p.is_file():
                rel = "/" + p.relative_to(DIST_SINGLE).as_posix()
                mime = MIME_MAP.get(p.suffix.lower(), "application/octet-stream")
                entries.append((rel, mime, p.read_bytes()))

    manifest = [[path, mime, len(data)] for path, mime, data in entries]
    header_bytes = json.dumps(manifest, separators=(",", ":")).encode("utf-8")

    raw_parts = [struct.pack("<I", len(header_bytes)), header_bytes]
    raw_parts.extend(data for _, _, data in entries)
    raw_blob = b"".join(raw_parts)

    print(f"Compressing {len(entries)} files ({len(raw_blob) / 1048576:.2f} MB raw) with gzip...")
    gz_blob = gzip.compress(raw_blob, compresslevel=9)
    b64_text = base64.b64encode(gz_blob).decode("ascii")

    favicon = (
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E"
        "%3Crect width='64' height='64' rx='14' fill='%23ff7a3c'/%3E"
        "%3Ccircle cx='32' cy='34' r='14' fill='%23ffd23a'/%3E"
        "%3Crect y='40' width='64' height='24' fill='%231b5e8c'/%3E%3C/svg%3E"
    )

    # Escape any accidental </style> in CSS
    safe_css = css_text.replace("</style>", "<\\/style>")

    html = f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="{favicon}" />
  <title>XIALIFORNIA 厦利福尼亚（单文件离线试玩版）</title>
  <style>{safe_css}</style>
  <style>
    #xl-boot{{position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(circle at 50% 35%,#14283e,#070f19 72%);color:#e8f4ff;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;text-align:center;padding:24px}}
    #xl-boot h1{{margin:0;font-size:28px;letter-spacing:.14em;background:linear-gradient(90deg,#ffd25a,#ff7a3c);-webkit-background-clip:text;color:transparent}}
    #xl-boot p{{margin:0;font-size:14px;color:#b8d4ea}}
  </style>
</head>
<body>
  <div id="xl-boot">
    <h1>XIALIFORNIA 厦利福尼亚</h1>
    <p id="xl-boot-msg">正在初始化单文件离线环境…</p>
  </div>
  <canvas id="game"></canvas>
  <div id="root"></div>
  <script type="application/octet-stream" id="xl-pack">{b64_text}</script>
  <script>{BOOTSTRAP_JS}</script>
</body>
</html>
"""

    RELEASE_DIR.mkdir(parents=True, exist_ok=True)
    OUT_HTML.write_text(html, encoding="utf-8")
    html_mb = OUT_HTML.stat().st_size / 1048576
    gz_mb = len(gz_blob) / 1048576
    print(f"Created single-file HTML: {OUT_HTML} ({html_mb:.2f} MB total; gzip payload {gz_mb:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
