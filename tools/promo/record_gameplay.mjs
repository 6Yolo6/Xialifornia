// 实机 1080p 游戏录屏脚本（支持 --frame-step 绝对零卡顿逐帧锁帧模式 & --realtime 实时高帧率模式）
// 用法示例：
//   node tools/promo/record_gameplay.mjs --frame-step --fps 60 --quality ultra
//   node tools/promo/record_gameplay.mjs --realtime   --fps 60 --quality ultra
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const FRONTEND = path.join(ROOT, "frontend");
const OUT_DIR = path.join(ROOT, "tools", "promo", "work", "clips");
fs.mkdirSync(OUT_DIR, { recursive: true });

const require = createRequire(path.join(FRONTEND, "package.json"));
const puppeteer = require("puppeteer-core");

function getArg(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const FPS = Math.max(24, Math.min(60, Number(getArg("--fps", "30")) || 30));
const QUALITY = getArg("--quality", "high");
const FRAME_STEP = process.argv.includes("--frame-step") || !process.argv.includes("--realtime");
const PREVIEW_PORT = Number(getArg("--port", "5179")) || 5179;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}/`;

function findBrowser() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === "win32"
    ? [
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        `${process.env.LOCALAPPDATA || ""}/Google/Chrome/Application/chrome.exe`,
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
      ]
    : process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
      : [
          "/usr/bin/google-chrome",
          "/usr/bin/google-chrome-stable",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/usr/bin/microsoft-edge",
        ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  throw new Error("未检测到 Chrome 或 Edge 浏览器，请设置环境变量 CHROME_PATH 指向浏览器可执行文件。");
}

const CHROME = findBrowser();
console.log(`[promo-record] browser=${CHROME}`);
console.log(`[promo-record] mode=${FRAME_STEP ? "frame-step (ZERO-STUTTER)" : "realtime (MediaRecorder)"} fps=${FPS} quality=${QUALITY}`);

async function waitServer(url, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

const receiver = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  if (req.method === "POST" && req.url?.startsWith("/save")) {
    const u = new URL(req.url, "http://127.0.0.1");
    const name = path.basename(u.searchParams.get("name") || "clip.webm");
    const dst = path.join(OUT_DIR, name);
    const ws = fs.createWriteStream(dst);
    req.pipe(ws);
    ws.on("finish", () => {
      const sz = fs.statSync(dst).size;
      console.log(`  [saved] ${name} (${(sz / 1048576).toFixed(2)} MB)`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, size: sz }));
    });
    ws.on("error", (err) => { res.writeHead(500); res.end(String(err)); });
    return;
  }
  res.writeHead(404);
  res.end("not found");
});

await new Promise((resolve) => receiver.listen(0, "127.0.0.1", resolve));
const uploadBase = `http://127.0.0.1:${receiver.address().port}/save`;

const viteCli = path.join(path.dirname(require.resolve("vite/package.json")), "bin", "vite.js");
const server = spawn(process.execPath, [viteCli, "preview", "--host", "127.0.0.1", "--port", String(PREVIEW_PORT), "--strictPort"], {
  cwd: FRONTEND,
  stdio: ["ignore", "ignore", "pipe"],
  windowsHide: true,
});
let serverError = "";
server.stderr.on("data", (data) => { serverError += data.toString(); });
server.on("error", (error) => { serverError += error.message; });

