// 环境音与载具/特技音效（WebAudio 程序化合成，无外部音频素材）：海浪、风、雨、城市底噪、客舱、鼓浪屿钢琴、动态引擎/氮气/漂移胎噪、特技/测速提示音。
import type { Game } from "./Game";
import { env } from "./env";

export type SfxKind = "checkpoint" | "trap" | "stunt" | "mission_win" | "jump";

export class Audio {
  name = "audio"; volume = (() => { const v = Number(localStorage.getItem("xl-volume") ?? 0.5); return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5; })(); ctx: AudioContext | null = null;
  private master!: GainNode; private gains: Record<string, GainNode> = {}; private dist = ""; private noteT = 2; private coast = 0; private coastT = 0; private step = 0;
  private engOsc1: OscillatorNode | null = null;
  private engOsc2: OscillatorNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  private engGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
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
      const ch = (k: string, type: BiquadFilterType, f: number, q = 0.7) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.4; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gn = c.createGain(); gn.gain.value = 0; s.connect(fl).connect(gn).connect(this.master); s.start(); this.gains[k] = gn; return fl; };
      ch("sea", "lowpass", 620); ch("wind", "bandpass", 380, 0.5); ch("rain", "highpass", 2600); ch("city", "lowpass", 140); ch("cabin", "lowpass", 260);
      this.screechFilter = ch("screech", "bandpass", 1320, 6.5);
      this.nitroFilter = ch("nitro", "bandpass", 780, 1.4);
      const o1 = c.createOscillator(), o2 = c.createOscillator(), ef = c.createBiquadFilter(), eg = c.createGain();
      o1.type = "sawtooth"; o2.type = "triangle";
      o1.frequency.value = 55; o2.frequency.value = 27.5;
      ef.type = "lowpass"; ef.frequency.value = 220; ef.Q.value = 1.6;
      eg.gain.value = 0;
      o1.connect(ef); o2.connect(ef); ef.connect(eg).connect(this.master);
      o1.start(); o2.start();
      this.engOsc1 = o1; this.engOsc2 = o2; this.engFilter = ef; this.engGain = eg;
    } catch { this.ctx = null; }
  }
  district(d: string) { this.dist = d; }
  setVolume(v: number) { this.volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5; localStorage.setItem("xl-volume", String(this.volume)); }
  private note(freq: number, vol: number) { const c = this.ctx!, o = c.createOscillator(), gn = c.createGain(), t = c.currentTime; o.type = "triangle"; o.frequency.value = freq; gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(vol, t + 0.015); gn.gain.exponentialRampToValueAtTime(0.0008, t + 2.4); o.connect(gn).connect(this.master); o.start(t); o.stop(t + 2.5); }
  playSfx(kind: SfxKind) {
    const c = this.ctx;
    if (!c || this.volume <= 0.005 || this.g.paused || !this.master) return;
    if (c.state === "suspended") c.resume().catch(() => {});
    const t = c.currentTime;
    const tone = (freq: number, delay: number, dur: number, vol: number, type: OscillatorType = "triangle", slideTo?: number) => {
      const o = c.createOscillator(), gn = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t + delay);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + delay + dur);
      gn.gain.setValueAtTime(0.0001, t + delay);
      gn.gain.linearRampToValueAtTime(vol, t + delay + 0.015);
      gn.gain.exponentialRampToValueAtTime(0.0008, t + delay + dur);
      o.connect(gn).connect(this.master);
      o.start(t + delay);
      o.stop(t + delay + dur + 0.02);
    };
    if (kind === "checkpoint") {
      tone(587.3, 0, 0.16, 0.13, "triangle");
      tone(880, 0.07, 0.24, 0.15, "sine");
    } else if (kind === "trap") {
      tone(740, 0, 0.11, 0.13, "sine", 1120);
      tone(1174.7, 0.08, 0.26, 0.15, "triangle");
    } else if (kind === "jump") {
      tone(220, 0, 0.28, 0.12, "sine", 540);
      tone(440, 0.06, 0.22, 0.08, "triangle", 720);
    } else if (kind === "stunt") {
      tone(523.3, 0, 0.16, 0.13, "triangle");
      tone(659.3, 0.08, 0.18, 0.14, "triangle");
      tone(784.0, 0.16, 0.24, 0.15, "triangle");
      tone(1046.5, 0.24, 0.38, 0.16, "sine");
    } else if (kind === "mission_win") {
      tone(523.3, 0, 0.18, 0.14, "triangle");
      tone(659.3, 0.10, 0.18, 0.14, "triangle");
      tone(784.0, 0.20, 0.22, 0.15, "triangle");
      tone(1046.5, 0.30, 0.55, 0.18, "sine");
    }
  }
  update(dt: number) {
    const c = this.ctx, g = this.g; if (!c) return; const w = g.weather.cur, p = g.player.pos, ride = g.sys.director?.ride, indoor = !!g.player.floor && (g.player.floor.id !== "airport" || g.sys.airport?.indoor), k = indoor ? 0.2 : 1, t = c.currentTime;
    this.coastT -= dt; if (this.coastT <= 0) { this.coastT = 0.6; let n = 0; for (let a = 0; a < 8; a++) if (g.world.heightAt(p.x + Math.cos(a * 0.785) * 140, p.z + Math.sin(a * 0.785) * 140) < env.uSea.value - 0.3) n++; this.coast = n / 8; }
    const set = (key: string, v: number) => this.gains[key]?.gain.setTargetAtTime(v, t, 0.5), swell = 0.75 + 0.25 * Math.sin(performance.now() / 2300);
    this.master.gain.setTargetAtTime(g.paused || !g.started ? 0 : this.volume, t, 0.3);
    set("sea", Math.min(1, this.coast * 1.4) * (0.25 + w.wave * 0.25) * swell * k); set("wind", Math.min(1, w.wind / 26) * 0.5 * k); set("rain", w.rain * 0.35 * (indoor ? 0.35 : 1)); set("city", (this.dist && this.dist !== "gulangyu" ? 0.3 : 0.05) * (1 - env.uNight.value * 0.5) * k); set("cabin", ride && /航班|地铁|轮渡/.test(ride.label) ? 0.6 : 0);
    const cur = g.vehicles.current;
    if (this.engGain && this.engOsc1 && this.engOsc2 && this.engFilter) {
      if (cur && !g.paused && cur.kind !== "bicycle") {
        const spd = Math.abs(cur.speed);
        const ratio = Math.min(1.35, spd / Math.max(8, cur.spec.maxSpeed));
        if (cur.isAir) {
          const pulse = 0.65 + 0.35 * Math.sin(performance.now() * 0.058 * (0.6 + cur.rotorSpeed * 0.5));
          this.engOsc1.frequency.setTargetAtTime(42 + cur.rotorSpeed * 32 + ratio * 18, t, 0.08);
          this.engOsc2.frequency.setTargetAtTime(21 + cur.rotorSpeed * 16, t, 0.08);
          this.engFilter.frequency.setTargetAtTime(160 + cur.rotorSpeed * 180, t, 0.1);
          this.engGain.gain.setTargetAtTime(0.085 * cur.rotorSpeed * pulse, t, 0.06);
        } else if (cur.isSea) {
          this.engOsc1.frequency.setTargetAtTime(48 + ratio * 95, t, 0.1);
          this.engOsc2.frequency.setTargetAtTime(24 + ratio * 48, t, 0.1);
          this.engFilter.frequency.setTargetAtTime(210 + ratio * 480, t, 0.1);
          this.engGain.gain.setTargetAtTime(0.04 + ratio * 0.075, t, 0.12);
        } else if (cur.kind === "ebike") {
          this.engOsc1.frequency.setTargetAtTime(190 + ratio * 310, t, 0.08);
          this.engOsc2.frequency.setTargetAtTime(95 + ratio * 155, t, 0.08);
          this.engFilter.frequency.setTargetAtTime(420 + ratio * 550, t, 0.08);
          this.engGain.gain.setTargetAtTime(ratio > 0.03 ? 0.014 + ratio * 0.025 : 0, t, 0.1);
        } else {
          const gearPhase = ((ratio * 4.2) % 1);
          const baseHz = cur.kind === "sports" ? 68 : cur.kind === "suv" ? 46 : 52;
          const revHz = baseHz + ratio * (cur.kind === "sports" ? 135 : 85) + gearPhase * (cur.kind === "sports" ? 42 : 24) + (cur.boosting ? 36 : 0);
          this.engOsc1.frequency.setTargetAtTime(revHz, t, 0.07);
          this.engOsc2.frequency.setTargetAtTime(revHz * 0.502, t, 0.07);
          this.engFilter.frequency.setTargetAtTime(240 + ratio * (cur.kind === "sports" ? 980 : 620) + (cur.boosting ? 450 : 0), t, 0.08);
          this.engGain.gain.setTargetAtTime(0.032 + Math.min(1, ratio) * (cur.kind === "sports" ? 0.078 : 0.055) + (cur.boosting ? 0.025 : 0), t, 0.08);
        }
        const screechVol = cur.drifting && !cur.airborne ? Math.min(0.11, Math.abs(cur.latSpeed) * 0.015) : 0;
        this.gains.screech?.gain.setTargetAtTime(screechVol, t, 0.06);
        this.screechFilter?.frequency.setTargetAtTime(1180 + Math.min(520, spd * 14), t, 0.08);
        this.gains.nitro?.gain.setTargetAtTime(cur.boosting ? 0.14 : 0, t, 0.07);
        this.nitroFilter?.frequency.setTargetAtTime(cur.boosting ? 920 + Math.min(600, spd * 12) : 640, t, 0.09);
      } else {
        this.engGain.gain.setTargetAtTime(0, t, 0.15);
        this.gains.screech?.gain.setTargetAtTime(0, t, 0.08);
        this.gains.nitro?.gain.setTargetAtTime(0, t, 0.08);
      }
    }
    // 鼓浪屿：五声音阶的即兴钢琴氛围（程序化合成）
    if (this.dist === "gulangyu" && !indoor && !g.paused) { this.noteT -= dt; if (this.noteT <= 0) { const sc = [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3], i = (this.step = Math.max(0, Math.min(sc.length - 1, this.step + Math.round((Math.random() - 0.5) * 4)))); this.note(sc[i], 0.09); if (Math.random() < 0.35) this.note(sc[Math.max(0, i - 2)] / 2, 0.06); this.noteT = [0.45, 0.9, 0.9, 1.8][(Math.random() * 4) | 0]; } }
  }
}
