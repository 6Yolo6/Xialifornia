// 画面、建筑、地面、环岛路 3D 自行车道与木栈道、阴影与 HDR 泛光专项视觉验收脚本
import path from "node:path";
import { launch } from "./harness.mjs";

const t = await launch({ quality: process.env.XL_QUALITY || "high" });
const { ev, sleep, shot, settle, logs } = t;

await ev(() => window.__xl.start("new"));
await sleep(2000);
await t.waitFor(() => window.__xl.sys.landmarks.heroModels.length >= 33, 90000);

const visit = async (x, z, preset = "partly", hour = 15.0) => {
  await ev(({ x, z, preset, hour }) => {
    const g = window.__xl;
    g.debugCam = null;
    g.weather.timeScale = 0;
    g.weather.setPreset(preset, false, true);
    g.weather.setHour(hour);
    g.player.teleport(x, z);
  }, { x, z, preset, hour });
  await settle(1800);
};

const setCam = async (cx, cy, cz, lx, ly, lz, waitMs = 900) => {
  await ev((a) => { window.__xl.debugCam = a; }, [cx, cy, cz, lx, ly, lz]);
  await sleep(waitMs);
};

const cap = async (name, clean = true) => {
  if (clean) await ev(() => document.body.classList.add("shot-clean"));
  await sleep(200);
  const f = await shot(name);
  if (clean) await ev(() => document.body.classList.remove("shot-clean"));
  const perf = await ev(() => ({ ...window.__xl.perf }));
  console.log(`  [shot] ${path.basename(f)} | calls=${perf.calls} tris=${perf.tris}`);
  return f;
};

// 找一段经典环岛路临海段（黄厝沙滩—椰风寨一带，单向靠海主路）精确坐标与切线方向
const hd = await ev(() => {
  const w = window.__xl.world;
  const ws = w.wayStart, wn = w.wayNodes, wc = w.wayClass, wf = w.wayFlags, ww = w.wayWidth, wnm = w.wayName, N = w.nodes, names = w.roadNames;
  const probeSea = (x, z, nx, nz) => {
    for (const d of [36, 85, 160, 260]) {
      const px = x + nx * d, pz = z + nz * d;
      const ix = ((px + 24576) / 32) | 0, iz = ((pz + 45056) / 32) | 0;
      const c = ix >= 0 && iz >= 0 && ix < 1920 && iz < 1920 ? w.lc[iz * 1920 + ix] : 20;
      if (c === 6 || c === 20 || c === 21 || w.heightAt(px, pz) < 3.0) return true;
    }
    return false;
  };
  let best = null;
  for (let i = 0; i < wc.length; i++) {
    if (wc[i] < 1 || wc[i] > 3 || (wf[i] & 3)) continue;
    if (!(wf[i] & 64) || !(wf[i] & 4)) continue; // palm coast + oneway
    const s = ws[i], e = ws[i + 1];
    if (e - s < 3) continue;
    const mi = (s + e) >> 1;
    const a = wn[mi - 1] * 3, b = wn[mi] * 3, c = wn[mi + 1] * 3;
    const x = N[b], z = N[b + 1];
    if (x < 4400 || x > 6600 || z < 7400 || z > 9400) continue;
    let tx = N[c] - N[a], tz = N[c + 1] - N[a + 1];
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    if (tx < 0.4) continue;
    const nx = -tz, nz = tx;
    const hw = ww[i] / 16;
    if (probeSea(x, z, nx, nz) && !probeSea(x, z, -nx, -nz)) {
      const nm = names[wnm[i]] || "";
      best = { i, x, z, tx, tz, nx, nz, hw, nm, y: w.heightAt(x, z) };
      break;
    }
  }
  return best;
});
console.log("Huandao target:", hd);

if (hd) {
  // 1. 环岛路四层 3D 慢行系统日景特写（机动车道 + 路缘石 + 绿化花坛椰树 + 红色自行车道图标与防撞柱 + 木栈道与海景护栏长椅）
  await visit(hd.x, hd.z, "clear", 10.6);
  const by = await ev(({ x, z }) => window.__xl.world.heightAt(x, z), hd);
  const bx = hd.x + hd.nx * (hd.hw + 3.2), bz = hd.z + hd.nz * (hd.hw + 3.2);
  await setCam(bx - hd.tx * 16 + hd.nx * 3.5, by + 5.2, bz - hd.tz * 16 + hd.nz * 3.5, bx + hd.tx * 22 - hd.nx * 1.2, by + 1.0, bz + hd.tz * 22 - hd.nz * 1.2, 1100);
  await cap("upgrade-01-huandao-bikeway-day");

  // 2. 环岛路加州黄金日落 + 真实阴影 + HDR 泛光（第三人称骑电动车视角，保留 HUD 实机感）
  await ev(({ x, z, tx, tz, nx, nz, hw }) => {
    const g = window.__xl;
    g.debugCam = null;
    g.weather.setPreset("golden", true, true);
    const rx = x + nx * (hw + 2.88), rz = z + nz * (hw + 2.88);
    const yaw = Math.atan2(tx, tz);
    g.player.teleport(rx, rz, undefined, yaw);
    const v = g.vehicles.summon("ebike");
    if (v) {
      v.pos.set(rx, g.groundAt(rx, rz, 1e4), rz);
      v.yaw = yaw;
      g.vehicles.sync(v);
      g.vehicles.enter(v);
    }
    g.player.camYaw = yaw;
    g.player.camPitch = 0.24;
  }, hd);
  await settle(1600);
  await cap("upgrade-02-huandao-bikeway-golden", false);

  // 3. 环岛路夜景骑行 + 车灯光锥 + 路灯光池 + 美化导航光带
  await ev(({ x, z }) => {
    const g = window.__xl;
    g.weather.setPreset("clear", false, true);
    g.weather.setHour(21.2);
    const sp = g.world.city.spots.find((s) => s.key === "huangcuo") || { x: x + 400, z: z - 200, name: "黄厝沙滩" };
    g.nav.set({ x: sp.x, z: sp.z, name: sp.name }, true);
  }, hd);
  await settle(1200);
  await cap("upgrade-03-huandao-night-ride", false);
  await ev(() => { const g = window.__xl; g.nav.set(null, true); if (g.vehicles.current) g.vehicles.exit(); });
}

