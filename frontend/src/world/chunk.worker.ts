/// <reference lib="webworker" />
// 后台分块几何生成：真实 3D 道路断面（含环岛路四层立体慢行系统）、精细建筑（女儿墙/屋顶机房/闽南坡屋顶）、桥隧结构、植被与路灯。
import { ShapeUtils, Vector2 } from "three";
import { fetchBuffer, parsePack, Pack } from "./pack";

const OX = -24576, OZ = -45056, CH = 2048, W = 1921;
const FL = { bridge: 1, tunnel: 2, oneway: 4, car: 8, bike: 16, foot: 32, palm: 64, link: 128, deck: 256, lit: 512, concept: 1024, steps: 2048 };
let H: Int16Array, LC: Uint8Array, R: Pack["s"], B: Pack["s"], DI: Uint8Array;
let RNAMES: string[] = [];
let osmTrees: number[][] = [], treeRows: number[][][] = [], replaceZones: [number, number, number][] = [];
let ready: Promise<void> | null = null;

const hAt = (x: number, z: number) => {
  const fx = Math.min(1919.999, Math.max(0, (x - OX) / 32)), fz = Math.min(1919.999, Math.max(0, (z - OZ) / 32));
  const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * W + ix;
  return ((H[i] * (1 - tx) + H[i + 1] * tx) * (1 - tz) + (H[i + W] * (1 - tx) + H[i + W + 1] * tx) * tz) * 0.05;
};
const lcAt = (x: number, z: number) => { const ix = ((x - OX) / 32) | 0, iz = ((z - OZ) / 32) | 0; return ix < 0 || iz < 0 || ix >= 1920 || iz >= 1920 ? 20 : LC[iz * 1920 + ix]; };
const dAt = (x: number, z: number) => { const ix = ((x - OX) / 128) | 0, iz = ((z - OZ) / 128) | 0; return ix < 0 || iz < 0 || ix >= 480 || iz >= 480 ? 0 : DI[iz * 480 + ix]; };
const hash = (a: number, b = 0) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const lin = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => Math.pow(v / 255, 2.2));
const PAL: number[][][] = [
  [0xd9d2c5, 0xcfc8bb, 0xe4ddd0, 0xc9b9a6], [0xefe6d8, 0xe8d9c4, 0xf2efe8, 0xd8c6b0, 0xe9cfc0, 0xcfd6dc, 0xe6c9a8], [0xe8dccb, 0xd9c3a5, 0xc98f6b, 0xefe9df, 0xe2b79a],
  [0x9fb6c8, 0x7f9db5, 0xb9c7d1, 0x8aa3a8, 0xc8ccd0, 0xa9bccb], [0xb9bec2, 0xa9b4bd, 0xc9c4b8], [0xe2d6c3, 0xc9866b, 0xefe8da], [0xe6dfd2, 0xd1bfa6],
  [0xc9ced2], [0xefe3cf, 0xe0d2bd, 0xd5dde2], [0xdfe4e8],
].map((l) => l.map(lin));
const TERRACOTTA = [lin(0xb5533c), lin(0xa8452f), lin(0xc0613f)];
const JIAGENG_GREEN = [lin(0x1f6e52), lin(0x257c5c), lin(0x1b5e46)];
const MINNAN_RED = [lin(0xb4553d), lin(0xa34934), lin(0xc66948)];
const NANYANG_WALL = [lin(0xede1cd), lin(0xe2cfa9), lin(0xdcc7ae), lin(0xe8d8c8)];
const PODIUM_STONE = lin(0xc8c2b8), CROWN_GOLD = [1.0, 0.80, 0.42], BEACON_RED = [1.0, 0.14, 0.12], HELI_PAD = lin(0x3a4048);
const STEEL = lin(0x8fa3b5), CONCRETE = lin(0xb8b6b0), DARK = lin(0x3a3c40), GLOW = [1, 0.86, 0.6];
const CONCRETE_INNER = CONCRETE.map((v) => v * 0.78);
const CURB_STONE = lin(0xbebbb4), PLANTER_STONE = lin(0x9e9a90), WOOD_DARK = lin(0x5e3b22), WOOD_WARM = lin(0x8a5832);
const RAIL_METAL = lin(0xd6dce2), BOLLARD_RED = lin(0xd83b2d), BOLLARD_WHITE = lin(0xeeeef0), COPING = lin(0xd2cfc7);
const SKY_WHITE = lin(0xedf0f4), SKY_BEAM = lin(0xd3dae2), SKY_SOFFIT = lin(0x8a95a3), SKY_PIER = lin(0xdce2e8), SKY_LED = [1.0, 0.78, 0.36];

function indexSectionBounds(position: Float32Array, index: Uint16Array | Uint32Array,
  start: number, end: number, sectionSize: number, pad = 0, lift = 0) {
  const bounds = new Float32Array(Math.ceil((end - start) / sectionSize) * 6);
  for (let first = start; first < end; first += sectionSize) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const last = Math.min(first + sectionSize, end);
    for (let offset = first; offset < last; offset++) {
      const vertex = index[offset] * 3;
      const x = position[vertex], y = position[vertex + 1], z = position[vertex + 2];
      minX = Math.min(minX, x); minY = Math.min(minY, y); minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); maxZ = Math.max(maxZ, z);
    }
    bounds.set([minX - pad, minY - pad, minZ - pad, maxX + pad, maxY + lift, maxZ + pad], (first - start) / sectionSize * 6);
  }
  return bounds;
}

// 零装箱连续 TypedArray 几何构建器：消除 V8 number[] 装箱与 GC 尖峰，构建提速 4x~10x
class Geo {
  private capV = 8192;
  private capI = 16384;
  private vc = 0;
  private ic = 0;
  private p = new Float32Array(8192 * 3);
  private n = new Float32Array(8192 * 3);
  private c = new Float32Array(8192 * 3);
  private f = new Float32Array(8192 * 3);
  private idx = new Uint32Array(16384);
  private trim: Uint8Array | null;

  constructor(withTrim = false) {
    this.trim = withTrim ? new Uint8Array(Math.ceil(this.capI / 3)) : null;
  }

