// 分块流式加载与 LOD：近景精细几何（道路/建筑/植被/路灯），远景只保留高层建筑与大桥的低模。
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CONFIG, QualityPreset } from "../game/config";
import { HERO_REPLACE_ZONES } from "../city/assets";
import { makeMaterials } from "../city/materials";
import { palmFrond } from "../city/frond";
import { WorldData } from "./WorldData";
import { cullInstances, plantTrees, TreeBatch } from "./treeBatches";

const OX = -24576, OZ = -45056, CH = 2048;

function paint(g: THREE.BufferGeometry, col: number, sway: (y: number, x: number, z: number) => number, keepUv = false): THREE.BufferGeometry {
  const n = g.attributes.position.count, c = new Float32Array(n * 3), s = new Float32Array(n), k = new THREE.Color(col), p = g.attributes.position;
  for (let i = 0; i < n; i++) { const v = 0.85 + 0.3 * Math.abs(Math.sin(i * 12.9898)); c[i * 3] = k.r * v; c[i * 3 + 1] = k.g * v; c[i * 3 + 2] = k.b * v; s[i] = sway(p.getY(i), p.getX(i), p.getZ(i)); }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.setAttribute("sway", new THREE.BufferAttribute(s, 1));
  const out = g.index ? g.toNonIndexed() : g;
  if (!keepUv) out.deleteAttribute("uv");
  return out;
}

