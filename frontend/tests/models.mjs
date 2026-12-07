// Blender 真实 3D 模型（34 组 PBR 地标/枢纽 + 8 款 PBR 载具/角色 + 4 套多职业 PBR 群演 NPC）真机视觉验收与几何体检脚本
import fs from "node:fs";
import path from "node:path";
import { launch } from "./harness.mjs";

const t = await launch({ quality: process.env.XL_QUALITY || "high" });
const { ev, sleep, shot, settle, logs } = t;
const report = { ok: true, heroes: [], vehicles: {}, shots: [], errors: [], warnings: [] };
const onlyNew = process.env.XL_ONLY_NEW === "1";

await ev(() => window.__xl.start("new"));
await sleep(2000);

// 等待 31 个固定 Blender 地标全部加载（第 1-4 批 20 + 第五批 7 + 第六批 4 = 31；另有 1 复用 + 2 机场挂载 = 34）
await t.waitFor(() => window.__xl.sys.landmarks.heroModels.length >= 31, 90000);

const setCam = async (cx, cy, cz, lx, ly, lz, waitMs = 900) => {
  await ev((a) => { window.__xl.debugCam = a; }, [cx, cy, cz, lx, ly, lz]);
  await sleep(waitMs);
};
const cleanShot = async (name) => {
  await ev(() => document.body.classList.add("shot-clean"));
  await sleep(150);
  const f = await shot(name);
  await ev(() => document.body.classList.remove("shot-clean"));
  report.shots.push(path.basename(f));
  console.log(`  [shot] ${path.basename(f)}`);
  return f;
};
const visitAndSettle = async (x, z, preset = "partly", hour = 15.2) => {
  await ev(({ x, z, preset, hour }) => {
    const g = window.__xl;
    g.debugCam = null;
    g.weather.timeScale = 0;
    g.weather.setPreset(preset, false, true);
    g.weather.setHour(hour);
    g.player.teleport(x, z);
  }, { x, z, preset, hour });
  await settle(1600);
};

// 1. 体检全部 10 个固定 Blender 地标
const heroInfo = await ev(() => {
  const g = window.__xl;
  const out = [];
  for (const h of g.sys.landmarks.heroModels) {
    h.grp.visible = true;
    h.grp.updateMatrixWorld(true);
    let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9, meshes = 0;
    h.grp.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      if (!bb) return;
      const pts = [
        [bb.min.x, bb.min.y, bb.min.z], [bb.max.x, bb.min.y, bb.min.z],
        [bb.min.x, bb.max.y, bb.min.z], [bb.max.x, bb.max.y, bb.min.z],
        [bb.min.x, bb.min.y, bb.max.z], [bb.max.x, bb.min.y, bb.max.z],
        [bb.min.x, bb.max.y, bb.max.z], [bb.max.x, bb.max.y, bb.max.z],
      ];
      for (const p of pts) {
        const m = o.matrixWorld.elements;
        const wx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
        const wy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
        const wz = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
        if (wx < minX) minX = wx; if (wy < minY) minY = wy; if (wz < minZ) minZ = wz;
        if (wx > maxX) maxX = wx; if (wy > maxY) maxY = wy; if (wz > maxZ) maxZ = wz;
      }
    });
    const ground = g.world.heightAt(h.x, h.z);
    out.push({
      id: h.id, name: h.name, x: +h.x.toFixed(1), z: +h.z.toFixed(1),
      ground: +ground.toFixed(1), baseY: +h.grp.position.y.toFixed(1),
      minY: +minY.toFixed(1), maxY: +maxY.toFixed(1),
      size: [+(maxX - minX).toFixed(1), +(maxY - minY).toFixed(1), +(maxZ - minZ).toFixed(1)],
      meshes,
    });
  }
  return out;
});
report.heroes = heroInfo;
console.log("Loaded heroes:", JSON.stringify(heroInfo, null, 2));

const byId = Object.fromEntries(heroInfo.map((h) => [h.id, h]));