// 4. 椰风寨沙滩冲浪栈台（对比原 model-yefengzhai.jpg：验证深埋桩基、锥形遮阳伞、金色沙纹与升级建筑背景）
await visit(6505, 7745, "golden", 16.5);
const yy = await ev(() => window.__xl.world.heightAt(6505, 7745));
await setCam(6505 - 24, yy + 9.5, 7745 + 24, 6505 + 1, yy + 3.2, 7745 - 1, 1000);
await cap("upgrade-04-beach-yefengzhai");

// 5. 城区街道地面 + 3D 花岗岩人行道/盲道 + 弧臂路灯 + 建筑凹窗/接地AO + 太阳阴影（对比原 model-street-trees.jpg）
await visit(-2442, 7014, "clear", 15.2);
const zy = await ev(() => window.__xl.world.heightAt(-2442, 7014));
await setCam(-2442 - 34, zy + 4.2, 7014 + 34, -2442 + 4, zy + 5.5, 7014 - 4, 1000);
await cap("upgrade-05-urban-street-ground");

// 6. 城区中高层建筑群细部（女儿墙、屋顶电梯机房、凹陷窗框、阳台层次、幕墙玻璃反射）
await visit(-1850, 8650, "partly", 16.2);
const sy = await ev(() => window.__xl.world.heightAt(-1850, 8650));
await setCam(-1850 - 75, sy + 52, 8650 + 85, -1720, sy + 24, 8820, 1000);
await cap("upgrade-06-buildings-skyline");

// 7. 白城沙滩黄金时刻（金色沙纹、湿沙潮间带反光、太阳泛光与海面波浪）
const bc = await ev(() => window.__xl.world.city.spots.find((s) => s.key === "baicheng"));
await visit(bc.x, bc.z, "golden", 16.75);
const bcy = await ev(({ x, z }) => window.__xl.world.heightAt(x, z), bc);
await setCam(bc.x - 18, bcy + 4.5, bc.z + 24, bc.x + 28, bcy + 1.5, bc.z - 24, 1000);
await cap("upgrade-07-baicheng-sunset");

// 8. 台风后火烧云晚霞 + HDR 泛光电影感
await ev(({ x, z }) => {
  const g = window.__xl;
  g.weather.setPreset("typhoon_afterglow", true, true);
  g.player.teleport(x, z);
}, bc);
await settle(1200);
await setCam(bc.x - 12, bcy + 7.5, bc.z + 18, bc.x - 95, bcy + 16, bc.z + 55, 1000);
await cap("upgrade-08-firecloud-bloom");

// 9. 厦门山海健康步道·林海线（真实高架钢箱梁/Y型钢墩/拉索护栏/暖陶红铺装 + 远景盼归塔与海岸）
await visit(3111, 9798, "clear", 10.2);
const ltY = await ev(() => window.__xl.world.surfaceAt(3111, 9798, 200));
await setCam(3111 - 20, ltY + 6.5, 9798 - 22, 3111 + 16, ltY - 0.5, 9798 + 26, 1100);
await cap("upgrade-09-health-trail-linhai");

// 10. 山海健康步道·林海线终点盼归塔（黄金时刻俯瞰环岛南路与海景）
await visit(3237, 10383, "golden", 16.55);
const pgY = await ev(() => window.__xl.world.heightAt(3237, 10383));
await setCam(3237 - 36, pgY + 18, 10383 + 32, 3237 + 4, pgY + 12, 10383 - 4, 1100);
await cap("upgrade-10-trail-pangui-tower");

// 11. 山海健康步道·云海线狐尾山螺旋观景步道塔 + 夜间暖金扶手灯带高架步道
await visit(-2058, 3964, "purple", 18.6);
const spY = await ev(() => window.__xl.world.heightAt(-2058, 3964));
await setCam(-2058 + 38, spY + 20, 3964 + 46, -2058, spY + 15, 3964, 1100);
await cap("upgrade-11-trail-spiral-night");

// 12. 厦门空中自行车道（全国首条 7.6 km 高架空中骑行道：青碧防滑铺装 + Y型墩柱 + 自行车标线）
await visit(5251, -591, "clear", 14.5);
const sbY = await ev(() => window.__xl.world.surfaceAt(5251, -591, 200));
await setCam(5251 - 14, sbY + 6.0, -591 + 22, 5251 + 4, sbY + 0.2, -591 - 24, 1100);
await cap("upgrade-12-sky-bikeway");

const errs = logs.filter((l) => l.startsWith("[error]") || l.startsWith("[pageerror]"));
console.log("DONE visual-upgrade. Errors:", errs.length);
if (errs.length) console.log(errs);
await t.browser.close();
if (errs.length) process.exit(1);
