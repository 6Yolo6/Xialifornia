// 地图画布：全市地图、手机地图与小地图共用。底图由地表分类栅格与高程晕渲在运行时生成，
// 其上叠加行政区界、路网（放大后）、地铁（在建/模拟延伸段为虚线）、轮渡航线、POI、导航路线与玩家位置。
import { useEffect, useRef } from "react";
import type { Game } from "../game/Game";
import { TRAIL_SPOTS } from "../city/landmarks";

export interface MapSel { name: string; x: number; z: number; cat: string; district?: string; source?: string; note?: string; trailKey?: string; elevated?: boolean }
export interface MapView { cx: number; cz: number; k: number } // k = 像素/米
interface Props { game: Game; view: MapView; onView?: (v: MapView) => void; cats?: Set<string>; sel?: MapSel | null; onPick?: (s: MapSel) => void; mini?: boolean; version?: number; className?: string }

// 地图底图：运行时由地表分类栅格（OSM 派生，32 m）与高程晕渲生成，海域/水体为蓝色。
let ground: HTMLCanvasElement | null = null;
const LC_RGB: Record<number, number[]> = { 0: [58, 66, 62], 1: [66, 68, 78], 2: [74, 68, 84], 3: [58, 96, 66], 4: [38, 82, 58], 5: [78, 92, 60], 6: [214, 190, 128], 7: [52, 104, 102], 8: [40, 112, 168], 9: [96, 100, 112], 10: [104, 90, 68], 11: [96, 92, 88], 12: [64, 118, 74], 13: [56, 90, 62], 14: [120, 120, 124], 15: [70, 96, 76], 16: [88, 70, 76], 17: [80, 78, 62], 20: [22, 74, 122], 21: [112, 112, 116] };
function groundImg(g: Game): HTMLCanvasElement {
  if (ground) return ground;
  const N = 1920, cv = document.createElement("canvas"); cv.width = cv.height = N; const c = cv.getContext("2d")!, im = c.createImageData(N, N), d = im.data, lc = g.world.lc, h = g.world.h, HW = 1921;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = z * N + x, k = lc[i], col = LC_RGB[k] ?? LC_RGB[0], o = i * 4, hi = z * HW + x;
    let s = 1;
    if (k !== 8 && k !== 20) { const dx = (h[hi + 1] - h[hi]) * 0.05, dz = (h[hi + HW] - h[hi]) * 0.05; s = Math.min(1.45, Math.max(0.6, 1 + (-dx - dz) * 0.035)) * (1 + Math.min(0.25, h[hi] * 0.05 / 2400)); }
    else if (k === 20) s = 0.9 + 0.1 * Math.sin(x * 0.011 + z * 0.007) * Math.sin(z * 0.013);
    d[o] = Math.min(255, col[0] * s); d[o + 1] = Math.min(255, col[1] * s); d[o + 2] = Math.min(255, col[2] * s); d[o + 3] = 255;
  }
  c.putImageData(im, 0, 0); ground = cv; return cv;
}
export const CAT_COLOR: Record<string, string> = { landmark: "#ffd23a", trail: "#ff6b4a", attraction: "#ff8a3c", viewpoint: "#ff6fa8", beach: "#f5d58a", park: "#5fd08a", museum: "#c89bff", historic: "#d9a066", temple: "#e8b04a", culture: "#b58cff", ferry: "#4fc3ff", metro: "#ffffff", rail: "#cfd8e3", airport: "#9fe0ff", bridge: "#9fb4c8", bus: "#7fb2ff", food: "#ff7b6b", cafe: "#c98f5a", shop: "#ffb86b", mall: "#ffa24d", hotel: "#8fd3c8", office: "#8fa8c8", education: "#7fd6ff", hospital: "#ff6b81", sport: "#7be08f", post: "#6fcf97" };
const ROAD_W = [3.2, 3, 2.4, 1.9, 1.5, 1, 0.7, 1, 0.6, 0.6, 0.6, 0.8], ROAD_C = ["#ffb347", "#ffc978", "#ffe4a8", "#ffffff", "#f1f4f7", "#dfe5ea", "#cfd6dd", "#f6d6ff", "#d8c9b4", "#9fe3b0", "#c9b38a", "#555c66"];

