// 轮渡：OSM 航线几何 + 厦门轮渡官网公开时刻快照（非永久数据，可由 tools/gis/fetch_ferry.py 刷新）。
// 码头购票、按船班候船、甲板航行、到岸；大风/台风按游戏规则停航。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { CONFIG } from "../game/config";
import { env } from "../game/env";
import { fmtTime, store } from "../game/store";
import { cut, hm, Ride, say } from "../game/kit";
import { bakeStaticGroup, box, cyl, label, makeFerry } from "../characters/models";
import { upgradeGroup } from "../city/assets";

export interface Dep { h: number; t: string; note?: string; simulated: boolean }
interface RouteGeom { r: any; cum: Float32Array; len: number }

export class Ferry {
  name = "ferry"; at: string | null = null; routes: RouteGeom[] = [];
  trip: { rg: RouteGeom; dir: 1 | -1; s: number; cam: Ride; boat: THREE.Group; from: string; to: string } | null = null;
  private amb: { rg: RouteGeom; boat: THREE.Group; s: number; dir: 1 | -1; wait: number; upgraded: boolean }[] = []; private myBoat = makeFerry(); private myBoatUpgraded = false;
  private terminals: { grp: THREE.Group; x: number; z: number; name: string; board: THREE.Mesh | null }[] = [];
  constructor(private g: Game) {
    const f = g.world.city.ferry;
    for (const r of f.routes) { const n = r.pts.length, cum = new Float32Array(n); for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); this.routes.push({ r, cum, len: cum[n - 1] }); }
    this.routes.forEach((rg, k) => { const boat = makeFerry(); boat.visible = false; g.scene.add(boat); this.amb.push({ rg, boat, s: rg.len * ((k * 0.37) % 1), dir: k % 2 ? 1 : -1, wait: 0, upgraded: false }); });
    this.myBoat.visible = false; g.scene.add(this.myBoat);
    const termWall = new THREE.MeshStandardMaterial({ color: 0xf1ede2, roughness: 0.72, metalness: 0.04 });
    const termRoof = new THREE.MeshStandardMaterial({ color: 0x164f92, roughness: 0.34, metalness: 0.28 });
    const termGlass = new THREE.MeshStandardMaterial({ color: 0x163854, roughness: 0.16, metalness: 0.35, transparent: true, opacity: 0.78 });
    const termWood = new THREE.MeshStandardMaterial({ color: 0x8f5f35, roughness: 0.62, metalness: 0.05 });
    const termStone = new THREE.MeshStandardMaterial({ color: 0xb0a99c, roughness: 0.85, metalness: 0.02 });
    const termTrim = new THREE.MeshStandardMaterial({ color: 0xdce4ec, roughness: 0.28, metalness: 0.65 });
    for (const t of f.terminals) {
      const p = this.landNear(t.x, t.z), y = g.world.heightAt(p[0], p[1]), grp = new THREE.Group(); grp.position.set(p[0], y, p[1]); grp.visible = false;
      // Granite plinth, glass waiting hall, warm teak columns & cantilevered coastal wave roof
      grp.add(box(10.6, 0.32, 6.4, termStone, 0, 0.16, 0));
      grp.add(box(8.8, 3.3, 4.6, termWall, 0, 1.95, -0.2));
      grp.add(box(7.2, 2.2, 4.72, termGlass, 0, 1.85, -0.2));
      for (const sx of [-4.2, -1.6, 1.6, 4.2]) grp.add(cyl(0.14, 3.6, termWood, sx, 2.0, 2.55, 8));
      const roof = box(11.2, 0.34, 6.8, termRoof, 0, 3.92, 0.1); roof.rotation.x = -0.05; grp.add(roof);
      grp.add(box(11.3, 0.10, 6.9, termTrim, 0, 3.74, 0.1));
      // Mooring bollards flanking pier entrance
      for (const sx of [-4.8, 4.8]) grp.add(cyl(0.16, 0.65, termTrim, sx, 0.55, 2.9, 8));
      bakeStaticGroup(grp);
      g.scene.add(grp);
      this.terminals.push({ grp, x: p[0], z: p[1], name: t.name, board: null });
      g.addInteract({ id: "ferryT:" + t.name, pos: new THREE.Vector3(p[0], y, p[1]), r: 16, key: "KeyE", prompt: () => `E 购票 / 查看船班（${t.name}）${g.weather.ferrySuspended ? "　⚠ 大风停航" : ""}`, act: () => { this.at = t.name; store.set({ panel: "ferry" }); g.input.unlock(); } });
      g.sys.crowd?.addZone({ x: p[0], z: p[1] + 6, r: 9, n: 7, kind: "tourist", hours: [7, 23] });
    }
  }
  // 码头节点可能在栈桥/水面上：向外搜索最近的陆地落脚点
  landNear(x: number, z: number): [number, number] {
    const w = this.g.world; for (let r = 0; r < 260; r += 6) for (let a = 0; a < 12; a++) { const px = x + Math.cos(a * 0.5236) * r, pz = z + Math.sin(a * 0.5236) * r, lc = w.landcoverAt(px, pz); if (w.heightAt(px, pz) > 1.6 && lc !== 8 && lc !== 20) return [px, pz]; }
    return [x, z];
  }
  terminal(name: string) { return this.g.world.city.ferry.terminals.find((t: any) => t.name === name); }
  routesFrom(name: string) { return this.routes.filter((rg) => rg.r.from === name || rg.r.to === name).map((rg) => ({ rg, dir: (rg.r.from === name ? 1 : -1) as 1 | -1, dest: rg.r.from === name ? rg.r.to : rg.r.from })); }
  // 某航线某方向当日船班（官网快照按月份/周末过滤；无时刻表的航线按营运时段生成模拟班次并标注）
  departures(rg: RouteGeom, dir: 1 | -1): Dep[] {
    const o = rg.r.official, date = this.g.weather.date, month = +date.slice(5, 7), wd = new Date(date + "T12:00:00").getDay(), weekend = wd === 0 || wd === 6;
    const list = o ? (dir > 0 ? o.out : o.back) ?? [] : [];
    if (list.length) return list.filter((d: any) => (!d.months || d.months.includes(month)) && (!d.weekendOnly || weekend)).map((d: any) => ({ h: hm(d.t), t: d.t, note: d.note, simulated: false })).sort((a: Dep, b: Dep) => a.h - b.h);
    const out: Dep[] = [], span = rg.r.id === "lundu_piano" ? [5.75, 24] : [7, 18]; for (let h = span[0] + (dir > 0 ? 0 : 0.25); h < span[1]; h += 0.5) out.push({ h, t: fmtTime(h), simulated: true }); return out;
  }
  next(rg: RouteGeom, dir: 1 | -1): Dep | null { const h = this.g.weather.hour; return this.departures(rg, dir).find((d) => d.h >= h - 0.02) ?? null; }
  fareOf(rg: RouteGeom) { const m = /([\d.]+)\s*元/.exec(rg.r.official?.fare ?? ""); return m ? +m[1] : 10; }

  private buying = false;
  // 购票并登船；wait=true 时把游戏时间快进到开船前（候船）
  buy(routeId: string, dir: 1 | -1, wait = true): string {
    const g = this.g, rg = this.routes.find((x) => x.r.id === routeId); if (!rg || this.trip || this.buying) return "无效航线";
    const fail = (m: string) => { store.toast(m, "warn", 6); return m; };
    if (g.player.locked || g.sys.fly?.active || g.sys.director?.ride || (g.sys.metro?.state && g.sys.metro.state !== "none")) return fail("请先结束当前飞行/乘车流程后再购票登船。");
    if (g.weather.ferrySuspended) return fail(`当前风速 ${g.weather.cur.wind.toFixed(0)} m/s，超过游戏设定的适航阈值 ${CONFIG.ferry.windLimit} m/s，轮渡全线停航。`);
    if (rg.r.official?.audience === "resident") return fail("该航线为鼓浪屿居民航线，游客请选择东渡、嵩屿、第一码头的游客航线（夜间可从轮渡码头前往三丘田）。");
    if (g.vehicles.current) return fail("请先下车：车辆不能上船，鼓浪屿禁止机动车与电动车。");
    const dep = this.next(rg, dir), fare = this.fareOf(rg); if (!dep) return fail("今日该方向已无船班，请查看其他航线或次日再来。");
    const waitMin = (dep.h - g.weather.hour) * 60; if (waitMin > CONFIG.ferry.boardWindowMin && !wait) return fail(`下一班 ${dep.t} 开船，还需等待 ${Math.round(waitMin)} 分钟。`);
    if (g.money < fare) return fail(`船票 ¥${fare}，现金不足。`);
    this.buying = true; g.money -= fare; store.set({ panel: null });
    cut(() => { this.buying = false; if (waitMin > 2) g.weather.setHour(dep.h - 0.03); this.depart(rg, dir, dep); }, 500);
    return "ok";
  }
  private depart(rg: RouteGeom, dir: 1 | -1, dep: Dep) {
    const g = this.g, from = dir > 0 ? rg.r.from : rg.r.to, to = dir > 0 ? rg.r.to : rg.r.from;
    if (!this.myBoatUpgraded) { this.myBoatUpgraded = true; upgradeGroup(this.myBoat, "/models/vehicles/ferry.glb", { mergeStatic: true }); }
    const cam: Ride = { label: `轮渡 ${from} → ${to}`, pos: new THREE.Vector3(), yaw: 0, eye: new THREE.Vector3(), dist: 46, height: 5, outdoor: true };
    this.trip = { rg, dir, s: dir > 0 ? 0 : rg.len, cam, boat: this.myBoat, from, to }; this.myBoat.visible = true; this.place(this.myBoat, rg, this.trip.s, dir, cam);
    g.sys.director.begin(cam, false); g.player.camPitch = 0.2;
    g.weather.timeScale = Math.max(1, (rg.r.durationMin * 60) / (rg.len / CONFIG.ferry.cruise));
    store.toast(`${dep.t} 班次${dep.simulated ? "（模拟班次）" : ""}：${from} → ${to}，航程约 ${rg.r.durationMin} 分钟。V 切换甲板视角，按住 Shift 快进。`, "info", 8);
    say(`欢迎乘坐厦门轮渡，本次航班由 ${from} 开往 ${to}。`, 6);
  }
  private place(boat: THREE.Group, rg: RouteGeom, s: number, dir: 1 | -1, cam?: Ride) {
    const { cum, r } = rg, n = cum.length; s = Math.max(0, Math.min(rg.len, s)); let i = 0; while (i < n - 2 && cum[i + 1] < s) i++;
    const a = r.pts[i], b = r.pts[i + 1], t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]) + (dir > 0 ? 0 : Math.PI), tm = env.uTime.value, wv = env.uWave.value, y = env.uSea.value - 0.75 + Math.sin(tm * 0.9 + x * 0.02) * 0.18 * wv;
    let d = yaw - boat.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); boat.rotation.set(Math.sin(tm * 0.7) * 0.012 * wv, boat.rotation.y + d * 0.06, Math.sin(tm * 1.1 + 1) * 0.02 * wv, "YXZ"); boat.position.set(x, y, z);
    if (cam) { const by = boat.rotation.y; cam.pos.set(x, y + 1.85, z); cam.yaw = by; cam.eye.set(x + Math.sin(by) * 12, y + 3.5, z + Math.cos(by) * 12); }
  }
  update(dt: number) {
    const g = this.g, susp = g.weather.ferrySuspended, cp = g.camera.position;
    for (const a of this.amb) {
      const ends = a.s <= 0 || a.s >= a.rg.len;
      if (a.wait > 0) a.wait -= dt; else if (!(susp && ends)) { a.s += a.dir * CONFIG.ferry.cruise * 0.8 * dt; if (a.s <= 0 || a.s >= a.rg.len) { a.s = Math.max(0, Math.min(a.rg.len, a.s)); a.dir = -a.dir as 1 | -1; a.wait = 40; } }
      if (a.boat.position.lengthSq() === 0) this.place(a.boat, a.rg, a.s, a.dir);
      const fd = Math.hypot(a.boat.position.x - cp.x, a.boat.position.z - cp.z);
      a.boat.visible = fd < 3800;
      if (a.boat.visible) {
        if (!a.upgraded) { a.upgraded = true; upgradeGroup(a.boat, "/models/vehicles/ferry.glb", { mergeStatic: true }); }
        this.place(a.boat, a.rg, a.s, a.wait > 0 ? (-a.dir as 1 | -1) : a.dir);
        const wantSh = fd < 280 && cp.y < 360;
        if (a.boat.userData._sh !== wantSh) { a.boat.userData._sh = wantSh; a.boat.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = wantSh; }); }
      }
    }
    for (const tm of this.terminals) {
      const td = Math.hypot(tm.x - cp.x, tm.z - cp.z);
      const show = cp.y < 650 && td < 1400;
      tm.grp.visible = show;
      if (show && !tm.board) {
        const lb = label(tm.name, 8.6, 1.5, { bg: "#1c5fa8", sub: "Ferry Terminal · 轮渡" });
        lb.position.set(0, 5, 0); (lb.material as THREE.Material).side = THREE.DoubleSide;
        tm.grp.add(lb); tm.board = lb;
      } else if (!show && tm.board && td > 2200) {
        tm.grp.remove(tm.board);
        const mt = tm.board.material as THREE.MeshBasicMaterial;
        mt.map?.dispose(); mt.dispose();
        tm.board = null;
      }
    }
    const t = this.trip; if (!t) return;
    const k = g.input.down("ShiftLeft") || g.input.down("ShiftRight") ? 4 : 1, end = t.dir > 0 ? t.rg.len : 0, rem = Math.abs(end - t.s), v = Math.min(CONFIG.ferry.cruise, 2 + rem * 0.12, 2 + Math.abs(t.s - (t.dir > 0 ? 0 : t.rg.len)) * 0.2);
    t.s += t.dir * Math.min(rem, v * dt * k); this.place(t.boat, t.rg, t.s, t.dir, t.cam);
    const pr = `${t.from} → ${t.to}　剩余 ${Math.round(rem)} m　|　V 甲板视角　Shift 快进`; if (store.get().prompt !== pr) store.set({ prompt: pr });
    if (rem < 1.5) this.arrive();
  }
  private arrive() {
    const g = this.g, t = this.trip!; this.trip = null; const term = this.terminal(t.to), p = this.landNear(term.x, term.z);
    const sea = env.uSea.value;
    let lx = p[0], lz = p[1];
    const road = g.world.nearestRoad(p[0], p[1], "foot", 120);
    if (road && g.world.heightAt(road.x, road.z) > sea + 0.3) { lx = road.x; lz = road.z; }
    else if (g.world.heightAt(p[0], p[1] + 5) > sea + 0.3) { lz = p[1] + 5; }
    cut(() => { g.sys.director.end(); this.myBoat.visible = false; g.weather.timeScale = CONFIG.time.secondsPerRealSecond; g.player.teleport(lx, lz); g.stats.ferry++; store.set({ prompt: null });
      const d = g.world.districtAt(p[0], p[1]); store.toast(`已抵达 ${t.to}${d === "gulangyu" ? "。鼓浪屿全岛步行：没有机动车，慢慢走。" : "。"}`, "good", 7); g.sys.jobs?.onEvent?.("ferry:" + t.to); });
  }
  // UI 数据：某码头可乘航线 + 接下来的班次
  board(name: string) {
    return this.routesFrom(name).map(({ rg, dir, dest }) => { const deps = this.departures(rg, dir), h = this.g.weather.hour, up = deps.filter((d) => d.h >= h - 0.02).slice(0, 6), o = rg.r.official;
      return { id: rg.r.id as string, dir, dest, name: rg.r.name as string, durationMin: rg.r.durationMin as number, lengthM: rg.len, fare: this.fareOf(rg), fareText: (o?.fare ?? "模拟票价 ¥10") as string, hours: (o?.hours ?? "模拟营运时段") as string, published: (o?.published ?? "") as string, url: (o?.url ?? "") as string, resident: o?.audience === "resident", source: rg.r.scheduleSource as string, estimated: !!rg.r.estimatedGeometry, upcoming: up, total: deps.length }; });
  }
}
