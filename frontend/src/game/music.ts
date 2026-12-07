// 背景音乐：① 程序化合成的原创曲目（WebAudio 步进音序器实时生成，不含任何外部或受版权保护的音频素材）；
// ② 读取玩家本机的音乐文件 / 文件夹作为本地歌单（文件只在本机浏览器内播放，可选缓存到 IndexedDB）。
import type { Game } from "./Game";
import { CONFIG } from "./config";
import { env } from "./env";
import { store } from "./store";
import { idbGet, idbSet } from "../world/pack";

type Inst = "pluck" | "piano" | "epiano" | "bell";
export interface TrackDef {
  id: string; name: string; en: string; mood: string; when: string; bpm: number; swing: number; key: number; scale: number[]; chords: number[][]; reverb: number;
  pad?: { vol: number; cutoff: number }; keys?: { steps: number[]; vol: number; kind: Inst };
  bass?: { steps: (number | null)[]; vol: number; wave: OscillatorType }; arp?: { steps: (number | null)[]; vol: number; kind: Inst; oct: number };
  lead?: { mask: number[]; density: number; vol: number; kind: Inst; oct: number }; drums?: { kick: number[]; snare: number[]; hat: number[]; vol: number }; vinyl?: number;
}
const _ = null, PENTA = [0, 2, 4, 7, 9];
// 和弦以 MIDI 音高书写（首音为根音）；全部为本项目原创的常见和声进行与生成式旋律
export const TRACKS: TrackDef[] = [
  { id: "coast", name: "环岛路日光", en: "Coastal Drive", mood: "轻快的海岸公路", when: "白天晴朗", bpm: 98, swing: 0.1, key: 60, scale: PENTA, reverb: 0.22,
    chords: [[48, 52, 55, 59], [45, 48, 52, 55], [41, 45, 48, 52], [43, 47, 50, 52]], pad: { vol: 0.035, cutoff: 1500 },
    arp: { steps: [0, _, 1, _, 2, _, 3, _, 2, _, 1, _, 2, _, 3, _], vol: 0.07, kind: "pluck", oct: 12 }, bass: { steps: [0, _, _, _, _, _, 0, _, 7, _, _, _, _, _, 0, _], vol: 0.2, wave: "triangle" },
    lead: { mask: [0, 3, 6, 8, 11, 14], density: 0.5, vol: 0.075, kind: "bell", oct: 12 }, drums: { kick: [0, 7, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], vol: 0.5 } },
  { id: "golden", name: "黄金时刻", en: "Golden Hour Lo-fi", mood: "慵懒的日落 lo-fi", when: "日出 / 日落前后", bpm: 76, swing: 0.3, key: 60, scale: PENTA, reverb: 0.3, vinyl: 0.012,
    chords: [[50, 53, 57, 60, 64], [43, 53, 59, 64], [48, 52, 55, 59, 62], [45, 49, 55, 60, 65]], keys: { steps: [0, 7, 10], vol: 0.085, kind: "epiano" },
    bass: { steps: [0, _, _, _, _, _, _, 0, _, _, 7, _, _, _, _, _], vol: 0.24, wave: "sine" }, lead: { mask: [2, 6, 9, 13], density: 0.4, vol: 0.07, kind: "bell", oct: 12 },
    drums: { kick: [0, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14, 15], vol: 0.42 } },
  { id: "night", name: "鹭岛夜色", en: "Night City", mood: "霓虹夜行的合成器", when: "夜晚", bpm: 106, swing: 0, key: 57, scale: [0, 3, 5, 7, 10], reverb: 0.28,
    chords: [[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [48, 52, 55, 60, 64], [43, 50, 55, 59, 62]], pad: { vol: 0.045, cutoff: 1100 },
    bass: { steps: [0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 12, _], vol: 0.13, wave: "sawtooth" }, arp: { steps: [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 4, 3, 2, 1], vol: 0.04, kind: "pluck", oct: 12 },
    lead: { mask: [0, 4, 6, 10, 12], density: 0.35, vol: 0.06, kind: "bell", oct: 12 }, drums: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], vol: 0.5 } },
  { id: "piano", name: "琴岛漫步", en: "Piano Island", mood: "鼓浪屿的钢琴独奏", when: "鼓浪屿", bpm: 66, swing: 0.06, key: 60, scale: PENTA, reverb: 0.42,
    chords: [[48, 55, 60, 64], [47, 55, 59, 62], [45, 52, 57, 60], [41, 48, 53, 57], [40, 48, 55, 60], [38, 45, 50, 53], [43, 50, 55, 60], [43, 50, 55, 59]],
    arp: { steps: [0, _, 1, _, 2, _, 3, _, 2, _, 1, _, 2, _, 1, _], vol: 0.11, kind: "piano", oct: 0 }, lead: { mask: [0, 4, 6, 8, 12, 14], density: 0.6, vol: 0.14, kind: "piano", oct: 12 } },
  { id: "rain", name: "雨天窗边", en: "Rainy Window", mood: "安静的氛围长音", when: "阴雨 / 台风", bpm: 58, swing: 0, key: 60, scale: PENTA, reverb: 0.5,
    chords: [[41, 48, 52, 57, 60], [41, 48, 52, 57, 60], [40, 47, 50, 55, 59], [40, 47, 50, 55, 59], [38, 45, 48, 52, 57], [38, 45, 48, 52, 57], [36, 43, 47, 52, 55], [36, 43, 47, 52, 55]],
    pad: { vol: 0.07, cutoff: 850 }, bass: { steps: [0, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _], vol: 0.2, wave: "sine" }, lead: { mask: [0, 6, 10], density: 0.4, vol: 0.085, kind: "bell", oct: 12 } },
  { id: "chase", name: "警笛追逐", en: "Hot Pursuit", mood: "紧张急促的通缉追击电子配乐", when: "被警方通缉追击时", bpm: 136, swing: 0, key: 52, scale: [0, 1, 3, 5, 7, 8, 10], reverb: 0.16,
    chords: [[40, 47, 52, 55], [40, 47, 53, 55], [38, 45, 50, 53], [43, 47, 52, 56]],
    pad: { vol: 0.055, cutoff: 1400 },
    bass: { steps: [0, 0, _, 0, 0, _, 0, 7, 0, 0, _, 0, 3, _, 5, 7], vol: 0.24, wave: "sawtooth" },
    arp: { steps: [0, 2, 1, 3, 0, 2, 3, 4, 0, 2, 1, 3, 2, 1, 3, 2], vol: 0.068, kind: "pluck", oct: 12 },
    lead: { mask: [0, 3, 6, 8, 10, 12, 14], density: 0.68, vol: 0.085, kind: "pluck", oct: 12 },
    drums: { kick: [0, 4, 8, 10, 12, 14], snare: [4, 12], hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], vol: 0.72 } },
];
export type MusicMode = "auto" | "manual" | "local" | "off";
export interface LocalTrack { name: string; size: number; file: Blob; url?: string }
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12), AHEAD = 1.4, DB = "xialifornia-music";
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba|webm)$/i;

