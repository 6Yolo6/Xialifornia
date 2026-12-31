// 城市人群：按时段、区域与地表类型动态生成的实例化行人（通勤者/游客/学生/晨跑者/海边休闲人群），
// 以及系统登记的“人群区”（码头、地铁口、机场大厅等定点客流）。
import * as THREE from "three";
import type { Game } from "../game/Game";
import type { QualityPreset } from "../game/config";
import { env } from "../game/env";
import { F } from "../world/WorldData";
import { personInstancedGeometry } from "../characters/models";
import { cullInstances } from "../world/treeBatches";
import { upgradeInstanced } from "../city/assets";

export type NpcKind = "commuter" | "tourist" | "student" | "jogger" | "beach" | "local" | "staff" | "traveller" | "rider" | "courier";
type NpcArchetype = "casual" | "commuter" | "rider" | "staff";
const ARCHETYPES: NpcArchetype[] = ["casual", "commuter", "rider", "staff"];
const ARCHETYPE_URL: Record<NpcArchetype, string> = {
  casual: "/models/npcs/npc_casual.glb",
  commuter: "/models/npcs/npc_commuter.glb",
  rider: "/models/npcs/npc_rider.glb",
  staff: "/models/npcs/npc_staff.glb",
};
const KIND_ARCHETYPE: Record<NpcKind, NpcArchetype> = {
  tourist: "casual",
  beach: "casual",
  jogger: "casual",
  commuter: "commuter",
  student: "commuter",
  local: "commuter",
  traveller: "commuter",
  rider: "rider",
  courier: "rider",
  staff: "staff",
};
// 柔和肤色友好型实例色调微调（保留 Blender 烘焙的多部位材质色）
const TINTS = [0xffffff, 0xfff6ed, 0xf2f7ff, 0xfaf2e8, 0xedf6f4, 0xf7eff2];
export const KIND_NAME: Record<NpcKind, string> = { commuter: "上班族", tourist: "游客", student: "学生", jogger: "晨跑者", beach: "海边休闲人群", local: "市民", staff: "工作人员", traveller: "旅客", rider: "外卖骑手", courier: "快递员" };
interface Walker { a: number; b: number; way: number; t: number; len: number; v: number; baseV: number; x: number; y: number; z: number; dx: number; dz: number; yaw: number; side: number; avoidOff: number; col: number; kind: NpcKind; ph: number; alive: boolean; fleeT: number }
export interface Zone { x: number; z: number; r: number; n: number; kind: NpcKind; y?: number; hours?: [number, number]; when?: () => boolean; pts?: number[][] }
const UMBRELLA_COLS = [0x2a6fb8, 0xd84339, 0xf2b724, 0x268e6c, 0x404854, 0xe87ea1];

