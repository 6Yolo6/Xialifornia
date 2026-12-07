// GTA 开放世界沙盒系统：可切换休闲/GTA 模式、5 星通缉与实景警车追逐、3 座无缝可进入室内建筑、4S 豪车改装、4 项海陆空 GTA 活动。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { env } from "../game/env";
import { DynLabel } from "../game/kit";
import { store } from "../game/store";
import { F } from "../world/WorldData";
import { bakeStaticGroup, box, cyl, label, M, makePoliceCar, makeVehicle, VehicleKind } from "../characters/models";

export interface PaintSwatch { name: string; hex: number; css: string }
export const PAINTS: PaintSwatch[] = [
  { name: "赛道红", hex: 0xe62b22, css: "#e62b22" },
  { name: "加州落日金", hex: 0xf0a828, css: "#f0a828" },
  { name: "海湾电光蓝", hex: 0x1e78e8, css: "#1e78e8" },
  { name: "鼓浪翡翠绿", hex: 0x1f8e68, css: "#1f8e68" },
  { name: "暗夜碳黑", hex: 0x20242c, css: "#20242c" },
  { name: "珍珠白", hex: 0xf2f5f8, css: "#f2f5f8" },
];

interface PoliceUnit { mesh: THREE.Group; pos: THREE.Vector3; yaw: number; speed: number }
interface RivalCar { mesh: THREE.Group; cp: number; trackIdx: number; laneOff: number; pos: THREE.Vector3; yaw: number; speed: number }
interface CheckpointNode { pos: THREE.Vector3; yaw: number; trackIdx: number }
export interface InteriorSpot { id: string; name: string; desc: string; x: number; y: number; z: number; yaw: number }
interface ActiveMission {
  id: "street_race" | "bridge_heist" | "boat_race" | "heli_tour";
  title: string;
  checkpoints: CheckpointNode[];
  trackPts: THREE.Vector3[];
  idx: number;
  timer: number;
  reward: number;
  rivals: RivalCar[];
  cpGroup: THREE.Group;
  ringInner: THREE.Mesh;
  arrow: THREE.Group;
  padMesh: THREE.Mesh;
  cpLabel: DynLabel;
  nextGroup: THREE.Group;
  navSyncedIdx: number;
}

export class GtaSandbox {
  name = "gta";
  gtaMode = false;
  wanted = 0;
  evadeT = 0;
  evading = false;
  nearestPoliceDist = 999;
  bustedT = 0;
  selectedPaint = PAINTS[0].hex;
  interiors: InteriorSpot[] = [];
  mission: ActiveMission | null = null;
  private group = new THREE.Group();
  private police: PoliceUnit[] = [];
  private displayCar: THREE.Group | null = null;
  private pavilions: { root: THREE.Group; x: number; z: number }[] = [];
  private speedHeatT = 0;
  private blinkT = 0;

  constructor(private g: Game) {
    g.scene.add(this.group);
    this.buildInteriors();
  }

  toggleMode(force?: boolean) {
    this.gtaMode = force !== undefined ? force : !this.gtaMode;
    if (!this.gtaMode) this.clearWanted(true);
    store.toast(
      this.gtaMode
        ? "已切换至【GTA 沙盒模式】：支持超速/劫车触发 5 星警车追逐、4S 豪车、海陆空竞速！（F6 打开 GTA 面板）"
        : "已切换回【休闲生活模式】：无通缉干扰，安心享受厦门慢生活。",
      this.gtaMode ? "warn" : "good",
      5
    );
    store.bump();
  }

  addWanted(stars: number, reason: string) {
    if (!this.gtaMode) return;
    const next = Math.min(5, Math.max(this.wanted, this.wanted + stars));
    this.evadeT = 7.5;
    this.evading = false;
    if (next > this.wanted) {
      this.wanted = next;
      store.toast(`★ 通缉升级至 ${this.wanted} 星：${reason}（全速拉开 115 m 或借街巷建筑甩开警车即可消星）`, "bad", 5);
      this.g.sys.music?.syncWanted?.();
      store.bump();
    }
  }

  clearWanted(quiet = false) {
    this.wanted = 0; this.evadeT = 0; this.evading = false; this.nearestPoliceDist = 999; this.bustedT = 0;
    for (const u of this.police) this.group.remove(u.mesh);
    this.police = [];
    this.g.sys.music?.syncWanted?.();
    if (!quiet) store.toast("通缉已解除，风声过去了。", "good", 3);
    store.bump();
  }

  onTrafficCrash() {
    if (!this.gtaMode) return;
    this.addWanted(1, "危险驾驶碰撞社会车辆");
  }

  onHijack() {
    if (!this.gtaMode) return;
    this.addWanted(2, "街头征用社会车辆");
  }

  // 在玩家附近尝试按 E 征用最近社会车辆
  tryHijackNearby(): boolean {
    const g = this.g;
    if (g.vehicles.current) return false;
    const car = g.sys.traffic?.nearestCar?.(g.player.pos, 5.2);
    if (!car) return false;
    const info = g.sys.traffic.hijack(car);
    const v = g.vehicles.spawn(info.kind, info.x, info.z, info.yaw, info.col);
    g.vehicles.enter(v);
    g.sys.crowd?.panicAt?.(g.player.pos, 22);
    if (this.gtaMode) this.onHijack();
    else store.toast(`已借用路边${v.spec.name}（开启 GTA 沙盒模式将触发警车追逐）。`, "info", 4);
    return true;
  }

  // 4S 展厅 / 车库召唤并直接上车
  spawnAndDrive(kind: VehicleKind, paint = this.selectedPaint) {
    const g = this.g;
    if (this.inProtectedFlow()) { store.toast("当前处于交通/机场流程中，请先结束后再召唤载具。", "warn", 3); return; }
    if (g.sys.fly?.active) g.sys.fly.forceExit();
    if (g.vehicles.current) g.vehicles.exit(true);
    const v = g.vehicles.summon(kind, paint);
    if (v) {
      g.player.teleport(v.pos.x, v.pos.z, v.pos.y, v.yaw);
      g.vehicles.enter(v);
    }
    store.set({ panel: null });
  }

