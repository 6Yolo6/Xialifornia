// 交通 AI：沿真实路网行驶的实例化社会车辆与骑手、路口信号灯（OSM traffic_signals 节点）、跟车与拥堵。
import * as THREE from "three";
import type { Game } from "../game/Game";
import type { QualityPreset } from "../game/config";
import { env } from "../game/env";
import { F, Mode } from "../world/WorldData";

export interface Agent {
  a: number; b: number; way: number; t: number; len: number; v: number; vmax: number;
  x: number; y: number; z: number; dx: number; dz: number; yaw: number; pitch: number;
  kind: number; col: number; alive: boolean; hold: number; lane: number; laneOff: number;
  yieldT: number; stop: boolean; stuckT: number;
}
export interface TrafficHitResult {
  hit: boolean;
  pushX: number;
  pushZ: number;
  nx: number;
  nz: number;
  relImpact: number;
  otherVx: number;
  otherVz: number;
  isHeavy: boolean;
}
const CAR_HALF_LEN = 2.18, CAR_HALF_WID = 0.92;
const RIDER_HALF_LEN = 0.85, RIDER_HALF_WID = 0.42;
const CAR_COLS = [0xf2f2f2, 0x1d1f23, 0x8d949c, 0xb3261e, 0x1f4e9c, 0xe8c31a, 0x2e7d5b, 0xffffff, 0x565b63];
const RIDER_COLS = [0xf6c21c, 0x1f7ae0, 0xf6c21c, 0x2fb37a, 0xe8541d]; // 黄/蓝骑手箱为主

function merged(parts: [THREE.BufferGeometry, number[]][]) {
  let n = 0; const ps = parts.map(([g, c]) => [g.toNonIndexed(), c] as const); for (const [g] of ps) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const [g, c] of ps) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); for (let i = 0; i < g.attributes.position.count; i++) col.set(c, (o + i) * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); out.setAttribute("color", new THREE.BufferAttribute(col, 3)); return out;
}
const bx = (w: number, h: number, d: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };

export class Traffic {
  name = "traffic"; cars: Agent[] = []; riders: Agent[] = []; count = 0; jam = 0;
  private carMesh: THREE.InstancedMesh; private riderMesh: THREE.InstancedMesh; private lampMesh: THREE.InstancedMesh; private sirenMesh: THREE.InstancedMesh; private sigNS: THREE.InstancedMesh; private sigEW: THREE.InstancedMesh;
  private maxCars = 60; private maxRiders = 30; private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private s1 = new THREE.Vector3(1, 1, 1); private p = new THREE.Vector3(); private c = new THREE.Color();
  private sigCell = new Map<number, number[]>(); private sig: number[][]; private spawnT = 0; private sigT = 0; private target = 30;
  private bumpCd = 0;
  private _obbOut = { nx: 0, nz: 0, pen: 0 };
  private _hitRes: TrafficHitResult = { hit: false, pushX: 0, pushZ: 0, nx: 0, nz: 0, relImpact: 0, otherVx: 0, otherVz: 0, isHeavy: true };