if (!onlyNew) {
// 2. 世茂海峡大厦（双子塔）白天 + 夜景
{
  const h = byId.twin_towers;
  await visitAndSettle(h.x - 240, h.z + 260, "clear", 10.5);
  await setCam(h.x - 260, h.baseY + 105, h.z + 290, h.x, h.baseY + 140, h.z);
  await cleanShot("model-twin-towers-day");

  await ev(() => { window.__xl.weather.setPreset("twilight", false, true); window.__xl.weather.setHour(20.5); });
  await setCam(h.x - 260, h.baseY + 95, h.z + 290, h.x, h.baseY + 140, h.z, 1100);
  await cleanShot("model-twin-towers-night");
}

// 3. 白城沙滩观景亭（coastal_pavilion）+ 远眺双子塔日落
{
  const sp = await ev(() => window.__xl.world.city.spots.find((s) => s.key === "baicheng"));
  await visitAndSettle(sp.x, sp.z, "golden", 17.5);
  const a = (sp.seawardAzimuth * Math.PI) / 180;
  const px = sp.x + Math.sin(a) * 6, pz = sp.z - Math.cos(a) * 6;
  const py = await ev(({ x, z }) => Math.max(window.__xl.world.surfaceAt(x, z, 200), 1), { x: sp.x, z: sp.z });
  await setCam(px - Math.sin(a) * 14 + Math.cos(a) * 10, py + 4.2, pz + Math.cos(a) * 14 + Math.sin(a) * 10, px + Math.sin(a) * 12, py + 2.2, pz - Math.cos(a) * 12, 1100);
  await cleanShot("model-pavilion-sunset");
}

// 4. 鼓浪屿八卦楼（风琴博物馆）
{
  const h = byId.bagua_building;
  await visitAndSettle(h.x + 45, h.z + 55, "clear", 15.5);
  await setCam(h.x + 56, h.baseY + 22, h.z + 52, h.x, h.baseY + 13, h.z);
  await cleanShot("model-bagua");
}

// 5. 鼓浪屿日光岩巨石与顶亭
{
  const h = byId.sunlight_rock_pavilion;
  await visitAndSettle(h.x + 40, h.z + 30, "golden", 16.8);
  await setCam(h.x + 52, h.baseY + 24, h.z + 42, h.x, h.baseY + 16, h.z);
  await cleanShot("model-sunlight-rock");
}

// 6. 南普陀寺大雄宝殿与万寿塔
{
  const h = byId.nanputuo_hall;
  await visitAndSettle(h.x + 15, h.z + 65, "clear", 15.0);
  await setCam(h.x + 42, h.baseY + 24, h.z + 66, h.x - 10, h.baseY + 10, h.z - 2);
  await cleanShot("model-nanputuo");
}

// 7. 集美学村 · 南薰楼
{
  const h = byId.nanxun_building;
  await visitAndSettle(h.x + 20, h.z + 85, "clear", 14.5);
  await setCam(h.x + 68, h.baseY + 30, h.z + 85, h.x, h.baseY + 22, h.z);
  await cleanShot("model-nanxun");
}

// 8. 胡里山炮台（克虏伯大炮）
{
  const h = byId.hulishan_fort;
  await visitAndSettle(h.x + 30, h.z + 30, "clear", 15.5);
  await setCam(h.x + 38, h.baseY + 16, h.z + 34, h.x, h.baseY + 6, h.z);
  await cleanShot("model-hulishan");
}

// 9. 厦门绿发新时代广场（340m）
{
  const h = byId.xiamen_tower_green;
  await visitAndSettle(h.x + 210, h.z + 240, "golden", 17.0);
  await setCam(h.x + 220, h.baseY + 120, h.z + 260, h.x, h.baseY + 165, h.z);
  await cleanShot("model-green-tower");
}

// 9b. 海沧大桥（648m 悬索桥双索塔与主缆，白天 + 夜景）
{
  const h = byId.haicang_bridge;
  await visitAndSettle(h.x - 160, h.z + 240, "golden", 16.8);
  await setCam(h.x - 420, 125, h.z + 390, h.x + 40, 52, h.z);
  await cleanShot("model-haicang-bridge-day");

  await ev(() => { window.__xl.weather.setPreset("twilight", false, true); window.__xl.weather.setHour(20.6); });
  await setCam(h.x - 380, 95, h.z + 360, h.x + 40, 55, h.z, 1100);
  await cleanShot("model-haicang-bridge-night");
}

// 9c. 厦门国际会展中心（海浪双翼大屋顶）
{
  const h = byId.xiamen_convention;
  await visitAndSettle(h.x + 150, h.z + 90, "clear", 10.2);
  await setCam(h.x + 200, h.baseY + 62, h.z + 115, h.x, h.baseY + 18, h.z);
  await cleanShot("model-convention");
}

// 9d. 厦门大学 · 嘉庚主楼群（颂恩楼）
{
  const h = byId.xmu_jiageng;
  await visitAndSettle(h.x + 65, h.z + 110, "clear", 14.8);
  await setCam(h.x + 75, h.baseY + 46, h.z + 135, h.x, h.baseY + 32, h.z);
  await cleanShot("model-xmu-jiageng");
}

// 9e. 集美大桥（海上双斜拉门形索塔与拉索）
{
  const h = byId.jimei_bridge;
  await visitAndSettle(h.x - 160, h.z + 180, "golden", 16.9);
  await setCam(h.x - 270, 108, h.z + 240, h.x + 20, 56, h.z - 10);
  await cleanShot("model-jimei-bridge");
}

// 9f. 杏林大桥（双钻石A形跨海斜拉索塔）
{
  const h = byId.xinglin_bridge;
  await visitAndSettle(h.x - 150, h.z + 200, "golden", 16.7);
  await setCam(h.x - 250, 112, h.z + 280, h.x + 20, 60, h.z - 15);
  await cleanShot("model-xinglin-bridge");
}

// 9g. 翔安大桥（海浪钢箱拱门跨海主跨）
{
  const h = byId.xiangan_bridge;
  await visitAndSettle(h.x - 120, h.z + 240, "golden", 17.0);
  await setCam(h.x - 160, 118, h.z + 340, h.x, 54, h.z);
  await cleanShot("model-xiangan-bridge");
}

// 9h. 中山路步行街（南洋骑楼牌坊与历史骑楼街群，日/夜）
{
  const h = byId.zhongshan_arcade;
  await visitAndSettle(h.x + 34, h.z - 4, "clear", 15.2);
  await setCam(h.x + 42, h.baseY + 6.5, h.z - 4.2, h.x - 8, h.baseY + 6.0, h.z + 0.6, 1000);
  await cleanShot("model-zhongshan-day");

  await ev(() => { window.__xl.weather.setPreset("twilight", false, true); window.__xl.weather.setHour(20.6); });
  await setCam(h.x + 42, h.baseY + 6.5, h.z - 4.2, h.x - 8, h.baseY + 6.0, h.z + 0.6, 1100);
  await cleanShot("model-zhongshan-night");
}

// 9i. 五缘湾帆船港（红白海湾灯塔、游艇栈桥与帆船泊位群）
{
  const h = byId.wuyuan_marina;
  await visitAndSettle(h.x + 15, h.z + 22, "golden", 16.8);
  await setCam(h.x + 56, 22, h.z - 72, h.x - 4, 8.5, h.z - 12, 1100);
  await cleanShot("model-wuyuan-marina");
}

// 9l. 演武大桥观景平台（挑海木栈道、白色浪花帆棚与双子塔日落海景）
{
  const h = byId.yanwu_deck;
  await visitAndSettle(h.x - 42, h.z + 44, "golden", 17.2);
  await setCam(h.x - 52, 22, h.z + 52, h.x + 6, 13.5, h.z - 8, 1100);
  await cleanShot("model-yanwu-deck");
}

// 9m. 沙坡尾避风坞与艺术西区（老石堤渔船群 + 红砖文创工坊，日落 + 夜景）
{
  const h = byId.shapowei_dock;
  await visitAndSettle(h.x - 36, h.z - 28, "golden", 16.9);
  await setCam(h.x - 38, 14.5, h.z + 30, h.x + 10, 6.0, h.z - 10, 1100);
  await cleanShot("model-shapowei-day");

  await ev(() => { window.__xl.weather.setPreset("twilight", false, true); window.__xl.weather.setHour(20.6); });
  await setCam(h.x - 38, 14.5, h.z + 30, h.x + 10, 6.0, h.z - 10, 1100);
  await cleanShot("model-shapowei-night");
}

// 9n. 曾厝垵文创村牌坊与渔村街口（闽南红砖燕尾脊牌坊，日/夜）
{
  const h = byId.zengcuoan_gate;
  await visitAndSettle(h.x - 14, h.z + 32, "clear", 15.4);
  await setCam(h.x - 12, h.baseY + 7.2, h.z + 34, h.x + 2, h.baseY + 6.5, h.z - 2, 1100);
  await cleanShot("model-zengcuoan-day");

  await ev(() => { window.__xl.weather.setPreset("twilight", false, true); window.__xl.weather.setHour(20.5); });
  await setCam(h.x - 12, h.baseY + 7.2, h.z + 34, h.x + 2, h.baseY + 6.5, h.z - 2, 1100);
  await cleanShot("model-zengcuoan-night");
}

// 9o. 厦门大桥跨海门户主跨（双幅桥梁净空跨立双拱门主塔与外侧钢拱）
{
  const h = byId.xiamen_bridge;
  await visitAndSettle(h.x - 120, h.z + 120, "golden", 16.8);
  await setCam(h.x - 145, 76, h.z + 145, h.x + 12, 34, h.z - 12, 1100);
  await cleanShot("model-xiamen-bridge");
}

// 9p. 集美龙舟池水榭亭台与竞渡龙舟群（嘉庚绿瓦重檐水榭 + 三艘闽南竞渡龙舟）
{
  const h = byId.jimei_dragon_boat;
  await visitAndSettle(h.x - 12, h.z + 52, "golden", 16.6);
  await setCam(h.x - 36, h.baseY + 18.5, h.z + 56, h.x + 4, h.baseY + 5.5, h.z + 4, 1100);
  await cleanShot("model-jimei-dragon-boat");
}

// 9q. 全城阔叶行道树升级特写（厦门市树凤凰木火红花冠 + 闽南大榕树气根阔冠）
{
  // 中山路/镇海路城市林荫大道，同时展示凤凰木与大榕树
  await visitAndSettle(-2410, 7045, "clear", 15.0);
  await setCam(-2395, 16.5, 7058, -2432, 11.5, 7022, 1100);
  await cleanShot("model-street-trees");
}

// 9j. 厦门地铁流线型 4 编组实车（metro_train.glb，高架区间实景）
{
  const mInfo = await ev(async () => {
    const g = window.__xl, m = g.sys.metro;
    g.debugCam = null;
    g.weather.setPreset("clear", false, true);
    g.weather.setHour(15.2);
    const L = m.lineOf("1");
    // 找一段高架/海上跨海轨道（非地下隧道 flag & 1 === 0）
    let idx = L.pts.findIndex((_, i) => !(L.flag[i] & 1) && i > 20 && i < L.pts.length - 20);
    if (idx < 0) idx = Math.floor(L.pts.length / 2);
    const s = L.cum[idx];
    const p = m.posAt(L, s);
    g.player.teleport(p.x + 35, p.z + 35);
    m.placeTrain(L, s, true);
    await new Promise((r) => setTimeout(r, 1500));
    m.placeTrain(L, s, true);
    const tr = m.train(L, false);
    tr.children.forEach((c) => { c.visible = true; c.position.y -= 0.25; });
    let meshes = 0;
    tr.traverse((o) => { if (o.isMesh && o.visible) meshes++; });
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, meshes };
  });
  report.vehicles.metro = mInfo;
  console.log("Metro train info:", JSON.stringify(mInfo));
  await settle(900);
  const sy = Math.sin(mInfo.yaw), cy = Math.cos(mInfo.yaw);
  // 从临海无遮挡侧斜前方 3/4 近拍流线型车头与 4 编组
  await setCam(mInfo.x + sy * 42 - cy * 13, mInfo.y + 4.4, mInfo.z + cy * 42 + sy * 13, mInfo.x + sy * 22, mInfo.y + 1.8, mInfo.z + cy * 22, 1000);
  await cleanShot("model-metro-train");
  await ev(() => { const m = window.__xl.sys.metro; m.train(m.lineOf("1"), false).visible = false; });
}