  applyPaint(hex: number) {
    this.selectedPaint = hex;
    if (this.g.vehicles.current) {
      this.g.vehicles.repaint(this.g.vehicles.current, hex);
      store.toast("已完成 4S 定制车漆喷涂！", "good", 2.5);
    } else {
      store.toast("已选定定制车漆，下次提车时自动应用。", "info", 2.5);
    }
    store.bump();
  }

  teleportToInterior(id: string) {
    const s = this.interiors.find((i) => i.id === id);
    if (!s) return;
    if (this.inProtectedFlow()) { store.toast("当前处于交通/机场流程中，请先结束后再传送。", "warn", 3); return; }
    if (this.g.sys.fly?.active) this.g.sys.fly.forceExit();
    if (this.g.vehicles.current) this.g.vehicles.exit(true);
    const frontD = s.id === "cafe" ? 5.6 : 7.0;
    const fx = s.x + Math.sin(s.yaw) * frontD, fz = s.z + Math.cos(s.yaw) * frontD;
    const fy = Math.max(s.y + 0.24, this.g.world.heightAt(fx, fz) + 0.15);
    this.g.player.teleport(fx, fz, fy, s.yaw + Math.PI);
    store.set({ panel: null });
    store.toast(`已抵达【${s.name}】门前，可直接步入室内交互！`, "good", 4);
  }

  private inProtectedFlow(): boolean {
    const g = this.g, s = g.sys;
    return !!(g.player.locked || s.director?.ride || (s.metro?.state && s.metro.state !== "none") || s.ferry?.trip || s.airport?.indoor || s.airport?.trip || s.airport?.arr);
  }

  // ---------- 构建 3 座可无缝步入的真实 3D 室内建筑
  private buildInteriors() {
    const g = this.g;
    const placeFlat = (tx: number, tz: number, distOff: number, w: number, d: number) => {
      const hit = g.world.nearestRoad(tx, tz, "car", 350);
      const nx = hit ? -hit.dz : 0, nz = hit ? hit.dx : 1;
      const x = hit ? hit.x + nx * distOff : tx, z = hit ? hit.z + nz * distOff : tz;
      const yaw = hit ? Math.atan2(-nx, -nz) : 0;
      const ca = Math.cos(yaw), sa = Math.sin(yaw);
      let maxH = g.world.heightAt(x, z);
      for (const sx of [-1, 0, 1]) {
        for (const sz of [-1, 0, 1]) {
          const lx = sx * (w * 0.5 + 1.0), lz = sz * (d * 0.5 + 1.0);
          const wx = x + lx * ca + lz * sa, wz = z - lx * sa + lz * ca;
          const hh = g.world.heightAt(wx, wz);
          if (hh > maxH) maxH = hh;
        }
      }
      // 抬升至整个地基最高地形点上方 0.45 m，杜绝斜坡草地穿入室内地板
      const y = Math.max(2.4, maxH + 0.45);
      return { x, z, y, yaw };
    };

    // 1) 环岛海景安全屋公寓（白城/演武大桥旁）
    const sh = placeFlat(-1260, 9320, 14, 13, 9);
    this.interiors.push({ id: "safehouse", name: "环岛海景安全屋公寓", desc: "步入休息消星 · 本地存档 · 免费提超跑", ...sh });
    this.makeInteriorPavilion(sh, 13, 9, 4.2, "海景安全屋 · SAFEHOUSE", "#163d5c", 0xf2ece1, 0x2a88c8, (root) => {
      // 室内原木地板、大床、海景沙发、咖啡桌、暖光落地灯
      root.add(box(12.2, 0.14, 8.2, M(0xa9794c), 0, 0.14, 0));
      root.add(box(2.4, 0.55, 2.2, M(0xdfe6ef), -3.8, 0.48, -2.1)); // 床垫
      root.add(box(2.4, 0.24, 0.5, M(0x3a648a), -3.8, 0.85, -3.0)); // 枕头
      root.add(box(3.2, 0.65, 1.0, M(0x354a5f), 2.8, 0.52, -2.5)); // 沙发
      root.add(box(1.6, 0.42, 0.9, M(0x8a5d36), 2.8, 0.36, -0.8)); // 茶几
      root.add(box(2.6, 1.35, 0.14, M(0x161a20, 0x1c3a56), 2.8, 1.75, -3.9)); // 壁挂电视
      root.add(cyl(0.24, 0.5, M(0xffe2a6, 0xffd27a), -1.8, 1.65, -3.2));
    });
    g.addInteract({
      id: "gta-safehouse", pos: new THREE.Vector3(sh.x, sh.y + 0.5, sh.z), r: 6.5, key: "KeyE",
      prompt: () => "E 安全屋休息（消除通缉 + 推进 6 小时 + 存档）",
      act: () => {
        this.clearWanted(true);
        g.weather.setHour(g.weather.hour + 6);
        g.save(false);
        store.toast("已在海景安全屋休整完毕：通缉清零、时间推进 6 小时、进度已存档！", "good", 5);
      },
    });

    // 2) 厦利福尼亚 4S 豪车展厅 & 改装车库
    const d4 = placeFlat(2420, 9620, 16, 16, 11);
    this.interiors.push({ id: "dealership", name: "4S 豪车展厅 & 改装车库", desc: "免费试驾超跑/SUV/快艇/直升机 · 定制喷漆", ...d4 });
    this.makeInteriorPavilion(d4, 16, 11, 5.0, "XIALIFORNIA MOTORS 4S", "#141d2a", 0xe8edf4, 0xff6b2b, (root) => {
      root.add(box(15.2, 0.14, 10.2, M(0x525e70), 0, 0.14, 0));
      root.add(box(13.8, 0.02, 8.8, M(0x647286), 0, 0.22, 0));
      const plinth = cyl(3.2, 0.28, M(0xd8e0ea), 0, 0.32, -0.8, 20);
      root.add(plinth);
      const car = makeVehicle("sports", 0xe62b22);
      car.name = "display_car";
      car.position.set(0, 0.46, -0.8);
      root.add(car);
      this.displayCar = car;
      root.add(box(3.8, 1.05, 0.9, M(0xf0f4f8), -5.2, 0.65, -3.6)); // 接待吧台
    });
    g.addInteract({
      id: "gta-dealership", pos: new THREE.Vector3(d4.x, d4.y + 0.5, d4.z), r: 8.5, key: "KeyE",
      prompt: () => "E 打开 4S 豪车展厅 & 改装面板",
      act: () => g.togglePanel("gta"),
    });

    // 3) 24h 滨海便利店 & 咖啡馆（白城沙滩旁）
    const cf = placeFlat(-995, 9395, 13, 10, 7.5);
    this.interiors.push({ id: "cafe", name: "24h 滨海咖啡便利店", desc: "海边霓虹小店 · 冰美式能量补给 · 免费快充", ...cf });
    this.makeInteriorPavilion(cf, 10, 7.5, 3.8, "24H SEASIDE CAFÉ & MART", "#114d3c", 0xf7efe4, 0x26d07c, (root) => {
      root.add(box(9.2, 0.14, 6.7, M(0xd8cbb6), 0, 0.14, 0));
      root.add(box(4.6, 1.0, 0.85, M(0x6d472a), 0, 0.62, -2.1)); // 咖啡吧台
      root.add(box(0.55, 0.6, 0.48, M(0x2a2f36), -0.9, 1.4, -2.1)); // 意式咖啡机
      for (const sx of [-3.6, 3.6]) root.add(box(1.1, 1.9, 3.4, M(0xe6f0f8, 0x263848), sx, 1.05, -0.6)); // 冰柜货架
    });
    g.addInteract({
      id: "gta-cafe", pos: new THREE.Vector3(cf.x, cf.y + 0.5, cf.z), r: 6.0, key: "KeyE",
      prompt: () => "E 购买冰美式咖啡（¥18 · 电动车满电 + 精神焕发）",
      act: () => {
        if (g.money < 18) { store.toast("现金不足 ¥18。", "warn"); return; }
        g.addMoney(-18, "24h 滨海咖啡冰美式");
        for (const v of g.vehicles.list) if (v.kind === "ebike") v.battery = 1;
        store.toast("来了一杯厦门冰美式，精力满满，附近电动车已顺便充满电！", "good", 4);
      },
    });
  }

