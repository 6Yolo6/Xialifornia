// GTA 开放世界沙盒系统：可切换休闲/GTA 模式、5 星通缉与实景警车追逐、3 座精装无缝 3D 室内建筑、4S 豪车改装、6 座特技跳台、5 座 3D 测速龙门架、5 项海陆空 GTA 挑战。
import * as THREE from "three";
import type { Game } from "../game/Game";
import { env } from "../game/env";
import { DynLabel } from "../game/kit";
import { store } from "../game/store";
import { F } from "../world/WorldData";
import type { Vehicle } from "../vehicles/vehicles";
import { bakeStaticGroup, box, cyl, label, M, makePoliceCar, makeVehicle, VehicleKind } from "../characters/models";
import { displayPlinth, lightDisplayCar } from "./showroom";
import { palmFrond } from "../city/frond";

// 程序化室内 PBR 材质缓存（水磨石抛光地砖 & 暖橡木地板，零外部资产）
let cachedTerrazzoMat: THREE.MeshStandardMaterial | null = null;
let cachedOakMat: THREE.MeshStandardMaterial | null = null;

function makeTerrazzoMat(): THREE.MeshStandardMaterial {
  if (cachedTerrazzoMat) return cachedTerrazzoMat;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = "#cfd6df";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "rgba(86, 98, 114, 0.32)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
  }
  const specks = ["#eef2f6", "#a8b3c2", "#7a8799", "#dfd5c3", "#909eb0"];
  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = specks[(rand() * specks.length) | 0];
    ctx.fillRect(rand() * 254, rand() * 254, 1.5 + rand() * 2.5, 1.5 + rand() * 2.5);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedTerrazzoMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.47, metalness: 0.04 });
  return cachedTerrazzoMat;
}

function makeOakPlankMat(): THREE.MeshStandardMaterial {
  if (cachedOakMat) return cachedOakMat;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const ctx = cv.getContext("2d")!;
  const tones = ["#b78655", "#ab7a4b", "#be8e5c", "#a37345"];
  const plankH = 32;
  for (let row = 0; row < 8; row++) {
    ctx.fillStyle = tones[row % tones.length];
    ctx.fillRect(0, row * plankH, 256, plankH);
    ctx.fillStyle = "rgba(68, 42, 18, 0.16)";
    ctx.fillRect(0, row * plankH, 256, 2);
    const seam = ((row * 97 + 43) % 220) + 18;
    ctx.fillRect(seam, row * plankH, 2, plankH);
    ctx.fillStyle = "rgba(255, 224, 180, 0.07)";
    for (let g = 0; g < 6; g++) ctx.fillRect(0, row * plankH + 5 + g * 4, 256, 1);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedOakMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, metalness: 0.04 });
  return cachedOakMat;
}

function makePottedPalm(x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0.22, z);
  g.scale.setScalar(scale);
  const profile = [[0.16, 0], [0.19, 0.03], [0.27, 0.39], [0.27, 0.49], [0.285, 0.51], [0.285, 0.56], [0.25, 0.56], [0.24, 0.48]];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 24), M(0xb86a49)));
  g.add(cyl(0.25, 0.02, M(0x463224), 0, 0.49, 0, 20));
  g.add(cyl(0.04, 0.88, M(0x735132), 0, 0.91, 0, 8));
  for (let index = 0; index < 13; index++) {
    const layer = index % 3;
    const leaf = palmFrond(0.9 - layer * 0.21, 0.135, 0.24 + layer * 0.23, 0.54 - layer * 0.20);
    leaf.rotateY(index * 2.4);
    leaf.translate(0, 1.22 + layer * 0.06, 0);
    g.add(new THREE.Mesh(leaf, M([0x23563a, 0x32774a, 0x568c4c][layer], 0, { side: THREE.DoubleSide })));
  }
  return g;
}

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
export interface StuntRamp {
  id: string; name: string; x: number; y: number; z: number; yaw: number;
  length: number; width: number; height: number; targetDist: number;
  bestDist: number; done: boolean; root: THREE.Group;
}
export interface SpeedTrapGate {
  id: string; name: string; x: number; y: number; z: number; yaw: number;
  targetKmh: number; bestKmh: number; done: boolean; cd: number;
  flashT: number; flashMat: THREE.MeshBasicMaterial; root: THREE.Group;
}
interface ActiveMission {
  id: "street_race" | "bridge_heist" | "boat_race" | "heli_tour" | "drift_master";
  title: string;
  vehicle: Vehicle;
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
  driftTotal: number;
  driftTarget: number;
}

