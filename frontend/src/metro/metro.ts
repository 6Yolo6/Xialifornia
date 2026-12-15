// 厦门地铁：线路几何（OSM route 关系）、地面出入口、可进入的站厅/站台（概念化同层布局）、
// 刷卡进出站、候车、乘车（车厢/外部视角）、到站播报、换乘与路径规划。
// 运营状态以 OSM 2026-11-24 数据为准；机场延伸段仅在“机场正式投运模拟”情景启用。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { CONFIG } from "../game/config";
import { store } from "../game/store";
import { cut, DynLabel, Frame, rectFloor, RectFloor, Ride, rnd, say } from "../game/kit";
import { bakeStaticGroup, box, cyl, label, M, makePerson, makeTrainCar, poseSit } from "../characters/models";
import { cloneGlb } from "../city/assets";

export interface St { name: string; x: number; z: number; s: number; y: number; open: boolean; sim: boolean }
export interface LineGeom { ref: string; name: string; colour: string; pts: number[][]; cum: Float32Array; ys: Float32Array; flag: Uint8Array; stations: St[]; length: number; extended: boolean }
export interface Leg { line: string; from: string; to: string; dir: 1 | -1; stops: number; towards: string }
const CAR = 19.6, HALL = { z0: -62, z1: 62, edge: 1.85, gate: 9.6, back: 21 };

export class Metro {
  name = "metro"; private base: LineGeom[] = []; private ext: LineGeom[] = [];
  state: "none" | "hall" | "riding" = "none"; station: St | null = null; line: LineGeom | null = null; paid = false; origin: string | null = null; rideKm = 0;
  itinerary: Leg[] = []; legIdx = 0; onArrive: ((station: string) => void) | null = null;
  plat = { phase: "wait" as "wait" | "arrive" | "dwell" | "depart", t: 12, dir: 1 as 1 | -1 };
  ride: { L: LineGeom; dir: 1 | -1; i: number; s: number; v: number; dwell: number; told: boolean; cam: Ride } | null = null;
  private hall = new THREE.Group(); private frame = new Frame(0, 0, 0); private floor!: RectFloor; private stripe = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private nameSign = new DynLabel(14, 2.2, 1024, "#0d2238"); private nextSign = [new DynLabel(7, 2.4, 512, "#04121f", "#ffd27a"), new DynLabel(7, 2.4, 512, "#04121f", "#ffd27a")];
  private trains = new Map<string, THREE.Group>(); private cabins = new Map<string, THREE.Group>(); private shroud!: THREE.Group; private crowd: THREE.Group[] = []; private surface = new THREE.Group();
  private tmp = { x: 0, y: 0, z: 0, yaw: 0, flag: 0 }; private eDown = false; private stationIndex = new Map<string, { st: St; lines: string[]; ext: boolean; x: number; z: number }>();
  private stationNodes: { obj: THREE.Group; x: number; z: number; title: string; sub: string; bg: string; yOff: number; dual: boolean; boards: THREE.Mesh[] | null }[] = [];
  private cullT = 0;

  constructor(private g: Game) {
    const m = g.world.city.metro;
    for (const l of m.lines) { this.base.push(this.build(l, false)); this.ext.push(this.build(l, true)); }
    for (const L of this.ext) for (const st of L.stations) { const e = this.stationIndex.get(st.name); if (e) { if (!e.lines.includes(L.ref)) e.lines.push(L.ref); } else this.stationIndex.set(st.name, { st, lines: [L.ref], ext: st.sim || !this.base.find((b) => b.ref === L.ref)!.stations.some((s) => s.name === st.name), x: st.x, z: st.z }); }
    // 地面出入口：OSM 站点坐标常落在站房 / 商场轮廓内，推到建筑外；推不出去时改用最近的步行道路
    for (const e of this.stationIndex.values()) {
      const w = g.world, q = { x: e.x, z: e.z - 2 }; let k = 0; while (k < 10 && w.collide(q, 3.5)) k++;
      if (k >= 10 || w.collide({ x: q.x, z: q.z }, 1.2)) { const h = w.nearestRoad(e.x, e.z, "foot", 260, (wy) => !(w.wayFlags[wy] & 3)); if (h) { q.x = h.x; q.z = h.z; } }
      if (k) { e.x = q.x; e.z = q.z + 2; }
    }
    this.buildHall(); this.buildSurface(); g.scene.add(this.hall, this.surface); this.hall.visible = false;
  }
  get operational() { return this.g.sys.airport?.mode === "operational"; }
  lines(): LineGeom[] { return this.operational ? this.ext : this.base; }
  lineOf(ref: string) { return this.lines().find((l) => l.ref === ref)!; }
  linesAt(name: string) { return this.lines().filter((l) => l.stations.some((s) => s.name === name && s.open)); }
  stationNames() { return [...this.stationIndex.keys()]; }
  // 地面出入口（站牌）位置
  entrance(name: string): { x: number; z: number } | null { const e = this.stationIndex.get(name); return e ? { x: e.x, z: e.z - 2 } : null; }
  // 距 (x,z) 最近的运营车站
  nearestStation(x: number, z: number, maxD = 1e9): { st: St; line: LineGeom; dist: number } | null {
    let b: any = null; for (const L of this.lines()) for (const st of L.stations) { if (!st.open) continue; const d = Math.hypot(st.x - x, st.z - z); if (d < maxD && (!b || d < b.dist)) b = { st, line: L, dist: d }; } return b;
  }

