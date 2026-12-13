// 地标与观景：57 个代表性地标的名牌与到访打卡、10 个日出日落观景点、附近 POI 浮动名牌、近岸帆船。
// 位置全部来自 data 管线（OSM / 近似定位已在 note 中注明），此处不新增任何坐标。
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Game } from "../game/Game";
import { DISTRICT_NAMES } from "../game/config";
import { env } from "../game/env";
import { Batch, cut, DynLabel, MAT } from "../game/kit";
import { fmtTime, store } from "../game/store";
import { box, label, M } from "../characters/models";
import { dateToUtc, solar, sunTimes } from "../weather/sun";
import { disposeObject3D, LandmarkAssetSpec, loadGlbOneShot, upgradeGroup } from "./assets";

export const POI_CATEGORY: Record<string, string> = { landmark: "地标", trail: "空中步道", attraction: "景点", viewpoint: "观景点", beach: "沙滩", park: "公园", museum: "博物馆", historic: "历史遗迹", temple: "寺庙宫观", culture: "文化场馆", ferry: "码头", metro: "地铁站", rail: "铁路车站", airport: "机场", bridge: "桥梁", bus: "公交枢纽", food: "餐饮", cafe: "咖啡馆", shop: "商店", mall: "商场", hotel: "酒店", office: "办公", education: "学校", hospital: "医院", sport: "体育", post: "邮政" };
const wrapDeg = (a: number) => ((a + 540) % 360) - 180;

// 厦门山海健康步道（云海线 / 林海线）与厦门空中自行车道 快捷打卡入口（全部锚定真实 OSM 高架/POI 坐标）
export interface TrailSpot { key: string; name: string; line: "linhai" | "yunhai" | "skybike"; lineName: string; x: number; z: number; district: string; elevated: boolean; note: string }
export const TRAIL_SPOTS: TrailSpot[] = [
  { key: "trail:damiangjin", name: "林海线·万石沧海（大面筋）", line: "linhai", lineName: "林海线", x: 2891.5, z: 8696.2, district: "siming", elevated: true, note: "林海线经典网红“大面筋”4.5圈螺旋观景塔，俯瞰上李水库与山海城景" },
  { key: "trail:shangli", name: "林海线·上李水库公园", line: "linhai", lineName: "林海线", x: 2222, z: 8085, district: "siming", elevated: false, note: "1925年百年花岗岩重力拱坝、阶梯叠水、碧玉湖面与翠湖亭木栈道" },
  { key: "trail:pangui", name: "林海线·盼归塔", line: "linhai", lineName: "林海线", x: 3237, z: 10383, district: "siming", elevated: true, note: "山海健康步道林海线终点扬帆观海塔，俯瞰环岛南路与海景" },
  { key: "trail:huandao_sky", name: "林海线·环岛南山海栈道", line: "linhai", lineName: "林海线", x: 3111, z: 9798, district: "siming", elevated: true, note: "盘山高架钢箱梁步道，观曾厝垵海岸与日落" },
  { key: "trail:dongping", name: "林海线·东坪山云顶高架", line: "linhai", lineName: "林海线", x: 3060, z: 8001, district: "siming", elevated: true, note: "海拔 215 m 山脊空中步道，远眺厦门岛山海天际线" },
  { key: "trail:fox_spiral", name: "云海线·狐尾山螺旋观景塔", line: "yunhai", lineName: "云海线", x: -2058, z: 3964, district: "siming", elevated: true, note: "和熙楼 3.25 圈螺旋坡道与海上明珠，夜景暖金灯带绝美" },
  { key: "trail:xianyue", name: "云海线·仙岳山空中栈道", line: "yunhai", lineName: "云海线", x: 1098, z: 1730, district: "huli", elevated: true, note: "穿行仙岳山林间的银白高架步云栈道，双侧护栏防坠保护" },
  { key: "trail:skybike", name: "厦门空中自行车道·湖里创新园", line: "skybike", lineName: "空中骑行道", x: 5251, z: -591, district: "huli", elevated: true, note: "全国首条 7.6 km 空中高架自行车道，可召唤单车空中骑行" },
];

