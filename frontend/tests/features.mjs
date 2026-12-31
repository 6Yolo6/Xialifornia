// 新功能回归：自由飞行 / 地图瞬移、共享单车与共享电动车、背景音乐（程序化曲目 + 本地歌单）。
// 关键操作使用真实键盘事件与真实文件选择；结果写入 docs/features-report.json。
// 用法：node tests/features.mjs [fly] [share] [music]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, SHOTS } from "./harness.mjs";

const only = process.argv.slice(2), want = (k) => !only.length || only.includes(k);
const t = await launch({ quality: process.env.XL_QUALITY || "medium" });
const { ev, sleep, page, shot } = t, results = [];
const until = async (fn, ms = 30000, step = 250, ...a) => { const t0 = Date.now(); for (;;) { const v = await ev(fn, ...a); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(step); } };
const assert = (c, msg) => { if (!c) throw new Error("断言失败：" + msg); };
const prompt = () => ev(() => window.__xlStore.get().prompt || "");
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await sleep(ms); for (const k of keys.reverse()) await page.keyboard.up(k); };
async function test(id, name, fn) {
  if (!want(id.split(".")[0])) return; const r = {}, t0 = Date.now(); console.log(`▶ ${id} ${name}`);
  try { await fn(r); results.push({ id, name, ok: true, sec: Math.round((Date.now() - t0) / 1000), detail: r }); console.log(`  ✔ PASS ${JSON.stringify(r).slice(0, 900)}`); }
  catch (e) { await shot(`_fail_feat_${id}`).catch(() => {}); results.push({ id, name, ok: false, error: e.message, detail: r }); console.log(`  ✘ FAIL ${e.message}\n    ${JSON.stringify(r).slice(0, 900)}`); }
}
const fresh = async () => { await ev(() => { const g = window.__xl; if (g.sys.fly.active) g.sys.fly.land(); g.sys.sharing.end(true); if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.exit(); } g.autopilot = false; g.walkTarget = null; g.simSpeed = 1; g.nav.set(null, true); window.__xlStore.set({ panel: null }); g.weather.setPreset("partly", false, true); g.weather.setHour(15); g.weather.timeScale = 30; g.money = 300; }); };
await ev(() => window.__xl.start("new")); await sleep(1500); await page.mouse.click(800, 500); await sleep(300);

