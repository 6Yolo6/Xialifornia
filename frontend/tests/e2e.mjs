// XIALIFORNIA 验收脚本：在真实浏览器（本机 Chrome + GPU）里实际运行游戏，按需求第十四节逐项操作并记录结果。
// 用法：node tests/e2e.mjs [测试 id ...]    例如：node tests/e2e.mjs drive ferry
// 说明：脚本通过 window.__xl 调用与玩家按键相同的游戏逻辑（上车、导航辅助驾驶、购票、刷卡、值机等），
//       并用 simSpeed 加速模拟步进；所有判定都读取游戏真实状态，失败项如实写入报告。
import fs from "node:fs";
import path from "node:path";
import { launch, SHOTS } from "./harness.mjs";

const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const QUALITY = process.env.XL_QUALITY || "high";
const t = await launch({ quality: QUALITY });
const { ev, sleep, shot, logs, page } = t;
const results = [];
const now = () => new Date().toISOString().slice(11, 19);
const log = (...a) => console.log(`[${now()}]`, ...a);

// ---------- 页面内工具
await ev(() => {
  const g = window.__xl, w = g.world, S = window.__xlStore;
  const T = (window.T = {
    lm: (k) => w.city.landmarks.find((l) => l.key === k),
    spot: (k) => w.city.spots.find((l) => l.key === k),
    pos: () => ({ x: +g.player.pos.x.toFixed(1), y: +g.player.pos.y.toFixed(1), z: +g.player.pos.z.toFixed(1), d: w.districtAt(g.player.pos.x, g.player.pos.z) }),
    toasts: [],
    reset() { g.autopilot = false; g.walkTarget = null; g.simSpeed = 1; if (g.sys.jobs.active) g.sys.jobs.cancel(); if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.exit(); } g.nav.set(null, true); S.set({ panel: null }); g.debugCam = null; g.player.locked = false; },
    // 把目的地吸附到某交通方式可达的最近道路点
    snap(x, z, mode, max = 900) { const h = w.snapRoad(x, z, mode, max, (wy) => !(w.wayFlags[wy] & 2)); return h ? { x: h.x, z: h.z, dist: h.dist, road: w.wayLabel(h.way) } : null; },
    probe: null,
    startProbe() { T.probe = { bridges: {}, tunnels: {}, districts: [], roads: {}, minY: 1e9, odo: 0, last: null, maxSpeed: 0, blocked: {} }; },
    tick() {
      const P = T.probe; if (!P) return; const p = g.player.pos, d = w.districtAt(p.x, p.z); if (d && P.districts[P.districts.length - 1] !== d) P.districts.push(d);
      if (P.last) P.odo += Math.hypot(p.x - P.last[0], p.z - P.last[1]); P.last = [p.x, p.z]; P.minY = Math.min(P.minY, p.y);
      const v = g.vehicles.current; if (v) { P.maxSpeed = Math.max(P.maxSpeed, Math.abs(v.speed)); if (v.blocked) P.blocked[v.blocked] = (P.blocked[v.blocked] || 0) + 1; }
      const h = w.nearestRoad(p.x, p.z, null, 14); if (h) { const n = w.wayLabel(h.way), f = w.wayFlags[h.way]; if (f & 1) P.bridges[n] = (P.bridges[n] || 0) + 1; if (f & 2) P.tunnels[n] = (P.tunnels[n] || 0) + 1; P.roads[n] = (P.roads[n] || 0) + 1; }
    },
  });
  setInterval(T.tick, 120);
  const orig = S.toast.bind(S); S.toast = (text, kind, sec) => { T.toasts.push({ text, kind, h: g.weather.hour }); if (T.toasts.length > 400) T.toasts.shift(); return orig(text, kind, sec); };
});

async function until(fn, timeout, label, ...args) {
  const t0 = Date.now();
  for (;;) {
    const v = await ev(fn, ...args); if (v) return v;
    if (Date.now() - t0 > timeout) { const st = await ev(() => ({ pos: window.T.pos(), nav: window.__xl.nav.info, veh: window.__xl.vehicles.current ? { kind: window.__xl.vehicles.current.kind, speed: window.__xl.vehicles.current.speed, blocked: window.__xl.vehicles.current.blocked, onRoad: window.__xl.vehicles.current.onRoad } : null, toasts: window.T.toasts.slice(-4).map((x) => x.text) })); throw new Error(`超时：${label} ｜ 状态 ${JSON.stringify(st)}`); }
    await sleep(250);
  }
}
const assert = (c, msg) => { if (!c) throw new Error("断言失败：" + msg); };
async function test(id, name, fn) {
  if (only.length && !only.includes(id)) return;
  const r = { id, name, pass: false, details: {}, shots: [], error: null, seconds: 0 }, t0 = Date.now(); log(`▶ ${id} ${name}`);
  const nErr = logs.filter((l) => l.startsWith("[pageerror]")).length;
  try { await ev(() => window.T.reset()); await fn(r); r.pass = true; }
  catch (e) { r.error = String(e.message || e).slice(0, 1500); try { r.shots.push(path.basename(await shot("_fail_" + id))); } catch {} }
  r.seconds = Math.round((Date.now() - t0) / 1000); r.pageErrors = logs.filter((l) => l.startsWith("[pageerror]")).slice(nErr);
  if (r.pageErrors.length) { r.pass = false; r.error = (r.error ? r.error + " ｜ " : "") + "页面异常：" + r.pageErrors.join(" ; ").slice(0, 600); }
  results.push(r); log(`${r.pass ? "✔ PASS" : "✘ FAIL"} ${id} (${r.seconds}s)`, r.pass ? JSON.stringify(r.details).slice(0, 700) : r.error);
  await ev(() => { try { window.T.reset(); } catch {} });
}
const snap = async (r, name, settleMs = 1200) => { await t.settle(settleMs); r.shots.push(path.basename(await shot(name))); };

// 沿真实路网驾驶到目的地（导航辅助驾驶 = 游戏内 G 键功能），返回行驶统计
async function drive(kind, dest, { speed = 6, timeout = 420000, radius = 40 } = {}) {
  const info = await ev((kind, dest, radius) => {
    const g = window.__xl, T = window.T, mode = kind === "car" || kind === "van" ? "car" : "bike";
    let v = g.vehicles.current; if (!v || v.kind !== kind) { if (v) g.vehicles.exit(); v = g.vehicles.summon(kind); if (!v) return { err: "无法召唤载具" }; g.player.teleport(v.pos.x, v.pos.z, v.pos.y); g.vehicles.enter(v); }
    const s = T.snap(dest.x, dest.z, mode); if (!s) return { err: "目的地附近没有可达道路" };
    g.nav.set({ x: s.x, z: s.z, name: dest.name, radius }, true); const r = g.nav.route;
    T.startProbe(); return { ok: r?.ok, km: r ? r.length / 1000 : 0, snapDist: s.dist, road: s.road, from: T.pos() };
  }, kind, dest, radius);
  if (info.err) throw new Error(info.err); assert(info.ok, `路网未连通：${dest.name}`);
  await ev((speed) => { const g = window.__xl; g.autopilot = true; g.simSpeed = speed; }, speed);
  // 卡住检测：位置长时间不变则失败
  let last = null, stuck = 0; const t0 = Date.now();
  for (;;) {
    const s = await ev(() => { const g = window.__xl, v = g.vehicles.current; return { arrived: g.nav.arrived, remain: g.nav.remain, x: g.player.pos.x, z: g.player.pos.z, speed: v ? v.speed : 0, ap: g.autopilot }; });
    if (s.arrived) break;
    if (last && Math.hypot(s.x - last.x, s.z - last.z) < 2) stuck++; else stuck = 0; last = s;
    if (stuck > 40) { const st = await ev(() => ({ pos: window.T.pos(), veh: { speed: window.__xl.vehicles.current?.speed, blocked: window.__xl.vehicles.current?.blocked, onRoad: window.__xl.vehicles.current?.onRoad }, remain: window.__xl.nav.remain, toasts: window.T.toasts.slice(-3).map((x) => x.text) })); throw new Error("车辆卡住：" + JSON.stringify(st)); }
    if (Date.now() - t0 > timeout) throw new Error(`驾驶超时：剩余 ${Math.round(s.remain)} m`);
    await sleep(500);
  }
  await ev(() => { const g = window.__xl; g.simSpeed = 1; g.autopilot = false; });
  await until(() => Math.abs(window.__xl.vehicles.current?.speed ?? 0) < 2.5, 20000, "停车");
  const P = await ev(() => { const P = window.T.probe; window.T.probe = null; return { districts: P.districts, odoKm: +(P.odo / 1000).toFixed(2), bridges: Object.keys(P.bridges), tunnels: Object.keys(P.tunnels), maxKmh: Math.round(P.maxSpeed * 3.6), minY: +P.minY.toFixed(1), blocked: P.blocked, roads: Object.entries(P.roads).sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => x[0]), to: window.T.pos() }; });
  return { routeKm: +info.km.toFixed(2), ...P, from: info.from };
}
// 步行到某点（先沿步行路网导航，最后一小段直走）
async function walkTo(x, z, r = 4, { speed = 3, timeout = 180000, direct = false } = {}) {
  await ev((x, z, r, speed, direct) => { const g = window.__xl; if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.exit(); } g.simSpeed = speed; if (direct) { g.walkTarget = { x, z, run: true }; } else { g.nav.set({ x, z, name: "步行目标", radius: Math.max(3, r) }, true); g.autopilot = true; } }, x, z, r, speed, direct);
  const t0 = Date.now(); let last = null, stuck = 0, phase2 = direct;
  for (;;) {
    const s = await ev((x, z) => { const g = window.__xl, p = g.player.pos; return { d: Math.hypot(p.x - x, p.z - z), x: p.x, z: p.z, arr: g.nav.arrived, hasRoute: !!g.nav.route }; }, x, z);
    if (s.d <= r) break;
    if (last && Math.hypot(s.x - last.x, s.z - last.z) < 0.4) stuck++; else stuck = 0; last = s;
    if (!phase2 && (s.arr || stuck > 8 || s.d < 12)) { phase2 = true; stuck = 0; await ev((x, z) => { const g = window.__xl; g.walkTarget = { x, z, run: true }; }, x, z); }
    else if (phase2 && stuck > 24) throw new Error(`步行受阻：距目标 ${s.d.toFixed(1)} m ${JSON.stringify(await ev(() => window.T.pos()))}`);
    if (Date.now() - t0 > timeout) throw new Error(`步行超时：距目标 ${s.d.toFixed(1)} m`);
    await sleep(300);
  }
  await ev(() => { const g = window.__xl; g.walkTarget = null; g.simSpeed = 1; });
}
// 截图平均色（用于验证天空/光照确实随时间与天气变化）
async function meanColor(clip) {
  const b64 = await page.screenshot({ type: "png", encoding: "base64", clip });
  return ev(async (b64) => { const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode(); const c = document.createElement("canvas"); c.width = 64; c.height = 36; const x = c.getContext("2d"); x.drawImage(img, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]; }, b64);
}
const hideUi = (on) => ev((on) => { document.body.classList.toggle("shot-clean", on); }, on);

