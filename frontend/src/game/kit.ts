// 系统公用工具：局部坐标系、矩形地板、动态文字牌、转场淡入淡出、乘坐镜头导演。
import * as THREE from "three";
import type { Game } from "./Game";
import { store } from "./store";
import type { Floor } from "../characters/player";

export class Frame {
  cos: number; sin: number;
  constructor(public ox: number, public oz: number, public yaw: number) { this.cos = Math.cos(yaw); this.sin = Math.sin(yaw); }
  world(lx: number, lz: number): [number, number] { return [this.ox + lx * this.cos + lz * this.sin, this.oz - lx * this.sin + lz * this.cos]; }
  local(x: number, z: number): [number, number] { const dx = x - this.ox, dz = z - this.oz; return [dx * this.cos - dz * this.sin, dx * this.sin + dz * this.cos]; }
  v3(lx: number, y: number, lz: number) { const w = this.world(lx, lz); return new THREE.Vector3(w[0], y, w[1]); }
  set(ox: number, oz: number, yaw: number) { this.ox = ox; this.oz = oz; this.yaw = yaw; this.cos = Math.cos(yaw); this.sin = Math.sin(yaw); }
  place(o: THREE.Object3D, y: number) { o.position.set(this.ox, y, this.oz); o.rotation.y = this.yaw; }
}

export interface RectFloor extends Floor { x0: number; x1: number; z0: number; z1: number; frame: Frame; limit?: () => [number, number, number, number] | null }
// 局部坐标矩形地板；slope 给出随局部坐标变化的高度（坡道/廊桥）
export function rectFloor(id: string, frame: Frame, x0: number, x1: number, z0: number, z1: number, y: number, opts: { slope?: (lx: number, lz: number) => number; limit?: () => [number, number, number, number] | null; open?: boolean } = {}): RectFloor {
  const f: any = { id, frame, x0, x1, z0, z1, noCollide: true, _y: y, limit: opts.limit };
  Object.defineProperty(f, "y", { get() { return f._y; }, set(v: number) { f._y = v; } });
  f.contains = (x: number, z: number) => { const [lx, lz] = frame.local(x, z); const ok = lx >= x0 && lx <= x1 && lz >= z0 && lz <= z1; if (ok && opts.slope) f._y = opts.slope(lx, lz); return ok; };
  if (!opts.open) f.clamp = (p: THREE.Vector3) => {
    const l = (opts.limit && opts.limit()) || [x0, x1, z0, z1]; let [lx, lz] = frame.local(p.x, p.z); const m = 0.45;
    const cx = Math.max(l[0] + m, Math.min(l[1] - m, lx)), cz = Math.max(l[2] + m, Math.min(l[3] - m, lz));
    if (cx !== lx || cz !== lz) { const w = frame.world(cx, cz); p.x = w[0]; p.z = w[1]; }
  };
  return f as RectFloor;
}