// 9k. 现代滨海风玩家角色（player_avatar.glb）正面特写 + 骑行电动车骨骼姿态校验
{
  const sp = await ev(() => window.__xl.world.city.spots.find((s) => s.key === "baicheng"));
  await visitAndSettle(sp.x, sp.z, "clear", 15.0);
  const avInfo = await ev(async () => {
    const g = window.__xl, p = g.player;
    if (g.vehicles.current) g.vehicles.exit();
    p.firstPerson = false; p.hidden = false; p.yaw = 0;
    p.syncModel();
    await new Promise((r) => setTimeout(r, 900));
    p.rig.root.updateMatrixWorld(true);
    let minY = 1e9, maxY = -1e9, meshes = 0;
    p.rig.root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      if (!bb) return;
      for (const pt of [[bb.min.x, bb.min.y, bb.min.z], [bb.max.x, bb.max.y, bb.max.z]]) {
        const m = o.matrixWorld.elements;
        const wy = m[1] * pt[0] + m[5] * pt[1] + m[9] * pt[2] + m[13];
        if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
      }
    });
    return { x: p.pos.x, y: p.pos.y, z: p.pos.z, meshes, height: +(maxY - minY).toFixed(2), bodyName: p.rig.body.name };
  });
  report.vehicles.avatar = avInfo;
  console.log("Player avatar info:", JSON.stringify(avInfo));
  await setCam(avInfo.x + 1.35, avInfo.y + 1.25, avInfo.z + 2.35, avInfo.x, avInfo.y + 0.98, avInfo.z, 900);
  await cleanShot("model-player-avatar");

  // 上共享电摩验证四肢骨骼骑行姿态
  const ridePos = await ev(async () => {
    const g = window.__xl, p = g.player;
    const eb = g.vehicles.spawn("ebike", p.pos.x, p.pos.z, 0);
    g.vehicles.enter(eb);
    p.firstPerson = false;
    p.syncModel({ y: 0.32, ride: true, back: 0.32 });
    p.rig.root.visible = true;
    await new Promise((r) => setTimeout(r, 900));
    return { x: eb.pos.x, y: eb.pos.y, z: eb.pos.z };
  });
  await setCam(ridePos.x + 2.4, ridePos.y + 1.55, ridePos.z + 2.2, ridePos.x, ridePos.y + 0.95, ridePos.z, 900);
  await cleanShot("model-player-riding");
  await ev(() => { const g = window.__xl; if (g.vehicles.current) g.vehicles.exit(); });
}