await ev(() => window.__xl.start("new")); await t.settle(1500);

// =====================================================================================
// 验收 1：从思明区移动至湖里区（轿车，真实路网，导航辅助驾驶）
await test("drive", "1. 思明区 → 湖里区（驾车）", async (r) => {
  await ev(() => { const g = window.__xl, s = window.T.spot("baicheng"); g.weather.setPreset("clear", false, true); g.weather.setHour(10); g.teleport(s.x, s.z); });
  await t.settle(800);
  const start = await ev(() => window.T.pos()); assert(start.d === "siming", "起点应在思明区，实际 " + start.d);
  const dest = await ev(() => { const l = window.T.lm("wuyuan_bay"); return { x: l.x, z: l.z, name: l.name }; });
  const d = await drive("car", dest, { speed: 6 });
  r.details = d; assert(d.districts.includes("siming") && d.districts.includes("huli"), "应经过思明与湖里：" + d.districts.join(">"));
  assert(d.to.d === "huli", "终点应在湖里区，实际 " + d.to.d); assert(d.odoKm > 5, "行驶里程过短 " + d.odoKm); assert(d.minY > -1, "车辆曾掉到海面以下 y=" + d.minY);
  await snap(r, "accept-01-siming-to-huli");
});

// 验收 2：从厦门岛前往集美（跨海大桥）
await test("bridge", "2. 厦门岛 → 集美（跨海）", async (r) => {
  await ev(() => { const g = window.__xl, l = window.T.lm("huli_commercial"), s = window.T.snap(l.x, l.z, "car"); g.weather.setPreset("partly", false, true); g.weather.setHour(15.5); g.teleport(s.x, s.z); });
  await t.settle(800);
  const start = await ev(() => window.T.pos()); assert(["huli", "siming"].includes(start.d), "起点应在岛内，实际 " + start.d);
  const dest = await ev(() => { const l = window.T.lm("jimei_school_village"); return { x: l.x, z: l.z, name: l.name }; });
  // 中途在桥上截图
  const p = drive("car", dest, { speed: 6 });
  let shotDone = false; const watcher = (async () => { for (let i = 0; i < 400 && !shotDone; i++) { await sleep(400); const on = await ev(() => { const g = window.__xl, w = g.world, p = g.player.pos, h = w.nearestRoad(p.x, p.z, null, 14); return !!h && !!(w.wayFlags[h.way] & 1) && p.y > 12 && [8, 20].includes(w.landcoverAt(p.x, p.z)); }).catch(() => false); if (on) { shotDone = true; await ev(() => { window.__xl.simSpeed = 1; }); await sleep(900); r.shots.push(path.basename(await shot("accept-02-bridge-to-jimei"))); await ev(() => { window.__xl.simSpeed = 6; }); } } })();
  const d = await p; shotDone = true; await watcher;
  r.details = d; assert(d.to.d === "jimei", "终点应在集美区，实际 " + d.to.d);
  assert(d.bridges.some((b) => /大桥/.test(b)), "应经过跨海大桥，实际桥梁：" + d.bridges.join("、")); assert(d.minY > -1, "车辆曾掉到海面以下 y=" + d.minY);
  await snap(r, "accept-02-jimei-arrival");
});

// 验收 3：乘坐轮渡抵达鼓浪屿
await test("ferry", "3. 轮渡 → 鼓浪屿", async (r) => {
  const pre = await ev(() => {
    const g = window.__xl, f = g.sys.ferry; g.weather.setPreset("clear", false, true); g.weather.setHour(10.2);
    const term = f.terminal("东渡客运码头") ?? g.world.city.ferry.terminals.find((t) => /东渡|厦鼓/.test(t.name)); const p = f.landNear(term.x, term.z); g.teleport(p[0], p[1] + 4);
    // 航线端点与两端码头的距离（验证轮渡确实连接两个码头）
    const ends = g.world.city.ferry.routes.map((rt) => { const a = rt.pts[0], b = rt.pts[rt.pts.length - 1], A = f.terminal(rt.from), B = f.terminal(rt.to); return { id: rt.id, from: rt.from, to: rt.to, dFrom: A ? Math.round(Math.hypot(a[0] - A.x, a[1] - A.z)) : null, dTo: B ? Math.round(Math.hypot(b[0] - B.x, b[1] - B.z)) : null, lengthM: Math.round(rt.lengthM), estimated: !!rt.estimatedGeometry }; });
    return { terminal: term.name, ends, ferry0: g.stats.ferry, money0: g.money, board: f.board(term.name).map((b) => ({ id: b.id, dest: b.dest, next: b.upcoming[0]?.t, source: b.source })) };
  });
  r.details.terminal = pre.terminal; r.details.routes = pre.ends; r.details.board = pre.board;
  for (const e of pre.ends) assert(e.dFrom !== null && e.dTo !== null && e.dFrom < 400 && e.dTo < 400, `航线 ${e.id} 端点离码头过远：${e.dFrom}/${e.dTo} m`);
  await snap(r, "accept-03-ferry-terminal");
  const res = await ev(() => window.__xl.sys.ferry.buy("dongdu_sanqiutian", 1, true)); assert(res === "ok", "购票失败：" + res);
  await until(() => !!window.__xl.sys.ferry.trip, 15000, "开船");
  // 航行途中：确认船在水面上、位置随时间变化
  const a = await ev(() => { const g = window.__xl, t = g.sys.ferry.trip; return { s: t.s, x: t.boat.position.x, z: t.boat.position.z, lc: g.world.landcoverAt(t.boat.position.x, t.boat.position.z) }; });
  await sleep(6000); await hideUi(false); r.shots.push(path.basename(await shot("accept-03-ferry-sailing")));
  const b = await ev(() => { const g = window.__xl, t = g.sys.ferry.trip; return t ? { s: t.s, x: t.boat.position.x, z: t.boat.position.z, lc: g.world.landcoverAt(t.boat.position.x, t.boat.position.z) } : null; });
  assert(b && Math.abs(b.s - a.s) > 20, "船舶没有移动"); assert([8, 20].includes(b.lc), "船舶不在水面上，地表类别 " + b.lc);
  await ev(() => { window.__xl.simSpeed = 5; });
  await until((n) => !window.__xl.sys.ferry.trip && window.__xl.stats.ferry > n && !window.__xl.player.locked, 240000, "到岸", pre.ferry0);
  await ev(() => { window.__xl.simSpeed = 1; }); await sleep(900);
  const end = await ev(() => { const g = window.__xl, T = window.T, t = g.sys.ferry.terminal("三丘田码头"), p = g.player.pos; const car = g.vehicles.summon("car"); return { pos: T.pos(), dTerminal: Math.round(Math.hypot(p.x - t.x, p.z - t.z)), ferry: g.stats.ferry, carOnIsland: !!car, hour: g.weather.hour }; });
  r.details.arrival = end; r.details.fare = pre.money0 - (await ev(() => window.__xl.money));
  assert(end.pos.d === "gulangyu", "到岸后应在鼓浪屿，实际 " + end.pos.d); assert(end.dTerminal < 320, "到岸点离三丘田码头过远 " + end.dTerminal + " m");
  assert(!end.carOnIsland, "鼓浪屿不应能召唤机动车"); assert(r.details.fare > 0, "未扣船票");
  await snap(r, "accept-03-gulangyu-arrival");
  // 在岛上步行到龙头路（步行路网）
  const lt = await ev(() => { const l = window.T.lm("longtou_road"), s = window.T.snap(l.x, l.z, "foot", 300); return s; });
  await walkTo(lt.x, lt.z, 8, { speed: 4, timeout: 200000 });
  r.details.walkedTo = await ev(() => window.T.pos()); assert(r.details.walkedTo.d === "gulangyu", "步行后仍应在鼓浪屿");
  await snap(r, "accept-03-gulangyu-longtou");
});

// 验收 4：环岛路日落 + 天空随时间变化
await test("sunset", "4. 环岛路日落", async (r) => {
  await ev(() => { const g = window.__xl, s = window.T.spot("huandao_road"); g.weather.setPreset("clear", false, true); g.teleport(s.x, s.z); });
  await t.settle(800);
  // 一天内多个时刻：太阳高度/方位与画面平均色都应变化
  const samples = []; await hideUi(true);
  for (const h of [5.6, 6.6, 9, 12.2, 15.5, 17.0, 17.6, 18.4, 21]) {
    await ev((h) => { const g = window.__xl; g.weather.timeScale = 0; g.weather.setHour(h); g.player.camYaw = Math.atan2(g.weather.sunDir.x, g.weather.sunDir.z); g.player.camPitch = -0.12; }, h);
    await sleep(700); const w = await ev(() => { const w = window.__xl.weather; return { el: +w.sunEl.toFixed(1), az: +w.sunAz.toFixed(1), scene: w.describe() }; });
    samples.push({ h, ...w, rgb: await meanColor({ x: 0, y: 0, width: 1600, height: 450 }) });
  }
  await hideUi(false); await ev(() => { window.__xl.weather.timeScale = 30; });
  r.details.daySamples = samples;
  const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], noon = samples.find((s) => s.h === 12.2), night = samples.find((s) => s.h === 21), dusk = samples.find((s) => s.h === 17.6);
  assert(noon.el > 40 && night.el < -18, "太阳高度未随时间变化"); assert(lum(noon.rgb) - lum(night.rgb) > 60, `正午与夜晚亮度差过小：${noon.rgb} vs ${night.rgb}`);
  assert(dusk.rgb[0] - dusk.rgb[2] > noon.rgb[0] - noon.rgb[2] + 20, `日落天空应比正午更暖：${dusk.rgb} vs ${noon.rgb}`);
  // 观景点功能：快进到日落前并面向太阳
  const info = await ev(() => { const g = window.__xl, L = g.sys.landmarks; L.watch("huandao_road", true); return { info: L.spotInfo("huandao_road"), spots: L.spots().map((s) => ({ key: s.key, name: s.name, sunset: s.sunset, azSet: Math.round(s.azSet), seaward: Math.round(s.seaward), setOverSea: s.setOverSea, riseOverSea: s.riseOverSea })) }; });
  await sleep(2500); const w = await ev(() => { const w = window.__xl.weather; return { hour: w.hour, el: w.sunEl, az: w.sunAz, sunset: w.times.sunset, date: w.date }; });
  r.details.sunsetWatch = w; r.details.spots = info.spots;
  assert(w.el > -2 && w.el < 12, "观景时太阳应接近地平线，高度 " + w.el.toFixed(1)); assert(Math.abs(w.sunset - 17.3) < 0.5, "11 月厦门日落应在 17:18 前后，计算值 " + w.sunset);
  assert(new Set(info.spots.map((s) => s.setOverSea)).size > 1, "各观景点的落日是否落海应有区别");
  await ev(() => { window.__xl.weather.setPreset("golden", false, true); }); await sleep(2500); await snap(r, "accept-04-huandao-sunset", 600);
  // 骑电动车沿环岛路追日落
  const dest = await ev(() => { const l = window.T.spot("huangcuo"); return { x: l.x, z: l.z, name: l.name }; });
  const d = await drive("ebike", dest, { speed: 4, radius: 60 }); r.details.ebikeRide = { km: d.odoKm, roads: d.roads, maxKmh: d.maxKmh };
  assert(d.odoKm > 1, "骑行距离过短"); await snap(r, "accept-04-huandao-ebike");
});