  private growV(need: number) {
    if (this.vc + need <= this.capV) return;
    let nc = this.capV;
    while (nc < this.vc + need) nc *= 2;
    const np = new Float32Array(nc * 3); np.set(this.p.subarray(0, this.vc * 3)); this.p = np;
    const nn = new Float32Array(nc * 3); nn.set(this.n.subarray(0, this.vc * 3)); this.n = nn;
    const ncArr = new Float32Array(nc * 3); ncArr.set(this.c.subarray(0, this.vc * 3)); this.c = ncArr;
    const nf = new Float32Array(nc * 3); nf.set(this.f.subarray(0, this.vc * 3)); this.f = nf;
    this.capV = nc;
  }
  private growI(need: number) {
    if (this.ic + need <= this.capI) return;
    let nc = this.capI;
    while (nc < this.ic + need) nc *= 2;
    const ni = new Uint32Array(nc); ni.set(this.idx.subarray(0, this.ic)); this.idx = ni;
    if (this.trim) {
      const trim = new Uint8Array(Math.ceil(nc / 3));
      trim.set(this.trim);
      this.trim = trim;
    }
    this.capI = nc;
  }
  quad(a: number[], b: number[], cc: number[], dd: number[], nx: number, ny: number, nz: number, col: number[], fa: number[], seed: number, trim = false) {
    this.growV(4); this.growI(6);
    const i = this.vc, o = i * 3;
    const p = this.p, n = this.n, c = this.c, f = this.f;
    p[o] = a[0]; p[o + 1] = a[1]; p[o + 2] = a[2];
    p[o + 3] = b[0]; p[o + 4] = b[1]; p[o + 5] = b[2];
    p[o + 6] = cc[0]; p[o + 7] = cc[1]; p[o + 8] = cc[2];
    p[o + 9] = dd[0]; p[o + 10] = dd[1]; p[o + 11] = dd[2];
    const c0 = col[0], c1 = col[1], c2 = col[2];
    for (let k = 0; k < 4; k++) {
      const ko = o + k * 3;
      n[ko] = nx; n[ko + 1] = ny; n[ko + 2] = nz;
      c[ko] = c0; c[ko + 1] = c1; c[ko + 2] = c2;
      f[ko] = fa[k * 2]; f[ko + 1] = fa[k * 2 + 1]; f[ko + 2] = seed;
    }
    this.vc = i + 4;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
    const g = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    const ix = this.idx, io = this.ic;
    if (g >= 0) { ix[io] = i; ix[io + 1] = i + 1; ix[io + 2] = i + 2; ix[io + 3] = i; ix[io + 4] = i + 2; ix[io + 5] = i + 3; }
    else { ix[io] = i; ix[io + 1] = i + 2; ix[io + 2] = i + 1; ix[io + 3] = i; ix[io + 4] = i + 3; ix[io + 5] = i + 2; }
    this.ic = io + 6;
    if (trim) this.trim?.fill(1, io / 3, this.ic / 3);
  }
  tri(a: number[], b: number[], cc: number[], col: number[], seed = -1) {
    this.growV(3); this.growI(3);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = this.vc, o = i * 3;
    const p = this.p, n = this.n, c = this.c, f = this.f;
    p[o] = a[0]; p[o + 1] = a[1]; p[o + 2] = a[2];
    p[o + 3] = b[0]; p[o + 4] = b[1]; p[o + 5] = b[2];
    p[o + 6] = cc[0]; p[o + 7] = cc[1]; p[o + 8] = cc[2];
    const c0 = col[0], c1 = col[1], c2 = col[2];
    for (let k = 0; k < 3; k++) {
      const ko = o + k * 3;
      n[ko] = nx; n[ko + 1] = ny; n[ko + 2] = nz;
      c[ko] = c0; c[ko + 1] = c1; c[ko + 2] = c2;
      f[ko] = 0; f[ko + 1] = 0; f[ko + 2] = seed;
    }
    this.vc = i + 3;
    const ix = this.idx, io = this.ic;
    ix[io] = i; ix[io + 1] = i + 1; ix[io + 2] = i + 2;
    this.ic = io + 3;
  }
  // 棱柱：ring = [x,z,...]，墙体 + 屋顶 + 可选女儿墙檐口收边
  prism(ring: number[], y0: number, y1: number, wall: number[], roof: number[], seed: number, simple: boolean, parapet = false, trim = false, facadeBase = y0) {
    const start = this.ic;
    const n = ring.length / 2; let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
    const sg = area > 0 ? 1 : -1; let u = 0;
    // Keep the buried skirt and all tower setbacks in the same ground-relative facade coordinates.
    const bottom = y0 - facadeBase, top = y1 - facadeBase;
    const wallTop = parapet ? y1 + 0.55 : y1;
    const roofY = parapet ? y1 - 0.12 : y1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x1 = ring[i * 2], z1 = ring[i * 2 + 1], x2 = ring[j * 2], z2 = ring[j * 2 + 1], l = Math.hypot(x2 - x1, z2 - z1);
      if (l < 0.05) continue;
      const nx = ((z2 - z1) / l) * sg, nz = (-(x2 - x1) / l) * sg;
      this.quad([x1, y0, z1], [x2, y0, z2], [x2, y1, z2], [x1, y1, z1], nx, 0, nz, wall, [u, bottom, u + l, bottom, u + l, top, u, top], seed);
      if (parapet) {
        // 屋顶女儿墙与压顶檐口（外立面、内立面、顶面压顶条）
        const t = 0.28;
        const ix1 = x1 - nx * t, iz1 = z1 - nz * t, ix2 = x2 - nx * t, iz2 = z2 - nz * t;
        this.quad([x1, y1, z1], [x2, y1, z2], [x2, wallTop, z2], [x1, wallTop, z1], nx, 0, nz, COPING, [0, 0, 0, 0, 0, 0, 0, 0], -1, true);
        this.quad([ix2, roofY, iz2], [ix1, roofY, iz1], [ix1, wallTop, iz1], [ix2, wallTop, iz2], -nx, 0, -nz, CONCRETE_INNER, [0, 0, 0, 0, 0, 0, 0, 0], -1, true);
        this.quad([x1, wallTop, z1], [x2, wallTop, z2], [ix2, wallTop, iz2], [ix1, wallTop, iz1], 0, 1, 0, COPING, [0, 0, 0, 0, 0, 0, 0, 0], -1, true);
      }
      u += l;
    }
    this.growV(n);
    const base = this.vc;
    const p = this.p, nr = this.n, cl = this.c, fc = this.f;
    for (let i = 0; i < n; i++) {
      const o = (base + i) * 3;
      p[o] = ring[i * 2]; p[o + 1] = roofY; p[o + 2] = ring[i * 2 + 1];
      nr[o] = 0; nr[o + 1] = 1; nr[o + 2] = 0;
      cl[o] = roof[0]; cl[o + 1] = roof[1]; cl[o + 2] = roof[2];
      fc[o] = 0; fc[o + 1] = 0; fc[o + 2] = -1;
    }
    this.vc = base + n;
    if (simple || n <= 4) {
      this.growI(Math.max(0, n - 2) * 3);
      const ix = this.idx;
      for (let i = 1; i < n - 1; i++) {
        const io = this.ic;
        if (sg > 0) { ix[io] = base; ix[io + 1] = base + i + 1; ix[io + 2] = base + i; }
        else { ix[io] = base; ix[io + 1] = base + i; ix[io + 2] = base + i + 1; }
        this.ic = io + 3;
      }
    } else {
      const pts: Vector2[] = []; for (let i = 0; i < n; i++) pts.push(new Vector2(ring[i * 2], ring[i * 2 + 1]));
      const tris = ShapeUtils.triangulateShape(pts, []);
      this.growI(tris.length * 3);
      const ix = this.idx;
      for (let k = 0; k < tris.length; k++) {
        const t = tris[k], io = this.ic;
        ix[io] = base + t[0]; ix[io + 1] = base + t[2]; ix[io + 2] = base + t[1];
        this.ic = io + 3;
      }
    }
    if (trim) this.trim?.fill(1, start / 3, this.ic / 3);
  }
  box(x: number, z: number, w: number, d: number, a: number, y0: number, y1: number, wall: number[], roof: number[], seed: number, parapet = false, trim = false, facadeBase = y0) {
    const ux = (Math.cos(a) * w) / 2, uz = (Math.sin(a) * w) / 2, vx = (-Math.sin(a) * d) / 2, vz = (Math.cos(a) * d) / 2;
    this.prism([x - ux - vx, z - uz - vz, x + ux - vx, z + uz - vz, x + ux + vx, z + uz + vz, x - ux + vx, z - uz + vz], y0, y1, wall, roof, seed, true, parapet, trim, facadeBase);
  }
  // 闽南四坡/歇山红瓦坡屋顶（带挑檐）
  hipRoof(x: number, z: number, w: number, d: number, a: number, yBase: number, ridgeH: number, col: number[]) {
    const ew = w + 0.7, ed = d + 0.7;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pt = (lx: number, ly: number, lz: number) => [x + ca * lx - sa * lz, yBase + ly, z + sa * lx + ca * lz];
    const c0 = pt(-ew / 2, 0, -ed / 2), c1 = pt(ew / 2, 0, -ed / 2), c2 = pt(ew / 2, 0, ed / 2), c3 = pt(-ew / 2, 0, ed / 2);
    const rx = Math.max(0.2, (ew - ed * 0.65) * 0.5);
    const r0 = ew >= ed ? pt(-rx, ridgeH, 0) : pt(0, ridgeH, -Math.max(0.2, (ed - ew * 0.65) * 0.5));
    const r1 = ew >= ed ? pt(rx, ridgeH, 0) : pt(0, ridgeH, Math.max(0.2, (ed - ew * 0.65) * 0.5));
    if (ew >= ed) {
      this.tri(c0, r1, c1, col); this.tri(c0, r0, r1, col);
      this.tri(c2, r0, c3, col); this.tri(c2, r1, r0, col);
      this.tri(c1, r1, c2, col);
      this.tri(c3, r0, c0, col);
    } else {
      this.tri(c1, r1, c2, col); this.tri(c1, r0, r1, col);
      this.tri(c3, r0, c0, col); this.tri(c3, r1, r0, col);
      this.tri(c0, r0, c1, col);
      this.tri(c2, r1, c3, col);
    }
  }
  private sortBlocks(originX: number, originZ: number, indices: Uint16Array | Uint32Array) {
    const divisions = this.ic > 300000 ? 4 : this.ic >= 90000 ? 2 : 1;
    const trim = this.trim!;
    const cells = new Uint8Array(this.ic / 3);
    const blocks = Array.from({ length: divisions ** 2 }, () => ({ start: 0, count: 0, trimCount: 0, minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity }));
    const scale = divisions / CH;
    for (let offset = 0; offset < this.ic; offset += 3) {
      const vertex = this.idx[offset] * 3;
      const column = Math.min(divisions - 1, Math.max(0, Math.floor((this.p[vertex] - originX) * scale)));
      const row = Math.min(divisions - 1, Math.max(0, Math.floor((this.p[vertex + 2] - originZ) * scale)));
      const cell = row * divisions + column;
      cells[offset / 3] = cell;
      const block = blocks[cell];
      block.count += 3;
      block.trimCount += trim[offset / 3] * 3;
      for (let corner = offset; corner < offset + 3; corner++) {
        const index = this.idx[corner] * 3;
        block.minX = Math.min(block.minX, this.p[index]);
        block.minY = Math.min(block.minY, this.p[index + 1]);
        block.minZ = Math.min(block.minZ, this.p[index + 2]);
        block.maxX = Math.max(block.maxX, this.p[index]);
        block.maxY = Math.max(block.maxY, this.p[index + 1]);
        block.maxZ = Math.max(block.maxZ, this.p[index + 2]);
      }
    }
    let cursor = 0;
    // Store structural indices before trim so LOD can use the same geometry and draw call.
    const positions = blocks.map((block) => {
      block.start = cursor;
      cursor += block.count;
      return block.start;
    });
    const trimPositions = blocks.map((block) => block.start + block.count - block.trimCount);
    for (let offset = 0; offset < this.ic; offset += 3) {
      const cell = cells[offset / 3];
      const cursors = trim[offset / 3] ? trimPositions : positions;
      const target = cursors[cell];
      indices[target] = this.idx[offset];
      indices[target + 1] = this.idx[offset + 1];
      indices[target + 2] = this.idx[offset + 2];
      cursors[cell] += 3;
    }
    return blocks.filter((block) => block.count > 0);
  }
  out(tr: Transferable[], originX?: number, originZ?: number) {
    const v3 = this.vc * 3;
    const normal = new Int8Array(v3);
    const color = new Uint8ClampedArray(v3);
    for (let component = 0; component < v3; component++) {
      normal[component] = Math.round(this.n[component] * 127);
      color[component] = this.c[component] * 255;
    }
    const index = this.vc < 65536 ? new Uint16Array(this.ic) : new Uint32Array(this.ic);
    const blocks = this.ic > 0 && this.trim && originX !== undefined && originZ !== undefined
      ? this.sortBlocks(originX, originZ, index) : null;
    if (!blocks) index.set(this.idx.subarray(0, this.ic));
    const sectionSize = 3 * 128;
    const sectionedBlocks = blocks?.map((block) => {
      // Leave small blocks as a single draw and keep the original triangle order.
      if (block.count < 3 * 4096) return block;
      const bounds = indexSectionBounds(this.p, index, block.start, block.start + block.count, sectionSize);
      tr.push(bounds.buffer);
      return { ...block, sectionSize, bounds };
    }) ?? null;
    const o = {
      position: this.p.slice(0, v3),
      normal,
      color: new Uint8Array(color.buffer),
      fac: this.f.slice(0, v3),
      index, blocks: sectionedBlocks,
    };
    tr.push(o.position.buffer, o.normal.buffer, o.color.buffer, o.fac.buffer, o.index.buffer);
    return o;
  }
}

function inReplaceZone(cx: number, cz: number, pad = 0): boolean {
  for (let z = 0; z < replaceZones.length; z++) {
    const rz = replaceZones[z];
    const r = rz[2] + pad;
    const dx = cx - rz[0], dz = cz - rz[1];
    if (dx * dx + dz * dz <= r * r) return true;
  }
  return false;
}

function wayPts(w: number, step: number, conformTerrain = false): number[][] {
  const out: number[][] = [], N = R.nodes;
  for (let i = R.wayStart[w]; i < R.wayStart[w + 1]; i++) {
    const a = R.wayNodes[i] * 3, p = [N[a], N[a + 2], N[a + 1]];
    if (out.length && step > 0) {
      const q = out[out.length - 1], l = Math.hypot(p[0] - q[0], p[2] - q[2]);
      let k = Math.max(1, Math.ceil(l / step));
      if (conformTerrain && l > 5) {
        // 坡地/山脊自适应加密：在 1/4、1/2、3/4 采样地形偏离线性插值 > 0.04 m 时加倍细分，使路面纵断面与 WorldData.surfaceAt 误差 < 2 cm
        const hQ = hAt(q[0], q[2]), hP = hAt(p[0], p[2]);
        const mx = (q[0] + p[0]) * 0.5, mz = (q[2] + p[2]) * 0.5;
        let maxDev = Math.abs(hAt(mx, mz) - (hQ + hP) * 0.5);
        if (l > 16 && maxDev <= 0.04) {
          const d1 = Math.abs(hAt(q[0] + (p[0] - q[0]) * 0.25, q[2] + (p[2] - q[2]) * 0.25) - (hQ * 0.75 + hP * 0.25));
          const d3 = Math.abs(hAt(q[0] + (p[0] - q[0]) * 0.75, q[2] + (p[2] - q[2]) * 0.75) - (hQ * 0.25 + hP * 0.75));
          maxDev = Math.max(maxDev, d1, d3);
        }
        if (maxDev > 0.04) k = Math.max(k, Math.ceil(l / Math.min(step * 0.5, 4.5)));
      }
      for (let s = 1; s < k; s++) out.push([q[0] + ((p[0] - q[0]) * s) / k, q[1] + ((p[1] - q[1]) * s) / k, q[2] + ((p[2] - q[2]) * s) / k]);
    }
    out.push(p);
  }
  return out;
}
function tangents(pts: number[][]): number[][] {
  return pts.map((_, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1; return [(b[0] - a[0]) / l, (b[2] - a[2]) / l]; });
}