  private makeInteriorPavilion(
    loc: { x: number; y: number; z: number; yaw: number }, w: number, d: number, h: number,
    signText: string, signBg: string, wallHex: number, accentHex: number,
    furnish: (root: THREE.Group) => void
  ) {
    const root = new THREE.Group();
    root.position.set(loc.x, loc.y, loc.z);
    root.rotation.y = loc.yaw;
    const wall = M(wallHex), glass = new THREE.MeshStandardMaterial({ color: 0x7cb6da, roughness: 0.12, metalness: 0.5, transparent: true, opacity: 0.32 });
    const roof = M(0x2d3540), trim = new THREE.MeshBasicMaterial({ color: accentHex });
    // 深埋石材地基台座 + 门前迎宾平台 + 屋顶 + 后墙 + 左右落地玻璃墙 + 前面敞开大门
    root.add(box(w + 1.6, 5.4, d + 1.6, M(0x8e8d87), 0, -2.66, 0));
    root.add(box(w * 0.72, 0.24, 3.4, M(0xa9a7a0), 0, -0.06, d / 2 + 1.7));
    root.add(box(w * 0.72, 4.2, 3.4, M(0x7c7b76), 0, -2.28, d / 2 + 1.7));
    root.add(box(w + 0.8, 0.34, d + 0.8, roof, 0, h + 0.15, 0));
    root.add(box(w + 0.9, 0.14, d + 0.9, trim, 0, h + 0.36, 0));
    root.add(box(w, h, 0.28, wall, 0, h / 2, -d / 2));
    for (const sx of [-1, 1]) {
      root.add(box(0.22, h, d, glass, sx * (w / 2), h / 2, 0));
      root.add(box(0.32, h, 0.32, wall, sx * (w / 2), h / 2, d / 2));
      root.add(box(0.32, h, 0.32, wall, sx * (w / 2), h / 2, -d / 2));
    }
    // 顶棚发光吸顶灯与招牌
    root.add(box(w * 0.65, 0.08, 0.6, M(0xffffff, 0xfff0cc), 0, h - 0.06, 0));
    const sign = label(signText, Math.min(w - 1.2, 8.6), 1.15, { bg: signBg, fg: "#ffffff" });
    sign.position.set(0, h + 0.85, d / 2 + 0.42);
    root.add(sign);
    furnish(root);
    bakeStaticGroup(root, new Set(["display_car"]));
    this.group.add(root);
    this.pavilions.push({ root, x: loc.x, z: loc.z });
    // 注册可行走室内地面 Floor（正向 yaw 配合标准逆旋转矩阵，与 3D 建筑严格对齐）
    const ca = Math.cos(loc.yaw), sa = Math.sin(loc.yaw);
    this.g.floors.push({
      id: `gta-${signText}`, y: loc.y + 0.22,
      contains: (wx, wz) => {
        const dx = wx - loc.x, dz = wz - loc.z;
        const lx = dx * ca - dz * sa, lz = dx * sa + dz * ca;
        return Math.abs(lx) <= w / 2 + 0.7 && lz >= -d / 2 - 0.6 && lz <= d / 2 + 3.4;
      },
    });
  }