// 验收 5：切换台风后火烧云天气 + 台风停航
await test("weather", "5. 台风后火烧云 / 天气切换", async (r) => {
  await ev(() => { const g = window.__xl, s = window.T.spot("baicheng"); g.teleport(s.x, s.z); g.weather.setPreset("clear", false, true); g.weather.setHour(12); });
  await t.settle(800); await hideUi(true);
  const out = {};
  for (const id of ["clear", "overcast", "rainstorm", "thunder", "typhoon", "golden", "peach", "purple", "firecloud", "typhoon_afterglow", "post_storm"]) {
    await ev((id) => { const g = window.__xl; g.weather.setPreset(id, true, true); g.player.camYaw = Math.atan2(g.weather.sunDir.x, g.weather.sunDir.z) + (id === "typhoon_afterglow" ? -0.27 : 0); g.player.camPitch = -0.16; }, id);
    await sleep(2600); const w = await ev(() => { const w = window.__xl.weather, c = w.cur; return { hour: +w.hour.toFixed(2), el: +w.sunEl.toFixed(1), wind: +c.wind.toFixed(1), rain: +c.rain.toFixed(2), wave: +(c.wave ?? 0).toFixed(2), wet: +(c.wet ?? 0).toFixed(2), cloud: +(c.cover ?? c.cloud ?? 0).toFixed(2), ferrySuspended: w.ferrySuspended, outdoorSuspended: w.outdoorSuspended, scene: w.describe() }; });
    out[id] = { ...w, rgb: await meanColor({ x: 0, y: 0, width: 1600, height: 500 }) };
    if (["typhoon", "firecloud", "typhoon_afterglow", "post_storm", "thunder", "peach", "purple"].includes(id)) r.shots.push(path.basename(await shot("accept-05-" + id.replace(/_/g, "-"))));
  }
  await hideUi(false); r.details.presets = out;
  const d = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  assert(d(out.clear.rgb, out.typhoon_afterglow.rgb) > 60, "台风后晚霞与晴天画面差异过小"); assert(d(out.typhoon.rgb, out.typhoon_afterglow.rgb) > 40, "台风与台风后晚霞画面差异过小");
  assert(out.typhoon_afterglow.rgb[0] > out.typhoon_afterglow.rgb[2] + 15, "台风后晚霞应偏暖红：" + out.typhoon_afterglow.rgb); assert(out.firecloud.rgb[0] > out.firecloud.rgb[2] + 25, "火烧云应偏橙红：" + out.firecloud.rgb);
  assert(out.typhoon.ferrySuspended && out.typhoon.wind > 17, "台风应触发轮渡停航"); assert(!out.typhoon_afterglow.ferrySuspended || out.typhoon_afterglow.wind > 17, "停航判定应与风速一致");
  assert(out.typhoon.rain > 0.6 && out.clear.rain === 0, "降雨参数未随天气变化"); assert(out.typhoon.wave > out.clear.wave, "台风浪应大于晴天");
  // 台风下：轮渡购票被拒、户外配送暂停、玩家收到恶劣天气提示
  const ty = await ev(async () => { const g = window.__xl, T = window.T; g.weather.setPreset("typhoon", false, true); g.weather.setHour(10.5); await new Promise((r) => setTimeout(r, 1500)); const n = T.toasts.length; const buy = g.sys.ferry.buy("dongdu_sanqiutian", 1, true); const can = g.sys.jobs.canWork("food"); await new Promise((r) => setTimeout(r, 600)); return { buy, canWork: can, warned: T.toasts.some((x) => /恶劣天气预警|暴雨预警/.test(x.text)), ferrySuspended: g.weather.ferrySuspended }; });
  r.details.typhoonRules = ty; assert(ty.buy !== "ok" && /停航/.test(ty.buy), "台风时轮渡应停航：" + ty.buy); assert(ty.canWork && /暂停/.test(ty.canWork), "台风时户外配送应暂停"); assert(ty.warned, "应有恶劣天气提示");
  // 季节切换
  r.details.seasons = await ev(() => { const g = window.__xl, w = g.weather, o = {}; for (const s of ["spring", "summer", "autumn", "winter"]) { w.setSeason(s); o[s] = { date: w.date, sunrise: +w.times.sunrise.toFixed(2), sunset: +w.times.sunset.toFixed(2), temp: w.temperature, humidity: w.humidity }; } w.date = "2026-11-26"; w.setPreset("partly", false, true); return o; });
  assert(r.details.seasons.summer.sunset - r.details.seasons.winter.sunset > 1, "夏冬日落时间应不同");
});

// 验收 6：完成一次快递配送
await test("courier", "6. 快递配送", async (r) => {
  await ev(() => { const g = window.__xl; g.weather.setPreset("partly", false, true); g.weather.setHour(9.5); });
  const o = await ev(() => { const g = window.__xl, J = g.sys.jobs, list = J.offers("courier"); window.T.offers = list; return list.map((o) => ({ id: o.id, tpl: o.tpl, route: o.route, pickup: o.pickup.name, pickupSrc: o.pickup.source, drop: o.drop.name, dropSrc: o.drop.source, district: o.drop.district, km: +o.km.toFixed(2), limitMin: Math.round(o.limitSec / 60), reward: o.reward, roadOk: o.roadOk, recipient: o.recipient, cargo: o.cargo })); });
  r.details.offers = o; assert(o.length >= 5, "快递订单模板应至少生成 5 条，实际 " + o.length); assert(o.every((x) => x.roadOk), "存在路网不连通的订单"); assert(o.every((x) => x.id && x.recipient && x.cargo && x.limitMin > 0 && x.reward > 0), "订单字段不完整");
  const pickTpl = process.env.XL_COURIER || "c3"; const idx = Math.max(0, o.findIndex((x) => x.tpl === pickTpl)); r.details.order = o[idx];
  const st0 = await ev((idx) => { const g = window.__xl, J = g.sys.jobs; const ok = J.accept(window.T.offers[idx], true); return { ok, courier0: g.stats.courier, money0: g.money, van: !!J.order?.van, dPickup: J.order ? Math.hypot(g.player.pos.x - J.order.pickup.x, g.player.pos.z - J.order.pickup.z) : -1 }; }, idx);
  assert(st0.ok && st0.van, "接单失败或未生成面包车"); await t.settle(1000);
  if (st0.dPickup > 30) { const pk = await ev(() => { const o = window.__xl.sys.jobs.order; return { x: o.pickup.x, z: o.pickup.z }; }); await walkTo(pk.x, pk.z, 28, { speed: 3 }); }
  assert(await ev(() => window.__xl.sys.jobs.load()), "装货失败（不在网点范围内）"); await sleep(1200); r.shots.push(path.basename(await shot("accept-06-courier-loading")));
  await until(() => window.__xl.sys.jobs.order?.stage === "to_drop", 30000, "装货完成");
  // 步行到面包车并上车
  const van = await ev(() => { const v = window.__xl.sys.jobs.order.van; return { x: v.pos.x, z: v.pos.z }; }); await walkTo(van.x, van.z, 3.4, { speed: 2, direct: true });
  await ev(() => { const g = window.__xl, v = g.sys.jobs.order.van; g.vehicles.enter(v); g.nav.plan(); window.T.startProbe(); g.autopilot = true; g.simSpeed = 6; });
  let mid = false; const t0 = Date.now(), route0 = await ev(() => ({ ok: window.__xl.nav.route?.ok, km: window.__xl.nav.route?.length / 1000 })); assert(route0.ok, "配送路线未连通");
  for (;;) { const s = await ev(() => { const g = window.__xl; return { arr: g.nav.arrived, remain: g.nav.remain, sp: g.vehicles.current?.speed ?? 0 }; }); if (s.arr) break; if (!mid && s.remain < route0.km * 500) { mid = true; await ev(() => { window.__xl.simSpeed = 1; }); await sleep(900); r.shots.push(path.basename(await shot("accept-06-courier-driving"))); await ev(() => { window.__xl.simSpeed = 6; }); } if (Date.now() - t0 > 420000) throw new Error("快递驾驶超时，剩余 " + Math.round(s.remain) + " m"); await sleep(500); }
  await ev(() => { const g = window.__xl; g.simSpeed = 1; g.autopilot = false; }); await until(() => Math.abs(window.__xl.vehicles.current?.speed ?? 0) < 2.5, 20000, "停车");
  const probe = await ev(() => { const P = window.T.probe; window.T.probe = null; const g = window.__xl; g.vehicles.exit(); return { odoKm: +(P.odo / 1000).toFixed(2), maxKmh: Math.round(P.maxSpeed * 3.6), roads: Object.entries(P.roads).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]), exited: !g.vehicles.current, c: g.sys.jobs.order.customer }; });
  r.details.driven = probe; assert(probe.exited, "未能下车");
  await walkTo(probe.c.x, probe.c.z, 3.4, { speed: 2, timeout: 120000 });
  await snap(r, "accept-06-courier-handover", 500); assert(await ev(() => window.__xl.sys.jobs.handover()), "交付失败（未到收件人身边）");
  await until((n) => window.__xl.stats.courier > n && !window.__xl.sys.jobs.order, 20000, "交付完成", st0.courier0);
  const end = await ev(() => { const g = window.__xl, h = g.sys.jobs.history[0]; return { money: g.money, courier: g.stats.courier, history: h, streak: g.sys.jobs.streak.courier, nextTags: g.sys.jobs.offers("courier")[0]?.tags }; });
  r.details.result = end; assert(end.money > st0.money0, "未获得报酬"); assert(end.history?.job === "courier", "未写入完成记录"); assert(end.streak >= 1 || /超时/.test(end.history.note), "连单计数异常");
});