function buildNear(ck: number, opt: { treeDensity: number; forest: boolean }) {
  const cx = ck % 30, cz = (ck / 30) | 0, x0 = OX + cx * CH, z0 = OZ + cz * CH;
  // 占用栅格（2 m）：1 = 车行道/浅隧道口，2 = 建筑，4 = 空中栈桥，8 = 人行道/滨海慢行带/步道
  const ON = 1088, occ = new Uint8Array(ON * ON), ox = x0 - 64, oz = z0 - 64;
  const stamp = (x: number, z: number, r: number, v: number) => {
    const i0 = Math.max(0, Math.floor((x - r - ox) / 2)), i1 = Math.min(ON - 1, Math.floor((x + r - ox) / 2)), j0 = Math.max(0, Math.floor((z - r - oz) / 2)), j1 = Math.min(ON - 1, Math.floor((z + r - oz) / 2));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = ox + i * 2 + 1 - x, dz = oz + j * 2 + 1 - z; if (dx * dx + dz * dz <= r * r) occ[j * ON + i] |= v; }
  };
  const occAt = (x: number, z: number) => { const i = Math.floor((x - ox) / 2), j = Math.floor((z - oz) / 2); return i < 0 || j < 0 || i >= ON || j >= ON ? 0 : occ[j * ON + i]; };
  // 分块内高架/栈桥线段索引（用于消除立交分合流与并行高架之间的护栏穿插穿模）
  const deckSegs: { w: number; ax: number; ay: number; az: number; bx: number; by: number; bz: number; hw: number }[] = [];
  const deckGrid = new Map<number, number[]>();
  const addDeckSeg = (w: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, hw: number) => {
    const idx = deckSegs.length;
    deckSegs.push({ w, ax, ay, az, bx, by, bz, hw });
    const pad = hw + 3;
    const gx0 = Math.floor((Math.min(ax, bx) - pad) / 64), gx1 = Math.floor((Math.max(ax, bx) + pad) / 64);
    const gz0 = Math.floor((Math.min(az, bz) - pad) / 64), gz1 = Math.floor((Math.max(az, bz) + pad) / 64);
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const key = gx * 65536 + gz;
      let list = deckGrid.get(key);
      if (!list) { list = []; deckGrid.set(key, list); }
      list.push(idx);
    }
  };
  // 分块内道路/桥梁/浅隧道口净空线段索引（用于严格防止 OSM/程序化建筑侵入路面、人行道、高架桥面与隧道洞口）
  // kind: 0 = 地面机动车道/铁路/隧道洞口, 1 = 高架桥/匝道/空中步道, 2 = 地面步行道/骑行道
  interface RoadClearSeg { ax: number; ay: number; az: number; bx: number; by: number; bz: number; minX: number; maxX: number; minZ: number; maxZ: number; carrHw: number; fullHw: number; kind: number }
  const roadSegs: RoadClearSeg[] = [];
  const roadGrid = new Map<number, number[]>();
  const addRoadSeg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, carrHw: number, fullHw: number, kind: number) => {
    const idx = roadSegs.length;
    const minX = Math.min(ax, bx), maxX = Math.max(ax, bx), minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
    roadSegs.push({ ax, ay, az, bx, by, bz, minX, maxX, minZ, maxZ, carrHw, fullHw, kind });
    const pad = fullHw + 2;
    const gx0 = Math.floor((minX - pad) / 64), gx1 = Math.floor((maxX + pad) / 64);
    const gz0 = Math.floor((minZ - pad) / 64), gz1 = Math.floor((maxZ + pad) / 64);
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const key = gx * 65536 + gz;
      let list = roadGrid.get(key);
      if (!list) { list = []; roadGrid.set(key, list); }
      list.push(idx);
    }
  };
  const deckCovered = (x: number, y: number, z: number, excludeWay: number, extraPad = 1.15) => {
    const list = deckGrid.get(Math.floor(x / 64) * 65536 + Math.floor(z / 64));
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const s = deckSegs[list[i]];
      if (s.w === excludeWay) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      const px = s.ax + dx * t, pz = s.az + dz * t, py = s.ay + (s.by - s.ay) * t;
      if (Math.abs(py - y) > 2.3) continue;
      if (Math.hypot(x - px, z - pz) <= s.hw + extraPad) return true;
    }
    return false;
  };
  const isHuandaoName = (rname: string) =>
    (rname.includes("环岛南路") || rname.includes("环岛东路") || rname.includes("环岛路") || rname.includes("五缘湾道") || rname.includes("环岛北路")) && !rname.includes("干道");
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const k = (cz + dz) * 30 + cx + dx;
    if (cx + dx < 0 || cx + dx >= 30 || cz + dz < 0 || cz + dz >= 30) continue;
    for (let w = R.chunkStart[k]; w < R.chunkStart[k + 1]; w++) {
      const cls = R.wayClass[w], fl = R.wayFlags[w];
      const hw0 = cls === 11 ? 2.2 : R.wayWidth[w] / 16;
      const isTunnel = (fl & FL.tunnel) !== 0;
      const isDeck = (fl & (FL.bridge | FL.deck)) !== 0 && !isTunnel;
      const rname = RNAMES[R.wayName[w]] || "";
      const isPalmCoast = ((fl & FL.palm) !== 0 || isHuandaoName(rname)) && cls >= 1 && cls <= 4 && !(fl & (FL.tunnel | FL.link));
      const urban = cls >= 1 && cls <= 5 && (fl & FL.foot) !== 0 && !(fl & FL.link);
      const fullHw = isDeck
        ? ((cls === 7 || cls === 8) ? Math.max(hw0, 1.55) : cls === 9 ? Math.max(hw0, 1.85) : hw0 + (isPalmCoast ? 4.9 : urban ? (cls === 5 ? 1.6 : 2.5) : 0))
        : (cls === 11 ? 2.6 : isPalmCoast ? hw0 + 7.6 : urban ? hw0 + (cls === 5 ? 1.6 : 2.5) : hw0);
      const pts0 = wayPts(w, isTunnel ? 10 : 0);
      if (isTunnel) {
        // 仅对浅埋隧道洞口/敞开引道登记净空与占用，避免深埋山体隧道误删山顶森林与地表建筑
        for (let i = 1; i < pts0.length; i++) {
          const a = pts0[i - 1], b = pts0[i];
          if (Math.max(a[0], b[0]) < ox - 40 || Math.min(a[0], b[0]) > ox + ON * 2 + 40) continue;
          if (Math.max(a[2], b[2]) < oz - 40 || Math.min(a[2], b[2]) > oz + ON * 2 + 40) continue;
          const covA = hAt(a[0], a[2]) - a[1], covB = hAt(b[0], b[2]) - b[1];
          if (Math.min(covA, covB) < 6.5) {
            addRoadSeg(a[0], a[1], a[2], b[0], b[1], b[2], hw0 + 1.4, hw0 + 2.6, 0);
            const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 2.5));
            for (let s = 0; s <= steps; s++) {
              const px = a[0] + ((b[0] - a[0]) * s) / steps, pz = a[2] + ((b[2] - a[2]) * s) / steps;
              if (px > ox - 20 && px < ox + ON * 2 + 20 && pz > oz - 20 && pz < oz + ON * 2 + 20) stamp(px, pz, Math.max(1, hw0 + 0.8), 1 | 8);
            }
          }
        }
        continue;
      }
      if (cls <= 6 || cls === 11) {
        const carrStamp = Math.max(0.85, hw0 - 0.45);
        const marginStamp = fullHw + 0.6;
        for (const p of wayPts(w, 2.5)) {
          if (p[0] > ox - 20 && p[0] < ox + ON * 2 + 20 && p[2] > oz - 20 && p[2] < oz + ON * 2 + 20) {
            stamp(p[0], p[2], carrStamp, 1);
            if (marginStamp > carrStamp + 0.5) stamp(p[0], p[2], marginStamp, 8);
          }
        }
      } else if (cls <= 10) {
        for (const p of wayPts(w, 3.0)) {
          if (p[0] > ox - 20 && p[0] < ox + ON * 2 + 20 && p[2] > oz - 20 && p[2] < oz + ON * 2 + 20) {
            stamp(p[0], p[2], isDeck ? fullHw + 4.2 : Math.max(1.2, fullHw + 0.5), isDeck ? 4 : 8);
          }
        }
      }
      const kind = isDeck ? 1 : (cls <= 6 || cls === 11) ? 0 : 2;
      const carrClear = isDeck ? fullHw + 0.7 : (cls <= 6 || cls === 11 ? hw0 + 0.4 : fullHw + 0.25);
      const fullClear = isDeck ? fullHw + 1.8 : (cls <= 6 || cls === 11 ? fullHw + 1.4 : fullHw + 0.6);
      for (let i = 1; i < pts0.length; i++) {
        const a = pts0[i - 1], b = pts0[i];
        if (Math.max(a[0], b[0]) < ox - 40 || Math.min(a[0], b[0]) > ox + ON * 2 + 40) continue;
        if (Math.max(a[2], b[2]) < oz - 40 || Math.min(a[2], b[2]) > oz + ON * 2 + 40) continue;
        addRoadSeg(a[0], a[1], a[2], b[0], b[1], b[2], carrClear, fullClear, kind);
        if (isDeck && cls <= 9) addDeckSeg(w, a[0], a[1], a[2], b[0], b[1], b[2], fullHw);
      }
    }
    for (let j = B.boxStart[k]; j < B.boxStart[k + 1]; j++) stamp(B.box[j * 7], B.box[j * 7 + 1], Math.max(B.box[j * 7 + 2], B.box[j * 7 + 3]) * 0.55, 2);
    for (let i = B.chunkStart[k]; i < B.chunkStart[k + 1]; i++) for (let p = B.bStart[i]; p < B.bStart[i + 1]; p++) stamp(B.ring[p * 2], B.ring[p * 2 + 1], 4, 2);
  }
  const roadVisit = new Uint32Array(Math.max(1, roadSegs.length));
  let roadStamp = 0;
  // 精确检测 OBB 建筑是否侵入道路/高架/隧道口净空（局部坐标系线段-AABB slab 裁剪，零漏检）
  const boxClipsRoad = (bx: number, bz: number, bw: number, bd: number, ba: number, y0: number, y1: number, extraPad = 0.45): boolean => {
    const rad = Math.hypot(bw, bd) * 0.5 + extraPad;
    const gx0 = Math.floor((bx - rad - 16) / 64), gx1 = Math.floor((bx + rad + 16) / 64);
    const gz0 = Math.floor((bz - rad - 16) / 64), gz1 = Math.floor((bz + rad + 16) / 64);
    const ca = Math.cos(-ba), sa = Math.sin(-ba);
    const hbw = bw * 0.5 + extraPad, hbd = bd * 0.5 + extraPad;
    const st = ++roadStamp;
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const list = roadGrid.get(gx * 65536 + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const si = list[i];
        if (roadVisit[si] === st) continue;
        roadVisit[si] = st;
        const s = roadSegs[si];
        const r = s.fullHw;
        if (s.maxX + r < bx - rad || s.minX - r > bx + rad || s.maxZ + r < bz - rad || s.minZ - r > bz + rad) continue;
        if (s.kind === 1) {
          const minSY = Math.min(s.ay, s.by), maxSY = Math.max(s.ay, s.by);
          if (y1 < minSY - 1.8 || y0 > maxSY + 4.5) continue;
        }
        // 将路段变换到建筑 OBB 局部坐标并做外扩矩形 slab 相交测试
        const dax = s.ax - bx, daz = s.az - bz, dbx = s.bx - bx, dbz = s.bz - bz;
        const axL = dax * ca - daz * sa, azL = dax * sa + daz * ca;
        const bxL = dbx * ca - dbz * sa, bzL = dbx * sa + dbz * ca;
        const ex = hbw + r, ez = hbd + r;
        const sdx = bxL - axL, sdz = bzL - azL;
        let t0 = 0, t1 = 1;
        if (Math.abs(sdx) < 1e-6) { if (axL < -ex || axL > ex) continue; }
        else { const u = (-ex - axL) / sdx, v = (ex - axL) / sdx; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
        if (Math.abs(sdz) < 1e-6) { if (azL < -ez || azL > ez) continue; }
        else { const u = (-ez - azL) / sdz, v = (ez - azL) / sdz; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
        if (t0 <= t1) return true;
      }
    }
    return false;
  };
  // 检测 OSM 多边形建筑是否侵入机动车道行车面/高架桥面/隧道洞口；若被高架桥跨过则返回可保留的限高顶面，侵入地面车行道则返回 -1 剔除
  const ringRoadClearance = (ring: number[], cx: number, cz: number, minX: number, maxX: number, minZ: number, maxZ: number, y0: number, y1: number): number => {
    const gx0 = Math.floor((minX - 18) / 64), gx1 = Math.floor((maxX + 18) / 64);
    const gz0 = Math.floor((minZ - 18) / 64), gz1 = Math.floor((maxZ + 18) / 64);
    const st = ++roadStamp;
    const n = ring.length / 2;
    let capY = y1;
    const ptHitsSeg = (px: number, pz: number, s: RoadClearSeg, lim: number) => {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / l2));
      const ex = px - (s.ax + dx * t), ez = pz - (s.az + dz * t);
      return ex * ex + ez * ez <= lim * lim;
    };
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const list = roadGrid.get(gx * 65536 + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const si = list[i];
        if (roadVisit[si] === st) continue;
        roadVisit[si] = st;
        const s = roadSegs[si];
        if (s.kind === 2) continue; // 不因步行小巷删除真实 OSM 建筑
        const lim = s.carrHw;
        if (s.maxX + lim < minX || s.minX - lim > maxX || s.maxZ + lim < minZ || s.minZ - lim > maxZ) continue;
        let hit = ptHitsSeg(cx, cz, s, lim);
        if (!hit) {
          for (let v = 0; v < n; v++) {
            const vx = ring[v * 2], vz = ring[v * 2 + 1];
            const nv = (v + 1) % n;
            const mx = (vx + ring[nv * 2]) * 0.5, mz = (vz + ring[nv * 2 + 1]) * 0.5;
            if (ptHitsSeg(vx, vz, s, lim) || ptHitsSeg(mx, mz, s, lim)) { hit = true; break; }
          }
        }
        if (!hit) continue;
        if (s.kind === 1) {
          const minSY = Math.min(s.ay, s.by), maxSY = Math.max(s.ay, s.by);
          if (capY > minSY - 1.5 && y0 < maxSY + 4.2) {
            // 若高架桥在建筑上方留有足够净空（>= 4.5 m），将建筑压低至桥底梁以下；否则剔除防穿桥面
            if (minSY - 1.8 - y0 >= 4.5) capY = Math.min(capY, minSY - 1.8);
            else return -1;
          }
        } else {
          return -1;
        }
      }
    }
    return capY;
  };

  // ---------- 道路与 3D 立体路缘石/绿化带/自行车道/人行道/木栈道
  const rp: number[] = [], sizes: number[] = [], bits: number[] = [], ri: number[] = [];
  const geo = new Geo(true), trees: number[] = [], lamps: number[] = [];

  // 立体带状道路/步道生成器：顶面铺装 + 可选左右立体路缘石/护坡裙边，杜绝坡地悬空与纸片感
  const raisedRibbon = (
    pts: number[][], tg: number[][], off: number, hw: number, lift: number, cls: number, widthM: number,
    flags: number, drape: boolean, skipOcc: boolean, skirtL = 0, skirtR = 0, skirtCol: number[] = CURB_STONE,
    levelRefOff?: number
  ) => {
    let v = 0, prev = -1;
    let plx = 0, ply = 0, plz = 0, prx = 0, pry = 0, prz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], nx = -tg[i][1], nz = tg[i][0];
      if (i) v += Math.hypot(p[0] - pts[i - 1][0], p[2] - pts[i - 1][2]);
      const cxp = p[0] + nx * off, czp = p[2] + nz * off;
      if (skipOcc) {
        const outOff = off + (off >= 0 ? hw * 0.65 : -hw * 0.65);
        if ((occAt(cxp, czp) & 1) || (occAt(p[0] + nx * outOff, p[2] + nz * outOff) & 1)) { prev = -1; continue; }
      }
      const lx = p[0] + nx * (off - hw), lz = p[2] + nz * (off - hw);
      const rx = p[0] + nx * (off + hw), rz = p[2] + nz * (off + hw);
      let yl: number, yr: number;
      let autoSkirtL = skirtL, autoSkirtR = skirtR;
      if (drape) {
        const hC = hAt(cxp, czp), hL = hAt(lx, lz), hR = hAt(rx, rz);
        const refY = levelRefOff !== undefined ? hAt(p[0] + nx * levelRefOff, p[2] + nz * levelRefOff) : hC;
        yl = Math.max(hL, refY - 0.10) + lift;
        yr = Math.max(hR, refY - 0.10) + lift;
        // 确保道路中线顶面始终高于中心地形高程，彻底杜绝山脊中线穿模
        const midNeed = (levelRefOff !== undefined ? Math.max(hC, refY - 0.10) : hC) + lift;
        const midCur = (yl + yr) * 0.5;
        if (midCur < midNeed) { const bump = midNeed - midCur; yl += bump; yr += bump; }
        // 坡地横坡单侧悬空时自动补加路肩护坡裙边，平坦路段零额外三角面
        if (autoSkirtL === 0 && yl - hL > 0.22) autoSkirtL = Math.min(2.2, yl - hL + 0.35);
        if (autoSkirtR === 0 && yr - hR > 0.22) autoSkirtR = Math.min(2.2, yr - hR + 0.35);
      } else {
        yl = p[1] + lift;
        yr = p[1] + lift;
      }
      const b = rp.length / 3;
      rp.push(lx, yl, lz, rx, yr, rz);
      sizes.push(v, widthM, v, widthM);
      bits.push(0, cls, flags, 1, cls, flags);
      if (prev >= 0) {
        ri.push(prev, prev + 1, b, prev + 1, b + 1, b);
        if (autoSkirtL > 0) {
          geo.quad([plx, ply - autoSkirtL, plz], [lx, yl - autoSkirtL, lz], [lx, yl, lz], [plx, ply, plz], -nx, 0, -nz, skirtCol, [0, 0, 0, 0, 0, 0, 0, 0], -1);
        }
        if (autoSkirtR > 0) {
          geo.quad([rx, yr - autoSkirtR, rz], [prx, pry - autoSkirtR, prz], [prx, pry, prz], [rx, yr, rz], nx, 0, nz, skirtCol, [0, 0, 0, 0, 0, 0, 0, 0], -1);
        }
      }
      prev = b;
      plx = lx; ply = yl; plz = lz; prx = rx; pry = yr; prz = rz;
    }
  };

  // 滨海木栈道 3D 护栏 + 防撞柱 + 观海木长椅
  const addCoastalFurniture = (pts: number[][], tg: number[][], side: number, hw: number, struct: boolean, seaward: boolean) => {
    const bollardOff = side * (hw + 1.48);
    const railOff = side * (hw + 7.56);
    const benchOff = side * (hw + 6.68);
    let accPost = 0, accBollard = 0, accBench = 14;
    let prevRail: number[] | null = null;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], nx = -tg[i][1], nz = tg[i][0];
      const ang = Math.atan2(tg[i][0], tg[i][1]);
      if (i > 0) {
        const seg = Math.hypot(p[0] - pts[i - 1][0], p[2] - pts[i - 1][2]);
        accPost += seg; accBollard += seg; accBench += seg;
      }
      const rx = p[0] + nx * railOff, rz = p[2] + nz * railOff;
      const blocked = (occAt(p[0] + nx * (side * (hw + 2.8)), p[2] + nz * (side * (hw + 2.8))) & 1) !== 0;
      if (blocked) { prevRail = null; continue; }
      const refY = struct ? p[1] : hAt(p[0] + nx * (side * hw), p[2] + nz * (side * hw));
      const baseY = struct ? p[1] + 0.24 : Math.max(hAt(rx, rz), refY - 0.22) + 0.26;
      // 自行车道与绿化带之间红白反光防撞立柱（每 16 m）
      if (accBollard >= 16) {
        accBollard = 0;
        const bx = p[0] + nx * bollardOff, bz = p[2] + nz * bollardOff;
        const by = struct ? p[1] + 0.22 : Math.max(hAt(bx, bz), refY - 0.18) + 0.22;
        geo.box(bx, bz, 0.11, 0.11, ang, by, by + 0.56, BOLLARD_RED, BOLLARD_RED, -1);
        geo.box(bx, bz, 0.115, 0.115, ang, by + 0.56, by + 0.72, BOLLARD_WHITE, BOLLARD_WHITE, -1);
        geo.box(bx, bz, 0.11, 0.11, ang, by + 0.72, by + 0.84, BOLLARD_RED, BOLLARD_RED, -1);
      }
      if (seaward) {
        // 临海护栏连续扶手 + 隔 3.6 m 立柱
        const curRail = [rx, baseY, rz, nx * side, nz * side];
        if (prevRail) {
          const [px, py, pz] = prevRail;
          const onx = nx * side, onz = nz * side;
          for (const rh of [0.98, 0.54]) {
            const th = rh > 0.8 ? 0.075 : 0.045;
            const col = rh > 0.8 ? WOOD_WARM : RAIL_METAL;
            geo.quad([px, py + rh - th, pz], [rx, baseY + rh - th, rz], [rx, baseY + rh, rz], [px, py + rh, pz], onx, 0, onz, col, [0, 0, 0, 0, 0, 0, 0, 0], -1);
            geo.quad([rx, baseY + rh - th, rz], [px, py + rh - th, pz], [px, py + rh, pz], [rx, baseY + rh, rz], -onx, 0, -onz, col, [0, 0, 0, 0, 0, 0, 0, 0], -1);
            geo.quad([px - onx * 0.04, py + rh, pz - onz * 0.04], [px + onx * 0.04, py + rh, pz + onz * 0.04], [rx + onx * 0.04, baseY + rh, rz + onz * 0.04], [rx - onx * 0.04, baseY + rh, rz - onz * 0.04], 0, 1, 0, col, [0, 0, 0, 0, 0, 0, 0, 0], -1);
          }
        }
        prevRail = curRail;
        if (accPost >= 3.6) {
          accPost = 0;
          geo.box(rx, rz, 0.12, 0.12, ang, baseY - 0.1, baseY + 1.03, WOOD_DARK, WOOD_WARM, -1);
        }
        // 海景木长椅（每 38 m）
        if (accBench >= 38) {
          accBench = 0;
          const bx = p[0] + nx * benchOff, bz = p[2] + nz * benchOff;
          const by = baseY;
          const bAng = Math.atan2(tg[i][1], tg[i][0]);
          // 椅腿 + 座板 + 靠背（朝海）
          geo.box(bx, bz, 2.1, 0.52, bAng, by + 0.40, by + 0.48, WOOD_WARM, WOOD_WARM, -1);
          geo.box(bx - nx * side * 0.22, bz - nz * side * 0.22, 2.1, 0.09, bAng, by + 0.48, by + 0.90, WOOD_WARM, WOOD_WARM, -1);
          for (const leg of [-0.82, 0.82]) {
            geo.box(bx + tg[i][0] * leg, bz + tg[i][1] * leg, 0.12, 0.48, bAng, by, by + 0.42, DARK, DARK, -1);
          }
        }
      }
    }
  };

  // 厦门山海健康步道（云海线/林海线）& 厦门空中自行车道 真实 3D 钢结构栈桥系统
  const buildSkywayStructure = (wayId: number, pts: number[][], tg: number[][], hw: number, isBike: boolean) => {
    const beamH = isBike ? 0.66 : 0.52;
    const railH = isBike ? 1.32 : 1.15;
    const edge = hw + 0.14;
    const topCol = isBike ? SKY_WHITE : WOOD_WARM;
    let accPier = 9, accPost = 0, accLamp = 18, accBench = 36;
    for (let i = 1; i < pts.length; i++) {
      const q = pts[i - 1], p = pts[i];
      const seg = Math.hypot(p[0] - q[0], p[2] - q[2]);
      if (seg < 0.05) continue;
      accPier += seg; accPost += seg; accLamp += seg; accBench += seg;
      const nx0 = -tg[i - 1][1], nz0 = tg[i - 1][0];
      const nx1 = -tg[i][1], nz1 = tg[i][0];
      const ang = Math.atan2(tg[i][0], tg[i][1]);

      // 1) 纤薄银白色钢箱梁底板 + 两侧斜翼缘收边
      const ql = [q[0] - nx0 * edge, q[1], q[2] - nz0 * edge];
      const qr = [q[0] + nx0 * edge, q[1], q[2] + nz0 * edge];
      const pl = [p[0] - nx1 * edge, p[1], p[2] - nz1 * edge];
      const pr = [p[0] + nx1 * edge, p[1], p[2] + nz1 * edge];
      const bEdge = edge * 0.76;
      const qbl = [q[0] - nx0 * bEdge, q[1] - beamH, q[2] - nz0 * bEdge];
      const qbr = [q[0] + nx0 * bEdge, q[1] - beamH, q[2] + nz0 * bEdge];
      const pbl = [p[0] - nx1 * bEdge, p[1] - beamH, p[2] - nz1 * bEdge];
      const pbr = [p[0] + nx1 * bEdge, p[1] - beamH, p[2] + nz1 * bEdge];
      geo.quad(qbr, qbl, pbl, pbr, 0, -1, 0, SKY_SOFFIT, [0, 0, 0, 0, 0, 0, 0, 0], -1);
      geo.quad(qbl, ql, pl, pbl, -nx1, -0.35, -nz1, SKY_BEAM, [0, 0, 0, 0, 0, 0, 0, 0], -1);
      geo.quad(qr, qbr, pbr, pr, nx1, -0.35, nz1, SKY_BEAM, [0, 0, 0, 0, 0, 0, 0, 0], -1);

      // 2) 两侧通透护栏：底部踢脚收边 + 顶部连续木/银白扶手 + 双道中腰不锈钢拉索 + 夜间暖金扶手 LED 灯带
      for (const sd of [-1, 1]) {
        const ax = q[0] + nx0 * edge * sd, az = q[2] + nz0 * edge * sd;
        const bx = p[0] + nx1 * edge * sd, bz = p[2] + nz1 * edge * sd;
        if (deckCovered((ax + bx) * 0.5 + nx1 * sd * 0.55, (q[1] + p[1]) * 0.5, (az + bz) * 0.5 + nz1 * sd * 0.55, wayId, 0.65)) continue;
        const onx = nx1 * sd, onz = nz1 * sd;
        for (const flip of [1, -1]) {
          geo.quad([ax, q[1] - 0.04, az], [bx, p[1] - 0.04, bz], [bx, p[1] + 0.16, bz], [ax, q[1] + 0.16, az], onx * flip, 0, onz * flip, SKY_WHITE, [0, 0, 0, 0, 0, 0, 0, 0], -1);
          geo.quad([ax, q[1] + railH - 0.08, az], [bx, p[1] + railH - 0.08, bz], [bx, p[1] + railH + 0.02, bz], [ax, q[1] + railH + 0.02, az], onx * flip, 0, onz * flip, topCol, [0, 0, 0, 0, 0, 0, 0, 0], -1);
          geo.quad([ax, q[1] + railH - 0.15, az], [bx, p[1] + railH - 0.15, bz], [bx, p[1] + railH - 0.08, bz], [ax, q[1] + railH - 0.08, az], onx * flip, 0, onz * flip, SKY_LED, [0, 0, 0, 0, 0, 0, 0, 0], -3);
          geo.quad([ax, q[1] + railH * 0.42, az], [bx, p[1] + railH * 0.42, bz], [bx, p[1] + railH * 0.46, bz], [ax, q[1] + railH * 0.46, az], onx * flip, 0, onz * flip, RAIL_METAL, [0, 0, 0, 0, 0, 0, 0, 0], -1);
          geo.quad([ax, q[1] + railH * 0.70, az], [bx, p[1] + railH * 0.70, bz], [bx, p[1] + railH * 0.74, bz], [ax, q[1] + railH * 0.74, az], onx * flip, 0, onz * flip, RAIL_METAL, [0, 0, 0, 0, 0, 0, 0, 0], -1);
        }
        const inX0 = ax - nx0 * 0.11 * sd, inZ0 = az - nz0 * 0.11 * sd;
        const inX1 = bx - nx1 * 0.11 * sd, inZ1 = bz - nz1 * 0.11 * sd;
        geo.quad([ax, q[1] + railH + 0.02, az], [bx, p[1] + railH + 0.02, bz], [inX1, p[1] + railH + 0.02, inZ1], [inX0, q[1] + railH + 0.02, inZ0], 0, 1, 0, topCol, [0, 0, 0, 0, 0, 0, 0, 0], -1);
      }

      // 3) 每 3.2 m 细长白色钢立柱
      if (accPost >= 3.2) {
        accPost = 0;
        for (const sd of [-1, 1]) {
          const px = p[0] + nx1 * edge * sd, pz = p[2] + nz1 * edge * sd;
          if (deckCovered(px + nx1 * sd * 0.55, p[1], pz + nz1 * sd * 0.55, wayId, 0.65)) continue;
          geo.box(px, pz, 0.08, 0.08, ang, p[1] - 0.06, p[1] + railH, SKY_WHITE, SKY_WHITE, -1);
        }
      }

      // 4) 每 18 m 真实 Y 型/细长落地钢结构高架墩柱（深埋山坡地面防悬空，避让下方机动车道）
      if (accPier >= 18) {
        if ((occAt(p[0], p[2]) & 1) !== 0) {
          accPier = 12;
        } else {
          accPier = 0;
          const gY = hAt(p[0], p[2]);
          const topY = p[1] - beamH;
          if (topY - gY > 0.75) {
            const baseY = gY - 2.6;
            const colW = isBike ? 0.68 : 0.56;
            const yFork = Math.max(baseY + 1.0, topY - 1.55);
            geo.box(p[0], p[2], colW, colW, ang, baseY, yFork, SKY_PIER, SKY_PIER, -1);
            geo.box(p[0], p[2], colW * 1.65, colW * 1.65, ang, baseY, gY + 0.35, CONCRETE, CONCRETE, -1);
            geo.box(p[0], p[2], 0.42, edge * 1.55, ang, topY - 0.42, topY + 0.04, SKY_BEAM, SKY_BEAM, -1);
            for (const sd of [-1, 1]) {
              const sx = p[0] + nx1 * (edge * 0.42) * sd, sz = p[2] + nz1 * (edge * 0.42) * sd;
              geo.box(sx, sz, 0.34, 0.36, ang, yFork - 0.1, topY - 0.2, SKY_PIER, SKY_PIER, -1);
            }
          }
        }
      }

      // 5) 沿线夜间暖光点与观景休息长椅（健康步道每 85 m）
      if (accLamp >= 36) {
        accLamp = 0;
        const sd = ((i >> 1) % 2) ? 1 : -1;
        lamps.push(p[0] + nx1 * (edge * sd), p[1] + 0.1, p[2] + nz1 * (edge * sd), -nx1 * sd, -nz1 * sd);
      }
      if (!isBike && accBench >= 85) {
        accBench = 0;
        const bx = p[0] + nx1 * (hw - 0.46), bz = p[2] + nz1 * (hw - 0.46);
        const bAng = ang + Math.PI / 2;
        geo.box(bx, bz, 1.9, 0.44, bAng, p[1] + 0.42, p[1] + 0.50, WOOD_WARM, WOOD_WARM, -1);
        geo.box(bx + nx1 * 0.18, bz + nz1 * 0.18, 1.9, 0.08, bAng, p[1] + 0.48, p[1] + 0.86, WOOD_WARM, WOOD_WARM, -1);
        geo.box(bx - tg[i][0] * 0.72, bz - tg[i][1] * 0.72, 0.08, 0.38, bAng, p[1] + 0.02, p[1] + 0.44, DARK, DARK, -1);
        geo.box(bx + tg[i][0] * 0.72, bz + tg[i][1] * 0.72, 0.08, 0.38, bAng, p[1] + 0.02, p[1] + 0.44, DARK, DARK, -1);
      }
    }
  };

  const tryTree = (x: number, z: number, kind: number, s: number, key: number, allowOnMedian = false) => {
    const oc = occAt(x, z);
    if (allowOnMedian ? (oc & 3) !== 0 : oc !== 0) return;
    if (replaceZones.length && inReplaceZone(x, z, 2.5)) return;
    const y = hAt(x, z);
    if (y < 1.2) return;
    trees.push(x, y - 0.1, z, s * (0.82 + hash(key, 7) * 0.42), hash(key, 9) * 6.283, kind);
  };

  for (let w = R.chunkStart[ck]; w < R.chunkStart[ck + 1]; w++) {
    const cls = R.wayClass[w], fl = R.wayFlags[w], width = R.wayWidth[w] / 8, hw = width / 2;
    const rname = RNAMES[R.wayName[w]] || "";
    const isHuandao = isHuandaoName(rname);
    const struct = (fl & (FL.bridge | FL.tunnel | FL.deck)) !== 0;
    const isPalmCoast = ((fl & FL.palm) !== 0 || isHuandao) && cls >= 1 && cls <= 4 && !(fl & (FL.tunnel | FL.link));
    const isSkyWalk = (cls === 8 || cls === 7) && struct && !(fl & FL.tunnel);
    const isSkyBike = cls === 9 && struct && !(fl & FL.tunnel);
    const isSkyway = isSkyWalk || isSkyBike;
    const isTunnel = (fl & FL.tunnel) !== 0;
    const pts = wayPts(w, isSkyway ? 6 : isTunnel ? 10 : struct ? 0 : isPalmCoast ? 7 : 10, !struct), tg = tangents(pts);
    const bits = (struct ? 1 : 0) | (isTunnel ? 2 : 0) | (fl & FL.oneway ? 4 : 0) | (isPalmCoast ? 8 : 0) | (fl & FL.link ? 16 : 0) | (fl & FL.steps ? 32 : 0);

    if (cls === 11) {
      raisedRibbon(pts, tg, 0, 2.2, struct ? 0.05 : 0.18, 11, 4.4, bits, !struct, false, 0.25, 0.25, DARK);
      continue;
    }

    // 确定性层级高度微错开（与 WorldData.ts 单一真源公式完全一致）：根治交叉口 Z-fighting 同时保证物理表面与渲染网格厘米级一致
    const zJitter = (((Math.imul(w + 1, 2654435761) >>> 0) % 12) * (struct ? 0.004 : 0.006));
    const baseLift = (struct ? (isTunnel ? 0.03 + zJitter * 0.5 : 0.045 + zJitter) : 0.10 + (8 - Math.min(cls, 8)) * 0.016 + zJitter);
    const edgeSkirt = !struct && (cls === 7 || cls === 8 || cls === 9) ? 0.34 : 0;
    const deckHw = isSkyWalk ? Math.max(hw, 1.55) : isSkyBike ? Math.max(hw, 1.85) : hw;
    const deckCls = isSkyWalk ? 25 : cls;
    raisedRibbon(pts, tg, 0, deckHw, baseLift, deckCls, deckHw * 2, bits, !struct, false, edgeSkirt, edgeSkirt, CURB_STONE);

    const urban = cls >= 1 && cls <= 5 && (fl & FL.foot) !== 0 && !(fl & FL.link);
    if (isPalmCoast && !struct) {
      // 经典环岛路真实四层 3D 立体慢行系统（单向双幅路外侧全配 + 内侧立石中央隔离带；双向路双侧配建）
      const sides = (fl & FL.oneway) ? [1] : [-1, 1];
      if (fl & FL.oneway) {
        raisedRibbon(pts, tg, -(hw + 0.18), 0.18, baseLift + 0.10, 24, 0.36, bits, true, true, 0.42, 0.42, CURB_STONE, 0);
      }
      const midPt = pts[(pts.length / 2) | 0], midTg = tg[(tg.length / 2) | 0];
      const mnx = -midTg[1], mnz = midTg[0];
      const probeSea = (sDir: number) => {
        for (const d of [36, 85, 160, 260]) {
          const px = midPt[0] + mnx * sDir * d, pz = midPt[2] + mnz * sDir * d;
          const c = lcAt(px, pz);
          if (c === 6 || c === 20 || c === 21 || hAt(px, pz) < 3.0) return true;
        }
        return false;
      };
      for (const side of sides) {
        const seaward = probeSea(side);
        const innerSkirt = side > 0 ? 0.44 : 0;
        const outerSkirt = side > 0 ? 0 : 0.44;
        // 1) 3D 花岗岩路缘石
        raisedRibbon(pts, tg, side * (hw + 0.14), 0.14, baseLift + 0.08, 24, 0.28, bits, true, true, 0.44, 0.44, CURB_STONE, side * hw);
        // 2) 3D 立体绿化花坛隔离带（宽 1.2 m，高出机动车道 0.16 m）
        raisedRibbon(pts, tg, side * (hw + 0.88), 0.60, baseLift + 0.16, 23, 1.20, bits, true, true, 0.50, 0.50, PLANTER_STONE, side * hw);
        // 3) 3D 环岛路经典珊瑚红防滑彩色沥青自行车道（宽 2.8 m，带白色自行车图标与箭头）
        raisedRibbon(pts, tg, side * (hw + 2.88), 1.40, baseLift + 0.10, 21, 2.80, bits, true, true, innerSkirt ? 0.28 : 0.56, outerSkirt ? 0.28 : 0.56, CURB_STONE, side * hw);
        // 4) 3D 海景木栈道（临海侧）或花岗岩人行步道（含盲道，宽 3.4 m）
        const walkCls = seaward ? 22 : 20;
        const walkSkirtCol = seaward ? WOOD_DARK : CURB_STONE;
        raisedRibbon(pts, tg, side * (hw + 5.98), 1.70, baseLift + 0.14, walkCls, 3.40, bits, true, true, 0.35, 0.78, walkSkirtCol, side * hw);
        // 5) 3D 防撞警示柱 + 滨海护栏 + 海景木长椅
        addCoastalFurniture(pts, tg, side, hw, false, seaward);
      }
    } else if (isPalmCoast && struct && (fl & (FL.bridge | FL.deck))) {
      // 环岛路跨海/架空桥段同样保留彩色自行车道 + 步道
      const sides = (fl & FL.oneway) ? [1] : [-1, 1];
      for (const side of sides) {
        raisedRibbon(pts, tg, side * (hw + 1.25), 1.15, 0.10, 21, 2.30, bits, false, true, 0.16, 0.16, CURB_STONE);
        raisedRibbon(pts, tg, side * (hw + 3.65), 1.25, 0.14, 20, 2.50, bits, false, true, 0.16, 0.20, CURB_STONE);
      }
    } else if (urban && !isTunnel) {
      // 城区主次支路真实 3D 抬升花岗岩人行道（含路缘石侧面与黄色盲道）
      const sw = cls === 5 ? 1.6 : 2.5;
      for (const side of [-1, 1]) {
        raisedRibbon(pts, tg, side * (hw + sw / 2), sw / 2, struct ? 0.12 : baseLift + 0.11, 20, sw, bits, !struct, true, 0.38, 0.38, CURB_STONE, side * hw);
      }
    }

    // 行道树、王椰树、路灯
    let acc = 0, k = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i], q = pts[i - 1]; acc += Math.hypot(p[0] - q[0], p[2] - q[2]);
      const nx = -tg[i][1], nz = tg[i][0];
      if (acc < 13) continue; acc = 0; k++;
      if (fl & FL.lit && cls <= 5 && !isTunnel && k % 3 === 0) {
        const sd = isPalmCoast && (fl & FL.oneway) ? 1 : ((k / 3) % 2 ? 1 : -1);
        const e = isPalmCoast && !struct ? hw + 0.88 : hw + (struct ? -0.4 : 0.7);
        const lx = p[0] + nx * e * sd, lz = p[2] + nz * e * sd;
        const lampBlocked = (!struct && (occAt(lx, lz) & 1) !== 0) || (replaceZones.length > 0 && inReplaceZone(lx, lz, 2.0));
        if (!lampBlocked) {
          lamps.push(lx, (struct ? p[1] : hAt(lx, lz)), lz, -nx * sd, -nz * sd);
        }
      }
      if (struct) continue;
      if (isPalmCoast) {
        const sides = (fl & FL.oneway) ? [1] : [-1, 1];
        for (const sd of sides) {
          // 棕榈树整齐种在立体绿化花坛隔离带中线上（hw + 0.88 m）
          tryTree(p[0] + nx * (hw + 0.88) * sd, p[2] + nz * (hw + 0.88) * sd, 0, 1.05, w * 64 + k * 2 + sd, true);
        }
      } else if (urban && k % 2 === 0 && hash(w, k) < 0.78 * opt.treeDensity) {
        const l = lcAt(p[0], p[2]);
        if (l === 1 || l === 16 || l === 17 || l === 3 || l === 0) {
          for (const sd of [-1, 1]) {
            const tk = w * 64 + k * 2 + sd;
            tryTree(p[0] + nx * (hw + (cls === 5 ? 1.05 : 1.7)) * sd, p[2] + nz * (hw + (cls === 5 ? 1.05 : 1.7)) * sd, hash(tk, 11) < 0.36 ? 3 : 1, 1, tk);
          }
        }
      }
    }

    // 桥梁：护栏、梁底、桥墩；隧道：侧墙、顶板、灯带
    if (fl & (FL.bridge | FL.deck) && !(fl & FL.tunnel) && cls <= 9) {
      if (isSkyway) {
        buildSkywayStructure(w, pts, tg, deckHw, isSkyBike);
      } else {
        const e = hw + (isPalmCoast ? 4.9 : urban ? (cls === 5 ? 1.6 : 2.5) : 0) + 0.15;
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i], q = pts[i - 1];
          for (const sd of [-1, 1]) {
            const a = [q[0] - tg[i - 1][1] * e * sd, 0, q[2] + tg[i - 1][0] * e * sd], b = [p[0] - tg[i][1] * e * sd, 0, p[2] + tg[i][0] * e * sd];
            const nx = -tg[i][1] * sd, nz = tg[i][0] * sd;
            // 若该侧紧邻同层并线/合流高架桥面（如立交匝道并入主桥），自动省略重叠侧护栏，杜绝护栏斜插车道
            const mx = (a[0] + b[0]) * 0.5, my = (q[1] + p[1]) * 0.5, mz = (a[2] + b[2]) * 0.5;
            if (deckCovered(mx + nx * 0.85, my, mz + nz * 0.85, w, 1.35) || deckCovered(a[0] + nx * 0.5, q[1], a[2] + nz * 0.5, w, 1.15) || deckCovered(b[0] + nx * 0.5, p[1], b[2] + nz * 0.5, w, 1.15)) continue;
            for (const flip of [1, -1]) geo.quad([a[0], q[1] - 1.1, a[2]], [b[0], p[1] - 1.1, b[2]], [b[0], p[1] + 1.05, b[2]], [a[0], q[1] + 1.05, a[2]], nx * flip, 0, nz * flip, CONCRETE, [0, 0, 0, 0, 0, 0, 0, 0], -1);
          }
          const soffitDrop = 1.12 + zJitter * 2.5;
          geo.quad([q[0] + tg[i - 1][1] * e, q[1] - soffitDrop, q[2] - tg[i - 1][0] * e], [q[0] - tg[i - 1][1] * e, q[1] - soffitDrop, q[2] + tg[i - 1][0] * e], [p[0] - tg[i][1] * e, p[1] - soffitDrop, p[2] + tg[i][0] * e], [p[0] + tg[i][1] * e, p[1] - soffitDrop, p[2] - tg[i][0] * e], 0, -1, 0, CONCRETE.map((v) => v * 0.6), [0, 0, 0, 0, 0, 0, 0, 0], -1);
        }
        if (cls <= 4) piers(geo, w, hw, occAt);
      }
    }
    if (isTunnel && cls <= 6) {
      const e = hw + 0.6, hgt = 5.6;
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i], q = pts[i - 1];
        const qnx = -tg[i - 1][1], qnz = tg[i - 1][0], pnx = -tg[i][1], pnz = tg[i][0];
        const tq = Math.min(hAt(q[0], q[2]), hAt(q[0] - qnx * e, q[2] - qnz * e), hAt(q[0] + qnx * e, q[2] + qnz * e));
        const tp = Math.min(hAt(p[0], p[2]), hAt(p[0] - pnx * e, p[2] - pnz * e), hAt(p[0] + pnx * e, p[2] + pnz * e));
        const covQ = tq - q[1], covP = tp - p[1];
        const maxCov = Math.max(covQ, covP), minCov = Math.min(covQ, covP);
        if (maxCov < 0.6) continue; // 地表平交引道：不挤出悬空隧道壳，杜绝穿出路面与建筑
        if (minCov >= 4.4) {
          // 真正地下段：顶板与侧墙严格压在地表以下（预留 >= 0.35 m 覆土），绝不刺破山坡或地面道路
          const hQ = Math.max(4.0, Math.min(hgt, covQ - 0.35));
          const hP = Math.max(4.0, Math.min(hgt, covP - 0.35));
          for (const sd of [-1, 1]) {
            const a = [q[0] + qnx * e * sd, q[2] + qnz * e * sd], b = [p[0] + pnx * e * sd, p[2] + pnz * e * sd];
            geo.quad([a[0], q[1] - 0.3, a[1]], [b[0], p[1] - 0.3, b[1]], [b[0], p[1] + hP, b[1]], [a[0], q[1] + hQ, a[1]], -pnx * sd, 0, -pnz * sd, DARK, [0, 0, 0, 0, 0, 0, 0, 0], -1);
            if (Math.min(hQ, hP) >= 3.6) {
              geo.quad([a[0], q[1] + 2.6, a[1]], [b[0], p[1] + 2.6, b[1]], [b[0], p[1] + 2.9, b[1]], [a[0], q[1] + 2.9, a[1]], -pnx * sd, 0, -pnz * sd, GLOW, [0, 0, 0, 0, 0, 0, 0, 0], -2);
            }
          }
          geo.quad([q[0] - qnx * e, q[1] + hQ, q[2] - qnz * e], [q[0] + qnx * e, q[1] + hQ, q[2] + qnz * e], [p[0] + pnx * e, p[1] + hP, p[2] + pnz * e], [p[0] - pnx * e, p[1] + hP, p[2] - pnz * e], 0, -1, 0, DARK, [0, 0, 0, 0, 0, 0, 0, 0], -1);
        } else {
          // 浅埋敞开引道/洞口过渡段：仅生成贴合地形高度的混凝土挡土边墙（无顶板与外露灯带）
          const hQ = Math.max(0.45, Math.min(hgt, covQ - 0.14));
          const hP = Math.max(0.45, Math.min(hgt, covP - 0.14));
          for (const sd of [-1, 1]) {
            const a = [q[0] + qnx * e * sd, q[2] + qnz * e * sd], b = [p[0] + pnx * e * sd, p[2] + pnz * e * sd];
            geo.quad([a[0], q[1] - 0.3, a[1]], [b[0], p[1] - 0.3, b[1]], [b[0], p[1] + hP, b[1]], [a[0], q[1] + hQ, a[1]], -pnx * sd, 0, -pnz * sd, CONCRETE_INNER, [0, 0, 0, 0, 0, 0, 0, 0], -1);
            const oa = [a[0] + qnx * 0.38 * sd, a[1] + qnz * 0.38 * sd], ob = [b[0] + pnx * 0.38 * sd, b[1] + pnz * 0.38 * sd];
            geo.quad([a[0], q[1] + hQ, a[1]], [b[0], p[1] + hP, b[1]], [ob[0], p[1] + hP, ob[1]], [oa[0], q[1] + hQ, oa[1]], 0, 1, 0, COPING, [0, 0, 0, 0, 0, 0, 0, 0], -1);
          }
          // 若本段正好跨越洞口覆土临界线，在洞口端加设混凝土门框横梁（严格不高于地表）
          if ((covQ < 4.4) !== (covP < 4.4)) {
            const pt = covQ >= 4.4 ? q : p;
            const tgn = covQ >= 4.4 ? tg[i - 1] : tg[i];
            const cov = Math.max(covQ, covP);
            const lintelBot = pt[1] + Math.min(4.6, cov - 0.9);
            const lintelTop = Math.min(pt[1] + hgt + 0.35, pt[1] + cov - 0.08);
            if (lintelTop > lintelBot + 0.25) {
              geo.box(pt[0], pt[2], 1.1, e * 2.15, Math.atan2(tgn[1], tgn[0]), lintelBot, lintelTop, CONCRETE, COPING, -1, false);
            }
          }
        }
      }
    }
  }

  buildings(geo, ck, 0, boxClipsRoad, ringRoadClearance);
  infillUrbanGaps(geo, ck, x0, z0, occAt, stamp, boxClipsRoad);

  // ---------- 植被散布（真实地表分类决定树种）
  if (opt.forest) {
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
      const wx = x0 + i * 32, wz = z0 + j * 32, l = lcAt(wx + 16, wz + 16), key = ((wx / 32) | 0) * 7919 + ((wz / 32) | 0), r = hash(key, 1);
      const pr = l === 4 ? 0.62 : l === 13 ? 0.18 : l === 3 ? 0.14 : l === 6 ? 0.03 : l === 7 ? 0.05 : l === 17 ? 0.1 : 0;
      if (r > pr * opt.treeDensity) continue;
      const fKind = l === 6 ? 0 : l === 4 || l === 13 ? 2 : hash(key, 11) < 0.34 ? 3 : 1;
      tryTree(wx + hash(key, 2) * 32, wz + hash(key, 3) * 32, fKind, l === 4 ? 1.25 : 1, key);
      if (l === 4 && hash(key, 4) < 0.5 * opt.treeDensity) tryTree(wx + hash(key, 5) * 32, wz + hash(key, 6) * 32, 2, 1.1, key + 1);
    }
  }
  for (let i = 0; i < osmTrees.length; i++) {
    const t = osmTrees[i];
    if (t[0] < x0 || t[0] >= x0 + CH || t[1] < z0 || t[1] >= z0 + CH) continue;
    if ((occAt(t[0], t[1]) & (1 | 2 | 4)) !== 0) continue;
    if (replaceZones.length && inReplaceZone(t[0], t[1], 2.5)) continue;
    const ty = hAt(t[0], t[1]);
    if (ty < 1.2) continue;
    trees.push(t[0], ty - 0.1, t[1], 1.05, hash(i, 3) * 6.28, t[2] ? 0 : hash(i, 11) < 0.36 ? 3 : 1);
  }
  for (let i = 0; i < treeRows.length; i++) {
    const row = treeRows[i];
    for (let k = 1; k < row.length; k++) {
      const a = row[k - 1], b = row[k], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.floor(l / 9));
      for (let s = 0; s < n; s++) { const x = a[0] + ((b[0] - a[0]) * s) / n, z = a[1] + ((b[1] - a[1]) * s) / n; const tk = i * 4096 + k * 64 + s; if (x >= x0 && x < x0 + CH && z >= z0 && z < z0 + CH) tryTree(x, z, hash(tk, 11) < 0.36 ? 3 : 1, 1, tk); }
    }
  }
  const tr: Transferable[] = [];
  const position = new Float32Array(rp);
  const index = rp.length / 3 < 65536 ? new Uint16Array(ri) : new Uint32Array(ri);
  const sectionSize = 6 * 32;
  // ROAD_V can raise distant vertices by 2.4 m. Include rounding tolerance.
  const sectionBounds = indexSectionBounds(position, index, 0, index.length, sectionSize, 0.1, 2.5);
  const road = { position, roadSize: new Float32Array(sizes), roadBits: new Uint8Array(bits), index, sectionSize, sectionBounds };
  const tArr = new Float32Array(trees), lArr = new Float32Array(lamps);
  tr.push(road.position.buffer, road.roadSize.buffer, road.roadBits.buffer, road.index.buffer, sectionBounds.buffer, tArr.buffer, lArr.buffer);
  return { msg: { road, bld: geo.out(tr, x0, z0), trees: tArr, lamps: lArr }, tr };
}

