// 极简可订阅状态仓库：游戏逻辑写入，React 界面读取。
import { useSyncExternalStore } from "react";
import { CONFIG } from "./config";

export interface Toast { id: number; text: string; kind: "info" | "good" | "warn" | "bad"; until: number }
export interface NavInfo { name: string; dist: number; eta: number; mode: string; next: string; ok: boolean }
export interface ActionPrompt { key: "KeyE" | "KeyF"; label: string }
export type TouchMode = "auto" | "on" | "off";
export interface UIState {
  screen: "loading" | "menu" | "playing" | "error";
  loading: { msg: string; f: number }; error: string;
  panel: null | "map" | "phone" | "jobs" | "weather" | "pause" | "metro" | "airport" | "settings" | "ferry" | "music" | "gta";
  hud: { date: string; time: string; weather: string; scene: string; temp: number; humidity: number; wind: number; tide: number; sunrise: string; sunset: string; season: string;
    money: number; district: string; road: string; vehicle: string; speed: number; battery: number | null; mode: string; fps: number; lonlat: string; view: string; autopilot: boolean; rental: string | null; music: string | null;
    gtaMode: boolean; wanted: number; wantedBlink: boolean; evading: boolean; evadeSec: number; nearestPolice: number; drift: boolean; driftScore: number; driftMult: number; nitro: number | null; boosting: boolean; airborne: boolean; airDist: number; parachute: boolean; altitude: number | null };
  nav: NavInfo | null; prompt: string | null; actions: ActionPrompt[]; task: { title: string; lines: string[]; timer?: string } | null;
  toasts: Toast[]; phoneTab: string; version: number; hasSave: boolean; quality: string;
  subtitle: string | null; fade: number; touchMode: TouchMode; mouseSensitivity: number;
}

const initTouchMode = (): TouchMode => {
  try {
    const v = localStorage.getItem("xl-touch");
    if (v === "auto" || v === "on" || v === "off") return v;
  } catch {}
  return "auto";
};

const initMouseSensitivity = (): number => {
  try {
    const raw = localStorage.getItem("xl-mouse-sens");
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        return Math.max(CONFIG.camera.minSensitivity, Math.min(CONFIG.camera.maxSensitivity, Math.round(n * 100) / 100));
      }
    }
  } catch {}
  return CONFIG.camera.defaultSensitivity;
};

type L = () => void;
class Store {
  state: UIState = {
    screen: "loading", loading: { msg: "启动中", f: 0 }, error: "", panel: null,
    hud: { date: "", time: "", weather: "", scene: "", temp: 0, humidity: 0, wind: 0, tide: 0, sunrise: "", sunset: "", season: "", money: 0, district: "", road: "", vehicle: "步行", speed: 0, battery: null, mode: "foot", fps: 0, lonlat: "", view: "第三人称", autopilot: false, rental: null, music: null, gtaMode: false, wanted: 0, wantedBlink: false, evading: false, evadeSec: 0, nearestPolice: 999, drift: false, driftScore: 0, driftMult: 1, nitro: null, boosting: false, airborne: false, airDist: 0, parachute: false, altitude: null },
    nav: null, prompt: null, actions: [], task: null, toasts: [], phoneTab: "orders", version: 0, hasSave: false, quality: "medium", subtitle: null, fade: 0, touchMode: initTouchMode(), mouseSensitivity: initMouseSensitivity(),
  };
  private ls = new Set<L>(); private tid = 0;
  subscribe = (l: L) => { this.ls.add(l); return () => this.ls.delete(l); };
  get = () => this.state;
  set(p: Partial<UIState>) { this.state = { ...this.state, ...p }; this.ls.forEach((l) => l()); }
  bump() { this.set({ version: this.state.version + 1 }); }
  toast(text: string, kind: Toast["kind"] = "info", sec = 5) {
    const now = performance.now();
    const toasts = [...this.state.toasts.filter((t) => t.until > now && t.text !== text), { id: ++this.tid, text, kind, until: now + sec * 1000 }].slice(-5);
    this.set({ toasts });
  }
  prune() { const now = performance.now(); if (this.state.toasts.some((t) => t.until <= now)) this.set({ toasts: this.state.toasts.filter((t) => t.until > now) }); }
}
export const store = new Store();
export const useUI = () => useSyncExternalStore(store.subscribe, store.get);
export const fmtTime = (h: number) => { const m = Math.floor((((h % 24) + 24) % 24) * 60 + 1e-6); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