export function activeMissionVehicle(missionVehicle: Vehicle | null, currentVehicle: Vehicle | null): Vehicle | null {
  return missionVehicle && currentVehicle === missionVehicle ? missionVehicle : null;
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
  stuntRamps: StuntRamp[] = [];
  speedTraps: SpeedTrapGate[] = [];
  mission: ActiveMission | null = null;
  private group = new THREE.Group();
  private police: PoliceUnit[] = [];
  private displayCar: THREE.Group | null = null;
  private displayContact: THREE.Mesh | null = null;
  private showroomLight: THREE.SpotLight | null = null;
  private showroomPosition = new THREE.Vector3();
  private releaseShowroomReflection: (() => void) | null = null;
  private pavilions: { root: THREE.Group; x: number; z: number }[] = [];
  private speedHeatT = 0;
  private blinkT = 0;
  private missionHudT = 0;
  private trapPositions = new WeakMap<Vehicle, { pos: THREE.Vector3; speed: number }>();

  constructor(private g: Game) {
    g.scene.add(this.group);
    this.buildInteriors();
    this.buildStuntRamps();
    this.buildSpeedTraps();
  }

  get stuntsDone(): number { return this.stuntRamps.filter((r) => r.done).length; }
  get trapsDone(): number { return this.speedTraps.filter((t) => t.done).length; }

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
    this.displayCar?.traverse((node) => {
      const material = (node as THREE.Mesh).material;
      if (material instanceof THREE.MeshStandardMaterial && material.name === "body_paint") material.color.setHex(hex);
    });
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
      const oak = makeOakPlankMat();
      const walnut = M(0x5c3c24), cream = M(0xf0eadf), navy = M(0x284b6e), brass = M(0xc8a464);
      const lampGlow = M(0xffe8ba, 0x7a5b2e);
      root.add(box(12.4, 0.14, 8.4, oak, 0, 0.14, 0));
      root.add(box(5.4, 0.03, 4.4, M(0xdfd6c7), 2.5, 0.22, -0.8));
      root.add(box(3.8, 1.8, 0.16, walnut, -3.8, 1.15, -4.15));
      root.add(box(2.6, 0.34, 2.45, walnut, -3.8, 0.38, -2.6));
      root.add(box(2.42, 0.34, 2.25, cream, -3.8, 0.68, -2.6));
      root.add(box(2.46, 0.12, 1.15, navy, -3.8, 0.84, -2.0));
      root.add(box(0.95, 0.2, 0.48, M(0xd6e1ec), -4.35, 0.92, -3.35));
      root.add(box(0.95, 0.2, 0.48, M(0xd6e1ec), -3.25, 0.92, -3.35));
      for (const sx of [-5.55, -2.05]) {
        root.add(box(0.62, 0.54, 0.52, walnut, sx, 0.48, -3.65));
        root.add(cyl(0.05, 0.28, brass, sx, 0.88, -3.65, 8));
        root.add(cyl(0.18, 0.26, lampGlow, sx, 1.12, -3.65, 10));
      }
      root.add(box(3.4, 0.42, 1.05, M(0x3a4d60), 2.5, 0.44, -0.3));
      root.add(box(3.4, 0.58, 0.26, M(0x314355), 2.5, 0.86, 0.12));
      root.add(box(1.05, 0.42, 1.8, M(0x3a4d60), 4.1, 0.44, -1.2));
      root.add(box(0.42, 0.36, 0.18, M(0xd9864e), 1.4, 0.78, -0.05));
      root.add(box(0.42, 0.36, 0.18, M(0x6ba292), 3.4, 0.78, -0.05));
      root.add(box(1.65, 0.36, 0.88, walnut, 2.4, 0.4, -1.85));
      root.add(box(3.4, 0.44, 0.52, walnut, 2.5, 0.44, -3.85));
      root.add(box(2.75, 1.45, 0.1, M(0x161c24), 2.5, 1.82, -4.18));
      root.add(box(2.58, 1.28, 0.04, M(0x28567c, 0x264b6d), 2.5, 1.82, -4.11));
      root.add(box(1.6, 2.35, 0.42, walnut, -0.25, 1.4, -4.05));
      for (let s = 0; s < 4; s++) {
        root.add(box(1.48, 0.06, 0.38, M(0x765032), -0.25, 0.65 + s * 0.52, -4.02));
        root.add(box(0.32, 0.32, 0.24, M(s % 2 ? 0xc85842 : 0x3b78a8), -0.62 + (s % 3) * 0.34, 0.84 + s * 0.52, -4.02));
      }
      root.add(cyl(0.24, 0.06, brass, 5.15, 0.25, -3.4, 10));
      root.add(cyl(0.035, 1.9, brass, 5.15, 1.22, -3.4, 8));
      root.add(cyl(0.24, 0.32, lampGlow, 5.0, 2.15, -3.15, 10));
      root.add(makePottedPalm(-5.3, 2.8, 1.0));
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
      const terrazzo = makeTerrazzoMat();
      const slate = new THREE.MeshStandardMaterial({ color: 0x252a31, roughness: 0.68 });
      const walnut = new THREE.MeshStandardMaterial({ color: 0x71462d, roughness: 0.66 });
      const marble = new THREE.MeshStandardMaterial({ color: 0xe7e3db, roughness: 0.43 });
      const brushedSteel = new THREE.MeshStandardMaterial({ color: 0x555e6a, metalness: 0.27, roughness: 0.60 });
      const warmLed = new THREE.MeshStandardMaterial({ color: 0xac7642, emissive: 0xffba6b, emissiveIntensity: 0.92 });
      const leather = new THREE.MeshStandardMaterial({ color: 0x8c5534, roughness: 0.82 });
      root.add(box(15.4, 0.14, 10.4, terrazzo, 0, 0.14, 0));
      root.add(box(15.0, 0.02, 0.45, slate, 0, 0.22, 4.7));
      root.add(box(15.0, 0.02, 0.45, slate, 0, 0.22, -4.8));
      for (let i = -9; i <= 9; i++) {
        root.add(box(0.14, 4.4, 0.16, walnut, i * 0.78, 2.42, -5.24));
      }
      root.add(box(6.8, 3.2, 0.2, M(0x1b2330), 0, 2.55, -5.12));
      const featSign = label("XIALIFORNIA MOTORS · GT-X", 5.8, 0.92, { bg: "#18212f", fg: "#ffd890" });
      featSign.position.set(0, 3.35, -4.98);
      root.add(featSign);
      const { plinth, contact } = displayPlinth(brushedSteel, slate, warmLed);
      plinth.name = "display_plinth";
      plinth.position.z = -0.5;
      root.add(plinth);
      this.displayContact = contact;
      const car = makeVehicle("sports", 0xe62b22);
      car.name = "display_car";
      car.position.set(0, 0.552, -0.5);
      root.add(car);
      this.displayCar = car;
      const lamp = new THREE.SpotLight(0xffdfba, 9, 12, 0.86, 0.88, 1.55);
      lamp.position.set(-1.35, 4.82, 0.9);
      lamp.target.position.set(0.4, 0.4, -1.1);
      lamp.visible = false;
      root.add(lamp, lamp.target);
      this.showroomLight = lamp;
      this.showroomPosition.set(d4.x, d4.y, d4.z);
      root.add(box(3.6, 1.04, 0.92, marble, -5.35, 0.72, -3.1));
      root.add(box(3.7, 0.1, 1.02, walnut, -5.35, 1.26, -3.1));
      root.add(box(0.86, 0.48, 0.06, M(0x18202c, 0x20486e), -5.35, 1.56, -3.18));
      for (const lx of [-6.3, -5.35, -4.4]) {
        root.add(cyl(0.015, 1.2, slate, lx, 4.2, -3.1, 6));
        root.add(cyl(0.16, 0.22, M(0xffe7bd, 0x805e2d), lx, 3.52, -3.1, 10));
      }
      root.add(box(3.6, 0.03, 3.4, M(0xd8d0c4), 5.3, 0.22, -2.5));
      for (const cz of [-3.4, -1.6]) {
        root.add(box(0.95, 0.42, 0.92, leather, 5.95, 0.44, cz));
        root.add(box(0.24, 0.72, 0.92, leather, 6.32, 0.72, cz));
        root.add(box(0.95, 0.24, 0.14, leather, 5.95, 0.62, cz - 0.4));
        root.add(box(0.95, 0.24, 0.14, leather, 5.95, 0.62, cz + 0.4));
      }
      root.add(box(0.82, 0.34, 1.5, slate, 4.65, 0.39, -2.5));
      root.add(box(0.88, 0.05, 1.58, new THREE.MeshStandardMaterial({ color: 0x88b4cc, roughness: 0.15, metalness: 0.35, transparent: true, opacity: 0.55 }), 4.65, 0.58, -2.5));
      root.add(box(0.32, 2.1, 2.5, slate, 7.2, 1.28, 1.2));
      PAINTS.forEach((p, idx) => {
        const py = 1.85 - Math.floor(idx / 3) * 0.62;
        const pz = 0.55 + (idx % 3) * 0.65;
        root.add(cyl(0.205, 0.04, brushedSteel, 7.02, py, pz, 24, "x"));
        root.add(cyl(0.173, 0.075, M(p.hex), 7.0, py, pz, 24, "x"));
      });
      root.add(makePottedPalm(-6.6, 3.8, 1.15));
      root.add(makePottedPalm(6.6, 3.8, 1.15));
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
      const oak = makeOakPlankMat();
      const wood = M(0x6d472a), marble = M(0xeeeae3), dark = M(0x252b34), brass = M(0xc8a464);
      const glassCase = new THREE.MeshStandardMaterial({ color: 0xaad8ec, roughness: 0.12, metalness: 0.25, transparent: true, depthWrite: false, opacity: 0.26 });
      root.add(box(9.4, 0.14, 6.9, oak, 0, 0.14, 0));
      root.add(box(4.8, 1.02, 0.88, wood, 0, 0.72, -1.9));
      root.add(box(4.94, 0.08, 0.98, marble, 0, 1.26, -1.9));
      for (let s = -5; s <= 5; s++) root.add(box(0.08, 0.92, 0.06, M(0x52341e), s * 0.4, 0.72, -1.43));
      root.add(box(0.76, 0.56, 0.48, dark, -1.2, 1.58, -1.95));
      root.add(box(0.68, 0.16, 0.18, M(0xb8c2cc), -1.2, 1.66, -1.7));
      const pastryCover = box(1.35, 0.58, 0.62, glassCase, 1.15, 1.59, -1.85);
      pastryCover.name = "pavilion_glass";
      root.add(pastryCover);
      for (const px of [0.78, 1.15, 1.52]) root.add(cyl(0.11, 0.1, M(0xe3a44c), px, 1.38, -1.85, 8));
      const menuSign = label("ICED AMERICANO ¥18 · LATTE · CROISSANT", 4.6, 0.62, { bg: "#173c30", fg: "#f9e7b8" });
      menuSign.position.set(0, 2.75, -3.55);
      root.add(menuSign);
      for (const bx of [-1.4, 0, 1.4]) {
        root.add(cyl(0.04, 0.72, dark, bx, 0.58, -0.78, 8));
        root.add(cyl(0.22, 0.08, M(0x9a5c32), bx, 0.96, -0.78, 10));
      }
      for (const tx of [-2.4, 2.4]) {
        root.add(cyl(0.05, 0.72, dark, tx, 0.58, 1.55, 8));
        root.add(cyl(0.48, 0.06, marble, tx, 0.95, 1.55, 12));
        root.add(cyl(0.08, 0.16, M(0xffe6b0, 0x7c5a28), tx, 1.06, 1.55, 8));
        for (const cx of [-0.72, 0.72]) {
          root.add(box(0.42, 0.44, 0.42, wood, tx + cx, 0.44, 1.55));
          root.add(box(0.1, 0.55, 0.42, wood, tx + cx + Math.sign(cx) * 0.18, 0.85, 1.55));
        }
      }
      const drinkCols = [0xe84838, 0x2ba868, 0xf2b42c, 0x2884d8];
      for (const sx of [-4.05, 4.05]) {
        root.add(box(0.95, 2.1, 3.2, M(0x202a36), sx, 1.25, -0.7));
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            root.add(cyl(0.06, 0.24, M(drinkCols[(r + c) % drinkCols.length]), sx - Math.sign(sx) * 0.36, 0.72 + r * 0.54, -1.65 + c * 0.62, 6));
          }
        }
        const coolerDoor = box(0.06, 1.95, 3.0, glassCase, sx - Math.sign(sx) * 0.48, 1.25, -0.7);
        coolerDoor.name = "pavilion_glass";
        root.add(coolerDoor);
      }
      root.add(makePottedPalm(-3.8, 2.6, 0.85));
      root.add(cyl(0.16, 0.04, brass, 0, 1.3, -1.8, 8));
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
    const wall = M(wallHex), glass = new THREE.MeshStandardMaterial({ color: 0x9cbdcd, roughness: 0.19, metalness: 0.12, transparent: true, depthWrite: false, opacity: 0.20, side: THREE.DoubleSide, forceSinglePass: true });
    const roof = M(0x272f3a), mullion = M(0x2b323d), trim = new THREE.MeshBasicMaterial({ color: accentHex });
    const soffit = M(0x363e4a), lightBar = M(0xf6ead0, 0x6b5838);
    // 深埋石材地基台座 + 门前迎宾平台 + 屋顶 + 后墙 + 左右落地玻璃墙 + 前面敞开大门
    root.add(box(w + 1.6, 5.4, d + 1.6, M(0x76797d), 0, -2.66, 0));
    root.add(box(w * 0.78, 0.22, 3.4, M(0x9a9c9e), 0, -0.05, d / 2 + 1.7));
    root.add(box(w * 0.78, 4.2, 3.4, M(0x686b70), 0, -2.28, d / 2 + 1.7));
    root.add(box(w * 0.84, 0.1, 0.55, mullion, 0, 0.1, d / 2 + 0.12));
    const canopy = box(w + 1.1, 0.36, d + 1.3, roof, 0, h + 0.16, 0.2);
    canopy.castShadow = true;
    root.add(canopy);
    root.add(box(w + 1.18, 0.11, d + 1.38, trim, 0, h + 0.36, 0.2));
    root.add(box(w, h, 0.3, wall, 0, h / 2, -d / 2));
    for (const sx of [-1, 1]) {
      const curtainWall = new THREE.Mesh(new THREE.PlaneGeometry(d, h), glass);
      curtainWall.name = "pavilion_glass";
      curtainWall.position.set(sx * (w / 2), h / 2, 0);
      curtainWall.rotation.y = sx * Math.PI / 2;
      root.add(curtainWall);
      root.add(box(0.28, h, 0.28, mullion, sx * (w / 2), h / 2, d / 2));
      root.add(box(0.28, h, 0.28, mullion, sx * (w / 2), h / 2, -d / 2));
      const bays = Math.max(2, Math.round(d / 2.6));
      for (let b = 1; b < bays; b++) {
        const bz = -d / 2 + (b / bays) * d;
        root.add(box(0.18, h, 0.12, mullion, sx * (w / 2), h / 2, bz));
      }
      root.add(box(0.2, 0.12, d, mullion, sx * (w / 2), h * 0.72, 0));
      root.add(box(0.22, 0.24, d, mullion, sx * (w / 2), 0.18, 0));
    }
    root.add(box(w + 0.1, 0.22, 0.28, mullion, 0, h - 0.12, d / 2));
    for (const lz of [-d * 0.22, d * 0.22]) {
      root.add(box(w * 0.76, 0.12, 0.42, soffit, 0, h - 0.07, lz));
      root.add(box(w * 0.72, 0.05, 0.22, lightBar, 0, h - 0.13, lz));
    }
    const signW = Math.min(w - 1.2, 8.6);
    root.add(box(signW + 0.36, 1.38, 0.24, mullion, 0, h + 0.92, d / 2 + 0.38));
    const sign = label(signText, signW, 1.15, { bg: signBg, fg: "#ffffff" });
    sign.position.set(0, h + 0.92, d / 2 + 0.52);
    root.add(sign);
    furnish(root);
    bakeStaticGroup(root, new Set(["display_car", "display_plinth", "pavilion_glass"]));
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

  // ---------- 构建 6 座实体 3D 特技飞跃跳台
  private buildStuntRamps() {
    const g = this.g, w = g.world;
    const defs: [string, string, number, number, number][] = [
      ["ramp_baicheng", "演武大桥·白城观海飞跃台", -120, 9620, 34],
      ["ramp_zengcuoan", "环岛路·曾厝垵冲浪跳台", 1280, 9920, 38],
      ["ramp_yefeng", "环岛路·椰风寨极速飞坡", 3120, 9540, 42],
      ["ramp_huizhan", "会展中心·滨海大道特技坡", 7480, 6220, 40],
      ["ramp_guanyin", "观音山·黄金海岸长距跳台", 9520, 2180, 42],
      ["ramp_hubin", "湖滨西路·海湾跨道飞跃台", -2780, 6350, 36],
    ];
    const isWideRoad = (way: number) => !(w.wayFlags[way] & (F.tunnel | F.steps)) && w.wayClass[way] <= 4;
    const steel = M(0x3a4350), deck = M(0x525d6e), hazard = M(0xf4b622);
    const chevron = new THREE.MeshBasicMaterial({ color: 0xffa624 });
    const beacon = new THREE.MeshBasicMaterial({ color: 0x26d8ff });
    for (const [id, name, tx, tz, targetDist] of defs) {
      const hit = w.snapRoad(tx, tz, "car", 520, isWideRoad, 90) ?? w.nearestRoad(tx, tz, "car", 520);
      const x = hit ? hit.x : tx, z = hit ? hit.z : tz;
      const y = hit ? g.groundAt(x, z, hit.y + 1.2) : g.groundAt(x, z, 200);
      const yaw = hit ? Math.atan2(hit.dx, hit.dz) : 0;
      const length = 14.0, width = 6.2, height = 2.85;
      const root = new THREE.Group();
      root.position.set(x, y, z);
      root.rotation.y = yaw;
      const slopeAng = Math.atan2(height, length);
      const deckLen = Math.hypot(length, height);
      const deckMesh = box(width, 0.24, deckLen, deck, 0, height * 0.5 - 0.08, 0);
      deckMesh.rotation.x = -slopeAng;
      root.add(deckMesh);
      for (const sx of [-1, 1]) {
        const rail = box(0.24, 0.36, deckLen, hazard, sx * (width * 0.5 - 0.12), height * 0.5 + 0.14, 0);
        rail.rotation.x = -slopeAng;
        root.add(rail);
        root.add(box(0.32, height * 0.96, 0.32, steel, sx * (width * 0.5 - 0.28), height * 0.48, length * 0.46));
        root.add(box(0.32, height * 0.52, 0.32, steel, sx * (width * 0.5 - 0.28), height * 0.26, 0));
      }
      for (const frac of [0.24, 0.54, 0.84]) {
        const lz = -length * 0.5 + frac * length;
        const ly = frac * height + 0.08;
        const stripe = box(width - 1.2, 0.06, 0.55, chevron, 0, ly, lz);
        stripe.rotation.x = -slopeAng;
        root.add(stripe);
      }
      root.add(cyl(0.08, 4.8, steel, width * 0.5 + 0.7, 2.4, length * 0.46, 6));
      root.add(box(0.18, 0.9, 0.18, beacon, width * 0.5 + 0.7, 4.95, length * 0.46));
      const sign = label("STUNT JUMP", 2.8, 0.76, { bg: "#1c2432", fg: "#ffc83b" });
      sign.position.set(width * 0.5 + 0.7, 4.15, length * 0.46);
      root.add(sign);
      bakeStaticGroup(root);
      this.group.add(root);
      this.stuntRamps.push({ id, name, x, y, z, yaw, length, width, height, targetDist, bestDist: 0, done: false, root });
    }
  }

  sampleStuntRamp(wx: number, wz: number, curY: number, vehYaw: number, speed: number): { y: number; launch: boolean; launchVy: number; rampId: string } | null {
    if (speed < 3.5) return null;
    for (let i = 0; i < this.stuntRamps.length; i++) {
      const r = this.stuntRamps[i];
      const dx = wx - r.x, dz = wz - r.z;
      if (dx * dx + dz * dz > 196) continue;
      if (Math.abs(curY - r.y) > 5.2) continue;
      const ca = Math.cos(r.yaw), sa = Math.sin(r.yaw);
      const lx = dx * ca - dz * sa;
      const lz = dx * sa + dz * ca;
      if (Math.abs(lx) > r.width * 0.5 + 0.45) continue;
      const halfL = r.length * 0.5;
      if (lz < -halfL - 0.5 || lz > halfL + 0.9) continue;
      const align = Math.cos(vehYaw - r.yaw);
      if (align < 0.35) continue;
      const frac = Math.max(0, Math.min(1, (lz + halfL) / r.length));
      const surfY = r.y + frac * r.height;
      const launch = lz >= halfL - 1.4 && speed > 15;
      const launchVy = Math.max(9.8, Math.min(18.5, speed * 0.35));
      return { y: surfY, launch, launchVy, rampId: r.id };
    }
    return null;
  }

  onStuntLanding(rampId: string | null, dist: number, _airTime: number, v: Vehicle): boolean {
    const rounded = Math.round(dist);
    const ramp = rampId ? this.stuntRamps.find((r) => r.id === rampId) : null;
    const tier = dist >= 65 ? "🏆 金牌飞跃" : dist >= 42 ? "🥈 银牌飞跃" : "🥉 铜牌飞跃";
    const baseBonus = dist >= 65 ? 480 : dist >= 42 ? 260 : 120;
    v.nitro = Math.min(1, v.nitro + 0.5);
    this.g.sys.audio?.playSfx?.("stunt");
    if (ramp) {
      const isRecord = rounded > ramp.bestDist;
      if (isRecord) ramp.bestDist = rounded;
      const firstClear = !ramp.done && rounded >= ramp.targetDist;
      if (firstClear) ramp.done = true;
      const bonus = baseBonus + (firstClear ? 220 : 0) + (isRecord ? 60 : 0);
      const suffix = firstClear
        ? " (新特技点完成!)"
        : !ramp.done && rounded < ramp.targetDist
          ? ` (距目标还差 ${ramp.targetDist - rounded} m)`
          : isRecord
            ? " (新纪录!)"
            : "";
      this.g.addMoney(bonus, `${tier} ${ramp.name} · ${rounded} m${suffix}`);
      store.bump();
      return true;
    }
    this.g.addMoney(baseBonus, `${tier} · ${rounded} m`);
    return true;
  }

  navToRamp(id: string) {
    const r = this.stuntRamps.find((x) => x.id === id);
    if (!r) return;
    this.g.nav.set({ x: r.x, z: r.z, name: `特技跳台 · ${r.name}`, radius: 20 }, true);
    store.set({ panel: null });
    store.toast(`已导航至【${r.name}】，全速冲刺飞跃 ${r.targetDist} m 以上！`, "info", 4);
  }

  teleportToRamp(id: string) {
    const r = this.stuntRamps.find((x) => x.id === id);
    if (!r || this.inProtectedFlow()) return;
    if (this.g.sys.fly?.active) this.g.sys.fly.forceExit();
    if (this.g.vehicles.current) this.g.vehicles.exit(true);
    const backD = 88;
    const sx = r.x - Math.sin(r.yaw) * backD, sz = r.z - Math.cos(r.yaw) * backD;
    const hit = this.g.world.nearestRoad(sx, sz, "car", 120);
    const px = hit ? hit.x : sx, pz = hit ? hit.z : sz;
    const py = hit ? this.g.groundAt(px, pz, hit.y + 1.2) : this.g.groundAt(px, pz, r.y + 2);
    const yaw = Math.atan2(r.x - px, r.z - pz);
    const v = this.g.vehicles.spawn("sports", px, pz, yaw, this.selectedPaint, py);
    this.g.player.teleport(v.pos.x, v.pos.z, v.pos.y, yaw);
    this.g.vehicles.enter(v);
    store.set({ panel: null });
    store.toast(`已就位【${r.name}】助跑起点：按住 W + Shift 氮气全速飞跃！`, "good", 4.5);
  }

  // ---------- 构建 5 座 3D 滨海测速龙门架
  private buildSpeedTraps() {
    const g = this.g, w = g.world;
    const defs: [string, string, number, number, number][] = [
      ["trap_baicheng", "演武大桥·白城观海测速门", -37, 9604, 105],
      ["trap_huandao", "环岛路·曾厝垵弯道测速门", 1494, 9897, 120],
      ["trap_yefeng", "环岛路·椰风寨极速直道门", 6451, 7695, 135],
      ["trap_huizhan", "厦门会展中心·滨海测速门", 7865, 5946, 125],
      ["trap_haicang", "海沧大桥·跨海主跨测速门", -3939, 2507, 130],
    ];
    const isWideRoad = (way: number) => !(w.wayFlags[way] & (F.tunnel | F.steps)) && w.wayClass[way] <= 4;
    const steel = M(0x465160), dark = M(0x1b2330), camMat = M(0x2d3848);
    for (const [id, name, tx, tz, targetKmh] of defs) {
      const hit = w.snapRoad(tx, tz, "car", 520, isWideRoad, 90) ?? w.nearestRoad(tx, tz, "car", 520);
      const x = hit ? hit.x : tx, z = hit ? hit.z : tz;
      const y = hit ? g.groundAt(x, z, hit.y + 1.2) : g.groundAt(x, z, 200);
      const yaw = hit ? Math.atan2(hit.dx, hit.dz) : 0;
      const span = 14.6, h = 6.6;
      const root = new THREE.Group();
      root.position.set(x, y, z);
      root.rotation.y = yaw;
      for (const sx of [-1, 1]) {
        root.add(box(0.55, h, 0.55, steel, sx * (span * 0.5), h * 0.5, 0));
        root.add(box(0.95, 0.45, 0.95, dark, sx * (span * 0.5), 0.22, 0));
      }
      root.add(box(span + 0.8, 0.62, 0.62, steel, 0, h, 0));
      root.add(box(6.2, 1.35, 0.34, dark, 0, h + 0.15, 0));
      for (const cx of [-2.4, 2.4]) root.add(box(0.38, 0.34, 0.55, camMat, cx, h - 0.52, 0.24));
      const frontSign = label(`SPEED TRAP · ${targetKmh} KM/H`, 5.8, 1.05, { bg: "#101b2a", fg: "#3ee6ff" });
      frontSign.position.set(0, h + 0.15, 0.2);
      const backSign = label(`SPEED TRAP · ${targetKmh} KM/H`, 5.8, 1.05, { bg: "#101b2a", fg: "#3ee6ff" });
      backSign.position.set(0, h + 0.15, -0.2);
      backSign.rotation.y = Math.PI;
      root.add(frontSign, backSign);
      const flashMat = new THREE.MeshBasicMaterial({ color: 0x1b6e88 });
      const flashBar = box(span - 1.2, 0.16, 0.72, flashMat, 0, h - 0.38, 0);
      flashBar.name = "trap_flash";
      root.add(flashBar);
      bakeStaticGroup(root, new Set(["trap_flash"]));
      this.group.add(root);
      this.speedTraps.push({ id, name, x, y, z, yaw, targetKmh, bestKmh: 0, done: false, cd: 0, flashT: 0, flashMat, root });
    }
  }

  checkSpeedTraps(v: Vehicle, dt: number) {
    const previous = this.trapPositions.get(v);
    if (!previous) {
      this.trapPositions.set(v, { pos: v.pos.clone(), speed: v.speed });
      return;
    }
    const roadCar = v.mode === "car" && !v.isAir && !v.isSea;
    const maxStep = Math.max(8, (Math.abs(previous.speed) + Math.abs(v.speed)) * 0.5 * dt * 2.5 + 3);
    const plausibleStep = previous.pos.distanceTo(v.pos) <= maxStep;
    for (let i = 0; i < this.speedTraps.length; i++) {
      const trap = this.speedTraps[i];
      trap.cd = Math.max(0, trap.cd - dt);
      if (!plausibleStep || !roadCar || trap.cd > 0) continue;

      const sinYaw = Math.sin(trap.yaw), cosYaw = Math.cos(trap.yaw);
      const previousDx = previous.pos.x - trap.x, previousDz = previous.pos.z - trap.z;
      const currentDx = v.pos.x - trap.x, currentDz = v.pos.z - trap.z;
      const previousLong = previousDx * sinYaw + previousDz * cosYaw;
      const currentLong = currentDx * sinYaw + currentDz * cosYaw;
      const crossed = (previousLong < 0 && currentLong >= 0) || (previousLong > 0 && currentLong <= 0);
      if (!crossed) continue;

      const fraction = -previousLong / (currentLong - previousLong);
      const crossingX = previous.pos.x + (v.pos.x - previous.pos.x) * fraction;
      const crossingY = previous.pos.y + (v.pos.y - previous.pos.y) * fraction;
      const crossingZ = previous.pos.z + (v.pos.z - previous.pos.z) * fraction;
      const crossingDx = crossingX - trap.x, crossingDz = crossingZ - trap.z;
      const lateral = crossingDx * cosYaw - crossingDz * sinYaw;
      const crossingSpeed = previous.speed + (v.speed - previous.speed) * fraction;
      const kmh = Math.round(Math.abs(crossingSpeed) * 3.6);
      const halfSpan = 7.3 + v.spec.width * 0.5;
      if (Math.abs(lateral) > halfSpan || Math.abs(crossingY - trap.y) >= 6) continue;

      trap.cd = 18;
      trap.flashT = 1.4;
      const isRecord = kmh > trap.bestKmh;
      if (isRecord) trap.bestKmh = kmh;
      this.g.sys.audio?.playSfx?.("trap");
      if (kmh >= trap.targetKmh) {
        const gold = kmh >= trap.targetKmh + 28;
        const firstClear = !trap.done;
        if (firstClear) trap.done = true;
        const reward = (gold ? 200 : 110) + (firstClear ? 120 : 0) + (isRecord ? 50 : 0);
        v.nitro = Math.min(1, v.nitro + 0.35);
        this.g.addMoney(reward, `${gold ? "🏆 金牌极速" : "⚡ 测速通关"} ${trap.name} ${kmh} km/h${isRecord ? " (新纪录!)" : ""}`);
        store.bump();
      } else {
        store.toast(`📸 ${trap.name}：${kmh} km/h（达标需 ${trap.targetKmh} km/h，按 Shift 氮气冲刺！）`, "info", 3.5);
      }
      break;
    }
    previous.pos.copy(v.pos);
    previous.speed = v.speed;
  }

  navToTrap(id: string) {
    const t = this.speedTraps.find((x) => x.id === id);
    if (!t) return;
    this.g.nav.set({ x: t.x, z: t.z, name: `测速门 · ${t.name}`, radius: 22 }, true);
    store.set({ panel: null });
    store.toast(`已导航至【${t.name}】，以 ${t.targetKmh} km/h 以上冲线！`, "info", 4);
  }

  teleportToTrap(id: string) {
    const t = this.speedTraps.find((x) => x.id === id);
    if (!t || this.inProtectedFlow()) return;
    if (this.g.sys.fly?.active) this.g.sys.fly.forceExit();
    if (this.g.vehicles.current) this.g.vehicles.exit(true);
    const backD = 135;
    const sx = t.x - Math.sin(t.yaw) * backD, sz = t.z - Math.cos(t.yaw) * backD;
    const hit = this.g.world.nearestRoad(sx, sz, "car", 150);
    const px = hit ? hit.x : sx, pz = hit ? hit.z : sz;
    const py = hit ? this.g.groundAt(px, pz, hit.y + 1.2) : this.g.groundAt(px, pz, t.y + 2);
    const yaw = Math.atan2(t.x - px, t.z - pz);
    const v = this.g.vehicles.spawn("sports", px, pz, yaw, this.selectedPaint, py);
    this.g.player.teleport(v.pos.x, v.pos.z, v.pos.y, yaw);
    this.g.vehicles.enter(v);
    store.set({ panel: null });
    store.toast(`已就位【${t.name}】测速冲刺段：按住 W + Shift 氮气冲破 ${t.targetKmh} km/h！`, "good", 4.5);
  }

  onDriftPoints(deltaPts: number, _comboPts: number, _mult: number, v: Vehicle) {
    if (!this.mission || this.mission.id !== "drift_master" || activeMissionVehicle(this.mission.vehicle, this.g.vehicles.current) !== v) return;
    if (v.mode !== "car" || v.isAir || v.isSea || v.airborne || !v.drifting || !Number.isFinite(deltaPts) || deltaPts <= 0) return;
    this.mission.driftTotal += deltaPts;
  }

  // ---------- 5 项 GTA 开放世界活动与任务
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
    const g = this.g;
    if (this.inProtectedFlow()) { store.toast("请先结束当前地铁/轮渡/机场流程再开始 GTA 活动。", "warn", 3); return; }
    if (g.sys.jobs?.active) { store.toast("请先完成或取消当前职业任务再开始 GTA 活动。", "warn", 3); return; }
    this.stopMission(true);
    this.missionHudT = 0;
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
    } else if (id === "drift_master") {
      title = "环岛漂移大师赛"; reward = 2800; timer = 75; vehKind = "sports";
      const built = this.buildRoadMissionTrack([[580, 10070], [2020, 10090]], 450);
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
    if (id !== "drift_master") this.group.add(vis.cpGroup, vis.nextGroup, vis.cpLabel.mesh);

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
      id, title, vehicle: v, checkpoints, trackPts, idx: 1, timer, reward, rivals,
      ...vis, navSyncedIdx: -1, driftTotal: 0, driftTarget: 3000,
    };
    // 陆地赛自动联动 GPS 路面光带导航，沿真实机动车道引导至检查点
    if (id !== "drift_master" && vehKind !== "boat" && vehKind !== "heli" && checkpoints[1]) {
      g.nav.set({ x: checkpoints[1].pos.x, z: checkpoints[1].pos.z, name: `${title} · 检查点 1/${checkpoints.length - 1}`, radius: 18 }, true);
      this.mission.navSyncedIdx = 1;
    }
    if (startHeat > 0) { this.gtaMode = true; this.addWanted(startHeat, "跨海押运触发警方拦截"); }
    store.set({ panel: null });
    store.toast(
      id === "drift_master"
        ? `【${title}】已开始！按住 Space + A/D 沿环岛路连续漂移，75 秒内冲破 3,000 分赢取 ¥${reward}！`
        : `【${title}】已开始！跟随金色光柱与小地图目标点冲刺，赢取 ¥${reward}！`,
      "good",
      5
    );
  }

  stopMission(quiet = false) {
    if (!this.mission) return;
    this.group.remove(this.mission.cpGroup, this.mission.nextGroup, this.mission.cpLabel.mesh);
    this.mission.cpGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry?.dispose?.(); });
    this.mission.nextGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry?.dispose?.(); });
    this.mission.cpLabel.dispose();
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
    for (const r of this.stuntRamps) r.root.visible = Math.hypot(r.x - cp.x, r.z - cp.z) < 480;
    for (const t of this.speedTraps) {
      t.root.visible = Math.hypot(t.x - cp.x, t.z - cp.z) < 520;
      if (t.flashT > 0) {
        t.flashT = Math.max(0, t.flashT - dt);
        const pulse = Math.floor(t.flashT * 14) % 2 === 0;
        t.flashMat.color.setHex(t.flashT > 0 ? (pulse ? 0xfff08a : 0x38f0ff) : 0x1b6e88);
      }
    }
    if (this.releaseShowroomReflection && cp.distanceToSquared(this.showroomPosition) > 180 * 180) {
      this.releaseShowroomReflection();
      this.releaseShowroomReflection = null;
    }
    if (this.displayCar?.parent?.visible) {
      this.displayCar.rotation.y = (this.displayCar.rotation.y + dt * 0.37) % (Math.PI * 2);
      this.displayContact?.rotation.set(-Math.PI / 2, this.displayCar.rotation.y, 0, "YXZ");
      if (this.showroomLight) {
        this.showroomLight.visible = cp.distanceToSquared(this.showroomPosition) <= 70 * 70;
        if (this.showroomLight.visible && !this.releaseShowroomReflection) {
          this.releaseShowroomReflection = lightDisplayCar(this.displayCar, g.renderer, this.displayCar.parent.rotation.y);
        }
      }
    }
    if (!g.started) return;

    // 1) 超速触发初始通缉（仅在未被通缉时触发 1 星；正在逃避追击时全速逃跑绝不重置消星倒计时）
    const cur = g.vehicles.current;
    if (cur) this.checkSpeedTraps(cur, dt);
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
      const missionVehicle = activeMissionVehicle(m.vehicle, g.vehicles.current);
      if (!missionVehicle) {
        store.toast("赛事载具已离开或被更换，当前挑战已取消。", "warn", 3);
        this.stopMission(true);
        return;
      }
      m.timer -= dt;
      if (m.id === "drift_master") {
        const curV = m.vehicle;
        const total = Math.round(m.driftTotal);
        if (total >= m.driftTarget) {
          const speedBonus = m.timer > 20 ? 500 : 0;
          const payout = m.reward + speedBonus;
          g.addMoney(payout, `${m.title}达标完成`);
          g.sys.audio?.playSfx?.("mission_win");
          store.toast(`🔥 完成【${m.title}】！总漂移分 ${total.toLocaleString()} pts，赢取奖金 ¥${payout}${speedBonus ? "（含极速达成加成 ¥500）" : ""}！`, "good", 6);
          this.stopMission(true);
          return;
        }
        if (m.timer <= 0) {
          store.toast(`【${m.title}】时间到（最终 ${total} / ${m.driftTarget} pts），再来一把！`, "warn", 4);
          this.stopMission(true);
          return;
        }
        this.missionHudT -= dt;
        if (this.missionHudT <= 0) {
          this.missionHudT = 0.25;
          const mm = Math.floor(m.timer / 60), ss = String(Math.floor(m.timer % 60)).padStart(2, "0");
          store.set({
            task: {
              title: m.title,
              timer: `${mm}:${ss}`,
              lines: [
                `▶ 漂移总分：${total.toLocaleString()} / ${m.driftTarget.toLocaleString()} pts`,
                curV && curV.driftScore > 10 ? `🔥 当前连击：+${Math.round(curV.driftScore)} pts (×${curV.driftMult})` : `按住 Space + A/D 甩尾漂移赚取高倍率连击`,
                `奖金：¥${m.reward}（剩余 >20s 达成额外 +¥500）`,
              ],
            },
          });
        }
        return;
      }
      const cpNode = m.checkpoints[m.idx];
      const tgt = cpNode.pos;
      const isLast = m.idx === m.checkpoints.length - 1;
      const now = performance.now() / 1000;
      const p = missionVehicle.pos;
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
          g.sys.audio?.playSfx?.("mission_win");
          store.toast(`🏆 完成【${m.title}】${m.rivals.length ? `（第 ${ahead + 1} 名）` : ""}！获得奖金 ¥${bonus}！`, "good", 6);
          this.stopMission(true);
          return;
        } else {
          g.sys.audio?.playSfx?.("checkpoint");
          this.missionHudT = 0;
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
      this.missionHudT -= dt;
      if (this.missionHudT <= 0) {
        this.missionHudT = 0.25;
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
}