  constructor(private g: Game) {
    const W: number[] = [1, 1, 1], K = [0.07, 0.08, 0.1], G = [0.12, 0.17, 0.22];
    // 车轮底面严格贴合局部 y = 0（避免浮空或埋入路面）
    const car = merged([[bx(1.8, 0.62, 4.3, 0, 0.62, 0), W], [bx(1.6, 0.52, 2.2, 0, 1.18, -0.2), G], [bx(1.84, 0.44, 0.56, 0, 0.22, 1.3), K], [bx(1.84, 0.44, 0.56, 0, 0.22, -1.3), K]]);
    const rider = merged([[bx(0.14, 0.42, 0.42, 0, 0.21, 0.52), K], [bx(0.14, 0.42, 0.42, 0, 0.21, -0.52), K], [bx(0.3, 0.28, 1.4, 0, 0.46, 0), K], [bx(0.42, 0.6, 0.26, 0, 1.25, -0.1), W], [bx(0.24, 0.24, 0.24, 0, 1.72, -0.1), [1.5, 1.1, 0.9]], [bx(0.46, 0.42, 0.44, 0, 1.05, -0.62), W], [bx(0.3, 0.5, 0.2, 0, 0.75, -0.1), K]]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.carMesh = new THREE.InstancedMesh(car, mat, this.maxCars); this.riderMesh = new THREE.InstancedMesh(rider, mat, this.maxRiders);
    const lamp = merged([[bx(0.3, 0.14, 0.08, -0.6, 0.68, 2.16), W], [bx(0.3, 0.14, 0.08, 0.6, 0.68, 2.16), W], [bx(0.3, 0.12, 0.08, -0.6, 0.70, -2.16), [1, 0.08, 0.05]], [bx(0.3, 0.12, 0.08, 0.6, 0.70, -2.16), [1, 0.08, 0.05]]]);
    this.lampMesh = new THREE.InstancedMesh(lamp, new THREE.MeshBasicMaterial({ vertexColors: true }), this.maxCars);
    const siren = merged([[bx(0.46, 0.15, 0.22, -0.26, 1.52, -0.15), [1, 1, 1]], [bx(0.46, 0.15, 0.22, 0.26, 1.52, -0.15), [1, 1, 1]]]);
    this.sirenMesh = new THREE.InstancedMesh(siren, new THREE.MeshBasicMaterial(), 16);
    for (const m of [this.carMesh, this.riderMesh, this.lampMesh, this.sirenMesh]) { m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.scene.add(m); }
    // 信号灯
    this.sig = g.world.city.signals; const n = this.sig.length, pole = new THREE.InstancedMesh(merged([[bx(0.22, 6, 0.22, 0, 3, 0), [0.2, 0.22, 0.25]], [bx(0.7, 1.5, 0.7, 0, 6.4, 0), [0.1, 0.1, 0.11]]]), mat, n);
    const lm = new THREE.MeshBasicMaterial(); this.sigNS = new THREE.InstancedMesh(bx(0.4, 0.4, 0.78, 0, 6.6, 0), lm, n); this.sigEW = new THREE.InstancedMesh(bx(0.78, 0.4, 0.4, 0, 6.1, 0), lm, n);
    this.sig.forEach((s, i) => { const sx = s[0] + 5, sz = s[1] + 5, y = g.world.surfaceAt(sx, sz, g.world.heightAt(sx, sz)); this.m4.makeTranslation(sx, y, sz); pole.setMatrixAt(i, this.m4); this.sigNS.setMatrixAt(i, this.m4); this.sigEW.setMatrixAt(i, this.m4); const k = this.cellKey(s[0], s[1]); (this.sigCell.get(k) ?? this.sigCell.set(k, []).get(k)!).push(i); });
    for (const m of [pole, this.sigNS, this.sigEW]) { m.frustumCulled = false; g.scene.add(m); }
    this.setQuality(g.quality as any);
  }
  setQuality(Q: QualityPreset | string) { if (typeof Q !== "string") this.target = Q.trafficCount; }
  private cellKey(x: number, z: number) { return Math.floor(x / 96) * 4096 + Math.floor(z / 96); }
  // 信号相位：true = 该行驶方向为红灯
  red(i: number, dx: number, dz: number) { const ph = (this.g.weather.hour * 3600 + i * 17) % 56, ns = Math.abs(dz) > Math.abs(dx); return ns ? ph > 25 : ph < 28 || ph > 53; }
  private redAhead(a: Agent): boolean {
    const cx = Math.floor(a.x / 96), cz = Math.floor(a.z / 96);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) { const l = this.sigCell.get((cx + ox) * 4096 + cz + oz); if (!l) continue; for (const i of l) { const sx = this.sig[i][0] - a.x, sz = this.sig[i][1] - a.z, f = sx * a.dx + sz * a.dz, lat = Math.abs(sx * a.dz - sz * a.dx); if (f > 7 && f < 26 && lat < 9 && this.red(i, a.dx, a.dz)) return true; } }
    return false;
  }
  private setEdge(ag: Agent, a: number, b: number, way: number) { const n = this.g.world.nodes, dx = n[b * 3] - n[a * 3], dz = n[b * 3 + 1] - n[a * 3 + 1], l = Math.hypot(dx, dz) || 1; ag.a = a; ag.b = b; ag.way = way; ag.len = l; ag.dx = dx / l; ag.dz = dz / l; }
  private usable(way: number, rev: boolean, mode: Mode) { const w = this.g.world, f = w.wayFlags[way], c = w.wayClass[way]; if (!w.allows(way, mode)) return false; if (mode === "car") return c <= 6 && !(rev && f & F.oneway); return c <= 9 && !(f & F.steps) && c !== 0; }
  private isLaneClear(ag: Agent, targetLane: number, list: Agent[]): boolean {
    const shift = (targetLane - ag.lane) * 3.1;
    for (const o of list) {
      if (o === ag || !o.alive || Math.abs(o.y - ag.y) > 3.2) continue;
      const fx = o.x - ag.x, fz = o.z - ag.z;
      const f = fx * ag.dx + fz * ag.dz;
      if (f < -7.5 || f > 11.5) continue;
      const rightLat = -fx * ag.dz + fz * ag.dx;
      if (Math.abs(rightLat - shift) < 2.2) return false;
    }
    return true;
  }
  private spawn(mode: Mode): Agent | null {
    const g = this.g, w = g.world, pp = g.player.pos, ang = Math.random() * 6.283, r = 160 + Math.random() * 420, x = pp.x + Math.cos(ang) * r, z = pp.z + Math.sin(ang) * r;
    const hit = w.nearestRoad(x, z, mode, 140, (wy) => this.usable(wy, false, mode) && (mode === "car" ? w.wayClass[wy] <= 5 : true));
    if (!hit || Math.hypot(hit.x - pp.x, hit.z - pp.z) < 90) return null;
    if (w.districtAt(hit.x, hit.z) === "gulangyu" || hit.y < env.uSea.value + 0.15) return null;
    const rev = !(w.wayFlags[hit.way] & F.oneway) && Math.random() < 0.5;
    const multi = mode === "car" && w.wayWidth[hit.way] / 8 >= 11;
    const lane = multi && Math.random() < 0.45 ? 1 : 0;
    const emerg = mode === "car" ? (Math.random() < 0.08 ? 1 : Math.random() < 0.05 ? 2 : 0) : 0;
    const ag: Agent = { a: 0, b: 0, way: 0, t: 0, len: 1, v: 0, vmax: 0, x: hit.x, y: hit.y, z: hit.z, dx: 0, dz: 1, yaw: 0, pitch: 0, kind: emerg, col: 0, alive: true, hold: 0, lane, laneOff: lane * 3.1, yieldT: 0, stop: false, stuckT: 0 };
    this.setEdge(ag, rev ? hit.b : hit.a, rev ? hit.a : hit.b, hit.way); ag.t = (rev ? 1 - hit.t : hit.t) * ag.len;
    ag.yaw = Math.atan2(ag.dx, ag.dz);
    const baseOff = mode === "car" ? Math.min(3.2, w.wayWidth[ag.way] / 32 + 0.4) * (w.wayFlags[ag.way] & F.oneway ? 0 : 1) : Math.max(1.2, w.wayWidth[ag.way] / 16 - 1.1);
    const off = baseOff + (mode === "car" ? ag.laneOff : 0);
    ag.x = hit.x - ag.dz * off; ag.z = hit.z + ag.dx * off;
    const ground = this.sampleAgentGround(ag, mode, hit.y);
    ag.y = ground.y;
    ag.pitch = ground.pitch;
    if (ag.y < env.uSea.value + 0.15) return null;
    const list = mode === "car" ? this.cars : this.riders;
    const minSep = mode === "car" ? 14 : 6;
    for (const o of list) {
      if (Math.hypot(o.x - ag.x, o.z - ag.z) < minSep && Math.abs(o.y - ag.y) < 3.5) return null;
    }
    const cls = w.wayClass[hit.way]; ag.vmax = mode === "car" ? [22, 19, 14, 12, 10, 7, 5][cls] ?? 6 : 6.5 + Math.random() * 3; ag.v = ag.vmax * 0.7;
    if (emerg === 1) { ag.col = 0xeef3fa; ag.vmax *= 1.18; }
    else if (emerg === 2) { ag.col = 0xfff5f5; ag.vmax *= 1.14; }
    else ag.col = mode === "car" ? CAR_COLS[(Math.random() * CAR_COLS.length) | 0] : RIDER_COLS[(Math.random() * RIDER_COLS.length) | 0];
    return ag;
  }
  honkAt(pos: THREE.Vector3) {
    const w = this.g.world;
    for (const a of this.cars) {
      if (Math.hypot(a.x - pos.x, a.z - pos.z) < 28) {
        a.yieldT = 1.6;
        if (w.wayWidth[a.way] / 8 >= 11) {
          const nextLane = a.lane ? 0 : 1;
          if (this.isLaneClear(a, nextLane, this.cars)) a.lane = nextLane;
        }
      }
    }
  }
  nearestCar(pos: THREE.Vector3, maxD = 5.2): Agent | null {
    let best: Agent | null = null, bd = maxD;
    for (const a of this.cars) {
      const d = Math.hypot(a.x - pos.x, a.z - pos.z);
      if (d < bd && Math.abs(a.y - pos.y) < 3.5) { bd = d; best = a; }
    }
    return best;
  }
  hijack(a: Agent): { x: number; z: number; yaw: number; col: number; kind: "car" | "suv" | "sports" } {
    a.alive = false;
    const pick = a.col === 0xb3261e || a.col === 0xe8c31a ? "sports" : a.col === 0x1d1f23 || a.col === 0x2e7d5b ? "suv" : "car";
    return { x: a.x, z: a.z, yaw: a.yaw, col: a.col, kind: pick };
  }
  private _groundRes = { y: 0, pitch: 0 };
  // 按真实渲染路面/桥面/隧道顶面采样中心及前后轴高程，彻底消除坡地/道路穿模埋车
  private sampleAgentGround(ag: Agent, mode: Mode, nodeY: number): { y: number; pitch: number } {
    const g = this.g, w = g.world;
    const isStruct = (w.wayFlags[ag.way] & (F.bridge | F.tunnel | F.deck)) !== 0;
    const refY = isStruct ? nodeY : w.heightAt(ag.x, ag.z) + 0.3;
    const yC = g.groundAt(ag.x, ag.z, refY);
    const halfWB = mode === "car" ? 1.45 : 0.58;
    const yF = g.groundAt(ag.x + ag.dx * halfWB, ag.z + ag.dz * halfWB, yC);
    const yR = g.groundAt(ag.x - ag.dx * halfWB, ag.z - ag.dz * halfWB, yC);
    const cF = Math.abs(yF - yC) > 1.8 ? yC : yF;
    const cR = Math.abs(yR - yC) > 1.8 ? yC : yR;
    this._groundRes.y = Math.max(yC, (cF + cR) * 0.5);
    this._groundRes.pitch = Math.max(-0.34, Math.min(0.34, -Math.atan2(cF - cR, halfWB * 2)));
    return this._groundRes;
  }
  private advance(ag: Agent, dt: number, mode: Mode, list: Agent[]) {
    const g = this.g, w = g.world, n = w.nodes, pp = g.player.pos;
    let lim = ag.vmax * (mode === "car" ? g.trafficFactor() : 1 - g.weather.cur.rain * 0.3);
    if (ag.yieldT > 0) { ag.yieldT -= dt; lim *= 0.45; }
    ag.hold -= dt; if (ag.hold <= 0) { ag.hold = 0.25; ag.stop = this.redAhead(ag); }
    if (ag.stop && ag.kind === 0) lim = 0;
    // 跟车、安全变道超车、无信号路口让行与避让玩家
    const gap = mode === "car" ? 9 : 4;
    const multi = mode === "car" && w.wayWidth[ag.way] / 8 >= 11;
    for (const o of list) {
      if (o === ag || !o.alive || Math.abs(o.y - ag.y) > 3.2) continue;
      const fx = o.x - ag.x, fz = o.z - ag.z, f = fx * ag.dx + fz * ag.dz;
      const rightLat = -fx * ag.dz + fz * ag.dx, absLat = Math.abs(rightLat);
      const dot = o.dx * ag.dx + o.dz * ag.dz;
      if (f > 0.5 && f < gap + ag.v * 1.2 && absLat < 1.85 && dot > 0.35) {
        if (multi && o.v < ag.vmax * 0.72 && f > 6 && ag.hold < 0.08) {
          const nextLane = ag.lane ? 0 : 1;
          if (this.isLaneClear(ag, nextLane, list)) ag.lane = nextLane;
        }
        const safeV = f < (mode === "car" ? 5.2 : 2.6) ? 0 : Math.max(0, o.v - 0.5) * (f / (gap + 2));
        lim = Math.min(lim, safeV);
      } else if (mode === "car" && Math.abs(dot) <= 0.35 && f > 1.2 && f < 13 + ag.v * 0.55 && absLat < 5.2) {
        const oFwd = (ag.x - o.x) * o.dx + (ag.z - o.z) * o.dz;
        if (oFwd > -4.5 && oFwd < 13 && (o.kind > 0 || o.v > 0.8) && (o.kind > 0 || oFwd < f + 2.5 || rightLat > 0)) {
          lim = Math.min(lim, f < 5.8 ? 0 : 1.4);
        }
      }
    }
    {
      const fx = pp.x - ag.x, fz = pp.z - ag.z, f = fx * ag.dx + fz * ag.dz, lat = Math.abs(fx * ag.dz - fz * ag.dx);
      if (f > 0 && f < gap + 3 + ag.v && lat < 2.3 && Math.abs(pp.y - ag.y) < 3) lim = 0;
      // 避让路边停放的玩家载具，防止 AI 车直接撞穿停放车辆
      const vlist = g.vehicles.list;
      for (let vi = 0; vi < vlist.length; vi++) {
        const pv = vlist[vi];
        if (pv === g.vehicles.current || pv.isAir || pv.isSea || Math.abs(pv.pos.y - ag.y) > 2.8) continue;
        const vfx = pv.pos.x - ag.x, vfz = pv.pos.z - ag.z;
        const vf = vfx * ag.dx + vfz * ag.dz;
        if (vf > 0.5 && vf < gap + 2 + ag.v * 0.9 && Math.abs(vfx * ag.dz - vfz * ag.dx) < 2.2) {
          lim = 0;
          break;
        }
      }
    }
    ag.v += Math.max(-9.5 * dt, Math.min(2.8 * dt, lim - ag.v)); if (ag.v < 0) ag.v = 0; ag.t += ag.v * dt;
    if (ag.v < 0.35 && !ag.stop) {
      ag.stuckT += dt;
      const dPlayer = Math.hypot(ag.x - pp.x, ag.z - pp.z);
      if (ag.stuckT > (dPlayer < 18 ? 2.5 : 5.5) && multi) {
        const nextLane = ag.lane ? 0 : 1;
        if (this.isLaneClear(ag, nextLane, list)) { ag.lane = nextLane; ag.stuckT = 1.0; }
      }
      // 打破玩家与对向/斜向 AI 车辆长时间顶牛死锁（正常等红灯时 ag.stop=true 不计入 stuckT）
      if (ag.stuckT > 5.5 && dPlayer < 18) { ag.alive = false; return; }
      if (ag.stuckT > 14 && dPlayer > 55) { ag.alive = false; return; }
    } else {
      ag.stuckT = Math.max(0, ag.stuckT - dt * 2);
    }
    while (ag.t >= ag.len) {
      ag.t -= ag.len; const from = ag.a, at = ag.b, prevDx = ag.dx, prevDz = ag.dz; let best = -1, bw = 0, bs = -1e9;
      const nb = w.neighbors(at);
      for (const e of nb) { if (e.to === from || !this.usable(e.way, e.rev, mode)) continue; const ex = n[e.to * 3] - n[at * 3], ez = n[e.to * 3 + 1] - n[at * 3 + 1], l = Math.hypot(ex, ez) || 1, sc = (ex * ag.dx + ez * ag.dz) / l + (e.way === ag.way ? 0.6 : 0) + Math.random() * 0.9 - (w.wayClass[e.way] >= 6 ? 0.8 : 0); if (sc > bs) { bs = sc; best = e.to; bw = e.way; } }
      if (best < 0) { ag.alive = false; return; } this.setEdge(ag, at, best, bw);
      if (mode === "car") ag.vmax = [22, 19, 14, 12, 10, 7, 5][w.wayClass[bw]] ?? 6;
      const turnDot = prevDx * ag.dx + prevDz * ag.dz;
      if (turnDot < 0.78) ag.v = Math.min(ag.v, Math.max(3.5, ag.vmax * (0.45 + 0.55 * Math.max(0, turnDot))));
    }
    const a3 = ag.a * 3, b3 = ag.b * 3, k = ag.t / ag.len;
    const targetLaneOff = multi ? ag.lane * 3.1 : 0;
    ag.laneOff += (targetLaneOff - ag.laneOff) * Math.min(1, dt * 3.2);
    const baseOff = mode === "car" ? Math.min(3.2, w.wayWidth[ag.way] / 32 + 0.4) * (w.wayFlags[ag.way] & F.oneway ? 0 : 1) : Math.max(1.2, w.wayWidth[ag.way] / 16 - 1.1);
    const off = baseOff + (mode === "car" ? ag.laneOff : 0);
    ag.x = n[a3] + (n[b3] - n[a3]) * k - ag.dz * off; ag.z = n[a3 + 1] + (n[b3 + 1] - n[a3 + 1]) * k + ag.dx * off;
    const nodeY = n[a3 + 2] + (n[b3 + 2] - n[a3 + 2]) * k;
    const ground = this.sampleAgentGround(ag, mode, nodeY);
    ag.y = ground.y;
    const wantYaw = Math.atan2(ag.dx, ag.dz);
    const dyaw = Math.atan2(Math.sin(wantYaw - ag.yaw), Math.cos(wantYaw - ag.yaw));
    ag.yaw += dyaw * Math.min(1, dt * 8.0);
    ag.pitch += (ground.pitch - ag.pitch) * Math.min(1, dt * 8.0);
    if (Math.hypot(ag.x - pp.x, ag.z - pp.z) > 760) ag.alive = false;
  }
  private draw(mesh: THREE.InstancedMesh, list: Agent[], lamps?: THREE.InstancedMesh) {
    let i = 0, si = 0;
    const flash = Math.floor(performance.now() / 160) % 2 === 0;
    for (const ag of list) {
      this.e.set(ag.pitch, ag.yaw, 0, "YXZ"); this.q.setFromEuler(this.e); this.p.set(ag.x, ag.y + 0.01, ag.z); this.m4.compose(this.p, this.q, this.s1);
      mesh.setMatrixAt(i, this.m4); mesh.setColorAt(i, this.c.setHex(ag.col)); lamps?.setMatrixAt(i, this.m4);
      if (lamps && ag.kind > 0 && si < 16) {
        this.sirenMesh.setMatrixAt(si, this.m4);
        this.sirenMesh.setColorAt(si, this.c.setHex(ag.kind === 1 ? (flash ? 0xff1e24 : 0x1e6cff) : (flash ? 0x1e88ff : 0xffffff)));
        si++;
      }
      i++;
    }
    mesh.count = i; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (lamps) {
      lamps.count = i; lamps.instanceMatrix.needsUpdate = true;
      this.sirenMesh.count = si; this.sirenMesh.instanceMatrix.needsUpdate = true;
      if (this.sirenMesh.instanceColor) this.sirenMesh.instanceColor.needsUpdate = true;
    }
  }
  // 2D OBB vs OBB 分离轴检测（零分配）
  private satObb(
    ax: number, az: number, afx: number, afz: number, aHL: number, aHW: number,
    bx: number, bz: number, bfx: number, bfz: number, bHL: number, bHW: number
  ): boolean {
    const arx = afz, arz = -afx;
    const brx = bfz, brz = -bfx;
    const dx = ax - bx, dz = az - bz;
    let minPen = 1e9, bestNx = 0, bestNz = 0;
    for (let k = 0; k < 4; k++) {
      let ux: number, uz: number;
      if (k === 0) { ux = afx; uz = afz; }
      else if (k === 1) { ux = arx; uz = arz; }
      else if (k === 2) { ux = bfx; uz = bfz; }
      else { ux = brx; uz = brz; }
      const dist = dx * ux + dz * uz;
      const ra = Math.abs(afx * ux + afz * uz) * aHL + Math.abs(arx * ux + arz * uz) * aHW;
      const rb = Math.abs(bfx * ux + bfz * uz) * bHL + Math.abs(brx * ux + brz * uz) * bHW;
      const pen = ra + rb - Math.abs(dist);
      if (pen <= 0) return false;
      if (pen < minPen) {
        minPen = pen;
        const s = dist < 0 ? -1 : 1;
        bestNx = ux * s; bestNz = uz * s;
      }
    }
    this._obbOut.nx = bestNx; this._obbOut.nz = bestNz; this._obbOut.pen = minPen;
    return true;
  }

