// 实机 1080p 游戏录屏脚本（支持固定模拟 dt 的逐帧锁帧与实时高帧率录屏）
// 用法示例：
//   node tools/promo/record_gameplay.mjs --frame-step --fps 60 --quality ultra
//   node tools/promo/record_gameplay.mjs --realtime   --fps 60 --quality ultra
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const FRONTEND = path.join(ROOT, "frontend");
const OUT_DIR = path.join(ROOT, "tools", "promo", "work", "clips");
const require = createRequire(path.join(FRONTEND, "package.json"));

function getArg(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const FPS = Number(getArg("--fps", "30"));
if (![30, 60].includes(FPS)) throw new Error("--fps 仅支持 30 或 60。");
const QUALITY = getArg("--quality", "high");
if (!["high", "ultra"].includes(QUALITY)) throw new Error("--quality 仅支持 high 或 ultra。");
const FRAME_STEP = process.argv.includes("--frame-step") || !process.argv.includes("--realtime");
const PREVIEW_SHOTS = process.argv.includes("--shots");
const CLIP_FILTER = getArg("--clip", "");
if (CLIP_FILTER && !/^0?[1-6]$/.test(CLIP_FILTER)) throw new Error("--clip 仅支持 1 到 6。");
if (PREVIEW_SHOTS && !FRAME_STEP) throw new Error("预览首中尾帧请使用 --frame-step。");
const selected = (number) => !CLIP_FILTER || number === Number(CLIP_FILTER);
const FRAMES_DIR = path.join(ROOT, "tools", "promo", "work", "frames");
if (PREVIEW_SHOTS) fs.mkdirSync(FRAMES_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
const puppeteer = require("puppeteer-core");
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
console.log(`[promo-record] mode=${FRAME_STEP ? "frame-step (fixed simulation dt)" : "realtime (MediaRecorder)"} fps=${FPS} quality=${QUALITY}`);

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

  await page.evaluate((frameStep) => {
    const game = window.__xl;
    game.start("new");
    game.showPerf = false;
    if (frameStep) {
      if (typeof game.renderFrame !== "function") {
        throw new Error("逐帧宣传片需要 Game.renderFrame(dtSeconds)；请先更新 frontend/src/game/Game.ts。");
      }
      game.renderer.setAnimationLoop(null);
      const output = document.createElement("canvas");
      output.width = 1920;
      output.height = 1080;
      const context = output.getContext("2d", { alpha: false });
      context.imageSmoothingQuality = "high";
      window.__promoCapture = () => {
        if (game.renderer.getContext().isContextLost()) throw new Error("WebGL 上下文丢失，录制已停止。");
        context.drawImage(game.renderer.domElement, 0, 0, output.width, output.height);
        return output.toDataURL("image/jpeg", 0.966).split(",")[1];
      };
    }
  }, FRAME_STEP);

  await page.waitForFunction(() => window.__xl.sys.landmarks.heroModels.length >= 33, { timeout: 120000 });

  const settle = async (ms = 2000, heroId = null) => {
    if (FRAME_STEP) {
      const ready = await page.evaluate(async ({ dt, warmupFrames }) => {
        const game = window.__xl;
        game.renderer.setAnimationLoop(null);
        if (typeof game.renderFrame !== "function") {
          throw new Error("逐帧宣传片需要公开的 game.renderFrame(dtSeconds) 方法。");
        }
        const deadline = performance.now() + 120000;
        let stableFrames = 0;
        let state;
        while (performance.now() < deadline) {
          game.renderFrame(dt);
          const player = game.player.pos;
          const camera = game.camera.position;
          const target = game.debugCam ? game.debugCam.slice(3, 6) : [player.x, player.y, player.z];
          const ready = game.chunks.nearReady(target[0], target[2]) && game.chunks.stats.pending === 0;
          stableFrames = ready ? stableFrames + 1 : 0;
          state = {
            camera: [camera.x, camera.y, camera.z],
            player: [player.x, player.y, player.z],
            nearReady: game.chunks.nearReady(target[0], target[2]),
            pending: game.chunks.stats.pending,
          };
          if (stableFrames >= warmupFrames) return state;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        throw new Error(`镜头场景 120 秒内未就绪: ${JSON.stringify(state)}`);
      }, { dt: 1 / FPS, warmupFrames: Math.max(1, Math.ceil(ms * FPS / 1000)) });
      console.log(`  [scene-ready] camera=${ready.camera.map((n) => n.toFixed(1)).join(",")} player=${ready.player.map((n) => n.toFixed(1)).join(",")}`);
    } else {
      await page.waitForFunction(() => {
        const game = window.__xl;
        const target = game.debugCam ? game.debugCam.slice(3, 6) : [game.player.pos.x, game.player.pos.y, game.player.pos.z];
        return game.chunks.nearReady(target[0], target[2]) && game.chunks.stats.pending === 0;
      }, { timeout: 120000, polling: 250 });
      await new Promise((resolve) => setTimeout(resolve, ms));
    }

    if (heroId) {
      if (FRAME_STEP) {
        const deadline = Date.now() + 120000;
        let hero;
        while (Date.now() < deadline) {
          hero = await page.evaluate(({ dt, id }) => {
            const game = window.__xl;
            game.renderFrame(dt);
            const model = game.sys.landmarks.heroModels.find((entry) => entry.id === id);
            return model ? { state: model.state, visible: model.grp.visible } : null;
          }, { dt: 1 / FPS, id: heroId });
          if (hero?.state === "ready" && hero.visible) break;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (hero?.state !== "ready" || !hero.visible) {
          throw new Error(`地标模型 ${heroId} 未在录制前就绪；已中止，避免错镜头。`);
        }
      } else {
        await page.waitForFunction((id) => {
          const model = window.__xl.sys.landmarks.heroModels.find((entry) => entry.id === id);
          return model?.state === "ready" && model.grp.visible;
        }, { timeout: 120000 }, heroId);
      }
    }
  };

  // 安装实时录屏器（realtime 模式）
  await page.evaluate((base, fps) => {
    const cameraSnapshot = (game) => {
      const position = game.camera.position;
      const direction = game.camera.getWorldDirection(position.clone());
      const debug = game.debugCam;
      const player = game.player.pos;
      const vehicle = game.vehicles.current;
      return {
        camera: [position.x, position.y, position.z],
        direction: [direction.x, direction.y, direction.z],
        target: debug ? debug.slice(3, 6) : null,
        requested: debug ? debug.slice(0, 3) : null,
        player: [player.x, player.y, player.z],
        vehicle: vehicle ? [vehicle.pos.x, vehicle.pos.y, vehicle.pos.z, vehicle.yaw, vehicle.speed] : null,
        render: [game.renderer.info.render.calls, game.renderer.info.render.triangles],
      };
    };
    const game = window.__xl;
    const originalRender = game.renderer.render;
    game.renderer.render = function (scene, camera) {
      const result = originalRender.call(this, scene, camera);
      if (window.__promoRealtimeActive && this.getRenderTarget() === null) {
        window.__promoRealtimeFrames.push({
          frame: window.__promoRealtimeFrames.length,
          seconds: (performance.now() - window.__promoRealtimeStart) / 1000,
          ...cameraSnapshot(game),
        });
      }
      return result;
    };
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
      const frames = [];
      window.__promoRealtimeFrames = frames;
      window.__promoRealtimeStart = performance.now();
      window.__promoRealtimeActive = true;
      const t0 = window.__promoRealtimeStart;
      let prev = 0;
      let started = false;
      try {
        rec.start(250);
        started = true;
        await new Promise((resolve, reject) => {
          const tick = (now) => {
            const elapsed = Math.max(0, now - t0);
            const sec = elapsed / 1000;
            const dt = Math.min(0.05, Math.max(0.001, sec - prev));
            prev = sec;
            const u = Math.min(1, elapsed / durationMs);
            try {
              if (stepFn) stepFn(u, sec, dt);
            } catch (error) {
              reject(error);
              return;
            }
            if (elapsed >= durationMs) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      } finally {
        window.__promoRealtimeActive = false;
        try {
          if (rec.state !== "inactive") rec.stop();
          if (started) await done;
        } finally {
          stream.getTracks().forEach((track) => track.stop());
        }
      }
      if (frames.length < fps * durationMs / 1000 * 0.8) {
        throw new Error(`实时录制 ${filename} 只渲染了 ${frames.length} 帧；请改用 --frame-step 避免掉帧。`);
      }
      const maxGap = frames.slice(1).reduce((gap, frame, index) => Math.max(gap, frame.seconds - frames[index].seconds), 0);
      if (maxGap > 1.5 / fps) {
        throw new Error(`实时录制 ${filename} 最大渲染间隔 ${(maxGap * 1000).toFixed(1)}ms 超过目标帧间隔；请改用 --frame-step。`);
      }
      const blob = new Blob(chunks, { type: mime });
      const res = await fetch(`${base}?name=${encodeURIComponent(filename)}`, { method: "POST", body: blob });
      if (!res.ok) throw new Error(`Upload failed for ${filename}: ${res.status}`);
      return { upload: await res.json(), frames, maxGap };
    };
    window.__promoCameraSnapshot = cameraSnapshot;
  }, uploadBase, FPS);

  // 逐帧录制器（frame-step 模式）：每一张截图前按精确 dt = 1/FPS 推进并渲染一帧
  async function recordClip(baseName, durationMs, stepExprSrc, argObj = null) {
    const totalFrames = Math.max(1, Math.round((durationMs / 1000) * FPS));
    const dt = 1 / FPS;
    if (PREVIEW_SHOTS) {
      await page.evaluate((source, arg) => {
        document.body.classList.add("shot-clean");
        window.__promoStepFn = eval(`(${source})`);
        window.__promoStepArg = arg;
      }, stepExprSrc, argObj);
      const indices = [0, Math.floor(totalFrames / 2), totalFrames - 1];
      for (const [sample, index] of indices.entries()) {
        const { state, jpg } = await page.evaluate((first, last, count, step) => {
          const game = window.__xl;
          for (let frame = first; frame <= last; frame++) {
            window.__promoStepFn(frame / (count - 1), frame * step, step, window.__promoStepArg);
            game.renderFrame(step);
          }
          return { state: window.__promoCameraSnapshot(game), jpg: window.__promoCapture() };
        }, sample ? indices[sample - 1] + 1 : 0, index, totalFrames, dt);
        fs.writeFileSync(path.join(FRAMES_DIR, `${baseName}-${sample}.jpg`), Buffer.from(jpg, "base64"));
        console.log(`  [shot] ${sample}: ${state.camera} vehicle=${state.vehicle}`);
      }
      return;
    }
    cleanOldClip(baseName);
    const cameraPath = path.join(OUT_DIR, `${baseName}.camera.json`);
    if (fs.existsSync(cameraPath)) fs.unlinkSync(cameraPath);
    if (!FRAME_STEP) {
      const result = await page.evaluate(async (fname, dur, fnSrc, arg) => {
        const fn = eval(`(${fnSrc})`);
        const capture = await window.__promoRecordRealtime(fname, dur, (u, sec, dt) => fn(u, sec, dt, arg));
        return capture;
      }, `${baseName}.webm`, durationMs, stepExprSrc, argObj);
      const metadata = { clip: baseName, mode: "realtime", fps: FPS, maxGapMs: result.maxGap * 1000, frames: result.frames };
      fs.writeFileSync(cameraPath, `${JSON.stringify(metadata)}\n`);
      const first = result.frames[0]?.camera;
      const last = result.frames.at(-1)?.camera;
      console.log(`  [camera] ${baseName} ${JSON.stringify(first)} -> ${JSON.stringify(last)} (${result.frames.length} rendered frames, max gap ${(result.maxGap * 1000).toFixed(1)}ms)`);
      return;
    }

    const outPath = path.join(OUT_DIR, `${baseName}.mp4`);

    const ff = spawn("ffmpeg", [
      "-y", "-loglevel", "error",
      "-f", "image2pipe", "-vcodec", "mjpeg", "-r", String(FPS), "-i", "-",
      "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p",
      outPath,
    ], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });

    let ffErr = "";
    ff.stdin.on("error", (error) => { ffErr += error.message; });
    ff.stderr.on("data", (d) => { ffErr += d.toString(); });
    const ffDone = new Promise((resolve, reject) => {
      ff.once("error", reject);
      ff.once("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}: ${ffErr}`))));
    });
    ffDone.catch(() => {});

    const frames = [];
    try {
      await page.evaluate((fnSrc, arg) => {
        window.__promoStepFn = eval(`(${fnSrc})`);
        window.__promoStepArg = arg;
      }, stepExprSrc, argObj);
      for (let i = 0; i < totalFrames; i++) {
        const u = totalFrames > 1 ? i / (totalFrames - 1) : 1;
        const sec = i * dt;
        const { frame, jpg } = await page.evaluate((uVal, sVal, dtVal) => {
          const game = window.__xl;
          window.__promoStepFn(uVal, sVal, dtVal, window.__promoStepArg);
          game.renderFrame(dtVal);
          const frameCamera = window.__promoCameraSnapshot(game);
          if (frameCamera.requested) {
            const error = Math.hypot(
              frameCamera.camera[0] - frameCamera.requested[0],
              frameCamera.camera[1] - frameCamera.requested[1],
              frameCamera.camera[2] - frameCamera.requested[2],
            );
            if (error > 0.1) throw new Error(`debugCam 与实际渲染机位偏差 ${error.toFixed(2)}m`);
            const dot = frameCamera.direction.reduce((sum, value, index) => sum + value * (frameCamera.target[index] - frameCamera.requested[index]), 0);
            const targetLength = Math.hypot(...frameCamera.target.map((value, index) => value - frameCamera.requested[index]));
            if (dot / targetLength < 0.99999) throw new Error("实际渲染机位朝向与镜头目标不符。");
          }
          return { frame: frameCamera, jpg: window.__promoCapture() };
        }, u, sec, dt);
        frames.push({ frame: i, seconds: sec, ...frame });
        if (ff.stdin.destroyed) throw new Error(`ffmpeg input closed: ${ffErr}`);
        if (!ff.stdin.write(Buffer.from(jpg, "base64"))) await once(ff.stdin, "drain");
        if ((i + 1) % FPS === 0 || i === totalFrames - 1) {
          process.stdout.write(`\r  [${baseName}] frame ${i + 1}/${totalFrames} (${FPS}fps)   `);
        }
      }
      process.stdout.write("\n");
      ff.stdin.end();
      await ffDone;
    } catch (error) {
      ff.stdin.destroy();
      ff.kill();
      await ffDone.catch(() => {});
      throw error;
    }
    const sz = fs.statSync(outPath).size;
    console.log(`  [saved] ${baseName}.mp4 (${(sz / 1048576).toFixed(2)} MB, ${totalFrames} frames @ ${FPS}fps)`);
    const metadata = { clip: baseName, mode: "frame-step", fps: FPS, dt, frames };
    fs.writeFileSync(cameraPath, `${JSON.stringify(metadata)}\n`);
    console.log(`  [camera] ${baseName} ${JSON.stringify(frames[0].camera)} -> ${JSON.stringify(frames.at(-1).camera)} (${frames.length} rendered frames)`);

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
        hd = { x, z, tx, tz, nx, nz, hw, way: i };
        break;
      }
    }
    return { heroes, hd };
  });
  for (const id of ["twin_towers", "haicang_bridge"]) {
    const hero = anchors.heroes[id];
    if (!hero || ![hero.x, hero.z, hero.baseY].every(Number.isFinite)) {
      throw new Error(`宣传片需要地标锚点 ${id}，请确认当前地图包和 landmark manifest 完整。`);
    }
  }
  if (!anchors.hd || ![anchors.hd.x, anchors.hd.z, anchors.hd.tx, anchors.hd.tz].every(Number.isFinite)) {
    throw new Error("未找到环岛路临海单向道路机位锚点；已在录制前中止，避免错镜头。");
  }

  // Clip 01: 高空黄金时刻俯瞰降落（8.8s 原生时长，免慢放插帧）
  if (selected(1)) {
  console.log("Recording Clip 01: High-Altitude Aerial Reveal...");
  await page.evaluate(() => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.weather.setPreset("golden", true, true);
    g.weather.setHour(16.75);
    g.player.teleport(500, 3400);
    g.debugCam = [-1900, 1420, 12600, 500, 40, 3400];
  });
  await settle(2200);
  await recordClip("clip01_aerial_reveal", 8800, `(u) => {
    const g = window.__xl;
    const k = u * u * (3 - 2 * u);
    g.debugCam = [-1900 + 820 * k, 1420 - 680 * k, 12600 - 2400 * k, 500 - 450 * k, 40 + 35 * k, 3400 + 1800 * k];
  }`);

  }
  const tt = anchors.heroes.twin_towers;
  if (selected(2)) {
  console.log("Recording Clip 02: Twin Towers Day-to-Night Timelapse...");
  await page.evaluate((h) => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.weather.setPreset("golden", false, true);
    g.weather.setHour(16.9);
    g.player.teleport(h.x - 260, h.z + 290);
    g.debugCam = [h.x - 320, h.baseY + 95, h.z + 310, h.x, h.baseY + 138, h.z];
  }, tt);
  await settle(2000, "twin_towers");
  await recordClip("clip02_twin_towers_timelapse", 6800, `(u, sec, dt, h) => {
    const g = window.__xl;
    g.weather.setHour(16.9 + u * 3.7);
    const ang = -0.82 + u * 0.68;
    const rad = 435 - u * 45;
    g.debugCam = [h.x + Math.sin(ang) * rad, h.baseY + 86 + u * 48, h.z + Math.cos(ang) * rad, h.x, h.baseY + 135, h.z];
  }`, tt);
  }

  // Clip 03: 环岛路加州黄金日落 · GT-X 超级跑车实机驾驶与动态追焦
  if (selected(3)) {
  console.log("Recording Clip 03: Huandao Coastal GT-X Supercar Drive...");
  await page.evaluate((hd) => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.debugCam = null;
    g.weather.setPreset("golden", true, true);
    g.weather.setHour(17.05);
    g.sys.gta.toggleMode(true);
    const rx = hd.x, rz = hd.z;
    const yaw = Math.atan2(hd.tx, hd.tz);
    g.player.teleport(rx, rz, undefined, yaw);
    g.sys.gta.spawnAndDrive("sports", 0xe62b22);
    const v = g.vehicles.current;
    if (v?.kind !== "sports") throw new Error("Clip 03 未生成驾驶中的 GT-X 跑车。");
    v.pos.set(rx, g.groundAt(rx, rz, 1e4), rz);
    v.yaw = yaw;
    v.speed = 0;
    g.vehicles.sync(v);
  }, anchors.hd);
  await settle(2000);
  await recordClip("clip03_huandao_gtx_drive", 6800, `(u, sec, dt, hd) => {
    const g = window.__xl;
    const v = g.vehicles.current;
    if (v?.kind !== "sports") throw new Error("Clip 03 已失去跑车驾驶状态。");
    const baseYaw = v.yaw;
    const road = (east, south) => g.world.nearestRoad(east, south, "car", 12, (way) => way === hd.way);
    const ahead = road(v.pos.x + Math.sin(baseYaw) * 15, v.pos.z + Math.cos(baseYaw) * 15);
    const lane = road(v.pos.x, v.pos.z);
    if (!ahead || !lane || lane.dist > hd.hw - 1) throw new Error("环岛路驾驶偏离车道。");
    const steer = Math.atan2(ahead.x - v.pos.x, ahead.z - v.pos.z) - baseYaw;
    if (sec < dt) v.speed = 19;
    g.input.setStick(-steer * 2.8, Math.max(0, Math.min(0.8, (32 - v.speed) * 0.22)));
    const orbit = -0.27 + u * 0.54;
    const camYaw = baseYaw + Math.PI + orbit;
    const dist = 7.2 - Math.sin(u * Math.PI) * 0.9;
    g.debugCam = [
      v.pos.x + Math.sin(camYaw) * dist,
      v.pos.y + 1.7 + u * 0.5,
      v.pos.z + Math.cos(camYaw) * dist,
      v.pos.x + Math.sin(baseYaw) * 6,
      v.pos.y + 0.35,
      v.pos.z + Math.cos(baseYaw) * 6,
    ];
  }`, anchors.hd);
  }

  // Clip 04: 暴雨霓虹夜景 · 湿路面反射与 3D 视差建筑室内灯光
  if (selected(4)) {
  console.log("Recording Clip 04: Rainstorm Neon Night City Glide...");
  await page.evaluate((h) => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.input.setStick(0, 0);
    if (g.vehicles.current) g.vehicles.exit(true);
    g.sys.gta.clearWanted(true);
    g.weather.setPreset("rainstorm", false, true);
    g.weather.setHour(21.25);
    g.player.teleport(h.x - 170, h.z - 120);
    g.debugCam = [h.x - 255, 68, h.z - 145, h.x + 70, 50, h.z + 60];
  }, tt);
  await settle(2000, "twin_towers");
  await recordClip("clip04_night_rain_city", 6800, `(u, sec, dt, h) => {
    const g = window.__xl;
    const k = u * u * (3 - 2 * u);
    g.debugCam = [h.x - 255 + 132 * k, 68 + 50 * k, h.z - 145 - 18 * k, h.x + 70 + 95 * k, 50 - 23 * k, h.z + 60 - 138 * k];
  }`, tt);
  }

  // Clip 05: 海沧跨海悬索大桥 · 黄金海湾低空穿行航拍
  if (selected(5)) {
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
  await settle(2000, "haicang_bridge");
  await recordClip("clip05_haicang_bridge_fly", 6800, `(u, sec, dt, h) => {
    const g = window.__xl;
    const k = u * u * (3 - 2 * u);
    g.debugCam = [h.x - 460 + 360 * k, 128 - 44 * k, h.z + 420 - 150 * k, h.x + 40 + 120 * k, 52 + 8 * k, h.z - 25 * k];
  }`, hb);
  }

  // Clip 06: 4S 豪车展厅 · GT-X 超跑展台 360° 环绕赏析
  if (selected(6)) {
  console.log("Recording Clip 06: 4S Luxury Dealership Showcase Orbit...");
  await page.evaluate(() => {
    const g = window.__xl;
    g.weather.timeScale = 0;
    g.debugCam = null;
    g.weather.setPreset("golden", true, true);
    g.weather.setHour(13.8);
    g.camera.setViewOffset(1920, 1080, -335, 0, 1920, 1080);
    g.sys.gta.teleportToInterior("dealership");
    const car = g.sys.gta.displayCar;
    if (!car?.parent) throw new Error("Clip 06 找不到展厅展车 displayCar。");
    g.player.hidden = true;
    g.player.rig.root.visible = false;
    const center = car.position.clone();
    window.__promoShowroomCamera = (progress) => {
      car.getWorldPosition(center);
      const yaw = car.parent.rotation.y;
      if (![center.x, center.y, center.z, yaw].every(Number.isFinite)) throw new Error("Clip 06 展车坐标无效。");
      const angle = yaw - 0.48 + progress * 0.89;
      const lift = Math.sin(progress * Math.PI);
      const radius = 5.63 - lift * 0.17;
      g.debugCam = [
        center.x + Math.sin(angle) * radius, center.y + 1.3 + lift * 0.4, center.z + Math.cos(angle) * radius,
        center.x, center.y + 0.65, center.z,
      ];
    };
    window.__promoShowroomCamera(0);
  });
  await settle(2000);
  await recordClip("clip06_4s_showroom_orbit", 11000, `(progress) => {
    const car = window.__xl.sys.gta.displayCar;
    if (!car?.visible || !car.parent?.visible) throw new Error("Clip 06 展车未显示。");
    if (progress === 0) car.rotation.y = 0.27;
    window.__promoShowroomCamera(progress);
  }`);
  }

  console.log(PREVIEW_SHOTS ? "Preview screenshots ready." : "Selected gameplay clips recorded successfully!");
} finally {
  if (browser) await browser.close();
  server.kill();
  receiver.close();
}
