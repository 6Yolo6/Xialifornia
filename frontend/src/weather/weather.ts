// 天气与时间系统：独立于渲染对象，只负责推进时钟、插值天气参数并写入共享环境 uniform。
import * as THREE from "three";
import { CONFIG } from "../game/config";
import { env, skyColorCPU } from "../game/env";
import { addDays, dateToUtc, dirFromAzEl, hourForElevation, moon, seasonOf, solar, sunTimes } from "./sun";

export interface WeatherParams {
  cover: number; density: number; cirrus: number; storm: number; fire: number; rays: number; rain: number; lightning: number;
  wind: number; wave: number; fog: number; haze: number; overcast: number; wet: number; tr: number; tg: number; tb: number;
}
export interface WeatherPreset { id: string; name: string; en: string; group: "basic" | "cinematic"; p: WeatherParams; time?: { el: number; evening: boolean }; note?: string }

const P = (o: Partial<WeatherParams>): WeatherParams => ({ cover: 0.2, density: 0.6, cirrus: 0.2, storm: 0, fire: 0, rays: 0, rain: 0, lightning: 0, wind: 3.5, wave: 0.4, fog: 0.000038, haze: 0.18, overcast: 0, wet: 0, tr: 1, tg: 1, tb: 1, ...o });

export const PRESETS: WeatherPreset[] = [
  { id: "clear", name: "晴天", en: "Clear", group: "basic", p: P({ cover: 0.1, cirrus: 0.12 }) },
  { id: "partly", name: "多云", en: "Partly Cloudy", group: "basic", p: P({ cover: 0.45, density: 0.7, cirrus: 0.3, wind: 4.5, wave: 0.5 }) },
  { id: "overcast", name: "阴天", en: "Overcast", group: "basic", p: P({ cover: 0.95, density: 0.9, cirrus: 0.5, overcast: 0.78, haze: 0.5, wind: 5, wave: 0.6, fog: 0.00007 }) },
  { id: "drizzle", name: "小雨", en: "Light Rain", group: "basic", p: P({ cover: 0.92, density: 0.9, overcast: 0.82, haze: 0.6, rain: 0.3, wet: 0.7, wind: 5.5, wave: 0.7, fog: 0.00013 }) },
  { id: "rainstorm", name: "暴雨", en: "Heavy Rain", group: "basic", p: P({ cover: 1, density: 1, overcast: 0.95, haze: 0.8, rain: 0.9, wet: 1, wind: 10, wave: 1.3, fog: 0.0003 }) },
  { id: "thunder", name: "雷暴 (Preset G)", en: "Thunderstorm", group: "basic", p: P({ cover: 1, density: 1, overcast: 0.93, haze: 0.8, rain: 1, wet: 1, wind: 13, wave: 1.7, fog: 0.00028, lightning: 1, storm: 0.7 }) },
  { id: "typhoon", name: "台风", en: "Typhoon", group: "basic", p: P({ cover: 1, density: 1, overcast: 1, haze: 0.9, rain: 1, wet: 1, wind: 31, wave: 3.8, fog: 0.00042, lightning: 0.25, storm: 0.4 }), note: "游戏规则：风速超过阈值时轮渡停航、户外配送暂停。" },
  { id: "golden", name: "加州金色日落 (A)", en: "California Golden Sunset", group: "cinematic", p: P({ cover: 0.34, density: 0.6, cirrus: 0.35, fire: 0.55, rays: 0.25, tr: 1.08, tg: 1, tb: 0.82, haze: 0.3 }), time: { el: 4.5, evening: true } },
  { id: "peach", name: "蜜桃粉晚霞 (B)", en: "Peach Pink Sunset", group: "cinematic", p: P({ cover: 0.5, density: 0.55, cirrus: 0.75, fire: 0.6, tr: 1.05, tg: 0.82, tb: 1.08, haze: 0.28 }), time: { el: -0.6, evening: true } },
  { id: "purple", name: "紫色蓝调 (C)", en: "Purple Twilight", group: "cinematic", p: P({ cover: 0.3, density: 0.5, cirrus: 0.5, fire: 0.3, tr: 0.82, tg: 0.66, tb: 1.25, haze: 0.22 }), time: { el: -5.5, evening: true } },
  { id: "firecloud", name: "火烧云 (D)", en: "Fire Cloud", group: "cinematic", p: P({ cover: 0.68, density: 0.85, cirrus: 0.55, fire: 1, rays: 0.3, tr: 1.15, tg: 0.86, tb: 0.72, haze: 0.25, wind: 5 }), time: { el: 0.8, evening: true } },
  { id: "typhoon_afterglow", name: "台风后晚霞 (E)", en: "Typhoon Afterglow", group: "cinematic", p: P({ cover: 0.6, density: 0.95, cirrus: 0.6, storm: 1, fire: 1, rays: 0.9, wet: 0.85, wind: 11, wave: 2.1, tr: 1.15, tg: 0.8, tb: 0.9, haze: 0.35, fog: 0.00007 }), time: { el: 2.2, evening: true }, note: "可触发的电影化预设；并不代表每次台风过后都会出现火烧云。" },
  { id: "post_storm", name: "暴雨初霁 (F)", en: "Post-Storm Sunset", group: "cinematic", p: P({ cover: 0.72, density: 0.9, cirrus: 0.3, storm: 0.35, fire: 0.65, rays: 1, wet: 1, wind: 6, wave: 0.9, tr: 1.1, tg: 0.95, tb: 0.8, haze: 0.4, fog: 0.00008 }), time: { el: 6, evening: true } },
];