export class Crowd {
  name = "crowd"; walkers: Walker[] = []; zones: Zone[] = []; count = 0; mix: Record<string, number> = {};
  private readonly population: Record<NpcArchetype, number> = { casual: 0, commuter: 0, rider: 0, staff: 0 };
  private meshes: Record<NpcArchetype, THREE.InstancedMesh>; private umbrellaMesh: THREE.InstancedMesh; private maxPerPool = 180; private max = 420; private target = 40; private spawnT = 0; private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private c = new THREE.Color(); private hot: { x: number; z: number; night: boolean }[] = [];
  constructor(private g: Game) {
    const pools = {} as Record<NpcArchetype, THREE.InstancedMesh>;
    for (const arch of ARCHETYPES) {
      const m = new THREE.InstancedMesh(personInstancedGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 }), this.maxPerPool);
      m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      g.scene.add(m);
      upgradeInstanced(m, ARCHETYPE_URL[arch]).then((ok) => {
        if (!ok) return;
        m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox;
        if (bb && Math.abs(bb.min.y) > 0.002 && Math.abs(bb.min.y) < 1.5) {
          m.geometry.translate(0, -bb.min.y, 0);
          m.geometry.computeBoundingBox();
        }
      });
      pools[arch] = m;
    }
    this.meshes = pools;
    // 雨天行人撑伞实例化网格
    const ug = new THREE.ConeGeometry(0.56, 0.24, 8, 1, true); ug.translate(0, 2.02, 0.06);
    this.umbrellaMesh = new THREE.InstancedMesh(ug, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), this.max);
    this.umbrellaMesh.frustumCulled = false; this.umbrellaMesh.count = 0; this.umbrellaMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.scene.add(this.umbrellaMesh);
    const lm = (k: string) => g.world.city.landmarks.find((l: any) => l.key === k);
    for (const k of ["zhongshan_road", "shapowei", "zengcuoan", "longtou_road", "baicheng", "twin_towers"]) { const l = lm(k); if (l) this.hot.push({ x: l.x, z: l.z, night: true }); }
  }
  prepareView(frustum: THREE.Frustum) {
    for (const arch of ARCHETYPES) cullInstances(this.meshes[arch], frustum, this.population[arch]);
  }
  private isWater(x: number, z: number): boolean {
    const w = this.g.world;
    return w.heightAt(x, z) < env.uSea.value + 0.18 || w.landcoverAt(x, z) === 20;
  }
  setQuality(Q: QualityPreset) { this.target = Q.npcCount; }
  panicAt(pos: THREE.Vector3, r = 20) {
    for (const a of this.walkers) {
      const d = Math.hypot(a.x - pos.x, a.z - pos.z);
      if (d < r) {
        a.fleeT = 4.5 + Math.random() * 2.5;
        // 若迎面朝向声源则调头快跑
        if ((pos.x - a.x) * a.dx + (pos.z - a.z) * a.dz > 0) {
          const tmp = a.a; a.a = a.b; a.b = tmp; a.t = a.len - a.t; a.dx = -a.dx; a.dz = -a.dz; a.side = -a.side;
        }
      }
    }
  }
  addZone(z: Zone) { const r = Math.random; z.pts = Array.from({ length: z.n }, () => { const a = r() * 6.283, d = Math.sqrt(r()) * z.r; return [Math.cos(a) * d, Math.sin(a) * d, r() * 6.283, r()]; }); this.zones.push(z); return z; }
  // 该位置此刻最典型的人群类型（用于生成，也供 UI/测试说明）
  kindAt(x: number, z: number, way: number): NpcKind {
    const g = this.g, w = g.world, h = g.weather.hour, lc = w.landcoverAt(x, z), d = w.districtAt(x, z), palm = !!(w.wayFlags[way] & F.palm), r = Math.random();
    if (palm || lc === 6) return h < 8.2 && h > 5.3 ? (r < 0.7 ? "jogger" : "beach") : h > 16 && h < 20.5 ? (r < 0.75 ? "beach" : "tourist") : r < 0.5 ? "beach" : "tourist";
    if (lc === 17) return r < 0.85 ? "student" : "local";
    if (d === "gulangyu") return r < 0.85 ? "tourist" : "local";
    if (this.hot.some((p) => Math.hypot(p.x - x, p.z - z) < 450)) return r < 0.7 ? "tourist" : "local";
    if (g.isPeak() && (lc === 16 || lc === 1)) return r < 0.7 ? "commuter" : "local";
    if (lc === 16) return r < 0.35 ? "tourist" : r < 0.65 ? "commuter" : r < 0.8 ? "rider" : "local";
    return r < 0.2 ? "commuter" : r < 0.32 ? "rider" : "local";
  }
  density(): number {
    const g = this.g, p = g.player.pos, h = g.weather.hour, d = g.world.districtAt(p.x, p.z), lc = g.world.landcoverAt(p.x, p.z);
    const base = ({ siming: 1.25, gulangyu: 1.3, huli: 1, jimei: 0.85, haicang: 0.7, tongan: 0.5, xiangan: 0.45 } as any)[d] ?? 0.2;
    let tod = h < 5 ? 0.06 : h < 6.5 ? 0.35 : h < 9.5 ? 0.9 : h < 11 ? 0.7 : h < 13.5 ? 1.05 : h < 16.5 ? 0.75 : h < 20.5 ? 1.2 : h < 22.5 ? 0.7 : 0.25;
    if (h >= 19.5 && this.hot.some((q) => q.night && Math.hypot(q.x - p.x, q.z - p.z) < 700)) tod = Math.max(tod, 1.3); // 夜间中山路/沙坡尾/曾厝垵
    const land = lc === 16 ? 1.3 : lc === 17 ? 1.2 : lc === 6 ? 1.1 : lc === 2 ? 0.5 : lc === 4 || lc === 5 ? 0.25 : 1;
    const wx = g.weather.outdoorSuspended ? 0.05 : 1 - g.weather.cur.rain * 0.7;
    return base * tod * land * wx;
  }
  private spawn(): Walker | null {
    const g = this.g, w = g.world, pp = g.player.pos, ang = Math.random() * 6.283, r = 35 + Math.random() * 190, x = pp.x + Math.cos(ang) * r, z = pp.z + Math.sin(ang) * r;
    const hit = w.nearestRoad(x, z, "foot", 70, (wy) => { const c = w.wayClass[wy], f = w.wayFlags[wy]; return c >= 2 && c <= 9 && !(f & (F.tunnel | F.bridge)); }); if (!hit || hit.y < env.uSea.value + 0.15) return null;
    const rev = Math.random() < 0.5, kind = this.kindAt(hit.x, hit.z, hit.way), n = w.nodes;
    const a = rev ? hit.b : hit.a, b = rev ? hit.a : hit.b, dx = n[b * 3] - n[a * 3], dz = n[b * 3 + 1] - n[a * 3 + 1], len = Math.hypot(dx, dz) || 1, cls = w.wayClass[hit.way];
    const ux = dx / len, uz = dz / len;
    let side = cls >= 7 ? (Math.random() - 0.5) * Math.max(1, w.wayWidth[hit.way] / 8 - 1) : (w.wayWidth[hit.way] / 16 + 1.3) * (Math.random() < 0.5 ? 1 : -1);
    let sx = hit.x - uz * side, sz = hit.z + ux * side;
    if (this.isWater(sx, sz)) {
      side = -side; sx = hit.x - uz * side; sz = hit.z + ux * side;
      if (this.isWater(sx, sz)) {
        side = 0; sx = hit.x; sz = hit.z;
        if (this.isWater(sx, sz)) return null;
      }
    }
    const sy = g.groundAt(sx, sz, Math.max(hit.y, w.heightAt(sx, sz)) + 0.3);
    if (sy < env.uSea.value + 0.15) return null;
    const baseV = kind === "jogger" ? 2.9 + Math.random() : kind === "commuter" ? 1.55 + Math.random() * 0.3 : 0.85 + Math.random() * 0.5;
    return { a, b, way: hit.way, t: (rev ? 1 - hit.t : hit.t) * len, len, v: baseV, baseV, x: sx, y: sy, z: sz, dx: ux, dz: uz, yaw: Math.atan2(ux, uz), side, avoidOff: 0, col: TINTS[(Math.random() * TINTS.length) | 0], kind, ph: Math.random() * 6, alive: true, fleeT: 0 };
  }
  update(dt: number) {
    const g = this.g, w = g.world, n = w.nodes, pp = g.player.pos, want = g.started ? Math.min(this.max - 120, Math.round(this.target * this.density())) : 0;
    this.spawnT -= dt; if (this.spawnT <= 0) { this.spawnT = 0.05; if (this.walkers.length < want) { const a = this.spawn(); if (a) this.walkers.push(a); } else if (this.walkers.length > want + 3) this.walkers.pop(); }
    let total = 0, umbIdx = 0; const mix: Record<string, number> = {};
    const raining = g.weather.cur.rain > 0.15;
    const curVeh = g.vehicles.current;
    const vehSpd = curVeh ? Math.abs(curVeh.speed) : 0;
    const fastPlayer = !!curVeh && vehSpd > 7.5;
    const idx = this.population;
    for (const arch of ARCHETYPES) idx[arch] = 0;
    const put = (kind: NpcKind, x: number, y: number, z: number, yaw: number, roll: number, pitch: number, col: number, umbSeed: number) => {
      const arch = KIND_ARCHETYPE[kind];
      const k = idx[arch];
      if (k >= this.maxPerPool || total >= this.max) return;
      const mesh = this.meshes[arch];
      this.e.set(pitch, yaw, roll, "YXZ"); this.q.setFromEuler(this.e); this.p.set(x, y, z); this.m4.compose(this.p, this.q, this.s);
      mesh.setMatrixAt(k, this.m4); mesh.setColorAt(k, this.c.setHex(col));
      if (raining && umbIdx < this.max) {
        this.umbrellaMesh.setMatrixAt(umbIdx, this.m4);
        this.umbrellaMesh.setColorAt(umbIdx, this.c.setHex(UMBRELLA_COLS[umbSeed % UMBRELLA_COLS.length]));
        umbIdx++;
      }
      idx[arch] = k + 1; total++; mix[kind] = (mix[kind] ?? 0) + 1;
    };
    for (const a of this.walkers) {
      const pdx = pp.x - a.x, pdz = pp.z - a.z, pd = Math.hypot(pdx, pdz);
      if (a.fleeT > 0) { a.fleeT -= dt; a.v = 4.4; }
      else {
        a.v = a.baseV;
        if (fastPlayer && pd < (vehSpd > 16 ? 13 : 8.5) && Math.abs(pp.y - a.y) < 3.5) {
          a.fleeT = 3.2;
          if (pdx * a.dx + pdz * a.dz > 0) {
            const tmp = a.a; a.a = a.b; a.b = tmp; a.t = a.len - a.t; a.dx = -a.dx; a.dz = -a.dz; a.side = -a.side;
          }
        }
      }
      // 避让玩家与缓慢载具（轻柔侧移，避免穿模）
      let wantAvoid = 0;
      const avoidR = curVeh ? 4.8 : 2.5;
      if (pd < avoidR && Math.abs(pp.y - a.y) < 2.8) {
        const fwd = pdx * a.dx + pdz * a.dz;
        if (fwd > -0.6 && fwd < avoidR) {
          const rightLat = -pdx * a.dz + pdz * a.dx;
          wantAvoid = (rightLat >= 0 ? -1 : 1) * (curVeh ? 1.35 : 0.9);
        }
      }
      a.avoidOff += (wantAvoid - a.avoidOff) * Math.min(1, dt * 5.5);
      a.t += a.v * dt; a.ph += dt * a.v * 4.2;
      while (a.t >= a.len) {
        a.t -= a.len; const from = a.a, at = a.b; let best = -1, bw = 0, bs = -1e9;
        for (const e of w.neighbors(at)) { const c = w.wayClass[e.way], f = w.wayFlags[e.way]; if (e.to === from || !w.allows(e.way, "foot") || c < 2 || c > 9 || (f & (F.tunnel | F.bridge))) continue; const ex = n[e.to * 3] - n[at * 3], ez = n[e.to * 3 + 1] - n[at * 3 + 1], l = Math.hypot(ex, ez) || 1, sc = (ex * a.dx + ez * a.dz) / l * 0.6 + Math.random() + (e.way === a.way ? 0.3 : 0); if (sc > bs) { bs = sc; best = e.to; bw = e.way; } }
        if (best < 0) { const t = a.a; a.a = a.b; a.b = t; a.dx = -a.dx; a.dz = -a.dz; a.side = -a.side; break; }
        const dx = n[best * 3] - n[at * 3], dz = n[best * 3 + 1] - n[at * 3 + 1]; a.len = Math.hypot(dx, dz) || 1; a.dx = dx / a.len; a.dz = dz / a.len; a.a = at; a.b = best; a.way = bw;
      }
      const a3 = a.a * 3, b3 = a.b * 3, k = a.t / a.len;
      const cx = n[a3] + (n[b3] - n[a3]) * k, cz = n[a3 + 1] + (n[b3 + 1] - n[a3 + 1]) * k;
      const latOff = a.side + a.avoidOff;
      a.x = cx - a.dz * latOff; a.z = cz + a.dx * latOff;
      if (this.isWater(a.x, a.z)) {
        a.avoidOff = 0;
        const fx = cx + a.dz * a.side, fz = cz - a.dx * a.side;
        if (!this.isWater(fx, fz)) { a.side = -a.side; a.x = fx; a.z = fz; }
        else if (!this.isWater(cx, cz)) { a.side = 0; a.x = cx; a.z = cz; }
        else { a.alive = false; continue; }
      }
      const nodeY = n[a3 + 2] + (n[b3 + 2] - n[a3 + 2]) * k;
      a.y = g.groundAt(a.x, a.z, Math.max(nodeY, w.heightAt(a.x, a.z)) + 0.3);
      if (a.y < env.uSea.value + 0.1 || Math.hypot(a.x - pp.x, a.z - pp.z) > 300) { a.alive = false; continue; }
      const wantYaw = Math.atan2(a.dx, a.dz);
      const dyaw = Math.atan2(Math.sin(wantYaw - a.yaw), Math.cos(wantYaw - a.yaw));
      a.yaw += dyaw * Math.min(1, dt * 8.5);
      const fleeing = a.fleeT > 0;
      put(a.kind, a.x, a.y + Math.abs(Math.sin(a.ph)) * (fleeing ? 0.035 : 0.012), a.z, a.yaw, Math.sin(a.ph) * (fleeing ? 0.11 : 0.05), fleeing ? 0.16 : 0, a.col, (a.a + a.b) & 31);
    }
    let ww = 0; for (let i = 0; i < this.walkers.length; i++) if (this.walkers[i].alive) this.walkers[ww++] = this.walkers[i]; this.walkers.length = ww;
    // 定点人群区（滨海区域过滤水体，杜绝浮在海面上）
    const h = g.weather.hour, tm = performance.now() / 1000;
    for (const z of this.zones) {
      if (Math.hypot(z.x - pp.x, z.z - pp.z) > 260 || (z.hours && (h < z.hours[0] || h > z.hours[1])) || (z.when && !z.when())) continue;
      if (z.y !== undefined && Math.abs(z.y - pp.y) > 12) continue;
      for (let k = 0; k < z.pts!.length && total < this.max; k++) {
        const q = z.pts![k], wob = Math.sin(tm * 0.25 + q[2] * 3) * 1.2 * q[3], x = z.x + q[0] + Math.cos(q[2]) * wob, zz = z.z + q[1] + Math.sin(q[2]) * wob;
        let y: number;
        if (z.y !== undefined) y = z.y;
        else {
          if (this.isWater(x, zz)) continue;
          y = g.groundAt(x, zz, w.heightAt(x, zz) + 0.3);
        }
        put(z.kind, x, y, zz, q[2] + Math.sin(tm * 0.2 + k) * 0.6, 0, 0, TINTS[k % TINTS.length], k);
      }
    }
    for (const arch of ARCHETYPES) {
      const m = this.meshes[arch];
      m.count = idx[arch];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.umbrellaMesh.count = umbIdx;
    this.umbrellaMesh.visible = umbIdx > 0;
    if (umbIdx > 0) { this.umbrellaMesh.instanceMatrix.needsUpdate = true; if (this.umbrellaMesh.instanceColor) this.umbrellaMesh.instanceColor.needsUpdate = true; }
    this.count = total; this.mix = mix;
  }
}