function piers(geo: Geo, w: number, hw: number, occAt?: (x: number, z: number) => number) {
  const pts = wayPts(w, 0); let acc = 20;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i], q = pts[i - 1], l = Math.hypot(p[0] - q[0], p[2] - q[2]);
    acc += l;
    if (acc < 42) continue;
    if (occAt && (occAt(p[0], p[2]) & 1) !== 0) { acc = 28; continue; }
    acc = 0;
    const g = Math.max(hAt(p[0], p[2]), -15);
    if (p[1] - g < 4.5) continue;
    geo.box(p[0], p[2], Math.min(3.2, hw), 2.2, Math.atan2(-(p[0] - q[0]), p[2] - q[2]), g - 1, p[1] - 1, CONCRETE, CONCRETE, -1);
  }
}

type BoxRoadCheck = (bx: number, bz: number, bw: number, bd: number, ba: number, y0: number, y1: number, extraPad?: number) => boolean;
type RingRoadCheck = (ring: number[], cx: number, cz: number, minX: number, maxX: number, minZ: number, maxZ: number, y0: number, y1: number) => number;

function buildings(geo: Geo, ck: number, minH: number, boxClipsRoad?: BoxRoadCheck, ringRoadClearance?: RingRoadCheck) {
  const near = minH === 0;

  // 7 类参数化精细建筑单体（用于所有程序化地块盒子 + 城区空白地块补全）
  const addDetailedBox = (
    bx: number, bz: number, bw: number, bd: number, ba: number, by: number, hgt: number, ty: number, seedHash: number
  ) => {
    const dist = dAt(bx, bz); // 1=siming, 2=huli, 3=jimei, 4=haicang, 5=tongan, 6=xiangan, 7=gulangyu
    const r = seedHash;
    const r2 = hash((seedHash * 99991) | 0, 17);
    const isl = dist === 7;
    const isJiageng = dist === 3 && (ty === 5 || ty === 6 || (ty !== 4 && hgt <= 28 && r < 0.55));
    const isNanyang = (dist === 1 || isl) && hgt >= 7 && hgt <= 22 && (ty === 0 || ty === 3 || ty === 8 || (ty === 1 && r < 0.35));
    const isMinnan = isl || ty === 2 || ((dist === 5 || dist === 6) && hgt <= 18 && ty !== 4 && r < 0.65);
    const isCBD = hgt >= 34 && (ty === 3 || ty === 8 || ty === 6);
    const isResTower = ty === 1 && hgt >= 18 && !isNanyang && !isJiageng;
    const isInd = ty === 4;
    const ca = Math.cos(ba), sa = Math.sin(ba);
    const pal = PAL[ty] || PAL[0];
    const wall = isNanyang
      ? NANYANG_WALL[(r * NANYANG_WALL.length) | 0]
      : isMinnan
        ? (r2 < 0.52 ? MINNAN_RED[(r * 3) | 0] : PAL[2][(r * PAL[2].length) | 0])
        : isJiageng
          ? (r2 < 0.5 ? NANYANG_WALL[0] : MINNAN_RED[0])
          : pal[(r * pal.length) | 0];
    const roof = isJiageng
      ? JIAGENG_GREEN[(r * 3) | 0]
      : isMinnan
        ? TERRACOTTA[(r * 3) | 0]
        : isInd
          ? STEEL
          : wall.map((v) => v * 0.68);
    const baseSeed = (isCBD ? 3 : isNanyang ? 5 : isJiageng ? 5 : ty) + r * 0.98;
    const y0 = by - 2.5;

    if (!near) {
      geo.box(bx, bz, bw, bd, ba, y0, by + hgt, wall, roof, baseSeed, false, false, by);
      return;
    }

    if (isCBD) {
      // 风格4：现代 CBD 阶梯玻璃幕墙摩天楼（裙房 + 主塔 + 退台顶冠 + 夜间灯带 + 停机坪/塔尖红灯）
      const podH = Math.min(11, Math.max(6.5, hgt * 0.14));
      geo.box(bx, bz, bw * 1.06, bd * 1.06, ba, y0, by + podH, PODIUM_STONE, CONCRETE, 3 + r * 0.95, true, false, by);
      const mainTop = hgt >= 58 ? by + hgt * 0.78 : by + hgt;
      geo.box(bx, bz, bw * 0.92, bd * 0.92, ba, by + podH - 0.5, mainTop, wall, roof, 3 + r * 0.98, true, false, by);
      let topY = mainTop;
      let topW = bw * 0.92, topD = bd * 0.92;
      if (hgt >= 58) {
        topW = bw * 0.72; topD = bd * 0.72;
        topY = by + hgt;
        geo.box(bx, bz, topW, topD, ba, mainTop - 0.5, topY, wall.map((v) => v * 1.04), roof, 3 + r2 * 0.98, true, false, by);
      }
      // 顶冠景观暖金灯带（白天银白、夜间自动点亮）
      geo.box(bx, bz, topW + 0.35, topD + 0.35, ba, topY - 0.55, topY + 0.25, CROWN_GOLD, CROWN_GOLD, -3, false);
      if (hgt >= 82 && Math.min(topW, topD) >= 12) {
        // 屋顶直升机停机坪 + 航空障碍红灯
        geo.box(bx, bz, Math.min(topW, topD) * 0.58, Math.min(topW, topD) * 0.58, ba, topY + 0.1, topY + 0.65, HELI_PAD, HELI_PAD, -1, false);
        geo.box(bx, bz, 0.45, 0.45, ba, topY + 0.65, topY + 7.5, STEEL, STEEL, -1, false);
        geo.box(bx, bz, 0.65, 0.65, ba, topY + 7.5, topY + 8.3, BEACON_RED, BEACON_RED, -2, false);
      } else {
        geo.box(bx, bz, topW * 0.42, topD * 0.42, ba, topY - 0.1, topY + 3.2 + r * 2.5, wall.map((v) => v * 0.85), CONCRETE, -1, false);
      }
    } else if (isNanyang) {
      // 风格1：思明/中山路南洋骑楼（底层柱廊 + 挑檐遮雨棚 + 夜间商铺灯箱 + 山花女儿墙）
      const arcH = 4.1;
      geo.box(bx, bz, bw * 0.86, bd * 0.84, ba, y0, by + arcH, wall.map((v) => v * 0.82), CONCRETE, 5 + r * 0.98, false, false, by);
      // 沿长边布置骑楼立柱
      const spans = Math.max(2, Math.min(6, Math.round(bw / 4.2)));
      for (let s = 0; s <= spans; s++) {
        const lx = -bw * 0.46 + (s / spans) * bw * 0.92;
        for (const sd of [-1, 1]) {
          const lz = sd * bd * 0.46;
          geo.box(bx + ca * lx - sa * lz, bz + sa * lx + ca * lz, 0.58, 0.58, ba, by - 1.2, by + arcH, PODIUM_STONE, PODIUM_STONE, -1, false, true);
        }
      }
      // 2F 以上骑楼主楼体 + 挑檐腰线 + 商招灯带
      geo.box(bx, bz, bw, bd, ba, by + arcH - 0.15, by + hgt, wall, roof, 5 + r * 0.98, true, false, by);
      geo.box(bx, bz, bw + 0.55, bd + 0.55, ba, by + arcH - 0.25, by + arcH + 0.28, COPING, COPING, -1, false);
      geo.box(bx, bz, bw * 0.72, bd + 0.35, ba, by + arcH + 0.32, by + arcH + 1.05, CROWN_GOLD, CROWN_GOLD, -3, false);
      // 顶层南洋山花女儿墙中央牌楼
      geo.box(bx, bz, bw * 0.38, bd * 0.18, ba, by + hgt + 0.4, by + hgt + 1.85, COPING, COPING, -1, false);
    } else if (isJiageng) {
      // 风格3：集美嘉庚风格（白石台基 + 红砖/米白墙身 + 翠绿琉璃瓦四坡挑檐大屋顶）
      geo.box(bx, bz, bw + 0.4, bd + 0.4, ba, y0, by + 1.6, PODIUM_STONE, PODIUM_STONE, -1, false);
      geo.box(bx, bz, bw, bd, ba, by + 1.2, by + hgt, wall, roof, 5 + r * 0.98, false, false, by);
      geo.box(bx, bz, bw + 0.65, bd + 0.65, ba, by + hgt - 0.35, by + hgt + 0.18, COPING, COPING, -1, false);
      geo.hipRoof(bx, bz, bw + 0.5, bd + 0.5, ba, by + hgt + 0.1, 2.2 + r * 1.4, roof);
    } else if (isMinnan && hgt <= 20) {
      // 风格2：闽南红砖/鼓浪屿坡屋顶建筑（石砌勒脚 + 四坡红瓦挑檐 + 脊饰）
      geo.box(bx, bz, bw, bd, ba, y0, by + hgt, wall, roof, 2 + r * 0.98, false, false, by);
      geo.hipRoof(bx, bz, bw, bd, ba, by + hgt, 1.6 + r * 1.2, roof);
    } else if (isResTower) {
      // 风格5：滨海现代高层住宅（底部商业裙房 + 塔身 + 外挑立体阳台层 + 屋顶电梯机房）
      const podH = 4.2;
      geo.box(bx, bz, bw + 0.5, bd + 0.5, ba, y0, by + podH, PODIUM_STONE, CONCRETE, 1 + r * 0.9, false, false, by);
      geo.box(bx, bz, bw, bd, ba, by + podH - 0.3, by + hgt, wall, roof, 1 + r * 0.98, true, false, by);
      // 沿长边两侧每隔 2 层加设外挑 3D 立体阳台带
      const stepY = 6.3;
      for (let y = by + podH + 2.8; y < by + hgt - 2.0; y += stepY) {
        geo.box(bx, bz, bw * 0.62, bd + 1.35, ba, y, y + 0.32, COPING, COPING, -1, false, true);
      }
      const pw = bw * (0.34 + r * 0.12), pd = bd * (0.34 + r * 0.12), ph = hgt > 32 ? 3.0 + r * 2.4 : 2.2 + r * 1.4;
      geo.box(bx, bz, pw, pd, ba, by + hgt - 0.1, by + hgt + ph, wall.map((v) => v * 0.84), CONCRETE, -1, false);
    } else if (isInd) {
      // 风格6：现代科技园/厂房（大跨体量 + 屋顶采光天窗脊 + 入口雨棚）
      geo.box(bx, bz, bw, bd, ba, y0, by + hgt, wall, roof, 4 + r * 0.98, true, false, by);
      const bays = Math.max(1, Math.min(3, Math.floor(bw / 16)));
      for (let b = 0; b < bays; b++) {
        const lx = -bw * 0.34 + (bays === 1 ? 0 : (b / (bays - 1)) * bw * 0.68);
        geo.box(bx + ca * lx, bz + sa * lx, bw / (bays * 1.8), bd * 0.72, ba, by + hgt, by + hgt + 1.35, STEEL, STEEL, -1, false);
      }
    } else {
      // 风格7：滨海度假酒店 / 商业配套体
      geo.box(bx, bz, bw, bd, ba, y0, by + hgt, wall, roof, ty + r * 0.98, hgt >= 6.5, false, by);
      if (hgt >= 14) {
        geo.box(bx, bz, bw + 0.3, bd + 0.3, ba, by + hgt - 0.45, by + hgt + 0.15, CROWN_GOLD, CROWN_GOLD, -3, false);
        geo.box(bx, bz, bw * 0.38, bd * 0.36, ba, by + hgt - 0.1, by + hgt + 2.2 + r * 1.8, wall.map((v) => v * 0.84), CONCRETE, -1, false);
      }
    }
  };

  for (let i = B.chunkStart[ck]; i < B.chunkStart[ck + 1]; i++) {
    const hgt = B.bHeight[i]; if (hgt < minH) continue;
    const ty = B.bType[i], ring: number[] = [];
    let sx = 0, sz = 0, cnt = 0, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (let p = B.bStart[i]; p < B.bStart[i + 1]; p++) {
      const rx = B.ring[p * 2], rz = B.ring[p * 2 + 1];
      ring.push(rx, rz); sx += rx; sz += rz; cnt++;
      if (rx < minX) minX = rx; if (rx > maxX) maxX = rx;
      if (rz < minZ) minZ = rz; if (rz > maxZ) maxZ = rz;
    }
    if (!cnt) continue;
    const cx = sx / cnt, cz = sz / cnt;
    if (replaceZones.length) {
      let hitRz = inReplaceZone(cx, cz, 2);
      if (!hitRz) {
        for (let v = 0; v < cnt; v++) {
          if (inReplaceZone(ring[v * 2], ring[v * 2 + 1], 1)) { hitRz = true; break; }
        }
      }
      if (hitRz) continue;
    }
    const y0 = B.bBase[i];
    let y1 = y0 + hgt;
    let effHgt = hgt;
    if (ringRoadClearance && ty !== 7) {
      const capY = ringRoadClearance(ring, cx, cz, minX, maxX, minZ, maxZ, y0, y1);
      if (capY < 0) continue;
      if (capY < y1) { y1 = capY; effHgt = Math.max(3.5, y1 - y0); }
    }
    const r = hash(i, 11), dist = dAt(cx, cz), isl = dist === 7, pal = PAL[ty] || PAL[0];
    const isJiageng = dist === 3 && (ty === 5 || ty === 6 || (ty !== 4 && effHgt <= 28 && r < 0.45));
    const isNanyang = dist === 1 && effHgt >= 7 && effHgt <= 22 && (ty === 0 || ty === 3 || ty === 8);
    const wall = isl && ty !== 6
      ? PAL[2][(r * PAL[2].length) | 0]
      : isNanyang
        ? NANYANG_WALL[(r * NANYANG_WALL.length) | 0]
        : pal[(r * pal.length) | 0];
    const roof = isJiageng
      ? JIAGENG_GREEN[(r * 3) | 0]
      : isl || ty === 2 || (ty === 5 && r < 0.7)
        ? TERRACOTTA[(r * 3) | 0]
        : ty === 4
          ? STEEL
          : wall.map((v) => v * 0.68);
    const useParapet = near && ty !== 7 && effHgt >= 6.5 && !isl && ty !== 2;
    geo.prism(ring, ty === 7 ? y1 - 0.6 : y0 - 2.5, y1, wall, roof, (isNanyang ? 5 : ty) + r * 0.98, !near, useParapet, false, ty === 7 ? y1 - 0.6 : y0);
    const spanX = maxX - minX, spanZ = maxZ - minZ;
    if (near && ty !== 7 && effHgt >= hgt - 0.5) {
      if ((isJiageng || isl || ty === 2) && hgt <= 22 && spanX >= 6 && spanZ >= 6 && spanX <= 42 && spanZ <= 42) {
        // 嘉庚/鼓浪屿/闽南 OSM 低多层附加坡屋顶脊
        geo.hipRoof(cx, cz, spanX * 0.78, spanZ * 0.78, 0, y1, 1.5 + r * 1.1, roof);
      } else if (hgt >= 42 && (ty === 3 || ty === 8 || ty === 6) && spanX > 11 && spanZ > 11) {
        // CBD 高层 OSM 建筑附加退台顶冠 + 夜间暖金灯带 + 航空障碍红灯
        const cw = Math.min(spanX * 0.64, 24), cd = Math.min(spanZ * 0.64, 24), ch = 3.2 + r * 3.8;
        geo.box(cx, cz, cw, cd, 0, y1 - 0.1, y1 + ch, wall.map((v) => v * 0.92), CONCRETE, 3 + r * 0.9, true);
        geo.box(cx, cz, cw + 0.4, cd + 0.4, 0, y1 + ch - 0.45, y1 + ch + 0.25, CROWN_GOLD, CROWN_GOLD, -3, false);
        if (hgt >= 82) {
          geo.box(cx, cz, 0.45, 0.45, 0, y1 + ch + 0.2, y1 + ch + 7.2, STEEL, STEEL, -1, false);
          geo.box(cx, cz, 0.65, 0.65, 0, y1 + ch + 7.2, y1 + ch + 8.0, BEACON_RED, BEACON_RED, -2, false);
        }
      } else if (hgt >= 16 && spanX > 9 && spanZ > 9) {
        const pw = Math.min(spanX * 0.36, 9.5), pd = Math.min(spanZ * 0.36, 8.0), ph = 2.4 + r * 2.2;
        const pCol = wall.map((v) => v * 0.84);
        geo.box(cx, cz, pw, pd, 0, y1 - 0.1, y1 + ph, pCol, CONCRETE, -1, false);
        if (hgt >= 26 && spanX > 14 && spanZ > 14) {
          geo.box(cx + pw * 0.52, cz - pd * 0.35, 2.2, 2.0, 0, y1 - 0.1, y1 + 1.5, STEEL, STEEL, -1, false);
        }
      }
    }
  }
  for (let j = B.boxStart[ck]; j < B.boxStart[ck + 1]; j++) {
    const o = j * 7, hgt = B.box[o + 5]; if (hgt < minH) continue;
    const bx = B.box[o], bz = B.box[o + 1], bw = B.box[o + 2], bd = B.box[o + 3], ba = B.box[o + 4], by = B.box[o + 6];
    const boxPad = Math.hypot(bw, bd) * 0.45;
    if (replaceZones.length && inReplaceZone(bx, bz, boxPad)) continue;
    const ty = B.boxType[j], r = hash(j, 5);
    // 近景大尺寸地块自动拆分为 2-3 栋错落有致的复合建筑群（双塔连裙房 / 联排南洋骑楼 / 院落住宅）
    if (near && bw > 28 && bd >= 11 && ty !== 4 && ty !== 7) {
      const ca = Math.cos(ba), sa = Math.sin(ba);
      const parts = bw > 44 ? 3 : 2;
      const gap = 2.6;
      const subW = (bw - gap * (parts - 1)) / parts;
      const wholeBlocked = boxClipsRoad ? boxClipsRoad(bx, bz, bw, bd, ba, by - 2.5, by + hgt, 0.75) : false;
      if (!wholeBlocked && hgt >= 28 && parts === 2 && (ty === 1 || ty === 3 || ty === 8)) {
        // 共享底部商业裙房 + 双塔楼
        geo.box(bx, bz, bw, bd, ba, by - 2.5, by + 4.8, PODIUM_STONE, CONCRETE, 3 + r * 0.9, true, false, by);
      }
      for (let p = 0; p < parts; p++) {
        const lx = -bw * 0.5 + subW * 0.5 + p * (subW + gap);
        const rh = hash(j * 13 + p, 23);
        const sh = hgt * (0.82 + rh * 0.30);
        const sx = bx + ca * lx, sz = bz + sa * lx, sd = bd * (0.88 + rh * 0.12);
        if (wholeBlocked && boxClipsRoad && boxClipsRoad(sx, sz, subW, sd, ba, by - 2.5, by + sh, 0.75)) continue;
        addDetailedBox(sx, sz, subW, sd, ba, by, sh, ty, hash(j * 17 + p, 7));
      }
    } else {
      if (boxClipsRoad && boxClipsRoad(bx, bz, bw, bd, ba, by - 2.5, by + hgt, 0.75)) continue;
      addDetailedBox(bx, bz, bw, bd, ba, by, hgt, ty, r);
    }
  }
}