// 验收 7：完成一次外卖配送
await test("food", "7. 外卖配送", async (r) => {
  await ev(() => { const g = window.__xl; g.weather.setPreset("clear", false, true); g.weather.setHour(11.6); const s = window.T.lm("shapowei"); g.teleport(s.x, s.z); });
  await t.settle(800);
  const o = await ev(() => { const g = window.__xl, J = g.sys.jobs, list = J.offers("food"); window.T.offers = list; return list.map((o) => ({ id: o.id, tpl: o.tpl, route: o.route, pickup: o.pickup.name, pickupSrc: o.pickup.source, drop: o.drop.name, dropSrc: o.drop.source, km: +o.km.toFixed(2), limitMin: Math.round(o.limitSec / 60), reward: o.reward, roadOk: o.roadOk, tags: o.tags, cargo: o.cargo })); });
  r.details.offers = o; assert(o.length >= 4, "外卖路线应至少生成 4 条，实际 " + o.length); assert(o.every((x) => x.roadOk), "存在路网不连通的外卖单"); assert(o.some((x) => x.tags.some((s) => /午高峰/.test(s))), "11:36 应有午高峰加成");
  const idx = Math.max(0, o.findIndex((x) => x.tpl === (process.env.XL_FOOD || "A"))); r.details.order = o[idx];
  const st0 = await ev((idx) => { const g = window.__xl, J = g.sys.jobs, ok = J.accept(window.T.offers[idx], true); const v = g.vehicles.list.find((v) => v.kind === "ebike"); return { ok, food0: g.stats.food, money0: g.money, hasBike: !!v }; }, idx);
  assert(st0.ok && st0.hasBike, "接单失败或没有电动车"); await t.settle(800);
  const bike = await ev(() => { const g = window.__xl, v = g.vehicles.list.find((v) => v.kind === "ebike"); return { x: v.pos.x, z: v.pos.z }; }); await walkTo(bike.x, bike.z, 3.2, { speed: 2, direct: true });
  await ev(() => { const g = window.__xl, v = g.vehicles.list.find((v) => v.kind === "ebike"); g.vehicles.enter(v); g.nav.plan(); g.autopilot = true; g.simSpeed = 5; window.T.startProbe(); });
  const bat0 = await ev(() => window.__xl.vehicles.current.battery);
  await until(() => { const g = window.__xl, o = g.sys.jobs.order; return Math.hypot(g.player.pos.x - o.pickup.x, g.player.pos.z - o.pickup.z) < 30 || g.nav.arrived; }, 240000, "到店");
  await ev(() => { const g = window.__xl; g.autopilot = false; g.simSpeed = 1; }); await until(() => Math.abs(window.__xl.vehicles.current?.speed ?? 0) < 1, 20000, "到店停车");
  const dP = await ev(() => { const g = window.__xl, o = g.sys.jobs.order; return Math.hypot(g.player.pos.x - o.pickup.x, g.player.pos.z - o.pickup.z); });
  if (dP > 33) { const pk = await ev(() => { const g = window.__xl, o = g.sys.jobs.order; g.vehicles.exit(); return { x: o.pickup.x, z: o.pickup.z }; }); await walkTo(pk.x, pk.z, 30, { speed: 2 }); }
  await snap(r, "accept-07-food-pickup", 500); assert(await ev(() => window.__xl.sys.jobs.load()), "取餐失败");
  await until(() => window.__xl.sys.jobs.order?.stage === "to_drop", 30000, "取餐完成");
  await ev(() => { const g = window.__xl; if (!g.vehicles.current) { const v = g.vehicles.list.find((v) => v.kind === "ebike"); g.player.teleport(v.pos.x, v.pos.z, v.pos.y); g.vehicles.enter(v); } g.nav.plan(); g.autopilot = true; g.simSpeed = 5; });
  const km = await ev(() => window.__xl.nav.route.length / 1000); let mid = false; const t0 = Date.now();
  for (;;) { const s = await ev(() => { const g = window.__xl; return { arr: g.nav.arrived, remain: g.nav.remain }; }); if (s.arr) break; if (!mid && s.remain < km * 500) { mid = true; await ev(() => { window.__xl.simSpeed = 1; }); await sleep(900); r.shots.push(path.basename(await shot("accept-07-food-riding"))); await ev(() => { window.__xl.simSpeed = 5; }); } if (Date.now() - t0 > 300000) throw new Error("外卖骑行超时，剩余 " + Math.round(s.remain) + " m"); await sleep(400); }
  await ev(() => { const g = window.__xl; g.simSpeed = 1; g.autopilot = false; }); await until(() => Math.abs(window.__xl.vehicles.current?.speed ?? 0) < 2.5, 20000, "停车");
  const probe = await ev(() => { const P = window.T.probe; window.T.probe = null; const g = window.__xl, bat = g.vehicles.current.battery; g.vehicles.exit(); return { odoKm: +(P.odo / 1000).toFixed(2), maxKmh: Math.round(P.maxSpeed * 3.6), roads: Object.entries(P.roads).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]), battery: bat, c: g.sys.jobs.order.customer }; });
  r.details.ridden = probe; assert(probe.battery < bat0, "电量未随骑行消耗");
  await walkTo(probe.c.x, probe.c.z, 3.4, { speed: 2, timeout: 120000 });
  await snap(r, "accept-07-food-handover", 500); assert(await ev(() => window.__xl.sys.jobs.handover()), "交付失败");
  await until((n) => window.__xl.stats.food > n && !window.__xl.sys.jobs.order, 20000, "交付完成", st0.food0);
  const end = await ev(() => { const g = window.__xl, J = g.sys.jobs; return { money: g.money, food: g.stats.food, history: J.history[0], rating: J.rating }; });
  r.details.result = end; assert(end.money > st0.money0, "未获得报酬"); assert(end.history?.stars >= 1, "应有顾客评价");
  // 雨天补贴
  r.details.rainTags = await ev(() => { const g = window.__xl; g.weather.setPreset("drizzle", false, true); g.weather.cur.rain = Math.max(g.weather.cur.rain, 0.3); const tags = g.sys.jobs.offers("food")[0]?.tags ?? []; g.weather.setPreset("clear", false, true); return tags; });
});

// 验收 8：完成一次地铁通勤（厦门北站 → 吕厝，1 号线跨海进岛）
await test("metro", "8. 地铁通勤", async (r) => {
  const net = await ev(() => { const g = window.__xl, m = g.sys.metro; return { mode: g.sys.airport.mode, lines: m.info().map((l) => ({ ref: l.ref, km: +l.lengthKm.toFixed(1), open: l.stations.filter((s) => s.open).length, closed: l.stations.filter((s) => !s.open).map((s) => s.name), sim: l.stations.filter((s) => s.sim).map((s) => s.name), first: l.stations[0].name, last: l.stations[l.stations.length - 1].name })), options: g.sys.jobs.commuteOptions().map((o) => ({ id: o.id, name: o.name, available: o.available, reason: o.reason, legs: o.legs.map((l) => `${l.line}:${l.from}>${l.to}(${l.stops})`) })), airportStation: m.stationNames().includes("翔安机场") && m.linesAt("翔安机场").length > 0 }; });
  r.details.network = net; assert(net.mode === "construction", "默认应为建设及转场观察情景"); assert(net.lines.map((l) => l.ref).join() === "1,2,3,4,6", "线路应为 1/2/3/4/6");
  assert(net.lines.every((l) => l.sim.length === 0), "默认情景下不应出现机场模拟延伸站"); assert(!net.airportStation, "默认情景下机场站不应开放"); assert(!net.options.find((o) => o.id === "C").available && !net.options.find((o) => o.id === "D").available, "机场通勤路线在默认情景下应不可用");
  const c0 = await ev(() => { const g = window.__xl; const ok = g.sys.jobs.startCommute("A"); return { ok, commute0: g.stats.commute, money0: g.money, card0: g.card }; }); assert(c0.ok, "无法开始通勤");
  await until(() => window.__xl.sys.jobs.commute?.stage === "home" && window.__xl.interactables.some((i) => i.id === "job:bed"), 15000, "进入家中"); await sleep(1500);
  r.details.wake = await ev(() => ({ hour: window.__xl.weather.hour, date: window.__xl.weather.date, home: window.__xl.sys.jobs.commute.home, office: window.__xl.sys.jobs.commute.office, legs: window.__xl.sys.jobs.commute.legsText }));
  r.shots.push(path.basename(await shot("accept-08-commute-home")));
  await ev(() => { const g = window.__xl, I = (id) => g.interactables.find((i) => i.id === id); I("job:bed").act(); I("job:phone").act(); I("job:door").act(); });
  await until(() => window.__xl.sys.jobs.commute?.stage === "to_station", 15000, "出门"); await t.settle(800);
  const stn = await ev(() => { const g = window.__xl, I = g.interactables.find((i) => i.id === "metroS:厦门北站"); return I ? { x: I.pos.x, z: I.pos.z, r: I.r, d: Math.hypot(g.player.pos.x - I.pos.x, g.player.pos.z - I.pos.z) } : null; }); assert(stn, "找不到厦门北站地面站牌");
  r.details.walkToStationM = Math.round(stn.d); await walkTo(stn.x, stn.z, Math.max(3, stn.r - 2), { speed: 4, timeout: 240000 });
  await snap(r, "accept-08-commute-station-entrance", 500);
  await ev(() => { window.__xl.interactables.find((i) => i.id === "metroS:厦门北站").act(); });
  await until(() => window.__xl.sys.metro.state === "hall", 15000, "进站"); await sleep(1500); r.shots.push(path.basename(await shot("accept-08-metro-hall")));
  assert(await ev(() => window.__xl.sys.metro.topUp()), "充值失败"); assert(await ev(() => window.__xl.sys.metro.tapIn()), "刷卡进站失败");
  await ev(() => { window.__xl.sys.metro.autoAlight = true; });
  // 等待行程方向的列车到站再上车（方向不对的车放过）
  await until(() => { const m = window.__xl.sys.metro, L = m.leg; return m.plat.phase === "dwell" && L && m.plat.dir === L.dir && m.line.ref === L.line; }, 240000, "等待行程方向列车");
  r.shots.push(path.basename(await shot("accept-08-metro-platform"))); assert(await ev(() => window.__xl.sys.metro.board()), "上车失败");
  await sleep(5000); r.shots.push(path.basename(await shot("accept-08-metro-cabin")));
  await ev(() => { window.__xl.simSpeed = 6; });
  const seen = new Set(); const t0 = Date.now();
  for (;;) { const s = await ev(() => { const m = window.__xl.sys.metro; return { state: m.state, st: m.station?.name, ride: m.ride ? m.ride.L.stations[m.ride.i].name : null, flag: m.ride ? m.tmp.flag : 0 }; }); if (s.ride) seen.add(s.ride); if (s.state === "hall" && s.st === "吕厝") break; if (s.state === "none") throw new Error("意外离开地铁"); if (Date.now() - t0 > 400000) throw new Error("乘车超时，当前 " + JSON.stringify(s)); await sleep(400); }
  await ev(() => { window.__xl.simSpeed = 1; }); r.details.stationsPassed = [...seen];
  assert(seen.has("集美学村") && seen.has("高崎"), "1 号线应经集美学村、高崎跨海进岛，实际经过：" + [...seen].join("、"));
  await sleep(1200); r.shots.push(path.basename(await shot("accept-08-metro-arrive-lvcuo")));
  assert(await ev(() => window.__xl.sys.metro.tapOut()), "刷卡出站失败"); await ev(() => window.__xl.sys.metro.exitToSurface());
  await until(() => window.__xl.sys.jobs.commute?.stage === "to_office", 15000, "出站后切换到步行上班"); await t.settle(800);
  const off = await ev(() => { const c = window.__xl.sys.jobs.commute.office; return { x: c.x, z: c.z, name: c.name, d: Math.hypot(window.__xl.player.pos.x - c.x, window.__xl.player.pos.z - c.z) }; });
  r.details.walkToOfficeM = Math.round(off.d); await walkTo(off.x, off.z, 26, { speed: 4, timeout: 240000 });
  await snap(r, "accept-08-commute-office", 500); assert(await ev(() => window.__xl.sys.jobs.clockIn()), "打卡失败");
  const end = await ev(() => { const g = window.__xl; return { commute: g.stats.commute, money: g.money, card: g.card, history: g.sys.jobs.history[0], hour: g.weather.hour, pos: window.T.pos() }; });
  r.details.result = end; assert(end.commute === c0.commute0 + 1, "通勤计数未增加"); assert(end.card < c0.card0 + 20, "未扣地铁票价"); assert(end.pos.d === "siming" || end.pos.d === "huli", "应到达岛内，实际 " + end.pos.d);
  // 换乘规划（路线 B：五缘湾 → 湖滨中路，3 号线转 2 号线）
  r.details.transferPlan = await ev(() => window.__xl.sys.metro.plan("五缘湾", "湖滨中路")?.map((l) => `${l.line} 号线 ${l.from}→${l.to} ${l.stops} 站`));
  assert(r.details.transferPlan?.length >= 1, "换乘规划失败");
});