// ================= 自由飞行
await test("fly.keys", "F4 起飞 → WASD / Space / Shift 飞行 → F4 降落（真实键盘）", async (r) => {
  await fresh(); const p0 = await ev(() => { const p = window.__xl.player.pos; return { x: p.x, y: p.y, z: p.z }; });
  await page.keyboard.press("F4"); await sleep(400);
  const a = await ev(() => { const g = window.__xl, f = g.sys.fly; return { active: f.active, locked: g.player.locked, label: g.sys.fly.label() }; }); assert(a.active && a.locked, "F4 应进入飞行"); r.takeoff = a; r.prompt = await prompt(); assert(/自由飞行/.test(r.prompt), "应显示飞行提示");
  await hold(["Space"], 1800); const up = await ev(() => window.__xl.sys.fly.alt); assert(up > 15, `Space 应上升，当前离地 ${up}`); r.altAfterSpace = Math.round(up);
  await page.keyboard.press("Digit3"); await ev(() => { const p = window.__xl.player; p.camYaw = 0.6; p.camPitch = 0.12; }); await hold(["KeyW", "ShiftLeft"], 5000);
  const b = await ev(() => { const g = window.__xl, f = g.sys.fly; return { x: f.pos.x, y: f.pos.y, z: f.pos.z, tier: f.tier, speed: Math.round(f.speed), d: g.world.districtAt(f.pos.x, f.pos.z), chunks: { ...g.chunks.stats } }; });
  r.flown = Math.round(Math.hypot(b.x - p0.x, b.z - p0.z)); r.tier = b.tier; assert(r.flown > 800, `W+Shift 5 秒应飞出 800 m 以上，实际 ${r.flown}`);
  await hold(["KeyC"], 700); const dn = await ev(() => window.__xl.sys.fly.alt); r.altAfterC = Math.round(dn);
  await ev(() => { const g = window.__xl; g.sys.fly.moveTo(1900, 6900, 420); g.player.camYaw = 2.5; g.player.camPitch = 0.42; g.weather.setPreset("golden", true, true); }); await t.settle(2500); await ev(() => document.body.classList.add("shot-clean")); r.shot = path.basename(await shot("feature-fly-aerial")); await ev(() => document.body.classList.remove("shot-clean")); await shot("feature-fly-hud");
  await page.keyboard.press("F4"); await sleep(600);
  const c = await ev(() => { const g = window.__xl, p = g.player.pos; return { active: g.sys.fly.active, locked: g.player.locked, x: p.x, y: p.y, z: p.z, ground: g.world.heightAt(p.x, p.z), d: g.world.districtAt(p.x, p.z), inBld: g.world.collide({ x: p.x, z: p.z }, 0.3), visible: g.player.rig.root.visible }; });
  r.landed = c; assert(!c.active && !c.locked && c.visible, "F4 应降落并恢复角色"); assert(Math.abs(c.y - c.ground) < 2.5 && c.ground > 0.5, "应落在陆地地面"); assert(!c.inBld, "落点不应在建筑内");
  await hold(["KeyW"], 1200); const d = await ev(() => { const p = window.__xl.player.pos; return [p.x, p.z]; }); r.walkAfterLanding = +Math.hypot(d[0] - c.x, d[1] - c.z).toFixed(1); assert(r.walkAfterLanding > 0.8, "降落后应能继续步行");
});
await test("fly.sea", "海面上空降落 → 自动吸附最近陆地；全市六区一岛飞行降落", async (r) => {
  await fresh(); r.spots = [];
  const sea = await ev(() => { const g = window.__xl, w = g.world; for (let x = -3000; x < 3000; x += 150) for (let z = 9000; z < 13000; z += 150) { let ok = w.heightAt(x, z) < -2; for (let a = 0; ok && a < 8; a++) if (w.heightAt(x + Math.cos(a) * 400, z + Math.sin(a) * 400) > 0) ok = false; if (ok) return { x, z, h: w.heightAt(x, z) }; } return null; }); assert(sea, "应能找到一处开阔海面"); r.sea = sea;
  await ev((s) => window.__xl.sys.fly.takeoff({ x: s.x, z: s.z, alt: 120 }), sea); await sleep(500); await page.keyboard.press("F4"); await sleep(600);
  const a = await ev((s) => { const g = window.__xl, p = g.player.pos; return { active: g.sys.fly.active, x: Math.round(p.x), z: Math.round(p.z), h: +g.world.heightAt(p.x, p.z).toFixed(1), moved: Math.round(Math.hypot(p.x - s.x, p.z - s.z)), d: g.world.districtAt(p.x, p.z) }; }, sea);
  r.seaLanding = a; assert(!a.active && a.h > 0.6 && a.moved > 100, "海面降落应吸附到陆地");
  for (const k of ["zhongshan_road", "wuyuan_bay", "jimei_school_village", "haicang_bay_park", "tongan_old_town", "xiangan_new_town", "sunlight_rock", "dadeng"]) {
    const res = await ev(async (k) => { const g = window.__xl, lm = g.world.city.landmarks.find((l) => l.key === k), f = g.sys.fly; if (!f.takeoff({ x: lm.x, z: lm.z, alt: 200 })) return { k, err: "takeoff" }; await new Promise((q) => setTimeout(q, 250)); const ok = f.land(), p = g.player.pos; return { k, name: lm.name, ok, d: g.world.districtAt(p.x, p.z), want: lm.district, off: Math.round(Math.hypot(p.x - lm.x, p.z - lm.z)), h: +g.world.heightAt(p.x, p.z).toFixed(1), y: +p.y.toFixed(1) }; }, k);
    r.spots.push(res); assert(res.ok && res.h > 0.5 && res.off < 400, `飞到 ${k} 降落失败 ${JSON.stringify(res)}`); assert(res.d === res.want, `${k} 降落后行政区应为 ${res.want}，实际 ${res.d}`);
  }
});
await test("fly.map", "地图面板：选点 → 瞬移到此处 / 飞到上空；流程中禁用", async (r) => {
  await fresh(); await ev(() => { const g = window.__xl, s = g.world.city.spots.find((s) => s.key === "baicheng"); g.player.teleport(s.x, s.z); });
  await page.keyboard.press("KeyM"); await sleep(600);
  await page.type("input.search", "厦门北站"); await sleep(500); await page.click(".panel.map .list > button"); await sleep(400);
  r.selected = await ev(() => document.querySelector(".card.sel h3")?.textContent); const btns = await ev(() => [...document.querySelectorAll(".card.sel button")].map((b) => b.textContent)); r.buttons = btns; assert(btns.some((b) => /瞬移到此处/.test(b)) && btns.some((b) => /飞到上空/.test(b)), "地图选点卡片应有瞬移与飞行按钮");
  await shot("feature-map-warp");
  await ev(() => [...document.querySelectorAll(".card.sel button")].find((b) => /瞬移到此处/.test(b.textContent)).click()); await sleep(1500);
  const a = await ev(() => { const g = window.__xl, p = g.player.pos, lm = g.world.city.landmarks.find((l) => l.key === "xiamen_north"); return { d: g.world.districtAt(p.x, p.z), off: Math.round(Math.hypot(p.x - lm.x, p.z - lm.z)), panel: window.__xlStore.get().panel, hour: g.weather.hour, money: g.money }; }); r.warp = a; assert(a.d === "jimei" && a.off < 500 && !a.panel, "应瞬移到厦门北站附近并关闭地图"); assert(a.money === 300, "瞬移不应扣费");
  // 飞行状态下的“飞到这里上空”
  await page.keyboard.press("F4"); await sleep(300); const w2 = await ev(() => { const g = window.__xl, lm = g.world.city.landmarks.find((l) => l.key === "haicang_bridge"); const res = g.sys.fly.warp(lm.x, lm.z, lm.name); return { res, off: Math.round(Math.hypot(g.sys.fly.pos.x - lm.x, g.sys.fly.pos.z - lm.z)), active: g.sys.fly.active }; }); r.flyWarp = w2; assert(w2.res === "ok" && w2.active && w2.off < 5, "飞行中瞬移应移动到目标上空"); await page.keyboard.press("F4"); await sleep(500);
  // 限制：地铁站内 / 机场流程中不可用
  const blk = await ev(async () => { const g = window.__xl, m = g.sys.metro, out = {}; m.enterStation("吕厝"); await new Promise((q) => setTimeout(q, 900)); out.metro = g.sys.fly.blocker(); out.takeoff = g.sys.fly.takeoff(); m.exitToSurface(); await new Promise((q) => setTimeout(q, 900)); out.after = g.sys.fly.blocker(); return out; }); r.blocked = blk; assert(blk.metro && blk.takeoff === false && blk.after === null, "地铁站内应禁用飞行，出站后恢复");
});