// 可更新内容的文字牌（站名、航显、到站屏）
export class DynLabel {
  mesh: THREE.Mesh; private cv = document.createElement("canvas"); private tex: THREE.CanvasTexture; private last = "";
  constructor(public w: number, public h: number, private px = 512, private bg = "#081a2c", private fg = "#ffffff") {
    this.cv.width = px; this.cv.height = Math.max(16, Math.round((px * h) / w)); this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.tex, side: THREE.DoubleSide }));
  }
  // lines: 每行 [文本, 颜色?, 字号系数?]；text 以 \n 分隔亦可
  set(lines: (string | [string, string?, number?])[], opts: { align?: CanvasTextAlign; bg?: string; cols?: number[] } = {}) {
    const key = JSON.stringify(lines) + (opts.bg ?? ""); if (key === this.last) return; this.last = key;
    const c = this.cv.getContext("2d")!, W = this.cv.width, H = this.cv.height; c.fillStyle = opts.bg ?? this.bg; c.fillRect(0, 0, W, H);
    const n = lines.length, lh = H / (n + 0.4); c.textBaseline = "middle"; c.textAlign = opts.align ?? "center";
    lines.forEach((ln, i) => { const [t, col, k] = typeof ln === "string" ? [ln, undefined, 1] : ln; let fs = lh * 0.72 * (k ?? 1);
      if (opts.cols && t.includes("\t")) { c.font = `700 ${fs}px "Microsoft YaHei","PingFang SC",sans-serif`; c.textAlign = "left"; c.fillStyle = col ?? this.fg; t.split("\t").forEach((cell, j) => c.fillText(cell, W * (opts.cols![j] ?? 0), lh * (i + 0.7), W * ((opts.cols![j + 1] ?? 1) - (opts.cols![j] ?? 0)) - 6)); c.textAlign = opts.align ?? "center"; return; } c.font = `700 ${fs}px "Microsoft YaHei","PingFang SC",sans-serif`; const tw = c.measureText(t).width; if (tw > W * 0.96) { fs *= (W * 0.96) / tw; c.font = `700 ${fs}px "Microsoft YaHei","PingFang SC",sans-serif`; } c.fillStyle = col ?? this.fg; c.fillText(t, c.textAlign === "left" ? W * 0.03 : W / 2, lh * (i + 0.7)); });
    this.tex.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.tex.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

let fadeSeq = 0;
// 转场：淡出 → 执行 → 淡入（避免后发转场取消前一个回调导致状态锁死）
export function cut(fn: () => void, ms = 320) {
  const seq = ++fadeSeq;
  store.set({ fade: 1 });
  setTimeout(() => {
    try { fn(); } finally {
      setTimeout(() => { if (fadeSeq === seq) store.set({ fade: 0 }); }, 120);
    }
  }, ms);
}
export const say = (text: string | null, sec = 6) => { store.set({ subtitle: text }); if (text) setTimeout(() => { if (store.get().subtitle === text) store.set({ subtitle: null }); }, sec * 1000); };

// 乘坐镜头：地铁/轮渡/航班期间由 Director 接管镜头（V 切换舱内/外部视角）
export interface Ride { label: string; pos: THREE.Vector3; yaw: number; eye: THREE.Vector3; dist: number; height: number; cabinOnly?: () => boolean; outdoor?: boolean }
export class Director {
  ride: Ride | null = null;
  constructor(private g: Game) {}
  begin(r: Ride, cabin: boolean) { this.ride = r; const p = this.g.player; p.locked = true; p.hidden = true; p.firstPerson = cabin; p.camYaw = r.yaw; p.camPitch = cabin ? 0.02 : 0.25; }
  end() { this.ride = null; const p = this.g.player; p.locked = false; p.hidden = false; p.firstPerson = false; p.rig.root.visible = true; }
  vehicleLabel(): string | null { return this.ride ? this.ride.label : null; }
  camera(dt: number): boolean {
    const r = this.ride, g = this.g, p = g.player; if (!r) return false;
    p.rig.root.visible = false; p.pos.copy(r.pos);
    const cam = g.camera, lx = Math.sin(p.camYaw), lz = Math.cos(p.camYaw), cp = Math.cos(p.camPitch), sp = Math.sin(p.camPitch);
    if (p.firstPerson || r.cabinOnly?.()) { cam.position.copy(r.eye); cam.lookAt(r.eye.x + lx * cp * 10, r.eye.y - sp * 10, r.eye.z + lz * cp * 10); return true; }
    const d = r.dist * (p.camDist / 6), tx = r.pos.x, ty = r.pos.y + r.height, tz = r.pos.z;
    let cy = ty + sp * d + 1; const cx = tx - lx * cp * d, cz = tz - lz * cp * d;
    if (r.outdoor) cy = Math.max(cy, Math.max(g.world.heightAt(cx, cz), 1) + 1.5);
    cam.position.set(cx, cy, cz); cam.lookAt(tx, ty, tz); return true;
  }
}

export const rnd = (seed: number) => { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
export const pick = <T,>(a: T[], r: () => number = Math.random) => a[Math.floor(r() * a.length) % a.length];
export const hm = (t: string) => { const [h, m] = t.split(":").map(Number); return h + m / 60; };

// 手机消息收件箱
export interface Msg { time: string; from: string; text: string }
export const inbox: Msg[] = [];
export function notify(from: string, text: string, time = "") { inbox.unshift({ time, from, text }); if (inbox.length > 40) inbox.pop(); store.bump(); }

// 批量几何：把大量盒体/柱体合并为单个网格（顶点色），用于机场等大型程序化场景，降低绘制调用。
export class Batch {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private m = new THREE.Matrix4(); private c = new THREE.Color();
  private push(g: THREE.BufferGeometry, color: number, x: number, y: number, z: number, ry: number) {
    const n = g.index ? g.toNonIndexed() : g; this.m.makeRotationY(ry).setPosition(x, y, z); n.applyMatrix4(this.m); this.c.setHex(color);
    const p = n.attributes.position.array, q = n.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { this.pos.push(p[i], p[i + 1], p[i + 2]); this.nor.push(q[i], q[i + 1], q[i + 2]); this.col.push(this.c.r, this.c.g, this.c.b); }
  }
  box(color: number, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) { this.push(new THREE.BoxGeometry(w, h, d), color, x, y, z, ry); return this; }
  cyl(color: number, r: number, h: number, x: number, y: number, z: number, seg = 10, r2 = r) { this.push(new THREE.CylinderGeometry(r2, r, h, seg), color, x, y, z, 0); return this; }
  geo(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, ry = 0) { this.push(g, color, x, y, z, ry); return this; }
  get empty() { return !this.pos.length; }
  geometry() { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3)); return g; }
  mesh(mat: THREE.Material) { const m = new THREE.Mesh(this.geometry(), mat); m.frustumCulled = false; return m; }
}
export const MAT = {
  solid: () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  glow: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
  glass: () => new THREE.MeshLambertMaterial({ color: 0x9fd4ea, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
};
// 把一个由多材质小网格组成的模型合并为单个顶点色几何（可实例化）
export function mergeGroup(group: THREE.Object3D): THREE.BufferGeometry {
  group.updateMatrixWorld(true);
  const positions: number[] = [], normals: number[] = [], colors: number[] = [];
  group.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const g = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    g.applyMatrix4(node.matrixWorld);
    const material = node.material as THREE.MeshLambertMaterial;
    const color = material.color ?? new THREE.Color();
    const emission = material.emissive ?? new THREE.Color(0);
    const { position, normal } = g.attributes;
    const tint = material.vertexColors ? g.attributes.color : null;
    for (let i = 0; i < position.count; i++) {
      positions.push(position.getX(i), position.getY(i), position.getZ(i));
      if (normal) normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      else normals.push(0, 1, 0);
      colors.push(
        Math.min(1, color.r * (tint?.getX(i) ?? 1) + emission.r * 0.5),
        Math.min(1, color.g * (tint?.getY(i) ?? 1) + emission.g * 0.5),
        Math.min(1, color.b * (tint?.getZ(i) ?? 1) + emission.b * 0.5),
      );
    }
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return out;
}
// 室内补光：玩家位于室内地板（站厅/航站楼/房间）时开启的环境光
export const interiorLight = new THREE.AmbientLight(0xfff3e2, 0);