export class Music {
  name = "music"; mode: MusicMode = "auto"; volume = CONFIG.music.defaultVolume; trackId = "coast"; playing = true; shuffle = false; cacheLocal = true;
  ctx: AudioContext | null = null; local: LocalTrack[] = []; localIdx = -1; el = document.createElement("audio"); scheduled = 0; analyser: AnalyserNode | null = null;
  private master!: GainNode; private conv!: ConvolverNode; private noise!: AudioBuffer; private sess: { mel: GainNode; dr: GainNode; send: GainNode } | null = null;
  private routed = false; private restoring = true; private step = 0; private nextT = 0; private li = 5; private autoT = 0; private want = ""; private seed = 1; private spectrum = new Uint8Array(32);
  private chasePrevTrack: string | null = null;
  private lastWantedActive = false;
  private localErrCount = 0;

  constructor(private g: Game) {
    try { const s = JSON.parse(localStorage.getItem("xl-music") || "{}"); if (["auto", "manual", "local", "off"].includes(s.mode)) this.mode = s.mode; if (typeof s.vol === "number") this.volume = s.vol; if (TRACKS.some((t) => t.id === s.track)) this.trackId = s.track; this.shuffle = !!s.shuffle; this.cacheLocal = s.cache !== false; } catch { /* 使用默认值 */ }
    const unlock = () => this.unlock(); window.addEventListener("pointerdown", unlock); window.addEventListener("keydown", unlock);
    this.el.preload = "auto";
    this.el.addEventListener("playing", () => { this.localErrCount = 0; });
    this.el.addEventListener("ended", () => this.next(true));
    this.el.addEventListener("error", () => {
      if (this.mode === "local" && this.el.src) {
        this.localErrCount++;
        store.toast(`无法播放「${this.local[this.localIdx]?.name ?? "本地文件"}」（浏览器不支持该格式），已跳过。`, "warn");
        if (this.localErrCount >= Math.max(1, this.local.length)) {
          this.localErrCount = 0;
          this.playing = false;
          store.toast("本地歌单均无法解码，已暂停播放。", "bad", 4);
          store.bump();
          return;
        }
        this.next(true);
      }
    });
    // 启动时世界数据也在读 IndexedDB，歌单可能晚几秒才恢复；恢复前不改写播放模式
    idbGet<{ name: string; file: Blob }[]>(DB, "local").then((l) => {
      this.restoring = false; if (l?.length && !this.local.length) this.local = l.filter((x) => x?.file instanceof Blob).map((x) => ({ name: x.name, size: x.file.size, file: x.file }));
      if (this.mode === "local" && this.ctx) { if (this.local.length) { if (this.localIdx < 0) this.playLocal(0); } else this.mode = "auto"; }
      store.bump();
    });
    setInterval(() => this.tick(), 110);
  }
  private persist() { localStorage.setItem("xl-music", JSON.stringify({ mode: this.mode, vol: this.volume, track: this.trackId, shuffle: this.shuffle, cache: this.cacheLocal })); store.bump(); }
  get track() { return TRACKS.find((t) => t.id === this.trackId) ?? TRACKS[0]; }

