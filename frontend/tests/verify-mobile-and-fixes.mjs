// 自动化验证：核心逻辑 P0/P1 修复 + 手机端竖屏(390×844) / 横屏(844×390)触控与响应式布局。
import puppeteer from "puppeteer-core";
import { preview } from "vite";
import fs from "node:fs";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
let URL_BASE = "http://127.0.0.1:4179/";
const SHOTS = path.resolve(process.env.XL_SHOTS || "../docs/screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(ok, msg) {
  results.push({ ok: !!ok, msg });
  console.log(`${ok ? "  [PASS]" : "  [FAIL]"} ${msg}`);
}

let server;
let browser;
try {
  server = await preview({ preview: { host: "127.0.0.1", port: 4179, strictPort: false } });
  URL_BASE = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    protocolTimeout: 600000,
    args: [
      "--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-webgl",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows", "--mute-audio",
    ],
  });

  // =========================================================================
  // 1. 桌面端核心逻辑回归测试（1440×900）
  // =========================================================================
  console.log("\n=== 1. Desktop Core Logic Fixes (1440x900) ===");
  {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.setViewport({ width: 1440, height: 900 });
    await page.evaluateOnNewDocument(() => { localStorage.setItem("xl-quality", "medium"); });
    await page.goto(URL_BASE, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__xl && document.querySelector(".menu"), { timeout: 120000 });
    await page.evaluate(() => window.__xl.start("new"));
    await sleep(1800);

    // 1a. Esc 暂停开关不死锁
    await page.keyboard.press("Escape");
    await sleep(300);
    const p1 = await page.evaluate(() => window.__xlStore.get().panel);
    await page.keyboard.press("Escape");
    await sleep(300);
    const p2 = await page.evaluate(() => window.__xlStore.get().panel);
    check(p1 === "pause" && p2 === null, `Esc 打开暂停再按 Esc 关闭 (p1=${p1}, p2=${p2})`);

    // 1b. 打开地图面板时，背景按键 WASD 不移动角色
    await page.keyboard.press("KeyM");
    await sleep(300);
    const posBefore = await page.evaluate(() => ({ x: window.__xl.player.pos.x, z: window.__xl.player.pos.z }));
    await page.keyboard.down("KeyW");
    await sleep(450);
    await page.keyboard.up("KeyW");
    const posAfter = await page.evaluate(() => ({ x: window.__xl.player.pos.x, z: window.__xl.player.pos.z }));
    const movedWhileMap = Math.hypot(posAfter.x - posBefore.x, posAfter.z - posBefore.z);
    check(movedWhileMap < 0.05, `地图打开时 WASD 不穿透移动角色 (moved=${movedWhileMap.toFixed(3)}m)`);
    await page.keyboard.press("Escape");
    await sleep(250);

    // 1c. 读档状态清理（先存档，再上车开远，读档应回到存档点且已下车）
    const savedPos = await page.evaluate(() => {
      const g = window.__xl;
      g.save(true);
      return { x: g.player.pos.x, z: g.player.pos.z };
    });
    await sleep(600);
    await page.evaluate(() => {
      const g = window.__xl;
      const v = g.vehicles.summon("sports");
      if (v) { g.vehicles.enter(v); v.pos.x += 120; g.player.pos.copy(v.pos); }
    });
    await sleep(350);
    await page.evaluate(() => window.__xl.load());
    await sleep(700);
    const loaded = await page.evaluate(() => {
      const g = window.__xl;
      return { x: g.player.pos.x, z: g.player.pos.z, cur: !!g.vehicles.current, locked: g.player.locked };
    });
    const loadDiff = Math.hypot(loaded.x - savedPos.x, loaded.z - savedPos.z);
    check(loadDiff < 2.0 && !loaded.cur && !loaded.locked, `车载状态下读档正确离车并恢复坐标 (diff=${loadDiff.toFixed(2)}m, inVeh=${loaded.cur})`);

    // 1d. GTA 室内地板高度判定正确（安全屋 / 4S / 咖啡馆）
    for (const id of ["safehouse", "dealership", "cafe"]) {
      await page.evaluate((id) => window.__xl.sys.gta.teleportToInterior(id), id);
      await sleep(700);
      const st = await page.evaluate(() => {
        const g = window.__xl;
        return { y: g.player.pos.y, floor: g.player.floor?.id ?? null };
      });
      check(st.floor !== null && st.floor.startsWith("gta-"), `GTA 室内「${id}」传送落点命中室内地板 (floor=${st.floor}, y=${st.y.toFixed(2)})`);
    }

    // 1e. 机场无托运行李边检后直接进入 customs 阶段（无需折返行李转盘）
    await page.evaluate(() => {
      const a = window.__xl.sys.airport;
      a.setMode("operational");
      a.startArrival(false);
    });
    await sleep(700);
    const afterImm = await page.evaluate(() => {
      const a = window.__xl.sys.airport;
      if (a.arr) {
        a.arr.phase = "immigration";
        a.arr.f.intl = false;
        const w = a.frame.world(300, -100);
        window.__xl.player.teleport(w[0], w[1], a.y);
      }
      a.immigration();
      return a.arr?.phase ?? null;
    });
    check(afterImm === "customs", `机场无托运行李边检直通海关 (afterImm=${afterImm})`);
    await page.evaluate(() => window.__xl.resetSession());
    await sleep(300);

    check(errors.length === 0, `桌面端运行无控制台报错 (errors=${errors.length}${errors[0] ? ": " + errors[0] : ""})`);
    await page.close();
  }

  // =========================================================================
  // 2. 手机竖屏测试（390×844, Touch）
  // =========================================================================
  console.log("\n=== 2. Mobile Portrait (390x844, Touch) ===");
  {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem("xl-quality", "low");
      localStorage.setItem("xl-touch", "on");
    });
    await page.goto(URL_BASE, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__xl && document.querySelector(".menu"), { timeout: 120000 });
    await sleep(800);

    // 2a. 主菜单无横向溢出且 7 个按钮可见/可达
    const menuLayout = await page.evaluate(() => {
      const m = document.querySelector(".menu");
      const btns = [...document.querySelectorAll(".menu nav button")];
      const maxRight = Math.max(...btns.map((b) => b.getBoundingClientRect().right));
      return { count: btns.length, maxRight, vw: window.innerWidth, scrollW: m.scrollWidth, clientW: m.clientWidth };
    });
    check(menuLayout.count === 7 && menuLayout.maxRight <= 391, `竖屏主菜单 7 按钮不溢出右边界 (maxRight=${menuLayout.maxRight.toFixed(1)}, vw=${menuLayout.vw})`);
    await page.screenshot({ path: path.join(SHOTS, "mobile-01-portrait-menu.jpg"), type: "jpeg", quality: 88 });

    // 进入游戏
    await page.evaluate(() => window.__xl.start("new"));
    await sleep(2200);

    // 2b. HUD + 虚拟手柄渲染、无重叠检查
    const hudRects = await page.evaluate(() => {
      const r = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) };
      };
      return {
        quick: r(".quick"), tl: r(".tl"), tr: r(".tr"), bl: r(".bl"), br: r(".br"),
        stick: r(".mc-stick"), right: r(".mc-right"),
      };
    });
    const overlaps = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    check(!!hudRects.stick && !!hudRects.right, `竖屏虚拟摇杆与右侧动作键已渲染`);
    check(!overlaps(hudRects.quick, hudRects.tl) && !overlaps(hudRects.quick, hudRects.tr), `竖屏顶栏快捷条不与时钟/金钱区重叠 (${JSON.stringify({ quick: hudRects.quick, tl: hudRects.tl, tr: hudRects.tr })})`);
    check(!overlaps(hudRects.bl, hudRects.stick) && !overlaps(hudRects.br, hudRects.right), `竖屏速度表/小地图不与触控摇杆/动作键重叠`);
    await page.screenshot({ path: path.join(SHOTS, "mobile-02-portrait-hud.jpg"), type: "jpeg", quality: 88 });

    // 2c. 虚拟摇杆拖动确实能移动玩家
    const p0 = await page.evaluate(() => ({ x: window.__xl.player.pos.x, z: window.__xl.player.pos.z }));
    const stickCenter = { x: hudRects.stick.l + hudRects.stick.w / 2, y: hudRects.stick.t + hudRects.stick.h / 2 };
    await page.evaluate(({ cx, cy }) => {
      const el = document.querySelector(".mc-stick");
      el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 11, pointerType: "touch", clientX: cx, clientY: cy, bubbles: true }));
      el.dispatchEvent(new PointerEvent("pointermove", { pointerId: 11, pointerType: "touch", clientX: cx, clientY: cy - 48, bubbles: true }));
    }, { cx: stickCenter.x, cy: stickCenter.y });
    await sleep(700);
    await page.evaluate(({ cx, cy }) => {
      const el = document.querySelector(".mc-stick");
      el.dispatchEvent(new PointerEvent("pointerup", { pointerId: 11, pointerType: "touch", clientX: cx, clientY: cy - 48, bubbles: true }));
    }, { cx: stickCenter.x, cy: stickCenter.y });
    const p1 = await page.evaluate(() => ({ x: window.__xl.player.pos.x, z: window.__xl.player.pos.z }));
    const stickMoved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    check(stickMoved > 0.8, `虚拟摇杆推前成功移动角色 (dist=${stickMoved.toFixed(2)}m)`);

    // 2d. 单指滑屏旋转镜头
    const yaw0 = await page.evaluate(() => window.__xl.player.camYaw);
    await page.evaluate(() => {
      const cv = document.getElementById("game");
      cv.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 21, pointerType: "touch", clientX: 200, clientY: 380, bubbles: true }));
      cv.dispatchEvent(new PointerEvent("pointermove", { pointerId: 21, pointerType: "touch", clientX: 290, clientY: 360, bubbles: true }));
      window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 21, pointerType: "touch", clientX: 290, clientY: 360, bubbles: true }));
    });
    await sleep(250);
    const yaw1 = await page.evaluate(() => window.__xl.player.camYaw);
    check(Math.abs(yaw1 - yaw0) > 0.1, `单指滑屏成功旋转 3D 镜头 (dYaw=${(yaw1 - yaw0).toFixed(3)})`);

    // 2e. 召唤载具后，交互提示可点击上车，且右侧动作键切为驾驶踏板
    await page.evaluate(() => {
      const g = window.__xl;
      const v = g.vehicles.summon("sports");
      if (v) g.player.teleport(v.pos.x + 2, v.pos.z, v.pos.y);
    });
    await sleep(500);
    const hasPromptBtn = await page.evaluate(() => !!document.querySelector(".prompt-btn"));
    check(hasPromptBtn, `靠近载具显示可点击交互按钮 .prompt-btn`);
    if (hasPromptBtn) {
      await page.click(".prompt-btn");
      await sleep(500);
      const inCar = await page.evaluate(() => !!window.__xl.vehicles.current);
      const hasPedals = await page.evaluate(() => !!document.querySelector(".mc-pedals"));
      check(inCar && hasPedals, `点击交互按钮成功上车并切换为驾驶踏板 (inCar=${inCar}, pedals=${hasPedals})`);
      const boost = await page.evaluate(() => {
        const input = window.__xl.input;
        const button = [...document.querySelectorAll(".mc-btn")].find((element) => element.querySelector("b")?.textContent === "NOS");
        if (!button) return false;
        const touch = (type) => button.dispatchEvent(new PointerEvent(type, { pointerId: 42, pointerType: "touch", bubbles: true }));
        touch("pointerdown");
        const pressed = input.down("ShiftLeft");
        touch("pointercancel");
        return pressed && !input.down("ShiftLeft");
      });
      check(boost, "NOS 触屏按住生效，触点取消后释放");
      await page.screenshot({ path: path.join(SHOTS, "mobile-03-portrait-drive.jpg"), type: "jpeg", quality: 88 });
    }

    // 2f. 竖屏全屏地图：地图画布必须可见(>300px宽, >=200px高)，支持双指缩放，右侧栏可滚动
    await page.evaluate(() => window.__xl.togglePanel("map"));
    await sleep(700);
    const mapBox = await page.evaluate(() => {
      const cv = document.querySelector(".panel.map .mapcv");
      const aside = document.querySelector(".panel.map aside");
      const r = cv.getBoundingClientRect();
      const ar = aside.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), aw: Math.round(ar.width), ah: Math.round(ar.height), scrollable: aside.scrollHeight > aside.clientHeight };
    });
    check(mapBox.w >= 340 && mapBox.h >= 200 && mapBox.scrollable, `竖屏地图画布正常显示且下方列表可滚动 (${JSON.stringify(mapBox)})`);
    await page.screenshot({ path: path.join(SHOTS, "mobile-04-portrait-map.jpg"), type: "jpeg", quality: 88 });

    // 2g. 依次检查各核心业务面板在竖屏 390px 下无横向溢出
    for (const pnl of ["weather", "gta", "airport", "phone", "settings"]) {
      await page.evaluate((p) => window.__xlStore.set({ panel: p }), pnl);
      await sleep(450);
      const ov = await page.evaluate(() => {
        const el = document.querySelector(".panel, .phone");
        const r = el.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth, bodyOverflow: document.documentElement.scrollWidth > window.innerWidth + 2 };
      });
      check(ov.left >= 0 && ov.right <= ov.vw + 1 && !ov.bodyOverflow, `竖屏面板「${pnl}」不超出屏幕边界 (${JSON.stringify(ov)})`);
      if (pnl === "gta" || pnl === "phone") {
        await page.screenshot({ path: path.join(SHOTS, `mobile-05-portrait-${pnl}.jpg`), type: "jpeg", quality: 88 });
      }
    }
    await page.evaluate(() => window.__xlStore.set({ panel: null }));
    check(errors.length === 0, `竖屏移动端运行无控制台报错 (errors=${errors.length}${errors[0] ? ": " + errors[0] : ""})`);
    await page.close();
  }

  // =========================================================================
  // 3. 手机横屏测试（844×390, Touch）
  // =========================================================================
  console.log("\n=== 3. Mobile Landscape (844x390, Touch) ===");
  {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
    await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem("xl-quality", "low");
      localStorage.setItem("xl-touch", "on");
    });
    await page.goto(URL_BASE, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__xl && document.querySelector(".menu"), { timeout: 120000 });
    await sleep(600);
    await page.screenshot({ path: path.join(SHOTS, "mobile-06-landscape-menu.jpg"), type: "jpeg", quality: 88 });

    await page.evaluate(() => window.__xl.start("new"));
    await sleep(1800);
    const lRects = await page.evaluate(() => {
      const r = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) };
      };
      return { quick: r(".quick"), tl: r(".tl"), tr: r(".tr"), bl: r(".bl"), br: r(".br"), stick: r(".mc-stick"), right: r(".mc-right") };
    });
    const overlaps = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    check(!overlaps(lRects.tl, lRects.quick) && !overlaps(lRects.tr, lRects.quick), `横屏顶栏三区无重叠`);
    check(!overlaps(lRects.br, lRects.stick) && !overlaps(lRects.bl, lRects.stick) && !overlaps(lRects.tr, lRects.right), `横屏小地图/速度表/右侧栏与触控手柄无重叠`);
    await page.screenshot({ path: path.join(SHOTS, "mobile-07-landscape-hud.jpg"), type: "jpeg", quality: 88 });

    await page.evaluate(() => window.__xl.togglePanel("map"));
    await sleep(600);
    const lMap = await page.evaluate(() => {
      const cv = document.querySelector(".panel.map .mapcv").getBoundingClientRect();
      return { w: Math.round(cv.width), h: Math.round(cv.height) };
    });
    check(lMap.w >= 400 && lMap.h >= 260, `横屏地图画布宽敞可见 (${JSON.stringify(lMap)})`);
    await page.screenshot({ path: path.join(SHOTS, "mobile-08-landscape-map.jpg"), type: "jpeg", quality: 88 });

    check(errors.length === 0, `横屏移动端运行无控制台报错 (errors=${errors.length}${errors[0] ? ": " + errors[0] : ""})`);
    await page.close();
  }
} finally {
  if (browser) await browser.close();
  if (server) await new Promise((r) => server.httpServer.close(r));
}

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
if (failed.length) {
  console.error("Failed checks:", failed);
  process.exit(1);
}
