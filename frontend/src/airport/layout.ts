// 翔安机场场景搭建（游戏模拟布局）。跑道位置取自 OSM 在建跑道；航站楼、GTC、连廊、值机岛、安检、
// 候机指廊、行李提取、分拣区、货运区等均为概念化模块，按常规民航旅客流程组织，并非真实建筑平面。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { Batch, DynLabel, Frame, MAT } from "../game/kit";
import { label } from "../characters/models";
import { cloneGlb } from "../city/assets";

export const AL = {
  FY: 0.2, // 室内地面相对场坪高度
  gtc: { x0: -130, x1: 10, z0: -80, z1: 80, h: 20 }, walk: { x0: 10, x1: 190, z0: -12, z1: 12 },
  land: { x0: 190, x1: 268, z0: -300, z1: 300, h: 30 }, air: { x0: 272, x1: 330, z0: -58, z1: 300 },
  arr1: { x0: 272, x1: 330, z0: -110, z1: -62 }, arr2: { x0: 272, x1: 330, z0: -300, z1: -112 },
  pier: { x0: 330, x1: 650, z0: -20, z1: 20, h: 11 }, gates: [380, 440, 500, 560, 620], standZ: 80, bridgeZ: 70, cabinY: 3.0,
  runwayS: { z: 1119, x0: -2317, x1: 1207 }, runwayN: { z: -1139, x0: -1899, x1: 1904 },
  checkin: { x: 234, z: 34 }, kiosk: { x: 203, z: 24 }, bagDrop: { x: 256, z: 34 }, security: { x: 265, z: 0 }, gtcKiosk: { x: -20, z: 30 }, transport: { x: -108, z: 0 },
  arrDoor: { x: 300, z: -56 }, immigration: { x: 300, z: -104 }, carousel: { x: 300, z: -160 }, customs: { x: 276, z: -250 }, cargo: { x: -520, z: 760 },
};
export const bridgeY = (lz: number) => { const a = Math.abs(lz); return AL.FY + Math.max(0, Math.min(1, (a - 20) / 28)) * (AL.cabinY - AL.FY); };

export interface AirportScene { root: THREE.Group; fids: { land: DynLabel; air: DynLabel; arr: DynLabel; gtc: DynLabel; gate: DynLabel[]; belt: DynLabel }; gy: (lx: number, lz: number) => number }