// ================= 共享单车 / 电动车
await test("share.docks", "停放点由真实数据派生：数量 / 分区 / 落点合法性", async (r) => {
  const a = await ev(() => { const g = window.__xl, w = g.world, S = g.sys.sharing, by = {}, src = {}; let sea = 0, inBld = 0, farRoad = 0, onRoad = 0, maxSnap = 0, minGap = 1e9;
    for (const d of S.docks) { by[d.district] = (by[d.district] ?? 0) + 1; const k = d.src.split(" ")[0]; src[k] = (src[k] ?? 0) + 1; if (w.heightAt(d.x, d.z) < 1.3) sea++; if (w.collide({ x: d.x, z: d.z }, 2)) inBld++; const h = w.nearestRoad(d.x, d.z, "bike", 60); if (!h) farRoad++; else { maxSnap = Math.max(maxSnap, h.dist); if (h.dist < w.wayWidth[h.way] / 16) onRoad++; } }
    for (let i = 0; i < S.docks.length; i++) for (let j = i + 1; j < S.docks.length; j++) { const q = Math.hypot(S.docks[i].x - S.docks[j].x, S.docks[i].z - S.docks[j].z); if (q < minGap) minGap = q; }
    return { total: S.docks.length, by, src, sea, inBld, farRoad, onRoad, maxSnap: +maxSnap.toFixed(1), minGap: Math.round(minGap), sample: S.docks.slice(0, 5).map((d) => ({ name: d.name, src: d.src, d: d.district, ll: w.toLonLat(d.x, d.z).map((v) => +v.toFixed(5)) })) }; });
  Object.assign(r, a); assert(a.total > 150, `停放点过少：${a.total}`); assert(!a.by.gulangyu, "鼓浪屿不应有停放点"); for (const k of ["siming", "huli", "jimei", "haicang", "tongan", "xiangan"]) assert(a.by[k] > 0, `${k} 应有停放点`);
  assert(a.sea === 0 && a.inBld === 0 && a.farRoad === 0 && a.onRoad === 0, "停放点应在陆地、建筑外、紧邻可骑行道路且不压在车道上"); assert(a.minGap >= 200, "停放点间距过近");
  // 独立采样架身两侧和长轴，避免中心合规但端部斜穿步道。
  r.obstructions = await ev(() => {
    const g = window.__xl, w = g.world, conflicts = [];
    for (const d of g.sys.sharing.docks) {
      const dx = Math.sin(d.yaw), dz = Math.cos(d.yaw);
      samples: for (const side of [-1.15, 0, 1.15]) for (let i = -4; i <= 4; i++) {
        const x = d.x + dx * (i * 0.95) + dz * side, z = d.z + dz * (i * 0.95) - dx * side;
        const h = w.nearestRoad(x, z, null, 18, way => w.wayClass[way] <= 9);
        if (!h || Math.abs(h.y - d.y) > 2.4) continue;
        const half = w.wayClass[h.way] <= 6 ? w.wayWidth[h.way] / 16 : w.deckHalfWidth(h.way);
        if (h.dist < half) {
          conflicts.push({ dock: d.name, way: h.way, along: i * 0.95, side, depth: +(half - h.dist).toFixed(2) });
          break samples;
        }
      }
    }
    return conflicts;
  });
  assert(!r.obstructions.length, "停放架侵入同层通道 " + JSON.stringify(r.obstructions.slice(0, 3)));
});
await test("share.bike", "共享单车：E 扫码解锁 → 骑到另一停放点 → E 还车结算（真实键盘）", async (r) => {
  await fresh(); const d = await ev(() => { const g = window.__xl, S = g.sys.sharing, s = g.world.city.landmarks.find((l) => l.key === "zengcuoan"), a = S.nearest(s.x, s.z).dock; let b = null, bd = 1e9; for (const q of S.docks) { if (q === a) continue; const dd = Math.hypot(q.x - a.x, q.z - a.z); if (dd < bd && g.world.route(a.x, a.z, q.x, q.z, "bike").ok) { bd = dd; b = q; } } const sp = S.spot(a, "bicycle"); g.player.teleport(sp[0] + 0.8, sp[1] + 0.8); return { a: { id: a.id, name: a.name, src: a.src }, b: { id: b.id, name: b.name, x: b.x, z: b.z }, gap: Math.round(bd) }; });
  r.docks = d; await t.settle(1200); r.prompt = await prompt(); assert(/E 扫码解锁共享单车/.test(r.prompt), `应出现解锁提示，实际「${r.prompt}」`);
  await ev(() => { const g = window.__xl, S = g.sys.sharing, a = S.docks.find((x) => x.id === S.near[0].id); g.debugCam = [a.x + Math.sin(a.yaw + 0.9) * 9, a.y + 3.2, a.z + Math.cos(a.yaw + 0.9) * 9, a.x, a.y + 0.9, a.z]; }); await sleep(900); await shot("feature-share-dock"); await ev(() => { window.__xl.debugCam = null; });
  await page.keyboard.press("KeyE"); await sleep(500);
  const u = await ev(() => { const g = window.__xl, S = g.sys.sharing, v = g.vehicles.current; return { rental: !!S.rental, kind: v?.kind, name: v?.spec.name, shared: v?.shared, status: S.status(), hudVehicle: window.__xlStore.get().hud.vehicle }; }); r.unlocked = u; assert(u.rental && u.kind === "bicycle" && u.shared && u.name === "共享单车", "应解锁并骑上共享单车");
  await hold(["KeyW"], 2500); const man = await ev(() => { const v = window.__xl.vehicles.current; return { odo: +v.odo.toFixed(1), speed: +v.speed.toFixed(1) }; }); r.manualRide = man; assert(man.odo > 3, "按 W 应能骑行");
  await ev((b) => { const g = window.__xl; g.nav.set({ x: b.x, z: b.z, name: b.name, radius: 9 }, true); g.autopilot = true; g.simSpeed = 3; }, d.b);
  const arr = r.arrival = await until((destId) => {
    const g = window.__xl, S = g.sys.sharing, v = g.vehicles.current, dock = S.near[0];
    if (!v || !dock || dock.id !== destId || !S.inZone(v.pos.x, v.pos.z)) return null;
    const distance = Math.hypot(dock.x - v.pos.x, dock.z - v.pos.z);
    return distance < 20 && g.nav.remain < 30 && { id: dock.id, distance: +distance.toFixed(1), odo: +v.odo.toFixed(1) };
  }, 240000, 500, d.b.id);
  await ev(() => { const g = window.__xl; g.autopilot = false; g.simSpeed = 1; g.vehicles.current.speed = 0; }); assert(arr, "应沿骑行路网到达另一停放点"); await sleep(800);
  r.returnPrompt = await prompt(); assert(/E 还车并结算/.test(r.returnPrompt), `应出现还车提示，实际「${r.returnPrompt}」`); const m0 = await ev(() => window.__xl.money);
  await shot("feature-share-riding"); await page.keyboard.press("KeyE"); await sleep(600);
  const e = await ev(() => { const g = window.__xl, S = g.sys.sharing; return { rental: !!S.rental, current: g.vehicles.current?.kind ?? null, money: g.money, log: S.log[0], shared: g.stats.shared, left: g.vehicles.list.filter((v) => v.shared).length }; }); r.returned = e;
  assert(!e.rental && !e.current && e.left === 0, "还车后应下车并回收车辆"); assert(e.money < m0 && Math.abs(m0 - e.money - e.log.fee) < 0.01 && e.log.fee >= 1.5, "应按时长扣费"); assert(!/调度费/.test(e.log.text), "停放点内还车不应有调度费");
});
await test("share.ebike", "共享电动车：解锁 → 骑出停放点 → 下车 F 锁车（调度费）；离开自动结算；鼓浪屿 / 台风限制", async (r) => {
  await fresh(); await ev(() => { const g = window.__xl, S = g.sys.sharing, s = g.world.city.landmarks.find((l) => l.key === "wuyuan_bay"), a = S.nearest(s.x, s.z).dock, sp = S.spot(a, "ebike"); g.player.teleport(sp[0] + 0.6, sp[1] + 0.6); }); await t.settle(1000);
  r.prompt = await prompt(); assert(/E 扫码解锁共享电动车/.test(r.prompt), `应出现电动车解锁提示，实际「${r.prompt}」`);
  // 台风：暂停解锁
  await ev(() => window.__xl.weather.setPreset("typhoon", false, true)); await sleep(300); await page.keyboard.press("KeyE"); await sleep(400); r.typhoonBlocked = await ev(() => !window.__xl.sys.sharing.rental); assert(r.typhoonBlocked, "台风天气应暂停解锁"); await ev(() => window.__xl.weather.setPreset("partly", false, true)); await sleep(300);
  await page.keyboard.press("KeyE"); await sleep(500); const u = await ev(() => { const g = window.__xl, v = g.vehicles.current; return { kind: v?.kind, name: v?.spec.name, batt: v && Math.round(v.battery * 100), hudBatt: null }; }); await sleep(400); u.hudBatt = await ev(() => window.__xlStore.get().hud.battery); r.unlocked = u; assert(u.kind === "ebike" && u.name === "共享电动车", "应骑上共享电动车"); assert(Math.abs(u.hudBatt - u.batt) <= 1, "HUD 电量应为百分比");
  await ev(() => { const g = window.__xl, S = g.sys.sharing, v = g.vehicles.current; let far = null, bd = 0; for (let a = 0; a < 6.28; a += 0.2) for (const rr of [60, 90, 130]) { const x = v.pos.x + Math.cos(a) * rr, z = v.pos.z + Math.sin(a) * rr, h = g.world.snapRoad(x, z, "bike", 40); if (h && !S.inZone(h.x, h.z) && g.world.route(v.pos.x, v.pos.z, h.x, h.z, "bike").ok && rr > bd) { bd = rr; far = h; } } g.nav.set({ x: far.x, z: far.z, name: "停放点外", radius: 6 }, true); g.autopilot = true; g.simSpeed = 2; });
  const out = await until(() => { const g = window.__xl, v = g.vehicles.current; return v && g.nav.arrived && !g.sys.sharing.inZone(v.pos.x, v.pos.z); }, 120000, 400); await ev(() => { const g = window.__xl; g.autopilot = false; g.simSpeed = 1; if (g.vehicles.current) g.vehicles.current.speed = 0; }); assert(out, "应骑到停放点范围外"); await sleep(500);
  await page.keyboard.press("KeyE"); await sleep(500); r.lockPrompt = await prompt(); assert(/F 锁车还车（不在停放点，加收调度费/.test(r.lockPrompt), `下车后应提示 F 锁车，实际「${r.lockPrompt}」`);
  const m0 = await ev(() => window.__xl.money); await page.keyboard.press("KeyF"); await sleep(500); const e = await ev(() => { const g = window.__xl, S = g.sys.sharing; return { rental: !!S.rental, money: g.money, log: S.log[0] }; }); r.locked = e; assert(!e.rental && /调度费/.test(e.log.text) && Math.abs(m0 - e.money - e.log.fee) < 0.01 && e.log.fee >= 7.5, "停放点外还车应加收调度费");
  // 丢下车走远 → 自动结算
  const auto = await ev(async () => { const g = window.__xl, S = g.sys.sharing, a = S.nearest(g.player.pos.x, g.player.pos.z).dock, sp = S.spot(a, "bicycle"); g.player.teleport(sp[0], sp[1]); S.unlock("bicycle", a); g.vehicles.current.speed = 0; g.vehicles.exit(); const s = g.world.city.spots.find((s) => s.key === "baicheng"); g.player.teleport(s.x, s.z); await new Promise((q) => setTimeout(q, 1200)); return { rental: !!S.rental, text: S.log[0]?.text, shared: g.vehicles.list.filter((v) => v.shared).length }; }); r.autoLock = auto; assert(!auto.rental && auto.shared === 0, "离开共享车后应自动锁车结算");
  // 鼓浪屿无停放点；计费函数
  r.fees = await ev(() => { const S = window.__xl.sys.sharing; return { bike5: S.fee("bicycle", 300), bike16: S.fee("bicycle", 960), bike45: S.fee("bicycle", 2700), eb5: S.fee("ebike", 300), eb21: S.fee("ebike", 1260), gulangyuDocks: S.docks.filter((d) => d.district === "gulangyu").length }; });
  assert(r.fees.bike5 === 1.5 && r.fees.bike16 === 3 && r.fees.bike45 === 4.5 && r.fees.eb5 === 2.5 && r.fees.eb21 === 5.5 && r.fees.gulangyuDocks === 0, "计费规则不符");
});

