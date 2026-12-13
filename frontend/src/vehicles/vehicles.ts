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
}

export class Vehicles {
  list: Vehicle[] = []; current: Vehicle | null = null;
  parachuteActive = false;
  private chuteMesh: THREE.Group | null = null;
  private hornCd = 0;
  private vfx: VehicleVFX;
  private vfxTimer = 0;
  private nearMissCd = 0;
  boostFactor = 0;
  constructor(private g: Game) {
    this.vfx = new VehicleVFX(g.scene);
  }
  updateVfx(dt: number) {
    this.vfx.update(dt);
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
  remove(v: Vehicle) { this.g.scene.remove(v.mesh); this.list = this.list.filter((x) => x !== v); if (this.current === v) this.current = null; }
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
    this.current = v; this.g.player.pos.copy(v.pos); this.g.player.yaw = v.yaw;
    const tip = v.isAir
      ? "Space 爬升 · C/Q 下降 · W/S/A/D 飞行 · 空中按 F 跳伞 · 落地按 E 离机"
      : v.isSea
        ? "W/S 油门倒车 · A/D 掌舵 · Shift 冲刺 · E 离艇"
        : "W/S 油门刹车 · A/D 转向 · Space 手刹漂移 · H 喇叭 · E 下车 · G 辅助驾驶";
    store.toast(`已${v.mode === "bike" ? "骑上" : v.isAir ? "登机驾驶" : "驾驶"}${v.spec.name}（${tip}）`, "info", 5);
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
    v.speed = 0; v.latSpeed = 0; v.drifting = false; v.airborne = false; v.airDist = 0; v.airTime = 0; v.airRampId = null; this.current = null;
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
          if (h > sea + 0.25 && h < sea + 5) { lx = tx; lz = tz; ly = h + 0.1; found = true; break; }
        }
        if (found) break;
      }
      p.pos.set(lx, ly, lz); p.vy = 0;
      return;
    }
    p.pos.set(v.pos.x + Math.cos(v.yaw) * 1.8, v.pos.y + 0.1, v.pos.z - Math.sin(v.yaw) * 1.8); p.vy = 0;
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
    // 废弃直升机平滑降回地面停放，避免永久悬停半空
    const dropHeli = v;
    const settleHeli = () => {
      if (this.current === dropHeli || !this.list.includes(dropHeli)) return;
      const floorY = Math.max(this.g.groundAt(dropHeli.pos.x, dropHeli.pos.z, dropHeli.pos.y), env.uSea.value + 0.5);
      if (dropHeli.pos.y > floorY + 0.3) {
        dropHeli.pos.y = Math.max(floorY, dropHeli.pos.y - 1.2);
        dropHeli.speed *= 0.94;
        dropHeli.suspPitch *= 0.92;
        dropHeli.suspRoll *= 0.92;
        this.sync(dropHeli);
        setTimeout(settleHeli, 60);
      } else {
        dropHeli.pos.y = floorY;
        dropHeli.speed = 0; dropHeli.vy = 0;
        this.sync(dropHeli);
      }
    };
    setTimeout(settleHeli, 120);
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
    v.mesh.position.copy(v.pos);
    const roll = v.mode === "bike" ? -v.steer * Math.min(1, Math.abs(v.speed) / 6) * 0.35 : v.suspRoll;
    v.mesh.rotation.set(-v.pitch + v.suspPitch, v.yaw, roll, "YXZ");
    v.refreshParts();
    if (v.brakeLightMats.length) {
      const hex = v.braking ? 0xff2626 : (v.kind === "sports" ? 0x8a1018 : 0x5c0c0c);
      for (let i = 0; i < v.brakeLightMats.length; i++) v.brakeLightMats[i].color.setHex(hex);
    }
    // 车轮滚动 + 前轮转向 + 主动空气动力尾翼 + 氮气尾焰显示
    for (let i = 0; i < v.wheels.length; i++) v.wheels[i].rotation.x = v.wheelSpin;
    for (let i = 0; i < v.steers.length; i++) v.steers[i].rotation.y = v.steer * 0.42;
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
      v.yaw += v.steer * 0.45 * dt;
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      const rx = fz, rz = -fx;
      const nx = v.pos.x + (fx * v.speed + rx * v.latSpeed * 0.4) * dt;
      const nz = v.pos.z + (fz * v.speed + rz * v.latSpeed * 0.4) * dt;
      const ny = v.pos.y + v.vy * dt;
      const p = { x: nx, z: nz };
      const q = { x: nx, z: nz };
      if (g.world.collide(q, S.width * 0.62) && !g.world.inPassage(nx, nz)) {
        p.x = q.x; p.z = q.z; v.speed *= 0.65;
      }
      const step = Math.hypot(p.x - v.pos.x, p.z - v.pos.z);
      v.odo += step;
      v.wheelSpin += (step / (v.kind === "suv" ? 0.45 : 0.36)) * (v.speed >= 0 ? 1 : -1);
      v.pos.set(p.x, ny, p.z);
      v.airTime += dt;
      v.airPeakY = Math.max(v.airPeakY, v.pos.y);
      v.airDist = Math.hypot(v.pos.x - v.airStartX, v.pos.z - v.airStartZ);
      const airPitch = Math.max(-0.42, Math.min(0.42, Math.atan2(v.vy, Math.max(12, Math.abs(v.speed)))));
      v.pitch += (airPitch - v.pitch) * Math.min(1, dt * 7);
      v.suspPitch *= Math.max(0, 1 - dt * 5);
      v.suspRoll += (-v.steer * 0.08 - v.suspRoll) * Math.min(1, dt * 5);
      const gy = g.groundAt(p.x, p.z, v.pos.y + 1.8);
      const sea = env.uSea.value;
      if (v.pos.y <= Math.max(gy, sea - 0.15) && v.vy <= 0) {
        const dist = v.airDist;
        const airT = v.airTime;
        const rampId = v.airRampId;
        v.airborne = false;
        v.vy = 0;
        v.airRampId = null;
        if (gy < sea - 0.2) {
          const onRoad = this.recoverAirborneCar(v, true);
          store.toast(onRoad ? "飞跃落入海域！车辆已回到附近路面。" : "附近没有可行驶道路，车辆已返回起跳点。", "warn", 3.5);
        } else {
          v.pos.y = gy;
          v.suspPitch = 0.09;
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
    const offroadBonus = v.kind === "suv" ? (isUrbanPaved ? 0.96 : 0.90) : v.mode === "car" ? (isUrbanPaved ? 0.90 : 0.74) : (isUrbanPaved ? 0.90 : 0.78);
    if (!v.onRoad) vmax *= offroadBonus;
    if (v.blocked) vmax = g.world.districtAt(v.pos.x, v.pos.z) === "gulangyu" ? Math.min(vmax, 1.5) : Math.min(vmax, S.maxSpeed * 0.68);
    vmax *= 1 - g.weather.cur.rain * (v.kind === "suv" ? 0.10 : 0.16);
    const prevSpeed = v.speed;
    const accelMul = v.boosting ? 1.85 : 1.0;
    if (th > 0) v.speed += S.accel * accelMul * th * dt * (v.speed < 0 ? 2.5 : 1 - Math.max(0, v.speed / vmax) ** 2);
    else if (th < 0) v.speed -= (v.speed > 0.5 ? S.brake : S.accel * 0.65) * dt;
    else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (0.7 + Math.abs(v.speed) * 0.05) * dt);
    if (handbrake) v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), S.brake * 0.68 * dt);
    v.speed = Math.max(-S.maxSpeed * 0.25, Math.min(v.speed, Math.max(vmax, v.speed - S.brake * dt)));
    v.braking = (th < -0.1 && v.speed > 0.5) || handbrake;
    v.steer += (st - v.steer) * Math.min(1, dt * (v.kind === "sports" ? 8.5 : 6.5));
    const surfGrip = !v.onRoad ? (lc === 6 ? 0.62 : 0.72) : 1.0 - g.weather.cur.wet * 0.22;
    const driftGrip = handbrake ? 0.35 : surfGrip;
    const yawRate = v.steer * S.steer * Math.max(-1, Math.min(1, v.speed / 5)) * (1 / (1 + Math.abs(v.speed) * 0.03)) * (handbrake ? 2.55 : 1.95) * (0.7 + 0.3 * surfGrip);
    v.yaw += yawRate * dt;
    if (v.mode === "car") {
      const targetLat = handbrake && Math.abs(v.speed) > 8 ? -v.steer * Math.abs(v.speed) * 0.34 : -yawRate * v.speed * (1 - driftGrip) * 0.12;
      v.latSpeed += (targetLat - v.latSpeed) * Math.min(1, dt * (handbrake ? 5.5 : 8.5));
      v.drifting = Math.abs(v.latSpeed) > 2.2 && Math.abs(v.speed) > 9;
      const accelG = (v.speed - prevSpeed) / Math.max(dt, 0.005);
      const targetSuspPitch = Math.max(-0.075, Math.min(0.075, -accelG * 0.0038));
      const targetSuspRoll = Math.max(-0.095, Math.min(0.095, yawRate * Math.min(Math.abs(v.speed), 36) * 0.0022 * (v.kind === "suv" ? 1.35 : v.kind === "sports" ? 0.65 : 1.0)));
      v.suspPitch += (targetSuspPitch - v.suspPitch) * Math.min(1, dt * 8);
      v.suspRoll += (targetSuspRoll - v.suspRoll) * Math.min(1, dt * 8);
    } else {
      v.latSpeed = 0; v.drifting = false; v.suspPitch = 0; v.suspRoll = 0;
    }
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = fz, rz = -fx;
    const nx = v.pos.x + (fx * v.speed + rx * v.latSpeed) * dt;
    const nz = v.pos.z + (fz * v.speed + rz * v.latSpeed) * dt;
    const p = { x: nx, z: nz };
    const q = { x: nx, z: nz }; if (g.world.collide(q, S.width * 0.62) && !g.world.inPassage(nx, nz)) { p.x = q.x; p.z = q.z; v.speed *= 1 - Math.min(1, dt * 6); }
    // 高架桥 / 空中自行车道 护栏防坠落碰撞：贴护栏平滑切向滑行并温和引导车头回正，杜绝冲出桥面或穿模
    const rail = g.world.constrainDeck(v.pos.x, v.pos.z, p, v.pos.y, S.width * 0.48, v.mode);
    if (rail.hit) {
      v.speed *= 1 - Math.min(0.45, dt * 3.5);
      if (rail.tx || rail.tz) {
        const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
        const sign = fx * rail.tx + fz * rail.tz >= 0 ? 1 : -1;
        const targetYaw = Math.atan2(rail.tx * sign, rail.tz * sign);
        let dy = targetYaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        v.yaw += dy * Math.min(1, dt * 4.5);
      }
    }
    const rampHit = canNitro && v.rampCooldown <= 0 ? g.sys.gta?.sampleStuntRamp?.(p.x, p.z, v.pos.y, v.yaw, v.speed) : null;
    const gyBase = g.groundAt(p.x, p.z, v.pos.y);
    const gy = rampHit ? Math.max(gyBase, rampHit.y) : gyBase;
    if (gy < env.uSea.value - 0.35 || (!rampHit && gy - v.pos.y > 2.0) || (!rampHit && !rail.hit && v.pos.y - gy > 2.4 && Math.abs(v.speed) <= 26)) {
      v.speed = -v.speed * 0.2;
      v.latSpeed = 0;
      if (gy < env.uSea.value) store.toast("前方是水域，无法驶入。", "warn", 2);
    }
    else {
      const step = Math.hypot(p.x - v.pos.x, p.z - v.pos.z); v.odo += step;
      if (eb && v.battery > 0) v.battery = Math.max(0, v.battery - step / ((S as any).batteryKm * 1000));
      v.wheelSpin += (step / (v.kind === "suv" ? 0.45 : 0.36)) * (v.speed >= 0 ? 1 : -1);
      const py = v.pos.y;
      if (!rampHit && !rail.hit && canNitro && py - gy > 2.4 && Math.abs(v.speed) > 26 && gy >= env.uSea.value + 0.3) {
        v.pos.set(p.x, py, p.z);
        this.launchStunt(v, Math.max(3.5, Math.min(9, Math.abs(v.speed) * 0.16)), null);
      } else {
        v.pos.set(p.x, gy, p.z);
        v.pitch += (Math.atan2(gy - py, Math.max(step, 0.05)) * Math.sign(v.speed || 1) - v.pitch) * Math.min(1, dt * (rampHit ? 10 : 5));
        if (rampHit?.launch) {
          this.launchStunt(v, rampHit.launchVy, rampHit.rampId);
        }
      }
    }
    // 漂移连击赏金 + 险象超车奖励 + 动态粒子发射（轮胎白烟 / 氮气回火）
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
      if (Math.abs(v.speed) > 21 && this.nearMissCd <= 0) {
        const nearCar = g.sys.traffic?.nearestCar?.(v.pos, 4.7);
        if (nearCar) {
          this.nearMissCd = 2.6;
          v.nitro = Math.min(1, v.nitro + 0.18);
          g.addMoney(15, "⚡ 险象超车 +18% 氮气");
        }
      }
      this.vfxTimer -= dt;
      if (this.vfxTimer <= 0) {
        this.vfxTimer = 0.032;
        if (v.drifting) this.vfx.emitDriftSmoke(v.pos.x, v.pos.y, v.pos.z, v.yaw, Math.abs(v.speed));
        if (v.boosting) this.vfx.emitNitro(v.pos.x, v.pos.y, v.pos.z, v.yaw, Math.abs(v.speed));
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
    else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (1.4 + Math.abs(v.speed) * 0.08) * dt);
    v.speed = Math.max(-8, Math.min(vmax, v.speed));
    v.steer += (st - v.steer) * Math.min(1, dt * 4.5);
    v.yaw += v.steer * S.steer * dt * Math.max(-0.8, Math.min(1, (Math.abs(v.speed) + 2) / 10)) * Math.sign(v.speed || 1);
    const nx = v.pos.x + Math.sin(v.yaw) * v.speed * dt;
    const nz = v.pos.z + Math.cos(v.yaw) * v.speed * dt;
    const b = g.world.city.meta.bounds;
    if (nx < b.minX + 80 || nx > b.maxX - 80 || nz < b.minZ + 80 || nz > b.maxZ - 80) {
      v.speed = -v.speed * 0.25;
      store.toast("已接近厦门海域边界，请掉头返航。", "warn", 2);
      this.sync(v);
      g.player.pos.copy(v.pos); g.player.yaw = v.yaw;
      return;
    }
    const bed = g.world.heightAt(nx, nz);
    const sea = env.uSea.value;
    if (bed > sea + 0.15) {
      v.speed = -v.speed * 0.25;
      store.toast("前方是浅滩/岸堤，请转向深水航行或按 E 离艇登岸。", "warn", 2);
    } else {
      v.odo += Math.hypot(nx - v.pos.x, nz - v.pos.z);
      const wave = Math.sin(env.uTime.value * 2.2 + nx * 0.08) * (0.08 + env.uWave.value * 0.14);
      v.pos.set(nx, sea + wave, nz);
    }
    v.pitch = 0;
    v.suspPitch = -Math.min(0.14, Math.max(0, v.speed / vmax) * 0.12) + Math.cos(env.uTime.value * 1.9) * 0.02;
    v.suspRoll = -v.steer * Math.min(1, Math.abs(v.speed) / 14) * 0.24;
    this.vfxTimer -= dt;
    if (this.vfxTimer <= 0 && Math.abs(v.speed) > 6) {
      this.vfxTimer = 0.04;
      this.vfx.emitBoatWake(v.pos.x, v.pos.y, v.pos.z, v.yaw, Math.abs(v.speed));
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
    v.refreshParts();
    if (v.mainRotor) v.mainRotor.rotation.y += dt * 26 * v.rotorSpeed;
    if (v.tailRotor) v.tailRotor.rotation.x += dt * 38 * v.rotorSpeed;
    if (v.rotorDisc) (v.rotorDisc.material as THREE.MeshBasicMaterial).opacity = 0.04 + v.rotorSpeed * 0.16;

    v.yaw += yawIn * S.steer * dt;
    const boost = i.enabled && (i.down("ShiftLeft") || i.down("ShiftRight"));
    const targetSpd = pitchIn * S.maxSpeed * (boost ? 1.25 : 0.85);
    const targetLat = strafeIn * 18;
    const targetVy = coll * (boost ? 28 : 16);
    v.speed += (targetSpd - v.speed) * Math.min(1, dt * 2.2);
    v.latSpeed += (targetLat - v.latSpeed) * Math.min(1, dt * 2.6);
    v.vy += (targetVy - v.vy) * Math.min(1, dt * 3.0);

    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = fz, rz = -fx;
    const b = g.world.city.meta.bounds;
    v.pos.x = Math.max(b.minX + 80, Math.min(b.maxX - 80, v.pos.x + (fx * v.speed + rx * v.latSpeed) * dt));
    v.pos.z = Math.max(b.minZ + 80, Math.min(b.maxZ - 80, v.pos.z + (fz * v.speed + rz * v.latSpeed) * dt));
    v.pos.y = Math.min(2600, v.pos.y + v.vy * dt);
    const floorY = Math.max(g.groundAt(v.pos.x, v.pos.z, v.pos.y), env.uSea.value + 0.5);
    const agl = v.pos.y - floorY;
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
    v.suspPitch += (pitchIn * 0.20 - v.suspPitch) * Math.min(1, dt * 4.5);
    v.suspRoll += ((-yawIn * 0.16 - strafeIn * 0.22) - v.suspRoll) * Math.min(1, dt * 4.5);
    this.sync(v);
    g.player.pos.copy(v.pos); g.player.yaw = v.yaw;
  }
}