// ---------- 机场流程驱动：按当前步骤调用与玩家按键相同的动作（E/F），步行由游戏内「室内引导」(G) 完成
await ev(() => {
  const g = window.__xl, T = window.T, GX = [380, 440, 500, 560, 620].map((x) => x + 3.7); let cool = 0;
  T.apt = () => { const a = g.sys.airport, l = a.local, t = a.trip, r = a.arr; return { mode: a.mode, step: a.step, l: [Math.round(l[0]), Math.round(l[1])], y: +g.player.pos.y.toFixed(1), fy: +a.fy.toFixed(1), indoor: a.indoor, inside: a.inside(l[0], l[1]), busy: !!a.busy, fl: a.fl ? a.fl.kind + ":" + a.fl.stage : null, trip: t ? { no: t.f.no, city: t.f.city, gate: t.f.gate, pass: t.pass, bag: t.bag, secured: t.secured, phase: t.phase, missed: t.missed } : null, arr: r ? { no: r.f.no, city: r.f.city, gate: r.f.gate, belt: r.f.belt, intl: r.f.intl, phase: r.phase, bag: r.bag, gotBag: r.gotBag } : null, hour: +g.weather.hour.toFixed(2), date: g.weather.date, flights: g.stats.flights, alt: a.mover ? Math.round(a.mover.alt) : 0 }; };
  T.aptDone = [];
  T.aptStep = () => {
    const a = g.sys.airport, l = a.local, t = a.trip, r = a.arr, near = (x, z, d) => Math.hypot(l[0] - x, l[1] - z) <= d, now = performance.now();
    if (a.busy || now < cool) return T.apt(); let did = "";
    if (t && !a.fl) {
      const open = t.f.time + (t.f.delayMin || 0) / 60 - 0.5, gx = GX[t.f.gate - 1];
      if (!t.pass) { if (near(-20, 27, 9) && a.checkIn("gtc")) did = "checkin:gtc"; else if (near(200, 24, 9) && a.checkIn("kiosk")) did = "checkin:kiosk"; }
      else if (!t.secured) { if (T.wantBag && t.bag === "none") { if (near(256, 31, 10) && a.dropBag()) did = "bagdrop"; } else if (near(262, 0, 12) && l[0] <= 268 && a.passSecurity()) did = "security"; }
      else if (t.phase === "airside") { if (g.weather.hour < open) { if (near(304, 60, 40) || l[0] > 272) { if (a.waitBoarding()) did = "wait"; } } else if (near(gx, 16, 7) && a.boardNow()) did = "board"; }
    } else if (r) {
      if (r.phase === "parked" && a.deplane()) did = "deplane";
      else if (r.phase === "concourse" && near(300, -54, 9) && a.enterArrivals()) did = "arrivals";
      else if (r.phase === "immigration" && near(300, -101, 10) && a.immigration()) did = "immigration";
      else if (r.phase === "baggage" && near(300, (r.f.belt <= 2 ? -160 : -225) + 8, 12) && a.claimBag()) did = "claim";
    }
    if (did) { cool = now + 1800; T.aptDone.push(did); }
    return { ...T.apt(), did };
  };
  T.aptWalk = (lx, lz) => { const a = g.sys.airport, w = a.frame.world(lx, lz); g.walkTarget = { x: w[0], z: w[1], run: true }; };
});
async function aptRun(cond, label, timeout = 300000, onState) {
  const t0 = Date.now(); let last = null, same = 0;
  for (;;) {
    const s = await ev(() => window.T.aptStep()); if (onState) await onState(s); if (cond(s)) return s;
    const key = JSON.stringify([s.l, s.step, s.fl, s.busy, s.alt]); if (key === last) same++; else same = 0; last = key;
    if (same > 120) throw new Error(`机场流程停滞（${label}）：${JSON.stringify(s)} toasts=${JSON.stringify(await ev(() => window.T.toasts.slice(-3).map((x) => x.text)))}`);
    if (Date.now() - t0 > timeout) throw new Error(`机场流程超时（${label}）：${JSON.stringify(s)}`);
    await sleep(300);
  }
}

// 验收 9：从城市到机场，从翔安机场 GTC 步行进入航站楼（含情景区分）
await test("gtc", "9. 机场 GTC → 航站楼", async (r) => {
  // 9a 建设及转场观察情景：不得当作已开放
  const cons = await ev(async () => { const g = window.__xl, a = g.sys.airport, m = g.sys.metro; a.setMode("construction", true); g.weather.setPreset("clear", false, true); g.weather.setHour(9.6);
    const lm = window.T.lm("xiangan_new_town"), s = window.T.snap(lm.x, lm.z, "foot"); g.teleport(s.x, s.z);
    const out = { mode: a.mode, book: a.book(), arrival: a.startArrival(), brt: a.goToAirport("brt"), metroStation: m.linesAt("翔安机场").length, simStations: m.info().flatMap((l) => l.stations.filter((s) => s.sim).map((s) => s.name)), commuteC: g.sys.jobs.commuteOptions().find((o) => o.id === "C").available, info: { departures: a.info().departures.length, bookable: a.info().bookable.length } };
    return out; });
  r.details.construction = cons; assert(cons.mode === "construction" && cons.book !== "ok" && /投运准备/.test(cons.book), "投运准备阶段不应能订票"); assert(cons.arrival !== "ok" && cons.brt !== "ok", "投运准备阶段不应有到达航班/机场巴士");
  assert(cons.metroStation === 0 && cons.simStations.length === 0 && !cons.commuteC, "投运准备阶段机场地铁延伸段不应运营"); assert(cons.info.departures === 0 && cons.info.bookable === 0, "投运准备阶段不应显示商业航班");
  // 投运准备阶段仍可打车到车道边观察
  const taxi = await ev(() => window.__xl.sys.airport.goToAirport("taxi")); assert(taxi === "ok", "出租车前往机场失败：" + taxi); await sleep(1500); await t.settle(1500);
  const c2 = await ev(() => { const g = window.__xl, a = g.sys.airport, I = (id) => g.interactables.find((i) => i.id === id); return { apt: window.T.apt(), kiosk: I("apt:kiosk").prompt(), security: I("apt:security").prompt(), takeTransport: a.takeTransport("taxi", "xiamen_station"), checkIn: a.checkIn("kiosk") }; });
  r.details.constructionOnSite = c2; assert(/投运准备/.test(c2.kiosk || ""), "值机设备应提示未开放"); assert(c2.takeTransport !== "ok" && c2.checkIn === false, "投运准备阶段不应能值机/乘坐机场交通");
  await ev(() => { const g = window.__xl; g.player.camYaw = g.sys.airport.yawOf(1, -0.4); g.player.camPitch = 0.05; }); await sleep(600); r.shots.push(path.basename(await shot("accept-09-airport-construction-mode")));
  // 9b 正式投运模拟情景
  const op = await ev(() => { const g = window.__xl, a = g.sys.airport, m = g.sys.metro; a.setMode("operational", true); g.weather.setHour(9.7); const lm = window.T.lm("xiangan_new_town"), s = window.T.snap(lm.x, lm.z, "foot"); g.teleport(s.x, s.z);
    return { mode: a.mode, lines: m.info().filter((l) => l.extended).map((l) => ({ ref: l.ref, sim: l.stations.filter((s) => s.sim).map((s) => s.name) })), at: m.linesAt("翔安机场").map((l) => l.ref), commute: g.sys.jobs.commuteOptions().filter((o) => o.needsAirport).map((o) => ({ id: o.id, available: o.available, legs: o.legs.map((l) => `${l.line}:${l.from}>${l.to}(${l.stops})`) })), brt: a.goToAirport("brt") }; });
  r.details.operational = op; assert(op.at.join() === "3,4", "投运模拟下机场站应由 3、4 号线服务，实际 " + op.at.join()); assert(op.commute.every((c) => c.available), "机场通勤路线 C/D 应可用"); assert(op.brt === "ok", "BRT 前往机场失败：" + op.brt);
  await sleep(1500); const brtAt = await ev(() => window.T.apt()); r.details.brtArrive = brtAt.l; assert(brtAt.l[0] < -120 && Math.abs(brtAt.l[1]) < 30, "BRT 应抵达 GTC 西侧站台，实际 " + brtAt.l);
  // 9c 乘地铁 3 号线机场延伸段抵达机场站 → 出站即 GTC
  const m0 = await ev(() => { const g = window.__xl, m = g.sys.metro; m.setItinerary(m.plan("双沪", "翔安机场")); const ok = m.enterStation("双沪", "3"); m.autoAlight = true; return { ok, tap: m.tapIn(), leg: m.leg && { line: m.leg.line, dir: m.leg.dir, stops: m.leg.stops } }; });
  assert(m0.ok && m0.tap && m0.leg, "无法在双沪站进站：" + JSON.stringify(m0));
  await until(() => { const m = window.__xl.sys.metro, L = m.leg; return m.plat.phase === "dwell" && L && m.plat.dir === L.dir; }, 240000, "等待开往机场方向列车"); assert(await ev(() => window.__xl.sys.metro.board()), "上车失败");
  await ev(() => { window.__xl.simSpeed = 5; }); await until(() => { const m = window.__xl.sys.metro; return m.state === "hall" && m.station?.name === "翔安机场"; }, 240000, "到达翔安机场站"); await ev(() => { window.__xl.simSpeed = 1; });
  await sleep(1200); r.shots.push(path.basename(await shot("accept-09-metro-airport-station")));
  assert(await ev(() => window.__xl.sys.metro.tapOut()), "出站刷卡失败"); await ev(() => window.__xl.sys.metro.exitToSurface()); await sleep(800); await t.settle(1500);
  const g0 = await ev(() => window.T.apt()); r.details.metroExit = g0; assert(g0.l[0] > -132 && g0.l[0] < 12 && Math.abs(g0.l[1]) < 82, "地铁出站后应位于 GTC 内，实际局部坐标 " + g0.l); assert(Math.abs(g0.y - g0.fy) < 1.2, `出站后应站在 GTC 地面（y=${g0.y}, 地面=${g0.fy}）`);
  await ev(() => { const g = window.__xl; g.player.camYaw = g.sys.airport.yawOf(1, 0); g.player.camPitch = 0.12; }); await sleep(900); r.shots.push(path.basename(await shot("accept-09-gtc-hall")));
  // 9d 订票 → GTC 自助值机 → 步行连廊 → 进入 T1
  const bk = await ev(() => { const a = window.__xl.sys.airport; window.T.wantBag = true; const res = a.book(); a.autoGuide = true; return { res, trip: window.T.apt().trip, board: a.departures(6).map((f) => `${f.no} ${f.city} G${f.gate}`) }; });
  r.details.booking = bk; assert(bk.res === "ok", "订票失败：" + bk.res);
  await ev(() => { window.__xl.simSpeed = 2; });
  await aptRun((s) => s.trip?.pass, "GTC 自助值机", 120000); r.shots.push(path.basename(await shot("accept-09-gtc-checkin")));
  let midShot = false; const path0 = [];
  const s1 = await aptRun((s) => s.l[0] > 194 && s.inside, "GTC → T1 步行连廊", 240000, async (s) => { path0.push(s.l); if (!midShot && s.l[0] > 90) { midShot = true; r.shots.push(path.basename(await shot("accept-09-gtc-terminal-walkway"))); } });
  await ev(() => { window.__xl.simSpeed = 1; });
  r.details.enteredTerminal = s1; r.details.walkwayMaxOffAxisM = Math.max(...path0.filter((p) => p[0] > 12 && p[0] < 188).map((p) => Math.abs(p[1])));
  assert(s1.indoor && Math.abs(s1.y - s1.fy) < 1, "应已进入 T1 室内地面"); assert(r.details.walkwayMaxOffAxisM <= 12.5, "应沿连廊步行（未穿墙）");
  await sleep(600); r.shots.push(path.basename(await shot("accept-09-terminal-landside")));
});

