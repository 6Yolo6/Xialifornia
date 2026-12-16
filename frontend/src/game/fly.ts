// 自由飞行（无人机视角 / noclip）：在全市上空自由移动，就地降落即可把角色放到新位置。
// 也提供地图“瞬移到此处”。仅用于自由探索：任务、乘车、机场流程进行中不可用。
import * as THREE from "three";
import type { Game } from "./Game";
import { CONFIG } from "./config";
import { env } from "./env";
import { cut } from "./kit";
import { fmtDist, store } from "./store";

export class Fly {
  name = "fly"; active = false; pos = new THREE.Vector3(); vel = new THREE.Vector3(); tier = 1; speed = 0; alt = 0;
  private saved = { dist: 6, first: false }; private tip = "";
  private camRoll = 0; private prevYaw = 0;
  private _camEuler = new THREE.Euler(0, 0, 0, "YXZ");
  constructor(private g: Game) {}

  // 当前不能起飞/瞬移的原因；可以则返回 null
  blocker(): string | null {
    const g = this.g, s = g.sys, p = g.player;
    if (!g.started) return "请先开始游戏。";
    if (this.active) return null;
    if (s.director?.ride) return "乘坐交通工具期间无法使用。";
    if (s.metro?.state && s.metro.state !== "none") return "请先离开地铁站。";
    if (s.ferry?.trip) return "轮渡航行中无法使用。";
    if (s.airport?.trip || s.airport?.arr) return "机场旅客流程进行中，请先完成或取消行程。";
    if (s.jobs?.active) return "任务进行中无法使用（可在 Tab 面板取消任务）。";
    if (g.vehicles.parachuteActive) return "跳伞滑翔中无法开启自由飞行。";
    if (p.locked) return "当前流程进行中，稍后再试。";
    if (p.floor && p.floor.id !== "airport") return "请先回到室外。";
    if (s.airport?.indoor) return "请先走出航站楼 / GTC。";
    return null;
  }
  private leaveVehicle(): boolean {
    const v = this.g.vehicles; if (!v.current) return true; v.exit(true); return !v.current;
  }
  toggle() { return this.active ? this.land() : this.takeoff(); }
  forceExit() {
    if (!this.active) return;
    const p = this.g.player;
    this.active = false; p.locked = false; p.hidden = false; p.rig.root.visible = true;
    p.camDist = this.saved.dist; p.firstPerson = this.saved.first; this.speed = 0; this.camRoll = 0;
    this.tip = "";
    store.set({ prompt: null });
  }

  takeoff(at?: { x: number; z: number; alt?: number }): boolean {
    const g = this.g, p = g.player, why = this.blocker();
    if (why) { store.toast(`自由飞行不可用：${why}`, "warn"); return false; }
    if (this.active) { if (at) this.moveTo(at.x, at.z, at.alt); return true; }
    if (!this.leaveVehicle()) return false;
    this.saved = { dist: p.camDist, first: p.firstPerson };
    this.pos.copy(g.camera.position); this.pos.y += 4; this.vel.set(0, 0, 0);
    this.camRoll = 0; this.prevYaw = p.camYaw;
    if (at) this.moveTo(at.x, at.z, at.alt);
    this.active = true; p.locked = true; p.hidden = true; p.rig.root.visible = false; g.autopilot = false; g.walkTarget = null;
    store.toast(`自由飞行已开启：WASD 飞行，鼠标转向，Space 上升 / C 下降，Shift 加速，滚轮或 1–${CONFIG.fly.tiers.length} 调速（最高 ${CONFIG.fly.maxAlt} m），F4 就地降落。`, "info", 8);
    return true;
  }
  moveTo(x: number, z: number, alt = 160) {
    const b = this.g.world.city.meta.bounds;
    this.pos.set(Math.max(b.minX + 50, Math.min(b.maxX - 50, x)), 0, Math.max(b.minZ + 50, Math.min(b.maxZ - 50, z)));
    this.pos.y = Math.max(this.g.world.heightAt(this.pos.x, this.pos.z), env.uSea.value) + alt; this.vel.set(0, 0, 0);
  }