  // 玩家载具 OBB 与所有社会车辆/骑手 OBB 碰撞解算（零分配，带分离、相对速度冲击与 AI 急刹反应）
  resolveVehicleCollision(
    pos: { x: number; z: number }, yaw: number, halfLen: number, halfWid: number, curY: number, vx: number, vz: number
  ): TrafficHitResult {
    const res = this._hitRes;
    res.hit = false; res.pushX = 0; res.pushZ = 0; res.nx = 0; res.nz = 0;
    res.relImpact = 0; res.otherVx = 0; res.otherVz = 0; res.isHeavy = false;
    const afx = Math.sin(yaw), afz = Math.cos(yaw);
    const selfBroad = Math.hypot(halfLen, halfWid);
    let curX = pos.x, curZ = pos.z;
    let bestImpact = -1;

    const testList = (list: Agent[], bHL: number, bHW: number, heavy: boolean) => {
      const broadLim = selfBroad + Math.hypot(bHL, bHW) + 0.4;
      const broadLim2 = broadLim * broadLim;
      for (let i = 0; i < list.length; i++) {
        const ag = list[i];
        if (!ag.alive || Math.abs(ag.y - curY) > 2.6) continue;
        const dx = curX - ag.x, dz = curZ - ag.z;
        if (dx * dx + dz * dz > broadLim2) continue;
        const bfx = Math.sin(ag.yaw), bfz = Math.cos(ag.yaw);
        if (!this.satObb(curX, curZ, afx, afz, halfLen, halfWid, ag.x, ag.z, bfx, bfz, bHL, bHW)) continue;
        const nx = this._obbOut.nx, nz = this._obbOut.nz, pen = this._obbOut.pen + 0.025;
        const agVx = ag.dx * ag.v, agVz = ag.dz * ag.v;
        const relVn = (vx - agVx) * nx + (vz - agVz) * nz;
        const impact = relVn < 0 ? -relVn : Math.hypot(vx - agVx, vz - agVz) * 0.25;
        curX += nx * pen;
        curZ += nz * pen;
        res.hit = true;
        // 区分追尾与迎面/侧撞：追尾时让前车顺势加速驶离避免与自动巡航死锁；迎面/侧撞仅在新冲击时短刹，不无限刷新卡死
        const relAlongAg = (curX - ag.x) * ag.dx + (curZ - ag.z) * ag.dz;
        const pushFwdAg = -(nx * ag.dx + nz * ag.dz);
        const hitFromBehind = relAlongAg < -0.5 || pushFwdAg > 0.35;
        if (hitFromBehind) {
          ag.yieldT = 0;
          ag.v = Math.max(ag.v, Math.min(ag.vmax, 4.8));
        } else if (impact > 2.2 && ag.yieldT <= 0.25) {
          ag.v = 0;
          ag.yieldT = heavy ? 1.6 : 1.2;
        }
        if (impact > bestImpact) {
          bestImpact = impact;
          res.nx = nx; res.nz = nz;
          res.relImpact = impact;
          res.otherVx = agVx; res.otherVz = agVz;
          res.isHeavy = heavy;
        }
        if (heavy && this.bumpCd <= 0 && (impact > 6.5 || Math.hypot(vx, vz) > 11)) {
          this.bumpCd = 1.8;
          this.g.sys.gta?.onTrafficCrash?.();
        }
      }
    };

    testList(this.cars, CAR_HALF_LEN, CAR_HALF_WID, true);
    testList(this.riders, RIDER_HALF_LEN, RIDER_HALF_WID, false);
    if (res.hit) {
      res.pushX = curX - pos.x;
      res.pushZ = curZ - pos.z;
    }
    return res;
  }

