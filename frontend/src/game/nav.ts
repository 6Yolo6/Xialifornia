// 导航：按当前交通方式在真实路网上规划路线，绘制路线带与目的地光柱，提供辅助驾驶的前视点。
import * as THREE from "three";
import type { Game } from "./Game";
import { env } from "./env";
import { NavInfo, store } from "./store";
import { Mode, Route } from "../world/WorldData";

export interface Dest { x: number; z: number; name: string; radius?: number }

const NAV_MAT = () =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: env.uTime },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      precision highp float; varying vec2 vUv; uniform float uTime;
      void main() {
        float edge = 1.0 - smoothstep(0.32, 0.5, abs(vUv.x - 0.5));
        float flow = fract(vUv.y / 6.0 - uTime * 1.4);
        float chev = 1.0 - smoothstep(0.08, 0.16, abs(flow - 0.5 - abs(vUv.x - 0.5) * 0.65));
        float border = smoothstep(0.36, 0.44, abs(vUv.x - 0.5)) * (1.0 - smoothstep(0.45, 0.5, abs(vUv.x - 0.5)));
        float a = clamp(edge * 0.22 + chev * edge * 0.65 + border * 0.45, 0.0, 0.78);
        vec3 col = mix(vec3(0.16, 0.80, 1.0), vec3(0.70, 0.96, 1.0), chev);
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
  });

export class Nav {
  dest: Dest | null = null; info: NavInfo | null = null; route: Route | null = null; mode: Mode = "foot"; remain = 0; idx = 0; arrived = false; offRoute = 0;
  private mesh: THREE.Mesh | null = null; private beacon: THREE.Group; private cum: Float32Array = new Float32Array(0); private timer = 0;
  private mat = NAV_MAT();
  constructor(private g: Game) {
    this.beacon = new THREE.Group();
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 1.15, 140, 14, 1, true),
      new THREE.ShaderMaterial({
        vertexShader: `varying float vY; void main() { vY = (position.y + 70.0) / 140.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `precision highp float; varying float vY; void main() { float a = pow(max(1.0 - vY, 0.0), 2.4) * 0.34; gl_FragColor = vec4(0.30, 0.88, 1.0, a); }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }),
    );
    spire.position.y = 70;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.8, 2.6, 28),
      new THREE.MeshBasicMaterial({ color: 0x4fe3ff, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.45;
    this.beacon.add(spire, ring);
    this.beacon.visible = false; this.beacon.renderOrder = 9; g.scene.add(this.beacon);
  }
  set(dest: Dest | null, quiet = false) {
    this.dest = dest; this.arrived = false;
    if (!dest) { this.clear(); this.info = null; return; }
    this.plan();
    if (!quiet) store.toast(this.route?.ok ? `已规划前往「${dest.name}」的路线：${(this.route.length / 1000).toFixed(1)} km` : `未找到连通「${dest.name}」的${this.modeName()}路线，显示直线方向。`, this.route?.ok ? "info" : "warn");
  }
  modeName() { return { car: "机动车", bike: "骑行", foot: "步行" }[this.mode]; }
  private clear() { if (this.mesh) { this.g.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; } this.beacon.visible = false; this.route = null; }
  plan() {
    const d = this.dest; if (!d) return;
    const p = this.g.player.pos; this.mode = this.g.travelMode();
    const r = this.g.world.route(p.x, p.z, d.x, d.z, this.mode);
    this.clear(); this.route = r; this.idx = 0; this.offRoute = 0;
    const n = r.pts.length / 3; this.cum = new Float32Array(n);
    for (let i = 1; i < n; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(r.pts[i * 3] - r.pts[i * 3 - 3], r.pts[i * 3 + 2] - r.pts[i * 3 - 1]);
    const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3; let tx = r.pts[b] - r.pts[a], tz = r.pts[b + 2] - r.pts[a + 2]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const x = r.pts[i * 3], y = r.pts[i * 3 + 1] + 0.55, z = r.pts[i * 3 + 2];
      pos.set([x - tz * 0.85, y, z + tx * 0.85, x + tz * 0.85, y, z - tx * 0.85], i * 6);
      uv.set([0, this.cum[i], 1, this.cum[i]], i * 4);
      if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.g.scene.add(this.mesh);
    this.beacon.position.set(d.x, this.g.world.heightAt(d.x, d.z), d.z); this.beacon.visible = true;
  }
  // 路线上距玩家最近点之后 ahead 米处的点
  lookahead(ahead: number): { x: number; z: number; y: number } | null {
    const r = this.route; if (!r) return null;
    const n = r.pts.length / 3, target = this.along + ahead;
    let i = this.idx; while (i < n - 2 && this.cum[i + 1] < target) i++;
    const t = Math.max(0, Math.min(1, (target - this.cum[i]) / (this.cum[i + 1] - this.cum[i] || 1)));
    return { x: r.pts[i * 3] + (r.pts[i * 3 + 3] - r.pts[i * 3]) * t, y: r.pts[i * 3 + 1], z: r.pts[i * 3 + 2] + (r.pts[i * 3 + 5] - r.pts[i * 3 + 2]) * t };
  }
  along = 0;
  update(dt: number) {
    const d = this.dest; if (!d) return;
    const p = this.g.player.pos, r = this.route;
    const direct = Math.hypot(d.x - p.x, d.z - p.z);
    const cur = this.g.vehicles.current;
    const freeAirSea = !!(cur?.isAir || cur?.isSea || this.g.sys.fly?.active);
    if (freeAirSea) {
      this.remain = direct;
      this.arrived = direct < (d.radius ?? 30);
      const spd = cur?.isAir ? 36 : cur?.isSea ? 22 : 60;
      this.info = { name: d.name, dist: direct, eta: direct / spd, mode: cur?.isAir ? "直飞" : cur?.isSea ? "航行" : "飞行", next: "", ok: false };
      return;
    }
    if (this.g.travelMode() !== this.mode) { this.plan(); return; }
    if (r) {
      const n = r.pts.length / 3; let best = 1e9, bi = this.idx, bt = 0;
      for (let i = Math.max(0, this.idx - 2); i < Math.min(n - 1, this.idx + 14); i++) {
        const ax = r.pts[i * 3], az = r.pts[i * 3 + 2], dx = r.pts[i * 3 + 3] - ax, dz = r.pts[i * 3 + 5] - az, t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
        const dd = Math.hypot(p.x - ax - dx * t, p.z - az - dz * t); if (dd < best) { best = dd; bi = i; bt = t; }
      }
      this.idx = bi; this.along = this.cum[bi] + (this.cum[bi + 1] - this.cum[bi]) * bt; this.remain = Math.max(direct, r.length - this.along);
      this.offRoute = best > 70 ? this.offRoute + dt : 0;
      this.timer += dt;
      if (this.offRoute > 2.5 || (!r.ok && this.timer > 4)) { this.timer = 0; this.plan(); }
    } else this.remain = direct;
    this.arrived = direct < (d.radius ?? 22);
    const v = this.mode === "car" ? 11 * this.g.trafficFactor() : this.mode === "bike" ? 7 : 1.5;
    const hit = this.g.world.nearestRoad(p.x, p.z, null, 30);
    this.info = { name: d.name, dist: this.remain, eta: this.remain / v, mode: this.modeName(), next: hit ? this.g.world.wayLabel(hit.way) : "", ok: !!r?.ok };
  }
}