  // 落点解析：陆地上原地降落（推出建筑轮廓）；水面上吸附到最近的步行道路
  landing(x: number, z: number, depth = 0): { x: number; z: number; moved: number; road: string } | null {
    const w = this.g.world, sea = env.uSea.value;
    if (w.heightAt(x, z) < sea - 0.3) {
      const hit = w.snapRoad(x, z, "foot", CONFIG.fly.landSearch, (way) => !(w.wayFlags[way] & 0x103) /* 不落在桥面/隧道/高架 */);
      if (!hit || w.heightAt(hit.x, hit.z) < sea - 0.3) return null;
      return { x: hit.x, z: hit.z, moved: hit.dist, road: w.wayLabel(hit.way) };
    }
    const q = { x, z }; for (let k = 0; k < 4 && w.collide(q, 0.6); k++);
    if (depth < 2 && w.heightAt(q.x, q.z) < sea - 0.3) return this.landing(q.x + 1e-3, q.z, depth + 1);
    return { x: q.x, z: q.z, moved: Math.hypot(q.x - x, q.z - z), road: "" };
  }
  land(): boolean {
    if (!this.active) return false;
    const g = this.g, p = g.player, t = this.landing(this.pos.x, this.pos.z);
    if (!t) { store.toast(`下方是海面，${fmtDist(CONFIG.fly.landSearch)} 内没有可降落的陆地，请飞到陆地上空再按 F4。`, "warn"); return false; }
    this.active = false; p.locked = false; p.hidden = false; p.rig.root.visible = true; p.camDist = this.saved.dist; p.firstPerson = this.saved.first; this.speed = 0; this.camRoll = 0;
    p.teleport(t.x, t.z, undefined, p.camYaw); p.camPitch = 0.22;
    if (g.nav.dest) g.nav.plan();
    store.set({ prompt: null }); this.tip = "";
    store.toast(t.moved > 30 ? `已降落到 ${fmtDist(t.moved)} 外最近的陆地${t.road ? `（${t.road}）` : ""}。` : "已降落。", "good", 3);
    return true;
  }

  // 地图瞬移：步行状态直接落到目标附近；飞行状态则移动到目标上空
  warp(x: number, z: number, name: string, preferDeck = false): string {
    const g = this.g;
    if (this.active) { this.moveTo(x, z); store.toast(`已飞到「${name}」上空。`, "info", 3); return "ok"; }
    const why = this.blocker(); if (why) return why;
    const deckY = preferDeck ? g.world.deckAt(x, z, 280) : null;
    const t = deckY !== null ? { x, z, moved: 0, road: "" } : this.landing(x, z);
    if (!t) return "该位置在海上，附近没有可落脚的陆地。";
    if (!this.leaveVehicle()) return "请先停车。";
    store.set({ panel: null });
    const alignHit = deckY !== null ? g.world.nearestRoad(t.x, t.z, null, 18) : null;
    const alignYaw = alignHit ? Math.atan2(alignHit.dx, alignHit.dz) : undefined;
    cut(() => {
      g.player.teleport(t.x, t.z, deckY !== null ? deckY : undefined, alignYaw);
      if (g.nav.dest) g.nav.plan();
      store.toast(`已瞬移到「${name}」${deckY !== null ? "（高架步道面，护栏防坠保护已开启）" : t.moved > 30 ? `附近（偏移 ${fmtDist(t.moved)} 到最近陆地）` : ""}。自由探索瞬移不消耗游戏时间。`, "good", 5);
    }, 300);
    return "ok";
  }

  label(): string | null { return this.active ? `自由飞行 · 离地 ${Math.round(this.alt)} m` : null; }