export const SEASONS = { spring: { name: "春", date: "04-12", note: "湿润、雾气、温暖" }, summer: { name: "夏", date: "07-22", note: "强烈阳光、积云、台风季" }, autumn: { name: "秋", date: "10-24", note: "通透天空、金色夕阳" }, winter: { name: "冬", date: "01-16", note: "柔和阳光、蓝调海景" } } as const;

const defaultShadowMap = env.uShadowMap.value;

export class Weather {
  date = CONFIG.time.startDate; hour = CONFIG.time.startHour; timeScale = CONFIG.time.secondsPerRealSecond; paused = false;
  presetId = "partly"; cur: WeatherParams = { ...PRESETS[1].p }; target: WeatherParams = { ...PRESETS[1].p };
  sunAz = 0; sunEl = 0; sunDir = new THREE.Vector3(); night = 0; flash = 0; tide = 0.5; exposure = 1;
  sun = new THREE.DirectionalLight(0xffffff, 1); hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  sunFar = new THREE.DirectionalLight(0xffffff, 0);
  onDayChange: (() => void) | null = null;
  private flashT = 3; private cloudOff = new THREE.Vector2();
  private shadowEnabled = false; private shadowSize = 2048; private shadowRadius = 75;
  private shadowSizeFar = 1024; private shadowRadiusFar = 320;
  private farLastX = 1e9; private farLastZ = 1e9; private farLastEl = 999; private farLastAz = 999; private farFrame = 0; private farValid = false;

  configureShadows(enabled: boolean, size: number, radius: number) {
    const nearR = Math.max(52, Math.round(radius * 0.60));
    const farR = Math.max(240, Math.round(radius * 2.8));
    const farSize = 1024;
    this.shadowEnabled = enabled; this.shadowSize = size; this.shadowRadius = nearR;
    this.shadowSizeFar = farSize; this.shadowRadiusFar = farR;
    this.farValid = false;
    this.sun.castShadow = enabled;
    const sc = this.sun.shadow.camera;
    sc.left = -nearR; sc.right = nearR; sc.top = nearR; sc.bottom = -nearR;
    sc.near = 20; sc.far = 950;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.000065;
    this.sun.shadow.normalBias = 0.046;
    if (!enabled || this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      env.uShadowMap.value = defaultShadowMap;
    }
    // 远级联阴影：仅用于采样长距塔楼/大桥阴影，intensity=0 避免重复照亮内置材质
    this.sunFar.intensity = 0;
    this.sunFar.castShadow = enabled;
    this.sunFar.shadow.autoUpdate = false;
    const fc = this.sunFar.shadow.camera;
    fc.left = -farR; fc.right = farR; fc.top = farR; fc.bottom = -farR;
    fc.near = 20; fc.far = 1650;
    fc.updateProjectionMatrix();
    this.sunFar.shadow.bias = -0.00085;
    this.sunFar.shadow.normalBias = 0.32;
    if (!enabled || this.sunFar.shadow.mapSize.x !== farSize) {
      this.sunFar.shadow.mapSize.set(farSize, farSize);
      this.sunFar.shadow.map?.dispose();
      this.sunFar.shadow.map = null;
      env.uShadowMapFar.value = defaultShadowMap;
    }
    env.uShadowInfo.value.set(enabled ? 1 : 0, size, 0.000075, 0.048);
    env.uShadowInfoFar.value.set(enabled ? 1 : 0, farSize, 0.00125, 0.32);
  }