// 10. 6 款载具近景合拍 + 贴地/朝向校验
{
  const sp = await ev(() => window.__xl.world.city.spots.find((s) => s.key === "baicheng"));
  await visitAndSettle(sp.x, sp.z, "clear", 15.0);
  const vInfo = await ev(async () => {
    const g = window.__xl;
    const hit = g.world.snapRoad(g.player.pos.x, g.player.pos.z, "car", 300);
    const cx = hit ? hit.x : g.player.pos.x, cz = hit ? hit.z : g.player.pos.z;
    const cy = g.groundAt(cx, cz, 200);
    const items = [
      { key: "car", v: g.vehicles.spawn("car", cx - 7.0, cz, 0) },
      { key: "van", v: g.vehicles.spawn("van", cx - 2.6, cz, 0) },
      { key: "ebike_food", v: g.vehicles.spawn("ebike", cx + 1.4, cz, 0) },
      { key: "bicycle", v: g.vehicles.spawn("bicycle", cx + 3.8, cz, 0) },
      { key: "share_bike", v: g.vehicles.addShared("bicycle", cx + 5.8, cz, 0, "共享单车", 0x16b8a8) },
      { key: "share_ebike", v: g.vehicles.addShared("ebike", cx + 7.8, cz, 0, "共享电动车", 0xff7a1a) },
    ];
    for (const it of items) { it.v.pos.y = cy; g.vehicles.sync(it.v); }
    await new Promise((r) => setTimeout(r, 1500));
    const stats = {};
    for (const it of items) {
      it.v.mesh.updateMatrixWorld(true);
      let minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9, meshes = 0, hiddenBox = false;
      it.v.mesh.traverse((o) => {
        if (o.name === "DeliveryBox" && !o.visible) hiddenBox = true;
        if (!o.isMesh || !o.visible) return;
        let p = o.parent; while (p) { if (!p.visible) return; p = p.parent; }
        meshes++;
        o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox;
        if (!bb) return;
        const pts = [
          [bb.min.x, bb.min.y, bb.min.z], [bb.max.x, bb.max.y, bb.max.z],
          [bb.min.x, bb.max.y, bb.min.z], [bb.max.x, bb.min.y, bb.max.z],
        ];
        for (const pt of pts) {
          const m = o.matrixWorld.elements;
          const wy = m[1] * pt[0] + m[5] * pt[1] + m[9] * pt[2] + m[13];
          const wz = m[2] * pt[0] + m[6] * pt[1] + m[10] * pt[2] + m[14];
          if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
          if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
        }
      });
      stats[it.key] = {
        meshes, groundGap: +(minY - cy).toFixed(3), height: +(maxY - minY).toFixed(2),
        lengthZ: +(maxZ - minZ).toFixed(2), hiddenDeliveryBox: hiddenBox,
      };
    }
    return { cx, cy, cz, stats };
  });
  report.vehicles.road = vInfo.stats;
  console.log("Vehicle stats:", JSON.stringify(vInfo.stats, null, 2));
  await setCam(vInfo.cx + 2.0, vInfo.cy + 4.4, vInfo.cz + 13.5, vInfo.cx + 0.3, vInfo.cy + 1.0, vInfo.cz - 0.5, 900);
  await cleanShot("model-vehicles-front");
  await setCam(vInfo.cx - 4.0, vInfo.cy + 4.2, vInfo.cz - 12.5, vInfo.cx + 0.5, vInfo.cy + 1.0, vInfo.cz, 900);
  await cleanShot("model-vehicles-rear");
}

