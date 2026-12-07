// 玩家角色与镜头：第三/第一人称、步行/奔跑/跳跃/涉水，建筑与地形碰撞。
import * as THREE from "three";
import { CONFIG } from "../game/config";
import { env } from "../game/env";
import type { Game } from "../game/Game";
import { makePerson, poseSit, poseWalk, PersonRig } from "./models";
import { cloneGlb } from "../city/assets";

export interface Floor { id: string; contains(x: number, z: number): boolean; y: number; noCollide?: boolean; clamp?(p: THREE.Vector3): void }

export class Player {
  pos = new THREE.Vector3(); vy = 0; yaw = 0; grounded = true; swimming = false;
  camYaw = 0; camPitch = 0.22; camDist = 6; firstPerson = false; lastLook = 0;
  rig: PersonRig = makePerson(); phase = 0; moving = 0;
  locked = false; // 由地铁/轮渡/航班等脚本接管
  hidden = false; floor: Floor | null = null; walked = 0;
  constructor(private g: Game) {
    g.scene.add(this.rig.root);
    cloneGlb("/models/vehicles/player_avatar.glb").then((model) => {
      if (!model) return;
      const body = model.getObjectByName("Body") as THREE.Group | undefined;
      const legL = model.getObjectByName("LegL") as THREE.Group | undefined;
      const legR = model.getObjectByName("LegR") as THREE.Group | undefined;
      const armL = model.getObjectByName("ArmL") as THREE.Group | undefined;
      const armR = model.getObjectByName("ArmR") as THREE.Group | undefined;
      if (!body || !legL || !legR || !armL || !armR) return;
      this.rig.root.clear();
      this.rig.root.add(model);
      this.rig.body = body;
      this.rig.legL = legL;
      this.rig.legR = legR;
      this.rig.armL = armL;
      this.rig.armR = armR;
    });
  }

  teleport(x: number, z: number, y?: number, yaw?: number) {
    this.pos.set(x, y ?? this.g.groundAt(x, z, 1e4), z); this.vy = 0; if (yaw !== undefined) { this.yaw = yaw; this.camYaw = yaw; }
    this.g.chunks.update(this.g.camera.position, x, z);
  }

  look(dt: number) {
    const i = this.g.input, s = 0.0024;
    if (i.dx || i.dy) { this.camYaw -= i.dx * s; this.camPitch = Math.max(-1.2, Math.min(1.35, this.camPitch + i.dy * s)); this.lastLook = performance.now(); }
    if (i.wheel) this.camDist = Math.max(2.2, Math.min(60, this.camDist * (1 + i.wheel * 0.12)));
    if (i.hit("KeyV")) this.firstPerson = !this.firstPerson;
  }