// 验收 10：值机、托运、安检、候机、登机、起飞；并完成到达反向流程
await test("flight", "10. 机场值机 / 安检 / 候机 / 登机 + 到达流程", async (r) => {
  // 可单独运行：若尚未在流程中则直接从 GTC 开始
  const pre = await ev(() => { const g = window.__xl, a = g.sys.airport; if (a.mode !== "operational") a.setMode("operational", true); if (!a.trip || a.trip.phase !== "landside") { if (a.arr || a.fl) return { err: "有未结束的航班流程" }; g.weather.setPreset("clear", false, true); if (g.weather.hour < 6.2 || g.weather.hour > 20) g.weather.setHour(10); a.put(-112, 0, 1, 0); const res = a.book(); if (res !== "ok") return { err: res }; }
    window.T.wantBag = true; a.autoGuide = true; a.chainArrival = true; g.simSpeed = 2; return { apt: window.T.apt(), flights0: g.stats.flights, money0: g.money }; });
  assert(!pre.err, "无法开始出发流程：" + pre.err); r.details.start = pre.apt;
  if (!pre.apt.trip.pass) await aptRun((s) => s.trip?.pass, "值机", 240000);
  // 行李托运：先由室内引导走进 T1（单独运行时起点在 GTC），再走到自助托运设备
  await aptRun((s) => s.l[0] > 196 && s.inside, "GTC → T1", 240000);
  await ev(() => { window.__xl.sys.airport.autoGuide = false; }); await sleep(400); await ev(() => window.T.aptWalk(256, 31));
  const sb = await aptRun((s) => s.trip?.bag === "checked", "行李托运", 240000, async (s) => { if (s.busy && !r.shots.includes("accept-10-bagdrop.jpg")) r.shots.push(path.basename(await shot("accept-10-bagdrop"))); });
  r.details.afterBagDrop = sb.trip; await ev(() => { window.__xl.walkTarget = null; window.__xl.sys.airport.autoGuide = true; });
  // 安检
  const ss = await aptRun((s) => s.trip?.secured && s.trip.phase === "airside" && !s.busy, "安检", 240000, async (s) => { if (s.busy && s.step === "security" && !r.shots.includes("accept-10-security.jpg")) r.shots.push(path.basename(await shot("accept-10-security"))); });
  assert(ss.l[0] > 272, "安检后应位于空侧候机区，实际 " + ss.l); r.details.afterSecurity = { l: ss.l, hour: ss.hour };
  await sleep(900); r.shots.push(path.basename(await shot("accept-10-airside-lounge")));
  r.details.fids = await ev(() => window.__xl.sys.airport.departures(8).map((f) => ({ no: f.no, city: f.city, gate: f.gate, delay: f.delayMin })));
  // 候机 → 登机口检票
  let gateShot = false;
  const sg = await aptRun((s) => s.trip?.phase === "bridge", "候机与检票", 400000, async (s) => { if (!gateShot && s.step === "boarding" && s.l[0] > 370) { gateShot = true; r.shots.push(path.basename(await shot("accept-10-gate"))); } });
  r.details.boardedAt = { hour: sg.hour, gate: sg.trip.gate, missed: sg.trip.missed, actions: await ev(() => window.T.aptDone.slice()) };
  // 廊桥 → 客舱
  let brShot = false; await aptRun((s) => s.trip?.phase === "cabin" || s.trip?.phase === "flying", "廊桥登机", 120000, async (s) => { if (!brShot && s.l[1] > 40) { brShot = true; r.shots.push(path.basename(await shot("accept-10-jet-bridge"))); } });
  await until(() => !!window.__xl.sys.airport.fl, 15000, "进入客舱"); await sleep(1500); r.shots.push(path.basename(await shot("accept-10-cabin")));
  // 推出 → 滑行 → 起飞
  await ev(() => { window.__xl.simSpeed = 4; });
  let toShot = false, maxAlt = 0, maxV = 0;
  await aptRun((s) => !s.trip && s.flights > pre.flights0, "起飞", 400000, async (s) => { maxAlt = Math.max(maxAlt, s.alt); if (!toShot && s.alt > 60 && s.fl === "dep:move") { toShot = true; await ev(() => { const g = window.__xl; g.simSpeed = 1; g.player.firstPerson = false; g.player.camPitch = 0.1; g.player.camYaw += 2.4; }); await sleep(700); r.shots.push(path.basename(await shot("accept-10-takeoff"))); await ev(() => { const g = window.__xl; g.player.firstPerson = true; g.simSpeed = 4; }); } });
  r.details.departure = { maxAltM: maxAlt, flights: await ev(() => window.__xl.stats.flights) }; assert(maxAlt > 300, "飞机未真正离地爬升，最大高度 " + maxAlt);
  // ---- 到达反向流程（次日返程航班）
  const a0 = await aptRun((s) => !!s.arr, "到达航班开始", 30000); r.details.arrivalFlight = a0.arr; const fl1 = a0.flights;
  let landShot = false, sawAir = false;
  await aptRun((s) => s.arr?.phase === "parked", "降落与滑行", 400000, async (s) => { if (s.alt > 30) sawAir = true; if (!landShot && sawAir && s.alt < 1 && s.fl === "arr:move") { landShot = true; await ev(() => { const g = window.__xl; g.simSpeed = 1; g.player.firstPerson = false; g.player.camPitch = 0.12; }); await sleep(700); r.shots.push(path.basename(await shot("accept-10-landing-taxi"))); await ev(() => { const g = window.__xl; g.player.firstPerson = true; g.simSpeed = 4; }); } });
  assert(sawAir, "到达航班应从空中降落"); await ev(() => { const g = window.__xl; g.simSpeed = 2; g.sys.airport.autoGuide = true; });
  await aptRun((s) => s.arr?.phase === "concourse" && !s.fl, "下机", 60000);
  await aptRun((s) => s.arr?.phase === "immigration", "到达通道", 300000); await sleep(900); r.shots.push(path.basename(await shot("accept-10-arrival-immigration")));
  await aptRun((s) => s.arr?.phase === "baggage" && !s.busy, "边检", 120000);
  await aptRun((s) => s.arr?.phase === "customs", "行李提取", 300000, async (s) => { if (s.busy && !r.shots.includes("accept-10-baggage-claim.jpg")) r.shots.push(path.basename(await shot("accept-10-baggage-claim"))); });
  const sh = await aptRun((s) => s.arr?.phase === "hall", "海关", 120000); assert(sh.l[0] < 268, "通过海关后应在陆侧到达大厅"); r.details.arrivalHall = { l: sh.l, gotBag: sh.arr.gotBag, flights: sh.flights }; assert(sh.flights === fl1 + 1, "到达流程应计数");
  await sleep(600); r.shots.push(path.basename(await shot("accept-10-arrival-hall")));
  const sgtc = await aptRun((s) => !s.arr, "到达大厅 → GTC", 300000); assert(sgtc.l[0] < 10 && sgtc.l[0] > -131, "到达流程应结束于 GTC，实际 " + sgtc.l);
  await ev(() => { window.__xl.simSpeed = 1; window.__xl.sys.airport.autoGuide = false; window.__xl.walkTarget = null; });
  r.details.actions = await ev(() => window.T.aptDone.slice()); r.details.transportOptions = await ev(() => window.__xl.sys.airport.transportOptions().map((o) => ({ id: o.id, name: o.name, quotes: o.quotes.slice(0, 2).map((q) => `${q.dest} ¥${q.fare} ${q.min}分`) })));
  assert(r.details.transportOptions.length >= 8, "GTC 应提供地铁/BRT/公交/出租/网约车/城际/旅游巴士/私家车");
  // 动态事件库
  r.details.events = await ev(() => { const a = window.__xl.sys.airport; return a.info().library.map((e) => ({ id: e.id, name: e.name, fired: a.fire(e.id) })); });
  assert(r.details.events.length >= 10, "机场事件库不足 10 个");
  // 乘出租车离开机场回到市区
  const leave = await ev(() => window.__xl.sys.airport.takeTransport("taxi", "xiamen_station")); assert(leave === "ok", "离场失败：" + leave); await sleep(1800); await t.settle(1200);
  r.details.leftTo = await ev(() => window.T.pos()); assert(r.details.leftTo.d === "siming", "应抵达思明区厦门站附近，实际 " + r.details.leftTo.d);
  r.shots.push(path.basename(await shot("accept-10-back-in-city")));
});

