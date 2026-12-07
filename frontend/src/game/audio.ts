// 环境音（WebAudio 程序化合成，无外部音频素材）：海浪、风、雨、城市底噪、客舱引擎声、鼓浪屿钢琴氛围。
import type { Game } from "./Game";
import { env } from "./env";

export class Audio {
  name = "audio"; volume = (() => { const v = Number(localStorage.getItem("xl-volume") ?? 0.5); return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5; })(); ctx: AudioContext | null = null;
  private master!: GainNode; private gains: Record<string, GainNode> = {}; private dist = ""; private noteT = 2; private coast = 0; private coastT = 0; private step = 0;
  constructor(private g: Game) {
    const start = () => {
      if (!this.ctx) this.init();
      else if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", start, { passive: true });
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("keydown", start);
  }
  private init() {
    try {
      const c = (this.ctx = new AudioContext()), buf = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = buf.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.5 + b * 6; }
      this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(c.destination);
      const ch = (k: string, type: BiquadFilterType, f: number, q = 0.7) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.4; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gn = c.createGain(); gn.gain.value = 0; s.connect(fl).connect(gn).connect(this.master); s.start(); this.gains[k] = gn; };
      ch("sea", "lowpass", 620); ch("wind", "bandpass", 380, 0.5); ch("rain", "highpass", 2600); ch("city", "lowpass", 140); ch("cabin", "lowpass", 260);
    } catch { this.ctx = null; }
  }
  district(d: string) { this.dist = d; }
  setVolume(v: number) { this.volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5; localStorage.setItem("xl-volume", String(this.volume)); }
  private note(freq: number, vol: number) { const c = this.ctx!, o = c.createOscillator(), gn = c.createGain(), t = c.currentTime; o.type = "triangle"; o.frequency.value = freq; gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(vol, t + 0.015); gn.gain.exponentialRampToValueAtTime(0.0008, t + 2.4); o.connect(gn).connect(this.master); o.start(t); o.stop(t + 2.5); }
  update(dt: number) {
    const c = this.ctx, g = this.g; if (!c) return; const w = g.weather.cur, p = g.player.pos, ride = g.sys.director?.ride, indoor = !!g.player.floor && (g.player.floor.id !== "airport" || g.sys.airport?.indoor), k = indoor ? 0.2 : 1, t = c.currentTime;
    this.coastT -= dt; if (this.coastT <= 0) { this.coastT = 0.6; let n = 0; for (let a = 0; a < 8; a++) if (g.world.heightAt(p.x + Math.cos(a * 0.785) * 140, p.z + Math.sin(a * 0.785) * 140) < env.uSea.value - 0.3) n++; this.coast = n / 8; }
    const set = (key: string, v: number) => this.gains[key]?.gain.setTargetAtTime(v, t, 0.5), swell = 0.75 + 0.25 * Math.sin(performance.now() / 2300);
    this.master.gain.setTargetAtTime(g.paused || !g.started ? 0 : this.volume, t, 0.3);
    set("sea", Math.min(1, this.coast * 1.4) * (0.25 + w.wave * 0.25) * swell * k); set("wind", Math.min(1, w.wind / 26) * 0.5 * k); set("rain", w.rain * 0.35 * (indoor ? 0.35 : 1)); set("city", (this.dist && this.dist !== "gulangyu" ? 0.3 : 0.05) * (1 - env.uNight.value * 0.5) * k); set("cabin", ride && /航班|地铁|轮渡/.test(ride.label) ? 0.6 : 0);
    // 鼓浪屿：五声音阶的即兴钢琴氛围（程序化合成）
    if (this.dist === "gulangyu" && !indoor && !g.paused) { this.noteT -= dt; if (this.noteT <= 0) { const sc = [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3], i = (this.step = Math.max(0, Math.min(sc.length - 1, this.step + Math.round((Math.random() - 0.5) * 4)))); this.note(sc[i], 0.09); if (Math.random() < 0.35) this.note(sc[Math.max(0, i - 2)] / 2, 0.06); this.noteT = [0.45, 0.9, 0.9, 1.8][(Math.random() * 4) | 0]; } }
  }
}