// 11. 共享停放点（InstancedMesh GLB 升级验证）
{
  const dock = await ev(() => {
    const g = window.__xl, s = g.world.city.landmarks.find((l) => l.key === "zengcuoan");
    return g.sys.sharing.nearest(s.x, s.z).dock;
  });
  await visitAndSettle(dock.x + 8, dock.z + 8, "clear", 15.2);
  await setCam(dock.x + Math.sin(dock.yaw + 0.85) * 9.5, dock.y + 3.2, dock.z + Math.cos(dock.yaw + 0.85) * 9.5, dock.x, dock.y + 0.9, dock.z, 900);
  await cleanShot("model-share-dock");
}

// 12. 鼓浪屿双层客运轮渡（ferry.glb）外景 + 航行中甲板视角
{
  const fInfo = await ev(async () => {
    const g = window.__xl, f = g.sys.ferry;
    g.debugCam = null;
    g.weather.setPreset("golden", false, true);
    g.weather.setHour(16.2);
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.exit(); }
    g.money = 300;
    const rg = f.routes.find((x) => x.r.official?.audience !== "resident") || f.routes[0];
    const res = f.buy(rg.r.id, 1, true);
    await new Promise((r) => setTimeout(r, 1800));
    // 向前推进一点让船驶出码头区域
    if (f.trip) f.trip.s = Math.min(f.trip.rg.len * 0.35, 350);
    await new Promise((r) => setTimeout(r, 400));
    const boat = f.trip ? f.trip.boat : f.amb[0].boat;
    const p = boat.position;
    return { res, hasTrip: !!f.trip, x: p.x, y: p.y, z: p.z, yaw: boat.rotation.y };
  });
  console.log("Ferry info:", JSON.stringify(fInfo));
  await sleep(800);
  const ang = fInfo.yaw + 0.65;
  await setCam(fInfo.x + Math.sin(ang) * 36, fInfo.y + 11, fInfo.z + Math.cos(ang) * 36, fInfo.x, fInfo.y + 4, fInfo.z, 900);
  await cleanShot("model-ferry-exterior");
  // 切换第一人称甲板视角（V 等效：director.fp = true）
  await ev(() => { window.__xl.debugCam = null; window.__xl.sys.director.fp = true; });
  await sleep(900);
  await cleanShot("model-ferry-deck");
  await ev(() => {
    const g = window.__xl, f = g.sys.ferry;
    if (f.trip) { f.trip = null; f.myBoat.visible = false; }
    g.sys.director.end();
  });
}

