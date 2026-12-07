// 阶段一至阶段四综合功能与画面自动化验收脚本
import { spawn } from "node:child_process";
import { launch } from "./harness.mjs";

async function waitServer(url, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

let server = null;
const up = await waitServer("http://127.0.0.1:5173/", 1500);
if (!up) {
  server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "5173", "--strictPort"], {
    cwd: process.cwd(), shell: true, stdio: "ignore",
  });
  if (!(await waitServer("http://127.0.0.1:5173/", 25000))) {
    throw new Error("Vite preview server did not start on :5173");
  }
}

const { browser, ev, shot, sleep, settle, logs } = await launch({ width: 1600, height: 900, quality: "high" });
const results = {};

try {
  // 1) 进入游戏 + 阶段一：黄金时刻双级联 CSM + GTAO + 调色 + 精细树冠 + 阶段二全城建筑
  await ev(() => {
    const g = window.__xl;
    g.start("new");
    g.weather.setPreset("golden", true, true);
    g.showPerf = true;
  });
  await settle(2200);
  results.p1_golden = await ev(() => window.__xl.snapshot());
  await shot("p1_p4_01_golden_csm_gtao");

  // 2) 阶段一 + 阶段二：暴雨夜景湿路面霓虹反射 + 建筑 3D Ray-Box 室内视差（世茂双子塔/思明老城视角）
  await ev(() => {
    const g = window.__xl;
    g.weather.setPreset("rainstorm", false, true);
    g.weather.setHour(21.2);
    g.teleport(-1820, 8860);
    g.debugCam = [-1820, 26, 8860, -1650, 42, 9050];
  });
  await settle(2200);
  results.p2_night_wet = await ev(() => window.__xl.snapshot());
  await shot("p1_p4_02_night_wet_parallax");

  // 3) 阶段二：中山路南洋骑楼 + 全城建筑填充 + 集美嘉庚翠绿瓦屋顶验证
  await ev(() => {
    const g = window.__xl;
    g.weather.setPreset("clear", false, true);
    g.weather.setHour(15.2);
    g.teleport(-2460, 7120);
    g.debugCam = [-2460, 48, 7180, -2420, 12, 6960];
  });
  await settle(2200);
  results.p2_nanyang = await ev(() => window.__xl.snapshot());
  await shot("p1_p4_03_nanyang_buildings");

  // 4) 阶段三：GTA 沙盒面板 + 5 星通缉警车追逐 + GT-X 超级跑车漂移演示
  await ev(() => {
    const g = window.__xl;
    g.debugCam = null;
    g.weather.setPreset("golden", true, true);
    g.sys.gta.toggleMode(true);
    g.sys.gta.spawnAndDrive("sports", 0xe62b22);
    g.sys.gta.addWanted(3, "环岛路高速狂飙");
  });
  await settle(1600);
  // 模拟加速行驶与警车逼近
  await ev(() => {
    const g = window.__xl;
    const v = g.vehicles.current;
    if (v) { v.speed = 38; v.drifting = true; v.suspRoll = 0.06; g.vehicles.sync(v); }
  });
  await sleep(900);
  results.p3_gta_pursuit = await ev(() => window.__xl.snapshot());
  await shot("p1_p4_04_gta_sports_wanted");

  // 打开 GTA 面板验证 UI
  await ev(() => { window.__xl.togglePanel("gta"); });
  await sleep(500);
  await shot("p1_p4_05_gta_panel");

  // 5) 阶段三：可无缝步入 4S 豪车展厅 & 厦鼓海域高速快艇 & H-135 直升机
  await ev(() => {
    const g = window.__xl;
    g.sys.gta.clearWanted(true);
    g.sys.gta.teleportToInterior("dealership");
  });
  await settle(1800);
  await shot("p1_p4_06_interior_4s");

  // 验证快艇、直升机、跳伞、环岛飙车任务链路
  results.p3_vehicles_check = await ev(() => {
    const g = window.__xl;
    g.sys.gta.startMission("boat_race");
    const boatOk = g.vehicles.current?.kind === "boat";
    g.sys.gta.startMission("heli_tour");
    const heliOk = g.vehicles.current?.kind === "heli";
    if (g.vehicles.current) g.vehicles.current.pos.y = 180;
    g.vehicles.bailoutParachute();
    const chuteOk = g.vehicles.parachuteActive === true;
    g.vehicles.stopParachute();
    g.sys.gta.stopMission(true);
    return { boatOk, heliOk, chuteOk };
  });

  // 6) 阶段四：高空 2,200 m 俯瞰全景 + 全市单 DrawCall 远景天际线 HLOD + DrawCall 预算检查
  await ev(() => {
    const g = window.__xl;
    g.weather.setPreset("clear", false, true);
    g.weather.setHour(16.8);
    g.debugCam = [-1400, 1850, 11800, 800, 40, 2200];
  });
  await settle(2500);
  results.p4_skyline_hlod = await ev(() => window.__xl.snapshot());
  await shot("p1_p4_07_highalt_hlod_skyline");

  console.log("VERIFICATION_RESULTS=" + JSON.stringify(results, null, 2));
  const errs = logs.filter((l) => l.startsWith("[error]") || l.startsWith("[pageerror]") || /webgl|shader|gl_/i.test(l));
  console.log("CONSOLE_LOGS_COUNT=" + logs.length + " CRITICAL_ERRORS=" + errs.length);
  if (logs.length) console.log(logs.join("\n"));
  if (errs.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  if (server) server.kill();
}