  get season() { return seasonOf(this.date); }
  get times() { return sunTimes(this.date); }
  get preset() { return PRESETS.find((p) => p.id === this.presetId)!; }
  get ferrySuspended() { return this.cur.wind > CONFIG.ferry.windLimit; }
  get outdoorSuspended() { return this.cur.wind > 24 || (this.cur.rain > 0.95 && this.cur.wind > 20); }
  get temperature() { // 模拟气温：按季节与时刻的简化曲线，非实测
    const base = { spring: 20, summer: 30, autumn: 24, winter: 15 }[this.season];
    return Math.round(base + 3.5 * Math.cos(((this.hour - 14.5) / 24) * Math.PI * 2) - this.cur.rain * 3 - this.cur.overcast * 1.5);
  }
  get humidity() { return Math.round(Math.min(99, { spring: 78, summer: 80, autumn: 66, winter: 68 }[this.season] + this.cur.rain * 18 + this.cur.overcast * 6 - (this.sunEl > 20 ? 8 : 0))); }

  setPreset(id: string, jumpTime = true, instant = false) {
    const pr = PRESETS.find((p) => p.id === id); if (!pr) return;
    this.presetId = id; this.target = { ...pr.p };
    const s = this.season; // 季节修正
    if (s === "spring") { this.target.haze = Math.min(1, this.target.haze + 0.22); this.target.fog *= 1.6; }
    if (s === "autumn") { this.target.haze *= 0.6; this.target.fog *= 0.75; }
    if (s === "winter") { this.target.haze *= 0.9; this.target.tb *= 1.05; }
    if (jumpTime && pr.time) this.hour = hourForElevation(this.date, pr.time.el, pr.time.evening);
    if (instant) this.cur = { ...this.target };
  }
  setSeason(k: keyof typeof SEASONS) { this.date = this.date.slice(0, 5) + SEASONS[k].date; this.setPreset(this.presetId, false); }
  setHour(h: number) { this.hour = ((h % 24) + 24) % 24; }