export function draw(cv: HTMLCanvasElement, p: Props) {
  const g = p.game, city = g.world.city, c = cv.getContext("2d")!, dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  const tw = Math.round(W * dpr), th = Math.round(H * dpr);
  if (cv.width !== tw || cv.height !== th) { cv.width = tw; cv.height = th; }
  const { cx, cz, k } = p.view, X = (x: number) => (x - cx) * k + W / 2, Z = (z: number) => (z - cz) * k + H / 2, b = city.meta.bounds, mini = !!p.mini;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = "#164a7a"; c.fillRect(0, 0, W, H);
  { const img = groundImg(g); c.imageSmoothingEnabled = k < 0.12; c.drawImage(img, X(b.minX), Z(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k); }
  const x0 = cx - W / 2 / k, x1 = cx + W / 2 / k, z0 = cz - H / 2 / k, z1 = cz + H / 2 / k, vis = (x: number, z: number, m = 0) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
  const line = (pts: number[][], close = false) => { c.beginPath(); for (let i = 0; i < pts.length; i++) i ? c.lineTo(X(pts[i][0]), Z(pts[i][1])) : c.moveTo(X(pts[i][0]), Z(pts[i][1])); if (close) c.closePath(); c.stroke(); };
  // 路网（放大后绘制矢量道路，等级越低需要越大的比例尺）
  if (k > 0.035) { const maxC = k > 0.5 ? 10 : k > 0.22 ? 6 : k > 0.1 ? 4 : k > 0.06 ? 3 : 2, w = g.world, by: Path2D[] = []; w.segmentsIn(x0, z0, x1, z1, (way, ax, az, bx, bz) => { const cl = w.wayClass[way]; if (cl > maxC || cl === 11) return; (by[cl] ??= new Path2D()).moveTo(X(ax), Z(az)); by[cl].lineTo(X(bx), Z(bz)); });
    c.lineCap = "round"; for (let cl = 10; cl >= 0; cl--) if (by[cl]) { c.strokeStyle = ROAD_C[cl]; c.globalAlpha = cl > 5 ? 0.7 : 0.95; c.lineWidth = Math.max(0.6, ROAD_W[cl] * Math.min(2.4, 0.6 + k * 2.2)); c.stroke(by[cl]); } c.globalAlpha = 1; }
  // 行政区界
  if (!mini) { c.lineWidth = 1.4; c.setLineDash([6, 4]); c.strokeStyle = "rgba(255,255,255,0.55)"; for (const d of city.districts) for (const ring of d.outline) line(ring, true); c.setLineDash([]); }
  // 轮渡航线
  c.lineWidth = mini ? 1.2 : 1.6; c.setLineDash([5, 5]); c.strokeStyle = "#7fd6ff"; for (const r of city.ferry.routes) line(r.pts); c.setLineDash([]);
  // 地铁：运营线实线；在建/规划与机场延伸段为虚线
  const op = g.sys.airport?.mode === "operational";
  if (!mini || k > 0.05) { c.lineJoin = "round"; c.setLineDash([3, 6]); c.lineWidth = 2; c.strokeStyle = "rgba(210,215,222,0.75)"; for (const t of city.metro.constructionTracks) line(t.pts);
    for (const L of city.metro.lines) { c.setLineDash([]); c.strokeStyle = L.colour; c.lineWidth = mini ? 2.2 : 3; line(L.track); if (L.extension) { c.setLineDash(op ? [10, 4] : [3, 6]); c.globalAlpha = op ? 1 : 0.7; line(L.extension.track); c.globalAlpha = 1; c.setLineDash([]); } }
    if (k > 0.02) for (const L of city.metro.lines) { const sts = [...L.stations, ...(L.extension ? L.extension.stations.map((s: any) => ({ ...s, ext: true })) : [])]; for (const s of sts) { if (!vis(s.x, s.z, 50)) continue; const open = s.ext ? op : s.inService; c.beginPath(); c.arc(X(s.x), Z(s.z), mini ? 2.4 : 3.4, 0, 7); c.fillStyle = open ? "#ffffff" : "#8b929b"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = L.colour; c.stroke(); } } }
  // POI
  const lab = (t: string, x: number, y: number, col = "#fff", size = 12, bold = false) => { c.font = `${bold ? 700 : 500} ${size}px "Microsoft YaHei","Segoe UI",sans-serif`; c.lineWidth = 3; c.strokeStyle = "rgba(6,14,24,0.85)"; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
  if (!mini) {
    const cats = p.cats; let shown = 0; c.textAlign = "left"; c.textBaseline = "middle";
    for (const q of city.pois) { if (q.c === "landmark" || !vis(q.x, q.z) || (cats && !cats.has(q.c))) continue; const px = X(q.x), pz = Z(q.z); c.beginPath(); c.arc(px, pz, k > 0.15 ? 4 : 2.6, 0, 7); c.fillStyle = CAT_COLOR[q.c] ?? "#fff"; c.fill(); c.lineWidth = 1; c.strokeStyle = "rgba(0,0,0,0.6)"; c.stroke(); if (k > 0.3 && shown < 140) { lab(q.n, px + 7, pz, "#f2f6fa", 11); shown++; } }
    for (const d of city.districts) { c.textAlign = "center"; if (k < 0.06) lab(d.name, X(d.label[0]), Z(d.label[1]), "#fff", 15, true); }
    if (k > 0.05) { c.textAlign = "left"; for (const L of city.metro.lines) for (const s of L.stations) if (vis(s.x, s.z) && k > 0.12) lab(s.name, X(s.x) + 6, Z(s.z) - 9, "#dfe8f2", 10.5); }
    for (const t of city.ferry.terminals) if (vis(t.x, t.z)) { c.fillStyle = "#4fc3ff"; c.fillRect(X(t.x) - 4, Z(t.z) - 4, 8, 8); c.strokeStyle = "#06223a"; c.lineWidth = 1; c.strokeRect(X(t.x) - 4, Z(t.z) - 4, 8, 8); if (k > 0.08) { c.textAlign = "left"; lab(t.name, X(t.x) + 8, Z(t.z), "#bfe9ff", 11); } }
  }
  // 共享单车停放点（放大后显示）
  { const sh = g.sys.sharing; if (sh && k > (mini ? 0.1 : 0.09)) { const r = mini ? 2 : Math.min(4.5, 2 + k * 4); c.fillStyle = "#12c4a4"; c.strokeStyle = "#04352c"; c.lineWidth = 1; for (const d of sh.docksNear(cx, cz, Math.hypot(W, H) / 2 / k + 50)) { if (!vis(d.x, d.z)) continue; const px = X(d.x), pz = Z(d.z); c.beginPath(); c.roundRect(px - r, pz - r, r * 2, r * 2, 1.5); c.fill(); c.stroke(); } } }
  // 地标
  if (!mini || k > 0.04) for (const l of city.landmarks) { if (!vis(l.x, l.z) || (p.cats && !p.cats.has("landmark"))) continue; const px = X(l.x), pz = Z(l.z), r = mini ? 3.5 : 5.5; c.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; c.lineTo(px + Math.cos(a) * rr, pz + Math.sin(a) * rr); } c.closePath(); c.fillStyle = g.sys.landmarks?.visited.has(l.key) ? "#7dffb0" : "#ffd23a"; c.fill(); c.lineWidth = 1; c.strokeStyle = "#3a2a00"; c.stroke(); if (!mini && k > 0.045) { c.textAlign = "left"; c.textBaseline = "middle"; lab(l.name, px + 8, pz, "#ffe9a8", 12, true); } }
  // 山海健康步道（云海线 / 林海线）& 厦门空中自行车道 快捷打卡节点
  if (!mini || k > 0.04) for (const tr of TRAIL_SPOTS) {
    if (!vis(tr.x, tr.z) || (p.cats && !p.cats.has("trail"))) continue;
    const px = X(tr.x), pz = Z(tr.z), r = mini ? 3.5 : 6;
    const done = g.sys.landmarks?.visited.has(tr.key);
    c.beginPath(); c.moveTo(px, pz - r); c.lineTo(px + r, pz); c.lineTo(px, pz + r); c.lineTo(px - r, pz); c.closePath();
    c.fillStyle = done ? "#7dffb0" : tr.line === "skybike" ? "#26dfb4" : "#ff6b4a"; c.fill();
    c.lineWidth = 1.4; c.strokeStyle = "#ffffff"; c.stroke();
    if (!mini && k > 0.03 && p.sel?.name !== tr.name) { c.textAlign = "left"; c.textBaseline = "middle"; lab(tr.name, px + 9, pz, tr.line === "skybike" ? "#9fffe8" : "#ffd0c2", 11.5, true); }
  }
  // 导航路线
  const r = g.nav.route, d = g.nav.dest;
  if (r && d) { c.beginPath(); const n = r.pts.length / 3, st = Math.max(1, Math.floor(n / 4000)); for (let i = 0; i < n; i += st) i ? c.lineTo(X(r.pts[i * 3]), Z(r.pts[i * 3 + 2])) : c.moveTo(X(r.pts[i * 3]), Z(r.pts[i * 3 + 2])); c.lineTo(X(r.pts[n * 3 - 3]), Z(r.pts[n * 3 - 1])); c.lineJoin = "round"; c.lineWidth = mini ? 4 : 5; c.strokeStyle = "rgba(0,40,70,0.7)"; c.stroke(); c.lineWidth = mini ? 2.4 : 3; c.strokeStyle = "#38d9ff"; c.stroke(); }
  if (d) { const px = X(d.x), pz = Z(d.z); c.beginPath(); c.arc(px, pz, 6, 0, 7); c.fillStyle = "#38d9ff"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#fff"; c.stroke(); }
  // GTA 沙盒雷达层：检查点赛道、当前/后续目标检查点、竞速对手、红蓝闪烁追逐警车（小地图越界时贴边指示方向）
  const radar = g.sys.gta?.radarData?.();
  if (radar) {
    const now = performance.now();
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0085);
    const sirenFlash = Math.floor(now / 180) % 2 === 0;
    const edgeR = Math.min(W, H) / 2 - 11;
    const clampMini = (sx: number, sz: number) => {
      const dx = sx - W / 2, dz = sz - H / 2, dist = Math.hypot(dx, dz);
      if (!mini || dist <= edgeR) return { x: sx, z: sz, clamped: false, ang: Math.atan2(dz, dx) };
      const ux = dx / dist, uz = dz / dist;
      return { x: W / 2 + ux * edgeR, z: H / 2 + uz * edgeR, clamped: true, ang: Math.atan2(uz, ux) };
    };
    // 3 座 GTA 室内地标（安全屋 / 4S / 咖啡馆）
    if (!mini || k > 0.06) {
      for (const s of radar.interiors) {
        if (!vis(s.x, s.z, 30)) continue;
        const sx = X(s.x), sz = Z(s.z), rad = mini ? 3.5 : 5.5;
        c.beginPath(); c.arc(sx, sz, rad, 0, 7);
        c.fillStyle = s.id === "dealership" ? "#ff7a2f" : s.id === "safehouse" ? "#3fa9ff" : "#2be08c";
        c.fill(); c.lineWidth = 1.4; c.strokeStyle = "#081422"; c.stroke();
        if (!mini && k > 0.06) { c.textAlign = "left"; c.textBaseline = "middle"; lab(s.name, sx + 8, sz, "#ffe5c2", 11, true); }
      }
    }
    // 活动赛道与检查点
    const m = radar.mission;
    if (m) {
      if (m.routePts && m.routePts.length >= 2) {
        c.save();
        c.beginPath();
        for (let i = 0; i < m.routePts.length; i++) {
          const pt = m.routePts[i];
          if (i === 0) c.moveTo(X(pt[0]), Z(pt[1])); else c.lineTo(X(pt[0]), Z(pt[1]));
        }
        c.lineJoin = "round"; c.lineCap = "round";
        c.lineWidth = mini ? 4.4 : 5.2; c.strokeStyle = "rgba(42,24,0,0.72)"; c.stroke();
        c.setLineDash([7, 5]);
        c.lineWidth = mini ? 2.4 : 3.0; c.strokeStyle = "#ffc436"; c.stroke();
        c.restore();
      }
      // 后续待经过检查点
      for (let i = m.idx + 1; i < m.checkpoints.length; i++) {
        const cp = m.checkpoints[i];
        if (!vis(cp.x, cp.z, 40)) continue;
        const sx = X(cp.x), sz = Z(cp.z), isEnd = i === m.checkpoints.length - 1;
        c.beginPath(); c.arc(sx, sz, mini ? (isEnd ? 4.8 : 3.4) : (isEnd ? 6.5 : 4.8), 0, 7);
        c.fillStyle = isEnd ? "#3df59c" : "#ffd23f"; c.fill();
        c.lineWidth = 1.6; c.strokeStyle = "#181000"; c.stroke();
        if (!mini) { c.textAlign = "center"; c.textBaseline = "bottom"; lab(isEnd ? "终点" : `CP${i}`, sx, sz - 8, "#ffe78a", 10.5, true); }
      }
      // 当前活跃目标检查点（脉冲金色靶心；若超出小地图视野则贴边显示金色方向箭头）
      const curCp = m.checkpoints[m.idx];
      if (curCp) {
        const isEnd = m.idx === m.checkpoints.length - 1;
        const pt = clampMini(X(curCp.x), Z(curCp.z));
        if (pt.clamped) {
          c.save(); c.translate(pt.x, pt.z); c.rotate(pt.ang);
          c.beginPath(); c.moveTo(8, 0); c.lineTo(-5, 6); c.lineTo(-2.5, 0); c.lineTo(-5, -6); c.closePath();
          c.fillStyle = isEnd ? "#42ff9e" : "#ffd43b"; c.fill();
          c.lineWidth = 1.8; c.strokeStyle = "#1a1200"; c.stroke();
          c.restore();
        } else {
          c.beginPath(); c.arc(pt.x, pt.z, (mini ? 8.5 : 11) + pulse * 5, 0, 7);
          c.strokeStyle = isEnd ? `rgba(66,255,158,${0.85 - pulse * 0.45})` : `rgba(255,212,59,${0.9 - pulse * 0.45})`;
          c.lineWidth = 2.4; c.stroke();
          c.beginPath(); c.arc(pt.x, pt.z, mini ? 6.2 : 8.0, 0, 7);
          c.fillStyle = isEnd ? "#3df59c" : "#ffd43b"; c.fill();
          c.lineWidth = 2.2; c.strokeStyle = "#ffffff"; c.stroke();
          c.beginPath(); c.arc(pt.x, pt.z, mini ? 2.4 : 3.2, 0, 7);
          c.fillStyle = "#1a1200"; c.fill();
          if (!mini) { c.textAlign = "center"; c.textBaseline = "bottom"; lab(isEnd ? "🏁 终点" : `★ 检查点 ${m.idx}`, pt.x, pt.z - 12, "#fff29c", 12, true); }
        }
      }
      // 竞速 AI 对手车辆
      for (const rv of m.rivals) {
        const rx = X(rv.x), rz = Z(rv.z);
        if (!vis(rv.x, rv.z, 20)) continue;
        c.save(); c.translate(rx, rz); c.rotate(Math.PI - rv.yaw);
        c.beginPath(); c.moveTo(0, -6.5); c.lineTo(4.8, 5); c.lineTo(0, 2.5); c.lineTo(-4.8, 5); c.closePath();
        c.fillStyle = "#c45cff"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#ffffff"; c.stroke();
        c.restore();
      }
    }
    // 追逐警车（经典 GTA 红蓝交替闪烁雷达图标 + 小地图贴边预警）
    for (const u of radar.police) {
      const pt = clampMini(X(u.x), Z(u.z));
      const colA = sirenFlash ? "#ff2438" : "#1e88ff";
      const colB = sirenFlash ? "#1e88ff" : "#ff2438";
      if (pt.clamped) {
        c.beginPath(); c.arc(pt.x, pt.z, 6.2 + pulse * 2.2, 0, 7);
        c.fillStyle = sirenFlash ? "rgba(255,36,56,0.38)" : "rgba(30,136,255,0.38)"; c.fill();
        c.beginPath(); c.arc(pt.x, pt.z, 4.4, 0, 7);
        c.fillStyle = colA; c.fill();
        c.lineWidth = 1.8; c.strokeStyle = "#ffffff"; c.stroke();
      } else {
        c.beginPath(); c.arc(pt.x, pt.z, (mini ? 7.5 : 9.5) + pulse * 3.5, 0, 7);
        c.fillStyle = sirenFlash ? "rgba(255,36,56,0.34)" : "rgba(30,136,255,0.34)"; c.fill();
        c.save(); c.translate(pt.x, pt.z); c.rotate(Math.PI - u.yaw);
        // 左红右蓝双色警灯圆形主体 + 车头朝向尖端
        c.beginPath(); c.arc(0, 0, mini ? 5.2 : 6.4, Math.PI * 0.5, Math.PI * 1.5); c.fillStyle = colA; c.fill();
        c.beginPath(); c.arc(0, 0, mini ? 5.2 : 6.4, -Math.PI * 0.5, Math.PI * 0.5); c.fillStyle = colB; c.fill();
        c.beginPath(); c.arc(0, 0, mini ? 5.2 : 6.4, 0, 7); c.lineWidth = 1.8; c.strokeStyle = "#ffffff"; c.stroke();
        c.beginPath(); c.moveTo(0, -(mini ? 8.2 : 9.8)); c.lineTo(3.2, -(mini ? 4.2 : 5.2)); c.lineTo(-3.2, -(mini ? 4.2 : 5.2)); c.closePath();
        c.fillStyle = "#ffffff"; c.fill();
        c.restore();
        if (!mini) { c.textAlign = "center"; c.textBaseline = "bottom"; lab("警车", pt.x, pt.z - 10, "#9fd0ff", 10.5, true); }
      }
    }
  }
  if (p.sel) { const px = X(p.sel.x), pz = Z(p.sel.z); c.beginPath(); c.arc(px, pz, 9, 0, 7); c.lineWidth = 3; c.strokeStyle = "#ff5f7a"; c.stroke(); c.textAlign = "center"; c.textBaseline = "bottom"; lab(p.sel.name, px, pz - 12, "#fff", 13, true); }
  // 玩家
  const pp = g.player.pos, yaw = g.vehicles.current ? g.vehicles.current.yaw : g.player.yaw, px = X(pp.x), pz = Z(pp.z);
  c.save(); c.translate(px, pz); c.rotate(Math.PI - yaw); c.beginPath(); c.moveTo(0, -9); c.lineTo(6.5, 7); c.lineTo(0, 3.5); c.lineTo(-6.5, 7); c.closePath(); c.fillStyle = "#ff5f3c"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#fff"; c.stroke(); c.restore();
  if (mini) { c.textAlign = "center"; c.textBaseline = "top"; lab("N", W / 2, 4, "#fff", 11, true); }
  else { const m = [100, 200, 500, 1000, 2000, 5000, 10000].find((v) => v * k > 70) ?? 20000; c.fillStyle = "rgba(6,14,24,0.7)"; c.fillRect(12, H - 30, m * k + 16, 20); c.fillStyle = "#fff"; c.fillRect(20, H - 15, m * k, 2); c.textAlign = "left"; c.textBaseline = "bottom"; c.font = "11px sans-serif"; c.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, 22, H - 16); }
}