interface HeroEntry {
  id: string; name: string; grp: THREE.Group; x: number; z: number; visR: number;
  file: string; y: number; rotY: number; state: "idle" | "loading" | "ready";
}
interface SignEntry {
  grp: THREE.Group; x: number; z: number; gem: THREE.Mesh;
  title: string; w: number; h: number; bg: string; sub: string; yOff: number;
  board: THREE.Mesh | null;
}
interface SpotNode {
  grp: THREE.Group; pav: THREE.Group; x: number; z: number;
  name: string; az: number;
  board: THREE.Group | null; glbState: "idle" | "loading" | "ready";
}

function coastalPanel(name: string, az: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  const enamel = ctx.createLinearGradient(0, 0, 0, canvas.height);
  enamel.addColorStop(0, "#164451"); enamel.addColorStop(1, "#092536");
  ctx.fillStyle = enamel; ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = "#11666b"; ctx.fillRect(0, 0, 120, 192);
  ctx.fillStyle = "#ffc16a"; ctx.fillRect(118, 0, 4, 192);
  ctx.beginPath(); ctx.arc(59, 69, 32, Math.PI, 2 * Math.PI); ctx.fill();
  ctx.strokeStyle = "#e2fff6"; ctx.lineWidth = 6; ctx.lineCap = "round";
  for (const row of [82, 99]) {
    ctx.beginPath(); ctx.moveTo(20, row);
    ctx.bezierCurveTo(46, row - 13, 72, row + 13, 98, row); ctx.stroke();
  }
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const line = (text: string, center: number, row: number, width: number, size: number, color: string) => {
    const font = (px: number) => `700 ${px}px "Microsoft YaHei","PingFang SC",sans-serif`;
    ctx.font = font(size);
    const measured = ctx.measureText(text).width;
    if (measured > width) ctx.font = font(Math.floor(size * width / measured));
    ctx.fillStyle = color; ctx.fillText(text, center, row, width);
  };
  line("观景点", 59, 146, 100, 32, "#ffffff");
  line(name, 317, 64, 350, 80, "#fffaf0");
  line(`日出 / 日落 · 向海 ${Math.round(az)}°`, 317, 147, 350, 34, "#ffda92");
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

function coastalSign(spot: SpotNode, world: Game["world"]) {
  const board = new THREE.Group();
  board.position.set(7.8, 0, 3.5); board.rotation.y = -0.82;
  board.updateMatrix();
  const legs = [-1.5, 1.5].map(offset => {
    const foot = spot.grp.localToWorld(new THREE.Vector3(offset, 0, 0).applyMatrix4(board.matrix));
    return { offset, base: world.heightAt(foot.x, foot.z) - foot.y };
  });
  const center = Math.max(legs[0].base, legs[1].base) + 1.94;
  const frame = new Batch();
  frame.box(0x18343c, 3.96, 1.56, 0.14, 0, center, 0)
    .box(0xb67743, 4.06, 0.08, 0.26, 0, center + 0.82, 0)
    .box(0xe2ae68, 3.98, 0.045, 0.18, 0, center - 0.79, 0);
  for (const { offset, base } of legs) {
    const length = center - 0.78 - base;
    frame.box(0x476067, 0.14, length, 0.14, offset, base + length / 2, 0)
      .box(0x283e46, 0.24, 0.16, 0.22, offset, base + 0.2, 0)
      .box(0xb7afa0, 0.4, 0.46, 0.42, offset, base - 0.1, 0)
      .box(0xb67743, 0.34, 0.1, 0.2, offset, center - 0.86, 0);
  }
  const front = new THREE.PlaneGeometry(3.84, 1.44).translate(0, center, 0.085);
  const faces = mergeGeometries([front, front.clone().rotateY(Math.PI)]);
  board.add(new THREE.Mesh(frame.geometry(), MAT.solid()),
    new THREE.Mesh(faces, new THREE.MeshBasicMaterial({ map: coastalPanel(spot.name, spot.az) })));
  return board;
}

export class Landmarks {
  name = "landmarks"; visited = new Set<string>(); heroModels: HeroEntry[] = [];
  private signs: SignEntry[] = []; private t = 0; private pool: DynLabel[] = []; private boats: THREE.InstancedMesh; private boatPos: number[][] = []; private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1);
  private spotNodes: SpotNode[] = [];
  private poiGrid = new Map<number, any[]>();
  private heroInFlight = 0;
  constructor(private g: Game) {
    try { for (const k of JSON.parse(localStorage.getItem("xl-visited") || "[]")) this.visited.add(k); } catch { /* ignore */ }
    const city = g.world.city, w = g.world, root = new THREE.Group(), pole = M(0x2a3644), gold = M(0xffc83a, 0xb98200); g.scene.add(root);
    const sharedPoleGeo = new THREE.BoxGeometry(0.3, 7, 0.3);
    const sharedGemGeo = new THREE.OctahedronGeometry(0.7);
    const sharedTrailPoleGeo = new THREE.BoxGeometry(0.18, 4.6, 0.18);
    const sharedTrailGemGeo = new THREE.OctahedronGeometry(0.55);
    // 构建 256 m POI 空间哈希，将每 0.7s 的 2321 次线性扫描降至 ~10 次（提速 ~200x）
    for (const poi of city.pois) {
      if (poi.c === "landmark") continue;
      const k = (Math.floor(poi.z / 256) + 512) * 2048 + (Math.floor(poi.x / 256) + 512);
      let list = this.poiGrid.get(k);
      if (!list) { list = []; this.poiGrid.set(k, list); }
      list.push(poi);
    }
    for (const lm of city.landmarks) {
      const y = Math.max(w.surfaceAt(lm.x, lm.z, 200), 1), grp = new THREE.Group(); grp.position.set(lm.x, y, lm.z); grp.visible = false;
      const pm = new THREE.Mesh(sharedPoleGeo, pole); pm.position.y = 3.5;
      const gem = new THREE.Mesh(sharedGemGeo, gold); gem.position.y = 10.2;
      grp.add(pm, gem); root.add(grp);
      this.signs.push({ grp, x: lm.x, z: lm.z, gem, title: lm.name, w: 7.5, h: 2, bg: "#0d2238", sub: `${DISTRICT_NAMES[lm.district] ?? ""} · ${lm.approx ? "近似定位" : "OSM 定位"}`, yOff: 8, board: null });
      g.addInteract({ id: "lm:" + lm.key, pos: new THREE.Vector3(lm.x, y, lm.z), r: 16, key: "KeyF", prompt: () => `F ${this.visited.has(lm.key) ? "查看" : "到访打卡"}：${lm.name}`, act: () => this.visit(lm.key) });
    }
    for (const sp of city.spots) {
      const y = Math.max(w.surfaceAt(sp.x, sp.z, 200), 1), grp = new THREE.Group(), a = (sp.seawardAzimuth * Math.PI) / 180; grp.position.set(sp.x + Math.sin(a) * 6, y, sp.z - Math.cos(a) * 6); grp.rotation.y = Math.atan2(Math.sin(a), -Math.cos(a)) + Math.PI;
      grp.visible = false;
      const pav = new THREE.Group(); pav.rotation.y = Math.PI;
      grp.add(pav); root.add(grp);
      this.spotNodes.push({ grp, pav, x: grp.position.x, z: grp.position.z, name: sp.name, az: sp.seawardAzimuth, board: null, glbState: "idle" });
      g.addInteract({ id: "spot:" + sp.key, pos: new THREE.Vector3(grp.position.x, y, grp.position.z), r: 22, key: "KeyE", prompt: () => { const i = this.spotInfo(sp.key)!; return `E 观景 · ${sp.name}：今日日落 ${fmtTime(i.sunset)}，方位 ${Math.round(i.azSet)}°（${i.setOverSea ? "落向海面一侧" : "落向陆地一侧"}）`; }, act: () => this.watch(sp.key) });
    }
    // 注册 6 处山海健康步道 / 空中自行车道现场打卡交互（落点锚定真实高架桥面高度）
    for (const tr of TRAIL_SPOTS) {
      const deckY = w.deckAt(tr.x, tr.z, 260);
      const y = deckY !== null ? deckY : Math.max(w.heightAt(tr.x, tr.z), 1);
      const hit = w.nearestRoad(tr.x, tr.z, null, 18);
      const sx = hit ? tr.x - hit.dz * 1.45 : tr.x + 1.45, sz = hit ? tr.z + hit.dx * 1.45 : tr.z;
      const grp = new THREE.Group(); grp.position.set(sx, y, sz); grp.visible = false;
      const pm = new THREE.Mesh(sharedTrailPoleGeo, pole); pm.position.y = 2.3;
      const gem = new THREE.Mesh(sharedTrailGemGeo, tr.line === "skybike" ? M(0x28e0b5, 0x0e7c64) : M(0xff9b42, 0xb84a16)); gem.position.y = 7.4;
      grp.add(pm, gem); root.add(grp);
      this.signs.push({ grp, x: sx, z: sz, gem, title: tr.name, w: 6.4, h: 1.8, bg: tr.line === "skybike" ? "#0c4b3c" : "#8f2c1f", sub: `${tr.lineName} · 山海步道打卡点`, yOff: 5.5, board: null });
      g.addInteract({ id: tr.key, pos: new THREE.Vector3(tr.x, y, tr.z), r: 22, key: "KeyF", prompt: () => `F ${this.visited.has(tr.key) ? "查看" : "步道打卡"}：${tr.name}`, act: () => this.visitTrail(tr.key) });
    }
    this.loadHeroLandmarks(root);
    for (let k = 0; k < 8; k++) { const d = new DynLabel(6, 1.5, 384, "#122033", "#ffffff"); const mt = d.mesh.material as THREE.MeshBasicMaterial; mt.depthTest = false; mt.transparent = true; mt.opacity = 0.9; d.mesh.renderOrder = 20; d.mesh.visible = false; root.add(d.mesh); this.pool.push(d); }
    // 近岸帆船：沿各观景点的向海方向布置（仅当该处确为水面）
    const B = new Batch(); B.box(0xf4f6f8, 1.7, 0.7, 6, 0, 0.35, 0).box(0x1d6fb8, 1.72, 0.18, 6.02, 0, 0.6, 0).cyl(0xdfe4ea, 0.08, 7.5, 0, 4.2, 0.4, 6); const sail = new THREE.BufferGeometry(); sail.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.2, 0.2, 0, 7.6, 0.3, 0, 1.2, -2.9, 0, 1.2, -2.9, 0, 7.6, 0.3, 0, 1.2, 0.2, 0, 1.4, 0.7, 0, 1.4, 2.6, 0, 6.4, 0.6, 0, 6.4, 0.6, 0, 1.4, 2.6, 0, 1.4, 0.7], 3)); sail.computeVertexNormals(); B.geo(sail, 0xffffff);
    for (const sp of city.spots) { const a = (sp.seawardAzimuth * Math.PI) / 180, dx = Math.sin(a), dz = -Math.cos(a); for (let k = 0; k < 4; k++) { const d = 260 + k * 170 + ((k * 97) % 60), lat = (k % 2 ? 1 : -1) * (120 + k * 90), x = sp.x + dx * d - dz * lat, z = sp.z + dz * d + dx * lat; if (w.heightAt(x, z) < -1.5) this.boatPos.push([x, z, a + k * 1.3, 0.6 + k * 0.13]); } }
    this.boats = new THREE.InstancedMesh(B.geometry(), MAT.solid(), Math.max(1, this.boatPos.length)); this.boats.frustumCulled = false; this.boats.count = 0; root.add(this.boats);
  }
  private async loadHeroLandmarks(root: THREE.Group) {
    try {
      const res = await fetch("/models/landmarks/manifest.json");
      if (!res.ok) return;
      const data = await res.json();
      const w = this.g.world;
      const list = ((data.models ?? []) as LandmarkAssetSpec[])
        .filter((s) => !s.reusable && s.x != null && s.z != null);
      // 启动时仅注册轻量化空间占位节点，按相机距离流式加载/淘汰 GLB，将初始贴图与显存开销削减 80%+
      for (const spec of list) {
        const y = spec.groundMode === "sea" ? (spec.yOffset ?? 0) : Math.max(w.heightAt(spec.x!, spec.z!), 1) + (spec.yOffset ?? 0);
        const holder = new THREE.Group();
        holder.name = spec.id;
        holder.position.set(spec.x!, y, spec.z!);
        holder.rotation.y = spec.rotY ?? 0;
        holder.visible = false;
        root.add(holder);
        this.heroModels.push({
          id: spec.id, name: spec.name, grp: holder, x: spec.x!, z: spec.z!,
          visR: spec.visRadius ?? 12000, file: spec.file, y, rotY: spec.rotY ?? 0, state: "idle",
        });
      }
      this.t = 0; // 立刻触发首次近景地标流式加载
    } catch (e) {
      console.warn("[landmarks] hero manifest load skipped:", e);
    }
  }

  private streamHero(h: HeroEntry) {
    if (h.state !== "idle") return;
    h.state = "loading";
    this.heroInFlight++;
    loadGlbOneShot("/models/landmarks/" + h.file, { mergeStatic: true }).then((model) => {
      this.heroInFlight = Math.max(0, this.heroInFlight - 1);
      if (!model) { h.state = "idle"; return; }
      // 若加载期间相机已远离，直接释放避免显存残留
      const cam = this.g.camera.position;
      const hd = Math.hypot(h.x - cam.x, h.z - cam.z);
      const loadR = Math.min(h.visR, h.visR >= 10000 ? (cam.y > 450 ? 7200 : 4800) : 2000);
      const evictR = loadR * 1.3 + 450;
      if (hd > evictR) {
        disposeObject3D(model, true);
        h.state = "idle";
        return;
      }
      model.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
      h.grp.clear();
      h.grp.add(model);
      h.grp.userData._sh = undefined;
      h.state = "ready";
      h.grp.visible = true;
    });
  }

  private evictHero(h: HeroEntry) {
    if (h.state !== "ready") return;
    while (h.grp.children.length) {
      const ch = h.grp.children[0];
      h.grp.remove(ch);
      disposeObject3D(ch, true);
    }
    h.grp.visible = false;
    h.grp.userData._sh = undefined;
    h.state = "idle";
  }
  lm(key: string) { return this.g.world.city.landmarks.find((l: any) => l.key === key); }
  trailVisitedCount() { return TRAIL_SPOTS.filter((t) => this.visited.has(t.key)).length; }
  visitTrail(key: string) {
    const tr = TRAIL_SPOTS.find((t) => t.key === key); if (!tr) return false;
    const first = !this.visited.has(key); this.visited.add(key); localStorage.setItem("xl-visited", JSON.stringify([...this.visited]));
    store.toast(`${tr.name}（${tr.lineName}）· ${tr.note}　空中步道已打卡 ${this.trailVisitedCount()}/${TRAIL_SPOTS.length}`, "good", 9);
    if (first) this.g.addMoney(12, "山海健康步道打卡奖励");
    store.bump(); return true;
  }
  visit(key: string) {
    const lm = this.lm(key); if (!lm) return false; const first = !this.visited.has(key); this.visited.add(key); localStorage.setItem("xl-visited", JSON.stringify([...this.visited]));
    store.toast(`${lm.name}（${DISTRICT_NAMES[lm.district] ?? ""}）· ${lm.note ?? ""}${lm.approx ? "【近似定位】" : ""}　已到访 ${this.visited.size}/${this.g.world.city.landmarks.length}`, "good", 9); if (first) this.g.addMoney(8, "城市探索奖励"); store.bump(); return true;
  }
  // 观景点当天的日出/日落时刻与太阳方位（按该点经纬度计算），以及太阳是否落向/升自海面一侧
  spotInfo(key: string) {
    const g = this.g, sp = g.world.city.spots.find((s: any) => s.key === key); if (!sp) return null; const d = g.weather.date, t = sunTimes(d, sp.lat, sp.lon), azSet = solar(dateToUtc(d, t.sunset), sp.lat, sp.lon).az, azRise = solar(dateToUtc(d, t.sunrise), sp.lat, sp.lon).az;
    return { key, name: sp.name, x: sp.x, z: sp.z, seaward: sp.seawardAzimuth, sunrise: t.sunrise, sunset: t.sunset, azSet, azRise, setOverSea: Math.abs(wrapDeg(azSet - sp.seawardAzimuth)) < 80, riseOverSea: Math.abs(wrapDeg(azRise - sp.seawardAzimuth)) < 80 };
  }
  spots() { return this.g.world.city.spots.map((s: any) => this.spotInfo(s.key)!); }
  // 观景：如尚未到黄金时刻则快进到日落前约 35 分钟，并把镜头转向太阳
  watch(key: string, jump = true) {
    const g = this.g, i = this.spotInfo(key); if (!i) return false; const w = g.weather, golden = i.sunset - 0.6;
    const face = () => { const a = (g.weather.sunAz * Math.PI) / 180; g.player.camYaw = Math.atan2(Math.sin(a), -Math.cos(a)); g.player.camPitch = 0.06; store.toast(`${i.name}：向海方位 ${Math.round(i.seaward)}°；今日日落 ${fmtTime(i.sunset)}，太阳方位 ${Math.round(i.azSet)}°，${i.setOverSea ? "落向海面一侧，可看海上落日。" : "落向陆地/城市一侧，这里更适合看" + (i.riseOverSea ? "海上日出" : "侧光晚霞") + "。"}日出 ${fmtTime(i.sunrise)}（方位 ${Math.round(i.azRise)}°）。F2 可切换晚霞/火烧云天气。`, "info", 12); };
    if (jump && (w.hour < golden || w.hour > i.sunset + 0.4)) cut(() => { w.setHour(golden); face(); }); else face(); return true;
  }
  update(dt: number) {
    const g = this.g, cam = g.camera.position, p = g.player.pos; this.t -= dt;
    for (const s of this.signs) if (s.grp.visible) { s.grp.rotation.y = Math.atan2(cam.x - s.x, cam.z - s.z); s.gem.rotation.y += dt * 1.5; }
    for (const d of this.pool) if (d.mesh.visible) d.mesh.quaternion.copy(g.camera.quaternion);
    const day = g.weather.hour > 5.8 && g.weather.hour < 19.3 && !g.weather.ferrySuspended, tm = env.uTime.value; let n = 0;
    if (day) for (const b of this.boatPos) { if (Math.hypot(b[0] - cam.x, b[1] - cam.z) > 6000) continue; const x = b[0] + Math.cos(tm * 0.02 * b[3] + b[2]) * 60, z = b[1] + Math.sin(tm * 0.02 * b[3] + b[2]) * 60; this.e.set(Math.sin(tm * 0.9 + b[2]) * 0.05, -(tm * 0.02 * b[3] + b[2]), Math.sin(tm * 0.7 + b[2]) * 0.1 + 0.12); this.q.setFromEuler(this.e); this.v.set(x, 0.7 + Math.sin(tm * 0.8 + b[2]) * 0.2 * (1 + g.weather.cur.wave), z); this.m4.compose(this.v, this.q, this.s); this.boats.setMatrixAt(n++, this.m4); }
    this.boats.count = n; this.boats.instanceMatrix.needsUpdate = true;
    if (this.t > 0) return; this.t = 0.7;
    // 地标/步道招牌按需懒生成贴图、远离自动回收显存（消除启动期 65 张 CanvasTexture 常驻）
    for (const s of this.signs) {
      const sd = Math.hypot(s.x - cam.x, s.z - cam.z);
      const show = cam.y < 520 && sd < 1500;
      s.grp.visible = show;
      if (show && !s.board) {
        const lb = label(s.title, s.w, s.h, { bg: s.bg, sub: s.sub });
        lb.position.y = s.yOff;
        (lb.material as THREE.Material).side = THREE.DoubleSide;
        s.grp.add(lb);
        s.board = lb;
      } else if (!show && s.board && sd > 2400) {
        s.grp.remove(s.board);
        const mt = s.board.material as THREE.MeshBasicMaterial;
        mt.map?.dispose(); mt.dispose();
        s.board = null;
      }
    }
    // 观景点凉亭与名牌按需懒加载、远距回收（消除启动期 10 份 GLB 克隆与 10 张 CanvasTexture 常驻）
    for (const sp of this.spotNodes) {
      const sd = Math.hypot(sp.x - cam.x, sp.z - cam.z);
      const show = cam.y < 600 && sd < 1100;
      sp.grp.visible = show;
      const boardDistanceSq = cam.distanceToSquared(sp.grp.position);
      if (show && !sp.board && boardDistanceSq < 160 ** 2) {
        sp.board = coastalSign(sp, g.world);
        sp.grp.add(sp.board);
      } else if (sp.board && boardDistanceSq > 220 ** 2) {
        sp.grp.remove(sp.board);
        disposeObject3D(sp.board);
        sp.board = null;
      }
      if (show) {
        if (sp.glbState === "idle") {
          sp.glbState = "loading";
          sp.pav.add(box(4.5, 0.25, 3, M(0x8b6a48), 0, 0.12, 0));
          upgradeGroup(sp.pav, "/models/landmarks/coastal_pavilion.glb", { mergeStatic: true }).then((ok) => {
            sp.glbState = ok ? "ready" : "idle";
          });
        }
      } else if (sd > 1900) {
        if (sp.glbState === "ready") {
          while (sp.pav.children.length) {
            const ch = sp.pav.children[0]; sp.pav.remove(ch); disposeObject3D(ch, false);
          }
          sp.glbState = "idle";
        }
      }
    }
    const shCut = (g.weather as any).shadowRadius ? (g.weather as any).shadowRadius + 160 : 300;
    // 地标 GLB 按距离与常驻预算（<= 7~10 座）流式加载 + 远距自动 GPU 卸载，稳住显存与贴图上限
    const maxHeroes = cam.y > 450 ? 10 : 7;
    const loadedList: { h: HeroEntry; d: number }[] = [];
    const needLoad: { h: HeroEntry; d: number }[] = [];
    for (const h of this.heroModels) {
      const hd = Math.hypot(h.x - cam.x, h.z - cam.z);
      const loadR = Math.min(h.visR, h.visR >= 10000 ? (cam.y > 450 ? 7200 : 4800) : 2000);
      const evictR = loadR * 1.25 + 400;
      if (h.state === "idle" && hd < loadR) {
        needLoad.push({ h, d: hd });
      } else if (h.state === "ready" && hd > evictR) {
        this.evictHero(h);
      }
      if (h.state === "ready") {
        loadedList.push({ h, d: hd });
        h.grp.visible = hd < loadR && (cam.y < 900 || h.visR >= 7500);
        const wantSh = h.grp.visible && hd < shCut && cam.y < 600;
        if (h.grp.userData._sh !== wantSh) {
          h.grp.userData._sh = wantSh;
          h.grp.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = wantSh; });
        }
      }
    }
    if (loadedList.length > maxHeroes) {
      loadedList.sort((a, b) => b.d - a.d);
      for (let i = 0; i < loadedList.length - maxHeroes; i++) this.evictHero(loadedList[i].h);
    }
    if (needLoad.length && this.heroInFlight < 2) {
      const avail = Math.max(0, maxHeroes - Math.min(loadedList.length, maxHeroes));
      needLoad.sort((a, b) => a.d - b.d);
      for (let i = 0; i < needLoad.length && i < avail && this.heroInFlight < 2; i++) this.streamHero(needLoad[i].h);
    }
    // 256 m 空间哈希 O(1) 邻域查 POI（替代全量 2321 扫描）
    const near: { p: any; d: number }[] = [];
    if (!g.player.floor || g.player.floor.id === "airport") {
      const gx0 = Math.floor(p.x / 256) + 512, gz0 = Math.floor(p.z / 256) + 512;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const bucket = this.poiGrid.get((gz0 + dz) * 2048 + (gx0 + dx));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const poi = bucket[i], ex = poi.x - p.x, ez = poi.z - p.z, d2 = ex * ex + ez * ez;
          if (d2 < 28900) near.push({ p: poi, d: Math.sqrt(d2) });
        }
      }
    }
    near.sort((a, b) => a.d - b.d);
    this.pool.forEach((d, k) => { const it = near[k]; d.mesh.visible = !!it && !g.sys.director?.ride; if (!it) return; d.set([[it.p.n, "#ffffff", 1.05], [`${POI_CATEGORY[it.p.c] ?? it.p.c} · ${Math.round(it.d)} m`, "#9fd0ff", 0.8]]); d.mesh.position.set(it.p.x, Math.max(g.world.heightAt(it.p.x, it.p.z), 1) + 6 + (k % 3) * 1.7, it.p.z); });
  }
}