  update(dt: number) {
    if (!this.active) return;
    const g = this.g, p = g.player, i = g.input, C = CONFIG.fly, w = g.world, on = i.enabled;
    p.camDist = this.saved.dist; p.locked = true; p.hidden = true;
    if (on) {
      for (let k = 0; k < C.tiers.length; k++) if (i.hit("Digit" + (k + 1))) this.tier = k;
      if (i.wheel) this.tier = Math.max(0, Math.min(C.tiers.length - 1, this.tier - Math.sign(i.wheel)));
    }
    const sy = Math.sin(p.camYaw), cy = Math.cos(p.camYaw), cp = Math.cos(p.camPitch), sp = Math.sin(p.camPitch);
    const f = on ? i.axis("KeyS", "KeyW") : 0, s = on ? i.axis("KeyA", "KeyD") : 0, u = on ? (i.down("Space") ? 1 : 0) - (i.down("KeyC") || i.down("KeyQ") ? 1 : 0) : 0;
    let tx = sy * cp * f - cy * s, ty = -sp * f + u, tz = cy * cp * f + sy * s; const l = Math.hypot(tx, ty, tz);
    const top = C.tiers[this.tier] * (on && (i.down("ShiftLeft") || i.down("ShiftRight")) ? C.boost : 1);
    if (l > 0) { tx = (tx / l) * top; ty = (ty / l) * top; tz = (tz / l) * top; }
    const dampRate = l > 0 ? 6.8 : 4.2;
    const a = 1 - Math.exp(-dt * dampRate); this.vel.x += (tx - this.vel.x) * a; this.vel.y += (ty - this.vel.y) * a; this.vel.z += (tz - this.vel.z) * a;
    this.pos.addScaledVector(this.vel, dt);
    const b = w.city.meta.bounds; this.pos.x = Math.max(b.minX + 50, Math.min(b.maxX - 50, this.pos.x)); this.pos.z = Math.max(b.minZ + 50, Math.min(b.maxZ - 50, this.pos.z));
    const deck = w.deckAt(this.pos.x, this.pos.z, this.pos.y);
    const ground = Math.max(w.heightAt(this.pos.x, this.pos.z), deck !== null && deck <= this.pos.y + 3 ? deck : -1e9, env.uSea.value);
    const minY = ground + C.minClear;
    if (this.pos.y <= minY) {
      this.pos.y = minY;
      if (this.vel.y < 0) this.vel.y = 0;
    } else if (this.pos.y > C.maxAlt) {
      this.pos.y = C.maxAlt;
      if (this.vel.y > 0) this.vel.y = 0;
    }
    this.alt = this.pos.y - ground; this.speed = this.vel.length();
    // 无人机横滚倾角：侧飞与转向时轻微压坡，松手平稳回正
    let dyaw = p.camYaw - this.prevYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.prevYaw = p.camYaw;
    const yawRate = dt > 0.001 ? dyaw / dt : 0;
    const speedK = Math.min(1, this.speed / Math.max(12, C.tiers[this.tier]));
    const targetRoll = Math.max(-0.14, Math.min(0.14, -s * 0.075 - yawRate * 0.045 * speedK));
    this.camRoll += (targetRoll - this.camRoll) * Math.min(1, dt * 6);
    p.pos.set(this.pos.x, ground, this.pos.z); p.yaw = p.camYaw; p.moving = 0;
    const tip = `自由飞行　${C.tiers[this.tier]} m/s（滚轮 / 1–${C.tiers.length} 调速，Shift ×${C.boost}）· Space 升 · C 降 · F4 就地降落 · M 地图瞬移`;
    if (tip !== this.tip || store.get().prompt !== tip) { this.tip = tip; store.set({ prompt: tip }); }
  }

  camera(): boolean {
    if (!this.active) return false;
    const p = this.g.player, cam = this.g.camera, C = CONFIG.camera;
    const pitch = Math.max(C.pitchMin1P, Math.min(C.pitchMax1P, p.camPitch));
    p.rig.root.visible = false;
    cam.position.copy(this.pos);
    // 显式 YXZ 欧拉转四元数（含滚转），避免 lookAt + rotateZ 在高俯仰角产生万向节翻转
    this._camEuler.set(-pitch, p.camYaw + Math.PI, this.camRoll, "YXZ");
    cam.quaternion.setFromEuler(this._camEuler);
    return true;
  }
}