// 点击拾取：优先地标/POI/车站/码头，其次落到最近道路
export function pick(g: Game, x: number, z: number, k: number, cats?: Set<string>): MapSel {
  const city = g.world.city, R = 14 / k; let best: MapSel | null = null, bd = R;
  const tryIt = (s: MapSel, w = 1) => { const d = Math.hypot(s.x - x, s.z - z) * w; if (d < bd) { bd = d; best = s; } };
  for (const tr of TRAIL_SPOTS) tryIt({ name: tr.name, x: tr.x, z: tr.z, cat: "trail", district: tr.district, note: `${tr.lineName} · ${tr.note}`, trailKey: tr.key, elevated: tr.elevated }, 0.65);
  for (const l of city.landmarks) tryIt({ name: l.name, x: l.x, z: l.z, cat: "landmark", district: l.district, source: l.source, note: (l.approx ? "【近似定位】" : "") + (l.note ?? "") }, 0.7);
  for (const q of city.pois) if (q.c !== "landmark" && (!cats || cats.has(q.c))) tryIt({ name: q.n, x: q.x, z: q.z, cat: q.c, district: q.d, source: q.s, note: q.en });
  for (const t of city.ferry.terminals) tryIt({ name: t.name, x: t.x, z: t.z, cat: "ferry", district: t.district, note: "轮渡码头" }, 0.8);
  for (const L of city.metro.lines) for (const s of L.stations) tryIt({ name: s.name + " 地铁站", x: s.x, z: s.z, cat: "metro", district: s.district, note: `${L.name}${s.inService ? "" : "（未开通）"}` }, 0.9);
  if (best) return best; const hit = g.world.nearestRoad(x, z, null, 300);
  return hit ? { name: g.world.wayLabel(hit.way) || "道路", x: hit.x, z: hit.z, cat: "road", district: g.world.districtAt(hit.x, hit.z), note: "地图选点（已吸附到最近道路）" } : { name: "地图选点", x, z, cat: "point", district: g.world.districtAt(x, z) };
}