  update(dt: number, camPos: THREE.Vector3) {
    if (!this.paused) {
      this.hour += (dt * this.timeScale) / 3600;
      if (this.hour >= 24) { this.hour -= 24; this.date = addDays(this.date, 1); this.onDayChange?.(); }
    }
    const k = Math.min(1, dt * 0.55), c = this.cur as any, t = this.target as any;
    for (const key in c) c[key] += (t[key] - c[key]) * k;
    const p = this.cur, utc = dateToUtc(this.date, this.hour), s = solar(utc), m = moon(utc);
    this.sunAz = s.az; this.sunEl = s.el;
    const sd = dirFromAzEl(s.az, s.el), md = dirFromAzEl(m.az, Math.max(m.el, 8));
    this.sunDir.set(sd[0], sd[1], sd[2]);
    const se = sd[1], sm = (a: number, b: number, x: number) => { const q = Math.max(0, Math.min(1, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
    this.night = 1 - sm(-0.13, 0.04, se);
    const tint = [p.tr, p.tg, p.tb];
    // 主光：太阳或月亮
    const dayI = sm(-0.05, 0.1, se), warm = sm(-0.02, 0.38, se), block = (1 - p.overcast * 0.88) * (1 - p.cover * 0.2);
    const sunCol = [1, 0.36 + 0.6 * warm, 0.12 + 0.78 * warm].map((v, i) => v * (1 + (tint[i] - 1) * (1 - warm)) * 2.05 * dayI * block);
    const moonI = (1 - dayI) * 0.16 * (0.35 + 0.65 * Math.sin(m.phase * Math.PI)) * (1 - p.overcast * 0.8);
    env.uSunDir.value.copy(this.sunDir); env.uMoonDir.value.set(md[0], md[1], md[2]); env.uMoonPhase.value = m.phase;
    if (dayI > 0.02) env.uLightDir.value.set(sd[0], Math.max(sd[1], 0.03), sd[2]).normalize(); else env.uLightDir.value.set(md[0], md[1], md[2]);
    env.uSunColor.value.setRGB(sunCol[0] + 0.45 * moonI, sunCol[1] + 0.6 * moonI, sunCol[2] + moonI);
    // 环境光与雾色取自同一套天空函数
    const zen = skyColorCPU([0, 1, 0], sd, tint, p.haze, p.overcast);
    let hor = [0, 0, 0];
    for (let a = 0; a < 6; a++) { const q = skyColorCPU([Math.cos(a * 1.047), 0.04, Math.sin(a * 1.047)], sd, tint, p.haze, p.overcast); hor = hor.map((v, i) => v + q[i] / 6); }
    const toSun = skyColorCPU([sd[0], 0.05, sd[2]], sd, tint, p.haze, p.overcast);
    this.flashT -= dt;
    if (p.lightning > 0.05 && this.flashT < 0) { this.flash = 1; this.flashT = (0.6 + Math.random() * 7) / p.lightning; }
    this.flash = Math.max(0, this.flash - dt * 3.2);
    const fl = this.flash * this.flash * 2.2, glowN = this.night * 0.022; // 夜间城市天光
    env.uAmbSky.value.setRGB(zen[0] * 0.32 + hor[0] * 0.42 + glowN * 0.9 + fl, zen[1] * 0.32 + hor[1] * 0.42 + glowN * 1.05 + fl, zen[2] * 0.32 + hor[2] * 0.42 + glowN * 1.5 + fl * 1.1);
    // 亚热带滨海地面暖反射（白城沙滩/花岗岩广场日光漫反射 + 夜间温暖街灯溢光）
    const coastalBounce = dayI * (1 - p.overcast * 0.65);
    const bounceR = 0.20 + 0.055 * coastalBounce + 0.045 * (1 - warm) * dayI;
    const bounceG = 0.19 + 0.025 * coastalBounce;
    const bounceB = 0.18 - 0.025 * coastalBounce;
    env.uAmbGround.value.setRGB(hor[0] * bounceR + glowN * 1.45, hor[1] * bounceG + glowN * 1.08, hor[2] * bounceB + glowN * 0.85);
    const dim = 1 - p.rain * 0.25;
    env.uFogColor.value.setRGB(hor[0] * dim, hor[1] * dim, hor[2] * dim); env.uFogSun.value.setRGB(toSun[0] * dim, toSun[1] * dim, toSun[2] * dim);
    const altThin = Math.max(0.18, Math.exp(-Math.max(0, camPos.y - 450) / 3600));
    env.uFogDensity.value = p.fog * altThin; env.uNight.value = this.night; env.uWet.value = Math.max(p.wet, Math.min(1, p.rain * 1.25));
    env.uTint.value.set(p.tr, p.tg, p.tb);
    env.uCloud.value.set(p.cover, p.density, p.cirrus, p.storm); env.uFx.value.set(p.fire, p.rays, p.rain, this.flash);
    env.uHaze.value.set(p.haze, p.overcast); env.uStormAz.value = ((s.az + 105 - 62 * Math.min(1, p.storm) * Math.min(1, p.fire)) * Math.PI) / 180; // 晚霞类预设把积雨云塔移到夕阳一侧
    const wd = 2.2 + this.date.charCodeAt(9) * 0.37; // 当日主导风向（按日期确定的模拟值）
    env.uWind.value.set(Math.cos(wd), Math.sin(wd), p.wind);
    this.cloudOff.x += Math.cos(wd) * p.wind * dt * 0.0016; this.cloudOff.y += Math.sin(wd) * p.wind * dt * 0.0016;
    env.uCloudOff.value.copy(this.cloudOff);
    // 半日潮（12.42 h）视觉：海面在 y = 0..1 之间涨落，风暴增水
    this.tide = 0.5 + 0.5 * Math.cos((utc / 3600000 / 12.42) * Math.PI * 2);
    env.uSea.value = this.tide + Math.max(0, p.wave - 1.5) * 0.25; env.uWave.value = p.wave;
    // 自适应曝光：正午防过曝、黄金时刻提亮暖辉、阴雨适度补偿、夜间清晰通透
    const goldenLift = Math.max(0, 1 - Math.abs(this.sunEl - 8) / 16) * (1 - p.overcast * 0.6) * 0.08;
    const noonClamp = sm(28, 60, this.sunEl) * (1 - p.overcast) * 0.04;
    this.exposure = 0.92 + goldenLift - noonClamp + p.overcast * 0.05 + this.night * 0.48;
    // three.js 内置材质使用的灯光
    const ld = env.uLightDir.value;
    // 阴影中心严格对齐光源视图空间整纹素网格，彻底消除移动/转向时的阴影边缘爬行闪烁
    const liftY = Math.max(ld.y, 0.16);
    const hl = Math.hypot(ld.x, liftY, ld.z) || 1;
    const ldx = ld.x / hl, ldy = liftY / hl, ldz = ld.z / hl;
    const baseY = Math.min(Math.max(camPos.y - 12, 0), 180);
    // 构造光源正交右轴/上轴，在光源平面内取整对齐
    let rx = ldz, rz = -ldx;
    const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    const ux = -ldy * rz, uy = ldx * rz - ldz * rx, uz = ldy * rx;
    const px = camPos.x, py = baseY, pz = camPos.z;
    const snapCascade = (light: THREE.DirectionalLight, radius: number, size: number, sunDist: number) => {
      const snap = ((radius * 2) / Math.max(size, 256)) * 2;
      const pr = Math.round((px * rx + pz * rz) / snap) * snap;
      const pu = Math.round((px * ux + py * uy + pz * uz) / snap) * snap;
      const pd = px * ldx + py * ldy + pz * ldz;
      const sx = rx * pr + ux * pu + ldx * pd;
      const sy = uy * pu + ldy * pd;
      const sz = rz * pr + uz * pu + ldz * pd;
      light.position.set(sx + ldx * sunDist, sy + ldy * sunDist, sz + ldz * sunDist);
      light.target.position.set(sx, sy, sz);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
    };
    snapCascade(this.sun, this.shadowRadius, this.shadowSize, 420);
    this.sun.color.copy(env.uSunColor.value); this.sun.intensity = Math.PI;
    this.hemi.color.copy(env.uAmbSky.value); this.hemi.groundColor.copy(env.uAmbGround.value); this.hemi.intensity = Math.PI * (0.63 + this.night * 0.37);
    const shStrength = this.shadowEnabled ? (1 - this.night * 0.85) * (1 - p.overcast * 0.72) * (1 - p.cover * 0.12) : 0;
    this.sun.castShadow = shStrength > 0.04 && camPos.y < 650;
    const farActive = shStrength > 0.04 && camPos.y < 420;
    // 远级联阴影分帧更新：仅当首帧、相机移动 > 22m、太阳角变化 > 0.25° 或每 10 帧重绘一次，其余帧复用已有深度贴图（降 8x 远阴影开销）
    const farMoved = !this.farValid || !this.sunFar.shadow.map || Math.hypot(px - this.farLastX, pz - this.farLastZ) > 22 || Math.abs(this.sunEl - this.farLastEl) > 0.25 || Math.abs(this.sunAz - this.farLastAz) > 0.25 || (++this.farFrame >= 10);
    this.sunFar.castShadow = farActive;
    this.sunFar.shadow.needsUpdate = farActive && farMoved;
    if (this.sunFar.shadow.needsUpdate) {
      snapCascade(this.sunFar, this.shadowRadiusFar, this.shadowSizeFar, 780);
      this.farLastX = px; this.farLastZ = pz; this.farLastEl = this.sunEl; this.farLastAz = this.sunAz; this.farFrame = 0; this.farValid = true;
    }
    if (this.sun.castShadow) {
      this.sun.shadow.updateMatrices(this.sun);
      env.uShadowMat.value.copy(this.sun.shadow.matrix);
      if (this.sun.shadow.map) env.uShadowMap.value = this.sun.shadow.map.texture;
    }
    if (this.sunFar.shadow.needsUpdate) {
      this.sunFar.shadow.updateMatrices(this.sunFar);
      env.uShadowMatFar.value.copy(this.sunFar.shadow.matrix);
    }
    if (farActive && this.sunFar.shadow.map) env.uShadowMapFar.value = this.sunFar.shadow.map.texture;
    env.uShadowInfo.value.set(this.sun.castShadow && this.sun.shadow.map ? shStrength : 0, this.shadowSize, 0.000075, 0.048);
    env.uShadowInfoFar.value.set(farActive && this.farValid && this.sunFar.shadow.map ? shStrength : 0, this.shadowSizeFar, 0.00125, 0.32);
  }

  describe(): string {
    const el = this.sunEl, ev = this.hour > this.times.noon;
    if (el < -12) return "城市夜景"; if (el < -6) return ev ? "深紫蓝调时刻" : "凌晨蓝调"; if (el < -0.8) return ev ? "粉紫晚霞" : "日出前的海面";
    if (el < 3) return ev ? "橘红日落" : "金色日出"; if (el < 10) return ev ? "黄金时刻" : "清晨"; if (el > 55 || Math.abs(this.hour - this.times.noon) < 1.1) return "正午烈日"; return ev ? "午后暖光" : "上午晴空";
  }
}
