// 职业系统：快递员、外卖骑手、地铁通勤族。订单起终点取自 OSM 设施/建筑并经真实路网验证连通。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { CONFIG, DISTRICT_NAMES } from "../game/config";
import { fmtDist, fmtTime, store } from "../game/store";
import { cut, Frame, notify, pick, rectFloor, say } from "../game/kit";
import { box, label, M, makePerson, PersonRig } from "../characters/models";
import { addDays } from "../weather/sun";
import { COMMUTE_ROUTES, COURIER_ROUTES, DISHES, FOOD_ROUTES, PARCELS, SURNAMES, CommuteTpl } from "../missions/routes";
import type { Vehicle } from "../vehicles/vehicles";

export interface Place { name: string; x: number; z: number; district: string; source?: string }
export interface Offer { job: "courier" | "food"; id: string; tpl: string; route: string; pickup: Place; drop: Place; dropKind: string; recipient: string; cargo: string; km: number; limitSec: number; reward: number; tags: string[]; roadOk: boolean }
export interface ActiveOrder extends Offer { stage: "to_pickup" | "loading" | "to_drop" | "handover"; left: number; late: boolean; van?: Vehicle; customer: { x: number; z: number; y: number }; busyT: number; warned: boolean }
export interface Commute { tpl: CommuteTpl; stage: "home" | "to_station" | "in_metro" | "to_office" | "done"; home: Place | null; office: Place; startHour: number; legsText: string[]; checkedWorkplace: boolean }
export interface Done { job: string; title: string; reward: number; note: string; time: string; stars?: number }
const KIND_CN: Record<string, string> = { residential: "住宅", campus: "校园", office: "写字楼/商业" };

