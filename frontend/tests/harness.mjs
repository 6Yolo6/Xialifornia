// 自动化测试工具：用本机 Chrome（GPU 加速）打开游戏，供验收脚本与截图使用。
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const URL_BASE = process.env.XL_URL || "http://127.0.0.1:5173/";
export const SHOTS = path.resolve(process.env.XL_SHOTS || "../docs/screenshots");

export async function launch({ width = 1600, height = 900, quality = "high" } = {}) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", defaultViewport: { width, height }, protocolTimeout: 600000,
    args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", `--window-size=${width},${height}`, "--mute-audio"] });
  const page = await browser.newPage();
  const logs = [];
  page.on("console", (m) => { const t = m.text(); if (m.type() === "error" || m.type() === "warning") logs.push(`[${m.type()}] ${t}`); });
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
  await page.evaluateOnNewDocument((q) => { localStorage.setItem("xl-quality", q); }, quality);
  await page.goto(URL_BASE, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__xl && document.querySelector(".menu"), { timeout: 180000 }).catch(async (e) => { console.log(logs.join("\n")); console.log(await page.evaluate(() => document.body.innerText.slice(0, 500))); throw e; });
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => { const f = path.join(SHOTS, name + ".jpg"); await page.screenshot({ path: f, type: "jpeg", quality: 88 }); return f; };
  const waitFor = async (fn, timeout = 60000, ...a) => { await page.waitForFunction(fn, { timeout, polling: 250 }, ...a); };
  // 等待玩家附近的近景分块加载完成
  const settle = async (ms = 1500) => { await page.waitForFunction(() => { const g = window.__xl; return g.chunks.nearReady(g.player.pos.x, g.player.pos.z) && g.chunks.stats.pending === 0; }, { timeout: 120000, polling: 300 }).catch(() => {}); await sleep(ms); };
  return { browser, page, ev, shot, sleep, waitFor, settle, logs };
}