// 城区空白地块高密无碰撞补全：扫描 lc ∈ {1, 16, 17} 未覆盖街区，按片区建筑风格填补连片真实建筑
function infillUrbanGaps(
  geo: Geo, ck: number, x0: number, z0: number,
  occAt: (x: number, z: number) => number,
  stamp: (x: number, z: number, r: number, v: number) => void,
  boxClipsRoad?: BoxRoadCheck
) {
  const step = 38;
  for (let gz = 24; gz < CH - 24; gz += step) {
    for (let gx = 24; gx < CH - 24; gx += step) {
      const key = ((x0 + gx) | 0) * 31 + ((z0 + gz) | 0) * 17 + ck;
      const jx = (hash(key, 1) - 0.5) * 10, jz = (hash(key, 2) - 0.5) * 10;
      const cx = x0 + gx + jx, cz = z0 + gz + jz;
      const lc = lcAt(cx, cz);
      if (lc !== 1 && lc !== 16 && lc !== 17) continue;
      const dist = dAt(cx, cz);
      if (dist === 0) continue;
      if (replaceZones.length && inReplaceZone(cx, cz, 18)) continue;
      const r1 = hash(key, 3), r2 = hash(key, 4), r3 = hash(key, 5);
      const w = lc === 16 ? 18 + r1 * 10 : dist === 7 ? 10 + r1 * 6 : 14 + r1 * 11;
      const d = lc === 16 ? 15 + r2 * 8 : dist === 7 ? 9 + r2 * 5 : 11 + r2 * 7;
      const rad = Math.hypot(w, d) * 0.5 + 4.5;
      // 9 点占用检测，严格避让道路、已有 OSM 建筑与栈桥
      let blocked = false;
      for (const [ox, oz] of [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad], [rad * 0.7, rad * 0.7], [-rad * 0.7, rad * 0.7], [rad * 0.7, -rad * 0.7], [-rad * 0.7, -rad * 0.7]]) {
        if (occAt(cx + ox, cz + oz) !== 0) { blocked = true; break; }
      }
      if (blocked) continue;
      const h0 = hAt(cx, cz), h1 = hAt(cx + w * 0.5, cz), h2 = hAt(cx - w * 0.5, cz), h3 = hAt(cx, cz + d * 0.5), h4 = hAt(cx, cz - d * 0.5);
      const minY = Math.min(h0, h1, h2, h3, h4), maxY = Math.max(h0, h1, h2, h3, h4);
      if (minY < 2.2 || maxY - minY > 6.5) continue;
      const ang = (Math.floor(r3 * 4) * Math.PI) / 4 + (r1 - 0.5) * 0.25;
      const ty = lc === 16 ? 3 : lc === 17 ? 5 : dist === 7 ? 2 : r2 < 0.28 ? 2 : 1;
      const hgt = lc === 16
        ? 18 + r3 * 28
        : dist === 7
          ? 7 + r3 * 6
          : dist === 1 || dist === 2
            ? 14 + r3 * 24
            : 10 + r3 * 16;
      if (boxClipsRoad && boxClipsRoad(cx, cz, w, d, ang, minY - 2.5, minY + hgt, 1.2)) continue;
      const wall = dist === 7 || ty === 2
        ? MINNAN_RED[(r1 * 3) | 0]
        : dist === 1 && hgt <= 22
          ? NANYANG_WALL[(r1 * NANYANG_WALL.length) | 0]
          : PAL[ty][(r1 * PAL[ty].length) | 0];
      const roof = dist === 3 && (ty === 5 || r2 < 0.45)
        ? JIAGENG_GREEN[(r2 * 3) | 0]
        : dist === 7 || ty === 2
          ? TERRACOTTA[(r2 * 3) | 0]
          : wall.map((v) => v * 0.68);
      const pitched = (dist === 7 || ty === 2 || (dist === 3 && hgt <= 20)) && hgt <= 20;
      geo.box(cx, cz, w, d, ang, minY - 2.5, minY + hgt, wall, roof, ty + r1 * 0.98, !pitched && hgt >= 7, false, minY);
      if (pitched) geo.hipRoof(cx, cz, w, d, ang, minY + hgt, 1.5 + r2 * 1.1, roof);
      else if (hgt >= 18) geo.box(cx, cz, w * 0.36, d * 0.36, ang, minY + hgt - 0.1, minY + hgt + 2.4 + r2 * 1.5, wall.map((v) => v * 0.84), CONCRETE, -1, false);
      stamp(cx, cz, rad - 1.5, 2);
    }
  }
}

