// 可驾驶载具：自行车、电动自行车、快递面包车、轿车、GT-X 超跑、全地形 SUV、海上快艇、H-135 直升机。
// 支持四轮悬架俯仰/侧倾、手刹漂移、多材质路面抓地力、喇叭、快艇波浪浮力与直升机三维飞行/跳伞。
import * as THREE from "three";
import { CONFIG } from "../game/config";
import { env } from "../game/env";
import { store } from "../game/store";
import type { Game } from "../game/Game";
import { makeVehicle, VehicleKind } from "../characters/models";
import { upgradeGroup } from "../city/assets";
import { F } from "../world/WorldData";
import { VehicleVFX } from "./vfx";

const GLB_VEHICLES = new Set<VehicleKind>(["bicycle", "ebike", "van", "car"]);

export class Vehicle {
  mesh: THREE.Group; pos = new THREE.Vector3(); yaw = 0; speed = 0; latSpeed = 0; vy = 0; steer = 0; battery = 1; odo = 0; cargo = 0;
  spec: (typeof CONFIG.vehicles)[VehicleKind]; onRoad = true; roadCheck = 0; pitch = 0; suspPitch = 0; suspRoll = 0;
  suspHeave = 0; suspHeaveVel = 0; suspPitchVel = 0; suspRollVel = 0; slipAngle = 0; bumpPhase = 0;
  drifting = false; braking = false; blocked = ""; blockedCooldown = 0;
  shared = false; paintColor?: number; rotorSpeed = 0;
  nitro = 1; boosting = false; wheelSpin = 0;
  driftScore = 0; driftMult = 1; driftTime = 0; driftHold = 0;
  wingPitch = 0;
  airborne = false; airTime = 0; airPeakY = 0; airStartX = 0; airStartY = 0; airStartZ = 0; airDist = 0; airRampId: string | null = null; rampCooldown = 0;
  // Cached sub-part references so sync()/driveHeli() avoid per-frame scene-graph traversals
  private _partsSig = -1;
  brakeLightMats: THREE.MeshBasicMaterial[] = [];
  wheels: THREE.Object3D[] = [];
  steers: THREE.Object3D[] = [];
  flames: THREE.Object3D | null = null;
  activeWing: THREE.Object3D | null = null;
  mainRotor: THREE.Object3D | null = null;
  tailRotor: THREE.Object3D | null = null;
  rotorDisc: THREE.Mesh | null = null;
  constructor(public kind: VehicleKind, public owned = true, look?: { name: string; color: number }) {
    this.spec = look ? { ...CONFIG.vehicles[kind], name: look.name } as any : CONFIG.vehicles[kind];
    this.paintColor = look?.color;
    this.mesh = makeVehicle(kind, look?.color);
    this.shared = !!look;
    this.refreshParts();
    if (GLB_VEHICLES.has(kind)) {
      upgradeGroup(this.mesh, `/models/vehicles/${kind}.glb`, { paint: look?.color, hide: this.shared && kind === "ebike" ? ["DeliveryBox"] : undefined, mergeStatic: true });
    }
  }
  refreshParts() {
    const sig = this.mesh.children.length;
    if (sig === this._partsSig) return;
    this._partsSig = sig;
    this.brakeLightMats = [];
    this.wheels = [];
    this.steers = [];
    this.flames = null;
    this.activeWing = null;
    this.mainRotor = null;
    this.tailRotor = null;
    this.rotorDisc = null;
    const collectBrakeMats = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        const m = child as THREE.Mesh;
        if (!m.isMesh) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && (mat as THREE.MeshBasicMaterial).color && !this.brakeLightMats.includes(mat as THREE.MeshBasicMaterial)) {
            this.brakeLightMats.push(mat as THREE.MeshBasicMaterial);
          }
        }
      });
    };
    this.mesh.traverse((o) => {
      const n = o.name;
      if (!n) return;
      if (n === "brake_lights") collectBrakeMats(o);
      else if (n === "wheel_fl" || n === "wheel_fr" || n === "wheel_rl" || n === "wheel_rr") this.wheels.push(o);
      else if (n === "steer_fl" || n === "steer_fr") this.steers.push(o);
      else if (n === "nitro_flames") this.flames = o;
      else if (n === "active_wing") this.activeWing = o;
      else if (n === "main_rotor") this.mainRotor = o;
      else if (n === "tail_rotor") this.tailRotor = o;
      else if (n === "main_rotor_disc" && (o as THREE.Mesh).isMesh) this.rotorDisc = o as THREE.Mesh;
    });
  }
  get mode() { return this.spec.mode; }
  get isAir() { return this.kind === "heli"; }
  get isSea() { return this.kind === "boat"; }
  get wheelRadius() {
    return this.kind === "suv" ? 0.45 : this.kind === "van" ? 0.40 : this.kind === "ebike" ? 0.28 : this.kind === "bicycle" ? 0.34 : 0.36;
  }
  get trackHalf() { return this.spec.width * 0.44; }
  suspParams() {
    if (this.kind === "sports") return { kH: 92, cH: 13.5, kP: 78, cP: 11.5, kR: 88, cR: 12.5, pGain: 0.0032, rGain: 0.0017 };
    if (this.kind === "suv") return { kH: 52, cH: 9.2, kP: 46, cP: 8.4, kR: 48, cR: 8.6, pGain: 0.0046, rGain: 0.0030 };
    if (this.kind === "van") return { kH: 48, cH: 8.8, kP: 42, cP: 8.0, kR: 44, cR: 8.2, pGain: 0.0048, rGain: 0.0032 };
    return { kH: 68, cH: 11.0, kP: 58, cP: 9.8, kR: 62, cR: 10.2, pGain: 0.0038, rGain: 0.0023 };
  }
}

export class Vehicles {
  list: Vehicle[] = []; current: Vehicle | null = null;
  parachuteActive = false;
  private chuteMesh: THREE.Group | null = null;
  private hornCd = 0;
  private vfx: VehicleVFX;
  private vfxTimer = 0;
  private skidTimer = 0;
  private nearMissCd = 0;
  private settlingHelis = new Set<Vehicle>();
  boostFactor = 0;
  constructor(private g: Game) {
    this.vfx = new VehicleVFX(g.scene);
  }
  updateVfx(dt: number) {
    this.vfx.update(dt);
    if (dt > 0 && this.settlingHelis.size > 0) {
      for (const h of this.settlingHelis) {
        if (this.current === h || !this.list.includes(h)) {
          this.settlingHelis.delete(h);
          continue;
        }
        const floorY = Math.max(this.g.groundAt(h.pos.x, h.pos.z, h.pos.y), env.uSea.value + 0.5);
        if (h.pos.y > floorY + 0.25) {
          h.pos.y = Math.max(floorY, h.pos.y - 16 * dt);
          h.speed *= Math.exp(-1.5 * dt);
          h.suspPitch *= Math.exp(-3 * dt);
          h.suspRoll *= Math.exp(-3 * dt);
          h.rotorSpeed = Math.max(0.15, h.rotorSpeed - dt * 0.25);
          h.refreshParts();
          if (h.mainRotor) h.mainRotor.rotation.y += dt * 22 * h.rotorSpeed;
          if (h.tailRotor) h.tailRotor.rotation.x += dt * 32 * h.rotorSpeed;
          this.sync(h);
        } else {
          h.pos.y = floorY;
          h.speed = 0; h.vy = 0; h.suspPitch = 0; h.suspRoll = 0; h.rotorSpeed = 0;
          this.sync(h);
          this.settlingHelis.delete(h);
        }
      }
    }
    const cur = this.current;
    const targetBoost = cur && (cur.boosting || Math.abs(cur.speed) > 46)
      ? Math.min(1, (cur.boosting ? 0.85 : 0) + Math.max(0, (Math.abs(cur.speed) - 38) / 28) * 0.45)
      : 0;
    this.boostFactor += (targetBoost - this.boostFactor) * Math.min(1, dt * 6);
  }

