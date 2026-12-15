import { CONFIG, DISTRICT_KEYS } from "../game/config";
import { fetchBuffer, parsePack, Pack } from "./pack";

export type Mode = "car" | "bike" | "foot";
export const F = { bridge: 1, tunnel: 2, oneway: 4, car: 8, bike: 16, foot: 32, palm: 64, link: 128, deck: 256, lit: 512, concept: 1024, steps: 2048 };
export interface RoadHit { way: number; seg: number; t: number; x: number; y: number; z: number; dist: number; a: number; b: number; dx: number; dz: number }
export interface Route { pts: Float32Array; length: number; nodes: number[]; ok: boolean; seconds: number }
export interface Poi { n: string; c: string; x: number; z: number; d: string; s: string; k?: string; en?: string; cu?: string }
export interface CollisionResult { hit: boolean; pushX: number; pushZ: number; nx: number; nz: number }
export interface DeckConstrainResult { hit: boolean; tx: number; tz: number; nx: number; nz: number }

interface PierBox { x: number; z: number; hw: number; hd: number; ca: number; sa: number; baseY: number; topY: number }
interface HeroCore { x: number; z: number; r: number; topY: number }

// 关键 3D 地标核心实体碰撞体（仅针对无 OSM 多边形或替换后需要实心核心的独立地标，半径保守不侵占周边道路）
const HERO_CORES: HeroCore[] = [
  { x: -1697, z: 8995, r: 16, topY: 300 },    // 世茂海峡大厦 A 塔
  { x: -1591, z: 9104, r: 16, topY: 300 },    // 世茂海峡大厦 B 塔
  { x: -2984, z: 5811, r: 18, topY: 340 },    // 厦门绿发新时代广场
  { x: -3721, z: 7738, r: 15, topY: 45 },     // 鼓浪屿八卦楼
  { x: -892, z: 8511, r: 7, topY: 35 },       // 南普陀寺万寿塔
  { x: -170, z: -5290, r: 14, topY: 54 },     // 集美学村南薰楼
  { x: 160, z: 9798, r: 16, topY: 22 },       // 胡里山炮台
  { x: 7953, z: 5569, r: 36, topY: 45 },      // 厦门国际会展中心主馆核心
  { x: -972, z: 8934, r: 18, topY: 55 },      // 厦大颂恩楼
  { x: -3175, z: -13263, r: 28, topY: 48 },   // 厦门北站站房核心
  { x: 1125, z: 5501, r: 20, topY: 38 },      // 厦门火车站南站房核心
  { x: -3186, z: -6990, r: 12, topY: 56 },    // 园博苑杏林阁
  { x: -2058, z: 3964, r: 8, topY: 45 },      // 狐尾山螺旋观景塔中柱
  { x: 3237, z: 10383, r: 7, topY: 35 },      // 盼归塔核心
  { x: 2892, z: 8696, r: 9, topY: 40 },       // 万石沧海螺旋塔中柱
];

const OX = -24576, OZ = -45056, CELL = 32, W = 1921;
const TM = { a: 6378137, e2: 0.0066943799901413165 }; // WGS84
const SPEED: Record<Mode, number[]> = {
  car: [25, 20, 15, 13, 11, 8, 5, 0, 0, 0, 4, 0],
  bike: [0, 6, 9, 9, 9, 8, 7, 5, 3, 10, 5, 0],
  foot: [0, 1.2, 1.4, 1.4, 1.4, 1.4, 1.4, 1.5, 1.5, 1.3, 1.3, 0],
};

export class WorldData {
  h!: Int16Array; lc!: Uint8Array; dist!: Uint8Array;
  roads!: Pack; bld!: Pack; city: any;
  nodes!: Float32Array; wayStart!: Uint32Array; wayNodes!: Uint32Array; wayClass!: Uint8Array; wayFlags!: Uint16Array; wayWidth!: Uint8Array; wayName!: Uint16Array;
  roadNames: string[] = [];
  // 路段空间索引（128 m 网格，CSR）
  private gN = 480; private gStart!: Uint32Array; private gItems!: Uint32Array;
  // 邻接表 CSR：adjTo / adjWay（最高位 = 逆向）
  private adjStart!: Uint32Array; private adjTo!: Uint32Array; private adjWay!: Uint32Array;
  private gScore!: Float32Array; private stamp!: Uint32Array; private came!: Int32Array; private gen = 0;
  private aHeapN = new Int32Array(16384); private aHeapF = new Float32Array(16384);
  private colCells = new Map<number, number[]>(); private colBuilt = new Map<number, number[]>();
  private colPiers = new Map<number, PierBox[]>(); private colPierBuilt = new Map<number, number[]>();
  private heroCells = new Map<number, HeroCore[]>();
  private _seenIds = new Int32Array(256);
  private _deckInfo = { valid: false, y: 0, isTunnel: false, isBridge: false };
  private _obbOut = { nx: 0, nz: 0, pen: 0 };
  private _probe = { x: 0, z: 0 };
  version = "";

  async load(onProgress: (msg: string, f: number) => void) {
    onProgress("读取城市索引 city.json", 0.05);
    const r = await fetch(CONFIG.dataBase + "city.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("缺少 /data/city.json，请先运行 tools/gis 数据管线（见 README）。");
    this.city = await r.json();
    this.version = this.city.meta.generatedAt;
    const names = CONFIG.dataFiles;
    onProgress("并发加载城市二进制数据包（IndexedDB 缓存）", 0.25);
    const bufs = await Promise.all(names.map((nm) => fetchBuffer(CONFIG.dataBase, nm, this.version, CONFIG.cacheDb)));
    const packs: Record<string, Pack> = {};
    for (let i = 0; i < names.length; i++) packs[names[i]] = parsePack(bufs[i]);
    this.h = packs["height.bin"].s.h; this.lc = packs["landcover.bin"].s.lc; this.dist = packs["districts.bin"].s.d;
    this.roads = packs["roads.bin"]; this.bld = packs["buildings.bin"];
    const s = this.roads.s;
    this.nodes = s.nodes; this.wayStart = s.wayStart; this.wayNodes = s.wayNodes; this.wayClass = s.wayClass; this.wayFlags = s.wayFlags; this.wayWidth = s.wayWidth; this.wayName = s.wayName;
    this.roadNames = this.roads.header.names;
    onProgress("建立路网空间索引与寻路图", 0.75);
    // 游戏规则（与现实一致）：鼓浪屿全岛禁行机动车。OSM 中岛上的内部道路默认带机动车路权，这里统一去除。
    for (let w = 0; w < this.wayClass.length; w++) for (let i = this.wayStart[w]; i < this.wayStart[w + 1]; i++) { const n = this.wayNodes[i] * 3; if (this.districtAt(this.nodes[n], this.nodes[n + 1]) === "gulangyu") { this.wayFlags[w] &= ~F.car; break; } }
    this.buildIndex();
    this.buildGraph();
    this.buildComponents();
    this.buildHeroIndex();
  }

  private buildHeroIndex() {
    this.heroCells.clear();
    for (let i = 0; i < HERO_CORES.length; i++) {
      const h = HERO_CORES[i];
      const c0 = Math.floor((h.x - h.r - OX) / 64), c1 = Math.floor((h.x + h.r - OX) / 64);
      const r0 = Math.floor((h.z - h.r - OZ) / 64), r1 = Math.floor((h.z + h.r - OZ) / 64);
      for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
        const k = cz * 960 + cx;
        let l = this.heroCells.get(k);
        if (!l) { l = []; this.heroCells.set(k, l); }
        l.push(h);
      }
    }
  }