  // 步行玩家圆与社会车辆/骑手 OBB 碰撞解算，防止徒步穿车
  resolveFootCollision(pos: { x: number; z: number }, curY: number, radius: number): boolean {
    let hit = false;
    const testList = (list: Agent[], bHL: number, bHW: number) => {
      const lim = Math.hypot(bHL, bHW) + radius + 0.3;
      const lim2 = lim * lim;
      for (let i = 0; i < list.length; i++) {
        const ag = list[i];
        if (!ag.alive || Math.abs(ag.y - curY) > 2.4) continue;
        const dx = pos.x - ag.x, dz = pos.z - ag.z;
        if (dx * dx + dz * dz > lim2) continue;
        const bfx = Math.sin(ag.yaw), bfz = Math.cos(ag.yaw);
        const brx = bfz, brz = -bfx;
        const lf = dx * bfx + dz * bfz;
        const lr = dx * brx + dz * brz;
        const cf = Math.max(-bHL, Math.min(bHL, lf));
        const cr = Math.max(-bHW, Math.min(bHW, lr));
        const df = lf - cf, dr = lr - cr;
        const d2 = df * df + dr * dr;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2), push = radius - d + 0.015;
          const pf = (df / d) * push, pr = (dr / d) * push;
          pos.x += bfx * pf + brx * pr;
          pos.z += bfz * pf + brz * pr;
        } else {
          // 中心落在车体内部时沿最近边推出
          const pf = bHL + radius - Math.abs(lf), pr = bHW + radius - Math.abs(lr);
          if (pr <= pf) {
            const s = lr >= 0 ? 1 : -1;
            pos.x += brx * pr * s; pos.z += brz * pr * s;
          } else {
            const s = lf >= 0 ? 1 : -1;
            pos.x += bfx * pf * s; pos.z += bfz * pf * s;
          }
        }
        ag.v = 0;
        ag.yieldT = Math.max(ag.yieldT, 1.5);
        hit = true;
      }
    };
    testList(this.cars, CAR_HALF_LEN, CAR_HALF_WID);
    testList(this.riders, RIDER_HALF_LEN, RIDER_HALF_WID);
    return hit;
  }

  // 玩家载具正前方是否有社会车辆（辅助驾驶减速用）
  blockedAhead(v: { pos: THREE.Vector3; yaw: number; speed: number }): boolean {
    const dx = Math.sin(v.yaw), dz = Math.cos(v.yaw); for (const l of [this.cars, this.riders]) for (const o of l) { const fx = o.x - v.pos.x, fz = o.z - v.pos.z, f = fx * dx + fz * dz; if (f > 1 && f < 7 + v.speed * 0.9 && Math.abs(fx * dz - fz * dx) < 1.7 && Math.abs(o.y - v.pos.y) < 3) return true; } return false;
  }
  update(dt: number) {
    if (this.bumpCd > 0) this.bumpCd -= dt;
    const g = this.g, h = g.weather.hour, d = g.world.districtAt(g.player.pos.x, g.player.pos.z), busy = g.player.locked || !g.started;
    const tod = h < 5.5 ? 0.18 : h < 7 ? 0.5 : g.isPeak() ? 1.5 : h > 22 ? 0.4 : 1, dk = ({ siming: 1.1, huli: 1.1, jimei: 0.85, haicang: 0.8, tongan: 0.55, xiangan: 0.5, gulangyu: 0 } as any)[d] ?? 0.3, storm = g.weather.outdoorSuspended ? 0.35 : 1;
    const wantCars = busy ? 0 : Math.min(this.maxCars, Math.round(this.target * tod * dk * storm)), wantRiders = busy ? 0 : Math.min(this.maxRiders, Math.round(this.target * 0.45 * (d === "gulangyu" ? 0 : dk) * (h > 10.5 && h < 13.5 || h > 17 && h < 20 ? 1.5 : 0.7) * (h < 6 ? 0.1 : 1) * storm));
    this.spawnT -= dt; if (this.spawnT <= 0) { this.spawnT = 0.12; if (this.cars.length < wantCars) { const a = this.spawn("car"); if (a) this.cars.push(a); } if (this.riders.length < wantRiders) { const a = this.spawn("bike"); if (a) this.riders.push(a); } if (this.cars.length > wantCars + 4) this.cars.pop(); if (this.riders.length > wantRiders + 3) this.riders.pop(); }
    let slow = 0; for (const a of this.cars) { this.advance(a, dt, "car", this.cars); if (a.v < 1.5) slow++; } for (const a of this.riders) this.advance(a, dt, "bike", this.riders);
    // 原地压缩活跃数组，消除每帧 filter 临时数组 GC 分配
    let cw = 0; for (let i = 0; i < this.cars.length; i++) if (this.cars[i].alive) this.cars[cw++] = this.cars[i]; this.cars.length = cw;
    let rw = 0; for (let i = 0; i < this.riders.length; i++) if (this.riders[i].alive) this.riders[rw++] = this.riders[i]; this.riders.length = rw;
    this.count = cw + rw; this.jam = cw ? slow / cw : 0;
    this.draw(this.carMesh, this.cars, this.lampMesh); this.draw(this.riderMesh, this.riders); this.lampMesh.visible = g.weather.night > 0.25 || g.weather.cur.rain > 0.5;
    this.sigT -= dt; if (this.sigT <= 0) {
      this.sigT = 0.5;
      const cam = g.camera.position;
      let dirty = false;
      for (let i = 0; i < this.sig.length; i++) {
        if (Math.abs(this.sig[i][0] - cam.x) > 1000 || Math.abs(this.sig[i][1] - cam.z) > 1000) continue;
        this.sigNS.setColorAt(i, this.c.setHex(this.red(i, 0, 1) ? 0xff2a1a : 0x25e86a));
        this.sigEW.setColorAt(i, this.c.setHex(this.red(i, 1, 0) ? 0xff2a1a : 0x25e86a));
        dirty = true;
      }
      if (dirty && this.sigNS.instanceColor && this.sigEW.instanceColor) { this.sigNS.instanceColor.needsUpdate = true; this.sigEW.instanceColor.needsUpdate = true; }
    }
  }
}
