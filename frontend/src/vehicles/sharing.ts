// 共享单车 / 共享电动车：停放点由真实数据派生（地铁站、地标、POI 坐标吸附到 OSM 可骑行道路旁），
// 扫码解锁、按用车时长计费、还车结算。计费为游戏模拟价格，不对应任何真实运营商；鼓浪屿不设点。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { CONFIG } from "../game/config";
import { Batch, MAT, mergeGroup, notify } from "../game/kit";
import { fmtDist, fmtTime, store } from "../game/store";
import { label, makeVehicle } from "../characters/models";
import { upgradeInstanced } from "../city/assets";
import { F } from "../world/WorldData";
import type { Vehicle } from "./vehicles";

export type ShareKind = "bicycle" | "ebike";
export interface Dock { id: number; name: string; x: number; y: number; z: number; yaw: number; face: number; src: string; district: string }
interface Rental { kind: ShareKind; v: Vehicle; sec: number; odo0: number; from: string; startHour: number }
const POI_CATS = ["rail", "bus", "mall", "beach", "park", "attraction", "education", "museum", "hospital", "culture", "office", "viewpoint"];
const CELL = 512;

export class Sharing {
  name = "sharing"; docks: Dock[] = []; rental: Rental | null = null; near: Dock[] = []; log: { time: string; text: string; fee: number }[] = [];
  private grid = new Map<number, Dock[]>(); private t = 0; private root = new THREE.Group();
  private inst: Record<string, THREE.InstancedMesh> = {}; private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private leanQ = new THREE.Quaternion(); private v3 = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1); private up = new THREE.Vector3(0, 1, 0); private zAxis = new THREE.Vector3(0, 0, 1);

  constructor(private g: Game) {
    this.generate();
    const S = CONFIG.sharing, cap = 28, mk = (key: string, geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => { const m = new THREE.InstancedMesh(geo, mat, cap * n); m.count = 0; m.frustumCulled = false; this.inst[key] = m; this.root.add(m); };
    mk("bicycle", mergeGroup(makeVehicle("bicycle", S.bicycle.color)), MAT.solid(), S.bikesPerDock);
    mk("ebike", mergeGroup(makeVehicle("ebike", S.ebike.color)), MAT.solid(), S.ebikesPerDock);
    const normalizeInstBottom = (m: THREE.InstancedMesh) => {
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox;
      if (bb && Math.abs(bb.min.y) > 0.002 && Math.abs(bb.min.y) < 1.5) {
        m.geometry.translate(0, -bb.min.y, 0);
        m.geometry.computeBoundingBox();
      }
    };
    upgradeInstanced(this.inst.bicycle, "/models/vehicles/bicycle.glb", { paint: S.bicycle.color }).then((ok) => { if (ok) normalizeInstBottom(this.inst.bicycle); });
    upgradeInstanced(this.inst.ebike, "/models/vehicles/ebike.glb", { paint: S.ebike.color, hide: ["DeliveryBox"] }).then((ok) => { if (ok) normalizeInstBottom(this.inst.ebike); });
    const B = new Batch(); B.box(0xe9edf1, 7.6, 0.04, 0.12, 0, 0.03, -1.15).box(0xe9edf1, 7.6, 0.04, 0.12, 0, 0.03, 1.15).box(0xe9edf1, 0.12, 0.04, 2.3, -3.8, 0.03, 0).box(0xe9edf1, 0.12, 0.04, 2.3, 3.8, 0.03, 0).box(0x2a3644, 0.1, 2.6, 0.1, -4.1, 1.3, 0).box(0x10b89a, 0.16, 0.9, 1.5, -4.1, 2.45, 0);
    mk("pad", B.geometry(), MAT.solid(), 1);
    const sign = label("共享单车 · 电动车", 1.44, 0.84, { bg: "#10b89a", sub: "扫码用车 SHARED BIKES" }); (sign.material as THREE.Material).side = THREE.DoubleSide;
    mk("sign", sign.geometry, sign.material as THREE.Material, 1);
    g.scene.add(this.root);
    // 骑着共享车回到任意停放点：E 还车；步行站在车旁：F 锁车还车
    g.addInteract({ id: "sharelock", pos: new THREE.Vector3(), r: 4.5, key: "KeyF", prompt: () => { const r = this.rental; return r && !g.vehicles.current ? `F 锁车还车（${this.inZone(r.v.pos.x, r.v.pos.z) ? "停放点内" : `不在停放点，加收调度费 ¥${S.outOfZoneFee}`}）· 已用 ${Math.ceil(r.sec / 60)} 分钟` : null; }, act: () => this.end() });
  }

  // 在停放架局部坐标里裁剪附近路段。把架身按路面半宽外扩，保守留出路口空间。
  private crossesRoad(x: number, y: number, z: number, dx: number, dz: number): boolean {
    const w = this.g.world, S = CONFIG.sharing;
    const reach = Math.hypot(S.dockHalfLength, S.dockHalfWidth);
    let blocked = false;
    // 路网索引已为线段预留 24 m，查询架身覆盖的网格即可。
    w.segmentsIn(x - reach, z - reach, x + reach, z + reach, (way, ax, az, bx, bz, ay, by) => {
      const cls = w.wayClass[way];
      if (blocked || cls > 9) return;
      ax -= x; az -= z; bx -= x; bz -= z;
      // 跨层也保留站点中心的平面净距，防止地图选点吸附到桥面或隧道。
      const vx = bx - ax, vz = bz - az, hw = w.wayWidth[way] / 16;
      const t = Math.max(0, Math.min(1, -(ax * vx + az * vz) / (vx * vx + vz * vz || 1)));
      const gap = hw + (cls <= 6 ? 1.2 : 0.6);
      if ((ax + t * vx) ** 2 + (az + t * vz) ** 2 < gap * gap) { blocked = true; return; }
      const halfRoad = (cls <= 6 ? hw : w.deckHalfWidth(way)) + 0.15;
      let lo = 0, hi = 1;
      const clip = (a: number, b: number, half: number) => {
        const d = b - a;
        if (Math.abs(d) < 1e-9) return Math.abs(a) <= half;
        const t0 = (-half - a) / d, t1 = (half - a) / d;
        lo = Math.max(lo, Math.min(t0, t1));
        hi = Math.min(hi, Math.max(t0, t1));
        return lo <= hi;
      };
      blocked = clip(ax * dx + az * dz, bx * dx + bz * dz, S.dockHalfLength + halfRoad)
        && clip(ax * dz - az * dx, bx * dz - bz * dx, S.dockHalfWidth + halfRoad)
        && clip(ay - y, by - y, S.dockCollisionHeight);
    });
    return blocked;
  }

  // ---------- 停放点生成（全部由数据管线中的真实坐标派生，不新增坐标）
  private generate() {
    const g = this.g, w = g.world, city = w.city, S = CONFIG.sharing, sea = 1, taken = new Map<number, number[][]>();
    const cand: { name: string; x: number; z: number; src: string }[] = [];
    for (const L of city.metro.lines) for (const s of L.stations) if (s.inService) cand.push({ name: `${s.name}地铁站`, x: s.x, z: s.z, src: "地铁站" });
    for (const l of city.landmarks) if (!/_bridge$|airport|hills|dadeng|xiaodeng/.test(l.key)) cand.push({ name: l.name, x: l.x, z: l.z, src: "地标" });
    for (const c of POI_CATS) for (const q of city.pois) if (q.c === c) cand.push({ name: q.n, x: q.x, z: q.z, src: "POI" });
    const ok = (way: number) => { const f = w.wayFlags[way], c = w.wayClass[way]; return !(f & (F.bridge | F.tunnel | F.deck | F.steps | F.concept | F.link)) && ((c >= 2 && c <= 6) || c === 9); };
    const free = (x: number, z: number) => { const k = Math.floor(x / S.dockSpacing) * 100003 + Math.floor(z / S.dockSpacing); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of taken.get(k + a * 100003 + b) ?? []) if (Math.hypot(p[0] - x, p[1] - z) < S.dockSpacing) return false; return true; };
    for (const c of cand) {
      if (w.districtAt(c.x, c.z) === "gulangyu" || !w.districtAt(c.x, c.z)) continue;
      const hit = w.snapRoad(c.x, c.z, "bike", S.snapDist, ok); if (!hit) continue;
      const off = w.wayWidth[hit.way] / 16 + 2.4;
      for (const side of [1, -1]) {
        const x = hit.x + hit.dz * off * side, z = hit.z - hit.dx * off * side, d = w.districtAt(x, z);
        const h0 = w.heightAt(x, z);
        if (!d || d === "gulangyu" || h0 < sea + 0.4 || !free(x, z)) continue;
        const p = { x, z }; if (w.collide(p, 4.2)) continue;
        const y = g.groundAt(x, z, h0 + 0.3);
        if (this.crossesRoad(x, y, z, hit.dx, hit.dz)) continue;
        const k = Math.floor(x / S.dockSpacing) * 100003 + Math.floor(z / S.dockSpacing); (taken.get(k) ?? taken.set(k, []).get(k)!).push([x, z]);
        const dock: Dock = { id: this.docks.length, name: c.name, x, y, z, yaw: Math.atan2(hit.dx, hit.dz), face: Math.atan2(hit.dx, hit.dz) - (side * Math.PI) / 2, src: `${c.src} · 吸附到${w.wayLabel(hit.way) || "道路"}旁`, district: d };
        this.docks.push(dock); const gk = Math.floor(x / CELL) * 100003 + Math.floor(z / CELL); (this.grid.get(gk) ?? this.grid.set(gk, []).get(gk)!).push(dock);
        break;
      }
    }
  }
  docksNear(x: number, z: number, r: number): Dock[] {
    const out: Dock[] = [], n = Math.ceil(r / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (const d of this.grid.get((cx + a) * 100003 + cz + b) ?? []) if (Math.hypot(d.x - x, d.z - z) <= r) out.push(d);
    return out.sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z));
  }
  nearest(x: number, z: number): { dock: Dock; dist: number } | null {
    let best: Dock | null = null, bd = 1e12; for (const d of this.docks) { const q = (d.x - x) ** 2 + (d.z - z) ** 2; if (q < bd) { bd = q; best = d; } }
    return best ? { dock: best, dist: Math.sqrt(bd) } : null;
  }
  inZone(x: number, z: number) { return this.docksNear(x, z, CONFIG.sharing.zoneRadius).length > 0; }
  // 车位：单车在停放框前半段，电动车在后半段
  private slot(d: Dock, i: number): [number, number] { const o = -3.2 + i * 0.8 + (i >= CONFIG.sharing.bikesPerDock ? 0.5 : 0), s = Math.sin(d.yaw), c = Math.cos(d.yaw); return [d.x + s * o, d.z + c * o]; }
  private spot(d: Dock, kind: ShareKind): [number, number] { const S = CONFIG.sharing; return this.slot(d, kind === "bicycle" ? (S.bikesPerDock - 1) / 2 : S.bikesPerDock + (S.ebikesPerDock - 1) / 2); }

  // ---------- 计费
  fee(kind: ShareKind, sec: number): number { const P = CONFIG.sharing[kind], min = sec / 60; return Math.round((P.start + Math.ceil(Math.max(0, min - P.includedMin) / P.blockMin) * P.perBlock) * 10) / 10; }
  priceText(kind: ShareKind) { const P = CONFIG.sharing[kind]; return `¥${P.start} 含 ${P.includedMin} 分钟，之后每 ${P.blockMin} 分钟 ¥${P.perBlock}`; }
  status(): string | null { const r = this.rental; return r ? `${CONFIG.sharing[r.kind].name} · ${Math.ceil(r.sec / 60)} 分钟 · ${fmtDist(r.v.odo - r.odo0)} · 约 ¥${this.fee(r.kind, r.sec)}` : null; }

  unlock(kind: ShareKind, d: Dock): boolean {
    const g = this.g, S = CONFIG.sharing, P = S[kind];
    if (this.rental) { store.toast("你已经有一辆在用的共享车，请先还车。", "warn"); return false; }
    if (g.vehicles.current) return false;
    if (g.weather.outdoorSuspended) { store.toast("台风天气：共享单车 / 电动车暂停解锁（游戏模拟规则）。", "warn"); return false; }
    if (g.money < S.minBalance) { store.toast(`余额不足 ¥${S.minBalance}，无法解锁。`, "warn"); return false; }
    const [sx, sz] = this.spot(d, kind);
    const sp = { x: sx, z: sz };
    g.world.collide(sp, 0.55);
    const v = g.vehicles.addShared(kind, sp.x, sp.z, d.face, P.name, P.color, d.y);
    if (kind === "ebike") v.battery = 0.55 + Math.random() * 0.45;
    this.rental = { kind, v, sec: 0, odo0: v.odo, from: d.name, startHour: g.weather.hour };
    g.vehicles.enter(v);
    store.toast(`已解锁${P.name}（${this.priceText(kind)}${kind === "ebike" ? `，电量 ${Math.round(v.battery * 100)}%` : ""}）。骑到任意停放点按 E 还车。`, "good", 7);
    return true;
  }
  end(auto = false): boolean {
    const g = this.g, r = this.rental, S = CONFIG.sharing; if (!r) return false;
    if (g.vehicles.current === r.v) { if (Math.abs(r.v.speed) > 3 && !auto) { store.toast("请先减速停车再还车。", "warn", 2); return false; } r.v.speed = 0; g.vehicles.exit(); }
    const zone = this.inZone(r.v.pos.x, r.v.pos.z), base = this.fee(r.kind, r.sec), extra = zone ? 0 : S.outOfZoneFee, total = Math.round((base + extra) * 10) / 10, km = (r.v.odo - r.odo0) / 1000, name = S[r.kind].name;
    g.vehicles.remove(r.v); this.rental = null; g.stats.shared = (g.stats.shared ?? 0) + 1;
    const text = `${name}：${r.from} 出发，${fmtTime(r.startHour)}–${fmtTime(g.weather.hour)}，骑行 ${km.toFixed(1)} km / ${Math.ceil(r.sec / 60)} 分钟${extra ? `，未停入停放点加收调度费 ¥${extra}` : ""}`;
    g.addMoney(-total, `${auto ? "自动锁车结算" : "还车结算"} · ${name}`); this.log.unshift({ time: fmtTime(g.weather.hour), text, fee: total }); if (this.log.length > 20) this.log.pop();
    notify("共享出行", `${text}，共 ¥${total}（模拟计费）。`, fmtTime(g.weather.hour)); store.bump();
    return true;
  }
  // 导航到最近的停放点
  guide(): boolean { const p = this.g.player.pos, n = this.nearest(p.x, p.z); if (!n) return false; this.g.nav.set({ x: n.dock.x, z: n.dock.z, name: `共享单车停放点（${n.dock.name}）`, radius: 10 }); return true; }

  update(dt: number) {
    const g = this.g, p = g.player.pos, S = CONFIG.sharing, r = this.rental;
    if (r) {
      r.sec += dt * CONFIG.time.secondsPerRealSecond;
      const lock = g.interactables.find((x) => x.id === "sharelock"); if (lock) lock.pos.copy(r.v.pos);
      if (!g.vehicles.list.includes(r.v)) this.rental = null;
      else if (g.vehicles.current !== r.v && (Math.hypot(r.v.pos.x - p.x, r.v.pos.z - p.z) > S.autoLockDist || g.sys.director?.ride || (g.sys.metro?.state ?? "none") !== "none")) { store.toast("你已离开共享车，系统自动锁车结算。", "info", 5); this.end(true); }
    }
    this.t -= dt; if (this.t > 0) return; this.t = 0.5;
    this.near = this.docksNear(p.x, p.z, S.showRadius).slice(0, 28);
    const I = this.inst; let nb = 0, ne = 0, n = 0;
    const put = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, lean = 0) => { this.q.setFromAxisAngle(this.up, yaw); if (lean) { this.leanQ.setFromAxisAngle(this.zAxis, lean); this.q.multiply(this.leanQ); } this.m4.compose(this.v3.set(x, y, z), this.q, this.one); m.setMatrixAt(i, this.m4); };
    for (const d of this.near) {
      d.y = g.groundAt(d.x, d.z, d.y + 0.3);
      for (let i = 0; i < S.bikesPerDock + S.ebikesPerDock; i++) {
        const [x, z] = this.slot(d, i), eb = i >= S.bikesPerDock;
        const sy = g.groundAt(x, z, d.y + 0.5);
        put(eb ? I.ebike : I.bicycle, eb ? ne++ : nb++, x, sy + 0.01, z, d.face, 0.14);
      }
      const s = Math.sin(d.yaw), c = Math.cos(d.yaw);
      const yFwd = g.groundAt(d.x + s * 3.6, d.z + c * 3.6, d.y + 0.5);
      const yBack = g.groundAt(d.x - s * 3.6, d.z - c * 3.6, d.y + 0.5);
      const padY = Math.max(d.y, (yFwd + yBack) * 0.5);
      const padTilt = Math.max(-0.22, Math.min(0.22, -Math.atan2(yFwd - yBack, 7.2)));
      put(I.pad, n, d.x, padY, d.z, d.yaw + Math.PI / 2, padTilt);
      put(I.sign, n, d.x + s * 4.19, padY + 2.45 + 4.1 * Math.sin(-padTilt), d.z + c * 4.19, d.yaw); n++;
    }
    I.bicycle.count = nb; I.ebike.count = ne; I.pad.count = I.sign.count = n; for (const k in I) I[k].instanceMatrix.needsUpdate = true;
    g.removeInteract("share:");
    for (const d of this.near.slice(0, 4)) {
      if (Math.hypot(d.x - p.x, d.z - p.z) > 90) continue;
      for (const kind of ["bicycle", "ebike"] as ShareKind[]) { const [x, z] = this.spot(d, kind); g.addInteract({ id: `share:${kind}:${d.id}`, pos: new THREE.Vector3(x, d.y, z), r: 2.6, key: "KeyE", prompt: () => (this.rental ? null : `E 扫码解锁${S[kind].name}（${this.priceText(kind)}）`), act: () => this.unlock(kind, d) }); }
      g.addInteract({ id: `share:ret:${d.id}`, pos: new THREE.Vector3(d.x, d.y, d.z), r: S.zoneRadius, key: "KeyE", inVehicle: true, prompt: () => { const q = this.rental; return q && g.vehicles.current === q.v ? `E 还车并结算（${d.name} 停放点 · 已用 ${Math.ceil(q.sec / 60)} 分钟，约 ¥${this.fee(q.kind, q.sec)}）` : null; }, act: () => this.end() });
    }
  }
}