  // ---------- 栅格查询
  heightAt(x: number, z: number): number {
    const fx = Math.min(1919.999, Math.max(0, (x - OX) / CELL)), fz = Math.min(1919.999, Math.max(0, (z - OZ) / CELL));
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * W + ix, h = this.h;
    return ((h[i] * (1 - tx) + h[i + 1] * tx) * (1 - tz) + (h[i + W] * (1 - tx) + h[i + W + 1] * tx) * tz) * 0.05;
  }
  landcoverAt(x: number, z: number): number {
    const ix = ((x - OX) / CELL) | 0, iz = ((z - OZ) / CELL) | 0;
    return ix < 0 || iz < 0 || ix >= 1920 || iz >= 1920 ? 20 : this.lc[iz * 1920 + ix];
  }
  districtAt(x: number, z: number): string {
    const ix = ((x - OX) / 128) | 0, iz = ((z - OZ) / 128) | 0;
    return ix < 0 || iz < 0 || ix >= 480 || iz >= 480 ? "" : DISTRICT_KEYS[this.dist[iz * 480 + ix]];
  }
  // 横轴墨卡托（WGS84 椭球，中央经线 lon0，原点纬度 lat0，k=1）正/逆变换，Snyder 级数公式；
  // 与数据管线 tools/gis/xl_common.py 的 pyproj 定义一致（全市范围内误差为毫米级）。世界坐标 x = 东，z = -北。
  private meridian(phi: number) { const e2 = TM.e2, e4 = e2 * e2, e6 = e4 * e2; return TM.a * ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi - ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) - ((35 * e6) / 3072) * Math.sin(6 * phi)); }
  toLonLat(x: number, z: number): [number, number] {
    const { a, e2 } = TM, ep2 = e2 / (1 - e2), lat0 = (CONFIG.geo.lat0 * Math.PI) / 180, M = this.meridian(lat0) - z, e4 = e2 * e2, e6 = e4 * e2;
    const mu = M / (a * (1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const p1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
    const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1), C1 = ep2 * c * c, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = (a * (1 - e2)) / Math.pow(1 - e2 * s * s, 1.5), D = x / N1;
    const lat = p1 - ((N1 * t) / R1) * ((D * D) / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);
    const lon = (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) / c;
    return [CONFIG.geo.lon0 + (lon * 180) / Math.PI, (lat * 180) / Math.PI];
  }
  fromLonLat(lon: number, lat: number): [number, number] {
    const { a, e2 } = TM, ep2 = e2 / (1 - e2), phi = (lat * Math.PI) / 180, s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
    const N = a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep2 * c * c, A = (((lon - CONFIG.geo.lon0) * Math.PI) / 180) * c;
    const x = N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120);
    const n = this.meridian(phi) - this.meridian((CONFIG.geo.lat0 * Math.PI) / 180) + N * t * ((A * A) / 2 + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 + ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720);
    return [x, -n];
  }

  // ---------- 路网索引
  private buildIndex() {
    const { nodes, wayStart, wayNodes } = this, n = this.gN, counts = new Uint32Array(n * n + 1), nw = this.wayClass.length;
    const visit = (cb: (cell: number, way: number, seg: number) => void) => {
      for (let w = 0; w < nw; w++) {
        for (let i = wayStart[w]; i < wayStart[w + 1] - 1; i++) {
          const a = wayNodes[i] * 3, b = wayNodes[i + 1] * 3;
          const ax = nodes[a], az = nodes[a + 1], bx = nodes[b], bz = nodes[b + 1];
          // 精确登记：路段（外扩 PAD 米，覆盖路面半宽）与网格单元矩形相交即登记，
          // 保证 deckAt / nearestRoad 在单元边角处也能查到该路段（长隧道/桥梁的稀疏节点尤其需要）。
          const PAD = 14, c0 = Math.max(0, Math.floor((Math.min(ax, bx) - PAD - OX) / 128)), c1 = Math.min(n - 1, Math.floor((Math.max(ax, bx) + PAD - OX) / 128)), r0 = Math.max(0, Math.floor((Math.min(az, bz) - PAD - OZ) / 128)), r1 = Math.min(n - 1, Math.floor((Math.max(az, bz) + PAD - OZ) / 128));
          const dx = bx - ax, dz = bz - az;
          for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
            if (c0 !== c1 && r0 !== r1) { // 斜向路段：线段与外扩矩形做 slab 裁剪
              const x0 = OX + cx * 128 - PAD, x1 = x0 + 128 + PAD * 2, z0 = OZ + cz * 128 - PAD, z1 = z0 + 128 + PAD * 2; let t0 = 0, t1 = 1;
              if (Math.abs(dx) < 1e-9) { if (ax < x0 || ax > x1) continue; } else { const u = (x0 - ax) / dx, v = (x1 - ax) / dx; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
              if (Math.abs(dz) < 1e-9) { if (az < z0 || az > z1) continue; } else { const u = (z0 - az) / dz, v = (z1 - az) / dz; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
              if (t0 > t1) continue;
            }
            cb(cz * n + cx, w, i - wayStart[w]);
          }
        }
      }
    };
    visit((c) => counts[c + 1]++);
    for (let i = 0; i < n * n; i++) counts[i + 1] += counts[i];
    this.gStart = counts.slice();
    this.gItems = new Uint32Array(counts[n * n]);
    const fill = counts.slice(0, n * n);
    visit((c, w, sg) => { this.gItems[fill[c]++] = ((w << 10) | (sg & 1023)) >>> 0; });
  }

  // 遍历矩形范围内的路段（供小地图/地图绘制）
  segmentsIn(x0: number, z0: number, x1: number, z1: number, cb: (way: number, ax: number, az: number, bx: number, bz: number) => void) {
    const n = this.gN, c0 = Math.max(0, ((x0 - OX) / 128) | 0), c1 = Math.min(n - 1, ((x1 - OX) / 128) | 0), r0 = Math.max(0, ((z0 - OZ) / 128) | 0), r1 = Math.min(n - 1, ((z1 - OZ) / 128) | 0), nd = this.nodes;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const k = r * n + c; for (let p = this.gStart[k]; p < this.gStart[k + 1]; p++) { const item = this.gItems[p], w = item >>> 10, i = this.wayStart[w] + (item & 1023), a = this.wayNodes[i] * 3, b = this.wayNodes[i + 1] * 3; cb(w, nd[a], nd[a + 1], nd[b], nd[b + 1]); } }
  }

  private buildGraph() {
    const nn = this.nodes.length / 3, { wayStart, wayNodes } = this, nw = this.wayClass.length;
    const deg = new Uint32Array(nn + 1);
    for (let w = 0; w < nw; w++) {
      if (this.wayClass[w] === 11) continue;
      for (let i = wayStart[w]; i < wayStart[w + 1] - 1; i++) { deg[wayNodes[i] + 1]++; deg[wayNodes[i + 1] + 1]++; }
    }
    for (let i = 0; i < nn; i++) deg[i + 1] += deg[i];
    this.adjStart = deg.slice();
    this.adjTo = new Uint32Array(deg[nn]); this.adjWay = new Uint32Array(deg[nn]);
    const fill = deg.slice(0, nn);
    for (let w = 0; w < nw; w++) {
      if (this.wayClass[w] === 11) continue;
      for (let i = wayStart[w]; i < wayStart[w + 1] - 1; i++) {
        const a = wayNodes[i], b = wayNodes[i + 1];
        let p = fill[a]++; this.adjTo[p] = b; this.adjWay[p] = w;
        p = fill[b]++; this.adjTo[p] = a; this.adjWay[p] = w | 0x80000000;
      }
    }
    this.gScore = new Float32Array(nn); this.stamp = new Uint32Array(nn); this.came = new Int32Array(nn);
  }

  // 各交通方式的路网连通分量（忽略单行方向）。用于把起终点吸附到“真正连得上”的道路，
  // 避免吸附到 OSM 中孤立的内部道路 / 停车场通道而导致寻路失败。
  comp: Record<Mode, Int32Array> = {} as any; compSize: Record<Mode, Uint32Array> = {} as any;
  private buildComponents() {
    const nn = this.nodes.length / 3;
    for (const mode of ["car", "bike", "foot"] as Mode[]) {
      const comp = new Int32Array(nn).fill(-1), sizes: number[] = [], st: number[] = [];
      for (let i = 0; i < nn; i++) {
        if (comp[i] >= 0) continue; let any = false;
        for (let p = this.adjStart[i]; p < this.adjStart[i + 1]; p++) if (this.allows(this.adjWay[p] & 0x7fffffff, mode)) { any = true; break; }
        if (!any) continue; const id = sizes.length; let n = 0; comp[i] = id; st.push(i);
        while (st.length) { const u = st.pop()!; n++; for (let p = this.adjStart[u]; p < this.adjStart[u + 1]; p++) { if (!this.allows(this.adjWay[p] & 0x7fffffff, mode)) continue; const v = this.adjTo[p]; if (comp[v] < 0) { comp[v] = id; st.push(v); } } }
        sizes.push(n);
      }
      this.comp[mode] = comp; this.compSize[mode] = Uint32Array.from(sizes);
    }
  }
  wayComp(way: number, mode: Mode) { return this.comp[mode][this.wayNodes[this.wayStart[way]]]; }
  // 吸附到连通的路网：优先选择属于较大连通分量（≥ minSize 个节点）的道路，除非它比最近道路远出 extra 米以上
  snapRoad(x: number, z: number, mode: Mode, maxDist = 400, filter?: (way: number) => boolean, minSize = 80, extra = 450): RoadHit | null {
    const any = this.nearestRoad(x, z, mode, maxDist, filter); if (!any) return null;
    const S = this.compSize[mode]; if (S[this.wayComp(any.way, mode)] >= minSize) return any;
    const big = this.nearestRoad(x, z, mode, Math.min(maxDist, any.dist + extra), (w) => S[this.wayComp(w, mode)] >= minSize && (!filter || filter(w)));
    return big ?? any;
  }

  neighbors(node: number): { to: number; way: number; rev: boolean }[] {
    const out = [];
    for (let p = this.adjStart[node]; p < this.adjStart[node + 1]; p++) out.push({ to: this.adjTo[p], way: this.adjWay[p] & 0x7fffffff, rev: this.adjWay[p] >>> 31 === 1 });
    return out;
  }

  allows(way: number, mode: Mode): boolean {
    const f = this.wayFlags[way], c = this.wayClass[way];
    if (c === 11) return false;
    if (mode === "car") return (f & F.car) !== 0;
    if (mode === "bike") return (f & F.bike) !== 0 || ((f & F.foot) !== 0 && (f & F.steps) === 0);
    return (f & F.foot) !== 0 || (f & F.bike) !== 0;
  }
  private edgeSpeed(way: number, mode: Mode): number {
    const f = this.wayFlags[way];
    let v = SPEED[mode][this.wayClass[way]] || 1;
    if (mode === "bike" && !(f & F.bike)) v = 1.6; // 推行
    if (mode === "foot" && !(f & F.foot)) v = 0.9;
    if (f & F.link) v *= 0.8;
    return v;
  }

  nearestRoad(x: number, z: number, mode: Mode | null, maxDist = 400, filter?: (way: number) => boolean): RoadHit | null {
    const n = this.gN, { nodes, wayStart, wayNodes } = this;
    const c0x = ((x - OX) / 128) | 0, c0z = ((z - OZ) / 128) | 0, rmax = Math.ceil(maxDist / 128);
    let best: RoadHit | null = null, bd = maxDist, bd2 = maxDist * maxDist;
    for (let r = 0; r <= rmax; r++) {
      if (best && bd < (r - 1) * 128) break;
      for (let cz = c0z - r; cz <= c0z + r; cz++) {
        for (let cx = c0x - r; cx <= c0x + r; cx++) {
          if (Math.max(Math.abs(cx - c0x), Math.abs(cz - c0z)) !== r || cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
          const c = cz * n + cx;
          for (let p = this.gStart[c]; p < this.gStart[c + 1]; p++) {
            const item = this.gItems[p], w = item >>> 10, sg = item & 1023;
            if (mode && !this.allows(w, mode)) continue;
            if (filter && !filter(w)) continue;
            const ia = wayNodes[wayStart[w] + sg], ib = wayNodes[wayStart[w] + sg + 1], a = ia * 3, b = ib * 3;
            const ax = nodes[a], az = nodes[a + 1], dx = nodes[b] - ax, dz = nodes[b + 1] - az, l2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
            const px = ax + dx * t, pz = az + dz * t, ex = x - px, ez = z - pz, d2 = ex * ex + ez * ez;
            if (d2 < bd2) { bd2 = d2; bd = Math.sqrt(d2); const l = Math.sqrt(l2); best = { way: w, seg: sg, t, x: px, z: pz, y: nodes[a + 2] + (nodes[b + 2] - nodes[a + 2]) * t, dist: bd, a: ia, b: ib, dx: dx / l, dz: dz / l }; }
          }
        }
      }
    }
    return best;
  }

  // 桥面/隧道路面：返回与 curY 垂直距离最近的结构路面高度
  deckHalfWidth(w: number): number {
    const hw = this.wayWidth[w] / 16, cls = this.wayClass[w], fl = this.wayFlags[w];
    if (cls === 7 || cls === 8) return Math.max(hw, 1.55);
    if (cls === 9) return Math.max(hw, 1.85);
    if ((fl & F.palm) && cls >= 1 && cls <= 4 && !(fl & F.link)) return hw + 4.9;
    if (cls >= 1 && cls <= 5 && (fl & F.foot) && !(fl & F.link)) return hw + (cls === 5 ? 1.6 : 2.5);
    return hw;
  }
  deckAt(x: number, z: number, curY: number): number | null {
    const n = this.gN, cx0 = ((x - OX) / 128) | 0, cz0 = ((z - OZ) / 128) | 0;
    const { nodes, wayStart, wayNodes } = this;
    let best: number | null = null, bd = 1e9;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cx = cx0 + dx, cz = cz0 + dz;
      if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
      const c = cz * n + cx;
      for (let p = this.gStart[c]; p < this.gStart[c + 1]; p++) {
        const item = this.gItems[p], w = item >>> 10;
        if (!(this.wayFlags[w] & (F.bridge | F.tunnel | F.deck))) continue;
        const sg = item & 1023, a = wayNodes[wayStart[w] + sg] * 3, b = wayNodes[wayStart[w] + sg + 1] * 3;
        const ax = nodes[a], az = nodes[a + 1], sx = nodes[b] - ax, sz = nodes[b + 1] - az, l2 = sx * sx + sz * sz || 1;
        const t = ((x - ax) * sx + (z - az) * sz) / l2;
        if (t < -0.04 || t > 1.04) continue;
        const tc = Math.max(0, Math.min(1, t)), ex = x - ax - sx * tc, ez = z - az - sz * tc, lim = this.deckHalfWidth(w) + 0.9;
        if (ex * ex + ez * ez > lim * lim) continue;
        const y = nodes[a + 2] + (nodes[b + 2] - nodes[a + 2]) * tc, dv = Math.abs(y - curY);
        if (dv < bd) { bd = dv; best = y; }
      }
    }
    return best;
  }

  // 3D 高度感知的路权查询：优先匹配当前高度层允许该交通方式通行的重叠/并行道路，避免紧邻人行道或桥下步行道误报禁行
  roadStateAt(x: number, z: number, curY: number, mode: Mode): { onRoad: boolean; allowedHit: RoadHit | null; anyHit: RoadHit | null; blockedWay: number } {
    const n = this.gN, cx0 = ((x - OX) / 128) | 0, cz0 = ((z - OZ) / 128) | 0;
    const { nodes, wayStart, wayNodes } = this;
    let allowBest: RoadHit | null = null, allowD = 1e9;
    let anyBest: RoadHit | null = null, anyD = 1e9;
    let blockedWay = -1, blockedD = 1e9;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cx = cx0 + dx, cz = cz0 + dz;
      if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
      const c = cz * n + cx;
      for (let p = this.gStart[c]; p < this.gStart[c + 1]; p++) {
        const item = this.gItems[p], w = item >>> 10, sg = item & 1023;
        if (this.wayClass[w] === 11) continue;
        const ia = wayNodes[wayStart[w] + sg], ib = wayNodes[wayStart[w] + sg + 1], a = ia * 3, b = ib * 3;
        const ax = nodes[a], az = nodes[a + 1], sx = nodes[b] - ax, sz = nodes[b + 1] - az, l2 = sx * sx + sz * sz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / l2));
        const px = ax + sx * t, pz = az + sz * t, ex = x - px, ez = z - pz, d2 = ex * ex + ez * ez;
        const hw = this.deckHalfWidth(w);
        const lim = hw + 4.5;
        if (d2 > lim * lim) continue;
        const wy = (this.wayFlags[w] & (F.bridge | F.tunnel | F.deck)) ? (nodes[a + 2] + (nodes[b + 2] - nodes[a + 2]) * t) : this.heightAt(px, pz);
        if (Math.abs(wy - curY) > 3.4) continue;
        const d = Math.sqrt(d2), l = Math.sqrt(l2);
        const hit: RoadHit = { way: w, seg: sg, t, x: px, z: pz, y: wy, dist: d, a: ia, b: ib, dx: sx / l, dz: sz / l };
        if (d < anyD) { anyD = d; anyBest = hit; }
        if (this.allows(w, mode)) {
          if (d <= hw + 2.8 && d < allowD) { allowD = d; allowBest = hit; }
        } else if (d <= hw + 0.6 && d < blockedD) {
          blockedD = d; blockedWay = w;
        }
      }
    }
    if (allowBest) return { onRoad: true, allowedHit: allowBest, anyHit: anyBest, blockedWay: -1 };
    return { onRoad: !!anyBest && anyD <= this.deckHalfWidth(anyBest.way) + 3.0, allowedHit: null, anyHit: anyBest, blockedWay };
  }

  // 查询指定位置所处的结构路面信息（区分高架/桥面与隧道），零分配写入 _deckInfo
  private deckInfoAt(x: number, z: number, curY: number) {
    const info = this._deckInfo;
    info.valid = false; info.y = 0; info.isTunnel = false; info.isBridge = false;
    const n = this.gN, cx0 = ((x - OX) / 128) | 0, cz0 = ((z - OZ) / 128) | 0;
    const { nodes, wayStart, wayNodes } = this;
    let bd = 1e9;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cx = cx0 + dx, cz = cz0 + dz;
      if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
      const c = cz * n + cx;
      for (let p = this.gStart[c]; p < this.gStart[c + 1]; p++) {
        const item = this.gItems[p], w = item >>> 10;
        const fl = this.wayFlags[w];
        if (!(fl & (F.bridge | F.tunnel | F.deck))) continue;
        const sg = item & 1023, a = wayNodes[wayStart[w] + sg] * 3, b = wayNodes[wayStart[w] + sg + 1] * 3;
        const ax = nodes[a], az = nodes[a + 1], sx = nodes[b] - ax, sz = nodes[b + 1] - az, l2 = sx * sx + sz * sz || 1;
        const t = ((x - ax) * sx + (z - az) * sz) / l2;
        if (t < -0.04 || t > 1.04) continue;
        const tc = Math.max(0, Math.min(1, t)), ex = x - ax - sx * tc, ez = z - az - sz * tc;
        const isTun = (fl & F.tunnel) !== 0;
        const lim = isTun ? (this.wayWidth[w] / 16 + 0.55) : (this.deckHalfWidth(w) + 1.0);
        if (ex * ex + ez * ez > lim * lim) continue;
        const y = nodes[a + 2] + (nodes[b + 2] - nodes[a + 2]) * tc, dv = Math.abs(y - curY);
        if (dv < bd) {
          bd = dv; info.valid = true; info.y = y;
          info.isTunnel = isTun;
          info.isBridge = (fl & (F.bridge | F.deck)) !== 0 && !isTun;
        }
      }
    }
    return info;
  }

  // 高架桥 / 空中健康步道 / 空中自行车道 / 隧道 两侧护栏与洞壁物理碰撞约束：
  // 支持朝向投影（halfLen/halfWid），防止车头/车尾穿出护栏或隧道壁，同时在引坡/洞口平滑放行。
  constrainDeck(
    prevX: number, prevZ: number, p: { x: number; z: number }, curY: number, radius: number, mode: Mode,
    yaw?: number, halfLen?: number, halfWid?: number, out?: DeckConstrainResult
  ): DeckConstrainResult {
    const res: DeckConstrainResult = out ?? { hit: false, tx: 0, tz: 0, nx: 0, nz: 0 };
    res.hit = false; res.tx = 0; res.tz = 0; res.nx = 0; res.nz = 0;
    const prevInfo = this.deckInfoAt(prevX, prevZ, curY);
    if (!prevInfo.valid || Math.abs(prevInfo.y - curY) > 2.4) return res;
    const prevTerrain = this.heightAt(prevX, prevZ);
    // 仅在车辆当前高度确实处于地下隧道内部（覆土 >= 1.2 m）或高架桥/栈桥上方（离地 >= 0.9 m）时启用约束，
    // 避免平接洞口或匝道旁边的地面道路车辆被相邻结构误吸附锁死
    const inTunnel = prevInfo.isTunnel && (prevTerrain - prevInfo.y >= 1.2) && (prevTerrain - curY >= 1.2);
    const onElevatedBridge = prevInfo.isBridge && (prevInfo.y - prevTerrain >= 0.9) && (curY - prevTerrain >= 0.9);
    // 既不在高架桥上也不在地下隧道内，不启用护栏/洞壁约束
    if (!inTunnel && !onElevatedBridge) return res;

    const useObb = yaw !== undefined && halfLen !== undefined && halfWid !== undefined;
    const fx = useObb ? Math.sin(yaw!) : 0, fz = useObb ? Math.cos(yaw!) : 1;
    const rx = fz, rz = -fx;

    const n = this.gN, cx0 = ((p.x - OX) / 128) | 0, cz0 = ((p.z - OZ) / 128) | 0;
    const { nodes, wayStart, wayNodes } = this;
    let bestWay = -1, bestOverflow = 1e9, bestPx = prevX, bestPz = prevZ, bestTx = 0, bestTz = 1, bestMaxD = 1, bestAtEnd = false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cx = cx0 + dx, cz = cz0 + dz;
      if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
      const c = cz * n + cx;
      for (let q = this.gStart[c]; q < this.gStart[c + 1]; q++) {
        const item = this.gItems[q], w = item >>> 10;
        const fl = this.wayFlags[w];
        if (!(fl & (F.bridge | F.tunnel | F.deck))) continue;
        if (mode === "car" && !(fl & F.car)) continue;
        const sg = item & 1023, a = wayNodes[wayStart[w] + sg] * 3, b = wayNodes[wayStart[w] + sg + 1] * 3;
        const ax = nodes[a], az = nodes[a + 1], sx = nodes[b] - ax, sz = nodes[b + 1] - az, l2 = sx * sx + sz * sz || 1;
        const rawT = ((p.x - ax) * sx + (p.z - az) * sz) / l2;
        const t = Math.max(0, Math.min(1, rawT));
        const px = ax + sx * t, pz = az + sz * t;
        const wy = nodes[a + 2] + (nodes[b + 2] - nodes[a + 2]) * t;
        if (Math.abs(wy - curY) > 2.6) continue;
        const l = Math.sqrt(l2), tx = sx / l, tz = sz / l;
        const segTunnel = (fl & F.tunnel) !== 0;
        const wallHw = segTunnel
          ? (this.wayWidth[w] / 16 + 0.52)
          : (mode === "car" ? this.wayWidth[w] / 16 + 0.06 : this.deckHalfWidth(w));
        // 车辆外框沿护栏/洞壁法线的投影半宽，确保斜撞时车头/车尾不穿出护栏
        let effR = radius;
        if (useObb) {
          const wnx = -tz, wnz = tx;
          const proj = Math.abs(fx * wnx + fz * wnz) * halfLen! + Math.abs(rx * wnx + rz * wnz) * halfWid!;
          effR = Math.max(radius, Math.min(proj, wallHw - 0.18));
        }
        const maxD = Math.max(0.25, wallHw - effR);
        const d = Math.hypot(p.x - px, p.z - pz);
        if (d <= maxD + 0.04) return res;
        const overflow = d - maxD;
        if (overflow < bestOverflow) {
          bestOverflow = overflow; bestWay = w; bestPx = px; bestPz = pz; bestMaxD = maxD;
          bestTx = tx; bestTz = tz; bestAtEnd = rawT < -0.01 || rawT > 1.01;
        }
      }
    }
    // 接地引坡出口或隧道洞口平接地面处，允许平滑驶出
    const nextT = this.heightAt(p.x, p.z);
    if (!inTunnel && Math.abs(nextT - curY) < 0.95) return res;
    if (inTunnel && (nextT - curY < 1.2 || (bestAtEnd && Math.abs(nextT - curY) < 1.8))) return res;
    if (bestWay < 0) {
      p.x = prevX; p.z = prevZ;
      res.hit = true;
      return res;
    }
    const ox = p.x - bestPx, oz = p.z - bestPz, ol = Math.hypot(ox, oz) || 1;
    const outNx = ox / ol, outNz = oz / ol;
    p.x = bestPx + outNx * bestMaxD;
    p.z = bestPz + outNz * bestMaxD;
    res.hit = true;
    res.tx = bestTx; res.tz = bestTz;
    // 指向桥面/隧道内侧的碰撞法线
    res.nx = -outNx; res.nz = -outNz;
    return res;
  }

  // 可站立表面：优先垂直距离 3 m 内的桥面/隧道，否则为地形
  surfaceAt(x: number, z: number, curY: number): number {
    const t = this.heightAt(x, z), d = this.deckAt(x, z, curY);
    // 只有与当前高度连续（±1.5 m）的结构路面才会被“踩上”：匝道在端点处与地面连续，
    // 这样不会被相邻的另一幅高架/隧道引道（高差数米）误吸附而形成台阶。
    if (d !== null && Math.abs(d - curY) < 1.5 && (Math.abs(d - curY) <= Math.abs(t - curY) + 0.6 || d > t)) return d;
    if (d !== null && t > curY + 3.2 && d < t) return d; // 隧道内：地形在头顶
    return t;
  }

  // ---------- A* 寻路（按交通方式应用不同路网规则）
  route(sx: number, sz: number, ex: number, ez: number, mode: Mode): Route {
    let s = this.snapRoad(sx, sz, mode, 1500), e = this.snapRoad(ex, ez, mode, 1500);
    if (s && e && this.wayComp(s.way, mode) !== this.wayComp(e.way, mode)) { // 起终点不在同一连通分量：把其中一端改吸附到对方所在分量
      const cs = this.wayComp(s.way, mode), ce = this.wayComp(e.way, mode);
      const s2 = this.nearestRoad(sx, sz, mode, 1500, (w) => this.wayComp(w, mode) === ce), e2 = this.nearestRoad(ex, ez, mode, 1500, (w) => this.wayComp(w, mode) === cs);
      if (s2 && (!e2 || s2.dist - s.dist <= e2.dist - e.dist)) s = s2; else if (e2) e = e2;
    }
    const fail: Route = { pts: new Float32Array([sx, this.heightAt(sx, sz), sz, ex, this.heightAt(ex, ez), ez]), length: Math.hypot(ex - sx, ez - sz), nodes: [], ok: false, seconds: 0 };
    if (!s || !e) return fail;
    // 鼓浪屿全岛步行：任何车辆都不能把岛上地点作为起终点
    if (mode !== "foot" && (this.districtAt(sx, sz) === "gulangyu" || this.districtAt(ex, ez) === "gulangyu")) return fail;
    const { nodes, gScore, stamp, came } = this, gen = ++this.gen;
    const goal = e.t < 0.5 ? e.a : e.b, start = s.t < 0.5 ? s.a : s.b;
    const gx = nodes[goal * 3], gz = nodes[goal * 3 + 1], vmax = mode === "car" ? 25 : mode === "bike" ? 10 : 1.5;
    let hLen = 0;
    const push = (node: number, f: number) => {
      if (hLen >= this.aHeapN.length) {
        const nn = new Int32Array(this.aHeapN.length * 2), nf = new Float32Array(this.aHeapF.length * 2);
        nn.set(this.aHeapN); nf.set(this.aHeapF); this.aHeapN = nn; this.aHeapF = nf;
      }
      const hn = this.aHeapN, hf = this.aHeapF;
      let i = hLen++;
      while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hn[i] = hn[p]; hf[i] = hf[p]; i = p; }
      hn[i] = node; hf[i] = f;
    };
    const pop = () => {
      const hn = this.aHeapN, hf = this.aHeapF;
      const top = hn[0], n = --hLen;
      if (n > 0) {
        const ln = hn[n], lf = hf[n];
        let i = 0;
        for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && hf[c + 1] < hf[c]) c++; if (hf[c] >= lf) break; hn[i] = hn[c]; hf[i] = hf[c]; i = c; }
        hn[i] = ln; hf[i] = lf;
      }
      return top;
    };
    gScore[start] = 0; stamp[start] = gen; came[start] = -1;
    push(start, 0);
    let found = false, guard = 0;
    while (hLen > 0 && guard++ < 900000) {
      const u = pop();
      if (u === goal) { found = true; break; }
      const gu = gScore[u], ux = nodes[u * 3], uz = nodes[u * 3 + 1];
      for (let p = this.adjStart[u]; p < this.adjStart[u + 1]; p++) {
        const w = this.adjWay[p] & 0x7fffffff;
        if (!this.allows(w, mode)) continue;
        if (mode === "car" && this.adjWay[p] >>> 31 && this.wayFlags[w] & F.oneway) continue;
        const v = this.adjTo[p], vx = nodes[v * 3], vz = nodes[v * 3 + 1];
        const g = gu + Math.hypot(vx - ux, vz - uz) / this.edgeSpeed(w, mode);
        if (stamp[v] === gen && gScore[v] <= g) continue;
        stamp[v] = gen; gScore[v] = g; came[v] = u;
        push(v, g + Math.hypot(gx - vx, gz - vz) / vmax);
      }
    }
    if (!found) return fail;
    const seq: number[] = [];
    for (let u = goal; u !== -1; u = came[u]) seq.push(u);
    seq.reverse();
    const pts = new Float32Array((seq.length + 2) * 3);
    pts.set([sx, this.surfaceAt(sx, sz, s.y), sz], 0);
    let len = 0;
    for (let i = 0; i < seq.length; i++) { pts[(i + 1) * 3] = nodes[seq[i] * 3]; pts[(i + 1) * 3 + 1] = nodes[seq[i] * 3 + 2]; pts[(i + 1) * 3 + 2] = nodes[seq[i] * 3 + 1]; }
    pts.set([ex, this.surfaceAt(ex, ez, e.y), ez], (seq.length + 1) * 3);
    for (let i = 3; i < pts.length; i += 3) len += Math.hypot(pts[i] - pts[i - 3], pts[i + 2] - pts[i - 1]);
    return { pts, length: len, nodes: seq, ok: true, seconds: gScore[goal] };
  }

  wayLabel(way: number): string { return this.roadNames[this.wayName[way]] || ["高速公路", "快速路", "主干道", "次干道", "支路", "居住区道路", "内部道路", "步行街", "步行道", "自行车道", "土路", "铁路"][this.wayClass[way]]; }

  // ---------- 建筑与桥墩碰撞（按分块惰性建立 64 m 网格）
  private ensureCollision(ck: number) {
    if (ck < 0 || ck >= 900) return;
    const prev = this.colBuilt.get(ck);
    if (prev) {
      this.colBuilt.delete(ck); this.colBuilt.set(ck, prev);
      const pp = this.colPierBuilt.get(ck);
      if (pp) { this.colPierBuilt.delete(ck); this.colPierBuilt.set(ck, pp); }
      return;
    }
    if (this.colBuilt.size >= 18) {
      const oldest = this.colBuilt.keys().next().value!;
      const keys = this.colBuilt.get(oldest)!;
      this.colBuilt.delete(oldest);
      for (const k of keys) this.colCells.delete(k);
      const pKeys = this.colPierBuilt.get(oldest);
      if (pKeys) {
        this.colPierBuilt.delete(oldest);
        for (const k of pKeys) this.colPiers.delete(k);
      }
    }
    const touched: number[] = [];
    this.colBuilt.set(ck, touched);
    const b = this.bld.s, add = (minx: number, minz: number, maxx: number, maxz: number, id: number) => {
      for (let cz = Math.floor((minz - OZ) / 64); cz <= Math.floor((maxz - OZ) / 64); cz++)
        for (let cx = Math.floor((minx - OX) / 64); cx <= Math.floor((maxx - OX) / 64); cx++) {
          const k = cz * 960 + cx; let l = this.colCells.get(k); if (!l) { this.colCells.set(k, (l = [])); touched.push(k); } l.push(id);
        }
    };
    for (let i = b.chunkStart[ck]; i < b.chunkStart[ck + 1]; i++) {
      if (b.bType[i] === 7 || b.bHeight[i] < 2.5) continue;
      let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9;
      for (let p = b.bStart[i]; p < b.bStart[i + 1]; p++) { const x = b.ring[p * 2], z = b.ring[p * 2 + 1]; minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
      add(minx, minz, maxx, maxz, i + 1);
    }
    for (let j = b.boxStart[ck]; j < b.boxStart[ck + 1]; j++) {
      const x = b.box[j * 7], z = b.box[j * 7 + 1], r = Math.hypot(b.box[j * 7 + 2], b.box[j * 7 + 3]) / 2;
      add(x - r, z - r, x + r, z + r, -(j + 1));
    }
    // 惰性索引高架桥墩（与 chunk.worker.ts 中的桥墩几何完全一致），防止地面车辆穿模桥墩
    const pierTouched: number[] = [];
    this.colPierBuilt.set(ck, pierTouched);
    const rChunkStart = this.roads.s.chunkStart;
    if (rChunkStart && ck + 1 < rChunkStart.length) {
      const { nodes, wayStart, wayNodes, wayClass, wayFlags, wayWidth } = this;
      const addPier = (px: number, pz: number, hw: number, hd: number, ang: number, baseY: number, topY: number) => {
        const pier: PierBox = { x: px, z: pz, hw, hd, ca: Math.cos(ang), sa: Math.sin(ang), baseY, topY };
        const rad = Math.hypot(hw, hd) + 0.5;
        for (let cz = Math.floor((pz - rad - OZ) / 64); cz <= Math.floor((pz + rad - OZ) / 64); cz++)
          for (let cx = Math.floor((px - rad - OX) / 64); cx <= Math.floor((px + rad - OX) / 64); cx++) {
            const k = cz * 960 + cx;
            let l = this.colPiers.get(k);
            if (!l) { l = []; this.colPiers.set(k, l); pierTouched.push(k); }
            l.push(pier);
          }
      };
      for (let w = rChunkStart[ck]; w < rChunkStart[ck + 1]; w++) {
        const fl = wayFlags[w], cls = wayClass[w];
        if (!(fl & (F.bridge | F.deck)) || (fl & F.tunnel)) continue;
        const i0 = wayStart[w], i1 = wayStart[w + 1];
        if (i1 - i0 < 2) continue;
        if (cls <= 4) {
          const hw = wayWidth[w] / 16;
          let acc = 20;
          for (let i = i0 + 1; i < i1; i++) {
            const a = wayNodes[i - 1] * 3, p = wayNodes[i] * 3;
            const qx = nodes[a], qz = nodes[a + 1], px = nodes[p], pz = nodes[p + 1], py = nodes[p + 2];
            acc += Math.hypot(px - qx, pz - qz);
            if (acc < 42) continue;
            acc = 0;
            const g = Math.max(this.heightAt(px, pz), -15);
            if (py - g < 4.5) continue;
            addPier(px, pz, Math.min(3.2, hw) * 0.5, 1.1, Math.atan2(-(px - qx), pz - qz), g - 1, py - 1.1);
          }
        } else if (cls === 7 || cls === 8 || cls === 9) {
          const colHalf = cls === 9 ? 0.42 : 0.36;
          let acc = 9;
          for (let i = i0 + 1; i < i1; i++) {
            const a = wayNodes[i - 1] * 3, p = wayNodes[i] * 3;
            const qx = nodes[a], qz = nodes[a + 1], px = nodes[p], pz = nodes[p + 1], py = nodes[p + 2];
            acc += Math.hypot(px - qx, pz - qz);
            if (acc < 18) continue;
            acc = 0;
            const g = this.heightAt(px, pz);
            const topY = py - (cls === 9 ? 0.66 : 0.52);
            if (topY - g <= 0.75) continue;
            addPier(px, pz, colHalf, colHalf, Math.atan2(px - qx, pz - qz), g - 1, topY);
          }
        }
      }
    }
  }

  // 道路以隧道 / 下穿通道形式从建筑底下穿过（如厦门北站站房下的岩通路）：通道范围内不做建筑碰撞
  inPassage(x: number, z: number): boolean { const h = this.nearestRoad(x, z, null, 18, (w) => !!(this.wayFlags[w] & F.tunnel)); return !!h && h.dist < this.wayWidth[h.way] / 16 + 1.5; }

  // 2D OBB vs OBB 分离轴检测（零堆分配），输出推离 A 的法线 (nx, nz) 与穿透深度 pen
  private satObb(
    ax: number, az: number, afx: number, afz: number, aHL: number, aHW: number,
    bx: number, bz: number, bux: number, buz: number, bHW: number, bHD: number
  ): boolean {
    const arx = afz, arz = -afx;
    const bvx = -buz, bvz = bux;
    const dx = ax - bx, dz = az - bz;
    let minPen = 1e9, bestNx = 0, bestNz = 0;
    for (let k = 0; k < 4; k++) {
      let ux: number, uz: number;
      if (k === 0) { ux = afx; uz = afz; }
      else if (k === 1) { ux = arx; uz = arz; }
      else if (k === 2) { ux = bux; uz = buz; }
      else { ux = bvx; uz = bvz; }
      const dist = dx * ux + dz * uz;
      const ra = Math.abs(afx * ux + afz * uz) * aHL + Math.abs(arx * ux + arz * uz) * aHW;
      const rb = Math.abs(bux * ux + buz * uz) * bHW + Math.abs(bvx * ux + bvz * uz) * bHD;
      const pen = ra + rb - Math.abs(dist);
      if (pen <= 0) return false;
      if (pen < minPen) {
        minPen = pen;
        const s = dist < 0 ? -1 : 1;
        bestNx = ux * s; bestNz = uz * s;
      }
    }
    this._obbOut.nx = bestNx; this._obbOut.nz = bestNz; this._obbOut.pen = minPen;
    return true;
  }

  // 圆与多边形建筑的单次推离测试（零分配）
  private pushCirclePoly(pos: { x: number; z: number }, r: number, i: number): boolean {
    const b = this.bld.s, p0 = b.bStart[i], p1 = b.bStart[i + 1];
    let inside = false, bd = 1e9, bx = 0, bz = 0;
    for (let p = p0, q = p1 - 1; p < p1; q = p++) {
      const x1 = b.ring[q * 2], z1 = b.ring[q * 2 + 1], x2 = b.ring[p * 2], z2 = b.ring[p * 2 + 1];
      if (z1 > pos.z !== z2 > pos.z && pos.x < ((x2 - x1) * (pos.z - z1)) / (z2 - z1) + x1) inside = !inside;
      const dx = x2 - x1, dz = z2 - z1, t = Math.max(0, Math.min(1, ((pos.x - x1) * dx + (pos.z - z1) * dz) / (dx * dx + dz * dz || 1)));
      const qx = x1 + dx * t, qz = z1 + dz * t, d = Math.hypot(pos.x - qx, pos.z - qz);
      if (d < bd) { bd = d; bx = qx; bz = qz; }
    }
    if (!inside && bd >= r) return false;
    let nx = pos.x - bx, nz = pos.z - bz; const l2 = Math.hypot(nx, nz) || 1; nx /= l2; nz /= l2;
    if (inside) { pos.x = bx - nx * r; pos.z = bz - nz * r; } else { pos.x = bx + nx * r; pos.z = bz + nz * r; }
    return true;
  }

  // 将半径 r 的圆推出建筑、核心地标与桥墩轮廓（可选 curY 做 3D 高度过滤）；返回是否发生碰撞
  collide(pos: { x: number; z: number }, r: number, curY?: number): boolean {
    const ccx = Math.floor((pos.x - OX) / 2048), ccz = Math.floor((pos.z - OZ) / 2048);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (ccx + dx >= 0 && ccx + dx < 30 && ccz + dz >= 0 && ccz + dz < 30) this.ensureCollision((ccz + dz) * 30 + ccx + dx);
    const cellKey = Math.floor((pos.z - OZ) / 64) * 960 + Math.floor((pos.x - OX) / 64);
    const b = this.bld.s;
    let hit = false;
    const l = this.colCells.get(cellKey);
    if (l) {
      for (let idx = 0; idx < l.length; idx++) {
        const id = l[idx];
        if (id < 0) {
          const j = (-id - 1) * 7;
          if (curY !== undefined) {
            const baseY = b.box[j + 6], topY = baseY + b.box[j + 5];
            if (curY > topY + 0.35 || curY + 2.1 < baseY) continue;
          }
          const a = b.box[j + 4], ux = Math.cos(a), uz = Math.sin(a), px = pos.x - b.box[j], pz = pos.z - b.box[j + 1];
          const lu = px * ux + pz * uz, lv = -px * uz + pz * ux, hw = b.box[j + 2] / 2 + r, hd = b.box[j + 3] / 2 + r;
          if (Math.abs(lu) >= hw || Math.abs(lv) >= hd) continue;
          const pu = hw - Math.abs(lu), pv = hd - Math.abs(lv);
          if (pu < pv) { const s = Math.sign(lu) || 1; pos.x += ux * pu * s; pos.z += uz * pu * s; } else { const s = Math.sign(lv) || 1; pos.x += -uz * pv * s; pos.z += ux * pv * s; }
          hit = true;
        } else {
          const i = id - 1;
          if (curY !== undefined) {
            const baseY = b.bBase[i], topY = baseY + b.bHeight[i];
            if (curY > topY + 0.35 || curY + 2.1 < baseY) continue;
          }
          if (this.pushCirclePoly(pos, r, i)) hit = true;
        }
      }
    }
    // 核心 3D 地标碰撞（避免替换区 GLB 被穿模）
    const hl = this.heroCells.get(cellKey);
    if (hl) {
      for (let idx = 0; idx < hl.length; idx++) {
        const hc = hl[idx];
        if (curY !== undefined && curY > hc.topY + 0.5) continue;
        const dx = pos.x - hc.x, dz = pos.z - hc.z, lim = hc.r + r, d2 = dx * dx + dz * dz;
        if (d2 >= lim * lim) continue;
        const d = Math.sqrt(d2) || 1;
        pos.x = hc.x + (dx / d) * lim;
        pos.z = hc.z + (dz / d) * lim;
        hit = true;
      }
    }
    // 高架桥墩碰撞（仅在低于桥底高度时生效，桥上行驶不误碰）
    const pl = this.colPiers.get(cellKey);
    if (pl && curY !== undefined) {
      for (let idx = 0; idx < pl.length; idx++) {
        const pr = pl[idx];
        if (curY >= pr.topY - 0.3 || curY + 2.0 < pr.baseY) continue;
        const px = pos.x - pr.x, pz = pos.z - pr.z;
        const lu = px * pr.ca + pz * pr.sa, lv = -px * pr.sa + pz * pr.ca;
        const hw = pr.hw + r, hd = pr.hd + r;
        if (Math.abs(lu) >= hw || Math.abs(lv) >= hd) continue;
        const pu = hw - Math.abs(lu), pv = hd - Math.abs(lv);
        if (pu < pv) { const s = Math.sign(lu) || 1; pos.x += pr.ca * pu * s; pos.z += pr.sa * pu * s; }
        else { const s = Math.sign(lv) || 1; pos.x += -pr.sa * pv * s; pos.z += pr.ca * pv * s; }
        hit = true;
      }
    }
    return hit;
  }

  // 载具完整朝向包络碰撞（OBB vs 盒体建筑/桥墩 + 3 圆胶囊 vs 多边形建筑/地标核心），零分配
  collideFootprint(
    pos: { x: number; z: number }, yaw: number, halfLen: number, halfWid: number, curY: number, out: CollisionResult
  ): boolean {
    out.hit = false; out.pushX = 0; out.pushZ = 0; out.nx = 0; out.nz = 0;
    const ccx = Math.floor((pos.x - OX) / 2048), ccz = Math.floor((pos.z - OZ) / 2048);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (ccx + dx >= 0 && ccx + dx < 30 && ccz + dz >= 0 && ccz + dz < 30) this.ensureCollision((ccz + dz) * 30 + ccx + dx);

    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const boundR = Math.hypot(halfLen, halfWid) + 0.3;
    const capR = halfWid;
    const capOff = Math.max(0, halfLen - capR);
    const b = this.bld.s;
    const startX = pos.x, startZ = pos.z;
    let curX = startX, curZ = startZ;
    let anyHit = false;
    const probe = this._probe;

    // 最多 2 轮迭代消解墙角双面夹挤
    for (let pass = 0; pass < 2; pass++) {
      let passHit = false;
      let seenN = 0;
      const c0 = Math.floor((curX - boundR - OX) / 64), c1 = Math.floor((curX + boundR - OX) / 64);
      const r0 = Math.floor((curZ - boundR - OZ) / 64), r1 = Math.floor((curZ + boundR - OZ) / 64);
      for (let cz = r0; cz <= r1; cz++) {
        for (let cx = c0; cx <= c1; cx++) {
          const cellKey = cz * 960 + cx;
          const l = this.colCells.get(cellKey);
          if (l) {
            for (let idx = 0; idx < l.length; idx++) {
              const id = l[idx];
              let dup = false;
              for (let s = 0; s < seenN; s++) if (this._seenIds[s] === id) { dup = true; break; }
              if (dup) continue;
              if (seenN < this._seenIds.length) this._seenIds[seenN++] = id;
              if (id < 0) {
                const j = (-id - 1) * 7;
                const baseY = b.box[j + 6], topY = baseY + b.box[j + 5];
                if (curY > topY + 0.35 || curY + 2.2 < baseY) continue;
                const a = b.box[j + 4];
                if (this.satObb(curX, curZ, fx, fz, halfLen, halfWid, b.box[j], b.box[j + 1], Math.cos(a), Math.sin(a), b.box[j + 2] * 0.5, b.box[j + 3] * 0.5)) {
                  const p = this._obbOut.pen + 0.01;
                  curX += this._obbOut.nx * p;
                  curZ += this._obbOut.nz * p;
                  passHit = true; anyHit = true;
                }
              } else {
                const i = id - 1;
                const baseY = b.bBase[i], topY = baseY + b.bHeight[i];
                if (curY > topY + 0.35 || curY + 2.2 < baseY) continue;
                // 3 圆胶囊（车头、车中、车尾）覆盖整个车长与车宽，防止车头/车尾插入多边形墙体
                const kMax = capOff > 0.15 ? 3 : 1;
                for (let k = 0; k < kMax; k++) {
                  const off = k === 0 ? 0 : (k === 1 ? capOff : -capOff);
                  const ox = curX + fx * off, oz = curZ + fz * off;
                  probe.x = ox; probe.z = oz;
                  if (this.pushCirclePoly(probe, capR, i)) {
                    curX += probe.x - ox;
                    curZ += probe.z - oz;
                    passHit = true; anyHit = true;
                  }
                }
              }
            }
          }
          // 核心地标实体（3 圆胶囊测试）
          const hl = this.heroCells.get(cellKey);
          if (hl) {
            for (let idx = 0; idx < hl.length; idx++) {
              const hc = hl[idx];
              if (curY > hc.topY + 0.5) continue;
              const kMax = capOff > 0.15 ? 3 : 1;
              for (let k = 0; k < kMax; k++) {
                const off = k === 0 ? 0 : (k === 1 ? capOff : -capOff);
                const ox = curX + fx * off, oz = curZ + fz * off;
                const dx = ox - hc.x, dz = oz - hc.z, lim = hc.r + capR, d2 = dx * dx + dz * dz;
                if (d2 >= lim * lim) continue;
                const d = Math.sqrt(d2) || 1;
                curX += (hc.x + (dx / d) * lim) - ox;
                curZ += (hc.z + (dz / d) * lim) - oz;
                passHit = true; anyHit = true;
              }
            }
          }
          // 高架桥墩 OBB 碰撞
          const pl = this.colPiers.get(cellKey);
          if (pl) {
            for (let idx = 0; idx < pl.length; idx++) {
              const pr = pl[idx];
              if (curY >= pr.topY - 0.3 || curY + 2.2 < pr.baseY) continue;
              if (this.satObb(curX, curZ, fx, fz, halfLen, halfWid, pr.x, pr.z, pr.ca, pr.sa, pr.hw, pr.hd)) {
                const p = this._obbOut.pen + 0.01;
                curX += this._obbOut.nx * p;
                curZ += this._obbOut.nz * p;
                passHit = true; anyHit = true;
              }
            }
          }
        }
      }
      if (!passHit) break;
    }

    if (anyHit) {
      const px = curX - startX, pz = curZ - startZ;
      const pl = Math.hypot(px, pz);
      out.hit = true;
      out.pushX = px;
      out.pushZ = pz;
      if (pl > 1e-5) {
        out.nx = px / pl;
        out.nz = pz / pl;
      }
    }
    return anyHit;
  }
}