function buildFar(ck: number) {
  const geo = new Geo();
  buildings(geo, ck, 20);
  for (let w = R.chunkStart[ck]; w < R.chunkStart[ck + 1]; w++) {
    const fl = R.wayFlags[w], cls = R.wayClass[w];
    if (!(fl & FL.bridge) || fl & FL.tunnel || cls > 3) continue;
    const pts = wayPts(w, 0), tg = tangents(pts), e = R.wayWidth[w] / 16 + 1;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i], q = pts[i - 1];
      if (Math.max(p[1] - hAt(p[0], p[2]), q[1] - hAt(q[0], q[2])) < 3) continue;
      geo.quad([q[0] + tg[i - 1][1] * e, q[1], q[2] - tg[i - 1][0] * e], [q[0] - tg[i - 1][1] * e, q[1], q[2] + tg[i - 1][0] * e], [p[0] - tg[i][1] * e, p[1], p[2] + tg[i][0] * e], [p[0] + tg[i][1] * e, p[1], p[2] - tg[i][0] * e], 0, 1, 0, CONCRETE.map((v) => v * 0.55), [0, 0, 0, 0, 0, 0, 0, 0], -1);
    }
    piers(geo, w, e);
  }
  const tr: Transferable[] = [];
  return { msg: { bld: geo.out(tr) }, tr };
}