export function buildAirport(g: Game, f: Frame, y0: number): AirportScene {
  const S = new Batch(), G = new Batch(), GL = new Batch(), root = new THREE.Group(); f.place(root, y0);
  const gy = (lx: number, lz: number) => { const w = f.world(lx, lz); return g.world.heightAt(w[0], w[1]) - y0; };
  const sign = (text: string, w: number, h: number, x: number, y: number, z: number, ry = 0, opts: any = {}) => { const m = label(text, w, h, opts); m.position.set(x, y, z); m.rotation.y = ry; root.add(m); if (opts.both) { const b = m.clone(); b.rotation.y = ry + Math.PI; root.add(b); } return m; };
  const dyn = (w: number, h: number, x: number, y: number, z: number, ry: number, px = 1024) => { const d = new DynLabel(w, h, px, "#03101c", "#ffd98a"); d.mesh.position.set(x, y, z); d.mesh.rotation.y = ry; root.add(d.mesh); return d; };
  const ramp = (color: number, w: number, h: number, x: number, za: number, zb: number, ya: number, yb: number) => { const len = Math.hypot(zb - za, yb - ya), geo = new THREE.BoxGeometry(w, h, len); geo.rotateX(-Math.atan2(yb - ya, zb - za)); S.geo(geo, color, x, (ya + yb) / 2, (za + zb) / 2); };
  const W = 0xe6e9ec, FL = 0xd4d8dd, DK = 0x2c3138, BLUE = 0x2a5f9e, NAVY = 0x15324f, HALF = Math.PI / 2, A = AL;

  // ---- GTC 综合交通中心
  { const r = A.gtc, cx = (r.x0 + r.x1) / 2, w = r.x1 - r.x0, d = r.z1 - r.z0;
    S.box(FL, w, 0.2, d, cx, 0.1, 0).box(0xf3f5f7, w + 16, 1, d + 16, cx, r.h + 0.5, 0).box(0x1d6fb8, w + 16.4, 1.6, d + 16.4, cx, r.h - 1, 0);
    for (let x = r.x0 + 10; x <= r.x1 - 10; x += 30) for (const z of [-55, 0, 55]) S.cyl(W, 0.8, r.h, x, r.h / 2, z, 10);
    GL.box(0, 0.3, r.h - 2, d, r.x0, r.h / 2 - 1, 0).box(0, w, r.h - 2, 0.3, cx, r.h / 2 - 1, r.z0).box(0, w, r.h - 2, 0.3, cx, r.h / 2 - 1, r.z1).box(0, 0.3, r.h - 8, d, r.x1, r.h / 2 + 3, 0);
    S.box(NAVY, 10, 1.1, 4, -60, 0.75, 0); sign("问讯 Information", 8, 1, -60, 3.2, 0, -HALF, { bg: "#15324f", both: true });
    for (let k = 0; k < 5; k++) { S.box(0x1b74c9, 0.7, 1.5, 0.5, A.gtcKiosk.x + k * 1.6 - 3.2, 0.95, A.gtcKiosk.z); G.box(0xbfe3ff, 0.5, 0.4, 0.05, A.gtcKiosk.x + k * 1.6 - 3.2, 1.35, A.gtcKiosk.z - 0.28); }
    sign("GTC 值机服务 · 自助值机", 9, 1.1, A.gtcKiosk.x, 3.3, A.gtcKiosk.z + 0.5, Math.PI, { bg: "#1b74c9", sub: "City Check-in（模拟）" });
    sign("综合交通中心 GTC", 60, 7, r.x0 - 8.4, r.h - 5, 0, -HALF, { bg: "#0d2238", sub: "Ground Transportation Centre · 游戏模拟布局" });
    sign("→ T1 航站楼 Terminal 1", 14, 1.6, r.x1 - 0.5, 5.2, 0, -HALF, { bg: "#143a5c", sub: "步行连廊 180 m" });
    sign("地铁 Metro 3 / 4 号线", 10, 1.3, -9, 7.4, -30, 0, { bg: "#0c89de", sub: "机场延伸段 · 未来运营模拟", both: true });
    S.box(NAVY, 3, 1.2, 6, A.transport.x, 0.8, A.transport.z); sign("地面交通服务台", 8, 1.1, A.transport.x + 1.6, 3.4, 0, HALF, { bg: "#15324f", sub: "BRT · 公交 · 出租车 · 网约车 · 城际/旅游巴士" });
    for (let z = -50; z <= 50; z += 25) for (const x of [-95, -40]) S.box(0x35506e, 8, 0.5, 0.7, x, 0.45, z + 10);
    // 西侧公交站台、南侧出租车、北侧网约车
    S.box(0x3a3e44, 56, 0.06, 190, -162, 0.03, 0).box(0x3a3e44, 150, 0.06, 26, -60, 0.03, -100).box(0x3a3e44, 150, 0.06, 26, -60, 0.03, 100).box(0xf3f5f7, 12, 0.3, 170, -140, 5.2, 0);
    const bays: [string, number, number, string][] = [["BRT 快速公交", 0xc0392b, -62, "#c0392b"], ["常规公交", 0x2e8b57, -30, "#2e8b57"], ["城际巴士", 0xf4f6f8, 20, "#34495e"], ["旅游巴士", 0xe67e22, 54, "#e67e22"]];
    for (const [name, col, z, bg] of bays) { for (let k = 0; k < 2; k++) { S.box(col, 2.6, 2.9, 11.5, -156 - k * 5, 1.75, z).box(0x1a2530, 2.64, 1.0, 10, -156 - k * 5, 2.4, z); } sign(name, 7, 1.2, -140, 4.2, z, -HALF, { bg, both: true }); }
    for (let k = 0; k < 7; k++) { S.box(0x19b5c8, 1.8, 0.7, 4.3, -110 + k * 6.5, 0.7, -100, HALF).box(0x10202b, 1.6, 0.5, 2.1, -110 + k * 6.5, 1.25, -100, HALF); S.box([0xf2f2f2, 0x24262b, 0x8d949c, 0xb3261e][k % 4], 1.8, 0.7, 4.3, -110 + k * 7.5, 0.7, 100, HALF).box(0x10202b, 1.6, 0.5, 2.1, -110 + k * 7.5, 1.25, 100, HALF); }
    sign("出租车 Taxi", 8, 1.3, -60, 4.4, -88, 0, { bg: "#0e7c86", both: true }); sign("网约车上客区 Ride-hailing", 11, 1.3, -60, 4.4, 88, 0, { bg: "#6c3fb5", both: true });
  }
  // ---- 步行连廊
  { const r = A.walk; S.box(0xcfd4da, 180, 0.2, 24, 100, 0.1, 0).box(0xf3f5f7, 180, 0.4, 28, 100, 6.4, 0); for (let x = 20; x < 190; x += 20) for (const z of [-12, 12]) S.cyl(W, 0.35, 6.2, x, 3.1, z, 8);
    for (let k = -5; k <= 5; k++) S.box(0xffffff, 12, 0.03, 1.1, 165, 0.22, k * 2.1); G.box(0xfff2d0, 170, 0.1, 0.5, 100, 6.1, 0); void r; }
  // ---- T1 航站楼主楼
  { const r = A.land, x1 = A.air.x1, cx = (r.x0 + x1) / 2, w = x1 - r.x0, d = 600;
    S.box(0xe4e7ea, w, 0.2, d, cx, 0.1, 0).box(0xf6f7f8, w + 40, 1.4, d + 30, cx - 6, r.h + 0.7, 0).box(0xeceff1, 70, 5, d + 50, cx, r.h + 3.5, 0).box(0x1d6fb8, w + 40.4, 0.8, d + 30.4, cx - 6, r.h - 0.4, 0);
    for (let z = -270; z <= 270; z += 60) { S.cyl(W, 1.1, r.h, 229, r.h / 2, z, 10, 0.7).cyl(W, 1.0, r.h, 301, r.h / 2, z + 30, 10, 0.7); }
    GL.box(0, 0.4, r.h - 1, 288, r.x0, r.h / 2, -156).box(0, 0.4, r.h - 1, 288, r.x0, r.h / 2, 156).box(0, 0.4, r.h - 7, 24, r.x0, r.h / 2 + 3, 0).box(0, 0.4, r.h - 1, 280, x1, r.h / 2, -160).box(0, 0.4, r.h - 1, 280, x1, r.h / 2, 160).box(0, w, r.h - 1, 0.4, cx, r.h / 2, -300).box(0, w, r.h - 1, 0.4, cx, r.h / 2, 300);
    S.box(0xdfe3e7, 4, 10, 42, 270, 5, -279).box(0xdfe3e7, 4, 10, 212, 270, 5, -136).box(0xdfe3e7, 4, 10, 270, 270, 5, 165).box(0xdfe3e7, 4, 4, 60, 270, 8, 0).box(0xdfe3e7, 58, 10, 4, 301, 5, -60).box(0xdfe3e7, 58, 5, 2, 301, 2.5, -111);
    sign("厦门翔安国际机场 T1", 148, 11.5, r.x0 - 36, r.h + 5.5, 0, -HALF, { bg: "#0d2238", sub: "XIAMEN XIANG'AN INTERNATIONAL AIRPORT · 游戏模拟布局" });
    cloneGlb("/models/landmarks/xiangan_t1_roof.glb").then((roof) => {
      if (!roof) return;
      roof.position.set(260, A.land.h, 0);
      root.add(roof);
    });
    sign("出发 Departures", 16, 2, 196, 8, 60, -HALF, { bg: "#143a5c", sub: "值机岛 A–D →" }); sign("到达 Arrivals", 16, 2, 196, 8, -60, -HALF, { bg: "#1f8a4c", sub: "← 到达大厅 / 接机" });
    // 值机岛 A–D
    ["A", "B", "C", "D"].forEach((n, k) => { const zc = 40 + k * 60; S.box(BLUE, 44, 1.1, 1.2, 234, 0.75, zc - 3).box(BLUE, 44, 1.1, 1.2, 234, 0.75, zc + 3).box(DK, 46, 0.5, 1.6, 234, 0.45, zc).box(NAVY, 46, 1.2, 0.4, 234, 4.6, zc);
      for (let x = 214; x <= 254; x += 5) { G.box(0xbfe3ff, 1.6, 0.5, 0.06, x, 4.6, zc - 0.25).box(0xbfe3ff, 1.6, 0.5, 0.06, x, 4.6, zc + 0.25); }
      sign(`${n} 值机岛`, 8, 1.6, 211.6, 4.6, zc, -HALF, { bg: "#143a5c", sub: k === 0 ? "人工值机 · 行李托运" : k === 3 ? "国际及地区出发" : "国内出发" }); });
    for (let k = 0; k < 6; k++) { S.box(0x1b74c9, 0.7, 1.5, 0.5, A.kiosk.x, 0.95, A.kiosk.z - 5 + k * 2, HALF); G.box(0xbfe3ff, 0.05, 0.4, 0.5, A.kiosk.x - 0.28, 1.35, A.kiosk.z - 5 + k * 2); }
    sign("自助值机 Self Check-in", 9, 1.1, A.kiosk.x, 3.3, A.kiosk.z, -HALF, { bg: "#1b74c9" }); sign("自助行李托运 Bag Drop", 7, 1, A.bagDrop.x, 3.2, A.bagDrop.z - 4.6, 0, { bg: "#1b74c9" });
    // 安检
    for (let z = -24; z <= 24; z += 8) { S.box(0x4a5058, 7, 1.5, 2.0, 266, 0.95, z + 2).box(0x8b9199, 0.3, 2.3, 0.3, 262.5, 1.35, z - 1.2).box(0x8b9199, 0.3, 2.3, 0.3, 262.5, 1.35, z - 2.6).box(0x8b9199, 0.3, 0.3, 1.7, 262.5, 2.5, z - 1.9); G.box(0x3dff8a, 0.32, 0.3, 0.3, 262.4, 2.5, z - 1.9); }
    sign("安全检查 Security Check", 26, 2.4, 267.9, 8, 0, -HALF, { bg: "#143a5c", sub: "请出示登机牌与有效证件" });
    // 候机区：商店、座椅
    const shops: [string, string, string][] = [["闽南伴手礼", "#b5651d", "馅饼 · 鱼干 · 花生酥"], ["厦门茶叶", "#2e7d5b", "铁观音 · 大红袍"], ["海岸咖啡", "#6f4e37", "Coffee & Bakery"], ["沙茶面 · 闽南小吃", "#c0392b", "Noodles"], ["书店 · 文创", "#34495e", "Books"]];
    shops.forEach(([n, bg, sub], k) => { const zc = 80 + k * 44; S.box(new THREE.Color(bg).getHex(), 5, 4.2, 38, 275, 2.3, zc).box(0xf5efe2, 0.3, 2.4, 34, 277.6, 1.4, zc); G.box(0xfff2d0, 0.1, 0.4, 34, 277.8, 3.1, zc); sign(n, 12, 1.4, 277.9, 4.1, zc, HALF, { bg, sub }); });
    for (let x = 290; x <= 318; x += 7) for (let z = 50; z <= 270; z += 30) S.box(0x35506e, 0.7, 0.5, 14, x, 0.45, z).box(0x2a3f57, 0.15, 0.6, 14, x - 0.3, 0.95, z);
    sign("候机区 Departure Lounge", 12, 1.4, 310, 7, 44, Math.PI, { bg: "#143a5c", sub: "登机口 1–10 →" });
    // 到达：到达通道、边检、行李提取、海关
    for (let k = 0; k < 6; k++) S.box(0x1d3557, 3, 1.3, 2.2, 279 + k * 9, 0.85, -107);
    sign("边防检查 Immigration", 18, 1.6, 301, 5.6, -109.8, 0, { bg: "#1d3557", sub: "国际及地区到达旅客 · 国内到达直接通行" }); sign("到达通道 Arrivals →", 12, 1.4, 301, 5.6, -57.8, 0, { bg: "#1f8a4c", sub: "仅限到达旅客" });
    for (const zc of [-160, -225]) { S.box(0x3a3f46, 32, 0.6, 9, 300, 0.5, zc).box(0x8b9199, 27, 1.1, 4, 300, 0.85, zc); }
    sign("行李提取 Baggage Claim", 16, 1.6, 301, 6, -113.2, Math.PI, { bg: "#143a5c" }); sign("海关 Customs", 12, 1.6, 272.2, 5.6, -250, HALF, { bg: "#7a1f1f", sub: "无申报通道 Nothing to Declare（适用时查验）" });
    for (let z = -290; z <= -80; z += 14) S.box(0x9aa3ad, 0.12, 1.0, 10, 252, 0.7, z); sign("接机区 Meeting Point", 12, 1.4, 240, 5, -250, HALF, { bg: "#1f8a4c" });
    sign("← GTC 综合交通中心", 16, 2, 262, 7.5, -150, -HALF, { bg: "#0d2238", sub: "地铁 3/4 号线 · BRT · 公交 · 出租车 · 网约车 · 巴士" });
    // 车道边
    S.box(0xf3f5f7, 16, 0.4, 600, 181, 7.2, 0); for (let z = -280; z <= 280; z += 40) S.cyl(W, 0.4, 7, 174, 3.5, z, 8);
    for (let z = -270; z <= 270; z += 18) { if (Math.abs(z) < 26) continue; const c = [0xf2f2f2, 0x19b5c8, 0x24262b, 0x8d949c, 0xb3261e, 0x1f4e9c][Math.abs(z / 18 | 0) % 6]; S.box(c, 1.8, 0.7, 4.3, 177, 0.7, z).box(0x10202b, 1.6, 0.5, 2.1, 177, 1.25, z - 0.2); }
    sign("出发车道边 · 私家车 / 出租车落客", 22, 1.5, 181, 6.2, 120, -HALF, { bg: "#34495e", both: true }); sign("到达车道边 · 接客", 16, 1.5, 181, 6.2, -160, -HALF, { bg: "#34495e", both: true });
    // 两翼指廊（外观）
    for (const s of [-1, 1]) { S.box(0xe4e7ea, 240, 0.2, 30, 450, 0.1, s * 285).box(0xf3f5f7, 244, 0.8, 34, 450, 11.4, s * 285); GL.box(0, 240, 10, 0.3, 450, 5.6, s * 300).box(0, 240, 10, 0.3, 450, 5.6, s * 270); }
  }
  // ---- 中央指廊、登机口与廊桥
  const gate: DynLabel[] = [];
  { const r = A.pier, cx = (r.x0 + r.x1) / 2, w = r.x1 - r.x0;
    S.box(0xe4e7ea, w, 0.2, 40, cx, 0.1, 0).box(0xf3f5f7, w + 4, 0.8, 46, cx, r.h + 0.4, 0).box(0x4a4f57, 220, 0.12, 2.4, 480, 0.26, -6).box(0xdfe3e7, 0.6, r.h, 40, r.x1, r.h / 2, 0);
    GL.box(0, w, r.h - 1.2, 0.3, cx, r.h / 2 + 0.6, -20).box(0, w, r.h - 1.2, 0.3, cx, r.h / 2 + 0.6, 20); S.box(0xc9ced6, w, 1.1, 0.4, cx, 0.75, -20).box(0xc9ced6, w, 1.1, 0.4, cx, 0.75, 20);
    A.gates.forEach((gx, k) => { for (const s of [1, -1]) { const no = s > 0 ? k + 1 : k + 6, bx = gx + 3.7;
        S.box(BLUE, 3.2, 1.1, 1, gx - 3, 0.75, s * 16.5).box(0x35506e, 12, 0.5, 0.7, gx - 16, 0.45, s * 14).box(0x35506e, 12, 0.5, 0.7, gx - 16, 0.45, s * 10);
        ramp(0x8f979f, 3.4, 0.25, bx, s * 20, s * 48, A.FY - 0.12, A.cabinY - 0.12); S.box(0x8f979f, 3.4, 0.25, 22.4, bx, A.cabinY - 0.12, s * 59);
        for (const sx of [-1.7, 1.7]) { ramp(0xd6dbe0, 0.15, 2.5, bx + sx, s * 20, s * 48, A.FY + 1.2, A.cabinY + 1.2); S.box(0xd6dbe0, 0.15, 2.5, 22.4, bx + sx, A.cabinY + 1.2, s * 59); }
        ramp(0xe9ecef, 3.6, 0.15, bx, s * 20, s * 48, A.FY + 2.5, A.cabinY + 2.5); S.box(0xe9ecef, 3.6, 0.15, 22.4, bx, A.cabinY + 2.5, s * 59).cyl(0x7f8891, 0.5, A.cabinY, bx, A.cabinY / 2 - 0.2, s * 62, 8);
        S.box(0xe8c21a, 0.4, 0.04, 80, gx, gy(gx, s * 95) + 0.05, s * 100);
        if (s > 0) { const d = dyn(5.2, 1.7, bx, 4.4, 19.6, Math.PI, 512); gate.push(d); } else sign(`登机口 ${no}`, 5, 1.4, bx, 4.4, -19.6, 0, { bg: "#143a5c", sub: `Gate ${no}` }); } });
    sign("登机口 Gates 1–10", 10, 1.4, 331, 7.5, 0, -HALF, { bg: "#143a5c" });
  }
  // ---- 行李分拣区（模拟布局）
  { S.box(0xcfd4da, 40, 0.2, 125, 356, 0.1, -187).box(0xe9ecef, 44, 0.6, 129, 356, 8.3, -187); for (const x of [338, 374]) for (let z = -245; z <= -130; z += 23) S.cyl(0x9aa3ad, 0.45, 8, x, 4, z, 8);
    for (const x of [344, 352, 360, 368]) S.box(0x2f3338, 1.4, 0.7, 112, x, 0.75, -187); S.box(0x2f3338, 30, 0.7, 1.4, 356, 0.75, -243).box(0x2f3338, 30, 0.7, 1.4, 356, 0.75, -131);
    sign("行李分拣区（模拟布局）", 30, 3, 378.2, 5.6, -187, HALF, { bg: "#394452", sub: "Baggage Sorting · 出发行李由值机岛传送带汇入" });
    for (let k = 0; k < 3; k++) { S.box(0xf2c230, 1.6, 1.3, 2.6, 384, 0.8, -150 - k * 4); S.box(0x6b737c, 1.6, 1.0, 3, 384, 0.7, -164 - k * 4.2); } }
  // ---- 货运区（模拟布局）
  { const c = A.cargo; for (const [dx, dz] of [[-120, -110], [-120, 60], [70, -110]]) { const yb = gy(c.x + dx, c.z + dz); S.box(0xbfc7cf, 110, 14, 70, c.x + dx, yb + 7, c.z + dz).box(0x1f4e79, 110.4, 2, 70.4, c.x + dx, yb + 12.5, c.z + dz); for (let k = -4; k <= 4; k++) S.box(0x3a4048, 6, 5, 0.3, c.x + dx + k * 11, yb + 2.6, c.z + dz + 35.2); }
    const yc = gy(c.x, c.z); for (let k = 0; k < 4; k++) S.box(0xf4f6f8, 2.5, 3, 9, c.x + 40 + k * 6, yc + 1.8, c.z + 60).box(0x1f4e79, 2.5, 2.2, 2.2, c.x + 40 + k * 6, yc + 1.4, c.z + 66);
    sign("机场货运区（模拟布局）", 40, 4.5, c.x - 120, gy(c.x - 120, c.z - 110) + 17, c.z - 74.6, 0, { bg: "#1f4e79", sub: "Air Cargo · 规划年货邮吞吐量 75 万吨（公开规划参数）", both: true }); }
  // ---- 塔台、跑道标志与助航灯
  { const ty = gy(60, -400);
    cloneGlb("/models/landmarks/xiangan_atc_gtc.glb").then((pack) => {
      if (!pack) return;
      const atc = pack.getObjectByName("ATC_Tower");
      const gtcRoof = pack.getObjectByName("GTC_Roof");
      if (atc) atc.position.set(60, ty, -400);
      if (gtcRoof) gtcRoof.position.set(-60, A.gtc.h, 0);
      root.add(pack);
    });
    for (const rw of [A.runwayS, A.runwayN]) { for (let x = rw.x0 + 30; x < rw.x1; x += 60) { const y = gy(x, rw.z); S.box(0xf2f2f2, 30, 0.04, 0.9, x, y + 0.07, rw.z); G.box(0xfff6d8, 0.5, 0.25, 0.5, x, y + 0.2, rw.z - 30).box(0xfff6d8, 0.5, 0.25, 0.5, x, y + 0.2, rw.z + 30); }
      for (const [x, col] of [[rw.x0 + 6, 0x30ff70], [rw.x1 - 6, 0xff3030]] as [number, number][]) for (let k = -5; k <= 5; k++) { const y = gy(x, rw.z); G.box(col, 0.6, 0.3, 0.6, x, y + 0.22, rw.z + k * 5.5); S.box(0xf2f2f2, 30, 0.04, 1.8, x + (x < 0 ? 30 : -30), y + 0.07, rw.z + k * 4.6); } }
    for (let z = 150; z <= 1080; z += 40) G.box(0x3da8ff, 0.4, 0.25, 0.4, 700 - 12, gy(700, z) + 0.2, z).box(0x3da8ff, 0.4, 0.25, 0.4, 700 + 12, gy(700, z) + 0.2, z);
    for (let x = 380; x <= 700; x += 40) G.box(0x30ff70, 0.4, 0.2, 0.4, x, gy(x, 150) + 0.15, 150); }
  // ---- 航显
  const fids = { land: dyn(22, 9, 214, 8, 0, -HALF), air: dyn(16, 6.5, 296, 6.2, 14, -HALF), arr: dyn(14, 5, 252, 6, -200, HALF), gtc: dyn(14, 6, -128.8, 7, 0, HALF), gate, belt: dyn(8, 2.2, 300, 3.6, -160, 0, 512) };
  root.add(S.mesh(MAT.solid()), G.mesh(MAT.glow()), GL.mesh(MAT.glass()));
  return { root, fids, gy };
}