// 13. 翔安国际机场停机坪（airliner.glb）外景
{
  const ap = await ev(async () => {
    const g = window.__xl, a = g.sys.airport;
    a.setMode("operational", true);
    g.debugCam = null;
    g.weather.setPreset("clear", false, true);
    g.weather.setHour(10.5);
    a.parkHero(0);
    const p = a.hero.position;
    g.player.teleport(p.x - 90, p.z + 90);
    await new Promise((r) => setTimeout(r, 1200));
    return { x: p.x, y: p.y, z: p.z, yaw: a.hero.rotation.y };
  });
  console.log("Airliner info:", JSON.stringify(ap));
  await settle(1200);
  await setCam(ap.x + 36, ap.y + 13, ap.z + 34, ap.x, ap.y + 5.0, ap.z, 1000);
  await cleanShot("model-airliner");
  // 检查客舱视角（cabin visible + 机舱内部不穿帮）
  await ev(() => {
    const g = window.__xl, a = g.sys.airport;
    a.cabin.visible = true;
    a.syncHero(0, true);
    const m = a.hero.matrixWorld.elements;
    // 取客舱中心略靠后的视角看向机头方向（cabin 局部坐标）
    const wpt = (lx, ly, lz) => [m[0]*lx + m[4]*ly + m[8]*lz + m[12], m[1]*lx + m[5]*ly + m[9]*lz + m[13], m[2]*lx + m[6]*ly + m[10]*lz + m[14]];
    const e = wpt(0, 3.6, -4), l = wpt(0, 3.4, 8);
    g.debugCam = [e[0], e[1], e[2], l[0], l[1], l[2]];
  });
  await sleep(900);
  await cleanShot("model-airliner-cabin");

  // 14. 翔安国际机场 T1 闽南重檐大屋顶外景 + 室内大厅不穿帮校验
  const t1Cams = await ev(async () => {
    const g = window.__xl, a = g.sys.airport, f = a.frame;
    a.cabin.visible = false; a.hero.visible = false; a.refreshStands();
    g.weather.setPreset("golden", false, true);
    g.weather.setHour(16.6);
    const p0 = f.world(-40, 0);
    g.player.teleport(p0[0], p0[1], a.fy);
    await new Promise((r) => setTimeout(r, 1200));
    const wpt = (lx, ly, lz) => { const w = f.world(lx, lz); return [w[0], a.y0 + ly, w[1]]; };
    return {
      extEye: wpt(-120, 92, 270), extLook: wpt(250, 34, 0),
      hallEye: wpt(205, 8.5, -20), hallLook: wpt(245, 9.0, 95),
    };
  });
  await setCam(...t1Cams.extEye, ...t1Cams.extLook, 1100);
  await cleanShot("model-xiangan-t1");
  await setCam(...t1Cams.hallEye, ...t1Cams.hallLook, 900);
  await cleanShot("model-xiangan-t1-hall");
  await ev(() => { window.__xl.debugCam = null; });
}
}