// 清理旧的同类扩展名避免混淆
function cleanOldClip(baseName) {
  for (const ext of [".mp4", ".webm"]) {
    const p = path.join(OUT_DIR, baseName + ext);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

let browser;
try {
  if (!(await waitServer(PREVIEW_URL, 30000))) {
    throw new Error(`Vite preview did not start on ${PREVIEW_URL}: ${serverError}`);
  }

  const launchArgs = [
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--enable-webgl",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--window-size=1920,1080",
    "--mute-audio",
  ];
  if (process.platform === "win32") launchArgs.push("--use-angle=d3d11");

  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    defaultViewport: { width: 1920, height: 1080 },
    protocolTimeout: 600000,
    args: launchArgs,
  });

  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("[pageerror]", e.message));

  await page.evaluateOnNewDocument((q) => {
    localStorage.setItem("xl-quality", q);
  }, QUALITY);

  await page.goto(PREVIEW_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__xl && document.querySelector(".menu"), { timeout: 180000 });

  await page.evaluate(() => {
    window.__xl.start("new");
    window.__xl.showPerf = false;
  });

  await page.waitForFunction(() => window.__xl.sys.landmarks.heroModels.length >= 33, { timeout: 120000 });

  const settle = async (ms = 2000) => {
    await page.waitForFunction(() => {
      const g = window.__xl;
      return g.chunks.nearReady(g.player.pos.x, g.player.pos.z) && g.chunks.stats.pending === 0;
    }, { timeout: 60000, polling: 250 }).catch(() => {});
    await new Promise((r) => setTimeout(r, ms));
  };

  // 安装实时录屏器（realtime 模式）
  await page.evaluate((base, fps) => {
    window.__promoRecordRealtime = async (filename, durationMs, stepFn) => {
      const canvas = document.getElementById("game");
      const stream = canvas.captureStream(fps);
      const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm;codecs=vp8";
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: fps >= 50 ? 24_000_000 : 16_000_000 });
      const chunks = [];
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      const done = new Promise((resolve) => { rec.onstop = resolve; });
      rec.start(250);
      const t0 = performance.now();
      let prev = 0;
      await new Promise((resolve) => {
        const tick = (now) => {
          const elapsed = now - t0;
          const sec = elapsed / 1000;
          const dt = Math.min(0.05, Math.max(0.001, sec - prev));
          prev = sec;
          const u = Math.min(1, elapsed / durationMs);
          if (stepFn) stepFn(u, sec, dt);
          if (elapsed >= durationMs) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      rec.stop();
      await done;
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: mime });
      const res = await fetch(`${base}?name=${encodeURIComponent(filename)}`, { method: "POST", body: blob });
      if (!res.ok) throw new Error(`Upload failed for ${filename}: ${res.status}`);
      return await res.json();
    };
  }, uploadBase, FPS);

  // 逐帧零卡顿录制器（frame-step 模式）：按精确 dt = 1/FPS 步进并通过管道直接写入 1080p MP4
  async function recordClip(baseName, durationMs, stepExprSrc, argObj = null) {
    cleanOldClip(baseName);
    if (!FRAME_STEP) {
      await page.evaluate(async (fname, dur, fnSrc, arg) => {
        const fn = eval(`(${fnSrc})`);
        await window.__promoRecordRealtime(fname, dur, (u, sec, dt) => fn(u, sec, dt, arg));
      }, `${baseName}.webm`, durationMs, stepExprSrc, argObj);
      return;
    }

    const totalFrames = Math.max(1, Math.round((durationMs / 1000) * FPS));
    const dt = 1 / FPS;
    const outPath = path.join(OUT_DIR, `${baseName}.mp4`);

    // 隐藏 HUD 仅录纯净 3D 画面
    await page.evaluate(() => {
      if (!document.getElementById("xl-promo-hide")) {
        const st = document.createElement("style");
        st.id = "xl-promo-hide";
        st.textContent = "#root{display:none!important}";
        document.head.appendChild(st);
      }
    });

    const ff = spawn("ffmpeg", [
      "-y", "-loglevel", "error",
      "-f", "image2pipe", "-vcodec", "mjpeg", "-r", String(FPS), "-i", "-",
      "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p",
      outPath,
    ], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });

    let ffErr = "";
    ff.stderr.on("data", (d) => { ffErr += d.toString(); });
    const ffDone = new Promise((resolve, reject) => {
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}: ${ffErr}`))));
    });

    await page.evaluate((fnSrc, arg) => {
      window.__promoStepFn = eval(`(${fnSrc})`);
      window.__promoStepArg = arg;
    }, stepExprSrc, argObj);

    for (let i = 0; i < totalFrames; i++) {
      const u = totalFrames > 1 ? i / (totalFrames - 1) : 1;
      const sec = i * dt;
      await page.evaluate((uVal, sVal, dtVal) => {
        window.__promoStepFn(uVal, sVal, dtVal, window.__promoStepArg);
        return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, u, sec, dt);
      const jpg = await page.screenshot({ type: "jpeg", quality: 95 });
      if (!ff.stdin.write(jpg)) {
        await new Promise((r) => ff.stdin.once("drain", r));
      }
      if ((i + 1) % FPS === 0 || i === totalFrames - 1) {
        process.stdout.write(`\r  [${baseName}] frame ${i + 1}/${totalFrames} (${FPS}fps)   `);
      }
    }
    process.stdout.write("\n");
    ff.stdin.end();
    await ffDone;
    const sz = fs.statSync(outPath).size;
    console.log(`  [saved] ${baseName}.mp4 (${(sz / 1048576).toFixed(2)} MB, ${totalFrames} frames @ ${FPS}fps)`);

    await page.evaluate(() => {
      document.getElementById("xl-promo-hide")?.remove();
    });
  }

  const anchors = await page.evaluate(() => {
    const g = window.__xl;
    const heroes = Object.fromEntries(
      g.sys.landmarks.heroModels.map((h) => [h.id, { x: h.x, z: h.z, baseY: h.grp.position.y }])
    );
    const w = g.world;
    const ws = w.wayStart, wn = w.wayNodes, wc = w.wayClass, wf = w.wayFlags, ww = w.wayWidth, N = w.nodes;
    const probeSea = (x, z, nx, nz) => {
      for (const d of [36, 85, 160, 260]) {
        const px = x + nx * d, pz = z + nz * d;
        const ix = ((px + 24576) / 32) | 0, iz = ((pz + 45056) / 32) | 0;
        const c = ix >= 0 && iz >= 0 && ix < 1920 && iz < 1920 ? w.lc[iz * 1920 + ix] : 20;
        if (c === 6 || c === 20 || c === 21 || w.heightAt(px, pz) < 3.0) return true;
      }
      return false;
    };
    let hd = null;
    for (let i = 0; i < wc.length; i++) {
      if (wc[i] < 1 || wc[i] > 3 || (wf[i] & 3)) continue;
      if (!(wf[i] & 64) || !(wf[i] & 4)) continue;
      const s = ws[i], e = ws[i + 1];
      if (e - s < 3) continue;
      const mi = (s + e) >> 1;
      const a = wn[mi - 1] * 3, b = wn[mi] * 3, c = wn[mi + 1] * 3;
      const x = N[b], z = N[b + 1];
      if (x < 4400 || x > 6600 || z < 7400 || z > 9400) continue;
      let tx = N[c] - N[a], tz = N[c + 1] - N[a + 1];
      const l = Math.hypot(tx, tz) || 1;
      tx /= l; tz /= l;
      if (tx < 0.4) continue;
      const nx = -tz, nz = tx;
      const hw = ww[i] / 16;
      if (probeSea(x, z, nx, nz) && !probeSea(x, z, -nx, -nz)) {
        hd = { x, z, tx, tz, nx, nz, hw, y: w.heightAt(x, z) };
        break;
      }
    }
    return { heroes, hd };
  });

  // Clip 01: 高空黄金时刻俯瞰降落（8.8s 原生时长，免慢放插帧）
  console.log("Recording Clip 01: High-Altitude Aerial Reveal...");
  await page.evaluate(() => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.weather.setPreset("golden", true, true);
    g.weather.setHour(16.75);
    g.player.teleport(-1400, 9600);
    g.debugCam = [-1900, 1420, 12600, 500, 40, 3400];
  });
  await settle(2200);
  await recordClip("clip01_aerial_reveal", 8800, `(u) => {
    const g = window.__xl;
    const k = u * u * (3 - 2 * u);
    g.debugCam = [-1900 + 820 * k, 1420 - 680 * k, 12600 - 2400 * k, 500 - 450 * k, 40 + 35 * k, 3400 + 1800 * k];
  }`);

  // Clip 02: 世茂双子塔 黄金日落 → 绯红晚霞 → 繁星霓虹夜景 实时延时环绕
  console.log("Recording Clip 02: Twin Towers Day-to-Night Timelapse...");
  const tt = anchors.heroes.twin_towers;
  await page.evaluate((h) => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.weather.setPreset("golden", false, true);
    g.weather.setHour(16.9);
    g.player.teleport(h.x - 260, h.z + 290);
    g.debugCam = [h.x - 320, h.baseY + 95, h.z + 310, h.x, h.baseY + 138, h.z];
  }, tt);
  await settle(2000);
  await recordClip("clip02_twin_towers_timelapse", 6800, `(u, sec, dt, h) => {
    const g = window.__xl;
    g.weather.setHour(16.9 + u * 3.7);
    const ang = -0.82 + u * 0.68;
    const rad = 435 - u * 45;
    g.debugCam = [h.x + Math.sin(ang) * rad, h.baseY + 86 + u * 48, h.z + Math.cos(ang) * rad, h.x, h.baseY + 135, h.z];
  }`, tt);

  // Clip 03: 环岛路加州黄金日落 · GT-X 超级跑车实机驾驶与动态追焦
  console.log("Recording Clip 03: Huandao Coastal GT-X Supercar Drive...");
  await page.evaluate((hd) => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.debugCam = null;
    g.weather.setPreset("golden", true, true);
    g.weather.setHour(17.05);
    g.sys.gta.toggleMode(true);
    const rx = hd.x - hd.nx * 1.6, rz = hd.z - hd.nz * 1.6;
    const yaw = Math.atan2(hd.tx, hd.tz);
    g.player.teleport(rx, rz, undefined, yaw);
    g.sys.gta.spawnAndDrive("sports", 0xe62b22);
    const v = g.vehicles.current;
    if (v) {
      v.pos.set(rx, g.groundAt(rx, rz, 1e4), rz);
      v.yaw = yaw;
      v.speed = 24;
      g.vehicles.sync(v);
    }
  }, anchors.hd);
  await settle(2000);
  await recordClip("clip03_huandao_gtx_drive", 6800, `(u, sec, dt, hd) => {
    const g = window.__xl;
    const v = g.vehicles.current;
    const baseYaw = Math.atan2(hd.tx, hd.tz);
    if (!v) return;
    const spd = 24 + 14 * Math.sin(u * Math.PI * 0.8);
    v.speed = spd;
    v.pos.x += Math.sin(v.yaw) * spd * dt;
    v.pos.z += Math.cos(v.yaw) * spd * dt;
    v.pos.y = g.groundAt(v.pos.x, v.pos.z, 1e4);
    v.steer = Math.sin(u * Math.PI * 2) * 0.16;
    v.suspRoll = Math.sin(u * Math.PI * 2) * 0.035;
    v.drifting = u > 0.45 && u < 0.72;
    g.vehicles.sync(v);
    const orbit = -0.34 + u * 0.68;
    const camYaw = baseYaw + Math.PI + orbit;
    const dist = 7.4 - Math.sin(u * Math.PI) * 1.1;
    g.debugCam = [
      v.pos.x + Math.sin(camYaw) * dist,
      v.pos.y + 2.05 + u * 0.65,
      v.pos.z + Math.cos(camYaw) * dist,
      v.pos.x + Math.sin(baseYaw) * 6,
      v.pos.y + 1.1,
      v.pos.z + Math.cos(baseYaw) * 6,
    ];
  }`, anchors.hd);

  // Clip 04: 暴雨霓虹夜景 · 湿路面反射与 3D 视差建筑室内灯光
  console.log("Recording Clip 04: Rainstorm Neon Night City Glide...");
  await page.evaluate(() => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.sys.gta.clearWanted(true);
    g.weather.setPreset("rainstorm", false, true);
    g.weather.setHour(21.25);
    g.player.teleport(-1820, 8860);
    g.debugCam = [-1840, 28, 8840, -1650, 44, 9050];
  });
  await settle(2000);
  await recordClip("clip04_night_rain_city", 6800, `(u) => {
    const g = window.__xl;
    const k = u * u * (3 - 2 * u);
    g.debugCam = [-1840 + 135 * k, 28 + 26 * k, 8840 + 130 * k, -1650 + 55 * k, 44 + 42 * k, 9050 + 60 * k];
  }`);

  // Clip 05: 海沧跨海悬索大桥 · 黄金海湾低空穿行航拍
  console.log("Recording Clip 05: Haicang Suspension Bridge Aerial Flyby...");
  const hb = anchors.heroes.haicang_bridge;
  await page.evaluate((h) => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.weather.setPreset("golden", false, true);
    g.weather.setHour(16.85);
    g.player.teleport(h.x - 180, h.z + 240);
    g.debugCam = [h.x - 460, 128, h.z + 420, h.x + 40, 52, h.z];
  }, hb);
  await settle(2000);
  await recordClip("clip05_haicang_bridge_fly", 6800, `(u, sec, dt, h) => {
    const g = window.__xl;
    const k = u * u * (3 - 2 * u);
    g.debugCam = [h.x - 460 + 360 * k, 128 - 44 * k, h.z + 420 - 150 * k, h.x + 40 + 120 * k, 52 + 8 * k, h.z - 25 * k];
  }`, hb);

  // Clip 06: 4S 豪车展厅 · GT-X 超跑展台 360° 环绕赏析
  console.log("Recording Clip 06: 4S Luxury Dealership Showcase Orbit...");
  await page.evaluate(() => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.debugCam = null;
    g.weather.setPreset("golden", true, true);
    g.weather.setHour(16.95);
    g.sys.gta.teleportToInterior("dealership");
  });
  await settle(2000);
  const showRef = await page.evaluate(() => {
    const g = window.__xl;
    const p = g.player.pos, yaw = g.player.yaw;
    return { cx: p.x + Math.sin(yaw) * 8.2, cz: p.z + Math.cos(yaw) * 8.2, cy: p.y + 1.25, yaw };
  });
  await recordClip("clip06_4s_showroom_orbit", 5800, `(u, sec, dt, r) => {
    const g = window.__xl;
    const ang = r.yaw + Math.PI - 0.52 + u * 1.04;
    const rad = 7.4 - Math.sin(u * Math.PI) * 1.0;
    g.debugCam = [r.cx + Math.sin(ang) * rad, r.cy + 0.55 + Math.sin(u * Math.PI) * 0.45, r.cz + Math.cos(ang) * rad, r.cx, r.cy, r.cz];
  }`, showRef);

  console.log("All 6 live gameplay clips recorded successfully!");
} finally {
  if (browser) await browser.close();
  server.kill();
  receiver.close();
}
