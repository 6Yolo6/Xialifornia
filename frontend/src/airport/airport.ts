// 翔安机场系统：两种运营情景、室内通行与墙体碰撞、出发/到达旅客流程、航班滑行起降、地面交通、动态事件与航显。
// 说明：跑道位置来自 OSM（在建跑道）；航站楼、GTC、滑行路线、航班与全部室内流程均为游戏模拟，不代表真实机场平面与运营状态。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { CONFIG } from "../game/config";
import { Batch, cut, Frame, MAT, mergeGroup, notify, Ride, say } from "../game/kit";
import { fmtTime, store } from "../game/store";
import { label, makeAirliner } from "../characters/models";
import { upgradeGroup, upgradeInstanced } from "../city/assets";
import type { Floor } from "../characters/player";
import { addDays } from "../weather/sun";
import { AL, AirportScene, bridgeY, buildAirport } from "./layout";
import { AirportEvent, BOARD_CLOSE, BOARD_OPEN, depTime, EVENTS, Flight, flightAt, flightBoard, flightStatus, fmt, TRANSPORT } from "./flights";

export type AirportMode = "construction" | "operational";
export interface Trip { f: Flight; pass: boolean; bag: "none" | "checked"; secured: boolean; phase: "landside" | "airside" | "bridge" | "cabin" | "flying"; via: string; missed: number; told: number }
export interface Arrival { f: Flight; phase: "flying" | "parked" | "concourse" | "immigration" | "baggage" | "customs" | "hall"; bag: boolean; gotBag: boolean; bagAt: number }
interface Wall { ax: 0 | 1; c: number; a: number; b: number; open?: () => boolean }
interface Seg { x: number; z: number; vmax: number; acc?: number; vend?: number; rev?: boolean; alt1?: number; fly?: boolean }
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const HALF = Math.PI / 2;

// 飞机地面/空中运动：沿折线航点移动，机头平滑转向；fly 段达到抬轮速度后爬升
class Mover {
  x = 0; z = 0; hx = 0; hz = -1; v = 0; alt = 0; pitch = 0; segs: Seg[] = []; i = 0; done = true;
  start(x: number, z: number, hx: number, hz: number, v: number, alt: number, segs: Seg[]) { this.x = x; this.z = z; this.hx = hx; this.hz = hz; this.v = v; this.alt = alt; this.segs = segs; this.i = 0; this.done = false; this.pitch = 0; }
  step(dt: number) {
    if (this.done) return; const s = this.segs[this.i], dx = s.x - this.x, dz = s.z - this.z, rem = Math.hypot(dx, dz);
    let v = this.v > s.vmax ? Math.max(s.vmax, this.v - 3 * dt) : Math.min(s.vmax, this.v + (s.acc ?? 1.6) * dt);
    if (s.vend !== undefined) v = Math.min(v, Math.sqrt(s.vend * s.vend + 4.4 * rem)); v = Math.max(v, 0.8);
    const d = Math.min(rem, v * dt);
    if (rem > 1e-4) {
      const ux = dx / rem, uz = dz / rem; this.x += ux * d; this.z += uz * d;
      const a = Math.atan2(this.hx, this.hz), b = Math.atan2(s.rev ? -ux : ux, s.rev ? -uz : uz), t = a + Math.max(-0.8 * dt, Math.min(0.8 * dt, wrap(b - a))); this.hx = Math.sin(t); this.hz = Math.cos(t);
      if (s.alt1 !== undefined) this.alt += (s.alt1 - this.alt) * Math.min(1, d / rem);
    }
    this.v = v;
    if (s.fly && v > 70) { this.pitch = Math.min(0.2, this.pitch + 0.07 * dt); this.alt += (v - 62) * 0.55 * dt; }
    else if (s.alt1 !== undefined && this.alt > 0.5) this.pitch = 0.045; else this.pitch = Math.max(0, this.pitch - 0.1 * dt);
    if (rem - d < 0.5) { this.i++; if (this.i >= this.segs.length) { this.done = true; this.v = s.vend ?? this.v; } }
  }
}

const GATE_X = (k: number) => AL.gates[k] + 3.7; // 廊桥中心线
const STAND_X = (k: number) => AL.gates[k] + 7.4; // +z 侧机位（廊桥位于飞机左侧）
const STANDS: { x: number; z: number; ry: number; gate: number }[] = [
  ...AL.gates.map((gx, k) => ({ x: gx + 7.4, z: 82, ry: Math.PI, gate: k })), ...AL.gates.map((gx) => ({ x: gx, z: -82, ry: 0, gate: -1 })),
  ...[370, 430, 490, 550].flatMap((x) => [{ x, z: 326, ry: Math.PI, gate: -1 }, { x, z: -326, ry: 0, gate: -1 }]),
];
const SHOPS: [string, number][] = [["闽南伴手礼", 38], ["厦门茶叶", 68], ["海岸咖啡", 26], ["沙茶面 · 闽南小吃", 32], ["书店 · 文创", 45]];

export class Airport {
  name = "airport"; frame: Frame; y0: number; fy: number; scene: AirportScene; floor: Floor;
  trip: Trip | null = null; arr: Arrival | null = null; events: { ev: AirportEvent; left: number }[] = []; log: { time: string; text: string }[] = [];
  chainArrival = true; autoGuide = false; private guiding = false; indoor = false; souvenirs = 0; lastTransport = "";
  private _mode: AirportMode = "construction"; private walls: Wall[] = []; private prev: [number, number] = [0, 0]; private vprev: [number, number] | null = null;
  private busy: { t: number; total: number; text: string; min: number; done: () => void } | null = null;
  private hero: THREE.Group; private cabin: THREE.Group; private mover = new Mover(); private fl: { kind: "dep" | "arr"; stage: "hold" | "move" | "parked"; t: number } | null = null;
  private ride: Ride = { label: "航班", pos: new THREE.Vector3(), yaw: 0, eye: new THREE.Vector3(), dist: 62, height: 5, outdoor: true };
  private lastYaw = 0; private heroY = 0; private heroGate = -1; private parked: THREE.InstancedMesh; private amb: THREE.Group; private ambM = new Mover(); private ambT = 25; private ambY = 0;
  private beacon: THREE.Mesh; private evT = 30; private fidsT = 0; private taskOn = false; private taskT = 0; private wpKey = ""; private wpi = 0; private consOnly = new THREE.Group(); private opOnly = new THREE.Group(); private hallTold = false;
  private glbLoaded = false; private extrasBuilt = false;