// 全市 30x30 分块远景天际线 HLOD 打包：单次扫描全部高层塔楼 (>= 42 m)，每栋输出 11 个 float 给主线程单 DrawCall InstancedMesh
function buildSkyline() {
  const out: number[] = [];
  const totalChunks = 900;
  for (let ck = 0; ck < totalChunks; ck++) {
    for (let i = B.chunkStart[ck]; i < B.chunkStart[ck + 1]; i++) {
      const hgt = B.bHeight[i];
      if (hgt < 50) continue;
      let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (let p = B.bStart[i]; p < B.bStart[i + 1]; p++) {
        const rx = B.ring[p * 2], rz = B.ring[p * 2 + 1];
        if (rx < minX) minX = rx; if (rx > maxX) maxX = rx;
        if (rz < minZ) minZ = rz; if (rz > maxZ) maxZ = rz;
      }
      const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
      const w = Math.max(8, Math.min(85, maxX - minX)), d = Math.max(8, Math.min(85, maxZ - minZ));
      if (replaceZones.length && inReplaceZone(cx, cz, Math.max(w, d) * 0.45)) continue;
      const ty = B.bType[i], r = hash(i, 11), pal = PAL[ty] || PAL[0], col = pal[(r * pal.length) | 0];
      out.push(cx, B.bBase[i] - 2, cz, w, hgt + 2, d, 0, ck, col[0], col[1], col[2]);
    }
    for (let j = B.boxStart[ck]; j < B.boxStart[ck + 1]; j++) {
      const o = j * 7, hgt = B.box[o + 5];
      if (hgt < 52) continue;
      if (replaceZones.length && inReplaceZone(B.box[o], B.box[o + 1], Math.hypot(B.box[o + 2], B.box[o + 3]) * 0.45)) continue;
      const ty = B.boxType[j], r = hash(j, 5), pal = PAL[ty] || PAL[0], col = pal[(r * pal.length) | 0];
      out.push(B.box[o], B.box[o + 6] - 2, B.box[o + 1], B.box[o + 2], hgt + 2, B.box[o + 3], B.box[o + 4], ck, col[0], col[1], col[2]);
    }
  }
  const arr = new Float32Array(out);
  return { arr, tr: [arr.buffer] as Transferable[] };
}