  // 浏览器要求用户手势后才能发声：首次点击 / 按键时创建音频上下文
  private unlock() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return; }
    try {
      const c = (this.ctx = new AudioContext()); this.master = c.createGain(); this.master.gain.value = this.volume;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; this.analyser = c.createAnalyser(); this.analyser.fftSize = 64;
      this.master.connect(comp).connect(this.analyser); this.analyser.connect(c.destination);
      const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2; }
      this.conv = c.createConvolver(); this.conv.buffer = ir; this.conv.connect(this.master);
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const n = this.noise.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
      try { c.createMediaElementSource(this.el).connect(this.master); this.routed = true; this.el.volume = 1; } catch { this.routed = false; }
      if (this.mode === "local" && this.local.length) this.playLocal(Math.max(0, this.localIdx)); else if (this.mode === "local" && !this.restoring) this.mode = "auto";
    } catch { this.ctx = null; }
  }

  // ---------- 控制
  setMode(m: MusicMode) {
    if (m === "local" && !this.local.length) { store.toast("本地歌单为空：请先在音乐面板添加本机的音乐文件或文件夹。", "warn"); return; }
    this.mode = m; this.playing = m !== "off"; this.stopSession(); this.el.pause();
    if (m === "local") this.playLocal(this.localIdx >= 0 ? this.localIdx : 0); if (m === "auto") { this.want = ""; this.autoT = 0; }
    this.persist();
  }
  setVolume(v: number) { this.volume = v; this.el.volume = this.routed ? 1 : Math.min(1, v); if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); this.persist(); }
  toggle() {
    if (this.mode === "off") { this.setMode("auto"); store.toast(`背景音乐：开（${this.title()}）`, "info", 3); return; }
    this.playing = !this.playing;
    if (this.mode === "local") { if (this.playing) this.el.play().catch(() => {}); else this.el.pause(); } else if (!this.playing) this.stopSession();
    store.toast(this.playing ? `继续播放 ${this.title()}` : "背景音乐已暂停（K 继续）", "info", 2.5); store.bump();
  }
  play(id: string) { this.mode = "manual"; this.playing = true; this.el.pause(); this.trackId = id; this.stopSession(); this.persist(); }
  next(auto = false, dir = 1) {
    if (this.mode === "off") return;
    if (this.mode === "local") { const n = this.local.length; if (!n) return; this.playLocal(this.shuffle && n > 1 ? (this.localIdx + 1 + Math.floor(Math.random() * (n - 1))) % n : (this.localIdx + dir + n) % n); }
    else { const i = TRACKS.findIndex((t) => t.id === this.trackId); this.play(TRACKS[(i + dir + TRACKS.length) % TRACKS.length].id); }
    if (!auto) store.toast(`${this.title()}${this.mode === "manual" ? "（手动选曲）" : ""}`, "info", 3);
  }
  prev() { this.next(false, -1); }
  title(): string | null {
    if (this.mode === "off") return null;
    const t = this.mode === "local" ? this.local[this.localIdx]?.name ?? "本地歌单" : this.track.name;
    return `♪ ${t}${this.playing ? "" : "（暂停）"}`;
  }
  info() { const loc = this.mode === "local"; return { mode: this.mode, playing: this.playing, title: this.title(), track: this.track, pos: loc ? this.el.currentTime || 0 : 0, dur: loc && isFinite(this.el.duration) ? this.el.duration : 0, running: this.ctx?.state === "running" }; }
  levels(): Uint8Array { if (this.analyser) this.analyser.getByteFrequencyData(this.spectrum); return this.spectrum; }

  // ---------- 本地音乐
  addFiles(files: FileList | File[]): number {
    const list = Array.from(files).filter((f) => f.type.startsWith("audio/") || AUDIO_EXT.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, "zh"));
    let added = 0; for (const f of list) { const name = f.name.replace(/\.[^.]+$/, ""); if (this.local.some((x) => x.name === name && x.size === f.size)) continue; this.local.push({ name, size: f.size, file: f }); added++; }
    if (!added) { store.toast(list.length ? "这些文件已经在歌单里了。" : "没有找到可播放的音频文件（支持 mp3 / m4a / ogg / wav / flac 等浏览器可解码的格式）。", "warn"); return 0; }
    this.saveLocal(); store.toast(`已添加 ${added} 首本地音乐，歌单共 ${this.local.length} 首。`, "good");
    if (this.mode !== "local") { this.localIdx = this.local.length - added; this.setMode("local"); } else store.bump();
    return added;
  }
  private saveLocal() {
    const total = this.local.reduce((s, x) => s + x.size, 0);
    if (this.cacheLocal && total <= CONFIG.music.cacheMaxMB * 1048576) idbSet(DB, "local", this.local.map((x) => ({ name: x.name, file: x.file })));
    else { idbSet(DB, "local", []); if (this.cacheLocal && this.local.length) store.toast(`歌单超过 ${CONFIG.music.cacheMaxMB} MB，本次不写入浏览器缓存（刷新后需重新添加）。`, "info"); }
  }
  setCache(on: boolean) { this.cacheLocal = on; this.saveLocal(); this.persist(); }
  removeLocal(i: number) {
    const x = this.local[i]; if (!x) return; if (x.url) URL.revokeObjectURL(x.url); this.local.splice(i, 1); this.saveLocal();
    if (this.mode === "local") { if (!this.local.length) { this.el.pause(); this.el.removeAttribute("src"); this.localIdx = -1; this.setMode("auto"); return; } if (i === this.localIdx) this.playLocal(i % this.local.length); else if (i < this.localIdx) this.localIdx--; }
    store.bump();
  }
  clearLocal() { for (const x of this.local) if (x.url) URL.revokeObjectURL(x.url); this.local = []; this.localIdx = -1; this.el.pause(); this.el.removeAttribute("src"); idbSet(DB, "local", []); if (this.mode === "local") this.setMode("auto"); else store.bump(); }
  playLocal(i: number) {
    const x = this.local[i]; if (!x) return; this.mode = "local"; this.playing = true; this.localIdx = i; this.stopSession();
    x.url ??= URL.createObjectURL(x.file); this.el.src = x.url; this.el.volume = this.routed ? 1 : Math.min(1, this.volume); this.el.play().catch(() => { /* 等待用户手势 */ }); this.persist();
  }
  seek(f: number) { if (this.mode === "local" && isFinite(this.el.duration)) this.el.currentTime = f * this.el.duration; }

  // ---------- 自动选曲：按所在区域、天气与太阳高度选择曲目
  pickAuto(): string {
    const g = this.g, w = g.weather, p = g.player?.pos;
    if ((g.sys.gta?.wanted ?? 0) > 0) return "chase";
    if (p && g.started && g.world.districtAt(p.x, p.z) === "gulangyu") return "piano";
    if (w.cur.rain > 0.25 || w.cur.cover > 0.88) return "rain";
    if (env.uNight.value > 0.55 || w.sunEl < -6) return "night";
    if (w.sunEl < 14) return "golden";
    return "coast";
  }

  // ---------- 音序器
  private stopSession() { const s = this.sess, c = this.ctx; this.sess = null; if (!s || !c) return; const t = c.currentTime; for (const n of [s.mel, s.dr]) { n.gain.cancelScheduledValues(t); n.gain.setTargetAtTime(0, t, 0.18); } setTimeout(() => { s.mel.disconnect(); s.dr.disconnect(); s.send.disconnect(); }, 2600); }
  private startSession() {
    const c = this.ctx!, T = this.track, mel = c.createGain(), dr = c.createGain(), send = c.createGain(), t = c.currentTime;
    for (const n of [mel, dr]) { n.gain.setValueAtTime(0, t); n.gain.linearRampToValueAtTime(1, t + 0.8); n.connect(this.master); }
    send.gain.value = T.reverb; mel.connect(send).connect(this.conv);
    this.sess = { mel, dr, send }; this.step = 0; this.nextT = t + 0.12; this.li = 5; store.bump();
  }
  private rnd() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  private tick() {
    this.syncWanted();
    const c = this.ctx; if (!c || c.state !== "running") return;
    if (this.mode === "auto") { this.autoT -= 0.11; if (this.autoT <= 0) { this.autoT = CONFIG.music.autoSwitchSec; const w = this.pickAuto(); if (w !== this.trackId && w === this.want) { this.trackId = w; this.stopSession(); } this.want = w; } }
    if (!this.playing || this.mode === "off" || this.mode === "local") return;
    if (!this.sess) this.startSession();
    const T = this.track;
    const wanted = this.g.sys.gta?.wanted ?? 0;
    const effBpm = T.id === "chase" && wanted > 0 ? 132 + wanted * 4 : T.bpm;
    const s16 = 60 / effBpm / 4; if (this.nextT < c.currentTime) this.nextT = c.currentTime + 0.05;
    while (this.nextT < c.currentTime + AHEAD) { this.playStep(T, this.step, this.nextT + (this.step % 2 ? T.swing * s16 : 0), s16); this.step++; this.nextT += s16; }
  }
  // 通缉状态变更时由 GTA 系统实时同步调用，毫秒级切入/切出紧张追逐配乐
  syncWanted() {
    const wantedActive = (this.g.sys.gta?.wanted ?? 0) > 0;
    if (wantedActive === this.lastWantedActive) return;
    this.lastWantedActive = wantedActive;
    if (this.mode !== "off" && this.mode !== "local" && this.playing) {
      if (wantedActive && this.trackId !== "chase") {
        this.chasePrevTrack = this.trackId;
        this.trackId = "chase";
        this.stopSession();
        store.bump();
      } else if (!wantedActive && this.trackId === "chase" && this.chasePrevTrack) {
        this.trackId = this.mode === "auto" ? this.pickAuto() : this.chasePrevTrack;
        this.chasePrevTrack = null;
        this.stopSession();
        store.bump();
      }
    }
  }
  private playStep(T: TrackDef, n: number, t: number, s16: number) {
    const bar = Math.floor(n / 16), s = n % 16, ch = T.chords[bar % T.chords.length], S = this.sess!; this.scheduled++;
    if (s === 0) this.seed = (bar % 8) * 7919 + T.bpm * 31 + (Math.floor(bar / 8) % 4 === 3 ? 17 : 0) + 1;
    if (s === 0 && bar % 8 === 0) this.li = 5;
    // 追逐曲专属：低频心跳重击 + 周期性紧张合成警报扫频（随通缉星级增强紧迫感）
    if (T.id === "chase") {
      const wanted = Math.max(1, this.g.sys.gta?.wanted ?? 2);
      if (s === 0 && bar % 2 === 0) this.chaseSirenPulse(t, s16 * 16, 0.032 + wanted * 0.008, S.mel);
      if (s % 4 === 0) this.kick(t, 0.45 + wanted * 0.05, S.dr);
    }
    if (T.pad && s === 0) for (let i = 1; i < ch.length; i++) this.pad(t, ch[i] + 12, s16 * 16, T.pad.vol, T.pad.cutoff, S.mel);
    if (T.keys && T.keys.steps.includes(s)) for (let i = 1; i < ch.length; i++) this.note(T.keys.kind, t + i * 0.014, ch[i] + 12, s16 * 5, T.keys.vol * (s ? 0.75 : 1), S.mel);
    if (T.bass) { const o = T.bass.steps[s]; if (o !== null) this.bass(t, ch[0] + (ch[0] > 45 ? -12 : 0) + o, s16 * (T.bass.wave === "sawtooth" ? 1.7 : 5), T.bass.vol, T.bass.wave, S.dr); }
    if (T.arp) { const o = T.arp.steps[s]; if (o !== null) this.note(T.arp.kind, t, ch[o % ch.length] + T.arp.oct + (o >= ch.length ? 12 : 0), s16 * 3, T.arp.vol * (s % 4 ? 0.8 : 1), S.mel); }
    if (T.lead && T.lead.mask.includes(s) && this.rnd() < T.lead.density) {
      this.li = Math.max(0, Math.min(10, this.li + [-2, -1, -1, 0, 1, 1, 2][Math.floor(this.rnd() * 7)]));
      const scLen = T.scale.length;
      let m = T.key + T.lead.oct + T.scale[this.li % scLen] + 12 * Math.floor(this.li / scLen);
      if (s === 0) { let best = m, bd = 99; for (const cn of ch) for (let o = -24; o <= 36; o += 12) { const d = Math.abs(cn + o - m); if (d < bd) { bd = d; best = cn + o; } } m = best; }
      this.note(T.lead.kind, t, m, s16 * (2 + Math.floor(this.rnd() * 4)), T.lead.vol * (0.8 + this.rnd() * 0.3), S.mel);
    }
    if (T.drums) { const D = T.drums; if (D.kick.includes(s)) this.kick(t, D.vol, S.dr); if (D.snare.includes(s)) this.hit(t, D.vol * 0.3, 1900, 0.16, "bandpass", S.dr); if (D.hat.includes(s)) this.hit(t, D.vol * (s % 4 === 2 ? 0.12 : 0.07), 7500, 0.04, "highpass", S.dr); }
    if (T.vinyl && s % 2 === 0 && this.rnd() < 0.5) this.hit(t + this.rnd() * s16, T.vinyl * (0.5 + this.rnd()), 4200, 0.012, "bandpass", S.dr);
  }
  private env(t: number, vol: number, attack: number, decay: number, dst: AudioNode): GainNode { const g = this.ctx!.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); g.connect(dst); return g; }
  private osc(type: OscillatorType, f: number, t: number, len: number, dst: AudioNode, gain = 1, detune = 0) { const c = this.ctx!, o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; if (gain === 1) o.connect(dst); else { const g = c.createGain(); g.gain.value = gain; o.connect(g).connect(dst); } o.start(t); o.stop(t + len); }
  private note(kind: Inst, t: number, midi: number, dur: number, vol: number, dst: AudioNode) {
    const c = this.ctx!, f = hz(midi), bright = Math.max(0.35, 1 - (midi - 60) / 48);
    if (kind === "pluck") { const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(3800, t); lp.frequency.exponentialRampToValueAtTime(700, t + 0.25); const e = this.env(t, vol, 0.004, Math.max(0.28, dur * 1.3), dst); lp.connect(e); this.osc("triangle", f, t, dur * 1.3 + 0.4, lp); this.osc("sawtooth", f, t, dur * 1.3 + 0.4, lp, 0.22, 6); }
    else if (kind === "piano") { const len = 2.6 * bright + 0.6, lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600 + f * 2; const e = this.env(t, vol, 0.006, len, dst); lp.connect(e); this.osc("triangle", f, t, len + 0.1, lp); this.osc("sine", f * 2, t, len + 0.1, lp, 0.32, 3); this.osc("sine", f * 3, t, len * 0.5, lp, 0.1, -4); }
    else if (kind === "epiano") { const len = 1.7 * bright + 0.5, e = this.env(t, vol, 0.008, len, dst); this.osc("sine", f, t, len + 0.1, e); this.osc("sine", f * 2, t, len + 0.1, e, 0.22); const tine = this.env(t, vol * 0.35, 0.002, 0.18, dst); this.osc("sine", f * 4, t, 0.3, tine); }
    else { const len = 2.2 * bright + 0.5, e = this.env(t, vol, 0.004, len, dst); this.osc("sine", f, t, len + 0.1, e); const p = this.env(t, vol * 0.3, 0.002, len * 0.3, dst); this.osc("sine", f * 2.76, t, len * 0.3 + 0.1, p); }
  }
  private pad(t: number, midi: number, dur: number, vol: number, cutoff: number, dst: AudioNode) {
    const c = this.ctx!, lp = c.createBiquadFilter(), g = c.createGain(), f = hz(midi); lp.type = "lowpass"; lp.frequency.value = cutoff; lp.Q.value = 0.4;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.3); g.gain.setValueAtTime(vol, t + dur * 0.85); g.gain.linearRampToValueAtTime(0, t + dur + 1.1); lp.connect(g).connect(dst);
    this.osc("sawtooth", f, t, dur + 1.2, lp, 1, -8); this.osc("sawtooth", f, t, dur + 1.2, lp, 1, 8); this.osc("triangle", f / 2, t, dur + 1.2, lp, 0.6);
  }
  private bass(t: number, midi: number, dur: number, vol: number, wave: OscillatorType, dst: AudioNode) {
    const c = this.ctx!, lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(wave === "sawtooth" ? 900 : 420, t); if (wave === "sawtooth") lp.frequency.exponentialRampToValueAtTime(260, t + dur);
    const e = this.env(t, vol, 0.01, Math.max(0.15, dur), dst); lp.connect(e); this.osc(wave, hz(midi), t, dur + 0.2, lp); if (wave !== "sawtooth") this.osc("sine", hz(midi) * 2, t, dur + 0.2, lp, 0.15);
  }
  private kick(t: number, vol: number, dst: AudioNode) { const c = this.ctx!, o = c.createOscillator(), e = this.env(t, vol, 0.003, 0.26, dst); o.frequency.setValueAtTime(135, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.13); o.connect(e); o.start(t); o.stop(t + 0.32); }
  private hit(t: number, vol: number, freq: number, len: number, type: BiquadFilterType, dst: AudioNode) { const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = this.noise; s.loopStart = Math.random() * 0.8; f.type = type; f.frequency.value = freq; f.Q.value = 0.8; const e = this.env(t, vol, 0.002, len, dst); s.connect(f).connect(e); s.start(t, Math.random() * 0.8, len + 0.05); }
  private chaseSirenPulse(t: number, dur: number, vol: number, dst: AudioNode) {
    const c = this.ctx!, o = c.createOscillator(), bp = c.createBiquadFilter(), g = c.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(520, t);
    o.frequency.linearRampToValueAtTime(780, t + dur * 0.45);
    o.frequency.linearRampToValueAtTime(520, t + dur * 0.92);
    bp.type = "bandpass"; bp.frequency.value = 680; bp.Q.value = 2.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.18);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(bp).connect(g).connect(dst);
    o.start(t); o.stop(t + dur + 0.05);
  }
}