export class Jobs {
  name = "jobs"; order: ActiveOrder | null = null; commute: Commute | null = null; streak = { courier: 0, food: 0 }; history: Done[] = []; rating = { sum: 0, n: 0 };
  private offersCache: Record<string, { key: string; list: Offer[] }> = {}; private seq = 1000 + Math.floor(Math.random() * 8000);
  private npc: PersonRig = makePerson(0x3ec1d3, 0x30343c); private marker: THREE.Mesh; private crates: THREE.Mesh[] = []; private room = new THREE.Group(); private roomFrame = new Frame(0, 0, 0); private roomFloor: any; private suspendedToast = false;
  constructor(private g: Game) {
    this.npc.root.visible = false; g.scene.add(this.npc.root);
    this.marker = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.1, 4), new THREE.MeshBasicMaterial({ color: 0xffd23f })); this.marker.rotation.x = Math.PI; this.marker.visible = false; g.scene.add(this.marker);
    for (let k = 0; k < 4; k++) { const c = box(0.55, 0.45, 0.55, M([0xc59b6d, 0xb98a58, 0xd7b388, 0xa87c4f][k])); c.visible = false; g.scene.add(c); this.crates.push(c); }
    this.buildRoom();
    for (const d of g.world.city.jobs.depots) {
      const y = g.world.heightAt(d.x, d.z), grp = new THREE.Group(); grp.position.set(d.x, y, d.z); grp.visible = false;
      grp.add(box(0.25, 7, 0.25, M(0x1f4e79), 0, 3.5, 0));
      g.scene.add(grp);
      this.bills.push({ grp, lb: null, x: d.x, z: d.z, title: d.kind === "airport_cargo" ? "机场货运站" : "XL 快递网点", sub: d.name.slice(0, 18) });
    }
  }
  private bills: { grp: THREE.Group; lb: THREE.Mesh | null; x: number; z: number; title: string; sub: string }[] = [];
  get active() { return !!this.order || (!!this.commute && this.commute.stage !== "done"); }
  private lm(k: string) { return this.g.world.city.landmarks.find((l: any) => l.key === k); }
  private nearRoad(x: number, z: number, mode: "car" | "bike" | "foot", max = 300) { const w = this.g.world; return w.snapRoad(x, z, mode, max, (wy) => !(w.wayFlags[wy] & 3) && (mode !== "car" || w.wayClass[wy] <= 6)); }

  // ---------- 订单生成
  offers(job: "courier" | "food"): Offer[] {
    const g = this.g, key = `${Math.floor(g.weather.hour * 2)}|${g.weather.presetId}|${this.history.length}`, c = this.offersCache[job]; if (c && c.key === key) return c.list;
    const list: Offer[] = [], city = g.world.city, w = g.world, J = CONFIG.jobs;
    const person = () => pick(SURNAMES) + (Math.random() < 0.5 ? "先生" : "女士");
    if (job === "courier") for (const t of COURIER_ROUTES) {
      const depots = city.jobs.depots.filter((d: any) => d.district === t.depotDistrict && (t.depotKind ? d.kind === t.depotKind : d.kind !== "airport_cargo")), near = this.lm(t.dropNear); if (!depots.length || !near) continue;
      const dep = t.depotKind ? depots[0] : depots.filter((d: any) => this.nearRoad(d.x, d.z, "car", 250)).sort((a: any, b: any) => (a.kind === "post_office" ? 0 : 1) - (b.kind === "post_office" ? 0 : 1) || Math.hypot(a.x - near.x, a.z - near.z) - Math.hypot(b.x - near.x, b.z - near.z))[0]; if (!dep) continue;
      const cands = city.jobs.addresses.filter((a: any) => (!t.dropKinds || t.dropKinds.includes(a.k)) && (!t.dropDistrict || a.d === t.dropDistrict) && Math.hypot(a.x - near.x, a.z - near.z) < (t.dropDistrict ? 6000 : 1500) && this.nearRoad(a.x, a.z, "foot", 160)); if (!cands.length) continue;
      const dr = this.nearRoad(dep.x, dep.z, "car", 250)!; let a: any = pick<any>(cands), r = w.route(dr.x, dr.z, a.x, a.z, "car");
      for (let n = 0; n < 8 && (!r.ok || a.d === "gulangyu"); n++) { a = pick<any>(cands); r = w.route(dr.x, dr.z, a.x, a.z, "car"); } if (!r.ok || a.d === "gulangyu") continue; const km = r.length / 1000;
      const o: Offer = { job, id: `XL${g.weather.date.slice(5).replace("-", "")}${this.seq++}`, tpl: t.id, route: t.name, pickup: { name: dep.name, x: dep.x, z: dep.z, district: dep.district, source: dep.source }, drop: { name: a.n, x: a.x, z: a.z, district: a.d, source: a.s }, dropKind: a.k, recipient: person(), cargo: pick(PARCELS), km, limitSec: Math.max(J.courier.minTime, J.courier.timePerKm * km), reward: Math.round(J.courier.base + J.courier.perKm * km), tags: [], roadOk: r.ok };
      if (this.streak.courier > 0) o.tags.push(`连单 ×${this.streak.courier + 1} +${Math.round(Math.min(5, this.streak.courier) * J.courier.streakBonus * 100)}%`); list.push(o);
    }
    else for (const t of FOOD_ROUTES) {
      const pn = this.lm(t.pickupNear); if (!pn) continue;
      const shops = city.pois.filter((p: any) => (p.c === "food" || p.c === "cafe") && Math.hypot(p.x - pn.x, p.z - pn.z) < 2600 && this.nearRoad(p.x, p.z, "bike", 22)).sort((a: any, b: any) => Math.hypot(a.x - pn.x, a.z - pn.z) - Math.hypot(b.x - pn.x, b.z - pn.z)).slice(0, 6); if (!shops.length) continue;
      const shop: any = pick<any>(shops), dn = this.lm(pick(t.dropNear)); if (!dn) continue;
      const cands = city.jobs.addresses.filter((a: any) => (!t.dropKinds || t.dropKinds.includes(a.k)) && Math.hypot(a.x - dn.x, a.z - dn.z) < 1700 && Math.hypot(a.x - shop.x, a.z - shop.z) > 250 && this.nearRoad(a.x, a.z, "foot", 160)); if (!cands.length) continue;
      let a: any = pick<any>(cands), r = w.route(shop.x, shop.z, a.x, a.z, "bike"); for (let n = 0; n < 8 && !r.ok; n++) { a = pick<any>(cands); r = w.route(shop.x, shop.z, a.x, a.z, "bike"); } if (!r.ok) continue;
      const km = r.length / 1000, F = J.food, h = g.weather.hour, tags: string[] = []; let mult = 1;
      if (h >= F.lunch[0] && h <= F.lunch[1]) { tags.push(`午高峰 +${F.peakBonus * 100}%`); mult += F.peakBonus; } else if (h >= F.dinner[0] && h <= F.dinner[1]) { tags.push(`晚高峰 +${F.peakBonus * 100}%`); mult += F.peakBonus; }
      if (g.weather.cur.rain > 0.2) { tags.push(`雨天补贴 +${F.rainBonus * 100}%`); mult += F.rainBonus; }
      if (this.streak.food > 0) { const b = Math.min(5, this.streak.food) * F.streakBonus; tags.push(`连单 ×${this.streak.food + 1} +${Math.round(b * 100)}%`); mult += b; }
      const dish = pick(shop.c === "cafe" ? DISHES.cafe : /麦当劳|肯德基|汉堡|KFC/i.test(shop.n) ? DISHES.fast : DISHES.local);
      list.push({ job, id: `WM${this.seq++}`, tpl: t.id, route: t.name, pickup: { name: shop.n, x: shop.x, z: shop.z, district: shop.d, source: shop.s }, drop: { name: a.n, x: a.x, z: a.z, district: a.d, source: a.s }, dropKind: a.k, recipient: person(), cargo: dish, km, limitSec: Math.max(F.minTime, F.timePerKm * km), reward: Math.round((F.base + F.perKm * km) * mult * 10) / 10, tags, roadOk: r.ok });
    }
    this.offersCache[job] = { key, list }; return list;
  }
  canWork(job: string): string | null { const w = this.g.weather; if (this.active) return "请先完成或取消当前任务。"; if (job !== "commute" && w.outdoorSuspended) return "恶劣天气（台风级风雨）：户外配送暂停接单。"; return null; }

  accept(o: Offer, travel = false): boolean {
    const g = this.g, why = this.canWork(o.job); if (why) { store.toast(why, "warn"); return false; }
    const foot = this.nearRoad(o.drop.x, o.drop.z, "foot", 160)!, side = Math.sign((o.drop.x - foot.x) * -foot.dz + (o.drop.z - foot.z) * foot.dx) || 1, off = g.world.wayWidth[foot.way] / 16 + 2.2;
    const cx = foot.x - foot.dz * side * off, cz = foot.z + foot.dx * side * off;
    const ord: ActiveOrder = { ...o, stage: "to_pickup", left: o.limitSec, late: false, customer: { x: cx, z: cz, y: g.world.surfaceAt(cx, cz, foot.y + 1) }, busyT: 0, warned: false };
    this.order = ord; store.set({ panel: null });
    if (travel) { const r = this.nearRoad(o.pickup.x, o.pickup.z, "foot", 300); if (g.vehicles.current) g.vehicles.exit(true); g.player.teleport(r ? r.x : o.pickup.x, r ? r.z : o.pickup.z); }
    if (o.job === "courier") {
      const r = this.nearRoad(o.pickup.x, o.pickup.z, "car", 250)!; ord.van = g.vehicles.spawn("van", r.x + r.dz * 1.5, r.z - r.dx * 1.5, Math.atan2(r.dx, r.dz)); ord.van.pos.y = g.groundAt(ord.van.pos.x, ord.van.pos.z, r.y + 1); g.vehicles.sync(ord.van);
      notify("XL 快递调度", `订单 ${o.id}：到「${o.pickup.name}」装载 ${o.cargo}，送至 ${DISTRICT_NAMES[o.drop.district] ?? ""}「${o.drop.name}」${o.recipient}。时限 ${Math.round(o.limitSec / 60)} 分钟。`, fmtTime(g.weather.hour));
      store.toast(`已接快递单 ${o.id}。前往网点「${o.pickup.name}」装货，公司面包车停在网点路边。`, "good", 7);
    } else {
      if (!g.vehicles.current || g.vehicles.current.kind !== "ebike") { const have = g.vehicles.list.find((v) => v.kind === "ebike" && !v.shared && Math.hypot(v.pos.x - g.player.pos.x, v.pos.z - g.player.pos.z) < 60); if (!have) g.vehicles.summon("ebike"); }
      notify("外卖平台", `新订单 ${o.id}：到「${o.pickup.name}」取 ${o.cargo}，送至「${o.drop.name}」${o.recipient}。${o.tags.join("，")}`, fmtTime(g.weather.hour));
      store.toast(`已接外卖单 ${o.id}。骑电动车前往「${o.pickup.name}」取餐。`, "good", 7);
    }
    g.nav.set({ x: o.pickup.x, z: o.pickup.z, name: o.pickup.name, radius: 24 }, true); this.bind(); return true;
  }
  cancel(quiet = false) {
    const o = this.order;
    if (o) {
      if (!quiet) { this.streak[o.job] = 0; this.g.addMoney(-5, "取消订单违约金"); }
      this.clearOrder();
    }
    if (this.commute) {
      const inHome = this.commute.stage === "home";
      const homePos = this.commute.home;
      this.commute = null; this.g.sys.metro.setItinerary(null); this.g.sys.metro.onArrive = null; this.leaveRoom();
      if (inHome && homePos && !quiet) {
        const r = this.nearRoad(homePos.x, homePos.z, "foot", 300);
        this.g.player.teleport(r ? r.x : homePos.x, r ? r.z : homePos.z);
      }
      this.g.removeInteract("job:"); this.g.nav.set(null); store.set({ task: null });
    }
  }
  private clearOrder() { this.order = null; this.g.player.locked = false; this.npc.root.visible = false; this.marker.visible = false; this.crates.forEach((c) => (c.visible = false)); this.g.removeInteract("job:"); this.g.nav.set(null); store.set({ task: null }); }

  private bind() {
    const g = this.g, o = this.order!; g.removeInteract("job:"); const py = g.world.heightAt(o.pickup.x, o.pickup.z);
    g.addInteract({ id: "job:pickup", pos: new THREE.Vector3(o.pickup.x, py, o.pickup.z), r: 30, key: "KeyE", inVehicle: o.job === "food", prompt: () => (o.stage !== "to_pickup" ? null : o.job === "courier" ? (g.vehicles.current ? null : `E 装载货物（${o.cargo} → 面包车）`) : Math.abs(g.vehicles.current?.speed ?? 0) > 1 ? "请先停车再取餐" : `E 到店取餐（${o.pickup.name} · ${o.cargo}）`), act: () => this.load() });
    g.addInteract({ id: "job:swap", pos: new THREE.Vector3(o.pickup.x, py, o.pickup.z), r: 30, key: "KeyF", inVehicle: true, prompt: () => { const v = g.vehicles.current; return o.job === "food" && v && v.kind === "ebike" && v.battery < 0.6 ? `F 在店旁换电柜换电 ¥3（当前 ${Math.round(v.battery * 100)}%）` : null; }, act: () => { const v = g.vehicles.current; if (v && g.money >= 3) { v.battery = 1; g.addMoney(-3, "换电"); } } });
    g.addInteract({ id: "job:drop", pos: new THREE.Vector3(o.customer.x, o.customer.y, o.customer.z), r: 4.2, key: "KeyE", prompt: () => (o.stage === "to_drop" ? `E 将${o.job === "courier" ? "快递" : "外卖"}交给 ${o.recipient}` : null), act: () => this.handover() });
  }
  load(): boolean {
    const g = this.g, o = this.order; if (!o || o.stage !== "to_pickup" || Math.hypot(g.player.pos.x - o.pickup.x, g.player.pos.z - o.pickup.z) > 34) return false;
    if (o.job === "courier" && g.vehicles.current) return false;
    if (o.job === "food" && Math.abs(g.vehicles.current?.speed ?? 0) > 1.2) { store.toast("请先停车再取餐。", "warn", 2); return false; }
    o.stage = "loading"; o.busyT = o.job === "courier" ? 3.4 : g.isPeak() || this.foodPeak() ? 4.5 : 2.2; g.player.locked = true;
    store.toast(o.job === "courier" ? "正在装车…" : this.foodPeak() ? "高峰时段出餐较慢，等待取餐…" : "商家正在打包…", "info", 3); return true;
  }
  foodPeak() { const h = this.g.weather.hour, F = CONFIG.jobs.food; return (h >= F.lunch[0] && h <= F.lunch[1]) || (h >= F.dinner[0] && h <= F.dinner[1]); }
  handover(): boolean {
    const g = this.g, o = this.order; if (!o || o.stage !== "to_drop" || g.vehicles.current || Math.hypot(g.player.pos.x - o.customer.x, g.player.pos.z - o.customer.z) > 6) return false;
    o.stage = "handover"; o.busyT = 1.6; g.player.locked = true; return true;
  }
  private finish() {
    const g = this.g, o = this.order!, J = CONFIG.jobs; let pay = o.reward, note = "准时送达", stars: number | undefined;
    if (o.job === "courier") { if (o.late) { pay = Math.round(pay * J.courier.lateFactor); note = "超时送达，运费扣减"; this.streak.courier = 0; } else { pay = Math.round(pay * (1 + Math.min(5, this.streak.courier) * J.courier.streakBonus)); this.streak.courier++; } g.stats.courier++; }
    else { const over = -o.left / o.limitSec; stars = o.late ? (over > 0.5 ? 2 : 3) : o.left / o.limitSec > 0.25 ? 5 : 4; if (g.weather.cur.rain > 0.4 && stars < 5) stars++; if (o.late) { pay = Math.round(pay * 0.6 * 10) / 10; note = "超时送达"; this.streak.food = 0; } else this.streak.food++; this.rating.sum += stars; this.rating.n++; note += `　顾客评价 ${"★".repeat(stars)}${"☆".repeat(5 - stars)}`; g.stats.food++; }
    g.addMoney(pay, `${o.job === "courier" ? "快递" : "外卖"}订单 ${o.id}　${note}`);
    this.history.unshift({ job: o.job, title: `${o.pickup.name} → ${o.drop.name}`, reward: pay, note, time: fmtTime(g.weather.hour), stars });
    notify(o.recipient, o.job === "food" ? (stars! >= 4 ? "收到啦，谢谢小哥，辛苦了！" : "有点慢哦，下次快一点。") : "快递已签收，谢谢。", fmtTime(g.weather.hour));
    const st = this.streak[o.job]; this.clearOrder(); delete this.offersCache[o.job];
    store.toast(st > 1 ? `连续完成 ${st} 单！下一单有连单奖励。按 Tab 继续接单${o.job === "courier" ? "或返回网点" : ""}。` : `订单完成。按 Tab 继续接单${o.job === "courier" ? "或返回网点" : ""}。`, "good", 6); g.save(true);
  }

  // ---------- 地铁通勤
  commuteOptions() { const op = this.g.sys.airport?.mode === "operational"; return COMMUTE_ROUTES.map((t) => { const legs = !t.needsAirport || op ? this.g.sys.metro.plan(t.from, t.to) : null; return { ...t, available: !!legs, legs: legs ?? [], reason: t.needsAirport && !op ? "需在机场面板切换到“正式投运模拟”情景（现实中机场线尚未运营）" : legs ? "" : "当前线网无法连通" }; }); }
  startCommute(id: string): boolean {
    const g = this.g, why = this.canWork("commute"); if (why) { store.toast(why, "warn"); return false; }
    const t = COMMUTE_ROUTES.find((x) => x.id === id)!, metro = g.sys.metro, legs = metro.plan(t.from, t.to);
    if (t.needsAirport && g.sys.airport?.mode !== "operational") { store.toast("该通勤路线使用机场延伸段：现实中尚未运营，请先在机场面板切换到“正式投运模拟”情景。", "warn", 7); return false; }
    if (!legs) { store.toast("线网无法连通该路线。", "warn"); return false; }
    const A = g.world.city.jobs.addresses, sf = metro.stationNames().includes(t.from) && metro.nearestStation(0, 0) ? metro.lines().flatMap((l: any) => l.stations).find((s: any) => s.name === t.from) : null, st = metro.lines().flatMap((l: any) => l.stations).find((s: any) => s.name === t.to);
    if (!sf || !st) return false;
    const nearest = (x: number, z: number, kinds: string[], min: number) => A.filter((a: any) => kinds.includes(a.k) && Math.hypot(a.x - x, a.z - z) > min && this.nearRoad(a.x, a.z, "foot", 160)).sort((a: any, b: any) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    const off = nearest(st.x, st.z, ["office"], 60) ?? nearest(st.x, st.z, ["office", "campus", "residential"], 60), hm = t.needsAirport ? null : nearest(sf.x, sf.z, ["residential"], 80);
    const office: Place = { name: off.n, x: off.x, z: off.z, district: off.d, source: off.s }, home: Place | null = hm ? { name: hm.n, x: hm.x, z: hm.z, district: hm.d, source: hm.s } : null;
    // 早晨开始：若已过 8:10 则推进到次日
    if (g.weather.hour > 8.2 || g.weather.hour < 5) { if (g.weather.hour > 8.2) g.weather.date = addDays(g.weather.date, 1); }
    g.weather.setHour(7.35);
    const legsText = legs.map((l: any) => `${l.line} 号线 ${l.from} → ${l.to}（${l.stops} 站，${l.towards} 方向）`);
    this.commute = { tpl: t, stage: home ? "home" : "to_station", home, office, startHour: 7.35, legsText, checkedWorkplace: false }; store.set({ panel: null });
    if (g.vehicles.current) g.vehicles.exit(true); g.sys.metro.autoAlight = false;
    cut(() => {
      if (home) { this.enterRoom(home); store.toast(`早上 07:21，闹钟响了。E 起床，F 查看今日工作地点，然后出门去 ${t.from} 站。`, "info", 9); }
      else { const e = metro.lines().flatMap((l: any) => l.stations).find((s: any) => s.name === t.from); g.player.teleport(e.x + 6, e.z + 8); this.commute!.checkedWorkplace = true; this.toStation(); store.toast(`今日从 ${t.homeLabel ?? t.from} 出发，目的地「${office.name}」（${t.to} 站）。`, "info", 8); }
    });
    metro.onArrive = (ev: string) => this.onMetro(ev);
    notify("公司考勤", `今日工作地点：「${office.name}」（${DISTRICT_NAMES[office.district] ?? ""}，${t.to} 站附近）。请于 ${fmtTime(CONFIG.jobs.commute.lateAfter)} 前打卡。`, "07:20");
    return true;
  }
  private buildRoom() {
    const r = this.room, wall = M(0xefe6d8), fl = M(0xb58a5c);
    r.add(box(7, 0.2, 6, fl, 0, -0.1, 0), box(7, 0.2, 6, M(0xf7f3ea), 0, 2.9, 0), box(0.2, 3, 6, wall, -3.5, 1.4, 0), box(0.2, 3, 6, wall, 3.5, 1.4, 0), box(7, 3, 0.2, wall, 0, 1.4, -3), box(7, 3, 0.2, wall, 0, 1.4, 3));
    r.add(box(2, 0.45, 1.5, M(0x5d7ea8), -2.2, 0.3, -2), box(0.6, 0.15, 0.4, M(0xffffff), -2.9, 0.6, -2), box(1.4, 0.75, 0.7, M(0x8a6a48), 2.5, 0.38, -2.4), box(0.9, 2.0, 0.08, M(0x6b4a2f), 2, 1.0, 2.92), box(0.9, 0.08, 0.5, M(0xfff1c9, 0xffe7a0), 0, 2.78, 0));
    const win = label("窗外：晨光中的厦门", 2.6, 1.3, { bg: "#7fb7e6", fg: "#ffffff" }); win.position.set(-0.6, 1.6, -2.88); r.add(win);
    const ph = label("今日工作地点 · 按 F 查看手机", 1.3, 0.5, { bg: "#16202b" }); ph.position.set(2.5, 1.1, -2.85); r.add(ph);
    r.visible = false; this.g.scene.add(r);
    this.roomFloor = rectFloor("home-room", this.roomFrame, -3.4, 3.4, -2.9, 2.9, 0);
  }
  private enterRoom(home: Place) {
    const g = this.g, y = g.world.heightAt(home.x, home.z) - 40; this.roomFrame.set(home.x, home.z, 0); this.room.position.set(home.x, y, home.z); this.room.visible = true; this.roomFloor.y = y;
    if (!g.floors.includes(this.roomFloor)) g.floors.push(this.roomFloor);
    g.player.teleport(home.x - 1.6, home.z - 0.8, y, 0); g.player.camDist = 3.2; let up = false; const c = this.commute!;
    g.addInteract({ id: "job:bed", pos: new THREE.Vector3(home.x - 2.2, y, home.z - 2), r: 3, key: "KeyE", prompt: () => (up ? null : "E 起床洗漱"), act: () => { up = true; store.toast("起床、洗漱、换好衣服。", "info", 3); } });
    g.addInteract({ id: "job:phone", pos: new THREE.Vector3(home.x + 2.5, y, home.z - 2.4), r: 4, key: "KeyF", prompt: () => "F 查看今日工作地点", act: () => { c.checkedWorkplace = true; store.toast(`今日工作地点：「${c.office.name}」。路线：${c.legsText.join("；")}。${fmtTime(CONFIG.jobs.commute.lateAfter)} 前打卡。`, "info", 10); } });
    g.addInteract({ id: "job:door", pos: new THREE.Vector3(home.x + 2, y, home.z + 2.6), r: 2.6, key: "KeyE", prompt: () => (!up ? "先起床（床边按 E）" : !c.checkedWorkplace ? "先查看今日工作地点（书桌旁按 F）" : `E 出门（${home.name}）`), act: () => { if (up && c.checkedWorkplace) cut(() => this.leaveHome()); } });
  }
  private leaveRoom() { const g = this.g; if (!this.room.visible) return; this.room.visible = false; g.floors = g.floors.filter((f) => f !== this.roomFloor); g.player.camDist = 6; }
  leaveHome() { const g = this.g, c = this.commute; if (!c || c.stage !== "home" || !c.home) return; this.leaveRoom(); g.removeInteract("job:"); const r = this.nearRoad(c.home.x, c.home.z, "foot", 200)!; g.player.teleport(r.x, r.z); this.toStation(); }
  private toStation() { const g = this.g, c = this.commute!, s = g.sys.metro.lines().flatMap((l: any) => l.stations).find((x: any) => x.name === c.tpl.from); c.stage = "to_station"; const en = g.sys.metro.entrance(c.tpl.from) ?? { x: s.x, z: s.z - 2 }; g.nav.set({ x: en.x, z: en.z, name: `地铁 ${c.tpl.from} 站`, radius: 6 }, true); g.sys.metro.setItinerary(g.sys.metro.plan(c.tpl.from, c.tpl.to)); store.toast(`步行前往 ${c.tpl.from} 站（地面站牌处按 E 进站）。`, "info", 6); }
  private onMetro(ev: string) {
    const c = this.commute, g = this.g; if (!c) return; const [k, name] = ev.split(":");
    if (k === "exit" && name === c.tpl.to && c.stage === "in_metro") { c.stage = "to_office"; g.nav.set({ x: c.office.x, z: c.office.z, name: c.office.name, radius: 16 }, true); const y = g.world.heightAt(c.office.x, c.office.z);
      g.addInteract({ id: "job:clock", pos: new THREE.Vector3(c.office.x, y, c.office.z), r: 26, key: "KeyE", prompt: () => `E 上班打卡（${c.office.name}）`, act: () => this.clockIn() }); store.toast(`出站后步行前往「${c.office.name}」打卡。`, "info", 6); }
  }
  clockIn(): boolean {
    const g = this.g, c = this.commute; if (!c || c.stage !== "to_office" || Math.hypot(g.player.pos.x - c.office.x, g.player.pos.z - c.office.z) > 30) return false;
    const h = g.weather.hour, J = CONFIG.jobs.commute, lateMin = Math.max(0, Math.round((h - J.lateAfter) * 60)), pay = lateMin ? Math.max(60, J.salary - Math.min(160, lateMin * 4)) : J.salary, mins = Math.round((h - c.startHour) * 60);
    c.stage = "done"; g.stats.commute++; g.addMoney(pay, lateMin ? `迟到 ${lateMin} 分钟，日薪扣减` : "准时打卡 · 今日日薪");
    this.history.unshift({ job: "commute", title: `${c.tpl.from} → ${c.tpl.to} · ${c.office.name}`, reward: pay, note: `${fmtTime(h)} 打卡${lateMin ? "（迟到）" : "（准时）"}，通勤 ${mins} 分钟`, time: fmtTime(h) });
    notify("公司考勤", `${fmtTime(h)} 打卡成功${lateMin ? `，迟到 ${lateMin} 分钟` : ""}。通勤用时 ${mins} 分钟。`, fmtTime(h));
    g.removeInteract("job:"); g.nav.set(null); g.sys.metro.setItinerary(null); g.sys.metro.onArrive = null; store.set({ task: null }); this.commute = null; g.save(true); return true;
  }
  onEvent(_ev: string) {}

  private hudT = 0;
  update(dt: number) {
    const g = this.g, o = this.order, c = this.commute, p = g.player.pos, cam = g.camera.position;
    for (const b of this.bills) {
      const bd = Math.hypot(b.x - cam.x, b.z - cam.z);
      const vis = cam.y < 520 && bd < 900;
      b.grp.visible = vis;
      if (vis) {
        if (!b.lb) {
          const lb = label(b.title, 5, 1.2, { bg: "#1f4e79", sub: b.sub });
          lb.position.set(0, 7.5, 0); lb.userData.bill = true;
          b.grp.add(lb); b.lb = lb;
        }
        b.lb.rotation.y = Math.atan2(cam.x - b.x, cam.z - b.z);
      } else if (b.lb && bd > 1600) {
        b.grp.remove(b.lb);
        const mt = b.lb.material as THREE.MeshBasicMaterial;
        mt.map?.dispose(); mt.dispose();
        b.lb = null;
      }
    }
    this.hudT -= dt; const hud = this.hudT <= 0; if (hud) this.hudT = 0.25;
    if (o) {
      const susp = g.weather.outdoorSuspended;
      if (susp && !this.suspendedToast) { this.suspendedToast = true; store.toast("恶劣天气：平台已暂停户外配送计时，请就近避险，风雨减弱后继续。", "bad", 8); } else if (!susp) this.suspendedToast = false;
      if (!susp && o.stage !== "loading" && o.stage !== "handover") o.left -= dt;
      if (o.left < 0 && !o.late) { o.late = true; store.toast(o.job === "courier" ? "订单已超时：送达后运费将被扣减。" : "订单已超时：将影响顾客评价与收入。", "bad", 6); }
      if (o.left < 60 && !o.warned && !o.late) { o.warned = true; store.toast("距离订单超时不足 1 分钟！", "warn", 4); }
      if (o.stage === "loading") {
        o.busyT -= dt; const v = o.van;
        if (v) this.crates.forEach((cr, k) => { const t = Math.max(0, Math.min(1, 1 - (o.busyT - (3 - k) * 0.7) / 0.7)); cr.visible = t < 1; cr.position.set(p.x + (v.pos.x - p.x) * t, p.y + 0.9 + Math.sin(t * Math.PI) * 0.8, p.z + (v.pos.z - p.z) * t); });
        if (o.busyT <= 0) { o.stage = "to_drop"; g.player.locked = false; this.crates.forEach((cr) => (cr.visible = false)); if (v) v.cargo = 1; this.npc.root.visible = true; this.npc.root.position.set(o.customer.x, o.customer.y, o.customer.z); this.marker.visible = true;
          g.nav.set({ x: o.customer.x, z: o.customer.z, name: `${o.drop.name} · ${o.recipient}`, radius: 16 }, true); store.toast(o.job === "courier" ? `装车完成。E 上车，驾驶面包车前往「${o.drop.name}」。` : `已取餐。前往「${o.drop.name}」，在路边停车后步行交给顾客。`, "good", 6); }
      } else if (o.stage === "to_drop") {
        if (g.nav.dest) g.nav.dest.radius = g.vehicles.current ? 16 : 3.2;
        this.npc.root.rotation.y = Math.atan2(p.x - o.customer.x, p.z - o.customer.z); this.marker.position.set(o.customer.x, o.customer.y + 2.6 + Math.sin(performance.now() / 300) * 0.15, o.customer.z); this.marker.rotation.y += dt * 2;
      } else if (o.stage === "handover") {
        o.busyT -= dt; const cr = this.crates[0], t = 1 - Math.max(0, o.busyT) / 1.6; cr.visible = true; cr.position.set(p.x + (o.customer.x - p.x) * t, p.y + 1.1, p.z + (o.customer.z - p.z) * t); this.npc.armR.rotation.x = -1.2 * t;
        if (o.busyT <= 0) { g.player.locked = false; this.npc.armR.rotation.x = 0; this.finish(); }
      }
      if (hud && this.order) { const v = g.vehicles.current, m = Math.floor(Math.abs(o.left) / 60), s = Math.floor(Math.abs(o.left) % 60), lines = [`${o.job === "courier" ? "订单" : "外卖单"} ${o.id} · ${o.cargo}`, `收件人：${o.recipient}（${KIND_CN[o.dropKind] ?? ""}）`, `${o.stage === "to_pickup" ? "① 前往取货" : o.stage === "loading" ? "② 装载中…" : o.stage === "to_drop" ? "③ 送往" : "④ 交付中…"}：${o.stage === "to_pickup" || o.stage === "loading" ? o.pickup.name : o.drop.name}`, `里程 ${o.km.toFixed(1)} km　奖励 ¥${o.reward}${o.tags.length ? "　" + o.tags.join(" ") : ""}`];
        if (o.job === "food" && v?.kind === "ebike") lines.push(`电量 ${Math.round(v.battery * 100)}%${v.battery < 0.15 ? " ⚠ 电量低" : ""}`); if (o.stage === "to_drop" && g.nav.remain < 60 && v) lines.push("已到达配送区域：停车后按 E 下车，步行找到顾客");
        store.set({ task: { title: o.route, lines, timer: susp ? "暂停" : `${o.late ? "超时 " : ""}${m}:${String(s).padStart(2, "0")}` } }); }
    } else if (c) {
      const metro = g.sys.metro;
      if (c.stage === "to_station" && metro.state !== "none") c.stage = "in_metro";
      if (hud) { const leg = metro.leg, h = g.weather.hour, left = Math.round((CONFIG.jobs.commute.lateAfter - h) * 60);
        const step = c.stage === "home" ? "① 起床，查看今日工作地点，出门" : c.stage === "to_station" ? `② 步行前往 ${c.tpl.from} 站` : c.stage === "in_metro" ? (metro.state === "riding" ? `④ 乘车中${leg ? "：在 " + leg.to + " 下车" : ""}` : !metro.paid && metro.station?.name === c.tpl.to ? "⑥ 出站（出口处按 E）" : !metro.paid ? "③ 刷卡进站" : leg ? `③ 站台候车：${leg.line} 号线 ${leg.towards} 方向 → ${leg.to}` : "⑤ 已到站：刷卡出站") : `⑦ 步行到「${c.office.name}」打卡`;
        store.set({ task: { title: c.tpl.name, lines: [step, `工作地点：${c.office.name}`, ...c.legsText], timer: left >= 0 ? `距打卡 ${left} 分` : `已迟到 ${-left} 分` } }); }
    }
  }
  summary() { return { order: this.order ? { id: this.order.id, job: this.order.job, stage: this.order.stage, left: this.order.left, late: this.order.late, pickup: this.order.pickup, drop: this.order.drop, customer: this.order.customer } : null, commute: this.commute ? { id: this.commute.tpl.id, stage: this.commute.stage, office: this.commute.office, home: this.commute.home } : null, streak: this.streak, history: this.history.length }; }
}
