// 专项验收：高架护栏防坠落、湖滨西路并线穿模修复、禁行误报消除、山海步道地图快捷打卡与画质帧率对比
import path from "node:path";
import { launch } from "./harness.mjs";

const t = await launch({ quality: process.env.XL_QUALITY || "high" });
const { page, ev, sleep, shot, settle, logs } = t;

const fail = (msg) => { console.error("FAIL:", msg); process.exitCode = 1; };
const ok = (msg) => console.log("PASS:", msg);

await ev(() => window.__xl.start("new"));
await sleep(1800);
await t.waitFor(() => window.__xl.sys.landmarks.heroModels.length >= 33, 90000);

// ---------------------------------------------------------------------------
// 1. 湖滨西路高架（用户截图原坐标 24.4815°N 118.0730°E）：护栏穿模目检 + 猛打方向防坠落 + 无禁行误报
// ---------------------------------------------------------------------------
console.log("\n=== 1. 湖滨西路高架穿模与护栏防坠落测试 ===");
const hubin = await ev(() => {
  const g = window.__xl;
  const [x, z] = g.world.fromLonLat(118.0730, 24.4815);
  const hit = g.world.snapRoad(x, z, "car", 60, (w) => (g.world.wayFlags[w] & 3) !== 0 && !(g.world.wayFlags[w] & 2));
  const tx = hit ? hit.x : x, tz = hit ? hit.z : z;
  const deckY = g.world.deckAt(tx, tz, 60);
  const groundY = g.world.heightAt(tx, tz);
  g.weather.timeScale = 0;
  g.weather.setPreset("partly", false, true);
  g.weather.setHour(17.08);
  g.player.teleport(tx, tz, deckY ?? undefined);
  const van = g.vehicles.spawn("van", tx, tz, hit ? Math.atan2(hit.dx, hit.dz) : 0);
  if (deckY !== null) van.pos.y = deckY;
  g.vehicles.enter(van);
  return { x: tx, z: tz, deckY, groundY, yaw: van.yaw, road: hit ? g.world.wayLabel(hit.way) : "unknown" };
});
await settle(1600);
console.log("  Hubin overpass spawn:", hubin);
const f1 = await shot("fix-01-hubin-ramp-merge");
console.log("  [shot]", path.basename(f1));

// 故意向左右两侧猛打方向加速行驶，验证不坠落且不误报“禁止机动车通行”
const driveRes = await ev(async () => {
  const g = window.__xl;
  const v = g.vehicles.current;
  const startY = v.pos.y;
  let minY = v.pos.y, maxDrop = 0, falseBan = 0, guardrailHits = 0;
  const runSeg = async (steerDir, ms) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      g.input.keys.add("KeyW");
      g.input.keys.delete("KeyA");
      g.input.keys.delete("KeyD");
      if (steerDir < 0) g.input.keys.add("KeyA");
      if (steerDir > 0) g.input.keys.add("KeyD");
      await new Promise((r) => requestAnimationFrame(r));
      const y = v.pos.y;
      if (y < minY) minY = y;
      if (startY - y > maxDrop) maxDrop = startY - y;
      const toastText = document.querySelector(".toasts")?.textContent || "";
      if (toastText.includes("禁止机动车通行")) falseBan++;
      const dk = g.world.deckAt(v.pos.x, v.pos.z, y);
      if (dk !== null && Math.abs(dk - y) < 1.2) guardrailHits++;
    }
    g.input.keys.delete("KeyW"); g.input.keys.delete("KeyA"); g.input.keys.delete("KeyD");
  };
  await runSeg(-1, 1400);
  await runSeg(1, 1800);
  await runSeg(-1, 1200);
  const endY = v.pos.y, endGy = g.world.heightAt(v.pos.x, v.pos.z);
  const endDeck = g.world.deckAt(v.pos.x, v.pos.z, endY);
  return { startY: +startY.toFixed(2), minY: +minY.toFixed(2), endY: +endY.toFixed(2), endGy: +endGy.toFixed(2), endDeck: endDeck !== null ? +endDeck.toFixed(2) : null, maxDrop: +maxDrop.toFixed(2), falseBan, guardrailHits };
});
console.log("  Hubin overpass drive result:", driveRes);
if (hubin.deckY !== null && hubin.deckY - hubin.groundY > 1.5 && driveRes.endY < driveRes.endGy + 0.8 && driveRes.maxDrop > 3.5) {
  fail(`Hubin van fell off elevated deck! ${JSON.stringify(driveRes)}`);
} else {
  ok(`Hubin van stayed safely on elevated deck (startY=${driveRes.startY}, minY=${driveRes.minY}, endY=${driveRes.endY})`);
}
if (driveRes.falseBan > 0) fail(`False '禁止机动车通行' toast appeared ${driveRes.falseBan} times`);
else ok("Zero false '禁止机动车通行' alerts on elevated roadway");