// =====================================================================================
// 附加检查 A：地图与地理坐标对应、路网连通、路权规则
await test("geo", "A. 地理坐标 / 路网连通 / 路权", async (r) => {
  const d = await ev(() => {
    const g = window.__xl, w = g.world, c = w.city, out = {};
    // 1) 投影自洽：地标的 lon/lat 与世界坐标反算一致
    let maxErr = 0; for (const l of c.landmarks) { if (l.lon == null) continue; const ll = w.toLonLat(l.x, l.z); maxErr = Math.max(maxErr, Math.hypot((ll[0] - l.lon) * 101000, (ll[1] - l.lat) * 111000)); } out.projRoundTripMaxM = +maxErr.toFixed(2);
    // 2) 与独立参考经纬度（公开常识级近似值，容差 2.5 km）比对，防止整体偏移/翻转
    const ref = { xmu: [118.097, 24.437], xiamen_north: [118.073, 24.637], sunlight_rock: [118.067, 24.443], xiamen_station: [118.117, 24.469], wuyuan_bay: [118.177, 24.530], haicang_bay_park: [118.035, 24.490], tongan_old_town: [118.152, 24.730], dadeng: [118.33, 24.56] };
    out.reference = Object.entries(ref).map(([k, v]) => { const l = c.landmarks.find((x) => x.key === k); if (!l) return { k, missing: true }; return { k, name: l.name, lon: +l.lon.toFixed(4), lat: +l.lat.toFixed(4), offKm: +(Math.hypot((l.lon - v[0]) * 101, (l.lat - v[1]) * 111)).toFixed(2), district: w.districtAt(l.x, l.z), expect: l.district }; });
    // 3) 地标所在行政区与栅格行政区一致
    out.districtMismatch = c.landmarks.filter((l) => { const d = w.districtAt(l.x, l.z); return d && l.district && d !== l.district; }).map((l) => `${l.name}:${l.district}→${w.districtAt(l.x, l.z)}`);
    // 4) 各区代表性地标之间的驾车路网连通（从中山路出发）
    const from = window.T.snap(window.T.lm("xiamen_station").x, window.T.lm("xiamen_station").z, "car");
    out.carRoutes = c.landmarks.filter((l) => l.district !== "gulangyu").map((l) => { const s = window.T.snap(l.x, l.z, "car", 1500); if (!s) return { key: l.key, name: l.name, ok: false, why: "1.5 km 内无机动车道路" }; const rt = w.route(from.x, from.z, s.x, s.z, "car"); return { key: l.key, name: l.name, d: l.district, ok: rt.ok, km: +(rt.length / 1000).toFixed(1), snapM: Math.round(s.dist) }; });
    // 5) 路权：机动车不能进入鼓浪屿；步行街不允许机动车；鼓浪屿内部步行可达
    const gl = c.landmarks.filter((l) => l.district === "gulangyu"), a = window.T.snap(gl[0].x, gl[0].z, "foot", 400);
    out.gulangyu = { carRoadsOnIsland: 0, footRoutes: gl.slice(1).map((l) => { const s = window.T.snap(l.x, l.z, "foot", 400); const rt = s ? w.route(a.x, a.z, s.x, s.z, "foot") : { ok: false, length: 0 }; return { name: l.name, ok: rt.ok, m: Math.round(rt.length) }; }) };
    const b = c.districts.find((x) => x.key === "gulangyu") ?? null; let ped = 0, pedCar = 0, isl = 0, islCar = 0, total = 0, cyc = 0;
    const B = c.meta.bounds; w.segmentsIn(B.minX, B.minZ, B.maxX, B.maxZ, (way, ax, az) => { total++; const cl = w.wayClass[way]; if (cl === 7) { ped++; if (w.allows(way, "car")) pedCar++; } if (cl === 9) cyc++; if (w.districtAt(ax, az) === "gulangyu") { isl++; if (w.allows(way, "car")) islCar++; } });
    out.rights = { segments: total, pedestrianSegs: ped, pedestrianAllowCar: pedCar, cyclewaySegs: cyc, gulangyuSegs: isl, gulangyuAllowCar: islCar };
    const zs = window.T.lm("zhongshan_road"), carToIsland = w.route(from.x, from.z, a.x, a.z, "car"); out.carToGulangyu = { ok: carToIsland.ok };
    out.meta = { osm: c.meta.osm, stats: c.meta.stats, landmarks: c.landmarks.length, pois: c.pois.length, unresolved: c.landmarksUnresolved, poiCats: [...new Set(c.pois.map((p) => p.c))].length, districts: c.districts.map((x) => `${x.name} ${x.landAreaKm2 ?? ""}`) };
    // 6) 桥梁：重点桥梁在路网中存在且为 bridge 标志
    const names = {}; w.segmentsIn(B.minX, B.minZ, B.maxX, B.maxZ, (way) => { if (w.wayFlags[way] & 1) { const n = w.wayLabel(way); if (/大桥/.test(n)) names[n] = (names[n] || 0) + 1; } }); out.bridges = Object.keys(names).filter((n) => /厦门大桥|海沧大桥|集美大桥|杏林大桥|翔安大桥/.test(n));
    return out;
  });
  r.details = d; assert(d.projRoundTripMaxM < 5, "投影反算误差过大 " + d.projRoundTripMaxM + " m");
  for (const x of d.reference) assert(!x.missing && x.offKm < 2.5, `地标 ${x.k} 与参考经纬度偏差 ${x.offKm} km`);
  const bad = d.carRoutes.filter((x) => !x.ok); r.details.carUnreachable = bad.map((x) => x.name); assert(bad.length <= 4, "驾车不可达的地标过多：" + bad.map((x) => x.name).join("、"));
  for (const k of ["wuyuan_bay", "jimei_school_village", "haicang_bay_park", "tongan_old_town", "xiangan_new_town", "xiamen_north", "airport_gtc"]) assert(d.carRoutes.find((x) => x.key === k)?.ok, "各区代表地标应驾车可达：" + k);
  assert(d.rights.pedestrianAllowCar === 0, "步行街不应允许机动车"); assert(d.rights.gulangyuAllowCar === 0, "鼓浪屿不应有机动车路权"); assert(!d.carToGulangyu.ok, "机动车不应能导航上鼓浪屿");
  assert(d.gulangyu.footRoutes.filter((x) => x.ok).length >= d.gulangyu.footRoutes.length - 1, "鼓浪屿岛内步行路网应连通"); assert(d.bridges.length >= 5, "五座重点大桥应都在路网中：" + d.bridges.join("、"));
});