export function MapCanvas(p: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = useRef<{
    ptrs: Map<number, { x: number; y: number }>;
    moved: number;
    pinched: boolean;
    lastDist: number;
    lastMid: { x: number; y: number } | null;
  }>({ ptrs: new Map(), moved: 0, pinched: false, lastDist: 0, lastMid: null });
  const props = useRef(p); props.current = p;
  useEffect(() => { const cv = ref.current!; let raf = 0, alive = true, last = 0; const loop = (t: number) => { if (!alive) return; const gta = props.current.game.sys.gta; const activeRadar = !!(gta && (gta.wanted > 0 || gta.mission)); const interval = props.current.mini ? (activeRadar ? 75 : 150) : 60; if (t - last > interval) { last = t; draw(cv, props.current); } raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); return () => { alive = false; cancelAnimationFrame(raf); }; }, []);
  useEffect(() => { const cv = ref.current!; if (p.mini || !p.onView) return; const wheel = (e: WheelEvent) => { e.preventDefault(); const q = props.current, v = q.view, r = cv.getBoundingClientRect(), mx = e.clientX - r.left - r.width / 2, mz = e.clientY - r.top - r.height / 2, k2 = Math.max(0.009, Math.min(3, v.k * (e.deltaY < 0 ? 1.25 : 0.8))); q.onView!({ k: k2, cx: v.cx + mx / v.k - mx / k2, cz: v.cz + mz / v.k - mz / k2 }); }; cv.addEventListener("wheel", wheel, { passive: false }); return () => cv.removeEventListener("wheel", wheel); }, [p.mini]);
  if (p.mini) return <canvas ref={ref} className={p.className} />;
  const pairMetrics = (ptrs: Map<number, { x: number; y: number }>) => {
    const a = [...ptrs.values()];
    const p0 = a[0], p1 = a[1];
    return {
      dist: Math.hypot(p1.x - p0.x, p1.y - p0.y),
      mid: { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 },
    };
  };
  const clearPtr = (id: number) => {
    const s = st.current;
    s.ptrs.delete(id);
    if (s.ptrs.size < 2) { s.lastDist = 0; s.lastMid = null; }
    if (s.ptrs.size === 0) { s.pinched = false; s.moved = 0; }
  };
  return <canvas ref={ref} className={p.className}
    onPointerDown={(e) => {
      const s = st.current;
      if (s.ptrs.size === 0) { s.moved = 0; s.pinched = false; }
      s.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
      if (s.ptrs.size === 2) {
        const m = pairMetrics(s.ptrs);
        s.lastDist = m.dist;
        s.lastMid = m.mid;
        s.pinched = true;
      }
    }}
    onPointerMove={(e) => {
      const s = st.current;
      const prev = s.ptrs.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      s.ptrs.set(e.pointerId, cur);
      const q = props.current;
      const v = q.view;
      if (s.ptrs.size >= 2) {
        const m = pairMetrics(s.ptrs);
        if (s.lastDist > 8 && s.lastMid && q.onView) {
          const r = e.currentTarget.getBoundingClientRect();
          const ratio = m.dist / s.lastDist;
          const k2 = Math.max(0.009, Math.min(3, v.k * ratio));
          const mx = m.mid.x - r.left - r.width / 2;
          const mz = m.mid.y - r.top - r.height / 2;
          const dx = m.mid.x - s.lastMid.x;
          const dy = m.mid.y - s.lastMid.y;
          q.onView({
            k: k2,
            cx: v.cx - dx / v.k + mx / v.k - mx / k2,
            cz: v.cz - dy / v.k + mz / v.k - mz / k2,
          });
        }
        s.lastDist = m.dist;
        s.lastMid = m.mid;
        s.pinched = true;
        return;
      }
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      s.moved += Math.abs(dx) + Math.abs(dy);
      if (!s.pinched) q.onView?.({ ...v, cx: v.cx - dx / v.k, cz: v.cz - dy / v.k });
    }}
    onPointerUp={(e) => {
      const s = st.current;
      const wasSingle = s.ptrs.size === 1 && !s.pinched;
      const moved = s.moved;
      clearPtr(e.pointerId);
      const tol = e.pointerType === "touch" ? 14 : 6;
      if (wasSingle && moved < tol && p.onPick) {
        const r = e.currentTarget.getBoundingClientRect(), v = p.view;
        p.onPick(pick(p.game, v.cx + (e.clientX - r.left - r.width / 2) / v.k, v.cz + (e.clientY - r.top - r.height / 2) / v.k, v.k, p.cats));
      }
    }}
    onPointerCancel={(e) => clearPtr(e.pointerId)} />;
}