// ================= 音乐
await test("music.synth", "程序化曲目：播放 / K 暂停 / L 切歌 / 自动选曲（真实键盘）", async (r) => {
  await fresh(); await ev(() => window.__xl.sys.music.setMode("auto")); await page.keyboard.press("KeyV"); await page.keyboard.press("KeyV"); await sleep(1500);
  const a = await ev(() => { const m = window.__xl.sys.music; return { state: m.ctx?.state, mode: m.mode, track: m.trackId, title: m.title(), scheduled: m.scheduled }; }); r.start = a; assert(a.state === "running", "按键后音频上下文应运行");
  await sleep(2000); const b = await ev(() => { const m = window.__xl.sys.music; return { scheduled: m.scheduled, peak: Math.max(...m.levels()) }; }); r.stepsIn2s = b.scheduled - a.scheduled; r.peak = b.peak; assert(r.stepsIn2s >= 8, `2 秒内应持续排入音序步（${r.stepsIn2s}）`); assert(b.peak > 20, `频谱应有信号（峰值 ${b.peak}）`);
  r.hud = await ev(() => window.__xlStore.get().hud.music); assert(/♪/.test(r.hud || ""), "HUD 应显示当前曲目");
  await page.keyboard.press("KeyK"); await sleep(1800); const c0 = await ev(() => window.__xl.sys.music.scheduled); await sleep(1500); const c1 = await ev(() => { const m = window.__xl.sys.music; return { s: m.scheduled, playing: m.playing, title: m.title() }; }); r.paused = { added: c1.s - c0, title: c1.title }; assert(!c1.playing && c1.s === c0, "K 应暂停音序器");
  await page.keyboard.press("KeyK"); await sleep(1500); const c2 = await ev(() => window.__xl.sys.music.scheduled); assert(c2 > c1.s, "再次按 K 应继续播放");
  r.cycle = []; for (let i = 0; i < 5; i++) { await page.keyboard.press("KeyL"); await sleep(700); r.cycle.push(await ev(() => { const m = window.__xl.sys.music; return `${m.trackId}:${m.mode}`; })); } assert(new Set(r.cycle).size === 5 && r.cycle.every((x) => x.endsWith(":manual")), "L 应依次切换 5 首曲目并进入手动模式");
  // 每首曲目都能排入音符（无异常）
  r.tracks = {}; for (const id of ["coast", "golden", "night", "piano", "rain"]) { await ev((id) => window.__xl.sys.music.play(id), id); const s0 = await ev(() => window.__xl.sys.music.scheduled); await sleep(2600); const q = await ev(() => { const m = window.__xl.sys.music; return { s: m.scheduled, peak: Math.max(...m.levels()) }; }); r.tracks[id] = { steps: q.s - s0, peak: q.peak }; assert(q.s - s0 > 6 && q.peak > 10, `曲目 ${id} 未发声`); }
  r.auto = await ev(async () => { const g = window.__xl, m = g.sys.music, w = g.weather, out = {}, wait = (ms) => new Promise((q) => setTimeout(q, ms)), sp = (k) => g.world.city.spots.find((s) => s.key === k), lm = (k) => g.world.city.landmarks.find((l) => l.key === k);
    m.setMode("auto"); g.player.teleport(sp("huandao_road").x, sp("huandao_road").z); w.setPreset("clear", false, true); w.setHour(11); await wait(700); out.noon = m.pickAuto();
    w.setPreset("golden", true, true); await wait(700); out.golden = m.pickAuto(); w.setPreset("clear", false, true); w.setHour(22); await wait(1500); out.night = m.pickAuto();
    w.setHour(11); w.setPreset("rainstorm", false, true); await wait(700); out.rain = m.pickAuto(); w.setPreset("clear", false, true); g.player.teleport(lm("sunlight_rock").x, lm("sunlight_rock").z); await wait(700); out.gulangyu = m.pickAuto();
    await wait(12500); out.switchedTo = m.trackId; g.player.teleport(sp("baicheng").x, sp("baicheng").z); return out; });
  assert(r.auto.noon === "coast" && r.auto.golden === "golden" && r.auto.night === "night" && r.auto.rain === "rain" && r.auto.gulangyu === "piano" && r.auto.switchedTo === "piano", `自动选曲不符 ${JSON.stringify(r.auto)}`);
  r.errors = t.logs.filter((l) => /pageerror|\[error\]/.test(l)).length; assert(r.errors === 0, "音乐播放不应产生控制台错误：" + t.logs.join(" | "));
});
await test("music.local", "本地音乐：通过文件选择框添加 → 播放 / 自动下一首 / 移除 → 刷新后从 IndexedDB 恢复", async (r) => {
  await fresh(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xl-music-"));
  const wav = (name, sec, f) => { const sr = 22050, n = Math.round(sr * sec), b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / sr) * 6.2832 * f) * 9000 * Math.min(1, i / 400, (n - i) / 400)), 44 + i * 2); const p = path.join(dir, name); fs.writeFileSync(p, b); return p; };
  const f1 = wav("01 测试音 A.wav", 2.2, 440), f2 = wav("02 测试音 B.wav", 6, 660), f3 = path.join(dir, "readme.txt"); fs.writeFileSync(f3, "not audio");
  await ev(() => window.__xl.sys.music.clearLocal()); await ev(() => window.__xl.togglePanel("music")); await sleep(500);
  const input = await page.$('.panel input[type=file][accept]'); assert(input, "音乐面板应有文件选择框"); await input.uploadFile(f1, f2, f3); await sleep(1200);
  const a = await ev(() => { const m = window.__xl.sys.music; return { n: m.local.length, names: m.local.map((x) => x.name), mode: m.mode, idx: m.localIdx, t: m.el.currentTime, paused: m.el.paused, title: m.title() }; }); r.added = a; assert(a.n === 2 && a.mode === "local" && a.idx === 0, "应加入 2 首音频并切到本地歌单（忽略非音频文件）"); assert(!a.paused && a.t > 0.3, "本地音乐应开始播放");
  await shot("feature-music-panel");
  const nx = await until(() => { const m = window.__xl.sys.music; return m.localIdx === 1 && m.el.currentTime > 0.3 ? { idx: m.localIdx, t: m.el.currentTime, title: m.title() } : null; }, 8000); r.autoNext = nx; assert(nx, "第一首播完后应自动播放下一首");
  await ev(() => window.__xl.togglePanel("music")); await sleep(300); await page.keyboard.press("KeyK"); await sleep(500); const p1 = await ev(() => window.__xl.sys.music.el.paused); await page.keyboard.press("KeyK"); await sleep(500); const p2 = await ev(() => window.__xl.sys.music.el.paused); r.kToggle = [p1, p2]; assert(p1 && !p2, "K 应暂停 / 继续本地音乐");
  await page.keyboard.press("KeyL"); await sleep(600); r.afterL = await ev(() => window.__xl.sys.music.localIdx); assert(r.afterL === 0, "L 应切到下一首（循环）");
  await sleep(800); await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForFunction(() => window.__xl && document.querySelector(".menu"), { timeout: 180000 }); const re = (await until(() => { const m = window.__xl.sys.music; return m.local.length ? { n: m.local.length, names: m.local.map((x) => x.name), mode: m.mode } : null; }, 15000)) ?? { n: 0 }; r.restored = re; assert(re.n === 2 && re.mode === "local", "刷新后应从 IndexedDB 恢复歌单与播放模式");
  await ev(() => window.__xl.start("new")); await page.mouse.click(800, 500); const pl = (await until(() => { const m = window.__xl.sys.music; return !m.el.paused && m.el.currentTime > 0.2 ? { paused: m.el.paused, t: m.el.currentTime, idx: m.localIdx } : null; }, 5000)) ?? await ev(() => { const m = window.__xl.sys.music; return { paused: m.el.paused, t: m.el.currentTime, idx: m.localIdx }; }); r.resumed = pl; assert(!pl.paused && pl.t > 0.2, "恢复后首次交互应继续播放本地歌单");
  const rm = await ev(() => { const m = window.__xl.sys.music; m.removeLocal(0); const one = m.local.length; m.removeLocal(0); return { one, zero: m.local.length, mode: m.mode }; }); r.removed = rm; assert(rm.one === 1 && rm.zero === 0 && rm.mode === "auto", "移除全部歌曲后应回到自动选曲");
  fs.rmSync(dir, { recursive: true, force: true });
});

const pass = results.filter((x) => x.ok).length; console.log(`\n==== 新功能回归 ${pass}/${results.length} 通过；控制台错误/警告 ${t.logs.length} 条 ====`); for (const x of results) console.log(`${x.ok ? "PASS" : "FAIL"}  ${x.id}  ${x.name}${x.ok ? "" : "\n      " + x.error}`); if (t.logs.length) console.log(t.logs.slice(0, 10).join("\n"));
fs.writeFileSync(path.resolve(SHOTS, "..", only.length ? "features-report-partial.json" : "features-report.json"), JSON.stringify({ ranAt: new Date().toISOString(), url: page.url(), pass, total: results.length, results, console: t.logs }, null, 1));
await t.browser.close(); process.exit(pass === results.length ? 0 : 1);