  constructor(private g: Game) {
    const ap = g.world.city.airport, o = ap.origin, u = ap.u, f = (this.frame = new Frame(o[0], o[1], Math.atan2(-u[1], u[0])));
    let top = -1e9; for (let x = -130; x <= 650; x += 20) for (let z = -300; z <= 300; z += 20) if (this.inside(x, z, 0)) { const w = f.world(x, z); top = Math.max(top, g.world.heightAt(w[0], w[1])); }
    this.y0 = top + 0.03; this.fy = this.y0 + AL.FY;
    this.scene = buildAirport(g, f, this.y0); this.scene.root.visible = false; g.scene.add(this.scene.root); this.buildWalls();
    // 停放飞机（实例化）与主角航班
    this.parked = new THREE.InstancedMesh(mergeGroup(makeAirliner()), MAT.solid(), STANDS.length); this.parked.frustumCulled = false; this.scene.root.add(this.parked);
    this.hero = makeAirliner(); this.hero.visible = false; g.scene.add(this.hero); this.cabin = this.buildCabin(); this.cabin.visible = false; this.hero.add(this.cabin);
    this.amb = makeAirliner(); this.amb.visible = false; g.scene.add(this.amb);
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 3.2, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false })); this.beacon.visible = false; g.scene.add(this.beacon);
    // 室内地板：覆盖整个建筑群及周边，室内取楼面高度（廊桥为坡道），室外取地形；clamp 负责墙体碰撞
    const self = this;
    this.floor = { id: "airport", noCollide: true, y: this.fy,
      contains(x: number, z: number) { const l = f.local(x, z); if (l[0] < -140 || l[0] > 660 || l[1] < -310 || l[1] > 310) return false; this.y = self.floorY(l[0], l[1], x, z); return true; },
      clamp(p: THREE.Vector3) { const l = f.local(p.x, p.z), pv = self.prev; if (Math.hypot(l[0] - pv[0], l[1] - pv[1]) > 3) return; const x0 = l[0], z0 = l[1]; self.collide(l, pv); if (l[0] !== x0 || l[1] !== z0) { const w = f.world(l[0], l[1]); p.x = w[0]; p.z = w[1]; } },
    };
    g.floors.unshift(this.floor);
    this.register(); this.zones(); this.refreshStands(); this.updateFids();
  }
  private ensureNearAssets() {
    if (!this.extrasBuilt) {
      this.extrasBuilt = true;
      this.buildExtras();
      this.consOnly.visible = this._mode === "construction";
      this.opOnly.visible = this._mode === "operational";
    }
    if (!this.glbLoaded) {
      this.glbLoaded = true;
      upgradeInstanced(this.parked, "/models/vehicles/airliner.glb");
      upgradeGroup(this.hero, "/models/vehicles/airliner.glb", { keep: [this.cabin], mergeStatic: true });
      upgradeGroup(this.amb, "/models/vehicles/airliner.glb", { mergeStatic: true });
    }
  }

  // ---------- 基础几何
  get mode() { return this._mode; }
  set mode(m: AirportMode) { this.setMode(m, true); }
  setMode(m: AirportMode, quiet = false) {
    if (m !== "construction" && m !== "operational") return; const changed = m !== this._mode; this._mode = m; this.consOnly.visible = m === "construction"; this.opOnly.visible = m === "operational";
    if (m === "construction") { if (this.fl) { this.g.sys.director.end(); this.fl = null; this.cabin.visible = false; const w = this.frame.world(-100, 10); this.g.player.teleport(w[0], w[1], this.fy); } this.trip = null; this.arr = null; this.events = []; this.hero.visible = false; this.heroGate = -1; this.amb.visible = false; this.ambM.done = true; if (this.busy) { this.busy = null; this.g.player.locked = false; } }
    this.refreshStands(); this.updateFids(); store.bump();
    if (changed && !quiet) store.toast(m === "operational" ? "已切换到「机场正式投运模拟」：这是游戏中的未来运营情景，可体验完整旅客流程与地铁 3/4 号线机场延伸段。" : "已切换到「建设及转场观察」：机场处于投运准备阶段，尚未正式开放，仅可观察演练与设施。", "info", 8);
  }
  inside(lx: number, lz: number, m = 0): boolean {
    const A = AL, r = (q: { x0: number; x1: number; z0: number; z1: number }) => lx >= q.x0 - m && lx <= q.x1 + m && lz >= q.z0 - m && lz <= q.z1 + m;
    return r(A.gtc) || r(A.walk) || r({ x0: 190, x1: 330, z0: -300, z1: 300 }) || r(A.pier) || this.bridgeAt(lx, lz) >= 0;
  }
  private bridgeAt(lx: number, lz: number) { if (lz < 20 || lz > 70.5) return -1; for (let k = 0; k < 5; k++) if (Math.abs(lx - GATE_X(k)) <= 1.75) return k; return -1; }
  private floorY(lx: number, lz: number, x: number, z: number) { if (this.bridgeAt(lx, lz) >= 0) return this.y0 + bridgeY(lz); return this.inside(lx, lz) ? this.fy : this.g.world.surfaceAt(x, z, this.y0 + 2); }
  private collide(l: number[], pv: number[]) {
    const R = 0.4;
    for (const w of this.walls) { const u = w.ax, v = 1 - u; if (l[v] < w.a - 0.2 || l[v] > w.b + 0.2 || (w.open && w.open())) continue; const side = pv[u] < w.c ? -1 : 1, lim = w.c + side * R; if ((l[u] - lim) * side < 0) l[u] = lim; }
  }
  private buildWalls() {
    const X = (c: number, a: number, b: number, open?: () => boolean) => this.walls.push({ ax: 0, c, a, b, open }), Z = (c: number, a: number, b: number, open?: () => boolean) => this.walls.push({ ax: 1, c, a, b, open });
    X(-130, -80, -12); X(-130, 12, 80); Z(-80, -130, -72); Z(-80, -48, 10); Z(80, -130, -72); Z(80, -48, 10); X(10, -80, -12); X(10, 12, 80); // GTC（西/南/北门与连廊口）
    X(190, -300, -168); X(190, -152, -12); X(190, 12, 112); X(190, 128, 300); Z(-300, 190, 330); Z(300, 190, 330); X(330, -300, -20); X(330, 20, 300); // T1 外墙
    for (const c of [268, 272]) { X(c, -300, -258); X(c, -242, -30); X(c, 30, 300); } for (const c of [-258, -242, -30, 30]) Z(c, 268, 272); // 陆侧/空侧隔墙
    X(270, -30, 30); // 安检口：只能经安检流程通过
    X(270, -258, -242, () => this.arr?.phase === "customs"); // 海关通道：到达旅客提取行李后单向通过
    Z(-58, 272, 330); Z(-62, 272, 330); Z(-111, 272, 330); // 到达通道与边检隔墙
    Z(-20, 330, 650); X(650, -20, 20); let x = 330;
    for (let k = 0; k < 5; k++) { const bx = GATE_X(k); Z(20, x, bx - 1.7); Z(20, bx - 1.7, bx + 1.7, () => this.gateOpen(k)); X(bx - 1.7, 20, 70); X(bx + 1.7, 20, 70); Z(70.4, bx - 1.7, bx + 1.7); x = bx + 1.7; }
    Z(20, x, 650);
  }
  private gateOpen(k: number) { const t = this.trip, a = this.arr; return (!!t && t.phase === "bridge" && t.f.gate === k + 1) || (!!a && a.phase === "concourse" && a.f.gate === k + 1); }
  private yawOf(hx: number, hz: number) { const f = this.frame; return Math.atan2(hx * f.cos + hz * f.sin, -hx * f.sin + hz * f.cos); }
  private P(lx: number, lz: number, dy = 0) { return this.frame.v3(lx, this.fy + dy, lz); }
  private put(lx: number, lz: number, hx = 1, hz = 0, y?: number) { const w = this.frame.world(lx, lz), g = this.g; if (g.vehicles.current) g.vehicles.exit(true); g.player.teleport(w[0], w[1], y ?? this.fy, this.yawOf(hx, hz)); this.prev = [lx, lz]; }
  get local(): [number, number] { return this.frame.local(this.g.player.pos.x, this.g.player.pos.z); }
  private near(q: { x: number; z: number }, r: number) { const l = this.local; return Math.hypot(l[0] - q.x, l[1] - q.z) <= r && Math.abs(this.g.player.pos.y - this.fy) < 6; }
  private skip(min: number) { const w = this.g.weather; w.hour += min / 60; while (w.hour >= 24) { w.hour -= 24; w.date = addDays(w.date, 1); } }
  private note(text: string, kind: "info" | "good" | "warn" | "bad" = "info", sec = 6) { store.toast(text, kind, sec); this.log.unshift({ time: fmtTime(this.g.weather.hour), text }); if (this.log.length > 30) this.log.pop(); store.bump(); }
  has(id: string) { return this.events.some((e) => e.ev.id === id); }

  private buildExtras() {
    const S = new Batch(), root = this.scene.root, NAVY = 0x15324f;
    const sign = (text: string, w: number, h: number, x: number, y: number, z: number, ry: number, opts: any = {}, to: THREE.Object3D = root) => { const m = label(text, w, h, opts); m.position.set(x, y, z); m.rotation.y = ry; to.add(m); return m; };
    const doorX = (x: number, z0: number, z1: number, text: string, sub: string, face: number) => { S.box(NAVY, 0.7, 4.4, 0.7, x, 2.2, z0).box(NAVY, 0.7, 4.4, 0.7, x, 2.2, z1).box(NAVY, 0.7, 0.7, z1 - z0 + 0.7, x, 4.6, (z0 + z1) / 2); sign(text, Math.min(14, z1 - z0 - 1), 1.3, x + face * 0.45, 5.9, (z0 + z1) / 2, face > 0 ? HALF : -HALF, { bg: "#15324f", sub }); };
    const doorZ = (z: number, x0: number, x1: number, text: string, sub: string, face: number) => { S.box(NAVY, 0.7, 4.4, 0.7, x0, 2.2, z).box(NAVY, 0.7, 4.4, 0.7, x1, 2.2, z).box(NAVY, x1 - x0 + 0.7, 0.7, 0.7, (x0 + x1) / 2, 4.6, z); sign(text, 14, 1.3, (x0 + x1) / 2, 5.9, z + face * 0.45, face > 0 ? 0 : Math.PI, { bg: "#15324f", sub }); };
    doorX(-130, -12, 12, "GTC 入口 Entrance", "公交/BRT/巴士站台 ⇄ 综合交通中心", -1); doorZ(-80, -72, -48, "出租车上客区", "Taxi", -1); doorZ(80, -72, -48, "网约车上客区", "Ride-hailing", 1);
    doorX(190, 112, 128, "出发大厅入口", "Departures Hall", -1); doorX(190, -168, -152, "到达大厅出口", "Arrivals Exit", -1);
    root.add(S.mesh(MAT.solid()));
    // 情景标识
    sign("投运准备阶段 · 尚未正式开放", 46, 5.5, -139.2, 7.2, 0, -HALF, { bg: "#b45309", sub: "建设及转场观察模式：综合演练 / 设备联调 · 非正式运营" }, this.consOnly);
    sign("综合演练进行中 · 旅客流程未开放", 20, 2.2, 205, 4.4, 0, -HALF, { bg: "#b45309", sub: "值机 / 安检 / 登机系统联调（模拟）" }, this.consOnly);
    sign("演练区域 · 非工作人员请勿入内", 16, 1.8, 262, 3.6, 0, -HALF, { bg: "#b45309" }, this.consOnly);
    const B = new Batch(); for (let z = -28; z <= 28; z += 4) B.box(0xe67e22, 0.25, 1.0, 3.2, 260.5, 0.7, z).box(0xf4f6f8, 0.27, 0.25, 3.2, 260.5, 0.9, z); for (let k = 0; k < 9; k++) B.box(0xe67e22, 0.5, 0.9, 0.5, 212 + k * 5.5, 0.65, 31); this.consOnly.add(B.mesh(MAT.solid()));
    sign("正式投运模拟情景", 30, 3.6, -139.2, 6.4, 0, -HALF, { bg: "#1f6f4a", sub: "游戏中的未来运营模拟 · 不代表现实运营状态" }, this.opOnly);
    root.add(this.consOnly, this.opOnly); this.opOnly.visible = false;
  }
  private buildCabin(): THREE.Group {
    const grp = new THREE.Group(), S = new Batch(), FL = 3.0, r = 1.95, L = 23;
    const arc = (a0: number, len: number, color: number) => { const geo = new THREE.CylinderGeometry(r, r, L, 20, 1, true, a0, len); geo.rotateX(HALF); const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.BackSide })); m.position.set(0, 3.6, 0.5); grp.add(m); };
    arc(Math.PI * 2 - 1.72, 3.44, 0xdfe4ea); arc(2.05, Math.PI * 2 - 4.1, 0xf4f6f8);
    S.box(0x39424e, 3.5, 0.08, L, 0, FL - 0.04, 0.5).box(0x2f6fb0, 0.5, 0.02, L, 0, FL + 0.01, 0.5).box(0xcdd3da, 3.9, 3, 0.15, 0, 4.2, 12).box(0xcdd3da, 3.9, 3, 0.15, 0, 4.2, -11).box(0xfff4dc, 0.25, 0.04, L, 0, 5.52, 0.5);
    for (let z = -10.6; z <= 11.6; z += 0.92) for (const sx of [-1, 1]) {
      S.box(0xdfe4ea, 0.1, 0.62, 0.42, sx * 1.86, 4.2, z)
        .box(0x162636, 0.04, 0.36, 0.24, sx * 1.81, 4.22, z);
    }
    for (const sx of [-1, 1]) {
      S.box(0xe9edf1, 0.9, 0.3, L, sx * 1.25, 5.25, 0.5)
        .box(0x7cc8ff, 0.05, 0.04, L - 0.8, sx * 0.82, 5.14, 0.5);
    }
    let n = 0;
    for (let z = -10; z <= 10.6; z += 0.95) for (const x of [-1.45, -1.0, -0.55, 0.55, 1.0, 1.45]) {
      S.box(0x27496d, 0.4, 0.14, 0.46, x, FL + 0.44, z).box(0x27496d, 0.4, 0.82, 0.1, x, FL + 0.88, z - 0.26).box(0xe9edf1, 0.3, 0.14, 0.03, x, FL + 1.2, z - 0.2);
      n++; const mine = Math.abs(z - 4.25) < 0.4 && x < -1.2; if (!mine && (n * 7919) % 10 < 6) S.box([0x3b6fb5, 0xd65a5a, 0x4c9f70, 0xe0b040, 0x8a8f99, 0xffffff][n % 6], 0.34, 0.5, 0.22, x, FL + 0.78, z - 0.08).box(0xe8b88f, 0.2, 0.24, 0.2, x, FL + 1.18, z - 0.06).box(0x2a2320, 0.21, 0.08, 0.21, x, FL + 1.31, z - 0.07);
    }
    grp.add(S.mesh(MAT.solid())); const lb = label("安全带指示灯 FASTEN SEAT BELT", 1.6, 0.22, { bg: "#1b2733", fg: "#ffcf5c" }); lb.position.set(0, 5.2, 11.9); lb.rotation.y = Math.PI; grp.add(lb);
    return grp;
  }
  private refreshStands() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(); let n = 0;
    STANDS.forEach((st, i) => {
      if (this._mode === "operational" ? (i * 7 + 3) % 5 === 0 : i !== 6 && i !== 12) return; if (st.gate >= 0 && st.gate === this.heroGate && this.hero.visible) return;
      e.set(0, st.ry, 0); q.setFromEuler(e); p.set(st.x, this.scene.gy(st.x, st.z), st.z); m.compose(p, q, s); this.parked.setMatrixAt(n++, m);
    });
    this.parked.count = n; this.parked.instanceMatrix.needsUpdate = true;
  }
  private zones() {
    const c = this.g.sys.crowd; if (!c) return; const op = () => this._mode === "operational", cons = () => this._mode === "construction", y = this.fy;
    const z = (lx: number, lz: number, r: number, n: number, kind: string, when: () => boolean, yy: number | undefined = y) => { const w = this.frame.world(lx, lz); c.addZone({ x: w[0], z: w[1], r, n, kind, when, y: yy }); };
    for (const zc of [40, 100, 160, 220]) { z(234, zc + 9, 9, 9, "traveller", op); z(234, zc, 2.2, 3, "staff", op); }
    z(203, 30, 5, 4, "traveller", op); z(256, 8, 8, 10, "traveller", op); z(266, 0, 6, 5, "staff", op); z(305, 110, 16, 10, "traveller", op); z(305, 210, 16, 9, "traveller", op); z(300, 20, 12, 6, "traveller", op);
    AL.gates.forEach((gx) => { z(gx - 14, 0, 9, 7, "traveller", op); z(gx - 3, 14, 1.6, 2, "staff", op); });
    z(300, -160, 13, 8, "traveller", op); z(300, -225, 13, 7, "traveller", op); z(300, -86, 8, 5, "traveller", op); z(235, -215, 16, 10, "traveller", op); z(-60, 10, 38, 18, "traveller", op); z(-106, 6, 3, 2, "staff", op); z(100, 0, 9, 6, "traveller", op);
    z(-60, -92, 12, 5, "traveller", op, undefined); z(-60, 92, 12, 6, "traveller", op, undefined); z(-144, 0, 10, 8, "traveller", op, undefined); z(182, 120, 6, 5, "traveller", op, undefined); z(182, -160, 6, 5, "traveller", op, undefined);
    z(-60, 0, 30, 7, "staff", cons); z(234, 46, 10, 6, "staff", cons); z(258, 6, 7, 5, "staff", cons); z(300, 60, 14, 4, "staff", cons); z(440, 0, 12, 3, "staff", cons); z(420, 130, 14, 4, "staff", cons, undefined); z(AL.cargo.x - 40, AL.cargo.z, 30, 5, "staff", () => true, undefined);
  }

  // ---------- 航班与订票（模拟航班）
  departures(n = 9): Flight[] { const w = this.g.weather, t = this.trip; return flightBoard(w.date, w.hour, "dep", n).map((f) => (t && f.id === t.f.id ? t.f : f)); }
  arrivals(n = 7): Flight[] { const w = this.g.weather, a = this.arr; return flightBoard(w.date, w.hour, "arr", n, -0.5).map((f) => (a && f.id === a.f.id ? a.f : f)); }
  bookable(ahead = 0.85): Flight[] { const w = this.g.weather; return flightBoard(w.date, w.hour, "dep", 12, ahead).filter((f) => f.time >= w.hour + ahead); }
  get flowActive() { return !!(this.trip || this.arr); }
  get step(): string { const t = this.trip, a = this.arr; if (t) return !t.pass ? "checkin" : !t.secured ? "security" : t.phase === "airside" ? (this.g.weather.hour >= depTime(t.f) - BOARD_OPEN ? "boarding" : "waiting") : t.phase; return a ? "arr:" + a.phase : "none"; }
  book(id?: string): string {
    if (this._mode !== "operational") return "机场处于投运准备阶段，暂无商业航班。请先切换到“正式投运模拟”情景。"; if (this.fl || this.arr) return "当前有进行中的航班流程。"; if (this.trip && this.trip.phase !== "landside" && this.trip.phase !== "airside") return "已在登机途中。";
    const list = this.bookable(), f = id ? list.find((x) => x.id === id) : list[0]; if (!f) return "今日暂无可订的模拟航班（06:00–24:00 运行），可在天气面板调整时间。";
    const keep = this.trip; this.trip = { f: { ...f }, pass: false, bag: "none", secured: keep?.secured ?? false, phase: keep?.phase ?? "landside", via: "", missed: 0, told: 0 };
    this.parkHero(f.gate - 1); this.note(`已预订模拟航班 ${f.no} ${f.airline} → ${f.city}，${fmt(depTime(f))} 起飞，登机口 ${f.gate}。请办理值机。`, "good", 8); notify("航旅行程", `${f.no} 厦门翔安 → ${f.city}　${fmt(depTime(f))} 起飞　登机口 ${f.gate}（模拟航班）`, fmtTime(this.g.weather.hour)); return "ok";
  }
  cancelTrip() { const t = this.trip; if (!t || t.phase === "cabin" || t.phase === "flying") return false; if (t.phase !== "landside") cut(() => this.put(250, 0, -1, 0)); this.trip = null; this.hero.visible = false; this.heroGate = -1; this.refreshStands(); this.note("已取消出发行程。", "warn"); return true; }
  private parkHero(k: number) { const m = this.mover; m.done = true; m.x = STAND_X(k); m.z = 82; m.hx = 0; m.hz = -1; m.v = 0; m.alt = 0; m.pitch = 0; this.hero.visible = true; this.heroGate = k; this.syncHero(0, true); this.refreshStands(); }
  private work(text: string, sec: number, min: number, done: () => void) { this.busy = { t: sec, total: sec, text, min, done }; this.g.player.locked = true; }

  // ---------- 出发流程
  checkIn(kind: "gtc" | "kiosk" | "counter"): boolean {
    const t = this.trip; if (this._mode !== "operational" || this.busy) return false; if (!t) { store.toast("请先在机场面板选择航班。", "warn"); return false; } if (t.pass) return false;
    const q = kind === "gtc" ? AL.gtcKiosk : kind === "kiosk" ? AL.kiosk : AL.checkin; if (!this.near(q, 18)) { store.toast("请先走到值机设备/柜台前。", "warn"); return false; }
    if (this.g.weather.hour > depTime(t.f) - 0.4) { this.note(`${t.f.no} 已截止办理值机（起飞前 25 分钟），为你改签后续航班。`, "warn"); if (!this.rebook(false)) return false; }
    const f = this.trip!.f, queue = kind === "counter" ? (this.has("checkin_queue") ? 9 : 4) + (this.has("belt_fault") ? 4 : 0) : 1.6;
    this.work(kind === "counter" ? `人工柜台办理值机与行李托运${this.has("checkin_queue") ? "（排队中）" : ""}` : "自助值机 · 打印登机牌", queue, kind === "counter" ? queue * 1.6 : 1, () => {
      const tr = this.trip; if (!tr) return; tr.pass = true; tr.via = kind; if (kind === "counter") tr.bag = "checked";
      this.note(`值机完成：${f.no} → ${f.city}，登机口 ${f.gate}，${fmt(depTime(f) - BOARD_OPEN)} 开始登机。${kind === "counter" ? "行李已托运，经传送带进入分拣区。" : "如需托运行李请前往自助行李托运（F），或直接前往安检。"}`, "good", 9);
      notify("电子登机牌", `${f.no} ${f.airline}　厦门翔安 T1 → ${f.city}　登机口 ${f.gate}　${fmt(depTime(f) - BOARD_OPEN)} 登机（模拟）`, fmtTime(this.g.weather.hour));
    });
    return true;
  }
  dropBag(): boolean {
    const t = this.trip; if (!t || !t.pass || t.bag !== "none" || t.secured || this.busy) return false; if (!this.near(AL.bagDrop, 14)) { store.toast("请先走到自助行李托运设备前。", "warn"); return false; }
    const slow = this.has("belt_fault"); this.work(slow ? "行李托运（传送带短时停转，工作人员处置中）" : "自助托运行李 · 称重、贴牌", slow ? 8 : 3, slow ? 8 : 2, () => { if (this.trip) this.trip.bag = "checked"; this.note("行李已托运：经值机岛传送带汇入行李分拣区（模拟）。", "good"); }); return true;
  }
  passSecurity(): boolean {
    const t = this.trip; if (!t || t.secured || this.busy) return false; if (!t.pass) { store.toast("请先办理值机，安检需要登机牌。", "warn"); return false; }
    if (!this.near(AL.security, 20) || this.local[0] > 268) { store.toast("请先走到安检通道入口。", "warn"); return false; }
    const q = this.has("security_queue"); this.work(q ? "安检排队中（通道客流较大）" : "安全检查：证件核验 · 随身行李过检", q ? 11 : 4.5, q ? 14 : 4, () => { const tr = this.trip; if (!tr) return; tr.secured = true; tr.phase = "airside"; this.put(277.5, 0, 1, 0); this.note(`安检通过，已进入候机区。请前往登机口 ${tr.f.gate}（${fmt(depTime(tr.f) - BOARD_OPEN)} 开始登机），可在座椅处按 F 候机。`, "good", 8); }); return true;
  }
  waitBoarding(): boolean {
    const t = this.trip, w = this.g.weather; if (!t || !t.secured || t.phase !== "airside") return false; const open = depTime(t.f) - BOARD_OPEN; if (w.hour >= open) { store.toast("已开始登机，请前往登机口检票。", "info"); return false; }
    cut(() => { this.skip((open - w.hour) * 60 + 0.6); this.note(`候机至 ${fmtTime(w.hour)}：${t.f.no} 开始登机。`, "info"); }); return true;
  }
  shop(k: number): boolean { const g = this.g, s = SHOPS[k]; if (!s || g.money < s[1]) { store.toast("现金不足。", "warn"); return false; } g.addMoney(-s[1], `在「${s[0]}」消费`); this.souvenirs++; return true; }
  boardNow(): boolean {
    const t = this.trip; if (!t || !t.secured || t.phase !== "airside") return false; const k = t.f.gate - 1, h = this.g.weather.hour, dep = depTime(t.f);
    if (!this.near({ x: GATE_X(k), z: 14 }, 14)) { store.toast(`请前往登机口 ${t.f.gate}。`, "warn"); return false; }
    if (h < dep - BOARD_OPEN) { store.toast(`${t.f.no} 将于 ${fmt(dep - BOARD_OPEN)} 开始登机。`, "info"); return false; }
    if (h > dep - BOARD_CLOSE) { this.rebook(true); return false; }
    t.phase = "bridge"; this.note("检票通过，请经登机廊桥进入客舱。", "good", 5); return true;
  }
  rebook(missed: boolean): boolean {
    const t = this.trip; if (!t) return false;
    if (!missed && (t.phase === "bridge" || t.phase === "cabin" || t.phase === "flying" || this.fl)) {
      store.toast("当前已在登机廊桥或客舱中，无法改签。", "warn", 4);
      return false;
    }
    const f = this.bookable(0.6).find((x) => x.id !== t.f.id);
    if (missed) { t.missed++; this.fire("missed"); }
    if (!f) { this.note("今日已无后续模拟航班，行程取消。", "bad"); this.cancelTrip(); return false; }
    t.f = { ...f }; t.told = 0; this.parkHero(f.gate - 1); this.note(`已改签 ${f.no} → ${f.city}，${fmt(depTime(f))} 起飞，登机口 ${f.gate}。`, "warn", 8); return true;
  }
  private enterCabin() {
    const t = this.trip!, g = this.g; t.phase = "cabin";
    cut(() => { this.parkHero(t.f.gate - 1); this.cabin.visible = true; this.ride.label = `航班 ${t.f.no}`; this.syncHero(0, true); g.sys.director.begin(this.ride, true); g.player.camYaw = this.ride.yaw - 1.15; this.lastYaw = this.ride.yaw; this.fl = { kind: "dep", stage: "hold", t: 7 };
      say(`欢迎乘坐${t.f.airline} ${t.f.no} 航班前往${t.f.city}。请系好安全带，舱门即将关闭。`, 6); store.bump(); });
  }
  private syncHero(dt: number, snap = false) {
    const m = this.mover, g = this.g, w = this.frame.world(m.x, m.z), gy = m.alt > 0.5 ? this.y0 - 0.2 : Math.max(g.world.heightAt(w[0], w[1]), 1) + 0.05; this.heroY = snap ? gy : this.heroY + (gy - this.heroY) * Math.min(1, dt * 3);
    const yaw = this.yawOf(m.hx, m.hz), h = this.hero; h.position.set(w[0], this.heroY + m.alt, w[1]); h.rotation.set(-m.pitch, yaw, 0, "YXZ"); h.updateMatrixWorld(true);
    this.ride.pos.copy(h.position); this.ride.yaw = yaw; this.ride.eye.set(-1.45, 4.32, 4.3).applyMatrix4(h.matrixWorld);
    if (!snap && this.fl) g.player.camYaw += wrap(yaw - this.lastYaw); this.lastYaw = yaw;
  }
  private updateFlight(dt: number) {
    const fl = this.fl; if (!fl) return; const g = this.g, i = g.input, steps = i.down("ShiftLeft") || i.down("ShiftRight") ? 4 : 1, m = this.mover, f = (fl.kind === "dep" ? this.trip?.f : this.arr?.f)!;
    if (!f) { this.fl = null; return; }
    if (fl.stage === "hold") {
      fl.t -= dt * steps;
      if (fl.t <= 0) { const t = this.trip!, w = g.weather, dep = depTime(t.f), px = STAND_X(t.f.gate - 1); if (w.hour < dep && dep - w.hour < 3) this.skip((dep - w.hour) * 60); t.phase = "flying"; fl.stage = "move"; fl.t = -1;
        m.start(px, 82, 0, -1, 0, 0, [{ x: px, z: 150, vmax: 5, rev: true, vend: 0, acc: 1 }, { x: 700, z: 150, vmax: 20, vend: 8 }, { x: 700, z: 1000, vmax: 30, vend: 8 }, { x: -300, z: 1000, vmax: 30, vend: 8 }, { x: -300, z: 1119, vmax: 10, vend: 5 }, { x: 3400, z: 1119, vmax: 84, acc: 2.4, fly: true }]); }
    } else if (fl.stage === "move") {
      for (let k = 0; k < steps; k++) m.step(dt);
      if (m.i !== fl.t) { fl.t = m.i; const dep = ["舱门已关闭，飞机开始推出。", "飞机正在滑行，前往南跑道（滑行路线为游戏模拟）。", "", "", "机组请就位，飞机即将起飞。", `${f.no} 起飞。再见，厦门。`], arr = ["", "飞机已着陆厦门翔安国际机场（未来运营模拟情景）。请在座位上坐好。", "飞机正在滑行前往停机位。", "", `即将停靠登机口 ${f.gate}。`]; const s = (fl.kind === "dep" ? dep : arr)[m.i]; if (s) say(s, 5); }
      this.syncHero(dt);
      if (fl.kind === "dep" && (m.done || m.alt > 430)) { this.finishDeparture(); return; }
      if (fl.kind === "arr" && m.done) { fl.stage = "parked"; this.arr!.phase = "parked"; say("飞机已停稳，舱门开启。请带好随身物品，经廊桥下机。", 6); store.bump(); }
    } else if (fl.stage === "parked") { this.syncHero(dt); if (i.hit("KeyE")) this.deplane(); }
    const pr = fl.stage === "parked" ? "E 下机（经廊桥进入到达指廊）" : fl.stage === "hold" ? `航班 ${f.no}　旅客登机中，等待关闭舱门　|　Shift 快进` : `航班 ${f.no}　${m.alt > 1 ? `高度 ${Math.round(m.alt)} m　` : ""}${Math.round(m.v * 3.6)} km/h　|　V 切换舱内/机外视角　Shift 快进`;
    if (this.fl && store.get().prompt !== pr) store.set({ prompt: pr });
  }
  private finishDeparture() {
    const g = this.g, t = this.trip!; this.fl = null;
    cut(() => { const bag = t.bag === "checked"; g.stats.flights++; this.trip = null; this.note(`${t.f.no} 已起飞离开厦门，出发流程完成。`, "good", 8);
      if (this.chainArrival && this._mode === "operational") { g.weather.date = addDays(g.weather.date, 1); g.weather.hour = 15.4; this.startArrival(bag, true); store.toast("（时间流逝）次日返程航班即将降落厦门翔安。", "info", 7); }
      else { g.sys.director.end(); this.cabin.visible = false; this.hero.visible = false; this.heroGate = -1; this.refreshStands(); this.put(-100, 10); } }, 700);
  }

  // ---------- 到达流程
  startArrival(bag = true, direct = false): string {
    if (this._mode !== "operational") return "机场处于投运准备阶段，暂无到达航班。请先切换到“正式投运模拟”情景。"; if (this.fl || this.busy) return "当前有进行中的航班流程。"; if (this.trip) return "请先完成或取消出发行程。";
    const g = this.g, w = g.weather;
    const go = () => {
      if (g.vehicles.current) g.vehicles.exit(true); if (g.sys.director.ride) g.sys.director.end();
      const f = { ...(flightBoard(w.date, w.hour, "arr", 1, 0.02)[0] ?? flightAt(w.date, Math.min(142, Math.ceil(w.hour * 6) & ~1), "arr")) }; f.time = w.hour + 0.07; f.delayMin = 0;
      this.arr = { f, phase: "flying", bag, gotBag: false, bagAt: 0 }; this.hallTold = false; const px = STAND_X(f.gate - 1); this.hero.visible = true; this.heroGate = f.gate - 1; this.cabin.visible = true; this.ride.label = `航班 ${f.no}`;
      this.mover.start(-5200, 1119, 1, 0, 72, 165, [{ x: -2100, z: 1119, vmax: 72, alt1: 0 }, { x: 700, z: 1119, vmax: 72, vend: 9 }, { x: 700, z: 150, vmax: 28, vend: 8 }, { x: px, z: 150, vmax: 20, vend: 5 }, { x: px, z: 82, vmax: 6, vend: 0 }]);
      this.syncHero(0, true); g.sys.director.begin(this.ride, true); g.player.camYaw = this.ride.yaw - 1.15; this.lastYaw = this.ride.yaw; this.fl = { kind: "arr", stage: "move", t: 0 }; this.refreshStands();
      say(`女士们、先生们：${f.no} 航班（${f.city} → 厦门）即将降落厦门翔安国际机场，当地时间 ${fmtTime(w.hour)}。`, 7); store.bump();
    };
    if (direct) go(); else cut(go); return "ok";
  }
  deplane(): boolean {
    const a = this.arr, fl = this.fl; if (!a || a.phase !== "parked" || !fl || fl.stage !== "parked") return false; const g = this.g, k = a.f.gate - 1; fl.stage = "hold"; fl.t = 1e9;
    cut(() => { g.sys.director.end(); this.cabin.visible = false; this.fl = null; a.phase = "concourse"; a.bagAt = g.weather.hour + (a.bag ? (5 + (this.has("bag_delay") ? 14 : 0)) / 60 : 0); this.put(GATE_X(k), 66, 0, -1, this.y0 + bridgeY(66));
      this.note(`已下机。${a.f.intl ? (a.f.region ? "地区航班" : "国际航班") + "旅客请沿到达通道前往边防检查。" : "请沿指廊前往到达通道。"}行李转盘 ${a.f.belt}。`, "info", 8); }); return true;
  }
  enterArrivals(): boolean { const a = this.arr; if (!a || a.phase !== "concourse" || !this.near(AL.arrDoor, 14)) return false; cut(() => { this.put(300, -66, 0, -1); a.phase = "immigration"; }); return true; }
  immigration(): boolean {
    const a = this.arr; if (!a || a.phase !== "immigration" || this.busy || !this.near(AL.immigration, 16)) return false;
    const done = () => { this.put(300, -117, 0, -1); a.phase = a.bag ? "baggage" : "customs"; this.note(a.bag ? `请前往行李转盘 ${a.f.belt} 提取行李。` : "无托运行李，可直接经海关通道前往到达大厅。", "info"); };
    if (a.f.intl) this.work(a.f.region ? "边防检查：查验往来港澳台通行证件" : "边防检查：查验护照与入境信息", 4.5, 5, done); else done(); return true;
  }
  private beltZ(a: Arrival) { return (a.f.belt ?? 1) <= 2 ? -160 : -225; }
  claimBag(): boolean {
    const a = this.arr; if (!a || a.phase !== "baggage" || this.busy || !this.near({ x: 300, z: this.beltZ(a) }, 20)) return false;
    if (!a.bag) { a.phase = "customs"; this.note("无托运行李：请经海关通道前往到达大厅。", "info"); return true; }
    const diffH = (a.bagAt - this.g.weather.hour + 24) % 24;
    const wait = diffH < 12 ? diffH * 60 : 0, slow = this.has("bag_delay");
    this.work(slow ? "等待行李：到达行李装卸延迟" : wait > 0.5 ? "等待行李出包" : "提取行李", slow ? 9 : wait > 0.5 ? 4.5 : 1.5, wait, () => { a.gotBag = true; a.phase = "customs"; this.note(`已在转盘 ${a.f.belt} 取到行李。请经海关通道前往到达大厅。`, "good"); }); return true;
  }
  private passCustoms() {
    const a = this.arr!; a.phase = "hall"; this.g.stats.flights++;
    this.note(a.f.intl ? "海关：经无申报通道通关（模拟：未抽中查验）。已进入到达大厅，请沿步行连廊前往 GTC 选择交通方式。" : "国内到达无需海关查验，已进入到达大厅。请沿步行连廊前往 GTC 选择交通方式。", "good", 9);
  }
  private endArrival() { if (!this.arr) return; this.arr = null; this.hero.visible = false; this.heroGate = -1; this.refreshStands(); store.bump(); }

  // ---------- 地面交通
  quote(id: string, destKey?: string, toAirport = false) {
    const T = TRANSPORT.find((t) => t.id === id); if (!T) return null; const g = this.g, lm = destKey ? g.world.city.landmarks.find((l: any) => l.key === destKey) : null, o = this.frame.world(-60, 0);
    const from = toAirport ? [g.player.pos.x, g.player.pos.z] : o, to = toAirport ? o : lm ? [lm.x, lm.z] : o, km = (Math.hypot(to[0] - from[0], to[1] - from[1]) * 1.35) / 1000, jam = id === "ridehail" && this.has("ridehail_jam");
    return { id, key: destKey ?? "", name: T.name, dest: toAirport ? "翔安机场" : lm?.name ?? "", km, fare: Math.round((T.base + T.perKm * km) * (jam ? 1.3 : 1)), min: Math.round(T.wait * (jam ? 2.5 : 1) + (T.kmh ? (km / T.kmh) * 60 : 0)), jam };
  }
  transportOptions() { return TRANSPORT.map((T) => ({ id: T.id, name: T.name, note: T.note, quotes: T.dests.map((d) => this.quote(T.id, d)!).filter(Boolean) })); }
  takeTransport(id: string, destKey?: string): string {
    const g = this.g, T = TRANSPORT.find((t) => t.id === id); if (!T) return "未知交通方式";
    if (this._mode !== "operational") return "投运准备阶段：地面交通服务尚未开放（可在机场面板切换情景）。"; const l = this.local; if (Math.hypot(l[0] + 60, l[1]) > 260 || this.fl || this.busy) return "请先到 GTC 综合交通中心。";
    if (this.trip && this.trip.phase !== "landside") return "你已通过安检，请先完成或取消出发行程。";
    if (id === "metro") { const crowd = this.has("metro_crowd"); cut(() => { if (crowd) { this.skip(10); store.toast("地铁站厅客流过大，限流排队约 10 分钟后进站。", "warn", 6); } this.lastTransport = id; this.endArrival(); g.sys.metro.enterStation("翔安机场"); }); return "ok"; }
    if (id === "private") { const w = this.frame.world(-78, 104); g.vehicles.spawn("car", w[0], w[1], this.yawOf(-1, 0)); this.lastTransport = id; this.endArrival(); cut(() => { this.put(-78, 100.5, 0, 1, this.y0); store.toast("亲友的车停在 GTC 南侧上客区：E 上车，可在地图（M）选择目的地后按 G 开启导航辅助驾驶。", "info", 8); }); return "ok"; }
    const q = this.quote(id, destKey ?? T.dests[0]), lm = g.world.city.landmarks.find((x: any) => x.key === (destKey ?? T.dests[0])); if (!q || !lm) return "未找到目的地。"; if (g.money < q.fare) return `现金不足（需 ¥${q.fare}）。`;
    cut(() => { g.addMoney(-q.fare, `${T.name} → ${lm.name}`); this.skip(q.min); const hit = g.world.nearestRoad(lm.x, lm.z, "foot", 400); this.lastTransport = id; this.endArrival(); g.player.teleport(hit ? hit.x : lm.x, hit ? hit.z : lm.z);
      store.toast(`乘坐${T.name}抵达 ${lm.name}：约 ${q.km.toFixed(1)} km，用时 ${q.min} 分钟（线路与票价为游戏模拟）。`, "good", 8); }, 500); return "ok";
  }
  goToAirport(id = "taxi"): string {
    const g = this.g, T = TRANSPORT.find((t) => t.id === id); if (!T || id === "metro" || id === "private") return "请选择出租车、网约车或巴士。"; if (g.player.locked || this.fl) return "当前无法出发。";
    const bus = id !== "taxi" && id !== "ridehail"; if (bus && this._mode !== "operational") return "投运准备阶段：机场公交/巴士线路尚未开行（模拟情景下可用）。";
    if (bus && !T.dests.some((k) => { const lm = g.world.city.landmarks.find((x: any) => x.key === k); return lm && Math.hypot(lm.x - g.player.pos.x, lm.z - g.player.pos.z) < 1500; })) return `${T.name}（模拟线路）仅在以下地点附近设站：${T.dests.map((k) => g.world.city.landmarks.find((x: any) => x.key === k)?.name).join("、")}。`;
    const q = this.quote(id, undefined, true)!; if (g.money < q.fare) return `现金不足（需 ¥${q.fare}）。`;
    cut(() => { g.addMoney(-q.fare, `${T.name} → 翔安机场`); this.skip(q.min); if (bus) this.put(-137, 4, 1, 0, this.y0); else this.put(184, 120, 1, 0, this.y0);
      store.toast(`已乘${T.name}抵达翔安机场${bus ? " GTC 站台" : " T1 出发车道边"}：约 ${q.km.toFixed(1)} km，${q.min} 分钟。${this._mode === "construction" ? "机场处于投运准备阶段，尚未正式开放。" : ""}`, "good", 8); }, 500); return "ok";
  }
  enterExperience() { cut(() => { this.put(-112, 0, 1, 0); store.set({ panel: "airport" }); this.g.input.unlock(); }); }

  // ---------- 动态事件（模拟事件库）
  fire(id: string): boolean {
    const ev = EVENTS.find((e) => e.id === id); if (!ev || this._mode !== "operational") return false; const t = this.trip, live = !!t && (t.phase === "landside" || t.phase === "airside"); let text = `${ev.name}：${ev.desc}`;
    if (id === "delay" && live && t!.f.delayMin < 60) { t!.f.delayMin += 20; t!.told = 0; text = `航班延误：${t!.f.no} 因流量控制延误，预计 ${fmt(depTime(t!.f))} 起飞，登机时间顺延。`; say(`旅客请注意：${t!.f.no} 次航班延误，预计起飞时间 ${fmt(depTime(t!.f))}。`, 6); }
    else if (id === "gate_change" && live) { t!.f.gate = (t!.f.gate % 5) + 1; this.parkHero(t!.f.gate - 1); text = `登机口变更：${t!.f.no} 改至登机口 ${t!.f.gate}，请留意航显。`; say(`旅客请注意：${t!.f.no} 次航班登机口变更为 ${t!.f.gate} 号。`, 6); }
    else if (id === "staff") for (const e of this.events) e.left *= 0.3;
    this.events = this.events.filter((e) => e.ev.id !== id); this.events.push({ ev, left: ev.sec || 25 });
    this.note(text, id === "staff" || id === "boarding" ? "info" : "warn", 7); notify("机场运行（模拟）", text, fmtTime(this.g.weather.hour)); return true;
  }

  // ---------- 交互点
  private register() {
    const g = this.g, A = AL, op = () => this._mode === "operational", closed = (what: string) => `${what}：投运准备阶段（设备联调/演练中），未对旅客开放。机场面板可切换“正式投运模拟”。`;
    const add = (id: string, lx: number, lz: number, r: number, key: "KeyE" | "KeyF", prompt: () => string | null, act: () => void) => g.addInteract({ id: "apt:" + id, pos: this.P(lx, lz), r, key, prompt, act });
    const panel = () => { store.set({ panel: "airport" }); g.input.unlock(); };
    const ck = (kind: "gtc" | "kiosk" | "counter", name: string, lx: number, lz: number, r: number) => add(kind, lx, lz, r, "KeyE", () => { if (!op()) return closed(name); const t = this.trip; return !t ? `E ${name}：选择航班（打开机场面板）` : !t.pass ? `E ${name}：${t.f.no} → ${t.f.city}${kind === "counter" && this.has("checkin_queue") ? "（柜台排队中）" : ""}` : null; }, () => { if (!op()) return; if (!this.trip) panel(); else this.checkIn(kind); });
    ck("gtc", "GTC 自助值机", A.gtcKiosk.x, A.gtcKiosk.z - 3, 7); ck("kiosk", "自助值机", A.kiosk.x - 3, A.kiosk.z, 8); ck("counter", "人工柜台值机 + 行李托运（A 岛）", A.checkin.x, A.checkin.z, 9);
    add("bagdrop", A.bagDrop.x, A.bagDrop.z - 3, 7, "KeyF", () => { const t = this.trip; return op() && t && t.pass && t.bag === "none" && !t.secured ? "F 自助托运行李（可选）" : null; }, () => this.dropBag());
    add("security", 262, 0, 13, "KeyE", () => { if (this.local[0] > 268) return null; if (!op()) return closed("安检"); const t = this.trip; if (!t) return "安检通道：仅限持登机牌旅客（先在机场面板选择航班并值机）"; if (t.secured) return null; return t.pass ? `E 进入安检${this.has("security_queue") ? "（排队较长）" : ""}${t.bag === "none" ? "　未托运的行李将随身过检" : ""}` : "安检需要登机牌：请先办理值机"; }, () => this.passSecurity());
    const seat = (id: string, lx: number, lz: number, r: number, gate: number) => add(id, lx, lz, r, "KeyF", () => { const t = this.trip; if (!t || !t.secured || t.phase !== "airside" || (gate && t.f.gate !== gate)) return null; const open = depTime(t.f) - BOARD_OPEN; return g.weather.hour < open ? `F 坐下候机（快进到 ${fmt(open)} 开始登机）` : null; }, () => this.waitBoarding());
    seat("seat", 304, 60, 14, 0); A.gates.forEach((gx, k) => seat("seat" + k, gx - 16, 10, 9, k + 1));
    SHOPS.forEach((s, k) => add("shop" + k, 280.5, 80 + k * 44, 6, "KeyF", () => `F 在「${s[0]}」消费 ¥${s[1]}`, () => this.shop(k)));
    for (let k = 0; k < 5; k++) add("gate" + k, GATE_X(k), 16, 7, "KeyE", () => {
      const t = this.trip; if (!op()) return closed(`登机口 ${k + 1}`); if (!t || !t.secured || t.phase !== "airside") return null; if (t.f.gate !== k + 1) return `您的航班 ${t.f.no} 在登机口 ${t.f.gate}`;
      const h = g.weather.hour, dep = depTime(t.f); return h < dep - BOARD_OPEN ? `登机口 ${k + 1}：${t.f.no} 将于 ${fmt(dep - BOARD_OPEN)} 开始登机` : h > dep - BOARD_CLOSE ? "E 已结束登机 —— 办理改签" : `E 检票登机：${t.f.no} → ${t.f.city}`; }, () => { if (this.trip?.f.gate === k + 1) this.boardNow(); });
    add("arrdoor", A.arrDoor.x, A.arrDoor.z + 2, 9, "KeyE", () => (this.arr?.phase === "concourse" ? "E 进入到达通道（单向，仅限到达旅客）" : this.trip ? "到达通道仅限到达旅客" : null), () => this.enterArrivals());
    add("immig", 300, -100, 12, "KeyE", () => { const a = this.arr; return a?.phase === "immigration" ? (a.f.intl ? `E 办理入境边检（${a.f.region ? "地区" : "国际"}航班）` : "E 国内到达：直接通行") : null; }, () => this.immigration());
    for (const zc of [-160, -225]) add("belt" + zc, 300, zc + 8, 12, "KeyE", () => { const a = this.arr; if (!a || a.phase !== "baggage") return null; if (this.beltZ(a) !== zc) return `您的行李在转盘 ${a.f.belt}（${zc === -160 ? "前方" : "后方"}转盘）`; const w = (a.bagAt - g.weather.hour) * 60; return !a.bag ? "E 无托运行李，前往出口" : w > 0.5 ? `E 等待行李（转盘 ${a.f.belt}，约 ${Math.ceil(w)} 分钟）` : `E 提取行李（转盘 ${a.f.belt}）`; }, () => this.claimBag());
    add("customs", 277, -250, 9, "KeyE", () => { const a = this.arr; return a?.phase === "customs" ? "海关通道：沿无申报通道直接步行通过 →" : a?.phase === "baggage" ? "请先提取行李" : null; }, () => {});
    add("transport", A.transport.x + 4, A.transport.z, 8, "KeyE", () => (op() ? "E 地面交通服务台：选择离场交通方式" : closed("地面交通服务台")), () => { if (op()) panel(); });
    add("info", -60, 3.5, 6, "KeyF", () => "F 问讯：机场面板（运营情景 / 航班 / 公开规划参数）", panel);
    const cw = this.frame.world(A.cargo.x - 120, A.cargo.z - 68), cy = Math.max(g.world.heightAt(cw[0], cw[1]), 1), pub: any = CONFIG.airport.public;
    g.addInteract({ id: "apt:cargo", pos: new THREE.Vector3(cw[0], cy, cw[1]), r: 30, key: "KeyF", prompt: () => "F 机场货运区说明", act: () => store.toast(`机场货运区为游戏模拟布局；公开规划参数：年货邮吞吐量 ${(pub.cargoTonsPerYear / 10000).toFixed(0)} 万吨。快递职业可在此接“机场货运区 → 翔安周边”订单（Tab）。`, "info", 9) });
  }

  // ---------- 室内引导
  guideKey(): boolean { const g = this.g; if (!this.flowActive || this.fl || g.vehicles.current || g.nav.route || !this.inside(this.local[0], this.local[1], 80)) return false; this.autoGuide = !this.autoGuide; store.toast(this.autoGuide ? "机场室内引导已开启：自动步行到下一步位置（到达后按提示键交互）。" : "机场室内引导已关闭。", "info", 3); return true; }
  route(): number[][] | null {
    const t = this.trip, a = this.arr, l = this.local, A = AL, pts: number[][] = [];
    // 门洞途经点：只有尚未对准门洞（离门较远或横向偏出）时才需要，对准后直接走向下一点，避免在门口来回
    const off = Math.abs(l[1]) > 8;
    const toT1 = () => { if (l[0] < 10 && (l[0] < 5 || off)) pts.push([6, 0]); if (l[0] < 192) pts.push([194, 0]); };
    if (t) { const bx = GATE_X(t.f.gate - 1);
      if (t.phase === "landside") { if (!t.pass && l[0] < 8 && l[0] > -130) return [[A.gtcKiosk.x, A.gtcKiosk.z - 3.5]]; toT1(); pts.push(t.pass ? [259, 0] : [A.kiosk.x - 3.5, A.kiosk.z]); return pts; }
      if (t.phase === "airside") { if (l[0] < 331 && Math.abs(l[1]) > 17) pts.push([300, 0]); if (l[0] < 331) pts.push([334, 0]); if (l[0] < bx - 6) pts.push([bx - 4, 6]); pts.push([bx, 16]); return pts; }
      if (t.phase === "bridge") return l[1] < 16 ? [[bx, 16.5], [bx, 69]] : [[bx, 69]];
      return null; }
    if (a) { const bx = GATE_X(a.f.gate - 1);
      if (a.phase === "concourse") { if (l[1] > 16.5) pts.push([bx, 14]); if (l[0] > 330 && (l[0] > 336 || Math.abs(l[1]) > 12)) pts.push([334, 0]); if (l[0] > 303) pts.push([300, 0]); pts.push([300, -53]); return pts; }
      if (a.phase === "immigration") return [[300, -101]]; if (a.phase === "baggage") return [[300, this.beltZ(a) + 8]];
      if (a.phase === "customs") { if (Math.abs(l[1] + 250) > 5 && l[0] > 272) pts.push([286, -250]); pts.push([264, -250]); return pts; }
      if (a.phase === "hall") { if (l[0] > 190 && (l[0] > 198 || off)) pts.push([196, 0]); if (l[0] > 8) pts.push([4, 0]); pts.push([-101, 0]); return pts; } }
    return null;
  }

  // ---------- 航显与任务卡
  private updateFids() {
    const g = this.g, h = g.weather.hour, S = this.scene.fids, cols = [0.02, 0.14, 0.33, 0.62, 0.75], Y = "#ffd98a", W = "#ffffff", t = this.trip, a = this.arr;
    if (this._mode !== "operational") {
      const test: (string | [string, string?, number?])[] = [["投运准备阶段 · 航显系统联调", "#ffb454", 1.05], ["TEST 001　综合演练模拟航班　— —", "#9fb4c8"], ["TEST 002　行李系统联调　— —", "#9fb4c8"], ["尚未正式开放 · 暂无商业航班", "#ff8a7a"]];
      S.land.set(test); S.air.set(test); S.arr.set(test); S.gtc.set([["GTC 综合交通中心", W, 1.1], ["投运准备阶段 · 交通接驳演练", "#ffb454"], ["地铁机场延伸段：未运营", "#ff8a7a"]]); S.belt.set([["行李转盘 · 系统联调", "#9fb4c8"]]); S.gate.forEach((d, k) => d.set([[`登机口 ${k + 1}`, W, 1.2], ["设备联调中", "#ffb454"]])); return;
    }
    const row = (f: Flight): [string, string] => { const st = flightStatus(f, h), mine = (t && f.id === t.f.id) || (a && f.id === a.f.id); return [`${fmt(f.time)}\t${f.no}\t${f.city}\t${f.kind === "dep" ? f.gate : f.belt}\t${st}${mine ? " ◀" : ""}`, mine ? "#7dffb0" : /延误|结束/.test(st) ? "#ff8a7a" : /登机|到达/.test(st) ? "#7dd3ff" : Y]; };
    const dep = this.departures(8), ar = this.arrivals(6);
    const head = (s: string): [string, string, number] => [`${s}　${fmtTime(h)}　模拟航班`, W, 0.95];
    S.land.set([head("出发 Departures"), ["计划\t航班\t目的地\t登机口\t状态", "#9fb4c8"], ...dep.map(row)], { cols }); S.air.set([head("出发 Departures"), ["计划\t航班\t目的地\t登机口\t状态", "#9fb4c8"], ...dep.slice(0, 7).map(row)], { cols });
    S.arr.set([head("到达 Arrivals"), ["计划\t航班\t始发地\t转盘\t状态", "#9fb4c8"], ...ar.map(row)], { cols });
    S.gtc.set([head("GTC 出发航班"), ...dep.slice(0, 5).map(row), [this.has("metro_crowd") ? "地铁站厅限流中 · 建议改乘 BRT/公交" : this.has("ridehail_jam") ? "网约车上客区拥堵 · 候车时间延长" : "地铁 3/4 号线 · BRT · 公交 · 出租车 · 网约车 · 巴士", this.has("metro_crowd") || this.has("ridehail_jam") ? "#ff8a7a" : "#7dd3ff", 0.8]], { cols });
    S.gate.forEach((d, k) => { const f = t && t.f.gate === k + 1 ? t.f : dep.find((x) => x.gate === k + 1 && (!t || x.id !== t.f.id)); d.set(f ? [[`登机口 ${k + 1}　${f.no}`, W, 1.1], [`${f.city}　${fmt(depTime(f))}`, Y], [flightStatus(f, h), "#7dd3ff"]] : [[`登机口 ${k + 1}`, W, 1.2], ["— —", Y]]); });
    S.belt.set(a && (a.phase === "baggage" || a.phase === "immigration") ? [[`转盘 ${a.f.belt}　${a.f.no} ${a.f.city}`, W], [!a.bag ? "— —" : h < a.bagAt ? (this.has("bag_delay") ? "行李延误 · 装卸中" : "行李即将到达") : "行李已到达 · 请提取", h < a.bagAt ? "#ffb454" : "#7dffb0"]] : [[`转盘 1–4`, W], [ar[0] ? `${ar[0].no} ${ar[0].city}` : "— —", Y]]);
  }
  private updateTask() {
    const t = this.trip, a = this.arr, g = this.g; if (g.sys.jobs?.active) { this.taskOn = false; return; }
    if (!t && !a) { if (this.taskOn) { store.set({ task: null }); this.taskOn = false; } return; }
    const ck = (b: boolean, s: string, cur: boolean) => `${b ? "✔" : cur ? "▶" : "○"} ${s}`; let title = "", lines: string[] = [], timer = "";
    if (t) { const dep = depTime(t.f), st = this.step, on = t.phase === "cabin" || t.phase === "flying"; title = `出发 ${t.f.no} → ${t.f.city}`; timer = on ? "已登机" : g.weather.hour < dep - BOARD_OPEN ? `登机 ${fmt(dep - BOARD_OPEN)}` : `截止 ${fmt(dep - BOARD_CLOSE)}`;
      lines = [ck(t.pass, "值机（GTC 自助 / T1 自助 / A 岛人工柜台）", st === "checkin"), ck(t.bag === "checked", "行李托运（可选）", false), ck(t.secured, "安检", st === "security"), ck(t.phase !== "landside" && t.phase !== "airside", `候机 → 登机口 ${t.f.gate} 检票`, st === "waiting" || st === "boarding"), ck(on, "经廊桥登机 · 起飞", st === "bridge"), "G 室内自动步行引导"]; }
    else if (a) { const i = ["flying", "parked", "concourse", "immigration", "baggage", "customs", "hall"].indexOf(a.phase); title = `到达 ${a.f.no} ${a.f.city} → 厦门`; timer = `转盘 ${a.f.belt}`;
      lines = [ck(i > 1, "降落 · 滑行 · 下机", i <= 1), ck(i > 2, "指廊 → 到达通道", i === 2), ck(i > 3, a.f.intl ? "边防检查（国际/地区）" : "边检（国内到达直接通行）", i === 3), ck(i > 4, a.bag ? "行李提取" : "无托运行李", i === 4), ck(i > 5, a.f.intl ? "海关" : "出口通道", i === 5), ck(false, "到达大厅 → GTC 选择交通", i === 6)]; }
    store.set({ task: { title, lines, timer } }); this.taskOn = true;
  }
  info() {
    const g = this.g, h = g.weather.hour, t = this.trip, a = this.arr, op = this._mode === "operational", l = this.local;
    const row = (f: Flight) => ({ id: f.id, time: fmt(f.time), est: fmt(depTime(f)), no: f.no, airline: f.airline, city: f.city, gate: f.gate, belt: f.belt, intl: f.intl, region: f.region, delay: f.delayMin, status: flightStatus(f, h) });
    return { mode: this._mode, step: this.step, trip: t ? { ...row(t.f), pass: t.pass, bag: t.bag, secured: t.secured, phase: t.phase, boardAt: fmt(depTime(t.f) - BOARD_OPEN), closeAt: fmt(depTime(t.f) - BOARD_CLOSE) } : null, arr: a ? { ...row(a.f), phase: a.phase, bag: a.bag } : null,
      departures: op ? this.departures(9).map(row) : [], arrivals: op ? this.arrivals(7).map(row) : [], bookable: op ? this.bookable().slice(0, 6).map(row) : [], events: this.events.map((e) => ({ id: e.ev.id, name: e.ev.name, desc: e.ev.desc, left: Math.ceil(e.left) })), library: EVENTS, log: this.log.slice(0, 8),
      public: CONFIG.airport.public as any, transport: this.transportOptions(), atGtc: Math.hypot(l[0] + 60, l[1]) < 260, atAirport: this.inside(l[0], l[1], 400), distKm: Math.hypot(l[0], l[1]) / 1000, inFlight: !!this.fl, autoGuide: this.autoGuide };
  }

  // ---------- 每帧
  private slowed = false;
  update(dt: number) {
    const g = this.g, p = g.player, l = this.local, near = Math.abs(l[0] - 300) < 7000 && Math.abs(l[1]) < 7000;
    this.scene.root.visible = near || !!this.fl;
    if (!near && !this.fl && !this.flowActive) { this.prev = l; if (this.autoGuide) { this.autoGuide = false; g.walkTarget = null; } return; }
    if (near || this.fl) this.ensureNearAssets();
    this.indoor = !this.fl && this.inside(l[0], l[1]) && Math.abs(p.pos.y - this.fy) < 5;
    // 航站楼内放慢时间流速，避免步行一趟流程耗去数小时游戏时间
    const slow = this.flowActive && !this.fl && this.inside(l[0], l[1], 80) && g.sys.metro?.state !== "riding";
    if (slow) { g.weather.timeScale = 8; this.slowed = true; } else if (this.slowed) { this.slowed = false; if (g.sys.metro?.state !== "riding") g.weather.timeScale = CONFIG.time.secondsPerRealSecond; }
    const v = g.vehicles.current;
    if (v) { const vl = this.frame.local(v.pos.x, v.pos.z); if (this.inside(vl[0], vl[1], 1.2)) { if (this.vprev && !this.inside(this.vprev[0], this.vprev[1], 1.2)) { const w = this.frame.world(this.vprev[0], this.vprev[1]); v.pos.x = w[0]; v.pos.z = w[1]; v.speed = 0; g.vehicles.sync(v); store.toast("车辆不能驶入航站楼 / GTC，请停在车道边后步行进入。", "warn", 3); } } else this.vprev = vl; } else this.vprev = null;
    if (this.busy) { const b = this.busy, k = g.input.down("ShiftLeft") || g.input.down("ShiftRight") ? 4 : 1; b.t -= dt * k; const f = 1 - Math.max(0, b.t) / b.total, pr = `${b.text}　${"█".repeat(Math.round(f * 12)).padEnd(12, "░")}　Shift 快进`; if (store.get().prompt !== pr) store.set({ prompt: pr });
      if (b.t <= 0) { this.busy = null; p.locked = false; this.skip(b.min); b.done(); store.bump(); } }
    this.updateFlight(dt);
    const t = this.trip, a = this.arr, h = g.weather.hour, op = this._mode === "operational";
    if (t && op && !this.busy) { const dep = depTime(t.f), live = t.phase === "landside" || t.phase === "airside";
      if (t.phase === "bridge" && l[1] > 66.5 && this.bridgeAt(l[0], l[1]) === t.f.gate - 1) this.enterCabin();
      else if (live && !t.f.id.includes(g.weather.date)) this.rebook(true);
      else if (live && t.told < 1 && h >= dep - BOARD_OPEN && h < dep - BOARD_CLOSE) { t.told = 1; say(`前往${t.f.city}的旅客请注意：您乘坐的 ${t.f.no} 次航班现在开始登机，请到 ${t.f.gate} 号登机口登机。`, 7); this.fire("boarding"); }
      else if (live && t.told < 2 && h >= dep - BOARD_CLOSE) { t.told = 2; say(`${t.f.no} 次航班已结束登机。`, 5); this.note(`${t.f.no} 已结束登机。未登机旅客请到登机口或机场面板办理改签。`, "warn", 8); }
      else if (live && h > dep + 0.03) this.rebook(true); }
    if (a) { if (a.phase === "customs" && l[0] < 267.5 && l[1] > -260 && l[1] < -240) this.passCustoms();
      else if (a.phase === "hall" && l[0] < 9 && l[0] > -130 && Math.abs(l[1]) < 80) { this.note("到达流程完成：已抵达 GTC。请在地面交通服务台（E）选择地铁、BRT、公交、出租车、网约车、巴士或私家车离场。", "good", 10); this.endArrival(); } }
    for (const e of this.events) e.left -= dt; if (this.events.some((e) => e.left <= 0)) { this.events = this.events.filter((e) => e.left > 0); store.bump(); }
    this.evT -= dt;
    if (this.evT <= 0 && this.inside(l[0], l[1], 900)) { this.evT = 40 + Math.random() * 40; const pool = ["delay", "gate_change", "checkin_queue", "security_queue", "belt_fault", "bag_delay", "metro_crowd", "ridehail_jam", "staff"];
      if (op) this.fire(this.events.some((e) => e.ev.sec > 60) && Math.random() < 0.5 ? "staff" : pool[(Math.random() * pool.length) | 0]);
      else { const ev = EVENTS[(Math.random() * EVENTS.length) | 0]; this.note(`综合演练科目（模拟）：${ev.name} —— ${ev.desc}`, "info", 7); } }
    // 北跑道环境航班（仅正式投运模拟情景）
    const am = this.ambM;
    if (op && near) { if (am.done) { this.amb.visible = false; this.ambT -= dt; if (this.ambT <= 0) { this.ambT = 45 + Math.random() * 40; const N = AL.runwayN; if (Math.random() < 0.5) am.start(N.x0 + 80, N.z, 1, 0, 0, 0, [{ x: N.x1 + 2600, z: N.z, vmax: 84, acc: 2.4, fly: true }]); else am.start(N.x0 - 3300, N.z, 1, 0, 72, 170, [{ x: N.x0 + 300, z: N.z, vmax: 72, alt1: 0 }, { x: N.x1 - 250, z: N.z, vmax: 72, vend: 6 }]); this.amb.visible = true; } }
      else { am.step(dt); const w = this.frame.world(am.x, am.z), gy = am.alt > 0.5 ? this.y0 - 0.2 : Math.max(g.world.heightAt(w[0], w[1]), 1) + 0.05; this.ambY = this.ambY ? this.ambY + (gy - this.ambY) * Math.min(1, dt * 3) : gy; this.amb.position.set(w[0], this.ambY + am.alt, w[1]); this.amb.rotation.set(-am.pitch, this.yawOf(am.hx, am.hz), 0, "YXZ"); if (am.alt > 500) am.done = true; } }
    this.fidsT -= dt; if (this.fidsT <= 0) { this.fidsT = 1.2; this.updateFids(); }
    this.taskT -= dt; if (this.taskT <= 0) { this.taskT = 0.4; this.updateTask(); }
    // 引导光标与自动步行
    const pts = !this.fl && !this.busy && op ? this.route() : null, cur = this.local;
    if (pts && pts.length) { const end = pts[pts.length - 1], w = this.frame.world(end[0], end[1]), by = this.bridgeAt(end[0], end[1]) >= 0 ? this.y0 + bridgeY(end[1]) : this.fy; this.beacon.visible = true; this.beacon.position.set(w[0], by + 1.6 + Math.sin(performance.now() / 300) * 0.15, w[1]);
      const nx = pts[0], d = Math.hypot(nx[0] - cur[0], nx[1] - cur[1]), tw = this.frame.world(nx[0], nx[1]); if (this.autoGuide) { g.walkTarget = !p.locked && (pts.length > 1 || d > 1.2) ? { x: tw[0], z: tw[1], run: true } : null; this.guiding = true; } else if (this.guiding) { g.walkTarget = null; this.guiding = false; } }
    else { this.beacon.visible = false; if (this.autoGuide || this.guiding) { g.walkTarget = null; this.guiding = false; } if (!this.flowActive) this.autoGuide = false; }
    this.prev = this.local;
  }
}