export function treeGeometries() {
  // 王椰叶片的局部坐标随树冠摆动，树干使用零坐标。
  const parts: THREE.BufferGeometry[] = [];
  const trunkH = 7.4;
  const trunk = new THREE.CylinderGeometry(0.14, 0.28, trunkH, 5, 4, true); trunk.translate(0, trunkH * 0.5, 0);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i), u = Math.max(0, Math.min(1, y / trunkH));
    const flare = u < 0.18 ? 1 + 0.36 * Math.pow(1 - u / 0.18, 2) : 1 + Math.sin(u * Math.PI * 10) * 0.04;
    const bend = Math.pow(u, 1.9) * 0.62;
    tp.setXYZ(i, tp.getX(i) * flare + bend, y, tp.getZ(i) * flare);
  }
  trunk.computeVertexNormals();
  parts.push(paint(trunk, 0x73614d, (y) => (y / trunkH) * 0.52));
  const sheath = new THREE.CylinderGeometry(0.19, 0.16, 1.15, 5, 1, true);
  sheath.translate(0.62, trunkH + 0.48, 0);
  parts.push(paint(sheath, 0x3d7b32, () => 0.54));
  // 树冠下方热带椰果簇（真实王椰细节）
  for (let c = 0; c < 4; c++) {
    const a = (c / 4) * Math.PI * 2 + 0.4;
    const nut = new THREE.IcosahedronGeometry(0.16, 0);
    nut.scale(0.95, 1.25, 0.95);
    nut.translate(0.62 + Math.cos(a) * 0.24, trunkH + 0.35, Math.sin(a) * 0.24);
    parts.push(paint(nut, c % 2 === 0 ? 0x5d7a2b : 0x7b5c30, () => 0.50));
  }
  const layers: [number, number, number, number, number][] = [
    [5, 4.65, 0.94, 0.93, 0.12], // 下层垂弧大椰叶
    [4, 3.85, 1.35, 0.48, 0.68], // 中层舒展主叶
    [3, 2.75, 1.85, 0.10, 1.18], // 顶层新生嫩叶
  ];
  let frondIdx = 0;
  for (const [count, len, lift, droop, phase] of layers) {
    for (let i = 0; i < count; i++) {
      const f = palmFrond(len * (0.95 + 0.05 * Math.cos(i * 7)), 0.66, lift, droop * 2.65);
      f.rotateY((i / count) * Math.PI * 2 + phase);
      f.translate(0.62, trunkH + 0.92, 0);
      const col = frondIdx++ % 3 === 0 ? 0x314529 : frondIdx % 2 ? 0x465a2a : 0x647432;
      parts.push(paint(f, col, (_y, x, z) => 0.55 + Math.hypot(x - 0.62, z) * 0.16, true));
    }
  }
  for (const part of parts) {
    if (!part.hasAttribute("uv")) {
      part.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(part.attributes.position.count * 2), 2));
    }
  }
  const palm = mergeGeometries(parts)!;
  // 闽南大榕树（粗壮板根树干 + 分叉主枝 + 垂挂气根 + 多层次舒展绿冠）
  const b: THREE.BufferGeometry[] = [];
  const bt = new THREE.CylinderGeometry(0.20, 0.36, 3.1, 5, 2, true); bt.translate(0, 1.55, 0);
  const btp = bt.attributes.position;
  for (let i = 0; i < btp.count; i++) {
    const y = btp.getY(i), u = Math.max(0, Math.min(1, y / 3.1));
    const a = Math.atan2(btp.getZ(i), btp.getX(i));
    const buttress = u < 0.28 ? 1 + 0.42 * Math.pow(1 - u / 0.28, 2) * (0.65 + 0.35 * Math.cos(a * 3)) : 1;
    btp.setXYZ(i, btp.getX(i) * buttress + Math.sin(u * Math.PI) * 0.16, y, btp.getZ(i) * buttress);
  }
  bt.computeVertexNormals();
  b.push(paint(bt, 0x5c4c3d, (y) => (y / 3.1) * 0.14));
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.35;
    const limb = new THREE.CylinderGeometry(0.08, 0.15, 2.15, 4, 1, true);
    limb.translate(0, 1.0, 0); limb.rotateZ(0.58); limb.rotateY(a); limb.translate(0.08, 2.6, 0);
    b.push(paint(limb, 0x5c4c3d, () => 0.18));
    const root = new THREE.CylinderGeometry(0.025, 0.032, 2.4, 3, 1, true);
    root.translate(Math.cos(a) * 1.35, 2.25, Math.sin(a) * 1.35);
    b.push(paint(root, 0x6b5a46, (y) => 0.25 + Math.max(0, 3.4 - y) * 0.18));
  }
  const banyanLobes: [number, number, number, number, number, number][] = [
    [0.0, 5.25, 0.0, 2.65, 0.64, 0x4b8732],
    [1.65, 4.35, 0.85, 2.05, 0.58, 0x3b712a],
    [-1.60, 4.45, 0.95, 2.00, 0.58, 0x3f782d],
    [0.15, 4.25, -1.75, 2.05, 0.56, 0x356826],
    [-1.15, 4.20, -1.15, 1.75, 0.55, 0x316224],
    [0.35, 5.85, 0.15, 1.85, 0.52, 0x56963a],
  ];
  for (const [lx, ly, lz, lr, sy, col] of banyanLobes) {
    const s = new THREE.IcosahedronGeometry(lr, 1);
    const sp = s.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const vx = sp.getX(i), vy = sp.getY(i), vz = sp.getZ(i);
      const bump = 1 + 0.18 * Math.sin(vx * 2.3 + vz * 1.7 + lx) * Math.cos(vy * 2.4 + lz);
      const flatBot = vy < 0 ? 0.72 : 1.0;
      sp.setXYZ(i, vx * bump, vy * sy * bump * flatBot, vz * bump);
    }
    s.translate(lx, ly, lz); s.computeVertexNormals();
    b.push(paint(s, col, (yy) => 0.34 + Math.max(0, yy - 3.0) * 0.10));
  }
  const broad = mergeGeometries(b)!;
  // 厦门市树·凤凰木（斜展分叉主枝 + 多簇错落有机羽叶冠 + 繁密层次凤凰花序团，彻底告别扁圆盘感）
  const ph: THREE.BufferGeometry[] = [];
  const pt = new THREE.CylinderGeometry(0.15, 0.26, 3.4, 5, 2, true); pt.translate(0, 1.7, 0);
  const ptp = pt.attributes.position;
  for (let i = 0; i < ptp.count; i++) {
    const y = ptp.getY(i), u = Math.max(0, Math.min(1, y / 3.4));
    ptp.setXYZ(i, ptp.getX(i) + Math.pow(u, 1.6) * 0.38, y, ptp.getZ(i));
  }
  pt.computeVertexNormals();
  ph.push(paint(pt, 0x6a5c4e, (y) => (y / 3.4) * 0.16));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.45;
    const limb = new THREE.CylinderGeometry(0.065, 0.125, 2.65, 4, 1, true);
    limb.translate(0, 1.25, 0); limb.rotateZ(0.76); limb.rotateY(a); limb.translate(0.32, 2.95, 0);
    ph.push(paint(limb, 0x6a5c4e, () => 0.20));
  }
  const sculptCluster = (lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, col: number, seed: number, swayBase: number) => {
    const s = new THREE.IcosahedronGeometry(1.0, 1);
    const sp = s.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const vx = sp.getX(i), vy = sp.getY(i), vz = sp.getZ(i);
      const n1 = Math.sin(vx * 3.1 + seed) * Math.cos(vz * 2.7 - seed * 0.6);
      const n2 = Math.sin(vy * 3.8 + vx * 2.1 + seed * 1.3);
      const ruffle = 1.0 + 0.22 * n1 + 0.10 * n2;
      const bot = vy < 0 ? 0.68 : 1.0;
      sp.setXYZ(i, vx * rx * ruffle, vy * ry * ruffle * bot, vz * rz * ruffle);
    }
    s.translate(lx, ly, lz);
    s.computeVertexNormals();
    ph.push(paint(s, col, (yy) => swayBase + Math.max(0, yy - 3.4) * 0.12));
  };
  const phoenixGreen: [number, number, number, number, number, number, number][] = [
    [ 0.25, 4.85,  0.05, 2.15, 0.92, 2.05, 0x428232],
    [ 2.05, 4.55,  0.95, 1.85, 0.82, 1.70, 0x3a772b],
    [-1.65, 4.65,  1.10, 1.78, 0.80, 1.72, 0x488c35],
    [ 0.15, 4.50, -1.95, 1.88, 0.80, 1.76, 0x377229],
    [ 1.65, 4.70, -1.35, 1.55, 0.72, 1.50, 0x418030],
    [-1.75, 4.45, -1.15, 1.62, 0.74, 1.55, 0x366f28],
    [ 0.60, 5.30,  1.45, 1.48, 0.68, 1.42, 0x4e943a],
  ];
  phoenixGreen.forEach(([lx, ly, lz, rx, ry, rz, col], idx) => sculptCluster(lx, ly, lz, rx, ry, rz, col, idx * 1.9 + 0.7, 0.36));
  const phoenixBlooms: [number, number, number, number, number, number, number][] = [
    [ 0.45, 5.58,  0.10, 1.42, 0.64, 1.38, 0xe83c24],
    [ 2.25, 5.15,  0.98, 1.24, 0.58, 1.18, 0xf45d26],
    [-1.48, 5.28,  1.22, 1.18, 0.56, 1.14, 0xdf311e],
    [ 0.10, 5.12, -2.02, 1.26, 0.58, 1.20, 0xf04c24],
    [ 1.68, 5.32, -1.25, 1.05, 0.52, 1.02, 0xff6b2e],
    [-1.62, 5.08, -1.05, 1.08, 0.52, 1.04, 0xe53a22],
    [ 0.85, 5.75,  1.32, 0.96, 0.48, 0.94, 0xf65624],
  ];
  phoenixBlooms.forEach(([lx, ly, lz, rx, ry, rz, col], idx) => sculptCluster(lx, ly, lz, rx, ry, rz, col, idx * 2.7 + 4.1, 0.44));
  const phoenix = mergeGeometries(ph)!;
  // 山林（相思树/马尾松双层柔化绿冠），轻面数
  const fgs: THREE.BufferGeometry[] = [];
  const ft = new THREE.CylinderGeometry(0.14, 0.22, 3.4, 4, 1, true); ft.translate(0, 1.7, 0); fgs.push(paint(ft, 0x4d4033, () => 0.08));
  const fc1 = new THREE.SphereGeometry(2.45, 5, 3); fc1.scale(1.0, 0.85, 1.0); fc1.translate(0, 4.9, 0); fgs.push(paint(fc1, 0x2c5725, (yy) => 0.25 + Math.max(0, yy - 3) * 0.06));
  const fc2 = new THREE.SphereGeometry(1.75, 5, 3); fc2.scale(1.0, 0.95, 1.0); fc2.translate(0.25, 6.7, -0.15); fgs.push(paint(fc2, 0x3b6e2d, (yy) => 0.32 + Math.max(0, yy - 3) * 0.06));
  const forest = mergeGeometries(fgs)!;
  // 滨海现代弧臂路灯（底座石墩 + 锥形金属杆 + 优雅弧形悬臂 + 流线灯罩 + 暖光玻璃）
  const lg: THREE.BufferGeometry[] = [];
  const base = new THREE.CylinderGeometry(0.15, 0.21, 0.72, 5, 1, false); base.translate(0, 0.36, 0); lg.push(paint(base, 0x4b5159, () => 0));
  const pole = new THREE.CylinderGeometry(0.062, 0.11, 7.6, 5, 1, true); pole.translate(0, 4.5, 0); lg.push(paint(pole, 0x767d86, () => 0));
  for (let s = 0; s < 3; s++) {
    const a0 = (s / 3) * (Math.PI * 0.45), a1 = ((s + 1) / 3) * (Math.PI * 0.45), am = (a0 + a1) * 0.5;
    const seg = new THREE.CylinderGeometry(0.048, 0.055, 0.72, 4, 1, true);
    seg.rotateX(am);
    seg.translate(0, 8.2 + Math.sin(am) * 0.45, (s + 0.5) * 0.58);
    lg.push(paint(seg, 0x7a828c, () => 0));
  }
  const cowl = new THREE.BoxGeometry(0.36, 0.10, 0.78); cowl.translate(0, 8.38, 1.95); lg.push(paint(cowl, 0x4b535c, () => 0));
  const head = new THREE.BoxGeometry(0.30, 0.09, 0.66); head.translate(0, 8.30, 1.95); lg.push(paint(head, 0xffdfa8, () => -1));
  const lamp = mergeGeometries(lg)!;
  // 远景轻量化树冠 LOD（> 460 m 自动切换，单株 18~28 面，削减 12x 远景植被三角面同时保持全岛浓密绿意）
  const mkFar = (trunkH: number, trunkCol: number, crownY: number, rx: number, ry: number, crownCol: number, accentCol?: number) => {
    const ps: THREE.BufferGeometry[] = [];
    const tr = new THREE.CylinderGeometry(0.16, 0.24, trunkH, 4, 1, true); tr.translate(0, trunkH * 0.5, 0);
    ps.push(paint(tr, trunkCol, (y) => (y / trunkH) * 0.18));
    const cr = new THREE.OctahedronGeometry(rx, 0); cr.scale(1, ry / rx, 1); cr.translate(0, crownY, 0);
    ps.push(paint(cr, crownCol, () => 0.45));
    if (accentCol !== undefined) {
      const ac = new THREE.OctahedronGeometry(rx * 0.72, 0); ac.scale(1.15, (ry * 0.45) / rx, 1.15); ac.translate(0.15, crownY + ry * 0.42, 0);
      ps.push(paint(ac, accentCol, () => 0.55));
    }
    return mergeGeometries(ps)!;
  };
  const palmFar = mkFar(7.6, 0x73614d, 8.5, 3.1, 1.5, 0x43822c);
  const broadFar = mkFar(3.2, 0x5c4c3d, 4.7, 3.2, 1.9, 0x3d752b);
  const forestFar = mkFar(3.4, 0x4d4033, 5.4, 2.5, 2.3, 0x316027);
  const phoenixFar = mkFar(3.4, 0x6a5c4e, 4.8, 3.3, 1.25, 0x438432, 0xec4823);
  return { palm, broad, forest, phoenix, palmFar, broadFar, forestFar, phoenixFar, lamp };
}