// 附加检查 B：全市各区分块加载不崩溃、建筑与道路穿模抽样、NPC / 交通、画质档位、存档
await test("world", "B. 全市加载 / 穿模抽样 / NPC / 画质 / 存档", async (r) => {
  await ev(() => { const g = window.__xl; g.sys.airport.setMode("construction", true); g.weather.setPreset("partly", false, true); g.weather.setHour(17.4); });
  const keys = ["zhongshan_road", "xmu", "huandao_road", "wuyuan_bay", "huli_commercial", "gaoqi_airport", "jimei_school_village", "xiamen_north", "garden_expo", "haicang_bay_park", "haicang_bridge", "tianzhu", "tongan_old_town", "fantawild", "xiangan_new_town", "xiangan_bridge", "airport_gtc", "dadeng", "sunlight_rock", "longtou_road"]; const tour = [];
  for (const k of keys) {
    const ok = await ev((k) => { const g = window.__xl, l = window.T.lm(k); if (!l) return null; const s = window.T.snap(l.x, l.z, "foot", 600) ?? l; g.teleport(s.x, s.z); return l.name; }, k); if (!ok) { tour.push({ k, missing: true }); continue; }
    await t.settle(900);
    tour.push(await ev((k, name) => { const g = window.__xl, w = g.world, p = g.player.pos, c = g.chunks.stats;
      // 穿模抽样：附近 700 m 内非桥隧机动车道路中线上的点落在建筑轮廓内的比例
      let n = 0, hit = 0; w.segmentsIn(p.x - 700, p.z - 700, p.x + 700, p.z + 700, (way, ax, az, bx, bz) => { if (w.wayClass[way] > 5 || w.wayFlags[way] & 3) return; const q = { x: (ax + bx) / 2, z: (az + bz) / 2 }; n++; if (w.collide(q, 0.5)) hit++; });
      return { k, name, d: w.districtAt(p.x, p.z), y: +p.y.toFixed(1), fps: g.perf.fps, calls: g.perf.calls, trisK: Math.round(g.perf.tris / 1000), near: c.near, far: c.far, pending: c.pending, roadPts: n, roadInBuilding: hit, npc: g.sys.crowd.count, traffic: g.sys.traffic.count, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }; }, k, ok));
    if (["zhongshan_road", "wuyuan_bay", "jimei_school_village", "haicang_bay_park", "tongan_old_town", "xiangan_new_town", "sunlight_rock"].includes(k)) r.shots.push(path.basename(await shot("district-" + k.replace(/_/g, "-"))));
  }
  r.details.tour = tour; const seen = new Set(tour.map((x) => x.d)); for (const d of ["siming", "huli", "jimei", "haicang", "tongan", "xiangan", "gulangyu"]) assert(seen.has(d), "未能抵达行政区 " + d);
  const pts = tour.reduce((a, x) => a + (x.roadPts || 0), 0), hits = tour.reduce((a, x) => a + (x.roadInBuilding || 0), 0); r.details.clipping = { roadPts: pts, inBuilding: hits, ratio: +(hits / Math.max(1, pts)).toFixed(4) };
  assert(pts > 2000, "道路抽样点过少"); assert(hits / pts < 0.03, `道路中线落入建筑的比例过高：${hits}/${pts}`);
  r.details.heapMB = [tour[0].heapMB, tour[tour.length - 1].heapMB]; assert(tour.every((x) => x.missing || x.pending === 0), "存在未完成的分块加载");
  // NPC 随时间与区域变化
  const npc = [];
  for (const [k, h, label] of [["xiamen_north", 7.9, "早高峰·厦门北站"], ["shapowei", 12.2, "中午·沙坡尾餐饮"], ["huandao_road", 17.6, "傍晚·环岛路"], ["zhongshan_road", 21, "夜晚·中山路"], ["zhongshan_road", 3.5, "凌晨·中山路"], ["tianzhu", 14, "下午·天竺山"]]) {
    await ev((k, h) => { const g = window.__xl, l = window.T.lm(k), s = window.T.snap(l.x, l.z, "foot", 600) ?? l; g.weather.setHour(h); g.teleport(s.x, s.z); }, k, h); await t.settle(600); await sleep(3500);
    npc.push(await ev((label) => { const g = window.__xl; return { label, npc: g.sys.crowd.count, mix: { ...g.sys.crowd.mix }, traffic: g.sys.traffic.count, jam: +g.sys.traffic.jam.toFixed(2), peak: g.isPeak() }; }, label));
  }
  r.details.npc = npc; assert(npc[3].npc > npc[4].npc, "夜晚中山路人流应多于凌晨"); assert(npc[0].npc > 0 && npc[2].npc > 0, "高峰/傍晚应有 NPC"); assert(npc.some((x) => x.traffic > 0), "应有车辆交通");
  assert(npc[3].npc > npc[5].npc, "商业街人流密度应高于山地");
  r.details.signals = await ev(() => window.__xl.world.city.signals.length);
  // 画质四档切换
  await ev(() => { const g = window.__xl, s = window.T.spot("huandao_road"); g.weather.setHour(16.8); g.teleport(s.x, s.z); }); const q = {};
  for (const k of ["low", "medium", "high", "ultra"]) { await ev((k) => window.__xl.applyQuality(k), k); await t.settle(600); await sleep(3200); q[k] = await ev(() => { const g = window.__xl; return { fps: g.perf.fps, calls: g.perf.calls, trisK: Math.round(g.perf.tris / 1000), pixelRatio: g.renderer.getPixelRatio() }; }); }
  r.details.quality = q; await ev((k) => window.__xl.applyQuality(k), QUALITY); assert(q.low.fps > 0 && q.ultra.fps > 0, "画质切换后渲染停止"); assert(q.low.trisK <= q.ultra.trisK, "低画质三角面应不多于极高");
  // 存档 / 读档（IndexedDB）
  const sv = await ev(async () => { const g = window.__xl, T = window.T, l = T.lm("jiageng_park"), s = T.snap(l.x, l.z, "foot", 600); g.teleport(s.x, s.z); g.money = 1234; g.weather.setPreset("peach", false, true); g.weather.setHour(18.2); g.save(true); await new Promise((r) => setTimeout(r, 900)); const a = T.pos();
    g.teleport(T.lm("xmu").x, T.lm("xmu").z); g.money = 1; g.weather.setPreset("clear", false, true); await g.load(); await new Promise((r) => setTimeout(r, 400)); const b = T.pos(); return { saved: a, loaded: b, money: g.money, preset: g.weather.presetId, hasSave: window.__xlStore.get().hasSave }; });
  r.details.save = sv; assert(Math.hypot(sv.saved.x - sv.loaded.x, sv.saved.z - sv.loaded.z) < 2 && sv.money === 1234 && sv.preset === "peach", "读档未恢复状态：" + JSON.stringify(sv));
});

// 附加检查 C：海面动态、主菜单与 UI 面板、地图交互
await test("ui", "C. 海面动态 / 地图与 UI", async (r) => {
  await ev(() => { const g = window.__xl, s = window.T.spot("baicheng"); g.weather.setPreset("partly", false, true); g.weather.setHour(15); g.teleport(s.x, s.z); const a = (s.seawardAzimuth * Math.PI) / 180; g.debugCam = [s.x, 9, s.z, s.x + Math.sin(a) * 400, 0, s.z - Math.cos(a) * 400]; });
  await t.settle(900); await hideUi(true);
  const grab = async () => { const b64 = await page.screenshot({ type: "png", encoding: "base64", clip: { x: 300, y: 520, width: 1000, height: 300 } }); return b64; };
  const f1 = await grab(); await sleep(1200); const f2 = await grab();
  const diff = await ev(async (a, b) => { const L = async (s) => { const i = new Image(); i.src = "data:image/png;base64," + s; await i.decode(); const c = document.createElement("canvas"); c.width = 250; c.height = 75; const x = c.getContext("2d"); x.drawImage(i, 0, 0, 250, 75); return x.getImageData(0, 0, 250, 75).data; }; const A = await L(a), B = await L(b); let d = 0; for (let i = 0; i < A.length; i += 4) d += Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]); return d / (A.length / 4); }, f1, f2);
  r.details.oceanFrameDiff = +diff.toFixed(2); r.shots.push(path.basename(await shot("check-ocean-baicheng"))); await hideUi(false); await ev(() => { window.__xl.debugCam = null; });
  assert(diff > 0.8, "海面两帧之间几乎没有变化（疑似静态）：" + diff);
  const wv = await ev(() => { const g = window.__xl, o = {}; for (const id of ["clear", "typhoon"]) { g.weather.setPreset(id, false, true); o[id] = { wave: g.weather.cur.wave, tide: g.weather.tide }; } g.weather.setPreset("partly", false, true); return o; }); r.details.waves = wv;
  // 地图面板：点击地标 → 设为导航 → 显示距离与时间
  await ev(() => window.__xl.togglePanel("map")); await sleep(1200); r.shots.push(path.basename(await shot("ui-city-map")));
  const cv = await page.$(".overlay canvas, .panel canvas, canvas.map"); assert(cv, "找不到地图画布"); const box = await cv.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.wheel({ deltaY: -600 }); await sleep(500); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 6 }); await page.mouse.up(); await sleep(500);
  r.shots.push(path.basename(await shot("ui-city-map-zoomed")));
  const rows = await page.$$(".panel.map .list > button"); r.details.mapListRows = rows.length; assert(rows.length > 0, "地图面板的地点列表为空");
  // 真实鼠标：点击地图画布选点 → 卡片显示地名 / 距离 / 预计时间 → 点“设为导航目的地”
  await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2 - 30); await sleep(600);
  const card = await ev(() => { const c = document.querySelector(".card.sel"); return c ? { name: c.querySelector("h3")?.textContent, lines: [...c.querySelectorAll("p")].map((p) => p.textContent) } : null; });
  r.details.mapClick = card; assert(card && card.name, "点击地图后没有出现选点卡片"); assert(card.lines.some((l) => /°N/.test(l) && /直线/.test(l)), "选点卡片缺少坐标与距离");
  await page.click(".card.sel button.pri"); await sleep(1000);
  const clicked = await ev(() => { const g = window.__xl; return { panel: window.__xlStore.get().panel, dest: g.nav.dest?.name ?? null, info: g.nav.info ? { dist: Math.round(g.nav.info.dist), eta: Math.round(g.nav.info.eta), ok: g.nav.info.ok } : null }; });
  r.details.mapClickNav = clicked; assert(clicked.dest === card.name, `点“设为导航目的地”后导航目标应为「${card.name}」，实际 ${clicked.dest}`); assert(clicked.panel === null, "设为导航后地图面板应关闭");
  await ev(() => { window.__xl.nav.set(null, true); window.__xl.togglePanel("map"); }); await sleep(500);
  const nav = await ev(() => { const g = window.__xl, l = window.T.lm("nanputuo"); g.nav.set({ x: l.x, z: l.z, name: l.name }); return new Promise((res) => setTimeout(() => res(g.nav.info), 900)); });
  r.details.navInfo = nav; assert(nav && nav.dist > 100 && nav.eta > 0, "导航未给出距离与预计时间"); await ev(() => { window.__xl.togglePanel("map"); window.__xl.nav.set(null, true); });
  for (const p of ["weather", "jobs", "phone", "metro", "ferry", "airport", "settings"]) { await ev((p) => window.__xl.togglePanel(p), p); await sleep(700); const ok = await ev(() => !!document.querySelector(".overlay, .panel")); assert(ok, "面板未显示：" + p); r.shots.push(path.basename(await shot("ui-panel-" + p))); await ev((p) => window.__xl.togglePanel(p), p); await sleep(250); }
  // 键盘：M / Tab / Esc / V
  await page.keyboard.press("KeyM"); await sleep(400); const m1 = await ev(() => window.__xlStore.get().panel); await page.keyboard.press("Escape"); await sleep(400); const m2 = await ev(() => window.__xlStore.get().panel);
  await page.keyboard.press("Tab"); await sleep(400); const m3 = await ev(() => window.__xlStore.get().panel); await page.keyboard.press("Escape"); await sleep(300); await page.keyboard.press("KeyV"); await sleep(300); const fp = await ev(() => window.__xl.player.firstPerson); await page.keyboard.press("KeyV");
  r.details.keys = { M: m1, Esc: m2, Tab: m3, V_firstPerson: fp }; assert(m1 === "map" && m2 === null && m3 === "jobs", "快捷键 M/Esc/Tab 未生效：" + JSON.stringify(r.details.keys));
  // 键盘 WASD 实际移动角色
  const p0 = await ev(() => window.T.pos()); await page.keyboard.down("KeyW"); await sleep(1500); await page.keyboard.up("KeyW"); const p1 = await ev(() => window.T.pos());
  r.details.wasdMovedM = +Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(1); assert(r.details.wasdMovedM > 1.5, "按 W 角色未移动");
});

// ---------- 报告
const errs = logs.filter((l) => l.startsWith("[pageerror]") || l.startsWith("[error]"));
const env0 = await ev(() => { const g = window.__xl, gl = g.renderer.getContext(), e = gl.getExtension("WEBGL_debug_renderer_info"); return { renderer: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : "?", ua: navigator.userAgent, osm: g.world.city.meta.osm }; }).catch(() => ({}));
const report = { generatedAt: new Date().toISOString(), quality: QUALITY, viewport: "1600x900", env: env0, filter: only, passed: results.filter((r) => r.pass).length, total: results.length, results, consoleErrors: errs.slice(0, 40) };
const outDir = path.resolve(process.env.XL_REPORT_DIR || "../docs"); const tag = only.length ? "-partial" : "";
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `acceptance-report${tag}.json`), JSON.stringify(report, null, 1));
console.log("\n==== 验收结果 ====");
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}  (${r.seconds}s)${r.pass ? "" : "\n      " + r.error}`);
console.log(`通过 ${report.passed}/${report.total}；控制台错误 ${errs.length} 条`); if (errs.length) console.log(errs.slice(0, 8).join("\n"));
await t.browser.close();
process.exit(report.passed === report.total ? 0 : 1);