// ================= 第五批（8 组枢纽与外区地标）真机验收 =================

// 15. 厦门北站（闽南双曲飞翼高铁主站房，白天 + 夜景）
{
  const h = byId.xiamen_north_station;
  await visitAndSettle(h.x - 55, h.z + 115, "clear", 14.8);
  await setCam(h.x - 85, h.baseY + 42, h.z + 125, h.x, h.baseY + 18, h.z, 1100);
  await cleanShot("model-xiamen-north-day");

  await ev(() => { window.__xl.weather.setPreset("twilight", false, true); window.__xl.weather.setHour(20.6); });
  await setCam(h.x - 85, h.baseY + 42, h.z + 125, h.x, h.baseY + 18, h.z, 1100);
  await cleanShot("model-xiamen-north-night");
}

// 16. 厦门火车站（白鹭展翅南站房与钟塔）
{
  const h = byId.xiamen_station;
  await visitAndSettle(h.x - 55, h.z + 88, "golden", 16.6);
  await setCam(h.x - 78, h.baseY + 34, h.z + 102, h.x, h.baseY + 15, h.z, 1100);
  await cleanShot("model-xiamen-station");
}

// 17. 海沧湾公园·海岸双帆广场（海沧区首座地标）
{
  const h = byId.haicang_bay_plaza;
  await visitAndSettle(h.x + 32, h.z + 28, "golden", 16.9);
  await setCam(h.x + 42, h.baseY + 17, h.z + 36, h.x, h.baseY + 11, h.z, 1100);
  await cleanShot("model-haicang-bay");
}

// 18. 同安梵天寺·千年古刹大雄宝殿与宋代婆罗门佛塔（同安区首座地标）
{
  const h = byId.tongan_fantian_temple;
  await visitAndSettle(h.x + 28, h.z + 52, "clear", 15.0);
  await setCam(h.x + 36, h.baseY + 24, h.z + 58, h.x + 4, h.baseY + 11, h.z, 1100);
  await cleanShot("model-fantian-temple");
}

// 19. 同安影视城·太和殿皇宫红墙金瓦建筑群
{
  const h = byId.tongan_film_city;
  await visitAndSettle(h.x + 22, h.z + 54, "golden", 16.5);
  await setCam(h.x + 34, h.baseY + 24, h.z + 58, h.x, h.baseY + 12, h.z, 1100);
  await cleanShot("model-tongan-film-city");
}

// 20. 东渡邮轮中心·厦鼓码头海浪候船大厅
{
  const h = byId.dongdu_ferry_terminal;
  await visitAndSettle(h.x - 42, h.z + 28, "golden", 16.8);
  await setCam(h.x - 48, h.baseY + 16, h.z + 34, h.x, h.baseY + 7.5, h.z, 1100);
  await cleanShot("model-dongdu-terminal");
}

// 21. 鼓浪屿三丘田码头·南洋红砖候船亭与海滨大钢琴雕塑
{
  const h = byId.sanqiutian_pier;
  await visitAndSettle(h.x + 24, h.z - 22, "clear", 15.2);
  await setCam(h.x + 24, h.baseY + 12.5, h.z - 26, h.x - 1, h.baseY + 5.5, h.z + 1, 1100);
  await cleanShot("model-sanqiutian-pier");
}

// 22. 翔安国际机场·95m“白鹭”空管塔台与 GTC 综合交通中心双曲飞翼大屋顶
{
  const atcCams = await ev(async () => {
    const g = window.__xl, a = g.sys.airport, f = a.frame;
    a.setMode("operational", true);
    g.debugCam = null;
    g.weather.setPreset("golden", false, true);
    g.weather.setHour(16.8);
    const p0 = f.world(-60, -140);
    g.player.teleport(p0[0], p0[1], a.fy);
    await new Promise((r) => setTimeout(r, 1500));
    const wpt = (lx, ly, lz) => { const w = f.world(lx, lz); return [w[0], a.y0 + ly, w[1]]; };
    return {
      atcEye: wpt(-120, 68, -230), atcLook: wpt(60, 56, -400),
      gtcEye: wpt(-230, 64, 155), gtcLook: wpt(-40, 22, -40),
    };
  });
  await settle(1000);
  await setCam(...atcCams.atcEye, ...atcCams.atcLook, 1100);
  await cleanShot("model-xiangan-atc");
  await setCam(...atcCams.gtcEye, ...atcCams.gtcLook, 1100);
  await cleanShot("model-xiangan-gtc");
  await ev(() => { window.__xl.debugCam = null; });
}