  updateFoot(dt: number, auto?: { x: number; z: number; run: boolean } | null) {
    const g = this.g, i = g.input, P = CONFIG.player;
    let mx = 0, mz = 0, run = i.enabled && (i.down("ShiftLeft") || i.down("ShiftRight"));
    const f = i.enabled ? i.axis("KeyS", "KeyW") : 0, s = i.enabled ? i.axis("KeyA", "KeyD") : 0;
    if (f || s) { const lx = Math.sin(this.camYaw), lz = Math.cos(this.camYaw); mx = lx * f - lz * s; mz = lz * f + lx * s; }
    else if (auto) { mx = auto.x - this.pos.x; mz = auto.z - this.pos.z; run = auto.run; }
    const ml = Math.hypot(mx, mz);
    let speed = 0;
    if (ml > 0.01) {
      mx /= ml; mz /= ml; speed = (run ? P.run : P.walk) * (this.swimming ? 0.45 : 1);
      const ty = Math.atan2(mx, mz); let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 12);
      const nx = this.pos.x + mx * speed * dt, nz = this.pos.z + mz * speed * dt;
      const p = { x: nx, z: nz };
      const fl = g.floorAt(nx, nz, this.pos.y);
      if (!fl || !fl.noCollide) { const q = { x: nx, z: nz }; if (g.world.collide(q, P.radius) && !g.world.inPassage(nx, nz)) { p.x = q.x; p.z = q.z; } }
      // 山海健康步道 / 空中自行车道 / 跨海大桥人行道 两侧护栏防坠落保护
      if (!fl) g.world.constrainDeck(this.pos.x, this.pos.z, p, this.pos.y, P.radius + 0.12, "foot");
      // 陡坡限制
      const gy = g.groundAt(p.x, p.z, this.pos.y);
      if ((gy - this.pos.y < 1.3 && this.pos.y - gy < 2.6) || this.swimming) { this.walked += Math.hypot(p.x - this.pos.x, p.z - this.pos.z); this.pos.x = p.x; this.pos.z = p.z; }
    }
    this.moving = speed;
    const fl = g.floorAt(this.pos.x, this.pos.z, this.pos.y); this.floor = fl;
    if (fl?.clamp) fl.clamp(this.pos);
    const ground = g.groundAt(this.pos.x, this.pos.z, this.pos.y), sea = env.uSea.value;
    const floorY = Math.max(ground, fl ? -1e9 : sea - P.swimDepth);
    this.swimming = !fl && ground < sea - P.swimDepth;
    if (i.enabled && i.hit("Space") && this.grounded && !this.swimming) { this.vy = P.jump; this.grounded = false; }
    this.vy -= P.gravity * dt; this.pos.y += this.vy * dt;
    if (this.pos.y <= floorY) { this.pos.y = floorY; this.vy = 0; this.grounded = true; } else if (this.pos.y - floorY > 0.25) this.grounded = false; else if (this.vy <= 0) { this.pos.y = floorY; this.vy = 0; this.grounded = true; }
    this.phase += dt * (run ? 11 : 7.5) * (speed > 0 ? 1 : 0);
    poseWalk(this.rig, this.phase, speed > 0 ? (run ? 0.9 : 0.55) : 0);
  }

  syncModel(seat?: { y: number; ride: boolean; back?: number } | null) {
    const r = this.rig.root; r.visible = !this.hidden && !(this.firstPerson && !seat);
    r.position.copy(this.pos); r.rotation.y = this.yaw;
    if (seat) { poseSit(this.rig, seat.ride); r.position.y += seat.y; if (seat.back) { r.position.x -= Math.sin(this.yaw) * seat.back; r.position.z -= Math.cos(this.yaw) * seat.back; } }
    if (this.swimming) r.position.y -= 0.0;
  }

  updateCamera(dt: number, target: THREE.Vector3, followYaw: number | null, extra = 0) {
    const cam = this.g.camera, g = this.g;
    if (followYaw !== null && performance.now() - this.lastLook > 2200) { let d = followYaw - this.camYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.camYaw += d * Math.min(1, dt * 2.2); }
    const lx = Math.sin(this.camYaw), lz = Math.cos(this.camYaw), cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    if (this.firstPerson) {
      cam.position.set(target.x + lx * 0.12, target.y, target.z + lz * 0.12);
      cam.lookAt(target.x + lx * cp * 10, target.y - sp * 10, target.z + lz * cp * 10);
      return;
    }
    const dist = (this.floor && this.floor.id !== "airport" && !extra ? Math.min(this.camDist, 3.6) : this.camDist) + extra;
    let cx = target.x - lx * cp * dist, cy = target.y + sp * dist + 0.4, cz = target.z - lz * cp * dist;
    if (!this.floor && !g.floorAt(cx, cz, cy)) { const gy = Math.max(g.world.surfaceAt(cx, cz, target.y), target.y > 0 ? env.uSea.value : -1e9) + 0.35; if (cy < gy && gy - target.y < 30) cy = gy; }
    cam.position.set(cx, cy, cz); cam.lookAt(target.x, target.y + 0.2, target.z);
  }
}