  spawn(kind: VehicleKind, x: number, z: number, yaw = 0, color?: number, refY?: number): Vehicle {
    const old = this.list.find((v) => v.kind === kind && v.owned && v !== this.current);
    if (old) this.remove(old);
    const v = new Vehicle(kind, true, color !== undefined ? { name: CONFIG.vehicles[kind].name, color } : undefined);
    const gy = kind === "boat" ? env.uSea.value : refY !== undefined ? this.g.groundAt(x, z, refY + 1.2) : this.g.groundAt(x, z, 1e4);
    v.pos.set(x, gy, z); v.yaw = yaw;
    this.g.scene.add(v.mesh); this.list.push(v); this.sync(v); return v;
  }

  repaint(v: Vehicle, color: number) {
    v.paintColor = color;
    v.mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (o.name.startsWith("body_paint") || mat?.name?.startsWith("body_paint")) {
        mat.color?.setHex(color);
      }
    });
  }
  // 共享单车 / 电动车：不属于玩家，不参与“同类自有载具只保留一辆”的回收
  addShared(kind: VehicleKind, x: number, z: number, yaw: number, name: string, color: number): Vehicle {
    const v = new Vehicle(kind, false, { name, color }); v.pos.set(x, this.g.groundAt(x, z, 1e4), z); v.yaw = yaw; this.g.scene.add(v.mesh); this.list.push(v); this.sync(v); return v;
  }
  // 在玩家附近、符合该载具路权的道路上生成
  summon(kind: VehicleKind, color?: number): Vehicle | null {
    const p = this.g.player.pos, g = this.g, mode = CONFIG.vehicles[kind].mode;
    if (kind === "boat") {
      let bx = p.x, bz = p.z, found = false;
      for (let r = 20; r <= 750 && !found; r += 25) {
        for (let a = 0; a < 16; a++) {
          const ang = (a / 16) * Math.PI * 2;
          const tx = p.x + Math.cos(ang) * r, tz = p.z + Math.sin(ang) * r;
          if (g.world.heightAt(tx, tz) < -0.6) { bx = tx; bz = tz; found = true; break; }
        }
      }
      if (!found) { bx = -1050; bz = 9580; }
      const v = this.spawn("boat", bx, bz, 0.4, color);
      store.toast(`厦湾高速快艇已就位（距你 ${Math.round(Math.hypot(bx - p.x, bz - p.z))} m），走近按 E 登艇，或在 GTA 面板一键登艇。`, "info");
      return v;
    }
    if (kind === "heli") {
      const hx = p.x + Math.sin(g.player.yaw) * 11, hz = p.z + Math.cos(g.player.yaw) * 11;
      const q = { x: hx, z: hz };
      g.world.collide(q, 3.2);
      const v = this.spawn("heli", q.x, q.z, g.player.yaw, color);
      v.pos.y = Math.max(v.pos.y, env.uSea.value + 0.6);
      this.sync(v);
      store.toast("蓝天 H-135 直升机已降落在前方空地：按 E 登机（Space 爬升，C/Q 下降，W/S/A/D 飞行，空中按 F 跳伞）。", "info", 6);
      return v;
    }
    if (g.world.districtAt(p.x, p.z) === "gulangyu") { store.toast(mode === "car" ? "鼓浪屿禁止机动车上岛，请步行游览。" : "鼓浪屿全岛步行：自行车与电动车同样不能上岛。", "warn"); return null; }
    const hit = g.world.snapRoad(p.x, p.z, mode, 400, (w) => !(g.world.wayFlags[w] & (F.tunnel | F.steps)) && (mode !== "car" || g.world.wayClass[w] <= 6));
    if (!hit) { store.toast("附近没有该载具可用的道路。", "warn"); return null; }
    const v = this.spawn(kind, hit.x + hit.dz * 1.2, hit.z - hit.dx * 1.2, Math.atan2(hit.dx, hit.dz), color);
    v.pos.y = g.groundAt(v.pos.x, v.pos.z, hit.y + 1); this.sync(v);
    store.toast(`${v.spec.name}已停在 ${Math.round(hit.dist)} m 外的${g.world.wayLabel(hit.way)}旁，走近按 E 上车。`, "info");
    return v;
  }
  remove(v: Vehicle) { this.settlingHelis.delete(v); this.g.scene.remove(v.mesh); this.list = this.list.filter((x) => x !== v); if (this.current === v) this.current = null; }
  nearest(maxD: number): Vehicle | null {
    let b: Vehicle | null = null, bd = maxD + 3.6; const p = this.g.player.pos;
    for (const v of this.list) {
      const lim = v.isSea || v.isAir ? maxD + 3.2 : maxD;
      const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z);
      if (d < lim && d < bd && Math.abs(v.pos.y - p.y) < 5) { bd = d; b = v; }
    }
    return b;
  }
  enter(v: Vehicle) {
    this.stopParachute();
    this.settlingHelis.delete(v);
    this.current = v; this.g.player.pos.copy(v.pos); this.g.player.yaw = v.yaw;
    const tip = v.isAir
      ? "Space 爬升 · C/Q 下降 · W/S/A/D 飞行 · 空中按 F 跳伞 · 落地按 E 离机"
      : v.isSea
        ? "W/S 油门倒车 · A/D 掌舵 · Shift 冲刺 · E 离艇"
        : "W/S 油门刹车 · A/D 转向 · Space 手刹漂移 · H 喇叭 · E 下车 · G 辅助驾驶";
    store.toast(`已${v.mode === "bike" ? "骑上" : v.isAir ? "登机驾驶" : "驾驶"}${v.spec.name}（${tip}）`, "info", 5);
  }
  private findSafeExitSpot(v: Vehicle): { x: number; y: number; z: number } {
    const g = this.g, sea = env.uSea.value;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = fz, rz = -fx;
    const sideOff = Math.max(1.45, v.spec.width * 0.5 + 0.72);
    const endOff = Math.max(2.1, v.spec.length * 0.5 + 0.85);
    const candidates: [number, number][] = [
      [v.pos.x + rx * sideOff, v.pos.z + rz * sideOff],
      [v.pos.x - rx * sideOff, v.pos.z - rz * sideOff],
      [v.pos.x - fx * endOff, v.pos.z - fz * endOff],
      [v.pos.x + fx * endOff, v.pos.z + fz * endOff],
      [v.pos.x, v.pos.z],
    ];
    for (const [cx, cz] of candidates) {
      const q = { x: cx, z: cz };
      const hitWall = g.world.collide(q, CONFIG.player.radius + 0.06) && !g.world.inPassage(cx, cz);
      const deck = g.world.constrainDeck(v.pos.x, v.pos.z, q, v.pos.y, CONFIG.player.radius + 0.14, "foot");
      const ey = g.groundAt(q.x, q.z, v.pos.y + 0.65);
      if (ey >= sea - 0.15 && Math.abs(ey - v.pos.y) < 2.2 && (!hitWall || Math.hypot(q.x - v.pos.x, q.z - v.pos.z) > 0.7) && (!deck.hit || Math.hypot(q.x - v.pos.x, q.z - v.pos.z) > 0.6)) {
        return { x: q.x, y: ey, z: q.z };
      }
    }
    return { x: v.pos.x, y: Math.max(g.groundAt(v.pos.x, v.pos.z, v.pos.y + 0.5), sea), z: v.pos.z };
  }
  exit(force = false) {
    const v = this.current; if (!v) return;
    if (force) {
      this.stopParachute();
      if (v.airborne) this.recoverAirborneCar(v);
      if (v.isAir) {
        const gy = Math.max(this.g.groundAt(v.pos.x, v.pos.z, v.pos.y), env.uSea.value);
        v.pos.y = gy;
      }
      v.speed = 0; v.latSpeed = 0; v.vy = 0; v.drifting = false; v.airborne = false; v.airDist = 0; v.airTime = 0; v.airRampId = null;
      v.suspHeave = 0; v.suspHeaveVel = 0; v.suspPitchVel = 0; v.suspRollVel = 0;
      this.sync(v);
      this.current = null;
      return;
    }
    if (v.airborne) {
      store.toast("车辆腾空中无法下车，请等待落地。", "warn", 2);
      return;
    }
    if (v.isAir) {
      const gy = Math.max(this.g.groundAt(v.pos.x, v.pos.z, v.pos.y), env.uSea.value);
      if (v.pos.y - gy > 4.5) {
        store.toast("直升机尚在空中：请下降着陆后按 E 离机，或按 F 高空跳伞！", "warn", 3);
        return;
      }
      v.pos.y = gy; v.speed = 0; v.vy = 0;
    }
    if (Math.abs(v.speed) > 3) { store.toast("请先减速停车。", "warn", 2); return; }
    v.speed = 0; v.latSpeed = 0; v.drifting = false; v.braking = false; v.boosting = false; v.airborne = false; v.airDist = 0; v.airTime = 0; v.airRampId = null;
    v.suspHeave = 0; v.suspHeaveVel = 0;
    this.sync(v);
    this.current = null;
    const p = this.g.player;
    if (v.isSea) {
      let lx = v.pos.x + Math.cos(v.yaw) * 2.4, lz = v.pos.z - Math.sin(v.yaw) * 2.4, ly = v.pos.y + 0.2;
      const sea = env.uSea.value;
      for (let r = 3; r <= 14; r += 2.5) {
        let found = false;
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const tx = v.pos.x + Math.cos(a) * r, tz = v.pos.z + Math.sin(a) * r;
          const h = this.g.world.heightAt(tx, tz);
          if (h > sea + 0.25 && h < sea + 5) { lx = tx; lz = tz; ly = h + 0.05; found = true; break; }
        }
        if (found) break;
      }
      p.pos.set(lx, ly, lz); p.vy = 0; p.grounded = true;
      return;
    }
    const spot = this.findSafeExitSpot(v);
    p.pos.set(spot.x, spot.y, spot.z); p.vy = 0; p.grounded = true;
  }

  private recoverAirborneCar(v: Vehicle, preferTakeoffRoad = false): boolean {
    const world = this.g.world;
    const surface = (way: number) => !(world.wayFlags[way] & (F.tunnel | F.steps));
    const landing = () => world.nearestRoad(v.pos.x, v.pos.z, "car", 220, surface);
    const takeoff = () => world.nearestRoad(v.airStartX, v.airStartZ, "car", 500, surface);
    const road = preferTakeoffRoad ? takeoff() ?? landing() : landing() ?? takeoff();
    if (road) {
      const roadYaw = Math.atan2(road.dx, road.dz);
      v.yaw = world.wayFlags[road.way] & F.oneway || Math.cos(v.yaw - roadYaw) >= 0 ? roadYaw : roadYaw + Math.PI;
      v.pos.set(road.x, this.g.groundAt(road.x, road.z, road.y + 1.2), road.z);
    } else {
      v.pos.set(v.airStartX, this.g.groundAt(v.airStartX, v.airStartZ, v.airStartY), v.airStartZ);
    }
    v.speed = 0;
    v.latSpeed = 0;
    v.vy = 0;
    v.pitch = 0;
    v.suspPitch = 0;
    v.suspRoll = 0;
    v.suspHeave = 0;
    v.suspHeaveVel = 0;
    v.suspPitchVel = 0;
    v.suspRollVel = 0;
    v.slipAngle = 0;
    v.braking = false;
    v.drifting = false;
    v.boosting = false;
    v.airborne = false;
    v.airPeakY = v.pos.y;
    v.airStartX = v.pos.x;
    v.airStartZ = v.pos.z;
    v.airDist = 0;
    v.airTime = 0;
    v.airRampId = null;
    v.driftScore = 0;
    v.driftMult = 1;
    v.driftTime = 0;
    v.driftHold = 0;
    if (this.current === v) {
      this.g.player.pos.copy(v.pos);
      this.g.player.yaw = v.yaw;
      this.g.player.vy = 0;
    }
    return !!road;
  }

  bailoutParachute() {
    const v = this.current;
    if (!v || !v.isAir) return;
    const gy = Math.max(this.g.groundAt(v.pos.x, v.pos.z, v.pos.y), env.uSea.value);
    if (v.pos.y - gy < 12) { store.toast("高度不足 12 m，无法开伞。", "warn", 2); return; }
    this.current = null;
    // 废弃直升机由主循环按 dt 平滑降回地面（暂停时自动冻结，杜绝定时器泄漏）
    this.settlingHelis.add(v);
    const p = this.g.player;
    p.pos.set(v.pos.x + Math.cos(v.yaw) * 3.2, v.pos.y - 1.2, v.pos.z - Math.sin(v.yaw) * 3.2);
    p.vy = -3.5;
    this.parachuteActive = true;
    if (!this.chuteMesh) {
      const ch = new THREE.Group();
      const canopy = new THREE.Mesh(
        new THREE.SphereGeometry(2.6, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
        new THREE.MeshStandardMaterial({ color: 0xff5a2c, roughness: 0.55, side: THREE.DoubleSide })
      );
      canopy.scale.set(1.25, 0.72, 0.85); canopy.position.y = 3.5; ch.add(canopy);
      const lineMat = new THREE.MeshBasicMaterial({ color: 0xe6ecf2 });
      for (const sx of [-1.4, 1.4]) for (const sz of [-0.6, 0.6]) {
        const line = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.7, 4), lineMat);
        line.position.set(sx * 0.55, 2.3, sz * 0.55);
        line.rotation.z = sx * 0.24; line.rotation.x = -sz * 0.14;
        ch.add(line);
      }
      this.chuteMesh = ch;
      this.g.scene.add(ch);
    }
    this.chuteMesh.visible = true;
    store.toast("已跳伞开伞！W/A/S/D 控制滑翔方向，稳稳降落。", "good", 4);
  }

  stopParachute() {
    this.parachuteActive = false;
    if (this.chuteMesh) this.chuteMesh.visible = false;
  }

  updateParachute(dt: number): boolean {
    if (!this.parachuteActive) return false;
    const p = this.g.player, i = this.g.input;
    const fwd = i.enabled ? i.axis("KeyS", "KeyW") : 0, strafe = i.enabled ? i.axis("KeyA", "KeyD") : 0;
    p.yaw = p.camYaw;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const spd = 9.5 + fwd * 4.5;
    const b = this.g.world.city.meta.bounds;
    p.pos.x = Math.max(b.minX + 60, Math.min(b.maxX - 60, p.pos.x + (fx * spd - fz * strafe * 5.0) * dt));
    p.pos.z = Math.max(b.minZ + 60, Math.min(b.maxZ - 60, p.pos.z + (fz * spd + fx * strafe * 5.0) * dt));
    p.pos.y -= (4.6 - fwd * 0.8) * dt;
    p.moving = spd;
    const gy = Math.max(this.g.groundAt(p.pos.x, p.pos.z, p.pos.y), env.uSea.value - 0.5);
    if (this.chuteMesh) {
      this.chuteMesh.position.set(p.pos.x, p.pos.y, p.pos.z);
      this.chuteMesh.rotation.set(fwd * 0.14, p.yaw, -strafe * 0.22, "YXZ");
    }
    if (p.pos.y <= gy + 0.15) {
      p.pos.y = gy; p.vy = 0;
      this.stopParachute();
      store.toast("跳伞安全着陆！", "good", 3);
    }
    return true;
  }

  playHorn() {
    if (this.hornCd > 0) return;
    this.hornCd = 0.45;
    this.g.sys.traffic?.honkAt?.(this.g.player.pos);
    this.g.sys.crowd?.panicAt?.(this.g.player.pos, 18);
    try {
      const vol = this.g.sys.audio?.volume ?? 0.5;
      if (vol <= 0.005) return;
      const ctx: AudioContext | null = this.g.sys.audio?.ctx ?? null;
      if (!ctx) return;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      for (const freq of [392, 494]) {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "sawtooth"; osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.09 * vol, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.36);
      }
    } catch { /* ignore headless audio */ }
  }

  sync(v: Vehicle) {
    const heave = v.mode === "car" && !v.isAir && !v.isSea ? Math.max(-0.22, Math.min(0.14, v.suspHeave)) : 0;
    v.mesh.position.set(v.pos.x, v.pos.y + heave, v.pos.z);
    v.mesh.rotation.set(-v.pitch + v.suspPitch, v.yaw, v.suspRoll, "YXZ");
    v.refreshParts();
    if (v.brakeLightMats.length) {
      const hex = v.braking ? 0xff2626 : (v.kind === "sports" ? 0x8a1018 : 0x5c0c0c);
      for (let i = 0; i < v.brakeLightMats.length; i++) v.brakeLightMats[i].color.setHex(hex);
    }
    // 车轮滚动 + 速度感应前轮转向 + 主动空气动力尾翼 + 氮气尾焰显示
    const wheelSteer = v.steer * (0.48 / (1 + Math.abs(v.speed) * 0.016));
    for (let i = 0; i < v.wheels.length; i++) v.wheels[i].rotation.x = v.wheelSpin;
    for (let i = 0; i < v.steers.length; i++) v.steers[i].rotation.y = wheelSteer;
    if (v.activeWing) {
      const absSpd = Math.abs(v.speed);
      const targetWing = v.braking && absSpd > 8 ? 0.36
        : v.boosting ? -0.05
        : absSpd > 24 ? 0.14
        : 0.02;
      v.wingPitch += (targetWing - v.wingPitch) * 0.16;
      v.activeWing.rotation.x = v.wingPitch;
    }
    if (v.flames) {
      v.flames.visible = v.boosting;
      if (v.boosting) {
        const pulse = 0.82 + Math.sin(env.uTime.value * 45) * 0.25;
        v.flames.scale.set(1, 1, pulse);
        v.flames.position.z = -2.47 * (1 - pulse);
      }
    }
  }

  launchStunt(v: Vehicle, launchVy: number, rampId: string | null = null) {
    if (v.airborne || v.mode !== "car" || v.isAir || v.isSea) return;
    v.airborne = true;
    v.vy = launchVy;
    v.airTime = 0;
    v.airPeakY = v.pos.y;
    v.airStartX = v.pos.x;
    v.airStartY = v.pos.y;
    v.airStartZ = v.pos.z;
    v.airDist = 0;
    v.airRampId = rampId;
    v.rampCooldown = 1.4;
    v.drifting = false;
    v.latSpeed *= 0.35;
    this.g.sys.audio?.playSfx?.("jump");
  }

  drive(dt: number, auto?: { throttle: number; steer: number } | null) {
    const v = this.current!, g = this.g, i = g.input, S = v.spec;
    if (this.hornCd > 0) this.hornCd -= dt;
    if (v.rampCooldown > 0) v.rampCooldown -= dt;
    if (i.enabled && i.hit("KeyH") && v.mode === "car" && !v.isAir) this.playHorn();
    if (v.isAir) { this.driveHeli(dt, v); return; }
    if (v.isSea) { this.driveBoat(dt, v); return; }

    let th = i.enabled ? i.axis("KeyS", "KeyW") : 0, st = i.enabled ? i.axis("KeyD", "KeyA") : 0;
    const handbrake = i.enabled && i.down("Space") && v.mode === "car";
    if (!th && !st && auto) { th = auto.throttle; st = auto.steer; }
    if (v.airborne) {
      v.drifting = false;
      v.boosting = false;
      v.vy -= 18.5 * dt;
      v.steer += (st - v.steer) * Math.min(1, dt * 4.5);
      v.yaw += v.steer * 0.42 * dt;
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      const rx = fz, rz = -fx;
      const dx = (fx * v.speed + rx * v.latSpeed * 0.38) * dt;
      const dz = (fz * v.speed + rz * v.latSpeed * 0.38) * dt;
      const subN = Math.min(3, Math.max(1, Math.ceil(Math.hypot(dx, dz) / 1.5)));
      const subDt = dt / subN;
      let px = v.pos.x, py = v.pos.y, pz = v.pos.z;
      let landed = false;
      let landY = py;
      const sea = env.uSea.value;
      for (let s = 0; s < subN; s++) {
        const nx = px + dx / subN;
        const nz = pz + dz / subN;
        const ny = py + v.vy * subDt;
        const q = { x: nx, z: nz };
        if (g.world.collide(q, S.width * 0.62) && !g.world.inPassage(nx, nz)) {
          px = q.x; pz = q.z; v.speed *= 0.72;
        } else {
          px = nx; pz = nz;
        }
        const gy = g.groundAt(px, pz, py + 1.8);
        if (ny <= Math.max(gy, sea - 0.15) && v.vy <= 0) {
          py = ny; landY = gy; landed = true; break;
        }
        py = ny;
      }
      const step = Math.hypot(px - v.pos.x, pz - v.pos.z);
      v.odo += step;
      v.wheelSpin += (step / v.wheelRadius) * (v.speed >= 0 ? 1 : -1);
      v.pos.set(px, py, pz);
      v.airTime += dt;
      v.airPeakY = Math.max(v.airPeakY, v.pos.y);
      v.airDist = Math.hypot(v.pos.x - v.airStartX, v.pos.z - v.airStartZ);
      const airPitch = Math.max(-0.44, Math.min(0.44, Math.atan2(v.vy, Math.max(12, Math.abs(v.speed))) + th * 0.12));
      v.pitch += (airPitch - v.pitch) * Math.min(1, dt * 6.5);
      v.suspHeave += (0.06 - v.suspHeave) * Math.min(1, dt * 6);
      v.suspHeaveVel = 0;
      v.suspPitch *= Math.max(0, 1 - dt * 5);
      v.suspRoll += (-v.steer * 0.11 - v.suspRoll) * Math.min(1, dt * 5);
      if (landed) {
        const impactVy = Math.abs(v.vy);
        const dist = v.airDist;
        const airT = v.airTime;
        const rampId = v.airRampId;
        v.airborne = false;
        v.vy = 0;
        v.airRampId = null;
        if (landY < sea - 0.2) {
          const onRoad = this.recoverAirborneCar(v, true);
          store.toast(onRoad ? "飞跃落入海域！车辆已回到附近路面。" : "附近没有可行驶道路，车辆已返回起跳点。", "warn", 3.5);
        } else {
          v.pos.y = landY;
          v.suspHeaveVel -= Math.min(5.2, impactVy * 0.34);
          v.suspPitchVel += Math.min(2.1, impactVy * 0.14);
          if (impactVy > 4.5) this.vfx.emitLandingBurst(v.pos.x, landY, v.pos.z, impactVy);
          if (dist >= 18) {
            const handled = g.sys.gta?.onStuntLanding?.(rampId, dist, airT, v);
            if (!handled) {
              const tier = dist >= 65 ? "金牌飞跃" : dist >= 42 ? "银牌飞跃" : "铜牌飞跃";
              const bonus = dist >= 65 ? 480 : dist >= 42 ? 260 : 120;
              v.nitro = Math.min(1, v.nitro + 0.5);
              g.addMoney(bonus, `🚀 ${tier} ${Math.round(dist)} m`);
              g.sys.audio?.playSfx?.("stunt");
            }
          }
        }
        v.airDist = 0; v.airTime = 0;
      }
      this.sync(v);
      g.player.pos.copy(v.pos); g.player.yaw = v.yaw;
      return;
    }
    const eb = v.kind === "ebike";
    const shiftHeld = i.enabled && (i.down("ShiftLeft") || i.down("ShiftRight"));
    const canNitro = v.mode === "car" && !v.isAir && !v.isSea;
    v.boosting = canNitro && shiftHeld && th > 0.1 && v.nitro > 0.02;
    if (v.boosting) {
      v.nitro = Math.max(0, v.nitro - dt * 0.28);
    } else if (canNitro) {
      const recharge = v.drifting ? 0.20 : 0.045;
      v.nitro = Math.min(1, v.nitro + dt * recharge);
    }
    let vmax = S.maxSpeed * (v.boosting ? 1.28 : shiftHeld ? 1.12 : 0.96);
    if (eb && v.battery <= 0) vmax = 3.2; // 没电只能推行/脚蹬
    v.roadCheck -= dt;
    if (v.blockedCooldown > 0) v.blockedCooldown -= dt;
    if (v.roadCheck <= 0) {
      v.roadCheck = 0.3;
      const rs = g.world.roadStateAt(v.pos.x, v.pos.z, v.pos.y, v.mode);
      v.onRoad = rs.onRoad;
      v.blocked = "";
      const gtaFree = !!g.sys.gta?.gtaMode;
      if (!gtaFree && !rs.allowedHit && rs.blockedWay >= 0 && v.mode === "car" && g.world.wayClass[rs.blockedWay] === 7) {
        v.blocked = "步行街限速通行";
      }
      if (g.world.districtAt(v.pos.x, v.pos.z) === "gulangyu") v.blocked = v.mode === "car" ? "鼓浪屿禁止机动车" : "鼓浪屿全岛步行，禁止骑行";
      if (!rs.allowedHit && rs.anyHit && v.onRoad && v.mode === "bike" && (g.world.wayFlags[rs.anyHit.way] & F.steps)) v.blocked = "台阶路段请下车推行";
      if (v.blocked && v.blockedCooldown <= 0) { v.blockedCooldown = 2.6; store.toast(v.blocked, "warn", 2.4); }
    }
    const lc = g.world.landcoverAt(v.pos.x, v.pos.z);
    // 城市建成区/小巷/广场保持高速通过，仅在真实草地/林地/沙滩上施加轻度越野阻力
    const isUrbanPaved = lc === 1 || lc === 2 || lc === 9 || lc === 10 || lc === 11 || lc === 14 || lc === 16 || lc === 17 || lc === 21;
    const isSand = lc === 6 || lc === 20;
    const offroadBonus = v.kind === "suv" ? (isUrbanPaved ? 0.97 : 0.92) : v.mode === "car" ? (isUrbanPaved ? 0.92 : 0.76) : (isUrbanPaved ? 0.92 : 0.80);
    if (!v.onRoad) vmax *= offroadBonus;
    if (v.blocked) vmax = g.world.districtAt(v.pos.x, v.pos.z) === "gulangyu" ? Math.min(vmax, 1.5) : Math.min(vmax, S.maxSpeed * 0.68);
    vmax *= 1 - g.weather.cur.rain * (v.kind === "suv" ? 0.10 : 0.16);
    const prevSpeed = v.speed;
    const wet = g.weather.cur.wet;
    const accelMul = v.boosting ? 1.85 : 1.0;
    const ratio = Math.min(1, Math.max(0, v.speed / Math.max(1, vmax)));
    // 低扭起步更跟脚，高速渐进衰减；坡道施加自然重力分量
    const torqueCurve = (1.16 - 0.30 * ratio) * (1 - ratio * ratio);
    if (th > 0) {
      v.speed += S.accel * accelMul * th * dt * (v.speed < 0 ? 2.4 : torqueCurve);
    } else if (th < 0) {
      const brakeGrip = 1 - wet * 0.16;
      v.speed -= (v.speed > 0.5 ? S.brake * brakeGrip : S.accel * 0.65) * dt;
    } else {
      const coastDrag = (v.onRoad || isUrbanPaved ? 0.65 : 1.45) + Math.abs(v.speed) * 0.048;
      v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), coastDrag * dt);
    }
    if (Math.abs(v.speed) > 0.4 && Math.abs(v.pitch) > 0.015) {
      v.speed -= Math.sin(v.pitch) * (v.mode === "bike" ? 4.2 : 5.5) * dt;
    }
    if (handbrake) v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), S.brake * 0.62 * dt);
    v.speed = Math.max(-S.maxSpeed * 0.26, Math.min(v.speed, Math.max(vmax, v.speed - S.brake * dt)));
    v.braking = (th < -0.1 && v.speed > 0.5) || handbrake;

    // 速度感应转向 + 自动回正（松开方向键回正更快，高速转向更稳重）
    const steerInRate = v.kind === "sports" ? 9.5 : v.mode === "bike" ? 10.5 : 7.4;
    const steerRate = Math.abs(st) < 0.05 ? steerInRate * 1.45 : steerInRate;
    v.steer += (st - v.steer) * Math.min(1, dt * steerRate);

    const absSpd = Math.abs(v.speed);
    const surfGrip = v.onRoad ? (1.0 - wet * 0.24) : isUrbanPaved ? (0.92 - wet * 0.20) : isSand ? 0.58 : 0.72;
    const spdSteerScale = 1 / (1 + absSpd * (v.kind === "sports" ? 0.025 : v.mode === "bike" ? 0.045 : 0.032));
    // 反打方向稳定辅助：漂移时顺着侧滑方向反打可稳住车身拉出顺滑漂移弧，避免失控打转
    const counterSteering = v.mode === "car" && Math.abs(v.latSpeed) > 1.8 && st * v.latSpeed > 0;
    const driftYawBoost = handbrake ? 2.45 : v.drifting ? (counterSteering ? 1.35 : 2.05) : 1.92;
    const yawRate = v.steer * S.steer * Math.max(-1, Math.min(1, v.speed / 4.8)) * spdSteerScale * driftYawBoost * (0.72 + 0.28 * surfGrip);
    v.yaw += yawRate * dt;

    const suspDt = Math.min(dt, 0.04);
    if (v.mode === "car") {
      const cornerLoad = Math.abs(yawRate) * absSpd;
      const slipBreak = handbrake && absSpd > 7.5
        ? 1.0
        : Math.max(0, (cornerLoad - 9.5 * surfGrip) / 9.5);
      const maxSlipSpeed = absSpd * (handbrake ? 0.44 : 0.28 + (1 - surfGrip) * 0.18);
      let targetLat = 0;
      if (handbrake && absSpd > 7.5) {
        const driftDir = Math.abs(v.steer) > 0.08 ? -Math.sign(v.steer) : Math.sign(v.latSpeed || 0);
        targetLat = driftDir * Math.min(maxSlipSpeed, absSpd * (0.30 + 0.14 * Math.abs(v.steer)));
      } else if (counterSteering && absSpd > 9) {
        // 反打稳态漂移：保持可控侧滑角并随油门衰减或延续
        const holdFactor = th > 0.2 ? 0.88 : 0.72;
        targetLat = v.latSpeed * holdFactor;
      } else if (slipBreak > 0.05 && absSpd > 10) {
        targetLat = -Math.sign(yawRate) * Math.min(maxSlipSpeed, cornerLoad * (1.12 - surfGrip) * 0.42);
      }
      const latBlend = handbrake ? 4.8 : counterSteering ? 3.2 : (6.5 + surfGrip * 4.5);
      v.latSpeed += (targetLat - v.latSpeed) * Math.min(1, dt * latBlend);
      if (absSpd < 2.0) v.latSpeed *= Math.max(0, 1 - dt * 10);
      v.slipAngle = Math.atan2(v.latSpeed, Math.max(2.5, absSpd));
      v.drifting = Math.abs(v.latSpeed) > 2.1 && absSpd > 8.5;

      // 二阶弹簧阻尼悬架（纵倾 / 侧倾 / 垂向起伏 + 越野颠簸激励）
      const sp = v.suspParams();
      const accelG = (v.speed - prevSpeed) / Math.max(dt, 0.005);
      const targetPitch = Math.max(-0.085, Math.min(0.085, -accelG * sp.pGain));
      const targetRoll = Math.max(-0.105, Math.min(0.105, (yawRate * Math.min(absSpd, 38) - v.latSpeed * 0.35) * sp.rGain));
      let targetHeave = 0;
      if (!v.onRoad && !isUrbanPaved && absSpd > 3) {
        v.bumpPhase += absSpd * dt * 1.65;
        targetHeave = Math.sin(v.bumpPhase) * Math.cos(v.bumpPhase * 0.43) * Math.min(0.045, absSpd * 0.0022);
      }
      v.suspHeaveVel += ((targetHeave - v.suspHeave) * sp.kH - v.suspHeaveVel * sp.cH) * suspDt;
      v.suspHeave = Math.max(-0.22, Math.min(0.14, v.suspHeave + v.suspHeaveVel * suspDt));
      v.suspPitchVel += ((targetPitch - v.suspPitch) * sp.kP - v.suspPitchVel * sp.cP) * suspDt;
      v.suspPitch = Math.max(-0.14, Math.min(0.14, v.suspPitch + v.suspPitchVel * suspDt));
      v.suspRollVel += ((targetRoll - v.suspRoll) * sp.kR - v.suspRollVel * sp.cR) * suspDt;
      v.suspRoll = Math.max(-0.15, Math.min(0.15, v.suspRoll + v.suspRollVel * suspDt));
    } else {
      // 自行车 / 电动车：顺滑压弯倾角与刹车点头
      v.latSpeed = 0; v.drifting = false; v.slipAngle = 0; v.suspHeave = 0; v.suspHeaveVel = 0;
      const targetRoll = -v.steer * Math.min(1, absSpd / 6.5) * 0.36;
      const accelG = (v.speed - prevSpeed) / Math.max(dt, 0.005);
      const targetPitch = Math.max(-0.06, Math.min(0.06, -accelG * 0.003));
      v.suspRoll += (targetRoll - v.suspRoll) * Math.min(1, dt * 9);
      v.suspPitch += (targetPitch - v.suspPitch) * Math.min(1, dt * 8);
    }

    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = fz, rz = -fx;
    const totalDx = (fx * v.speed + rx * v.latSpeed) * dt;
    const totalDz = (fz * v.speed + rz * v.latSpeed) * dt;
    const subSteps = Math.min(3, Math.max(1, Math.ceil(Math.hypot(totalDx, totalDz) / 1.35)));
    let curX = v.pos.x, curY = v.pos.y, curZ = v.pos.z;
    let moved = 0;
    let hitRamp = false;
    let launched = false;
    const sea = env.uSea.value;

    for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
      const nx = curX + totalDx / subSteps;
      const nz = curZ + totalDz / subSteps;
      const p = { x: nx, z: nz };
      const q = { x: nx, z: nz };
      if (g.world.collide(q, S.width * 0.62) && !g.world.inPassage(nx, nz)) {
        // 建筑碰撞：按法线分解速度实现切向平滑擦墙，避免卡死或穿模
        const pushX = q.x - nx, pushZ = q.z - nz;
        const pushL = Math.hypot(pushX, pushZ);
        p.x = q.x; p.z = q.z;
        if (pushL > 1e-4) {
          const nrmX = pushX / pushL, nrmZ = pushZ / pushL;
          const vxW = fx * v.speed + rx * v.latSpeed;
          const vzW = fz * v.speed + rz * v.latSpeed;
          const vn = vxW * nrmX + vzW * nrmZ;
          if (vn < 0) {
            const impact = Math.abs(vn);
            const damp = Math.max(0.25, 1 - impact * 0.045);
            v.speed *= damp;
            v.latSpeed *= 0.45;
            if (v.mode === "car" && impact > 4) {
              v.suspPitchVel += Math.min(1.6, impact * 0.08);
            }
          }
        } else {
          v.speed *= 1 - Math.min(0.6, dt * 5);
        }
      }
      // 高架桥 / 空中自行车道 护栏防坠落碰撞：贴护栏平滑切向滑行并温和引导车头回正，杜绝冲出桥面或穿模
      const rail = g.world.constrainDeck(curX, curZ, p, curY, S.width * 0.48, v.mode);
      if (rail.hit) {
        v.speed *= 1 - Math.min(0.35, (dt / subSteps) * 3.0);
        v.latSpeed *= 0.6;
        if (rail.tx || rail.tz) {
          const cfX = Math.sin(v.yaw), cfZ = Math.cos(v.yaw);
          const sign = cfX * rail.tx + cfZ * rail.tz >= 0 ? 1 : -1;
          const targetYaw = Math.atan2(rail.tx * sign, rail.tz * sign);
          let dy = targetYaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          v.yaw += dy * Math.min(1, (dt / subSteps) * 5.0);
        }
      }
      const rampHit = canNitro && v.rampCooldown <= 0 ? g.sys.gta?.sampleStuntRamp?.(p.x, p.z, curY, v.yaw, v.speed) : null;
      if (rampHit) hitRamp = true;
      const gyBase = g.groundAt(p.x, p.z, curY);
      const gy = rampHit ? Math.max(gyBase, rampHit.y) : gyBase;
      const dh = gy - curY;

      if (gy < sea - 0.35) {
        v.speed = -Math.sign(v.speed || 1) * Math.min(3.5, Math.abs(v.speed) * 0.25);
        v.latSpeed = 0;
        store.toast("前方是水域，无法驶入。", "warn", 2);
        break;
      }
      if (!rampHit && dh > 2.6) {
        // 陡壁阻挡：柔和减速停住，避免生硬反弹卡顿
        v.speed *= 0.25;
        v.latSpeed *= 0.25;
        break;
      }
      if (!rampHit && !rail.hit && -dh > 2.4) {
        if (canNitro && Math.abs(v.speed) > 16 && gy >= sea + 0.2) {
          curX = p.x; curZ = p.z;
          v.pos.set(curX, curY, curZ);
          this.launchStunt(v, Math.max(2.6, Math.min(9, Math.abs(v.speed) * 0.16)), null);
          launched = true;
          break;
        } else if (-dh > 3.8) {
          v.speed *= 0.25;
          v.latSpeed *= 0.25;
          break;
        }
      }
      const stepD = Math.hypot(p.x - curX, p.z - curZ);
      moved += stepD;
      if (v.mode === "car" && !rampHit && Math.abs(dh) > 0.16 && stepD > 0.05) {
        // 路缘石/桥面伸缩缝微冲击激励悬架
        v.suspHeaveVel -= Math.max(-2.2, Math.min(2.2, dh * 2.4));
      }
      const targetSlope = Math.atan2(gy - curY, Math.max(stepD, 0.08)) * Math.sign(v.speed || 1);
      v.pitch += (Math.max(-0.48, Math.min(0.48, targetSlope)) - v.pitch) * Math.min(1, (dt / subSteps) * (rampHit ? 12 : 7));
      curX = p.x; curY = gy; curZ = p.z;
      if (rampHit?.launch) {
        v.pos.set(curX, curY, curZ);
        this.launchStunt(v, rampHit.launchVy, rampHit.rampId);
        launched = true;
        break;
      }
    }

    if (!launched) {
      v.pos.set(curX, curY, curZ);
    }
    if (moved > 0) {
      v.odo += moved;
      if (eb && v.battery > 0) v.battery = Math.max(0, v.battery - moved / ((S as any).batteryKm * 1000));
      v.wheelSpin += (moved / v.wheelRadius) * (v.speed >= 0 ? 1 : -1);
    }

    // 漂移连击赏金 + 险象超车奖励 + 物理同步粒子与路面胎痕（白烟 / 胎痕 / 氮气 / 雨雾 / 沙尘）
    if (canNitro) {
      if (v.drifting) {
        v.driftTime += dt;
        v.driftHold = 1.25;
        v.driftMult = Math.min(5, 1 + Math.floor(v.driftTime / 1.35));
        const deltaPts = Math.abs(v.latSpeed) * Math.abs(v.speed) * dt * 1.15 * v.driftMult;
        v.driftScore += deltaPts;
        g.sys.gta?.onDriftPoints?.(deltaPts, v.driftScore, v.driftMult, v);
      } else if (v.driftHold > 0) {
        v.driftHold -= dt;
        if (v.driftHold <= 0) {
          if (v.driftScore >= 240) {
            const bonus = Math.min(380, Math.round(v.driftScore * 0.045));
            g.addMoney(bonus, `漂移连击 ${Math.round(v.driftScore)} pts (×${v.driftMult})`);
            v.nitro = Math.min(1, v.nitro + 0.25);
          }
          v.driftScore = 0; v.driftMult = 1; v.driftTime = 0;
        }
      }
      if (this.nearMissCd > 0) this.nearMissCd -= dt;
      if (absSpd > 21 && this.nearMissCd <= 0) {
        const nearCar = g.sys.traffic?.nearestCar?.(v.pos, 4.7);
        if (nearCar) {
          this.nearMissCd = 2.6;
          v.nitro = Math.min(1, v.nitro + 0.18);
          g.addMoney(15, "⚡ 险象超车 +18% 氮气");
        }
      }
      this.vfxTimer -= dt;
      if (this.vfxTimer <= 0 && !v.airborne) {
        this.vfxTimer = 0.032;
        const trackH = v.trackHalf;
        if (v.drifting) {
          const driftInt = Math.min(1.5, Math.abs(v.latSpeed) / 7.5);
          this.vfx.emitDriftSmoke(v.pos.x, v.pos.y, v.pos.z, v.yaw, absSpd, driftInt, trackH);
        } else if (!v.onRoad && !isUrbanPaved && absSpd > 7.5) {
          this.vfx.emitOffroadDust(v.pos.x, v.pos.y, v.pos.z, v.yaw, absSpd, isSand, trackH);
        }
        if (wet > 0.22 && absSpd > 14 && (v.onRoad || isUrbanPaved)) {
          this.vfx.emitWetSpray(v.pos.x, v.pos.y, v.pos.z, v.yaw, absSpd, wet, trackH);
        }
        if (v.boosting) this.vfx.emitNitro(v.pos.x, v.pos.y, v.pos.z, v.yaw, absSpd);
      }
      this.skidTimer -= dt;
      const hardBrake = v.braking && absSpd > 11 && !hitRamp;
      if (this.skidTimer <= 0 && !v.airborne && (v.drifting || hardBrake) && (v.onRoad || isUrbanPaved)) {
        this.skidTimer = 0.038;
        const travelYaw = Math.atan2(fx * v.speed + rx * v.latSpeed, fz * v.speed + rz * v.latSpeed);
        const intensity = v.drifting ? Math.min(1.4, Math.abs(v.latSpeed) / 6.5) : 0.75;
        this.vfx.emitSkidMark(v.pos.x, v.pos.y, v.pos.z, v.yaw, travelYaw, intensity, wet > 0.35, v.trackHalf, v.spec.length * 0.30);
      }
      g.sys.gta?.checkSpeedTraps?.(v, dt);
    }
    this.sync(v);
    g.player.pos.copy(v.pos); g.player.yaw = v.yaw;
  }

  private driveBoat(dt: number, v: Vehicle) {
    const g = this.g, i = g.input, S = v.spec;
    const th = i.enabled ? i.axis("KeyS", "KeyW") : 0, st = i.enabled ? i.axis("KeyD", "KeyA") : 0;
    const shiftHeld = i.enabled && (i.down("ShiftLeft") || i.down("ShiftRight"));
    v.boosting = shiftHeld && th > 0.1 && v.nitro > 0.02;
    if (v.boosting) v.nitro = Math.max(0, v.nitro - dt * 0.25);
    else v.nitro = Math.min(1, v.nitro + dt * 0.08);
    const vmax = S.maxSpeed * (v.boosting ? 1.28 : 0.95);
    if (th > 0) v.speed += S.accel * (v.boosting ? 1.7 : 1.0) * th * dt * (1 - Math.max(0, v.speed / vmax) ** 2);
    else if (th < 0) v.speed -= (v.speed > 0.5 ? S.brake : S.accel * 0.5) * dt;
    else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (1.35 + Math.abs(v.speed) * 0.085) * dt);
    v.speed = Math.max(-8, Math.min(vmax, v.speed));
    v.steer += (st - v.steer) * Math.min(1, dt * 4.8);
    const yawRate = v.steer * S.steer * Math.max(-0.85, Math.min(1, (Math.abs(v.speed) + 2.4) / 10)) * Math.sign(v.speed || 1);
    v.yaw += yawRate * dt;
    // 快艇急转水动侧滑与龙骨阻尼
    const targetBoatLat = -yawRate * v.speed * 0.16;
    v.latSpeed += (targetBoatLat - v.latSpeed) * Math.min(1, dt * 4.2);
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = fz, rz = -fx;
    const nx = v.pos.x + (fx * v.speed + rx * v.latSpeed) * dt;
    const nz = v.pos.z + (fz * v.speed + rz * v.latSpeed) * dt;
    const b = g.world.city.meta.bounds;
    if (nx < b.minX + 80 || nx > b.maxX - 80 || nz < b.minZ + 80 || nz > b.maxZ - 80) {
      v.speed = -v.speed * 0.25;
      v.latSpeed = 0;
      store.toast("已接近厦门海域边界，请掉头返航。", "warn", 2);
      this.sync(v);
      g.player.pos.copy(v.pos); g.player.yaw = v.yaw;
      return;
    }
    const bed = g.world.heightAt(nx, nz);
    const sea = env.uSea.value;
    if (bed > sea + 0.15) {
      v.speed = -Math.sign(v.speed || 1) * Math.min(3, Math.abs(v.speed) * 0.22);
      v.latSpeed = 0;
      store.toast("前方是浅滩/岸堤，请转向深水航行或按 E 离艇登岸。", "warn", 2);
    } else {
      v.odo += Math.hypot(nx - v.pos.x, nz - v.pos.z);
      const t = env.uTime.value;
      const amp = 0.08 + env.uWave.value * 0.14;
      const wave = (Math.sin(t * 2.2 + nx * 0.08 + nz * 0.05) + 0.45 * Math.cos(t * 1.5 - nz * 0.09)) * amp;
      v.pos.set(nx, sea + wave, nz);
    }
    v.pitch = 0;
    const targetPitch = -Math.min(0.15, Math.max(0, v.speed / vmax) * 0.13) + Math.cos(env.uTime.value * 2.0 + v.pos.x * 0.06) * (0.02 + env.uWave.value * 0.025);
    const targetRoll = -v.steer * Math.min(1, Math.abs(v.speed) / 13) * 0.28;
    v.suspPitch += (targetPitch - v.suspPitch) * Math.min(1, dt * 6);
    v.suspRoll += (targetRoll - v.suspRoll) * Math.min(1, dt * 5.5);
    this.vfxTimer -= dt;
    if (this.vfxTimer <= 0 && Math.abs(v.speed) > 5.5) {
      this.vfxTimer = 0.038;
      this.vfx.emitBoatWake(v.pos.x, v.pos.y, v.pos.z, v.yaw, Math.abs(v.speed) + Math.abs(v.latSpeed) * 0.6);
    }
    this.sync(v);
    g.player.pos.copy(v.pos); g.player.yaw = v.yaw;
  }

  private driveHeli(dt: number, v: Vehicle) {
    const g = this.g, i = g.input, S = v.spec;
    if (i.enabled && i.hit("KeyF")) { this.bailoutParachute(); return; }
    const pitchIn = i.enabled ? i.axis("KeyS", "KeyW") : 0, yawIn = i.enabled ? i.axis("KeyD", "KeyA") : 0, strafeIn = i.enabled ? i.axis("ArrowRight", "ArrowLeft") : 0;
    const up = i.enabled && i.down("Space") ? 1 : 0, down = i.enabled && (i.down("KeyC") || i.down("KeyQ")) ? 1 : 0;
    const coll = up - down;
    v.rotorSpeed = Math.min(1, v.rotorSpeed + dt * 1.8);
    const authority = Math.min(1, v.rotorSpeed * 1.35);
    v.refreshParts();
    if (v.mainRotor) v.mainRotor.rotation.y += dt * 26 * v.rotorSpeed;
    if (v.tailRotor) v.tailRotor.rotation.x += dt * 38 * v.rotorSpeed;
    if (v.rotorDisc) (v.rotorDisc.material as THREE.MeshBasicMaterial).opacity = 0.04 + v.rotorSpeed * 0.16;

    v.yaw += yawIn * S.steer * authority * dt;
    const boost = i.enabled && (i.down("ShiftLeft") || i.down("ShiftRight"));
    const targetSpd = pitchIn * S.maxSpeed * (boost ? 1.25 : 0.85) * authority;
    const targetLat = strafeIn * 18 * authority;
    const targetVy = coll * (boost ? 28 : 16) * authority;
    v.speed += (targetSpd - v.speed) * Math.min(1, dt * 2.4);
    v.latSpeed += (targetLat - v.latSpeed) * Math.min(1, dt * 2.8);
    v.vy += (targetVy - v.vy) * Math.min(1, dt * 3.2);

    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = fz, rz = -fx;
    const b = g.world.city.meta.bounds;
    let nx = Math.max(b.minX + 80, Math.min(b.maxX - 80, v.pos.x + (fx * v.speed + rx * v.latSpeed) * dt));
    let nz = Math.max(b.minZ + 80, Math.min(b.maxZ - 80, v.pos.z + (fz * v.speed + rz * v.latSpeed) * dt));
    const ny = Math.min(2600, v.pos.y + v.vy * dt);
    const floorY = Math.max(g.groundAt(nx, nz, ny), env.uSea.value + 0.5);
    const agl = ny - floorY;
    // 低空防建筑穿模保护
    if (agl < 32) {
      const q = { x: nx, z: nz };
      if (g.world.collide(q, S.width * 0.85)) {
        nx = q.x; nz = q.z;
        v.speed *= 0.6; v.latSpeed *= 0.6;
      }
    }
    v.pos.set(nx, ny, nz);
    this.vfxTimer -= dt;
    if (this.vfxTimer <= 0 && agl < 18 && v.rotorSpeed > 0.5) {
      this.vfxTimer = 0.045;
      this.vfx.emitHeliDownwash(v.pos.x, floorY, v.pos.z, Math.max(0.3, 1 - agl / 18));
    }
    if (v.pos.y <= floorY) {
      v.pos.y = floorY;
      if (v.vy < 0) v.vy = 0;
      v.speed *= Math.max(0, 1 - dt * 4);
      v.latSpeed *= Math.max(0, 1 - dt * 4);
    }
    v.pitch = 0;
    const hoverBob = agl > 2 ? Math.sin(env.uTime.value * 2.1) * 0.012 : 0;
    v.suspPitch += (pitchIn * 0.20 * authority + hoverBob - v.suspPitch) * Math.min(1, dt * 4.5);
    v.suspRoll += ((-yawIn * 0.16 - strafeIn * 0.22) * authority - v.suspRoll) * Math.min(1, dt * 4.5);
    this.sync(v);
    g.player.pos.copy(v.pos); g.player.yaw = v.yaw;
  }
}