// ================= 第六批（4 组景区地标 + 4 套全城多职业 PBR 群演 NPC）真机验收 =================

// 23. 鼓浪屿菽庄花园·四十四桥与钢琴博物馆
{
  const h = byId.gulangyu_shuzhuang;
  await visitAndSettle(h.x - 16, h.z + 44, "golden", 17.0);
  await setCam(h.x - 28, h.baseY + 22, h.z + 52, h.x - 8, h.baseY + 5, h.z, 1100);
  await cleanShot("model-shuzhuang");
}

// 24. 集美园博苑·杏林阁宝塔
{
  const h = byId.jimei_yuanboyuan;
  await visitAndSettle(h.x + 48, h.z + 62, "golden", 16.7);
  await setCam(h.x + 58, h.baseY + 34, h.z + 72, h.x, h.baseY + 28, h.z, 1100);
  await cleanShot("model-yuanboyuan");
}

// 25. 环岛路椰风寨·海滨冲浪风帆广场
{
  const h = byId.huandao_yefengzhai;
  await visitAndSettle(h.x + 26, h.z + 26, "golden", 17.1);
  await setCam(h.x - 18, h.baseY + 11.5, h.z + 36, h.x, h.baseY + 5.5, h.z, 1100);
  await cleanShot("model-yefengzhai");
}

// 26. 五缘湾湿地公园·水上木栈道迷宫与黑天鹅观鸟亭
{
  const h = byId.wuyuan_wetland_maze;
  await visitAndSettle(h.x + 36, h.z + 36, "clear", 15.0);
  await setCam(h.x + 44, h.baseY + 24, h.z + 44, h.x, h.baseY + 4.5, h.z, 1100);
  await cleanShot("model-wuyuan-wetland");
}

// 27. 4 套全城多职业 PBR 群演 NPC（滨海游客 / 地铁上班族 / 外卖骑手 / 机场工作人员）近景队列特写
{
  const sp = await ev(() => window.__xl.world.city.spots.find((s) => s.key === "baicheng"));
  await visitAndSettle(sp.x, sp.z, "clear", 14.8);
  const npcCam = await ev(async () => {
    const g = window.__xl, c = g.sys.crowd;
    const hit = g.world.snapRoad(g.player.pos.x, g.player.pos.z, "car", 300);
    const cx = hit ? hit.x : g.player.pos.x, cz = hit ? hit.z : g.player.pos.z;
    const cy = g.groundAt(cx, cz, 200);
    // 在路边空旷处临时注册 4 个定点展示群演，确保 4 套职业模型同框清晰可见
    const kinds = ["tourist", "commuter", "rider", "staff"];
    kinds.forEach((kind, k) => {
      const z = c.addZone({ x: cx - 2.4 + k * 1.6, z: cz, r: 0.05, n: 1, kind, y: cy });
      z.pts = [[0, 0, 0, 0]];
    });
    g.player.hidden = true;
    await new Promise((r) => setTimeout(r, 1200));
    return { cx, cy, cz, count: c.count, mix: c.mix };
  });
  report.vehicles.npcs = npcCam;
  console.log("NPC lineup info:", JSON.stringify(npcCam));
  await setCam(npcCam.cx + 0.3, npcCam.cy + 1.45, npcCam.cz + 5.2, npcCam.cx, npcCam.cy + 0.95, npcCam.cz, 1000);
  await cleanShot("model-npcs-lineup");
  await ev(() => { window.__xl.player.hidden = false; window.__xl.debugCam = null; });
}

for (const l of logs) {
  if (l.startsWith("[error]") || l.startsWith("[pageerror]")) report.errors.push(l);
  else report.warnings.push(l);
}
if (report.heroes.length < 31 || report.errors.length > 0) report.ok = false;

fs.writeFileSync(path.resolve("../docs/models-report.json"), JSON.stringify(report, null, 2));
console.log("Summary:", JSON.stringify({ ok: report.ok, heroes: report.heroes.length, shots: report.shots.length, errors: report.errors, warningsCount: report.warnings.length }));
await t.browser.close();
process.exit(report.ok ? 0 : 1);
