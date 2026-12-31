// 游戏主控：渲染器、主循环、系统调度、交互、存档与调试接口。
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { CONFIG, DISTRICT_NAMES, QUALITY, QualityKey } from "./config";
import { env } from "./env";
import { Input } from "./input";
import { cut } from "./kit";
import { Nav } from "./nav";
import { loadGame, saveGame, SaveData } from "./save";
import { fmtTime, store, TouchMode } from "./store";
import { Floor, Player } from "../characters/player";
import { assetStats, DynamicSkyEnv, updateNightMaterials } from "../city/assets";
import { Ocean } from "../ocean/ocean";
import { BloomPass, GradingPass, GTAOPass } from "./postfx";
import { Vehicles } from "../vehicles/vehicles";
import { Rain } from "../weather/rain";
import { Sky } from "../weather/sky";
import { PRESETS, SEASONS, Weather } from "../weather/weather";
import { Chunks } from "../world/chunks";
import { Terrain } from "../world/terrain";
import { Mode, WorldData } from "../world/WorldData";

export interface Interactable { id: string; pos: THREE.Vector3; r: number; key: "KeyE" | "KeyF"; prompt: () => string | null; act: () => void; inVehicle?: boolean }
export interface System { update(dt: number): void; name: string }
type PanelId = NonNullable<ReturnType<typeof store.get>["panel"]>;
// 阻塞型全屏/模态面板打开时暂停游戏模拟（车辆、车流、角色、时钟与环境音）；
// weather / music / gta 为实时预览或侧边控制面板，保持后台 3D 渲染与模拟运行。
const PAUSING_PANELS = new Set<PanelId>(["pause", "map", "jobs", "phone", "settings", "metro", "ferry", "airport"]);