  // ---------- 4 项 GTA 开放世界活动与任务
  // 沿真实可通车机动主干道（wayClass <= 4，非隧道/非步行街）追踪连续赛道并采样检查点，杜绝落入人行道或步行区
  private buildRoadMissionTrack(anchors: [number, number][], spacingM: number): { checkpoints: CheckpointNode[]; trackPts: THREE.Vector3[] } {
    const g = this.g, w = g.world;
    const isMainCarRoad = (way: number) => !(w.wayFlags[way] & (F.tunnel | F.steps)) && w.wayClass[way] <= 4;
    const snapped = anchors.map(([ax, az]) => {
      const hit = w.snapRoad(ax, az, "car", 650, isMainCarRoad, 120) ?? w.snapRoad(ax, az, "car", 650, (way) => !(w.wayFlags[way] & F.tunnel) && w.wayClass[way] <= 6, 80);
      if (hit) return new THREE.Vector3(hit.x, hit.y, hit.z);
      return new THREE.Vector3(ax, Math.max(2, w.heightAt(ax, az)), az);
    });

    const trackPts: THREE.Vector3[] = [];
    for (let i = 0; i < snapped.length - 1; i++) {
      const a = snapped[i], b = snapped[i + 1];
      const rt = w.route(a.x, a.z, b.x, b.z, "car");
      if (rt.ok && rt.pts.length >= 6) {
        const n = rt.pts.length / 3;
        for (let k = i === 0 ? 0 : 1; k < n; k++) {
          const px = rt.pts[k * 3], py = rt.pts[k * 3 + 1], pz = rt.pts[k * 3 + 2];
          if (!trackPts.length || Math.hypot(px - trackPts[trackPts.length - 1].x, pz - trackPts[trackPts.length - 1].z) > 3) {
            trackPts.push(new THREE.Vector3(px, py, pz));
          }
        }
      } else {
        if (!trackPts.length) trackPts.push(a.clone());
        trackPts.push(b.clone());
      }
    }
    if (trackPts.length < 2) return { checkpoints: snapped.map((p, idx) => ({ pos: p, yaw: 0, trackIdx: idx })), trackPts: snapped };

    // 逐点校准到严格允许机动车通行的路面高程与中心线，彻底排除人行道/天桥干扰
    const verifyCarPoint = (pt: THREE.Vector3): THREE.Vector3 => {
      const rs = w.roadStateAt(pt.x, pt.z, pt.y, "car");
      if (rs.allowedHit) return new THREE.Vector3(rs.allowedHit.x, rs.allowedHit.y, rs.allowedHit.z);
      const hit = w.snapRoad(pt.x, pt.z, "car", 140, isMainCarRoad, 80) ?? w.nearestRoad(pt.x, pt.z, "car", 180);
      if (hit) return new THREE.Vector3(hit.x, hit.y, hit.z);
      return pt.clone();
    };

    const checkpoints: CheckpointNode[] = [];
    const pushCp = (idx: number) => {
      const raw = trackPts[idx];
      const verified = verifyCarPoint(raw);
      const next = trackPts[Math.min(trackPts.length - 1, idx + 2)];
      const prev = trackPts[Math.max(0, idx - 2)];
      const yaw = Math.atan2(next.x - prev.x, next.z - prev.z);
      checkpoints.push({ pos: verified, yaw, trackIdx: idx });
    };

    pushCp(0);
    let accum = 0;
    for (let i = 1; i < trackPts.length - 1; i++) {
      accum += Math.hypot(trackPts[i].x - trackPts[i - 1].x, trackPts[i].z - trackPts[i - 1].z);
      if (accum >= spacingM) {
        const remToEnd = Math.hypot(trackPts[trackPts.length - 1].x - trackPts[i].x, trackPts[trackPts.length - 1].z - trackPts[i].z);
        if (remToEnd > spacingM * 0.45) {
          pushCp(i);
          accum = 0;
        }
      }
    }
    pushCp(trackPts.length - 1);
    for (let i = 0; i < checkpoints.length; i++) {
      if (i === 0 && trackPts.length > 2) {
        const t0 = trackPts[Math.min(trackPts.length - 1, 3)];
        checkpoints[0].yaw = Math.atan2(t0.x - checkpoints[0].pos.x, t0.z - checkpoints[0].pos.z);
      } else {
        const prevPt = trackPts[Math.max(0, checkpoints[i].trackIdx - 2)];
        const nextPt = trackPts[Math.min(trackPts.length - 1, checkpoints[i].trackIdx + 2)];
        if (Math.hypot(nextPt.x - prevPt.x, nextPt.z - prevPt.z) > 1) {
          checkpoints[i].yaw = Math.atan2(nextPt.x - prevPt.x, nextPt.z - prevPt.z);
        }
      }
    }
    return { checkpoints, trackPts };
  }

  private buildCheckpointVisuals(vehKind: VehicleKind) {
    const isHeli = vehKind === "heli", isBoat = vehKind === "boat";
    const R = isHeli ? 14 : isBoat ? 10.5 : 6.2;
    const cpGroup = new THREE.Group();

    // 1) 主发光拱环（外环明亮琥珀金 + 内环暖白脉冲光圈）
    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(R, isHeli ? 0.85 : 0.48, 12, 36),
      new THREE.MeshBasicMaterial({ color: 0xffc824 })
    );
    const ringInner = new THREE.Mesh(
      new THREE.TorusGeometry(R - (isHeli ? 1.1 : 0.65), isHeli ? 0.35 : 0.22, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0xfff8c8, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    const ringLift = isHeli ? 0 : R * 0.72;
    ringOuter.position.y = ringLift;
    ringInner.position.y = ringLift;
    cpGroup.add(ringOuter, ringInner);

    // 2) 地面 / 水面发光靶心圆环（便于准确对准穿过位置）
    const padMesh = new THREE.Mesh(
      new THREE.RingGeometry(R * 0.52, R * 0.98, 36),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.62, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    padMesh.rotation.x = -Math.PI / 2;
    padMesh.position.y = 0.22;
    padMesh.visible = !isHeli;
    cpGroup.add(padMesh);

    // 3) 冲天双层光柱（外层柔光 + 内层亮芯，190 m 高度，1.5 km 外穿楼越岭一眼可见）
    const beamH = isHeli ? 140 : 190;
    const beamOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(isHeli ? 2.6 : 2.1, isHeli ? 5.0 : 4.0, beamH, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffa800, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false })
    );
    const beamCore = new THREE.Mesh(
      new THREE.CylinderGeometry(isHeli ? 1.0 : 0.85, isHeli ? 1.9 : 1.5, beamH, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff078, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false })
    );
    beamOuter.position.y = isHeli ? 0 : beamH * 0.5;
    beamCore.position.y = isHeli ? 0 : beamH * 0.5;
    cpGroup.add(beamOuter, beamCore);