// 下车以便后续步行与地图瞬移测试
await ev(() => { const g = window.__xl; if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.exit(); } });
await sleep(300);

// ---------------------------------------------------------------------------
// 2. 地图面板「山海健康步道 · 空中骑行快捷打卡」UI 与实际打卡验证
// ---------------------------------------------------------------------------
console.log("\n=== 2. 山海健康步道地图快捷打卡入口测试 ===");
await page.keyboard.press("KeyM");
await sleep(600);
const mapUiInfo = await ev(() => {
  const txt = document.body.innerText;
  const hasCard = txt.includes("山海健康步道 · 空中骑行快捷打卡");
  const hasTopBtn = !!Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("山海健康步道"));
  const trailBtns = Array.from(document.querySelectorAll("aside .card .chips button")).map((b) => b.textContent?.trim());
  return { hasCard, hasTopBtn, trailBtns, moneyBefore: window.__xl.money, visitedBefore: window.__xl.sys.landmarks.trailVisitedCount() };
});
console.log("  Map trail UI:", mapUiInfo);
if (!mapUiInfo.hasCard || !mapUiInfo.hasTopBtn || mapUiInfo.trailBtns.length < 6) {
  fail(`Trail quick check-in UI incomplete: ${JSON.stringify(mapUiInfo)}`);
} else {
  ok(`Map trail UI rendered (${mapUiInfo.trailBtns.length} trail spots + toolbar shortcut)`);
}

// 点击「环岛南山海栈道」卡片按钮预览选中态并截地图面板图
await ev(() => {
  const btn = Array.from(document.querySelectorAll("aside .card .chips button")).find((b) => b.textContent?.includes("环岛南山海栈道"));
  btn?.click();
});
await sleep(450);
const f2 = await shot("fix-02-trail-map-ui");
console.log("  [shot]", path.basename(f2));

// 点击「前往并快捷打卡（+¥12）」按钮
await ev(() => {
  const btn = Array.from(document.querySelectorAll("aside button")).find((b) => b.textContent?.includes("前往并快捷打卡"));
  btn?.click();
});
await sleep(900);
await settle(1500);
const afterCheckin = await ev(() => {
  const g = window.__xl;
  const p = g.player.pos;
  const gy = g.world.heightAt(p.x, p.z);
  const dk = g.world.deckAt(p.x, p.z, p.y);
  return {
    money: g.money,
    visited: g.sys.landmarks.trailVisitedCount(),
    x: +p.x.toFixed(1), y: +p.y.toFixed(2), z: +p.z.toFixed(1),
    gy: +gy.toFixed(2), deckY: dk !== null ? +dk.toFixed(2) : null,
    panelOpen: !!document.querySelector(".panel"),
  };
});
console.log("  After quick check-in:", afterCheckin);
if (afterCheckin.money !== mapUiInfo.moneyBefore + 12 || afterCheckin.visited !== mapUiInfo.visitedBefore + 1) {
  fail(`Quick check-in reward/count mismatch: ${JSON.stringify(afterCheckin)}`);
} else {
  ok(`Trail quick check-in succeeded (+¥12, count ${afterCheckin.visited}/6, y=${afterCheckin.y}, ground=${afterCheckin.gy})`);
}
await ev(() => { window.__xl.weather.setPreset("golden", false, true); window.__xl.weather.setHour(17.15); });
await sleep(500);
const f3 = await shot("fix-03-trail-checkin");
console.log("  [shot]", path.basename(f3));

// ---------------------------------------------------------------------------
// 3. 山海健康步道步行 & 厦门空中自行车道骑行 防坠落碰撞测试
// ---------------------------------------------------------------------------
console.log("\n=== 3. 山海健康步道 & 空中自行车道 防坠落测试 ===");
const walkEdgeRes = await ev(async () => {
  const g = window.__xl;
  const p = g.player;
  const startY = p.pos.y, startGy = g.world.heightAt(p.pos.x, p.pos.z);
  let minY = startY;
  for (const keys of [["KeyA", "KeyW"], ["KeyD", "KeyW"], ["KeyA"], ["KeyD"]]) {
    const t0 = performance.now();
    for (const k of keys) g.input.keys.add(k);
    while (performance.now() - t0 < 950) {
      await new Promise((r) => requestAnimationFrame(r));
      if (p.pos.y < minY) minY = p.pos.y;
    }
    for (const k of keys) g.input.keys.delete(k);
  }
  return { startY: +startY.toFixed(2), startGy: +startGy.toFixed(2), minY: +minY.toFixed(2), endY: +p.pos.y.toFixed(2), endGy: +g.world.heightAt(p.pos.x, p.pos.z).toFixed(2) };
});
console.log("  Health trail walk edge test:", walkEdgeRes);
if (walkEdgeRes.startY - walkEdgeRes.startGy > 1.2 && walkEdgeRes.endY < walkEdgeRes.endGy + 0.9) {
  fail(`Player fell off health trail! ${JSON.stringify(walkEdgeRes)}`);
} else {
  ok(`Player stayed safely on elevated health trail (minY=${walkEdgeRes.minY}, ground=${walkEdgeRes.endGy})`);
}

