// 用真实键盘事件验证地铁乘车流程（站牌 E → 闸机 E → 站台 E 上车 → 到站 E 下车 → 闸机 E 出站 → 出口 E）
import { launch } from "./harness.mjs";
const t = await launch({ quality: "low" });
const { ev, sleep, page } = t;
const st = () => ev(() => { const g = window.__xl, m = g.sys.metro; return { state: m.state, station: m.station?.name, paid: m.paid, phase: m.plat.phase, lx: m.state === "hall" ? m.frame.local(g.player.pos.x, g.player.pos.z).map((v) => +v.toFixed(1)) : null, prompt: window.__xlStore.get().prompt, ride: m.ride ? { to: m.ride.L.stations[m.ride.i].name, dwell: +m.ride.dwell.toFixed(1), v: +m.ride.v.toFixed(1) } : null, card: g.card }; });
const waitPrompt = async (re, n = 300) => { for (let i = 0; i < n; i++) { const s = await st(); if (re.test(s.prompt || "")) return s; await sleep(300); } return null; };
try {
  await ev(() => window.__xl.start("new")); await sleep(1200);
  await ev(() => { const g = window.__xl, I = g.interactables.find((i) => i.id === "metroS:吕厝"); g.weather.setHour(10); g.teleport(I.pos.x + 2, I.pos.z + 2); });
  await sleep(1500); console.log("1 surface   ", JSON.stringify(await st()));
  await page.keyboard.press("KeyE"); await sleep(1800); console.log("2 E@sign    ", JSON.stringify(await st()));
  await page.keyboard.press("KeyE"); await sleep(600); console.log("3 E@gate    ", JSON.stringify(await st()));
  const d = await waitPrompt(/^E 上车/); console.log("4 dwell     ", JSON.stringify(d));
  await page.keyboard.press("KeyE"); await sleep(1500); console.log("5 E@board   ", JSON.stringify(await st()));
  await sleep(3000); console.log("6 +3s       ", JSON.stringify(await st()));
  await page.keyboard.down("ShiftLeft"); const a = await waitPrompt(/^E 在 .* 下车/); await page.keyboard.up("ShiftLeft"); console.log("7 arrived   ", JSON.stringify(a));
  await page.keyboard.press("KeyE"); await sleep(1200); console.log("8 E@alight  ", JSON.stringify(await st()));
  await sleep(1500); console.log("9 +1.5s     ", JSON.stringify(await st()));
  // 走回闸机出站
  await ev(() => { const g = window.__xl, m = g.sys.metro, w = m.frame.world(8.4, 0); g.walkTarget = { x: w[0], z: w[1], run: true }; }); const o = await waitPrompt(/刷卡出站/, 60); await ev(() => { window.__xl.walkTarget = null; }); console.log("10 at gate  ", JSON.stringify(o));
  await page.keyboard.press("KeyE"); await sleep(700); console.log("11 E@tapout ", JSON.stringify(await st()));
  await ev(() => { const g = window.__xl, m = g.sys.metro, w = m.frame.world(16.5, -44); g.walkTarget = { x: w[0], z: w[1], run: true }; }); const x = await waitPrompt(/出站（返回地面）/, 80); await ev(() => { window.__xl.walkTarget = null; }); console.log("12 at exit  ", JSON.stringify(x));
  await page.keyboard.press("KeyE"); await sleep(1800); console.log("13 E@exit   ", JSON.stringify(await st()), JSON.stringify(await ev(() => { const p = window.__xl.player.pos; return [p.x, p.y, p.z, window.__xl.world.districtAt(p.x, p.z)]; })));
} catch (e) { console.log("ERR", e.message); }
console.log(t.logs.join("\n"));
await t.browser.close();