  private build(line: any, extended: boolean): LineGeom {
    const w = this.g.world; let pts: number[][] = line.track, flag: number[] = line.tflag, prefix = 0; const e = line.extension, baseLen = pts.length;
    if (extended && e) { const et = e.track.slice(1), ef = e.tflag.slice(1); if (e.atHead) { pts = [...et].reverse().concat(pts); flag = [...ef].reverse().concat(flag); prefix = et.length; } else { pts = pts.concat(et); flag = flag.concat(ef); } }
    const n = pts.length, cum = new Float32Array(n), ys = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    for (let i = 0; i < n; i++) { const h = w.heightAt(pts[i][0], pts[i][1]); ys[i] = flag[i] & 1 ? h - CONFIG.metro.platformDepth : flag[i] & 2 ? Math.max(h, 1) + 9 : Math.max(h, 1) + 0.6; }
    for (let k = 0; k < 3; k++) { const o = ys.slice(); for (let i = 1; i < n - 1; i++) ys[i] = (o[i - 1] + 2 * o[i] + o[i + 1]) / 4; }
    const yAt = (s: number) => { let i = 0; while (i < n - 2 && cum[i + 1] < s) i++; const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1); return ys[i] + (ys[i + 1] - ys[i]) * Math.max(0, Math.min(1, t)); };
    const stations: St[] = line.stations.map((s: any) => ({ name: s.name, x: s.x, z: s.z, s: cum[s.at + prefix], y: ys[s.at + prefix], open: !!s.inService, sim: false }));
    if (extended && e) for (const s of e.stations) { const at = e.atHead ? cum[prefix] - s.along : cum[baseLen - 1] + s.along, sc = Math.max(0, Math.min(cum[n - 1], at)); stations.push({ name: s.name, x: s.x, z: s.z, s: sc, y: yAt(sc), open: true, sim: true }); }
    stations.sort((a, b) => a.s - b.s);
    return { ref: line.ref, name: line.name, colour: line.colour, pts, cum, ys, flag: Uint8Array.from(flag), stations, length: cum[n - 1], extended };
  }
  posAt(L: LineGeom, s: number, out = this.tmp) {
    const n = L.pts.length; s = Math.max(0, Math.min(L.length, s)); let lo = 0, hi = n - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (L.cum[mid] <= s) lo = mid; else hi = mid - 1; }
    const a = L.pts[lo], b = L.pts[lo + 1], t = (s - L.cum[lo]) / (L.cum[lo + 1] - L.cum[lo] || 1);
    out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.y = L.ys[lo] + (L.ys[lo + 1] - L.ys[lo]) * t; out.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]); out.flag = L.flag[lo] & L.flag[lo + 1];
    return out;
  }

  // ---------- 路径规划（Dijkstra：沿线相邻站 + 同名站换乘）
  plan(from: string, to: string): Leg[] | null {
    const Ls = this.lines(), id = (l: string, s: string) => l + "|" + s, dist = new Map<string, number>(), prev = new Map<string, string>(), open = new Set<string>();
    for (const L of Ls) if (L.stations.some((s) => s.name === from && s.open)) { dist.set(id(L.ref, from), 0); open.add(id(L.ref, from)); }
    let end: string | null = null;
    while (open.size) {
      let u = "", bd = 1e18; for (const k of open) { const d = dist.get(k)!; if (d < bd) { bd = d; u = k; } } open.delete(u);
      const [lr, sn] = u.split("|"); if (sn === to) { end = u; break; }
      const L = Ls.find((l) => l.ref === lr)!, sts = L.stations.filter((s) => s.open), i = sts.findIndex((s) => s.name === sn);
      const relax = (k: string, c: number) => { if (bd + c < (dist.get(k) ?? 1e18)) { dist.set(k, bd + c); prev.set(k, u); open.add(k); } };
      if (i > 0) relax(id(lr, sts[i - 1].name), Math.abs(sts[i].s - sts[i - 1].s) + 400);
      if (i < sts.length - 1) relax(id(lr, sts[i + 1].name), Math.abs(sts[i + 1].s - sts[i].s) + 400);
      for (const o of Ls) if (o.ref !== lr && o.stations.some((s) => s.name === sn && s.open)) relax(id(o.ref, sn), 3500);
    }
    if (!end) return null;
    const path: string[] = []; for (let k: string | undefined = end; k; k = prev.get(k)) path.unshift(k);
    const legs: Leg[] = [];
    for (let i = 1; i < path.length; i++) {
      const [l0, s0] = path[i - 1].split("|"), [l1, s1] = path[i].split("|"); if (l0 !== l1) continue;
      const L = Ls.find((l) => l.ref === l0)!, a = L.stations.find((s) => s.name === s0)!, b = L.stations.find((s) => s.name === s1)!, dir = b.s > a.s ? 1 : -1, last = legs[legs.length - 1];
      if (last && last.line === l0 && last.to === s0) { last.to = s1; last.stops++; } else { const open = L.stations.filter((s) => s.open); legs.push({ line: l0, from: s0, to: s1, dir, stops: 1, towards: (dir > 0 ? open[open.length - 1] : open[0]).name }); }
    }
    return legs;
  }
  setItinerary(legs: Leg[] | null) { this.itinerary = legs ?? []; this.legIdx = 0; store.bump(); }
  get leg(): Leg | null { return this.itinerary[this.legIdx] ?? null; }
  fare(km: number) { return Math.min(CONFIG.metro.fare[1], CONFIG.metro.fare[0] + Math.floor(km / 5)); }

  // ---------- 场景搭建
  private buildHall() {
    const h = this.hall, H = HALL, wall = M(0xdfe4ea), dark = M(0x15181d), tile = M(0xc9ced6), L = H.z1 - H.z0;
    h.add(box(H.back - H.edge, 0.3, L, tile, (H.back + H.edge) / 2, -0.15, 0), box(5.2, 0.3, L, dark, -0.75, -1.25, 0), box(26, 0.3, L, M(0xeef1f4), 8.5, 4.75, 0));
    h.add(box(0.3, 6.2, L, wall, H.back + 0.15, 1.8, 0), box(0.3, 6.2, L, dark, -3.4, 1.8, 0), box(25, 6.2, 0.3, wall, 8.8, 1.8, H.z0), box(25, 6.2, 0.3, wall, 8.8, 1.8, H.z1));
    h.add(box(0.5, 0.06, L, M(0xf2c230), H.edge + 0.6, 0.01, 0));
    // Platform screen doors (PSD) with glass panels & aluminum mullions
    h.add(box(0.08, 2.3, L, M(0x9fd0e8, 0, { transparent: true, opacity: 0.24 }), H.edge, 1.15, 0), box(0.3, 0.45, L, this.stripe, H.edge, 2.55, 0));
    const psdMetal = M(0xc4cbd4);
    for (let z = H.z0 + 4; z <= H.z1 - 4; z += 4.8) h.add(box(0.14, 2.4, 0.14, psdMetal, H.edge, 1.2, z));
    for (let z = H.z0 + 8; z < H.z1; z += 12) {
      h.add(box(0.7, 4.6, 0.7, wall, 6, 2.3, z));
      h.add(box(0.76, 0.14, 0.76, this.stripe, 6, 3.85, z));
      h.add(box(1.2, 0.08, 9, M(0xffffff, 0xfff4dc), 4, 4.55, z));
      h.add(box(1.2, 0.08, 9, M(0xffffff, 0xfff4dc), 15, 4.55, z));
    }
    for (let z = -7; z <= 7; z += 1.4) h.add(box(0.9, 1.0, 0.28, M(0x8d96a3), H.gate, 0.5, z));
    for (const sz of [-1, 1]) h.add(box(0.08, 1.15, H.z1 - 7.7, M(0xaab2bd), H.gate, 0.58, sz * (7.7 + (H.z1 - 7.7) / 2)));
    const gl = label("闸机 · 刷卡/扫码进出站", 9, 0.8, { bg: "#143a5c" }); gl.position.set(H.gate, 3.2, 0); gl.rotation.y = Math.PI / 2; h.add(gl); const gl2 = gl.clone(); gl2.rotation.y = -Math.PI / 2; h.add(gl2);
    for (let k = 0; k < 4; k++) h.add(box(0.7, 1.8, 0.9, M(0x2d6cdf), H.back - 0.5, 0.9, -16 + k * 1.6));
    const tl = label("自动售票 · 交通卡充值", 6.5, 0.8, { bg: "#2d6cdf" }); tl.position.set(H.back - 0.1, 2.6, -13.6); tl.rotation.y = -Math.PI / 2; h.add(tl);
    for (const sz of [-1, 1]) { h.add(box(3.2, 3.2, 7, M(0x9aa4b0), H.back - 1.4, 1.6, sz * 46)); const el = label(sz < 0 ? "出口 A" : "出口 B", 4, 1, { bg: "#1f8a4c", sub: "Exit" }); el.position.set(H.back - 3.05, 2.6, sz * 46); el.rotation.y = -Math.PI / 2; h.add(el); }
    const tr = label("换乘通道 Transfer", 6, 0.9, { bg: "#7a3db8" }); tr.position.set(6, 3.4, H.z1 - 0.4); tr.rotation.y = Math.PI; h.add(tr);
    this.nameSign.mesh.position.set(-3.2, 2.4, 0); this.nameSign.mesh.rotation.y = Math.PI / 2; h.add(this.nameSign.mesh);
    this.nextSign.forEach((s, i) => { s.mesh.position.set(-3.2, 2.5, i ? 26 : -26); s.mesh.rotation.y = Math.PI / 2; h.add(s.mesh); });
    const note = label("站厅/站台为游戏概念化同层布局", 9, 0.6, { bg: "#394452" }); note.position.set(H.back - 0.05, 3.6, 14); note.rotation.y = -Math.PI / 2; h.add(note);
    for (let k = 0; k < 16; k++) { const p = makePerson([0x3b6fb5, 0xd65a5a, 0x4c9f70, 0xe0b040, 0x8a8f99, 0xffffff][k % 6], 0x2c3440); h.add(p.root); this.crowd.push(p.root); }
    this.floor = rectFloor("metro-hall", this.frame, H.edge + 0.1, H.back, H.z0, H.z1, 0, { limit: () => [this.paid ? HALL.edge + 0.25 : HALL.gate + 0.6, HALL.back - (0), HALL.z0 + 0.3, HALL.z1 - 0.3] });
    // 隧道罩：车厢视角下的暗色洞壁与流动灯带
    this.shroud = new THREE.Group(); const sm = new THREE.Mesh(new THREE.BoxGeometry(7.5, 5.6, 150), new THREE.MeshBasicMaterial({ color: 0x07090c, side: THREE.BackSide })); sm.position.y = 2.2; this.shroud.add(sm);
    for (let k = 0; k < 12; k++) for (const sx of [-1, 1]) this.shroud.add(box(0.06, 0.12, 1.6, M(0xffffff, 0xcfe6ff), sx * 3.6, 2.6, -66 + k * 12));
    this.shroud.visible = false; this.g.scene.add(this.shroud);
  }
  private buildSurface() {
    const w = this.g.world;
    const pole = new THREE.MeshStandardMaterial({ color: 0x2c3948, roughness: 0.36, metalness: 0.58 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x3f4c5c, roughness: 0.32, metalness: 0.52 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x8cc2dc, roughness: 0.14, metalness: 0.15, transparent: true, opacity: 0.46 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb6b2a8, roughness: 0.84, metalness: 0.04 });
    const stairMat = new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.88, metalness: 0.04 });
    const amtrRed = new THREE.MeshStandardMaterial({ color: 0xd92d26, emissive: 0x6e120f, emissiveIntensity: 0.45, roughness: 0.30, metalness: 0.25 });
    for (const [name, e] of this.stationIndex) {
      const y = Math.max(w.heightAt(e.x, e.z), 1), grp = new THREE.Group(); grp.position.set(e.x, y, e.z);
      const cols = this.ext.filter((l) => e.lines.includes(l.ref));
      // Xiamen Metro (AMTR) station totem pylon with red emblem & line-color badges
      grp.add(box(0.56, 0.35, 0.56, stoneMat, 0, 0.18, 0));
      grp.add(cyl(0.18, 6.4, pole, 0, 3.4, 0, 8));
      grp.add(box(0.52, 0.52, 0.52, amtrRed, 0, 6.45, 0));
      cols.forEach((l, i) => grp.add(box(1.5, 0.46, 1.5, M(new THREE.Color(l.colour).getHex(), new THREE.Color(l.colour).multiplyScalar(0.35).getHex()), 0, 6.95 + i * 0.52, 0)));
      // Modern cantilevered glass-and-steel station entrance shelter
      const roof = box(5.4, 0.22, 3.8, canopyMat, 0, 3.12, -3.2); roof.rotation.x = 0.06; grp.add(roof);
      grp.add(box(5.1, 0.08, 3.5, glassMat, 0, 2.98, -3.2));
      for (const sx of [-2.4, 2.4]) {
        grp.add(cyl(0.10, 3.05, pole, sx, 1.55, -4.8, 8));
        grp.add(cyl(0.10, 2.95, pole, sx, 1.50, -1.7, 8));
        grp.add(box(0.08, 1.15, 3.2, glassMat, sx, 0.72, -3.25));
      }
      grp.add(box(5.0, 0.24, 3.4, stoneMat, 0, 0.12, -3.2));
      grp.add(box(4.4, 0.14, 2.8, stairMat, 0, 0.24, -3.2));
      bakeStaticGroup(grp);
      grp.visible = false;
      this.surface.add(grp);
      this.stationNodes.push({ obj: grp, x: e.x, z: e.z, title: name, bg: e.ext ? "#5b4a1a" : "#0d2238", sub: (e.ext ? "模拟情景 · " : "地铁 Metro · ") + e.lines.join("/") + " 号线", yOff: 5.2, dual: true, boards: null });
      this.g.addInteract({ id: "metroS:" + name, pos: new THREE.Vector3(e.x, y, e.z - 2), r: 7, key: "KeyE", prompt: () => { const ls = this.linesAt(name); return ls.length ? `E 进入地铁 ${name} 站（${ls.map((l) => l.ref).join("/")} 号线）` : e.ext ? `${name} 站属于机场延伸段：仅在“机场正式投运模拟”情景开放` : `${name} 站暂未开通`; }, act: () => { const ls = this.linesAt(name); if (ls.length) cut(() => this.enterStation(name)); else store.toast(e.ext ? "该站位于在建的机场线延伸段，现实中尚未运营。可在 机场面板 切换为“正式投运模拟”情景。" : "该站暂未开通运营。", "warn"); } });
    }
    for (const o of this.g.world.city.metro.otherStations) {
      const y = Math.max(w.heightAt(o.x, o.z), 1), grp = new THREE.Group(); grp.position.set(o.x, y, o.z);
      grp.add(box(0.3, 4, 0.3, pole, 0, 2, 0));
      grp.visible = false;
      this.surface.add(grp);
      this.stationNodes.push({ obj: grp, x: o.x, z: o.z, title: o.name, bg: "#555a61", sub: "3 号线南延段 · 建设中（未运营）", yOff: 4, dual: false, boards: null });
    }
    // 高架/地面区间轨道
    for (const L of this.ext) {
      const pos: number[] = [], idx: number[] = []; let open = false;
      for (let i = 0; i < L.pts.length; i++) {
        if (L.flag[i] & 1) { open = false; continue; }
        const a = L.pts[Math.max(0, i - 1)], b = L.pts[Math.min(L.pts.length - 1, i + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
        const x = L.pts[i][0], z = L.pts[i][1], y = L.ys[i] - 0.25, k = pos.length / 3; pos.push(x - tz * 2.6, y, z + tx * 2.6, x + tz * 2.6, y, z - tx * 2.6);
        if (open) idx.push(k - 2, k, k - 1, k - 1, k, k + 1, k - 2, k - 1, k, k - 1, k + 1, k); open = true;
      }
      if (!idx.length) continue; const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, M(0x8b9199)); m.frustumCulled = false; this.surface.add(m);
    }
  }
  private train(L: LineGeom, cabin: boolean): THREE.Group {
    const map = cabin ? this.cabins : this.trains; let t = map.get(L.ref); if (t) return t; t = new THREE.Group(); const col = new THREE.Color(L.colour).getHex();
    if (cabin) { t.add(makeTrainCar(col, true)); const r = rnd(L.ref.charCodeAt(0) * 77); for (let k = 0; k < 9; k++) { const p = makePerson([0x3b6fb5, 0xd65a5a, 0x4c9f70, 0xe0b040, 0x8a8f99][k % 5], 0x2c3440); const sx = r() < 0.5 ? -1 : 1; if (k < 6) { poseSit(p, false); p.root.position.set(sx * 1.05, 0.02, -7 + r() * 14); p.root.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2; } else p.root.position.set((r() - 0.5) * 0.8, 0.22, -6 + r() * 12); p.root.userData.peak = k > 3; t.add(p.root); } }
    else {
      for (let k = 0; k < 4; k++) {
        const car = makeTrainCar(col, false);
        t.add(car);
        const isEnd = k === 0 || k === 3;
        cloneGlb("/models/vehicles/metro_train.glb", { paint: col, hide: isEnd ? ["FlatFront"] : ["CabNose"] }).then((model) => {
          if (!model) return;
          if (k === 0) model.rotation.y = Math.PI;
          car.clear();
          car.add(model);
        });
      }
    }
    t.visible = false; this.g.scene.add(t); map.set(L.ref, t); return t;
  }
  private placeTrain(L: LineGeom, s: number, show = true) {
    const t = this.train(L, false); t.visible = show; if (!show) return;
    t.children.forEach((c, k) => { const p = this.posAt(L, s + (k - 1.5) * CAR); c.position.set(p.x, p.y, p.z); c.rotation.y = p.yaw; });
  }

  // ---------- 进站 / 出站
  enterStation(name: string, lineRef?: string, onPlatform = false) {
    const g = this.g, L = (lineRef && this.linesAt(name).find((l) => l.ref === lineRef)) || this.linesAt(name)[0]; if (!L) return false;
    const st = L.stations.find((s) => s.name === name)!, p = this.posAt(L, st.s);
    if (g.vehicles.current) g.vehicles.exit(true);
    this.station = st; this.line = L; this.state = "hall"; this.frame.set(p.x, p.z, p.yaw); this.frame.place(this.hall, st.y); this.hall.visible = true; this.floor.y = st.y;
    if (!g.floors.includes(this.floor)) g.floors.push(this.floor);
    this.stripe.color.set(L.colour); const others = this.linesAt(name).filter((l) => l.ref !== L.ref);
    this.nameSign.set([[name, "#ffffff", 1.25], [`${L.ref} 号线${others.length ? "　可换乘 " + others.map((l) => l.ref + " 号线").join("、") : ""}${st.sim ? "　（未来运营模拟站）" : ""}`, L.colour, 0.7]]);
    const peak = g.isPeak(), r = rnd(name.length * 131 + name.charCodeAt(0)), n = peak ? 16 : 7;
    this.crowd.forEach((c, i) => { c.visible = i < n; c.position.set(i % 4 === 3 ? HALL.gate + 2 + r() * 9 : HALL.edge + 1 + r() * 6, 0, HALL.z0 + 6 + r() * 112); c.rotation.y = r() * 6.28; });
    if (!onPlatform) { this.paid = false; this.origin = null; }
    const w = onPlatform ? this.frame.world(4.5, 0) : this.frame.world(HALL.back - 5.5, -3);
    g.player.teleport(w[0], w[1], st.y, this.frame.yaw - Math.PI / 2);
    this.plat.phase = onPlatform ? "depart" : "wait"; this.plat.t = onPlatform ? 0 : 6 + r() * 14;
    this.registerHall(); store.bump();
    if (!onPlatform) store.toast(`${name} 站 · ${L.ref} 号线${peak ? "（高峰时段，站台客流较大）" : ""}：面前就是闸机，按 E 刷卡进站；列车停稳后在站台按 E 上车。余额不足可到身后售票机按 F 充值。`, "info", 9);
    return true;
  }
  exitToSurface() {
    const g = this.g, st = this.station; if (!st) return; const e = this.stationIndex.get(st.name)!;
    this.leaveHall(); const hit = g.world.nearestRoad(e.x, e.z + 3, "foot", 120), out = { x: e.x + 1.5, z: e.z + 3.5 }; if (g.world.collide(out, 0.6)) { out.x = e.x + 1.5; out.z = e.z - 0.5; } g.player.teleport(out.x, out.z); if (g.player.pos.y < 0.5 && hit) g.player.teleport(hit.x, hit.z);
    this.onArrive?.("exit:" + st.name); store.toast(`已从 ${st.name} 站出站。`, "info", 3);
  }
  private leaveHall() { const g = this.g; this.hall.visible = false; g.floors = g.floors.filter((f) => f !== this.floor); g.removeInteract("metroH:"); this.state = "none"; if (this.line) this.train(this.line, false).visible = false; this.station = null; store.bump(); }
  private lx() { return this.frame.local(this.g.player.pos.x, this.g.player.pos.z); }
  private registerHall() {
    const g = this.g, f = this.frame, y = this.station!.y, name = this.station!.name;
    g.removeInteract("metroH:");
    g.addInteract({ id: "metroH:tvm", pos: f.v3(HALL.back - 2, y, -13.6), r: 4.5, key: "KeyF", prompt: () => `F 充值交通卡 ¥20（卡内余额 ¥${g.card}）`, act: () => this.topUp() });
    g.addInteract({ id: "metroH:gate", pos: f.v3(HALL.gate, y, 0), r: 11, key: "KeyE", prompt: () => (Math.abs(this.lx()[1]) > 9.5 ? null : !this.paid ? `E 刷卡进站（卡内余额 ¥${g.card}，起步价 ¥${CONFIG.metro.fare[0]}）` : this.origin && this.origin !== name ? `E 刷卡出站（票价 ¥${this.fare(this.rideKm)}）` : null), act: () => { if (this.paid && !(this.origin && this.origin !== name)) return; if (this.paid) this.tapOut(); else this.tapIn(); } });
    for (const sz of [-1, 1]) g.addInteract({ id: "metroH:exit" + sz, pos: f.v3(HALL.back - 3.4, y, sz * 46), r: 5, key: "KeyE", prompt: () => (this.paid && this.origin && this.origin !== name ? "请先在闸机刷卡出站" : "E 出站（返回地面）"), act: () => { if (this.paid && this.origin && this.origin !== name) return; cut(() => this.exitToSurface()); } });
    g.addInteract({ id: "metroH:board", pos: f.v3(4, y, 0), r: 64, key: "KeyE", prompt: () => { if (!this.paid || this.lx()[0] > HALL.gate) return null; const L = this.line!, P = this.plat, d = P.dir, leg = this.leg, mark = (dd: 1 | -1) => (leg && leg.line === L.ref ? (leg.dir === dd ? "（✔ 行程方向）" : "（✘ 反方向，可等下一班）") : "");
      if (P.phase === "dwell") return `E 上车：${L.ref} 号线 开往 ${this.terminal(L, d)} 方向${mark(d)}　|　${Math.max(1, Math.ceil(P.t))} 秒后关门`;
      if (P.phase === "arrive") return `列车进站：${L.ref} 号线 开往 ${this.terminal(L, d)} 方向${mark(d)}，停稳后按 E 上车`;
      if (P.phase === "depart") return "列车已关门发车，请等候下一班";
      return `站台候车：下一班约 ${Math.ceil(P.t + 8)} 秒后到站（停稳后按 E 上车）`; }, act: () => { if (this.plat.phase === "dwell") this.board(); else store.toast("列车还没有停稳，请稍候。", "info", 2); } });
    g.addInteract({ id: "metroH:xfer", pos: f.v3(6, y, HALL.z1 - 4), r: 7, key: "KeyE", prompt: () => { const o = this.linesAt(name).filter((l) => l.ref !== this.line!.ref); return o.length && this.paid ? `E 站内换乘 ${o[0].ref} 号线` : null; }, act: () => this.transfer() });
  }
  terminal(L: LineGeom, d: 1 | -1) { const o = L.stations.filter((s) => s.open); return (d > 0 ? o[o.length - 1] : o[0]).name; }
  topUp() { const g = this.g; if (g.money < 20) { store.toast("现金不足，无法充值。", "warn"); return false; } g.money -= 20; g.card += 20; store.toast(`交通卡充值 ¥20，余额 ¥${g.card}`, "good", 3); return true; }
  tapIn() { const g = this.g; if (this.state !== "hall" || this.paid) return false; if (g.card < CONFIG.metro.fare[0]) { store.toast("交通卡余额不足，请在售票机按 F 充值。", "warn"); return false; } this.paid = true; this.origin = this.station!.name; this.rideKm = 0; const w = this.frame.world(HALL.gate - 1.6, this.lx()[1]); g.player.teleport(w[0], w[1], this.station!.y); store.toast("嘀——已刷卡进站。在站台等列车停稳后按 E 上车。", "good", 5); return true; }
  tapOut() { const g = this.g; if (this.state !== "hall" || !this.paid) return false; const f = this.origin && this.origin !== this.station!.name ? this.fare(this.rideKm) : 0; g.card = Math.round((g.card - f) * 100) / 100; this.paid = false; const w = this.frame.world(HALL.gate + 1.8, this.lx()[1]); g.player.teleport(w[0], w[1], this.station!.y); store.toast(f ? `刷卡出站：${this.origin} → ${this.station!.name}，${this.rideKm.toFixed(1)} km，扣费 ¥${f}，余额 ¥${g.card}` : "已出闸。", "good", 5); this.onArrive?.("gate:" + this.station!.name); this.origin = null; return true; }
  transfer(ref?: string) { const st = this.station; if (!st || !this.paid) return false; const o = this.linesAt(st.name).filter((l) => l.ref !== this.line!.ref), L = (ref && o.find((l) => l.ref === ref)) || o[0]; if (!L) return false; const keep = { paid: this.paid, origin: this.origin }; cut(() => { this.train(this.line!, false).visible = false; this.enterStation(st.name, L.ref, true); this.paid = keep.paid; this.origin = keep.origin; this.plat.phase = "wait"; this.plat.t = 8; store.toast(`已通过换乘通道到达 ${L.ref} 号线站台。`, "info", 4); }); return true; }

  board(): boolean {
    const L = this.line, st = this.station, g = this.g; if (this.state !== "hall" || !L || !st || this.plat.phase !== "dwell" || !this.paid) return false;
    const dir = this.plat.dir, i = L.stations.indexOf(st), cabin = this.train(L, true), peak = g.isPeak();
    cabin.children.forEach((c) => { if (c.userData.peak !== undefined) c.visible = peak || !c.userData.peak; }); cabin.visible = true;
    const cam: Ride = { label: `地铁 ${L.ref} 号线`, pos: new THREE.Vector3(), yaw: 0, eye: new THREE.Vector3(), dist: 26, height: 2.5, outdoor: true, cabinOnly: () => !!(this.tmp.flag & 1) || (this.ride?.dwell ?? 0) > 0 };
    this.leaveHall(); this.station = st; this.state = "riding"; this.ride = { L, dir, i, s: st.s, v: 0, dwell: 2.5, told: true, cam }; this.syncRide(); this.eDown = true; this.boardedAt = performance.now();
    g.sys.director.begin(cam, true); g.weather.timeScale = 4; store.bump();
    store.toast(`已上车：${L.ref} 号线 开往 ${this.terminal(L, dir)}。到站后按 E 下车，V 切换车厢/车外视角，按住 Shift 快进。`, "info", 7);
    return true;
  }
  private nextStop(L: LineGeom, i: number, dir: 1 | -1) { let j = i + dir; while (j >= 0 && j < L.stations.length && !L.stations[j].open) j += dir; return j >= 0 && j < L.stations.length ? j : -1; }
  private syncRide() {
    const r = this.ride!, p = this.posAt(r.L, r.s), yaw = r.dir > 0 ? p.yaw : p.yaw + Math.PI, cabin = this.train(r.L, true), y = p.y - 0.25;
    cabin.position.set(p.x, y, p.z); cabin.rotation.y = yaw; this.placeTrain(r.L, r.s - r.dir * CAR * 0.5, !(p.flag & 1));
    this.train(r.L, false).children.forEach((c, k) => { c.visible = k !== (r.dir > 0 ? 2 : 1); c.position.y -= 0.25; });
    const side = 0.95; r.cam.pos.set(p.x, y, p.z); r.cam.yaw = yaw; r.cam.eye.set(p.x + Math.cos(yaw) * side, y + 1.5, p.z - Math.sin(yaw) * side);
    this.shroud.visible = !!(p.flag & 1) && r.dwell <= 0; if (this.shroud.visible) { this.shroud.position.set(p.x, y, p.z); this.shroud.rotation.y = yaw; this.shroud.children.forEach((c, k) => { if (k) c.position.z = -66 + ((((k - 1) >> 1) * 12 - r.s * r.dir) % 144 + 144) % 144; }); }
  }
  alight(): boolean {
    const r = this.ride, g = this.g; if (!r || r.dwell <= 0) return false; const st = r.L.stations[r.i];
    g.sys.director.end(); g.weather.timeScale = CONFIG.time.secondsPerRealSecond; this.train(r.L, true).visible = false; this.shroud.visible = false; this.ride = null;
    const dir = r.dir;
    const entered = this.enterStation(st.name, r.L.ref, true);
    if (!entered) {
      this.state = "none"; this.paid = false;
      const hit = g.world.nearestRoad(st.x, st.z, "foot", 400);
      g.player.teleport(hit ? hit.x : st.x, hit ? hit.z : st.z);
      store.toast(`已在 ${st.name} 返回地面。`, "info", 4);
      store.bump();
      return true;
    }
    this.paid = true; this.plat.dir = this.nextStop(r.L, r.i, dir) >= 0 ? dir : (-dir as 1 | -1); this.plat.phase = "dwell"; this.plat.t = 3;
    const leg = this.leg; if (leg && leg.line === r.L.ref && leg.to === st.name) { this.legIdx++; const n = this.leg; store.toast(n ? `换乘提示：请经换乘通道前往 ${n.line} 号线，乘坐开往 ${n.towards} 方向列车，${n.stops} 站后在 ${n.to} 下车。` : `已到达行程终点 ${st.name}，请刷卡出站。`, "good", 9); }
    this.onArrive?.("platform:" + st.name); store.bump(); return true;
  }

  update(dt: number) {
    this.cullT -= dt;
    if (this.cullT <= 0) {
      this.cullT = 0.5;
      const cam = this.g.camera.position;
      for (const s of this.stationNodes) {
        const d = Math.hypot(s.x - cam.x, s.z - cam.z);
        const vis = cam.y < 520 && d < 950;
        s.obj.visible = vis;
        if (vis && !s.boards) {
          const lb = label(s.title, 5, 1.3, { bg: s.bg, sub: s.sub });
          lb.position.set(0, s.yOff, s.dual ? 0.2 : 0);
          s.obj.add(lb);
          if (s.dual) {
            const lb2 = lb.clone(); lb2.rotation.y = Math.PI; lb2.position.z = -0.2;
            s.obj.add(lb2);
            s.boards = [lb, lb2];
          } else {
            s.boards = [lb];
          }
        } else if (!vis && s.boards && d > 1600) {
          const mat = s.boards[0].material as THREE.MeshBasicMaterial;
          for (const b of s.boards) s.obj.remove(b);
          mat.map?.dispose(); mat.dispose();
          s.boards = null;
        }
      }
    }
    const g = this.g, i = g.input, e = i.hit("KeyE") && !this.eDown && performance.now() - this.boardedAt > 400; this.eDown = i.hit("KeyE");
    if (this.state === "hall" && this.line && this.station) {
      const L = this.line, st = this.station, P = this.plat, idx = L.stations.indexOf(st), D = 280, T = 8; P.t -= dt;
      if (P.phase === "wait" && P.t <= 0) { let d: 1 | -1 = P.dir > 0 ? -1 : 1; if (this.nextStop(L, idx, d) < 0) d = -d as 1 | -1; const leg = this.leg; if (leg && leg.line === L.ref && this.nextStop(L, idx, leg.dir) >= 0 && Math.random() < 0.6) d = leg.dir; P.dir = d; P.phase = "arrive"; P.t = T; }
      else if (P.phase === "arrive" && P.t <= 0) { P.phase = "dwell"; P.t = CONFIG.metro.dwell + 6; say(`${L.ref} 号线 开往 ${this.terminal(L, P.dir)} 方向的列车已到站，请先下后上。`, 4); }
      else if (P.phase === "dwell" && P.t <= 0) { P.phase = "depart"; P.t = T; }
      else if (P.phase === "depart" && P.t <= 0) { P.phase = "wait"; P.t = CONFIG.metro.headwaySec * (g.isPeak() ? 0.3 : 0.5); }
      const k = P.phase === "arrive" ? -D * (P.t / T) ** 2 : P.phase === "depart" ? D * (1 - P.t / T) ** 2 : 0;
      this.placeTrain(L, st.s + P.dir * k, P.phase !== "wait"); if (P.phase !== "wait") this.train(L, false).children.forEach((c) => { c.visible = true; c.position.y -= 0.25; });
      const eta = P.phase === "wait" ? P.t + T : P.phase === "arrive" ? P.t : 0, nd: 1 | -1 = P.phase === "wait" ? (P.dir > 0 ? -1 : 1) : P.dir;
      this.nextSign.forEach((s) => s.set([[`${L.ref} 号线  开往 ${this.terminal(L, this.nextStop(L, idx, nd) < 0 ? (-nd as 1 | -1) : nd)}`, "#ffffff"], [P.phase === "dwell" ? "列车到站 · 请上车" : P.phase === "depart" ? "列车已发车" : `下一班 ${Math.ceil(eta)} 秒后到达`, "#ffd27a"]]));
    } else if (this.state === "riding" && this.ride) {
      const r = this.ride, L = r.L, steps = i.down("ShiftLeft") || i.down("ShiftRight") ? 4 : 1;
      for (let n = 0; n < steps; n++) {
        if (r.dwell > 0) {
          r.dwell -= dt; if (r.dwell <= 0) { const j = this.nextStop(L, r.i, r.dir); if (j < 0) { store.toast("终点站到了，请全部乘客下车。", "info"); r.dwell = 0.01; this.alight(); return; } r.i = j; r.told = false; const o = this.linesAt(L.stations[j].name).filter((l) => l.ref !== L.ref); say(`列车运行前方是 ${L.stations[j].name} 站${o.length ? "，可换乘 " + o.map((l) => l.ref + " 号线").join("、") : ""}。Next station: ${L.stations[j].name}.`, 6); }
          continue;
        }
        const tgt = L.stations[r.i], rem = Math.abs(tgt.s - r.s), vmax = CONFIG.metro.cruise, a = 1.3;
        r.v = Math.min(vmax, r.v + a * dt, Math.sqrt(2 * a * rem + 0.05)); const ds = Math.min(rem, r.v * dt); r.s += r.dir * ds; this.rideKm += ds / 1000;
        if (!r.told && rem < 320) { r.told = true; const leg = this.leg, mine = leg && leg.line === L.ref && leg.to === tgt.name; store.toast(`即将到达 ${tgt.name}${mine ? "　★ 请在本站下车" : ""}`, mine ? "good" : "info", 5); }
        if (rem - ds < 0.05) { r.s = tgt.s; r.v = 0; r.dwell = CONFIG.metro.dwell; say(`${tgt.name} 到了。请从列车运行方向的右侧车门下车。We are arriving at ${tgt.name}.`, 5); break; }
      }
      if (!this.ride) return; this.syncRide();
      const tgt = L.stations[r.i], leg = this.leg, mine = leg && leg.line === L.ref && leg.to === tgt.name;
      const pr = r.dwell > 0 ? `E 在 ${tgt.name} 下车${mine ? "（★ 行程下车站）" : ""}　|　${Math.ceil(r.dwell)} 秒后关门` : `${L.ref} 号线 → ${tgt.name}　${Math.round(r.v * 3.6)} km/h　|　V 切换视角　Shift 快进`;
      if (store.get().prompt !== pr) store.set({ prompt: pr });
      if (r.dwell > 0 && (e || (this.autoAlight && mine))) this.alight();
    }
  }
  private boardedAt = 0;
  autoAlight = false; // 自动化验收/无障碍：到达行程下车站自动下车
  // 供 UI 查询
  info() { return this.lines().map((L) => ({ ref: L.ref, name: L.name, colour: L.colour, lengthKm: L.length / 1000, extended: L.extended && L.stations.some((s) => s.sim), stations: L.stations.map((s) => ({ name: s.name, open: s.open, sim: s.sim, x: s.x, z: s.z, transfer: this.linesAt(s.name).filter((l) => l.ref !== L.ref).map((l) => l.ref) })) })); }
}