interface IndexSections { sectionSize: number; bounds: Float32Array }
interface BuildingSection {
  mesh: THREE.Mesh;
  fullCount: number;
  trimCount: number;
  detailed: boolean;
  sections?: IndexSections;
}
interface RoadSection extends IndexSections {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
}
interface Chunk { ck: number; id: number; lod: "near" | "far"; group: THREE.Group; state: "loading" | "ready"; buildings?: BuildingSection[]; farBounds?: THREE.Box3; road?: RoadSection; lampMesh?: THREE.InstancedMesh; trees?: TreeBatch[] }
// A 5×5 sector uses at most 25 bits, one per non-empty chunk in the worker's ordered stream.
const HLOD_SECTOR_SIZE = 5;
const HLOD_SECTORS_PER_AXIS = 30 / HLOD_SECTOR_SIZE;
interface HlodRange { ck: number; bit: number; start: number; end: number; bounds: THREE.Box3 }
interface HlodSector {
  mesh: THREE.InstancedMesh;
  ranges: HlodRange[];
  coverageMask: number;
  mask: number;
}

function createHlodBoxGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  // HLOD_V turns +X and +Z to the camera-facing sides. Keep the roof in its original order.
  const indices = geometry.index!.array;
  const visibleFaces = new Uint16Array(18);
  for (const face of [0, 2, 4]) {
    visibleFaces.set(indices.subarray(face * 6, face * 6 + 6), face * 3);
  }
  geometry.clearGroups();
  geometry.setIndex(new THREE.BufferAttribute(visibleFaces, 1));
  return geometry;
}