export class Game {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(58, 1, 0.75, 65000);
  world = new WorldData(); input: Input; weather = new Weather();
  terrain!: Terrain; ocean!: Ocean; sky!: Sky; chunks!: Chunks; rain!: Rain; player!: Player; vehicles!: Vehicles; nav!: Nav;
  quality: QualityKey = "medium"; mouseSensitivity = store.get().mouseSensitivity; floors: Floor[] = []; interactables: Interactable[] = []; systems: System[] = [];
  money = 300; card = 50; stats: Record<string, number> = { courier: 0, food: 0, commute: 0, flights: 0, ferry: 0, earned: 0, shared: 0 };
  simSpeed = 1; autopilot = false; walkTarget: { x: number; z: number; run: boolean } | null = null; paused = false; started = false; perf = { fps: 0, ms: 0, calls: 0, tris: 0 }; showPerf = false;
  private last = 0; private hudT = 0; private saveT = 0; private frames = 0; private fpsT = 0; private lastDistrict = ""; private wxWarned = ""; private taxiBusy = false;
  sys: Record<string, any> = {}; debugCam: number[] | null = null; // 摄影/调试机位 [x,y,z, tx,ty,tz]
  private composer: EffectComposer | null = null; private gtaoPass: GTAOPass | null = null; private bloomPass: BloomPass | null = null; private gradingPass: GradingPass | null = null;
  private skyEnv: DynamicSkyEnv | null = null;
  private sceneCalls = 0; private sceneTris = 0;
  private camTargetTmp = new THREE.Vector3();
  isMobile = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.isMobile, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    this.input = new Input(canvas);
    window.addEventListener("resize", () => this.resize());
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); store.set({ screen: "error", error: "WebGL 上下文丢失，请刷新页面或降低画质。" }); });
  }

  private disposeComposer() {
    if (!this.composer) return;
    this.gtaoPass?.dispose();
    this.bloomPass?.dispose();
    this.gradingPass?.dispose();
    this.composer.dispose();
    this.composer = null; this.gtaoPass = null; this.bloomPass = null; this.gradingPass = null;
  }
  private initComposer(useAo: boolean) {
    if (this.composer && !!this.gtaoPass === useAo) return;
    this.disposeComposer();
    const width = Math.max(1, this.canvas.width), height = Math.max(1, this.canvas.height);
    const gl = this.renderer.getContext();
    const canHalfFloat = !!(gl.getExtension("EXT_color_buffer_half_float") || gl.getExtension("EXT_color_buffer_float"));
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false,
    });
    const comp = new EffectComposer(this.renderer, rt);
    comp.setPixelRatio(1);
    const sceneTarget = comp.renderTarget2;
    sceneTarget.depthBuffer = true;
    if (useAo) {
      sceneTarget.depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
    } else if (!this.isMobile && !canHalfFloat) {
      sceneTarget.samples = Math.min(2, this.renderer.capabilities.maxSamples);
    }
    const renderPass = new RenderPass(this.scene, this.camera);
    const renderScene = renderPass.render.bind(renderPass);
    renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      const callsBefore = renderer.info.render.calls;
      const trisBefore = renderer.info.render.triangles;
      renderScene(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      this.sceneCalls = renderer.info.render.calls - callsBefore;
      this.sceneTris = renderer.info.render.triangles - trisBefore;
    };
    comp.addPass(renderPass);
    if (useAo) {
      this.gtaoPass = new GTAOPass();
      comp.addPass(this.gtaoPass);
    }
    if (canHalfFloat) {
      this.bloomPass = new BloomPass();
      comp.addPass(this.bloomPass);
    }
    this.gradingPass = new GradingPass();
    comp.addPass(this.gradingPass);
    this.composer = comp;
  }

  async init() {
    try {
      const saved = await loadGame();
      const q = (localStorage.getItem("xl-quality") as QualityKey) || this.detectQuality();
      this.quality = QUALITY[q] ? q : "medium";
      await this.world.load((msg, f) => store.set({ loading: { msg, f } }));
      store.set({ loading: { msg: "构建地形、海面与天空", f: 0.82 } });
      const Q = QUALITY[this.quality];
      this.terrain = new Terrain(this.world, Q.terrainLevels, Q.terrainGrid, this.renderer.capabilities.getMaxAnisotropy());
      this.ocean = new Ocean(Q.viewDistance, Q.oceanDetail); this.sky = new Sky(Q.cloudSteps); this.chunks = new Chunks(this.world, Q); this.rain = new Rain(Q.rainCount);
      this.skyEnv = new DynamicSkyEnv(this.renderer);
      this.scene.environmentIntensity = 0.85;
      this.skyEnv.update(this.scene, 0, env.uSunDir.value, env.uSunColor.value, env.uAmbSky.value, env.uFogColor.value, 0, 0, true);
      this.scene.add(this.sky.mesh, this.terrain.group, this.chunks.group, this.ocean.mesh, this.rain.points, this.weather.sun, this.weather.sun.target, this.weather.sunFar, this.weather.sunFar.target, this.weather.hemi);
      this.scene.fog = new THREE.FogExp2(0xffffff, 0.00005);
      this.player = new Player(this); this.vehicles = new Vehicles(this); this.nav = new Nav(this);
      const { installSystems } = await import("./systems");
      await installSystems(this);
      this.applyQuality(this.quality);
      this.startOnBeach();
      this.weather.setPreset("partly", false, true);
      (window as any).__xl = this; (window as any).__xlStore = store;
      store.set({ screen: "menu", hasSave: !!saved, quality: this.quality, loading: { msg: "完成", f: 1 } });
      this.last = performance.now();
      this.renderer.setAnimationLoop(() => this.renderFrame());
    } catch (e: any) {
      console.error(e); store.set({ screen: "error", error: String(e?.message ?? e) });
    }
  }

  detectQuality(): QualityKey {
    if (this.isMobile) return "low";
    const gl = this.renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    if (/SwiftShader|llvmpipe|Basic Render|Mali|Adreno|PowerVR|Apple GPU/i.test(name)) return "low";
    if (/RTX|RX 6|RX 7|GTX 1[6-9]|GTX 10[7-8]|Arc/i.test(name)) return /RTX (30|40|50)[7-9]0/.test(name) ? "ultra" : "high";
    return "medium";
  }
  applyQuality(q: QualityKey) {
    this.quality = q; const Q = QUALITY[q]; localStorage.setItem("xl-quality", q);
    this.terrain.build(Q.terrainLevels, Q.terrainGrid); this.sky.setSteps(Q.cloudSteps); this.chunks.setQuality(Q); this.rain.setCount(Q.rainCount);
    this.ocean.setQuality(Q.viewDistance, Q.oceanDetail);
    this.renderer.shadowMap.enabled = Q.shadows;
    this.weather.configureShadows(Q.shadows, Q.shadowSize, Q.shadowRadius);
    if (!Q.bloom) this.disposeComposer();
    this.resize();
    if (Q.bloom) {
      const useAo = !this.isMobile && (q === "high" || q === "ultra");
      this.initComposer(useAo);
      if (this.gtaoPass) {
        this.gtaoPass.material.uniforms.uStrength.value = q === "ultra" ? 1.05 : 0.86;
      }
      if (this.gradingPass) {
        this.gradingPass.material.uniforms.uFxaa.value = this.composer!.renderTarget2.samples === 0 ? 1 : 0;
        this.gradingPass.material.uniforms.uSharpen.value = q === "ultra" ? 0.34 : q === "high" ? 0.26 : 0.16;
      }
    }
    this.camera.far = Q.viewDistance * 1.18; this.camera.updateProjectionMatrix();
    for (const s of Object.values(this.sys)) s.setQuality?.(Q);
    store.set({ quality: q });
  }
  resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    const pixelBudget = this.isMobile ? 1600 * 900 : 2560 * 1440;
    const ratio = Math.min((window.devicePixelRatio || 1) * QUALITY[this.quality].pixelRatio,
      this.isMobile ? 1.5 : 2, Math.sqrt(pixelBudget / (w * h)));
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(Math.max(1, this.canvas.width), Math.max(1, this.canvas.height));
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ---------- 世界查询
  floorAt(x: number, z: number, y: number): Floor | null { for (const f of this.floors) if (Math.abs(f.y - y) < 4 && f.contains(x, z)) return f; return null; }
  groundAt(x: number, z: number, curY: number): number { const f = this.floorAt(x, z, curY); return f ? f.y : this.world.surfaceAt(x, z, curY); }
  travelMode(): Mode { return this.vehicles.current ? this.vehicles.current.mode : "foot"; }
  isPeak() { const h = this.weather.hour; return (h >= 7.2 && h <= 9.3) || (h >= 17.2 && h <= 19.3); }
  trafficFactor() { return (this.isPeak() ? 0.62 : 1) * (1 - this.weather.cur.rain * 0.2); }
  addMoney(n: number, why: string) { this.money = Math.round((this.money + n) * 100) / 100; if (n > 0) this.stats.earned += n; store.toast(`${n >= 0 ? "+" : "-"}¥${Math.abs(n).toFixed(n % 1 ? 1 : 0)}　${why}`, n >= 0 ? "good" : "warn"); }
  addInteract(i: Interactable) { this.interactables = this.interactables.filter((x) => x.id !== i.id); this.interactables.push(i); }
  removeInteract(prefix: string) { this.interactables = this.interactables.filter((x) => !x.id.startsWith(prefix)); }

  // ---------- 流程
  setTouchMode(mode: TouchMode) {
    try { localStorage.setItem("xl-touch", mode); } catch {}
    store.set({ touchMode: mode });
  }
  setMouseSensitivity(v: number) {
    const C = CONFIG.camera;
    const clamped = Math.max(
      C.minSensitivity,
      Math.min(C.maxSensitivity, Math.round((Number.isFinite(v) ? v : C.defaultSensitivity) * 100) / 100)
    );
    this.mouseSensitivity = clamped;
    try { localStorage.setItem("xl-mouse-sens", String(clamped)); } catch {}
    store.set({ mouseSensitivity: clamped });
  }
  resetSession() {
    if (this.sys.fly?.active) this.sys.fly.forceExit();
    if (this.sys.director?.ride) this.sys.director.end();
    if (this.vehicles.current) this.vehicles.exit(true);
    this.vehicles.stopParachute();
    this.sys.sharing?.end(true);
    this.sys.gta?.clearWanted?.(true);
    this.sys.gta?.stopMission?.(true);
    if (this.sys.jobs?.active) this.sys.jobs.cancel(true);
    if (this.sys.metro?.state && this.sys.metro.state !== "none") this.sys.metro.exitToSurface();
    if (this.sys.ferry) this.sys.ferry.trip = null;
    if (this.sys.airport) {
      this.sys.airport.fl = null;
      this.sys.airport.trip = null;
      this.sys.airport.arr = null;
      this.sys.airport.busy = null;
      this.sys.airport.autoGuide = false;
    }
    this.taxiBusy = false;
    this.nav.set(null, true);
    this.autopilot = false;
    this.walkTarget = null;
    this.player.locked = false;
    this.player.hidden = false;
    this.player.rig.root.visible = true;
    store.set({ prompt: null, actions: [], task: null, subtitle: null });
  }
  private startOnBeach() {
    const beach = this.world.city.spots.find((spot: { key: string }) => spot.key === "baicheng");
    this.player.teleport(beach.x, beach.z, undefined, -1.22);
    this.player.camPitch = 0.085;
    this.player.firstPerson = false;
  }
  start(mode: "new" | "continue" | "free" | "jobs" | "airport" | "map") {
    if (this.started && (mode === "new" || mode === "free")) this.resetSession();
    this.started = true; store.set({ screen: "playing", panel: null });
    const spot = (k: string) => this.world.city.spots.find((s: any) => s.key === k);
    if (mode === "continue") { this.load(); return; }
    if (mode === "new") {
      this.money = 300; this.card = 50;
      this.stats = { courier: 0, food: 0, commute: 0, flights: 0, ferry: 0, earned: 0, shared: 0 };
      this.lastDistrict = ""; this.wxWarned = "";
      this.startOnBeach(); this.weather.date = CONFIG.time.startDate; this.weather.hour = CONFIG.time.startHour; this.weather.setPreset("partly", false, true);
      store.toast("欢迎来到厦利福尼亚。按 Tab 选择职业，M 打开全市地图，P 打开手机，F2 天气面板。", "info", 9);
    }
    if (mode === "free") { const s = spot("huandao_road"); this.player.teleport(s.x, s.z); this.weather.setPreset("golden", true, true); const v = this.vehicles.summon("ebike"); if (v) { this.player.teleport(v.pos.x, v.pos.z, v.pos.y); this.vehicles.enter(v); } store.toast("自由探索：F4 自由飞行（就地降落即可换位置），M 地图可瞬移，路边青色停放点可扫码骑共享单车 / 电动车，K / L 控制背景音乐。", "info", 12); }
    if (mode === "jobs") store.set({ panel: "jobs" });
    if (mode === "map") store.set({ panel: "map" });
    if (mode === "airport") this.sys.airport?.enterExperience();
  }
  async load() {
    const s = await loadGame(); if (!s) { store.toast("没有可用存档。", "warn"); return; }
    this.resetSession();
    this.weather.date = s.date; this.weather.hour = s.hour; this.weather.setPreset(s.weather, false, true); this.money = s.money; this.card = s.card ?? 50; Object.assign(this.stats, s.stats);
    if (this.sys.airport && s.airportMode) this.sys.airport.mode = s.airportMode;
    if (this.sys.landmarks && Array.isArray(s.visited)) {
      this.sys.landmarks.visited.clear();
      for (const k of s.visited) this.sys.landmarks.visited.add(k);
    }
    if (this.sys.gta && s.gta) {
      if (typeof s.gta.mode === "boolean") this.sys.gta.gtaMode = s.gta.mode;
      if (typeof s.gta.paint === "number") this.sys.gta.selectedPaint = s.gta.paint;
      if (s.gta.stunts) {
        for (const r of this.sys.gta.stuntRamps ?? []) {
          const rec = s.gta.stunts[r.id];
          if (rec) { r.done = !!rec.done; r.bestDist = Number(rec.best) || 0; }
        }
      }
      if (s.gta.traps) {
        for (const t of this.sys.gta.speedTraps ?? []) {
          const rec = s.gta.traps[t.id];
          if (rec) { t.done = !!rec.done; t.bestKmh = Number(rec.best) || 0; }
        }
      }
    }
    if (s.quality && QUALITY[s.quality as QualityKey] && s.quality !== this.quality) this.applyQuality(s.quality as QualityKey);
    if (typeof s.mouseSensitivity === "number") {
      try { if (localStorage.getItem("xl-mouse-sens") === null) this.setMouseSensitivity(s.mouseSensitivity); } catch {}
    }
    this.player.teleport(s.x, s.z, s.y, s.yaw); store.toast(`已读取存档（${s.savedAt.replace("T", " ").slice(0, 16)}）`, "good");
  }
  save(quiet = false) {
    const cur = this.vehicles.current;
    const unsafePos = this.vehicles.parachuteActive || cur?.isAir || (this.player.floor && this.player.floor.y < -5);
    if (!this.started || this.player.locked || unsafePos) { if (!quiet) store.toast("当前状态无法存档（乘坐交通工具 / 空中飞行 / 地下或流程进行中）。", "warn"); return; }
    const gta = this.sys.gta;
    const stunts: Record<string, { done: boolean; best: number }> = {};
    for (const r of gta?.stuntRamps ?? []) stunts[r.id] = { done: !!r.done, best: r.bestDist ?? 0 };
    const traps: Record<string, { done: boolean; best: number }> = {};
    for (const t of gta?.speedTraps ?? []) traps[t.id] = { done: !!t.done, best: t.bestKmh ?? 0 };
    const p = this.player, d: SaveData = {
      v: 1, savedAt: new Date().toISOString(), x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw,
      date: this.weather.date, hour: this.weather.hour, weather: this.weather.presetId,
      money: this.money, stats: this.stats, quality: this.quality, airportMode: this.sys.airport?.mode ?? "", card: this.card,
      visited: this.sys.landmarks ? [...this.sys.landmarks.visited] : undefined,
      gta: gta ? { mode: !!gta.gtaMode, paint: gta.selectedPaint, stunts, traps } : undefined,
      mouseSensitivity: this.mouseSensitivity,
    };
    saveGame(d).then(() => { store.set({ hasSave: true }); if (!quiet) store.toast("进度已保存到本地 IndexedDB。", "good"); });
  }
  isPanelPaused(panel = store.get().panel): boolean {
    return panel !== null && PAUSING_PANELS.has(panel);
  }
  togglePanel(p: PanelId) {
    const cur = store.get().panel;
    const next = cur === p ? null : p;
    store.set({ panel: next });
    if (next) {
      this.input.unlock();
      if (PAUSING_PANELS.has(next)) this.input.clearHeld();
    }
  }

  // 辅助驾驶：沿导航路线自动行驶（也用于自动化验收）
  private autoDrive(): { throttle: number; steer: number } | null {
    const v = this.vehicles.current, nav = this.nav; if (!v || !this.autopilot || !nav.route) return null;
    if (nav.arrived) return { throttle: v.speed > 0.5 ? -1 : 0, steer: 0 };
    const a = nav.lookahead(5 + Math.abs(v.speed) * 0.7), b = nav.lookahead(12 + Math.abs(v.speed) * 2.4); if (!a || !b) return null;
    const ang = (t: { x: number; z: number }) => { const d = Math.atan2(t.x - v.pos.x, t.z - v.pos.z) - v.yaw; return Math.atan2(Math.sin(d), Math.cos(d)); };
    const d1 = ang(a), d2 = ang(b), lim = v.spec.maxSpeed * 0.82 * (v.mode === "car" ? this.trafficFactor() : 1);
    const target = Math.max(3, Math.min(lim * (1 - Math.min(0.78, Math.abs(d2) * 1.25)), 3 + nav.remain * 0.45)) * (this.sys.traffic?.blockedAhead?.(v) ? 0.15 : 1);
    return { throttle: Math.abs(d1) > 1.6 ? (v.speed > 2 ? -1 : 0.4) : v.speed < target ? 1 : v.speed > target + 1.5 ? -1 : 0, steer: Math.max(-1, Math.min(1, d1 * 2.4)) };
  }

  private step(dt: number) {
    const p = this.player, v = this.vehicles;
    for (const s of this.systems) s.update(dt);
    if (!p.locked) {
      if (v.current) v.drive(dt, this.autoDrive());
      else if (v.updateParachute(dt)) { /* 跳伞滑翔由载具系统接管 */ }
      else { const t = this.autopilot && this.nav.route && !this.nav.arrived ? this.nav.lookahead(4) : null; p.updateFoot(dt, this.walkTarget ?? (t ? { x: t.x, z: t.z, run: true } : null)); }
    }
    this.nav.update(dt);
    if (this.nav.arrived && this.autopilot && !this.sys.jobs?.active) { this.autopilot = false; }
  }

  private handlePanelKeys() {
    const i = this.input, st = store.get();
    if (st.panel === "pause") {
      if (i.hit("Escape")) store.set({ panel: null });
      return;
    }
    if (i.hit("Escape")) {
      if (st.panel) store.set({ panel: null });
      else { store.set({ panel: "pause" }); i.unlock(); i.clearHeld(); }
    }
    if (i.hit("KeyM")) this.togglePanel("map");
    if (i.hit("Tab")) this.togglePanel("jobs");
    if (i.hit("KeyP")) this.togglePanel("phone");
    if (i.hit("F2")) this.togglePanel("weather");
    if (i.hit("F3")) this.showPerf = !this.showPerf;
    if (i.hit("F6")) this.togglePanel("gta");
    if (i.hit("KeyK")) this.sys.music?.toggle();
    if (i.hit("KeyL")) this.sys.music?.next();
  }

  private handleGameplayKeys() {
    const i = this.input, st = store.get();
    if (!i.enabled) return;
    if (i.hit("F4")) this.sys.fly?.toggle();
    if (i.hit("KeyG") && this.sys.airport?.guideKey?.()) { /* 机场室内引导由机场系统处理 */ } else if (i.hit("KeyG")) { this.autopilot = !this.autopilot; store.toast(this.autopilot ? (this.nav.dest ? "导航辅助驾驶已开启" : "请先在地图上选择目的地") : "导航辅助驾驶已关闭", "info", 2); }
    if (this.player.locked) return;
    // 交互：按 KeyE 与 KeyF 独立择优，避免同点交互互相遮蔽，并同步输出可点击动作按钮供移动端使用
    const p = this.player.pos;
    let bestE: Interactable | null = null, bdE = 1e9, textE: string | null = null;
    let bestF: Interactable | null = null, bdF = 1e9, textF: string | null = null;
    for (const it of this.interactables) {
      if (!!this.vehicles.current && !it.inVehicle) continue;
      const d = Math.hypot(it.pos.x - p.x, it.pos.z - p.z); if (d > it.r || Math.abs(it.pos.y - p.y) > 6) continue;
      const t = it.prompt(); if (!t) continue;
      if (it.key === "KeyE" && d < bdE) { bdE = d; bestE = it; textE = t; }
      else if (it.key === "KeyF" && d < bdF) { bdF = d; bestF = it; textF = t; }
    }
    const near = this.vehicles.current ? null : this.vehicles.nearest(3.6);
    const nearTraffic = !this.vehicles.current && !near ? this.sys.traffic?.nearestCar?.(p, 5.2) : null;
    const actions: { key: "KeyE" | "KeyF"; label: string }[] = [];
    if (bestE && textE) { actions.push({ key: "KeyE", label: textE }); if (i.hit("KeyE")) bestE.act(); }
    else if (this.vehicles.current) { if (i.hit("KeyE")) this.vehicles.exit(); }
    else if (near) {
      const lbl = `E ${near.mode === "bike" ? "骑上" : "驾驶"}${near.spec.name}`;
      actions.push({ key: "KeyE", label: lbl });
      if (i.hit("KeyE")) this.vehicles.enter(near);
    } else if (nearTraffic) {
      actions.push({ key: "KeyE", label: "E 征用路边社会车辆" });
      if (i.hit("KeyE")) this.sys.gta?.tryHijackNearby?.();
    }
    if (bestF && textF) { actions.push({ key: "KeyF", label: textF }); if (i.hit("KeyF")) bestF.act(); }
    const prompt = actions.length ? actions.map((a) => a.label).join("　|　") : null;
    const actionsChanged = actions.length !== st.actions.length || actions.some((a, idx) => st.actions[idx]?.key !== a.key || st.actions[idx]?.label !== a.label);
    if (prompt !== st.prompt || actionsChanged) store.set({ prompt, actions });
  }

  renderFrame(fixedStep?: number) {
    const now = performance.now(), elapsed = now - this.last, dt = Math.max(0, Math.min(0.05, fixedStep ?? elapsed / 1000));
    this.last = now;
    this.renderer.info.reset();
    if (store.get().screen === "playing") this.handlePanelKeys();
    const st = store.get();
    const wasPaused = this.paused;
    this.paused = st.screen !== "playing" || this.isPanelPaused(st.panel);
    if (this.paused && !wasPaused) {
      this.input.unlock();
      this.input.clearHeld();
      this.sys.audio?.update(0);
    } else if (!this.paused && wasPaused) {
      this.input.clearHeld();
    }
    this.input.enabled = st.screen === "playing" && !st.panel;
    const p = this.player;
    if (!this.paused) {
      this.handleGameplayKeys();
      if (this.input.enabled || this.input.locked) p.look(dt);
      for (let k = 0; k < this.simSpeed; k++) {
        this.step(dt);
        if (k === 0 && this.simSpeed > 1) { this.input.pressed.clear(); this.input.wheel = 0; }
      }
    } else if (st.screen === "menu") {
      p.camYaw += dt * 0.03; // 主菜单缓慢环视
    } else if (st.screen === "playing" && this.nav.dest) {
      this.nav.update(0);
    }
    const simDt = this.paused && st.screen === "playing" ? 0 : dt;
    env.uTime.value += simDt;
    this.weather.paused = this.paused && st.screen === "playing";
    this.weather.update(st.screen === "menu" ? 0 : simDt * this.simSpeed, this.camera.position);
    // 镜头
    const cur = this.vehicles.current, dc = this.debugCam, cam = dc ? (this.camera.position.set(dc[0], dc[1], dc[2]), this.camera.lookAt(dc[3], dc[4], dc[5]), true) : this.sys.fly?.camera() || this.sys.director?.camera?.(simDt);
    if (!cam) {
      if (cur) {
        const camBack = cur.isAir ? 9.5 : cur.isSea ? 6.2 : cur.mode === "car" ? 3.8 : 0.5;
        const camY = p.firstPerson ? (cur.isAir ? 1.75 : cur.kind === "van" || cur.kind === "suv" ? 1.62 : 1.25) : (cur.isAir ? 3.2 : 1.55);
        p.syncModel({ y: cur.mode === "bike" ? (cur.kind === "ebike" ? 0.32 : 0.42) : 0.1, ride: cur.mode === "bike", back: cur.mode === "bike" ? (cur.kind === "ebike" ? 0.32 : 0.24) : 0 });
        p.rig.root.visible = cur.mode === "bike" && !p.firstPerson;
        p.updateCamera(simDt, this.camTargetTmp.set(cur.pos.x, cur.pos.y + camY, cur.pos.z), Math.abs(cur.speed) > 1 || cur.isAir ? cur.yaw : null, camBack);
      }
      else { p.syncModel(); p.updateCamera(simDt, this.camTargetTmp.set(p.pos.x, p.pos.y + CONFIG.player.eye, p.pos.z), null); }
    }
    const cp = this.camera.position;
    const Q = QUALITY[this.quality];
    const subjectDistance = dc ? Math.hypot(dc[0] - dc[3], dc[1] - dc[4], dc[2] - dc[5]) : Infinity;
    const wantNear = subjectDistance < 1.5 ? 0.22 : Math.min(48, 0.75 + Math.max(0, cp.y - 160) * 0.0065);
    const wantFar = Math.max(Q.viewDistance * 1.18, cp.y * 5.6 + 34000);
    if (Math.abs(this.camera.far - wantFar) > 800 || Math.abs(this.camera.near - wantNear) > 0.25) {
      this.camera.near = wantNear; this.camera.far = wantFar; this.camera.updateProjectionMatrix();
      this.ocean.mat.uniforms.uRange.value = Math.max(Q.viewDistance, wantFar * 0.92);
    }
    // 夜间/黄昏载具前照灯光锥（照亮前方道路、人行道与建筑立面）
    if (cur && this.weather.night > 0.15 && cur.kind !== "bicycle") {
      const fx = Math.sin(cur.yaw), fz = Math.cos(cur.yaw);
      const frontOff = cur.mode === "car" ? 2.1 : 0.85;
      env.uHeadPos.value.set(cur.pos.x + fx * frontOff, cur.pos.y + (cur.mode === "car" ? 0.92 : 0.98), cur.pos.z + fz * frontOff);
      env.uHeadDir.value.set(fx, -0.14, fz).normalize();
      env.uHeadOn.value = Math.min(1, this.weather.night * (cur.mode === "car" ? 1.15 : 0.82));
    } else {
      env.uHeadOn.value = 0;
    }
    this.ocean.update(cp); this.sky.update(this.camera); this.rain.update(simDt, this.camera, this.weather.cur.rain);
    this.vehicles.updateVfx(simDt);
    // 速度与氮气动态 FOV 拉伸（58° -> 69°），显著增强竞速沉浸感
    const targetFov = cur && !dc ? 58 + Math.min(6, Math.max(0, (Math.abs(cur.speed) - 18) / 40) * 6) + this.vehicles.boostFactor * 5.2 : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.08 && simDt > 0) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, simDt * 6.5);
      this.camera.updateProjectionMatrix();
    }
    const viewFrustum = this.terrain.update(this.camera);
    this.chunks.update(cp, p.pos.x, p.pos.z, viewFrustum);
    this.sys.crowd?.prepareView(viewFrustum);
    this.sys.traffic?.prepareView(viewFrustum);
    (this.scene.fog as THREE.FogExp2).color.copy(env.uFogColor.value); (this.scene.fog as THREE.FogExp2).density = env.uFogDensity.value + 0.00022 * (1 - this.weather.night);
    this.renderer.toneMappingExposure = this.weather.exposure;
    this.scene.environmentIntensity = 0.34 + (1 - this.weather.night) * 0.88 * (1 - this.weather.cur.overcast * 0.38);
    this.skyEnv?.update(this.scene, simDt, env.uSunDir.value, env.uSunColor.value, env.uAmbSky.value, env.uFogColor.value, this.weather.night, this.weather.cur.overcast);
    updateNightMaterials(this.weather.night);
    if (this.composer) {
      if (this.bloomPass) {
        const duskBoost = Math.max(this.weather.night, this.weather.cur.fire * 0.75);
        this.bloomPass.strength = 0.11 + duskBoost * 0.18;
        this.bloomPass.threshold = 1.16 - duskBoost * 0.14;
      }
      if (this.gtaoPass) {
        // Focus on the camera target, with a deep field for first-person travel and driving.
        let focus = 0;
        if (dc) focus = subjectDistance;
        else if (!cam && !p.firstPerson && !cur) focus = cp.distanceTo(this.camTargetTmp);
        this.gtaoPass.syncCamera(this.camera, focus);
      }
      if (this.gradingPass) {
        const gu = this.gradingPass.material.uniforms;
        gu.uExposure.value = this.weather.exposure;
        gu.uNight.value = this.weather.night;
        gu.uWarmth.value = Math.max(this.weather.cur.fire * 0.9, Math.max(0, 1 - Math.abs(this.weather.sunEl - 6) / 14) * (1 - this.weather.cur.overcast));
        gu.uOvercast.value = this.weather.cur.overcast;
        gu.uBoost.value = this.vehicles.boostFactor;
      }
      this.composer.readBuffer = this.composer.renderTarget2;
      this.composer.writeBuffer = this.composer.renderTarget1;
      this.composer.render();
    } else {
      const callsBefore = this.renderer.info.render.calls;
      const trisBefore = this.renderer.info.render.triangles;
      this.renderer.render(this.scene, this.camera);
      this.sceneCalls = this.renderer.info.render.calls - callsBefore;
      this.sceneTris = this.renderer.info.render.triangles - trisBefore;
    }
    this.input.endFrame();
    // 统计与 HUD
    if (this.fpsT === 0) this.fpsT = now;
    this.frames++;
    if (now - this.fpsT > 500) {
      this.perf.fps = Math.round(this.frames * 1000 / (now - this.fpsT));
      this.frames = 0;
      this.fpsT = now;
      this.perf.calls = this.sceneCalls;
      this.perf.tris = this.sceneTris;
    }
    this.perf.ms = elapsed;
    if (now - this.hudT > 200) { this.hudT = now; this.pushHud(); store.prune(); }
    if (fixedStep === undefined && now - this.saveT > 60000) { this.saveT = now; if (!this.paused) this.save(true); }
  }

  private pushHud() {
    const w = this.weather, p = this.player.pos, v = this.vehicles.current, t = w.times, d = this.world.districtAt(p.x, p.z);
    const hit = this.world.nearestRoad(p.x, p.z, null, 25), ll = this.world.toLonLat(p.x, p.z);
    if (d !== this.lastDistrict && this.started) { if (d && this.lastDistrict !== "") store.toast(`进入 ${DISTRICT_NAMES[d]}`, "info", 3); this.lastDistrict = d; this.sys.audio?.district?.(d); }
    const wx = w.ferrySuspended ? "typhoon" : w.cur.rain > 0.8 ? "rain" : "";
    if (wx !== this.wxWarned && this.started) { this.wxWarned = wx; if (wx === "typhoon") store.toast("恶劣天气预警：风力超过轮渡适航标准，轮渡停航，部分户外配送暂停。", "bad", 8); else if (wx === "rain") store.toast("暴雨预警：道路湿滑、能见度下降，请减速慢行。", "warn", 6); }
    store.set({
      hud: { date: w.date, time: fmtTime(w.hour), weather: w.preset.name, scene: w.describe(), temp: w.temperature, humidity: w.humidity, wind: Math.round(w.cur.wind * 10) / 10, tide: Math.round(w.tide * 100) / 100, sunrise: fmtTime(t.sunrise), sunset: fmtTime(t.sunset), season: SEASONS[w.season].name,
        money: this.money, district: DISTRICT_NAMES[d] ?? "", road: hit ? this.world.wayLabel(hit.way) : "", vehicle: this.sys.fly?.label() ?? this.sys.director?.vehicleLabel?.() ?? (this.vehicles.parachuteActive ? "高空跳伞" : v ? v.spec.name : this.player.swimming ? "游泳" : "步行"), speed: Math.round((this.sys.fly?.active ? this.sys.fly.speed : v ? Math.abs(v.speed) : this.player.moving) * 3.6), battery: v && v.kind === "ebike" ? Math.round(v.battery * 100) : null, rental: this.sys.sharing?.status() ?? null, music: this.sys.music?.title() ?? null, mode: this.travelMode(), fps: this.perf.fps, lonlat: `${ll[1].toFixed(4)}°N ${ll[0].toFixed(4)}°E`, view: this.player.firstPerson ? "第一人称" : "第三人称", autopilot: this.autopilot,
        gtaMode: !!this.sys.gta?.gtaMode, wanted: this.sys.gta?.wanted ?? 0, wantedBlink: (this.sys.gta?.wanted ?? 0) > 0 && Math.floor(performance.now() / 320) % 2 === 0, evading: !!this.sys.gta?.evading, evadeSec: Math.max(0, Math.ceil(this.sys.gta?.evadeT ?? 0)), nearestPolice: this.sys.gta?.nearestPoliceDist ?? 999, drift: !!v?.drifting, driftScore: v ? Math.round(v.driftScore) : 0, driftMult: v ? v.driftMult : 1, nitro: v && (v.mode === "car" || v.isSea) && !v.isAir ? Math.round(v.nitro * 100) : null, boosting: !!v?.boosting, airborne: !!v?.airborne, airDist: v ? Math.round(v.airDist) : 0, parachute: this.vehicles.parachuteActive, altitude: (v?.isAir || this.vehicles.parachuteActive || this.sys.fly?.active) ? Math.max(0, Math.round(p.y)) : null },
      nav: this.nav.info,
    });
  }

  // ---------- 调试/自动化接口
  teleport(x: number, z: number) { if (this.vehicles.current) { this.vehicles.current.speed = 0; this.vehicles.current.pos.set(x, this.groundAt(x, z, 1e4), z); this.vehicles.sync(this.vehicles.current); } this.player.teleport(x, z); }
  snapshot() { const p = this.player.pos; const mem = this.renderer.info.memory; return { x: p.x, y: p.y, z: p.z, district: this.world.districtAt(p.x, p.z), hour: this.weather.hour, date: this.weather.date, preset: this.weather.presetId, money: this.money, mode: this.travelMode(), vehicle: this.vehicles.current?.kind ?? null, speed: this.vehicles.current?.speed ?? this.player.moving, nav: this.nav.info, stats: { ...this.stats }, gta: { mode: !!this.sys.gta?.gtaMode, wanted: this.sys.gta?.wanted ?? 0, interiors: this.sys.gta?.interiors?.length ?? 0, mission: this.sys.gta?.mission?.id ?? null, stuntsDone: this.sys.gta?.stuntsDone ?? 0, stuntsTotal: this.sys.gta?.stuntRamps?.length ?? 0, trapsDone: this.sys.gta?.trapsDone ?? 0, trapsTotal: this.sys.gta?.speedTraps?.length ?? 0 }, perf: { ...this.perf, chunks: { ...this.chunks.stats }, memory: { geometries: mem.geometries, textures: mem.textures }, assets: assetStats() }, sunAz: this.weather.sunAz, sunEl: this.weather.sunEl, locked: this.player.locked }; }
  presets() { return PRESETS; }
  // 出租车（模拟计价）：传送到目的地附近道路并推进时间
  taxiQuote(x: number, z: number) { const p = this.player.pos, km = (Math.hypot(x - p.x, z - p.z) * 1.35) / 1000; return { km, fare: Math.round(12 + 2.6 * km), min: Math.round(3 + (km / 42) * 60) }; }
  taxiTo(x: number, z: number, name: string): string {
    if (this.taxiBusy || this.player.locked || this.sys.director?.ride) return "当前无法乘车。"; if (this.weather.outdoorSuspended) return "台风天气：出租车暂停服务。";
    const q = this.taxiQuote(x, z); if (this.money < q.fare) return `现金不足（需 ¥${q.fare}）。`; if (this.world.districtAt(x, z) === "gulangyu") return "鼓浪屿禁止机动车，请乘轮渡前往。"; if (this.world.districtAt(this.player.pos.x, this.player.pos.z) === "gulangyu") return "鼓浪屿没有出租车，请先乘轮渡离岛。";
    const hit = this.world.nearestRoad(x, z, "car", 600) ?? this.world.nearestRoad(x, z, "foot", 600); if (!hit) return "目的地附近没有可停靠的道路。";
    this.taxiBusy = true;
    this.player.locked = true;
    store.set({ panel: null });
    cut(() => {
      try {
        if (this.sys.fly?.active) this.sys.fly.forceExit();
        if (this.sys.gta?.mission) this.sys.gta.stopMission(true);
        if (this.vehicles.current) this.vehicles.exit(true);
        if (this.sys.metro?.state && this.sys.metro.state !== "none") this.sys.metro.exitToSurface();
        this.addMoney(-q.fare, `出租车 → ${name}`);
        this.weather.hour += q.min / 60;
        this.player.teleport(hit.x, hit.z);
        store.toast(`乘出租车抵达 ${name} 附近：约 ${q.km.toFixed(1)} km，${q.min} 分钟（模拟计价）。`, "good", 6);
      } finally {
        this.player.locked = false;
        this.taxiBusy = false;
      }
    }, 340);
    return "ok";
  }
}