self.onmessage = async (ev: MessageEvent) => {
  const m = ev.data;
  if (m.type === "init") {
    osmTrees = m.trees; treeRows = m.treeRows; replaceZones = m.replaceZones ?? [];
    ready = (async () => {
      const get = async (f: string) => parsePack(await fetchBuffer(m.base, f, m.version, m.cacheDb));
      const [h, lc, r, b, d] = await Promise.all(["height.bin", "landcover.bin", "roads.bin", "buildings.bin", "districts.bin"].map(get));
      H = h.s.h; LC = lc.s.lc; R = r.s; B = b.s; DI = d.s.d;
      RNAMES = r.header?.names ?? [];
    })();
    await ready;
    (self as any).postMessage({ type: "ready" });
    return;
  }
  if (m.type === "skyline") {
    await ready;
    const res = buildSkyline();
    (self as any).postMessage({ type: "skyline", data: res.arr }, res.tr);
    return;
  }
  if (m.type === "build") {
    await ready;
    try {
      const t0 = performance.now();
      const res = m.lod === "near" ? buildNear(m.ck, m.opt) : buildFar(m.ck);
      (self as any).postMessage({ type: "built", id: m.id, ck: m.ck, lod: m.lod, ms: performance.now() - t0, ...res.msg }, res.tr);
    } catch (e) {
      (self as any).postMessage({ type: "error", id: m.id, ck: m.ck, lod: m.lod, error: String(e) });
    }
  }
};