    // 4) 悬停动态方向引导箭头（指向下一检查点方向，入环前即可提前预判转弯）
    const arrow = new THREE.Group();
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x3ef0ff });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(isHeli ? 2.6 : 1.5, isHeli ? 5.2 : 3.0, 4), arrowMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.z = isHeli ? 2.6 : 1.5;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(isHeli ? 1.4 : 0.85, isHeli ? 0.7 : 0.45, isHeli ? 3.8 : 2.2), arrowMat);
    shaft.position.z = isHeli ? -1.4 : -0.8;
    arrow.add(cone, shaft);
    arrow.position.y = ringLift + R + (isHeli ? 5.5 : 3.2);
    cpGroup.add(arrow);

    // 5) 永不被遮挡的 3D 浮动检查点距离标签（挂在世界根节点，depthTest: false 穿透建筑/人行道可见）
    const cpLabel = new DynLabel(8.6, 2.3, 512, "#101a2a", "#ffd84a");
    const lMat = cpLabel.mesh.material as THREE.MeshBasicMaterial;
    lMat.depthTest = false;
    lMat.transparent = true;
    lMat.opacity = 0.94;
    cpLabel.mesh.renderOrder = 26;

    // 6) 下一检查点预告（半透明青金色副光环 + 细光柱）
    const nextGroup = new THREE.Group();
    const nextRing = new THREE.Mesh(
      new THREE.TorusGeometry(R * 0.72, isHeli ? 0.45 : 0.28, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0x26d8ff, transparent: true, opacity: 0.72, depthWrite: false })
    );
    nextRing.position.y = isHeli ? 0 : R * 0.56;
    const nextBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 1.55, 130, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x26d8ff, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false })
    );
    nextBeam.position.y = isHeli ? 0 : 65;
    nextGroup.add(nextRing, nextBeam);
    nextGroup.visible = false;

    return { cpGroup, ringInner, arrow, padMesh, cpLabel, nextGroup };
  }

  // 提供给 MapView 小地图与全图的实时雷达数据（追逐警车、活动检查点、赛道、对手、室内点）
  radarData() {
    return {
      wanted: this.wanted,
      police: this.police.map((u) => ({ x: u.pos.x, z: u.pos.z, yaw: u.yaw })),
      interiors: this.interiors.map((s) => ({ id: s.id, name: s.name, x: s.x, z: s.z })),
      mission: this.mission
        ? {
            id: this.mission.id,
            title: this.mission.title,
            idx: this.mission.idx,
            checkpoints: this.mission.checkpoints.map((cp) => ({ x: cp.pos.x, z: cp.pos.z })),
            routePts: this.mission.trackPts.map((pt) => [pt.x, pt.z]),
            rivals: this.mission.rivals.map((r) => ({ x: r.pos.x, z: r.pos.z, yaw: r.yaw })),
          }
        : null,
    };
  }

  startMission(id: ActiveMission["id"]) {
    this.stopMission(true);
    const g = this.g;
    if (this.inProtectedFlow()) { store.toast("请先结束当前地铁/轮渡/机场流程再开始 GTA 活动。", "warn", 3); return; }
    if (g.sys.fly?.active) g.sys.fly.forceExit();
    let title = "", reward = 2000, timer = 180;
    let vehKind: VehicleKind = "sports";
    let spawnRivals = false;
    let startHeat = 0;
    let checkpoints: CheckpointNode[] = [];
    let trackPts: THREE.Vector3[] = [];

    if (id === "street_race") {
      title = "环岛路滨海飙车赛"; reward = 2500; timer = 150; vehKind = "sports"; spawnRivals = true;
      // 沿环岛南路纯海滨机动主干道（胡里山 → 曾厝垵 → 珍珠湾 → 椰风寨）追踪赛道，紧凑流畅不绕山路隧道
      const built = this.buildRoadMissionTrack([[-380, 9740], [640, 10080], [1760, 10110], [2860, 9660]], 340);
      checkpoints = built.checkpoints;
      trackPts = built.trackPts;
    } else if (id === "bridge_heist") {
      title = "跨海通道限时押运"; reward = 3200; timer = 165; vehKind = "suv"; startHeat = 2;
      // 沿湖滨西路/东渡主干道直上宽阔的海沧大桥跨海段
      const built = this.buildRoadMissionTrack([[-2820, 6120], [-3160, 4120], [-3480, 2680]], 420);
      checkpoints = built.checkpoints;
      trackPts = built.trackPts;
    } else if (id === "boat_race") {
      title = "厦鼓海域快艇竞速"; reward = 2200; timer = 140; vehKind = "boat";
      const rawPts: [number, number][] = [
        [-1180, 9860], [-2120, 9620], [-2860, 8960], [-2560, 8220], [-2140, 8980],
      ];
      const seaY = env.uSea.value + 0.35;
      const seaPts = rawPts.map(([bx, bz]) => {
        let x = bx, z = bz;
        if (g.world.heightAt(x, z) > -1.2) {
          for (let r = 30; r <= 420; r += 30) {
            let ok = false;
            for (let a = 0; a < 12; a++) {
              const ang = (a / 12) * Math.PI * 2;
              const tx = bx + Math.cos(ang) * r, tz = bz + Math.sin(ang) * r;
              if (g.world.heightAt(tx, tz) < -1.5) { x = tx; z = tz; ok = true; break; }
            }
            if (ok) break;
          }
        }
        return new THREE.Vector3(x, seaY, z);
      });
      trackPts = seaPts;
      checkpoints = seaPts.map((pt, i) => {
        const nx = seaPts[Math.min(seaPts.length - 1, i + 1)];
        const pr = seaPts[Math.max(0, i - 1)];
        return { pos: pt, yaw: Math.atan2(nx.x - pr.x, nx.z - pr.z), trackIdx: i };
      });
    } else {
      title = "鹭岛直升机高空特技环"; reward = 2600; timer = 160; vehKind = "heli";
      const rawPts: [number, number, number][] = [
        [-1640, 9040, 185], [-980, 9520, 145], [260, 9840, 165], [-2650, 7820, 175], [-3680, 7740, 155],
      ];
      const airPts = rawPts.map(([ax, az, ay]) => new THREE.Vector3(ax, Math.max(ay, g.world.heightAt(ax, az) + 75), az));
      trackPts = airPts;
      checkpoints = airPts.map((pt, i) => {
        const nx = airPts[Math.min(airPts.length - 1, i + 1)];
        const pr = airPts[Math.max(0, i - 1)];
        return { pos: pt, yaw: Math.atan2(nx.x - pr.x, nx.z - pr.z), trackIdx: i };
      });
    }

    // 传送到主干道起点并上车（使用精确 refY，绝不被吸到上方步行天桥/广场）
    const start = checkpoints[0];
    const yaw = start.yaw;
    if (g.vehicles.current) g.vehicles.exit(true);
    const v = g.vehicles.spawn(vehKind, start.pos.x, start.pos.z, yaw, this.selectedPaint, start.pos.y);
    if (vehKind === "heli") v.pos.y = start.pos.y - 10;
    if (vehKind === "boat") v.pos.y = env.uSea.value;
    g.vehicles.sync(v);
    g.player.teleport(v.pos.x, v.pos.z, v.pos.y, yaw);
    g.vehicles.enter(v);

    const vis = this.buildCheckpointVisuals(vehKind);
    this.group.add(vis.cpGroup, vis.nextGroup, vis.cpLabel.mesh);

    const rivals: RivalCar[] = [];
    if (spawnRivals) {
      const cols = [0x1e88e5, 0xffd024, 0x26c485];
      for (let k = 0; k < 3; k++) {
        const m = makeVehicle("sports", cols[k]);
        const tIdx = Math.min(trackPts.length - 1, 1 + k);
        const basePt = trackPts[tIdx] ?? start.pos;
        const laneOff = (k - 1) * 2.2;
        const rx = basePt.x + Math.cos(yaw) * laneOff;
        const rz = basePt.z - Math.sin(yaw) * laneOff;
        const rp = new THREE.Vector3(rx, g.groundAt(rx, rz, basePt.y + 1.2), rz);
        m.position.copy(rp);
        m.rotation.y = yaw;
        this.group.add(m);
        rivals.push({ mesh: m, cp: 1, trackIdx: tIdx, laneOff, pos: rp, yaw, speed: 24 + k * 2.4 });
      }
    }

    this.mission = {
      id, title, checkpoints, trackPts, idx: 1, timer, reward, rivals,
      ...vis, navSyncedIdx: -1,
    };
    // 陆地赛自动联动 GPS 路面光带导航，沿真实机动车道引导至检查点
    if (vehKind !== "boat" && vehKind !== "heli" && checkpoints[1]) {
      g.nav.set({ x: checkpoints[1].pos.x, z: checkpoints[1].pos.z, name: `${title} · 检查点 1/${checkpoints.length - 1}`, radius: 18 }, true);
      this.mission.navSyncedIdx = 1;
    }
    if (startHeat > 0) { this.gtaMode = true; this.addWanted(startHeat, "跨海押运触发警方拦截"); }
    store.set({ panel: null });
    store.toast(`【${title}】已开始！跟随金色光柱与小地图目标点冲刺，赢取 ¥${reward}！`, "good", 5);
  }

  stopMission(quiet = false) {
    if (!this.mission) return;
    this.group.remove(this.mission.cpGroup, this.mission.nextGroup, this.mission.cpLabel.mesh);
    this.mission.cpGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry?.dispose?.(); });
    this.mission.nextGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry?.dispose?.(); });
    this.mission.cpLabel.mesh.geometry.dispose();
    for (const r of this.mission.rivals) this.group.remove(r.mesh);
    if (this.mission.id === "street_race" || this.mission.id === "bridge_heist") {
      this.g.nav.set(null);
    }
    this.mission = null;
    store.set({ task: null });
    if (!quiet) store.toast("已取消当前 GTA 活动。", "info", 2.5);
  }

  update(dt: number) {
    const g = this.g;
    const cp = g.camera.position;
    for (const pv of this.pavilions) pv.root.visible = Math.hypot(pv.x - cp.x, pv.z - cp.z) < 420;
    if (this.displayCar && this.displayCar.parent?.visible) this.displayCar.rotation.y += dt * 0.65;
    if (!g.started) return;

    // 1) 超速触发初始通缉（仅在未被通缉时触发 1 星；正在逃避追击时全速逃跑绝不重置消星倒计时）
    const cur = g.vehicles.current;
    if (this.gtaMode && this.wanted === 0 && cur && !cur.isAir && !cur.isSea && Math.abs(cur.speed) * 3.6 > 125) {
      this.speedHeatT += dt;
      if (this.speedHeatT > 3.5) {
        this.speedHeatT = 0;
        this.addWanted(1, "城区严重超速飙车");
      }
    } else {
      this.speedHeatT = Math.max(0, this.speedHeatT - dt * 0.5);
    }

    // 2) 5 星警车追逐与逃脱 / 抓捕逻辑（地铁/轮渡/机场封闭流程中暂停通缉拦截）
    if (this.wanted > 0 && !this.inProtectedFlow()) {
      this.blinkT += dt;
      const wantPolice = Math.min(4, this.wanted);
      // 仅在尚未甩开时补充警车（从后侧方 95~145 m 道路刷新，绝不瞬移堵脸）
      if (!this.evading) {
        while (this.police.length < wantPolice) {
          const backAng = g.player.yaw + Math.PI + (Math.random() - 0.5) * 1.9;
          const r = 95 + Math.random() * 50;
          const px = g.player.pos.x + Math.sin(backAng) * r, pz = g.player.pos.z + Math.cos(backAng) * r;
          const hit = g.world.nearestRoad(px, pz, "car", 180);
          const sx = hit ? hit.x : px, sz = hit ? hit.z : pz;
          const sy = hit ? g.groundAt(sx, sz, hit.y + 1.2) : g.groundAt(sx, sz, 500);
          if (sy < env.uSea.value + 0.5) break;
          const mesh = makePoliceCar();
          mesh.position.set(sx, sy, sz);
          this.group.add(mesh);
          this.police.push({ mesh, pos: new THREE.Vector3(sx, sy, sz), yaw: Math.atan2(g.player.pos.x - sx, g.player.pos.z - sz), speed: 14 });
        }
      }
      const flash = Math.floor(this.blinkT * 7) % 2 === 0;
      let minDist = 1e9;
      let anySight = false;
      const p = g.player.pos;
      const hasBuildingBetween = (ax: number, az: number, bx: number, bz: number) => {
        const steps = 4;
        for (let k = 1; k < steps; k++) {
          const t = k / steps;
          const q = { x: ax + (bx - ax) * t, z: az + (bz - az) * t };
          if (g.world.collide(q, 0.4)) return true;
        }
        return false;
      };
      for (const u of this.police) {
        const dx = p.x - u.pos.x, dz = p.z - u.pos.z, d = Math.hypot(dx, dz);
        minDist = Math.min(minDist, d);
        const blockedSight = d > 85 && hasBuildingBetween(u.pos.x, u.pos.z, p.x, p.z);
        if (d <= 115 && !blockedSight) anySight = true;
        const wantYaw = Math.atan2(dx, dz);
        let dy = wantYaw - u.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const maxTurn = 2.1 * dt;
        u.yaw += Math.max(-maxTurn, Math.min(maxTurn, dy));
        // 公平警车速度（90~130 km/h）+ 过弯减速 + 建筑遮挡降速，让玩家全速或拐进小巷都能真正甩开
        const maxCopSpd = 22 + this.wanted * 2.8;
        const turnPenalty = 1 - Math.min(0.48, Math.abs(dy) * 0.36);
        const baseSpd = d > 14 ? Math.min(maxCopSpd, 14 + d * 0.22) : d > 7 ? 9 : 2;
        const targetSpd = baseSpd * turnPenalty * (blockedSight ? 0.65 : 1);
        u.speed += (targetSpd - u.speed) * Math.min(1, dt * 2.4);
        const nx = u.pos.x + Math.sin(u.yaw) * u.speed * dt;
        const nz = u.pos.z + Math.cos(u.yaw) * u.speed * dt;
        const q = { x: nx, z: nz };
        const hitBld = g.world.collide(q, 1.15) && !g.world.inPassage(nx, nz);
        if (hitBld) u.speed *= 0.45;
        const gy = g.groundAt(q.x, q.z, u.pos.y + 3);
        if (gy > env.uSea.value + 0.2) { u.pos.set(q.x, gy, q.z); }
        // 仅在仍处于被咬住状态且某辆警车卡在 460 m 外时才从后方补位，正在逃脱时绝不刷新或瞬移
        if (!this.evading && d > 460) {
          const backAng = g.player.yaw + Math.PI + (Math.random() - 0.5) * 1.4;
          const hit = g.world.nearestRoad(p.x + Math.sin(backAng) * 185, p.z + Math.cos(backAng) * 185, "car", 180);
          if (hit) u.pos.set(hit.x, g.groundAt(hit.x, hit.z, hit.y + 1.2), hit.z);
        }
        u.mesh.position.copy(u.pos);
        u.mesh.rotation.y = u.yaw;
        const sr = u.mesh.getObjectByName("siren_red") as THREE.Mesh | undefined;
        const sb = u.mesh.getObjectByName("siren_blue") as THREE.Mesh | undefined;
        if (sr) (sr.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0xff1820 : 0x38080a);
        if (sb) (sb.material as THREE.MeshBasicMaterial).color.setHex(!flash ? 0x1e74ff : 0x081838);
      }
      this.nearestPoliceDist = Math.round(minDist);
      // 甩开判定：脱离 115 m、借建筑遮挡脱离视野(>85 m)、或升空/出海即刻进入 7.5 秒消星倒计时
      const isEvading = !!(!anySight || minDist > 115 || (cur?.isAir && p.y > 75) || cur?.isSea);
      if (isEvading && !this.evading) {
        store.toast("已脱离警方视野！保持距离 7.5 秒即可消除通缉！", "info", 3);
      }
      this.evading = isEvading;
      if (isEvading) {
        this.evadeT -= dt;
        if (this.evadeT <= 0) {
          const bonus = this.wanted * 120;
          this.clearWanted(true);
          g.addMoney(bonus, "成功甩开追击奖励");
          store.toast(`成功甩掉警车，通缉已解除！获得逃脱奖励 ¥${bonus}！`, "good", 4.5);
        }
      } else {
        this.evadeT = Math.min(7.5, this.evadeT + dt * 1.0);
      }
      const pSpd = cur ? Math.abs(cur.speed) : g.player.moving;
      if (minDist < 7.5 && pSpd < 3.5 && !cur?.isAir) {
        this.bustedT += dt;
        if (this.bustedT > 4.2) {
          this.clearWanted(true);
          const fine = Math.min(g.money, 200);
          if (fine > 0) g.addMoney(-fine, "交通违规罚款");
          this.teleportToInterior("safehouse");
          store.toast("已被警方拦停并缴纳罚款，送回安全屋门前。", "bad", 5);
        }
      } else {
        this.bustedT = Math.max(0, this.bustedT - dt);
      }
    }

    // 3) 活动检查点与 AI 竞速对手更新
    if (this.mission) {
      const m = this.mission;
      m.timer -= dt;
      const cpNode = m.checkpoints[m.idx];
      const tgt = cpNode.pos;
      const isLast = m.idx === m.checkpoints.length - 1;
      const now = performance.now() / 1000;
      const p = g.player.pos;
      const dist3 = m.id === "heli_tour" ? p.distanceTo(tgt) : Math.hypot(p.x - tgt.x, p.z - tgt.z);
      const hitR = m.id === "heli_tour" ? 22 : m.id === "boat_race" ? 19 : 14.5;

      // 定位主检查点拱门（严格正对来车行驶方向 + 脉动内环 + 悬停导向箭头 + 穿透浮动距离牌）
      m.cpGroup.position.copy(tgt);
      m.cpGroup.rotation.y = cpNode.yaw;
      const pulse = 1 + Math.sin(now * 5.2) * 0.08;
      m.ringInner.scale.set(pulse, pulse, 1);
      m.padMesh.scale.set(1 + Math.sin(now * 4.0) * 0.07, 1 + Math.sin(now * 4.0) * 0.07, 1);
      const baseArrowY = m.id === "heli_tour" ? 19.5 : m.id === "boat_race" ? 21.5 : 13.8;
      m.arrow.position.y = baseArrowY + Math.sin(now * 4.5) * 0.65;
      if (!isLast) {
        const nxt = m.checkpoints[m.idx + 1].pos;
        const worldAng = Math.atan2(nxt.x - tgt.x, nxt.z - tgt.z);
        m.arrow.rotation.y = worldAng - cpNode.yaw;
        m.arrow.visible = true;
        m.nextGroup.position.copy(nxt);
        m.nextGroup.rotation.y = m.checkpoints[m.idx + 1].yaw;
        m.nextGroup.visible = true;
      } else {
        m.arrow.rotation.y += dt * 2.4;
        m.nextGroup.visible = false;
      }

      // 世界空间无遮挡距离牌：始终正对相机，随距离自适应缩放确保远近清晰
      const lblY = m.id === "heli_tour" ? 26 : m.id === "boat_race" ? 28 : 19.5;
      m.cpLabel.mesh.position.set(tgt.x, tgt.y + lblY, tgt.z);
      const camDist = g.camera.position.distanceTo(tgt);
      const lblScale = Math.max(1.15, Math.min(6.2, camDist / 52));
      m.cpLabel.mesh.scale.set(lblScale, lblScale, 1);
      m.cpLabel.mesh.quaternion.copy(g.camera.quaternion);
      m.cpLabel.set([
        [isLast ? `🏁 终点目标` : `★ 检查点 ${m.idx} / ${m.checkpoints.length - 1}`, isLast ? "#5cffb0" : "#ffd84a", 1.05],
        [`${Math.round(dist3)} m`, "#ffffff", 0.95],
      ]);

      // 竞速 AI 严格沿真实机动车道中心线 trackPts 推进，不穿人行道和建筑
      let ahead = 0;
      for (const r of m.rivals) {
        const goalPt = m.trackPts[Math.min(m.trackPts.length - 1, r.trackIdx)] ?? m.checkpoints[Math.min(m.checkpoints.length - 1, r.cp)].pos;
        const nextPt = m.trackPts[Math.min(m.trackPts.length - 1, r.trackIdx + 1)] ?? goalPt;
        const segYaw = Math.atan2(nextPt.x - goalPt.x, nextPt.z - goalPt.z);
        const tx = goalPt.x + Math.cos(segYaw) * r.laneOff;
        const tz = goalPt.z - Math.sin(segYaw) * r.laneOff;
        const dx = tx - r.pos.x, dz = tz - r.pos.z, rd = Math.hypot(dx, dz);
        r.yaw = Math.atan2(dx, dz);
        r.pos.x += Math.sin(r.yaw) * r.speed * dt;
        r.pos.z += Math.cos(r.yaw) * r.speed * dt;
        r.pos.y = g.groundAt(r.pos.x, r.pos.z, goalPt.y + 1.5);
        r.mesh.position.copy(r.pos); r.mesh.rotation.y = r.yaw;
        if (rd < 10 && r.trackIdx < m.trackPts.length - 1) r.trackIdx++;
        while (r.cp < m.checkpoints.length - 1 && r.trackIdx >= m.checkpoints[r.cp].trackIdx) r.cp++;
        const rCpDist = Math.hypot(m.checkpoints[Math.min(m.checkpoints.length - 1, r.cp)].pos.x - r.pos.x, m.checkpoints[Math.min(m.checkpoints.length - 1, r.cp)].pos.z - r.pos.z);
        if (r.cp > m.idx || (r.cp === m.idx && rCpDist < dist3)) ahead++;
      }
      if (dist3 < hitR) {
        m.idx++;
        if (m.idx >= m.checkpoints.length) {
          const bonus = m.rivals.length ? (ahead === 0 ? m.reward : Math.round(m.reward * 0.6)) : m.reward;
          g.addMoney(bonus, `${m.title}完成`);
          store.toast(`🏆 完成【${m.title}】${m.rivals.length ? `（第 ${ahead + 1} 名）` : ""}！获得奖金 ¥${bonus}！`, "good", 6);
          this.stopMission(true);
          return;
        } else {
          store.toast(`穿过检查点 ${m.idx - 1}/${m.checkpoints.length - 1}！`, "good", 2);
          if ((m.id === "street_race" || m.id === "bridge_heist") && m.navSyncedIdx !== m.idx) {
            const ncp = m.checkpoints[m.idx];
            g.nav.set({ x: ncp.pos.x, z: ncp.pos.z, name: m.idx === m.checkpoints.length - 1 ? `${m.title} · 终点` : `${m.title} · 检查点 ${m.idx}/${m.checkpoints.length - 1}`, radius: 18 }, true);
            this.mission.navSyncedIdx = m.idx;
          }
        }
      }
      if (m.timer <= 0) {
        store.toast(`【${m.title}】超时未完成，欢迎再次挑战！`, "warn", 4);
        this.stopMission(true);
        return;
      }
      const mm = Math.floor(m.timer / 60), ss = String(Math.floor(m.timer % 60)).padStart(2, "0");
      store.set({
        task: {
          title: m.title,
          timer: `${mm}:${ss}`,
          lines: [
            `▶ 检查点 ${m.idx} / ${m.checkpoints.length - 1}（距下一光环 ${Math.round(dist3)} m）`,
            ...(m.rivals.length ? [`当前名次：第 ${ahead + 1} / ${m.rivals.length + 1} 名`] : []),
            `奖金：¥${m.reward}`,
          ],
        },
      });
    }
  }
}