export class Chunks {
  group = new THREE.Group(); mats = makeMaterials(); geos = treeGeometries();
  private roadBounds = new THREE.Box3();
  private roadMergeGap = 6 * 512;
  private buildingMaterials = [this.mats.bld];
  private sharedGeos = new Set<THREE.BufferGeometry>(Object.values(this.geos));
  private nearTreeGeos = [this.geos.palm, this.geos.broad, this.geos.forest, this.geos.phoenix];
  private farTreeGeos = [this.geos.palmFar, this.geos.broadFar, this.geos.forestFar, this.geos.phoenixFar];
  stats = { near: 0, far: 0, pending: 0, tris: 0, lastBuildMs: 0, hlod: 0 };
  private workers: Worker[] = []; private busy: number[] = []; private chunks = new Map<string, Chunk>(); private queue: { ck: number; lod: "near" | "far"; d: number }[] = [];
  private reqId = 0; private readyCount = 0; private lastKey = "";
  private hlodSectors: HlodSector[] = []; private hlodData: Float32Array | null = null; private hlodDirty = false; private hlodRequested = false;
  private hlodBoxGeo = createHlodBoxGeometry();
  private hlodTmpM = new THREE.Matrix4(); private hlodTmpQ = new THREE.Quaternion(); private hlodTmpS = new THREE.Vector3(); private hlodTmpP = new THREE.Vector3(); private hlodUp = new THREE.Vector3(0, 1, 0); private hlodCol = new THREE.Color();
  constructor(private world: WorldData, private q: QualityPreset) {
    // 单一零装箱极速 Worker（相比双 Worker 直接省去一份完整 18.3MB 城市包与 JS 堆内存）
    const w = new Worker(new URL("./chunk.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e) => this.onMessage(0, e.data);
    // 合并重点地标替换区 + 未完全覆盖的 GLB 中心净空 + 10 处滨海观景亭净空，防止程序化建筑/树木/路灯穿模
    const extraReplaceZones: [number, number, number][] = [
      [-862, 8500, 26],     // 南普陀寺大雄宝殿中心
      [2064, 10178, 16],    // 曾厝垵文创村牌坊中心
      [1125, 5501, 68],     // 厦门火车站南站房主体
      [-3175, -13263, 95],  // 厦门北站主体
      [2222, 8085, 38],     // 上李水库公园大坝与亭台
    ];
    for (const sp of world.city.spots ?? []) {
      const a = (sp.seawardAzimuth * Math.PI) / 180;
      extraReplaceZones.push([sp.x + Math.sin(a) * 6, sp.z - Math.cos(a) * 6, 14]);
    }
    const replaceZones: [number, number, number][] = [...HERO_REPLACE_ZONES, ...extraReplaceZones];
    w.postMessage({ type: "init", base: CONFIG.dataBase, version: world.version, cacheDb: CONFIG.cacheDb, trees: world.city.trees, treeRows: world.city.treeRows, replaceZones });
    this.workers.push(w); this.busy.push(1);
  }
  setQuality(q: QualityPreset) {
    if (q.treeDensity !== this.q.treeDensity) {
      for (const [key, chunk] of this.chunks) {
        if (chunk.lod !== "near") continue;
        this.dispose(chunk);
        this.chunks.delete(key);
      }
    }
    this.q = q;
    this.lastKey = "";
  }
  get ready() { return this.readyCount >= 1; }
  nearReady(x: number, z: number) { const c = this.chunks.get(`n${this.ckOf(x, z)}`); return !!c && c.state === "ready"; }
  private ckOf(x: number, z: number) { return Math.floor((z - OZ) / CH) * 30 + Math.floor((x - OX) / CH); }

  update(cam: THREE.Vector3, px: number, pz: number, frustum?: THREE.Frustum) {
    this.mats.glow.uniforms.uPx.value = window.innerHeight;
    const key = `${Math.floor(px / 256)},${Math.floor(pz / 256)}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      const want = new Map<string, { ck: number; lod: "near" | "far"; d: number }>();
      const rr = Math.ceil(this.q.farRadius / CH) + 1, ccx = Math.floor((px - OX) / CH), ccz = Math.floor((pz - OZ) / CH);
      for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
        const cx = ccx + dx, cz = ccz + dz; if (cx < 0 || cz < 0 || cx >= 30 || cz >= 30) continue;
        const mx = Math.max(OX + cx * CH, Math.min(px, OX + (cx + 1) * CH)), mz = Math.max(OZ + cz * CH, Math.min(pz, OZ + (cz + 1) * CH)), d = Math.hypot(mx - px, mz - pz), ck = cz * 30 + cx;
        if (d < this.q.nearRadius) want.set(`n${ck}`, { ck, lod: "near", d });
        if (d < this.q.farRadius && d > this.q.nearRadius - 500) want.set(`f${ck}`, { ck, lod: "far", d: d + 1500 });
      }
      for (const [k, c] of this.chunks) {
        if (want.has(k)) continue;
        const cx = c.ck % 30, cz = (c.ck / 30) | 0, mx = Math.max(OX + cx * CH, Math.min(px, OX + (cx + 1) * CH)), mz = Math.max(OZ + cz * CH, Math.min(pz, OZ + (cz + 1) * CH));
        const distance = Math.hypot(mx - px, mz - pz);
        const covered = c.lod === "far" && distance < this.q.nearRadius - 750 && this.chunks.get(`n${c.ck}`)?.state === "ready";
        if (covered || distance > (c.lod === "near" ? this.q.nearRadius : this.q.farRadius) * 1.12 + 120) { this.dispose(c); this.chunks.delete(k); }
      }
      this.queue = [...want.entries()].filter(([k]) => !this.chunks.has(k)).map(([, v]) => v).sort((a, b) => a.d - b.d);
    }
    for (let i = 0; i < this.workers.length; i++) {
      while (this.busy[i] < 3 && this.queue.length) {
        const job = this.queue.shift()!, k = (job.lod === "near" ? "n" : "f") + job.ck;
        if (this.chunks.has(k)) continue;
        const id = ++this.reqId;
        this.chunks.set(k, { ck: job.ck, id, lod: job.lod, group: new THREE.Group(), state: "loading" });
        this.busy[i]++;
        this.workers[i].postMessage({ type: "build", id, ck: job.ck, lod: job.lod, opt: { treeDensity: this.q.treeDensity, forest: true } });
      }
    }
    // 近景就绪的分块隐藏其远景低模，避免重复绘制
    let near = 0, far = 0;
    const shMaxBld = this.q.shadows && cam.y < 420 ? this.q.shadowRadius * 1.85 + 20 : -1;
    for (const [k, c] of this.chunks) {
      if (c.state !== "ready") continue;
      if (c.lod === "far") {
        const covered = this.chunks.get(`n${c.ck}`)?.state === "ready";
        c.group.visible = !covered && (!frustum || !c.farBounds || frustum.intersectsBox(c.farBounds));
        far++;
      } else {
        near++;
        const cx = c.ck % 30, cz = (c.ck / 30) | 0;
        const mx = Math.max(OX + cx * CH, Math.min(cam.x, OX + (cx + 1) * CH)), mz = Math.max(OZ + cz * CH, Math.min(cam.z, OZ + (cz + 1) * CH));
        const cd = Math.hypot(mx - cam.x, mz - cam.z);
        if (c.road && frustum) this.updateRoadSections(c.road, frustum);
        if (c.lampMesh) {
          if (cd < 950) cullInstances(c.lampMesh, frustum);
          else c.lampMesh.visible = false;
        }
        if (c.trees) for (const batch of c.trees) batch.update(cam, this.q.shadows, frustum);
        if (c.buildings) for (const building of c.buildings) {
          const { mesh, fullCount, trimCount, sections } = building;
          const geometry = mesh.geometry;
          const bounds = mesh.geometry.boundingBox!;
          const distance = bounds.distanceToPoint(cam);
          mesh.castShadow = distance <= shMaxBld;
          // Off-camera casters can still shade visible streets.
          mesh.visible = mesh.castShadow || !frustum || frustum.intersectsBox(bounds);
          if (trimCount) building.detailed = distance < (building.detailed ? 580 : 500);
          const { start } = geometry.drawRange;
          const count = building.detailed ? fullCount : fullCount - trimCount;
          geometry.drawRange.count = count;
          if (!sections) continue;
          // Shadow passes use the same groups as the main view. Preserve the caster's entire LOD range.
          if (mesh.castShadow || !frustum) {
            const range = geometry.groups[0];
            if (range) { range.start = start; range.count = count; }
            else geometry.addGroup(start, count, 0);
            geometry.groups.length = 1;
          } else if (mesh.visible) {
            mesh.visible = this.updateIndexGroups(geometry, sections, start, start + count, 3 * 1024, frustum);
          }
        }
      }
    }
    if (this.hlodData && (frustum || this.hlodDirty)) this.syncHlodVisibility(frustum);
    this.stats.near = near; this.stats.far = far; this.stats.pending = this.queue.length + this.busy.reduce((a, b) => a + b, 0);
  }

  private updateRoadSections(road: RoadSection, frustum: THREE.Frustum) {
    const geometry = road.mesh.geometry;
    road.mesh.visible = this.updateIndexGroups(geometry, road, 0, geometry.index!.count, this.roadMergeGap, frustum);
  }

  private updateIndexGroups(geometry: THREE.BufferGeometry, { bounds, sectionSize }: IndexSections,
    first: number, last: number, mergeGap: number, frustum: THREE.Frustum) {
    let groupCount = 0;
    let previous: THREE.BufferGeometry["groups"][number] | undefined;
    for (let start = first, offset = 0; start < last; start += sectionSize, offset += 6) {
      this.roadBounds.min.fromArray(bounds, offset);
      this.roadBounds.max.fromArray(bounds, offset + 3);
      if (!frustum.intersectsBox(this.roadBounds)) continue;
      const end = Math.min(start + sectionSize, last);
      // Retain short invisible gaps to limit draw calls while preserving index order.
      if (previous && start - previous.start - previous.count <= mergeGap) {
        previous.count = end - previous.start;
        continue;
      }
      const group = geometry.groups[groupCount];
      if (group) {
        group.start = start;
        group.count = end - start;
      } else {
        geometry.addGroup(start, end - start, 0);
      }
      previous = geometry.groups[groupCount++];
    }
    geometry.groups.length = groupCount;
    return groupCount > 0;
  }

  private dispose(c: Chunk) {
    this.group.remove(c.group);
    c.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry && !this.sharedGeos.has(m.geometry)) m.geometry.dispose(); if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    this.hlodDirty = true;
  }

  private syncHlodVisibility(frustum?: THREE.Frustum) {
    const d = this.hlodData!;
    if (this.hlodDirty) {
      // Coverage depends on streaming only. A camera turn must never change the fallback count.
      this.hlodDirty = false;
      this.stats.hlod = 0;
      for (const sector of this.hlodSectors) {
        sector.coverageMask = 0;
        for (const { ck, bit, start, end } of sector.ranges) {
          if (this.chunks.get(`n${ck}`)?.state === "ready" || this.chunks.get(`f${ck}`)?.state === "ready") continue;
          sector.coverageMask |= bit;
          this.stats.hlod += (end - start) / 11;
        }
      }
    }
    for (const sector of this.hlodSectors) {
      const { ranges, mesh } = sector;
      let mask = sector.coverageMask;
      if (frustum && mask) {
        for (const { bit, bounds } of ranges) {
          if ((mask & bit) && !frustum.intersectsBox(bounds)) mask &= ~bit;
        }
      }
      if (mask !== sector.mask) {
        sector.mask = mask;
        mesh.count = 0;
        for (const { bit, start, end } of ranges) {
          if (!(mask & bit)) continue;
          for (let offset = start; offset < end; offset += 11) {
            const height = d[offset + 4];
            this.hlodTmpP.set(d[offset], d[offset + 1] + height * 0.5, d[offset + 2]);
            this.hlodTmpQ.setFromAxisAngle(this.hlodUp, d[offset + 6]);
            this.hlodTmpS.set(d[offset + 3], height, d[offset + 5]);
            this.hlodTmpM.compose(this.hlodTmpP, this.hlodTmpQ, this.hlodTmpS);
            mesh.setMatrixAt(mesh.count, this.hlodTmpM);
            this.hlodCol.setRGB(d[offset + 8], d[offset + 9], d[offset + 10]);
            mesh.setColorAt(mesh.count++, this.hlodCol);
          }
        }
        mesh.visible = mesh.count > 0;
        if (mesh.visible) {
          mesh.instanceMatrix.needsUpdate = true;
          mesh.instanceColor!.needsUpdate = true;
        }
      }
    }
  }

  private onMessage(wi: number, m: any) {
    if (m.type === "ready") {
      this.busy[wi] = 0; this.readyCount++;
      if (!this.hlodRequested) { this.hlodRequested = true; this.workers[wi].postMessage({ type: "skyline" }); }
      return;
    }
    if (m.type === "skyline") {
      const d: Float32Array = m.data, count = d.length / 11;
      if (count > 0) {
        const buckets = Array.from({ length: HLOD_SECTORS_PER_AXIS ** 2 }, () => ({ ranges: [] as HlodRange[], size: 0 }));
        const corner = new THREE.Vector3();
        for (let offset = 0; offset < d.length; offset += 11) {
          const ck = d[offset + 7];
          const row = Math.floor(ck / (30 * HLOD_SECTOR_SIZE));
          const column = Math.floor((ck % 30) / HLOD_SECTOR_SIZE);
          const bucket = buckets[row * HLOD_SECTORS_PER_AXIS + column];
          let range = bucket.ranges[bucket.ranges.length - 1];
          if (range?.ck !== ck) {
            range = { ck, bit: 1 << bucket.ranges.length, start: offset, end: offset, bounds: new THREE.Box3() };
            bucket.ranges.push(range);
          }
          range.end = offset + 11;
          const radius = Math.hypot(d[offset + 3], d[offset + 5]) * 0.5;
          range.bounds.expandByPoint(corner.set(d[offset] - radius, d[offset + 1], d[offset + 2] - radius));
          range.bounds.expandByPoint(corner.set(d[offset] + radius, d[offset + 1] + d[offset + 4], d[offset + 2] + radius));
          bucket.size++;
        }
        for (const { ranges, size } of buckets) {
          if (!size) continue;
          const bounds = new THREE.Box3();
          for (const range of ranges) bounds.union(range.bounds);
          const mesh = new THREE.InstancedMesh(this.hlodBoxGeo, this.mats.hlod, size);
          mesh.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
          mesh.count = 0;
          this.hlodSectors.push({ mesh, ranges, coverageMask: 0, mask: -1 });
          this.group.add(mesh);
        }
        this.hlodData = d; this.hlodDirty = true;
      }
      return;
    }
    this.busy[wi] = Math.max(0, this.busy[wi] - 1);
    const key = (m.lod === "near" ? "n" : "f") + m.ck, c = this.chunks.get(key);
    if (!c || m.id !== c.id) return;
    if (m.type === "error") { console.error("chunk build failed", m.ck, m.error); c.state = "ready"; return; }
    this.stats.lastBuildMs = m.ms;
    const cx = m.ck % 30, cz = (m.ck / 30) | 0, center = new THREE.Vector3(OX + (cx + 0.5) * CH, 60, OZ + (cz + 0.5) * CH);
    const mk = (d: any, mat: THREE.Material, attrs: [string, number][]) => {
      if (!d.index.length) return null;
      const g = new THREE.BufferGeometry();
      for (const [n, sz] of attrs) g.setAttribute(n, new THREE.BufferAttribute(d[n], sz, n === "normal" || n === "color"));
      g.setIndex(new THREE.BufferAttribute(d.index, 1));
      if (d.blocks) {
        c.buildings = [];
        for (const block of d.blocks) {
          const section = new THREE.BufferGeometry();
          for (const [name] of attrs) section.setAttribute(name, g.getAttribute(name));
          section.setIndex(g.index);
          section.setDrawRange(block.start, block.count);
          section.boundingBox = new THREE.Box3(new THREE.Vector3(block.minX, block.minY, block.minZ), new THREE.Vector3(block.maxX, block.maxY, block.maxZ));
          section.boundingSphere = section.boundingBox.getBoundingSphere(new THREE.Sphere());
          const sections: IndexSections | undefined = block.bounds ? { bounds: block.bounds, sectionSize: block.sectionSize } : undefined;
          const mesh = new THREE.Mesh(section, sections ? this.buildingMaterials : mat);
          if (sections) section.addGroup(block.start, block.count, 0);
          c.buildings.push({ mesh, fullCount: block.count, trimCount: block.trimCount, detailed: true, sections });
          c.group.add(mesh);
        }
        return null;
      }
      if (m.lod === "far") {
        g.computeBoundingBox();
        c.farBounds = g.boundingBox!;
      }
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat); c.group.add(mesh); return mesh;
    };
    mk(m.bld, this.mats.bld, [["position", 3], ["normal", 3], ["color", 3], ["fac", 3]]);
    if (m.lod === "near") {
      const r = mk(m.road, this.mats.road, [["position", 3], ["roadSize", 2], ["roadBits", 3]]);
      if (r) {
        r.renderOrder = 1;
        const mesh = r as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
        mesh.material = [this.mats.road];
        mesh.geometry.addGroup(0, mesh.geometry.index!.count, 0);
        c.road = { mesh, sectionSize: m.road.sectionSize, bounds: m.road.sectionBounds };
      }
      c.trees = plantTrees(m.trees, this.nearTreeGeos, this.farTreeGeos, this.mats.tree, c.group);
      const l: Float32Array = m.lamps, nl = l.length / 5;
      if (nl) {
        const mat = new THREE.Matrix4(), qt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), ps = new THREE.Vector3();
        const lm = new THREE.InstancedMesh(this.geos.lamp, this.mats.tree, nl), gp = new Float32Array(nl * 3), gc = new Float32Array(nl * 3);
        for (let i = 0; i < nl; i++) {
          qt.setFromAxisAngle(up, Math.atan2(l[i * 5 + 3], l[i * 5 + 4])); sc.setScalar(1); ps.set(l[i * 5], l[i * 5 + 1], l[i * 5 + 2]); mat.compose(ps, qt, sc); lm.setMatrixAt(i, mat);
          gp[i * 3] = l[i * 5] + l[i * 5 + 3] * 1.95; gp[i * 3 + 1] = l[i * 5 + 1] + 8.25; gp[i * 3 + 2] = l[i * 5 + 2] + l[i * 5 + 4] * 1.95; gc[i * 3] = 1; gc[i * 3 + 1] = 0.76; gc[i * 3 + 2] = 0.44;
        }
        lm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // The renderer also uses this center to sort opaque batches at equal depth.
        lm.boundingSphere = new THREE.Sphere(center, 1700);
        c.lampMesh = lm;
        c.group.add(lm);
        const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(gp, 3)); pg.setAttribute("gcol", new THREE.BufferAttribute(gc, 3)); pg.boundingSphere = new THREE.Sphere(center, 1700);
        const pts = new THREE.Points(pg, this.mats.glow); pts.renderOrder = 8; c.group.add(pts);
      }
    }
    c.state = "ready"; this.group.add(c.group); this.hlodDirty = true;
  }
}