// 瞬移至厦门空中自行车道并骑共享单车猛撞护栏
await ev(() => {
  const g = window.__xl;
  g.sys.fly.warp(5251, -591, "厦门空中自行车道·湖里创新园", true);
});
await sleep(900);
await settle(1500);
const skybikeRes = await ev(async () => {
  const g = window.__xl;
  const p = g.player.pos;
  const dk = g.world.deckAt(p.x, p.z, 120);
  const gy = g.world.heightAt(p.x, p.z);
  const hit = g.world.snapRoad(p.x, p.z, "bike", 25, (w) => g.world.wayClass[w] === 9);
  const bk = g.vehicles.spawn("bicycle", hit ? hit.x : p.x, hit ? hit.z : p.z, hit ? Math.atan2(hit.dx, hit.dz) : 0);
  if (dk !== null) bk.pos.y = dk;
  g.vehicles.enter(bk);
  const startY = bk.pos.y;
  let minY = startY;
  for (const dir of [-1, 1, -1]) {
    const t0 = performance.now();
    g.input.keys.add("KeyW");
    g.input.keys.delete("KeyA"); g.input.keys.delete("KeyD");
    g.input.keys.add(dir < 0 ? "KeyA" : "KeyD");
    while (performance.now() - t0 < 1100) {
      await new Promise((r) => requestAnimationFrame(r));
      if (bk.pos.y < minY) minY = bk.pos.y;
    }
  }
  g.input.keys.delete("KeyW"); g.input.keys.delete("KeyA"); g.input.keys.delete("KeyD");
  const endY = bk.pos.y, endGy = g.world.heightAt(bk.pos.x, bk.pos.z);
  return { startY: +startY.toFixed(2), startGy: +gy.toFixed(2), minY: +minY.toFixed(2), endY: +endY.toFixed(2), endGy: +endGy.toFixed(2) };
});
console.log("  Aerial bikeway edge test:", skybikeRes);
if (skybikeRes.startY - skybikeRes.startGy > 1.5 && skybikeRes.endY < skybikeRes.endGy + 1.0) {
  fail(`Bike fell off aerial bikeway! ${JSON.stringify(skybikeRes)}`);
} else {
  ok(`Bike stayed safely on aerial bikeway (startY=${skybikeRes.startY}, minY=${skybikeRes.minY}, ground=${skybikeRes.endGy})`);
}
const f4 = await shot("fix-04-skybike-guardrail");
console.log("  [shot]", path.basename(f4));
await ev(() => { const g = window.__xl; if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.exit(); } });

// ---------------------------------------------------------------------------
// 4. 画质与帧率专项采集（4 个典型场景，采样 1.6 秒实时帧率 + DrawCalls + Tris）
// ---------------------------------------------------------------------------
console.log("\n=== 4. 画质与帧率专项基准采样 ===");
const spots = [
  { name: "中山路商业街", x: -1650, z: 6150, hour: 15.0, preset: "partly" },
  { name: "环岛路滨海", x: 5450, z: 8550, hour: 17.1, preset: "golden" },
  { name: "五缘湾湿地", x: 6420, z: -2200, hour: 16.0, preset: "clear" },
  { name: "湖滨西路高架", x: hubin.x, z: hubin.z, hour: 17.0, preset: "partly" },
];
for (const s of spots) {
  await ev(({ x, z, hour, preset }) => {
    const g = window.__xl;
    g.debugCam = null;
    g.weather.setPreset(preset, false, true);
    g.weather.setHour(hour);
    g.player.teleport(x, z);
  }, s);
  await settle(1600);
  const m = await ev(async () => {
    const g = window.__xl;
    let frames = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < 1600) {
      g.player.camYaw += 0.008;
      await new Promise((r) => requestAnimationFrame(r));
      frames++;
    }
    const sec = (performance.now() - t0) / 1000;
    return {
      fps: +(frames / sec).toFixed(1),
      reportedFps: Math.round(g.perf.fps),
      calls: g.perf.calls,
      tris: g.perf.tris,
      near: g.chunks.stats.near,
      far: g.chunks.stats.far,
    };
  });
  console.log(`  [${s.name}] fps=${m.fps} (hud=${m.reportedFps}) | calls=${m.calls} | tris=${(m.tris / 1e6).toFixed(2)}M | near=${m.near} far=${m.far}`);
}

const errors = logs.filter((l) => !l.includes("favicon") && !l.includes("third-party"));
if (errors.length) {
  fail(`Console/page errors detected:\n${errors.join("\n")}`);
} else {
  ok("Zero console/WebGL errors across all checks");
}

await t.browser.close();
