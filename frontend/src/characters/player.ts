// 玩家角色与镜头：第三/第一人称、步行/奔跑/跳跃/涉水，建筑与地形碰撞。
import * as THREE from "three";
import { CONFIG } from "../game/config";
import { env } from "../game/env";
import type { Game } from "../game/Game";
import { makePerson, poseSit, poseWalk, PersonRig } from "./models";
import { loadGlbOneShot } from "../city/assets";
import { prepareAvatar } from "./avatar";

export interface Floor { id: string; contains(x: number, z: number): boolean; y: number; noCollide?: boolean; clamp?(p: THREE.Vector3): void }
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Player {
  pos = new THREE.Vector3(); vy = 0; yaw = 0; grounded = true; swimming = false;
  camYaw = 0; camPitch = 0.22; camDist = 6; firstPerson = false; lastLook = 0;
  rig: PersonRig = makePerson(); phase = 0; moving = 0;
  locked = false; // 由地铁/轮渡/航班等脚本接管
  hidden = false; floor: Floor | null = null; walked = 0;
  private setRidingPose?: ReturnType<typeof prepareAvatar>;
  private vx = 0; private vz = 0;
  private coyoteT = 0; private jumpBufT = 0;
  private camDip = 0; private camDipVel = 0;
  private smoothDist = 6; private camLift = 0;
  private _camEuler = new THREE.Euler(0, 0, 0, "YXZ");
  private _tmpP = { x: 0, z: 0 };
  private _tmpQ = { x: 0, z: 0 };
  constructor(private g: Game) {
    g.scene.add(this.rig.root);
    loadGlbOneShot("/models/vehicles/player_avatar.glb").then((model) => {
      if (!model) return;
      const body = model.getObjectByName("Body") as THREE.Group | undefined;
      const legL = model.getObjectByName("LegL") as THREE.Group | undefined;
      const legR = model.getObjectByName("LegR") as THREE.Group | undefined;
      const armL = model.getObjectByName("ArmL") as THREE.Group | undefined;
      const armR = model.getObjectByName("ArmR") as THREE.Group | undefined;
      if (!body || !legL || !legR || !armL || !armR) return;
      // 确保 GLB 角色鞋底严格对齐本地 y = 0，避免站立时陷入道路或浮空
      // 使用当前站姿的顶点，排除弯腿变形目标对默认包围盒的影响。
      const box = new THREE.Box3().setFromObject(model, true);
      if (Number.isFinite(box.min.y) && Math.abs(box.min.y) > 1e-3 && Math.abs(box.min.y) < 3) {
        model.position.y -= box.min.y;
      }
      this.rig.root.clear();
      this.rig.root.add(model);
      this.rig.body = body;
      this.rig.legL = legL;
      this.rig.legR = legR;
      this.rig.armL = armL;
      this.rig.armR = armR;
      this.setRidingPose = prepareAvatar(this.rig);
    });
  }

  teleport(x: number, z: number, y?: number, yaw?: number) {
    this.pos.set(x, y ?? this.g.groundAt(x, z, 1e4), z);
    this.vy = 0; this.vx = 0; this.vz = 0; this.grounded = true;
    this.coyoteT = 0; this.jumpBufT = 0; this.camDip = 0; this.camDipVel = 0; this.camLift = 0;
    if (yaw !== undefined) { this.yaw = wrapAngle(yaw); this.camYaw = wrapAngle(yaw); }
    this.g.chunks.update(this.g.camera.position, x, z);
  }

  look(_dt: number) {
    const i = this.g.input;
    const C = CONFIG.camera;
    const s = C.baseSensitivity * this.g.mouseSensitivity;
    const isFreeOr1P = this.firstPerson || !!this.g.sys.fly?.active;
    const pMin = isFreeOr1P ? C.pitchMin1P : C.pitchMin3P;
    const pMax = isFreeOr1P ? C.pitchMax1P : C.pitchMax3P;
    if (i.dx || i.dy) {
      this.camYaw = wrapAngle(this.camYaw - i.dx * s);
      this.camPitch = Math.max(pMin, Math.min(pMax, this.camPitch + i.dy * s));
      this.lastLook = performance.now();
    }
    if (i.wheel) this.camDist = Math.max(2.2, Math.min(60, this.camDist * (1 + i.wheel * 0.12)));
    if (i.hit("KeyV")) {
      this.firstPerson = !this.firstPerson;
      if (!this.firstPerson) {
        this.camPitch = Math.max(C.pitchMin3P, Math.min(C.pitchMax3P, this.camPitch));
      }
    }
  }

  updateFoot(dt: number, auto?: { x: number; z: number; run: boolean } | null) {
    const g = this.g, i = g.input, P = CONFIG.player;
    let mx = 0, mz = 0, run = i.enabled && (i.down("ShiftLeft") || i.down("ShiftRight"));
    const f = i.enabled ? i.axis("KeyS", "KeyW") : 0, s = i.enabled ? i.axis("KeyA", "KeyD") : 0;
    if (f || s) { const lx = Math.sin(this.camYaw), lz = Math.cos(this.camYaw); mx = lx * f - lz * s; mz = lz * f + lx * s; }
    else if (auto) { mx = auto.x - this.pos.x; mz = auto.z - this.pos.z; run = auto.run; }
    const ml = Math.hypot(mx, mz);
    let targetVx = 0, targetVz = 0;
    if (ml > 0.01) {
      mx /= ml; mz /= ml;
      const targetSpd = (run ? P.run : P.walk) * (this.swimming ? 0.52 : 1);
      targetVx = mx * targetSpd;
      targetVz = mz * targetSpd;
      const ty = Math.atan2(mx, mz); let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * (this.swimming ? 7 : 13));
    }
    const accelRate = this.swimming ? 6.5 : !this.grounded ? 5.5 : ml > 0.01 ? 15 : 18;
    const blend = Math.min(1, dt * accelRate);
    this.vx += (targetVx - this.vx) * blend;
    this.vz += (targetVz - this.vz) * blend;
    const speed = Math.hypot(this.vx, this.vz);
    if (speed > 0.03) {
      const nx = this.pos.x + this.vx * dt, nz = this.pos.z + this.vz * dt;
      const p = this._tmpP;
      p.x = nx; p.z = nz;
      const fl = g.floorAt(nx, nz, this.pos.y);
      let hitObs = false;
      if (!fl || !fl.noCollide) {
        const q = this._tmpQ;
        q.x = nx; q.z = nz;
        if (g.world.collide(q, P.radius, this.pos.y) && !g.world.inPassage(nx, nz)) {
          p.x = q.x; p.z = q.z;
          hitObs = true;
        }
      }
      // 步行 vs 停放载具、共享单车停放架及 AI 社会车辆/骑手碰撞，防止徒步穿车
      if (!fl || fl.id === "airport") {
        if (g.vehicles.resolveFootCollision(p, this.pos.y, P.radius)) hitObs = true;
        if (g.sys.traffic?.resolveFootCollision?.(p, this.pos.y, P.radius)) hitObs = true;
      }
      // 山海健康步道 / 空中自行车道 / 跨海大桥人行道 / 隧道 两侧护栏与洞壁防穿出保护
      if (!fl) {
        const rail = g.world.constrainDeck(this.pos.x, this.pos.z, p, this.pos.y, P.radius + 0.12, "foot");
        if (rail.hit) hitObs = true;
      }
      if (hitObs) {
        const px = p.x - nx, pz = p.z - nz, pl = Math.hypot(px, pz);
        if (pl > 1e-4) {
          const nrmX = px / pl, nrmZ = pz / pl;
          const vn = this.vx * nrmX + this.vz * nrmZ;
          if (vn < 0) {
            this.vx -= nrmX * vn;
            this.vz -= nrmZ * vn;
          }
        }
      }
      // 陡坡限制：平滑允许台阶/缓坡，阻止翻越垂直陡壁
      const gy = g.groundAt(p.x, p.z, this.pos.y);
      if ((gy - this.pos.y < 1.35 && this.pos.y - gy < 2.8) || this.swimming || !this.grounded) {
        const step = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
        this.walked += step;
        this.pos.x = p.x; this.pos.z = p.z;
      } else {
        this.vx *= 0.2; this.vz *= 0.2;
      }
    } else {
      this.vx = 0; this.vz = 0;
      // 静止站立时同样防止行驶中的社会车辆穿模穿过角色
      if (!this.floor && g.sys.traffic?.resolveFootCollision) {
        const p = this._tmpP;
        p.x = this.pos.x; p.z = this.pos.z;
        if (g.sys.traffic.resolveFootCollision(p, this.pos.y, P.radius)) {
          this.pos.x = p.x; this.pos.z = p.z;
        }
      }
    }
    this.moving = speed;
    const fl = g.floorAt(this.pos.x, this.pos.z, this.pos.y); this.floor = fl;
    if (fl?.clamp) fl.clamp(this.pos);
    const ground = g.groundAt(this.pos.x, this.pos.z, this.pos.y), sea = env.uSea.value;
    const floorY = Math.max(ground, fl ? -1e9 : sea - P.swimDepth);
    this.swimming = !fl && ground < sea - P.swimDepth;

    // 土狼时间 + 跳跃输入缓冲，确保台阶与路缘起跳干脆跟手
    if (this.grounded && !this.swimming) this.coyoteT = 0.12;
    else this.coyoteT = Math.max(0, this.coyoteT - dt);
    if (i.enabled && i.hit("Space") && !this.swimming) this.jumpBufT = 0.12;
    else this.jumpBufT = Math.max(0, this.jumpBufT - dt);

    if (this.jumpBufT > 0 && this.coyoteT > 0) {
      this.vy = P.jump;
      this.grounded = false;
      this.coyoteT = 0;
      this.jumpBufT = 0;
    }

    const wasGrounded = this.grounded;
    const preVy = this.vy;
    this.vy -= P.gravity * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= floorY) {
      this.pos.y = floorY;
      this.vy = 0;
      this.grounded = true;
      if (!wasGrounded && preVy < -2.4) {
        this.camDipVel -= Math.min(1.8, Math.abs(preVy) * 0.18);
      }
    } else if (this.pos.y - floorY > 0.28) {
      this.grounded = false;
    } else if (this.vy <= 0) {
      this.pos.y = floorY;
      this.vy = 0;
      this.grounded = true;
    }

    // 落地镜头缓冲弹簧
    const camDt = Math.min(dt, 0.04);
    this.camDipVel += (-this.camDip * 85 - this.camDipVel * 13) * camDt;
    this.camDip = Math.max(-0.22, Math.min(0.08, this.camDip + this.camDipVel * camDt));

    const animRate = this.swimming ? 6.0 : run ? 11.2 : 7.6;
    const animAmp = speed > 0.12 ? (this.swimming ? 0.65 : run ? 0.92 : 0.55) * Math.min(1, speed / (run ? P.run : P.walk)) : (this.swimming ? 0.18 : 0);
    this.phase += dt * animRate * (speed > 0.12 || this.swimming ? 1 : 0);
    this.setRidingPose?.(null);
    poseWalk(this.rig, this.phase, animAmp);
  }

  syncModel(seat?: { y: number; ride: boolean; back?: number } | null) {
    const r = this.rig.root; r.visible = !this.hidden && !(this.firstPerson && !seat);
    const vehicle = this.g.vehicles.current;
    if (this.setRidingPose && seat?.ride && vehicle?.modelOffsetY !== undefined
        && (vehicle.kind === "ebike" || vehicle.kind === "bicycle")) {
      // Share the bike's pitch and roll, including on ramps and banked turns.
      this.setRidingPose(vehicle.kind);
      r.position.copy(vehicle.mesh.position);
      r.quaternion.copy(vehicle.mesh.quaternion);
      if (vehicle.modelOffsetY) r.translateY(vehicle.modelOffsetY);
      return;
    }
    this.setRidingPose?.(null);
    r.position.copy(this.pos);
    r.rotation.set(0, this.yaw, 0);
    if (seat) {
      poseSit(this.rig, seat.ride);
      r.position.y += seat.y;
      if (seat.back) { r.position.x -= Math.sin(this.yaw) * seat.back; r.position.z -= Math.cos(this.yaw) * seat.back; }
    } else if (this.swimming) {
      const bob = Math.sin(env.uTime.value * 2.8) * 0.055;
      r.position.y += bob - 0.14;
      r.rotation.x = this.moving > 0.25 ? 0.34 : 0.08;
    }
  }

  updateCamera(dt: number, target: THREE.Vector3, followYaw: number | null, extra = 0) {
    const cam = this.g.camera, g = this.g, C = CONFIG.camera;
    if (followYaw !== null && performance.now() - this.lastLook > 2200) {
      const d = wrapAngle(followYaw - this.camYaw);
      const curSpd = g.vehicles.current ? Math.abs(g.vehicles.current.speed) : 0;
      const followRate = 2.2 + Math.min(2.6, curSpd * 0.06);
      this.camYaw = wrapAngle(this.camYaw + d * (1 - Math.exp(-dt * followRate)));
    } else {
      this.camYaw = wrapAngle(this.camYaw);
    }
    const lx = Math.sin(this.camYaw), lz = Math.cos(this.camYaw);
    const ty = target.y + this.camDip;
    if (this.firstPerson) {
      const pitch = Math.max(C.pitchMin1P, Math.min(C.pitchMax1P, this.camPitch));
      cam.position.set(target.x + lx * 0.12, ty, target.z + lz * 0.12);
      // 显式 YXZ 欧拉转四元数，彻底消除 lookAt 在高俯仰角附近的万向节翻转
      this._camEuler.set(-pitch, this.camYaw + Math.PI, 0, "YXZ");
      cam.quaternion.setFromEuler(this._camEuler);
      return;
    }
    const pitch = Math.max(C.pitchMin3P, Math.min(C.pitchMax3P, this.camPitch));
    this.camPitch = pitch;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const desiredDist = (this.floor && this.floor.id !== "airport" && !extra ? Math.min(this.camDist, 3.6) : this.camDist) + extra;
    this.smoothDist += (desiredDist - this.smoothDist) * (1 - Math.exp(-dt * 8));
    const dist = this.smoothDist;
    const cx = target.x - lx * cp * dist, cz = target.z - lz * cp * dist;
    let cy = ty + sp * dist + 0.4;
    let neededLift = 0;
    if (!this.floor && !g.floorAt(cx, cz, cy)) {
      const gy = Math.max(g.groundAt(cx, cz, target.y), target.y > 0 ? env.uSea.value : -1e9) + 0.4;
      if (cy < gy && gy - target.y < 30) neededLift = gy - cy;
    }
    // 地形防穿模抬升快速响应，回落平滑过渡，消除起伏路面镜头跳变
    const liftRate = neededLift > this.camLift ? 18 : 6.5;
    this.camLift += (neededLift - this.camLift) * (1 - Math.exp(-dt * liftRate));
    cy += this.camLift;
    cam.up.set(0, 1, 0);
    cam.position.set(cx, cy, cz);
    cam.lookAt(target.x, ty + 0.2, target.z);
  }
}
