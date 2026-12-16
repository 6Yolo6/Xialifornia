// 键鼠与多点触控输入：桌面支持指针锁定/鼠标拖拽，移动端支持单指滑屏旋转视角、双指捏合缩放与虚拟模拟摇杆。
import { CONFIG } from "./config";

export class Input {
  keys = new Set<string>(); pressed = new Set<string>(); dx = 0; dy = 0; wheel = 0; locked = false; enabled = true;
  // 自动化测试/辅助驾驶/触控按钮可写入的虚拟按键与模拟摇杆 [-1, 1]
  virtual = new Set<string>();
  stickX = 0;
  stickY = 0;
  isTouch = false;
  private touches = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private drag = false;
  private lockWarmup = 0;
  private lockIgnoreUntil = 0;
  private lastClientX = 0;
  private lastClientY = 0;
  private hasLastClient = false;
  private lastMx = 0;
  private lastMy = 0;

  constructor(private el: HTMLElement) {
    this.isTouch = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || (navigator.maxTouchPoints ?? 0) > 0);
    window.addEventListener("keydown", (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if (e.code === "Escape") {
          e.preventDefault();
          (e.target as HTMLElement).blur?.();
          if (!e.repeat) this.pressed.add(e.code);
        }
        return;
      }
      if (["Tab", "Space", "KeyM", "Escape", "F2", "F3", "F4", "F6"].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      if (this.enabled) this.keys.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.clearHeld());
    el.addEventListener("mousedown", (e) => {
      if (this.isTouch || e.button !== 0) return;
      if (this.enabled && !this.locked) {
        try {
          const req = (el as HTMLElement & { requestPointerLock?: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void }).requestPointerLock;
          const res = req?.call(el, { unadjustedMovement: true });
          if (res && typeof (res as Promise<void>).catch === "function") {
            (res as Promise<void>).catch(() => { try { el.requestPointerLock?.(); } catch {} });
          }
        } catch {
          try { el.requestPointerLock?.(); } catch {}
        }
      }
    });
    document.addEventListener("pointerlockchange", () => {
      const wasLocked = this.locked;
      this.locked = document.pointerLockElement === el;
      // 切换指针锁定时清空残留位移与拖拽状态，并丢弃锁定后首几帧浏览器光标归中跳变
      this.dx = 0;
      this.dy = 0;
      this.drag = false;
      this.hasLastClient = false;
      this.lastMx = 0;
      this.lastMy = 0;
      if (this.locked && !wasLocked) {
        this.lockWarmup = CONFIG.camera.lockWarmupEvents;
        this.lockIgnoreUntil = performance.now() + CONFIG.camera.lockWarmupMs;
      } else {
        this.lockWarmup = 0;
        this.lockIgnoreUntil = 0;
      }
    });

    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") {
        this.isTouch = true;
        this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        try { el.setPointerCapture(e.pointerId); } catch {}
        if (this.touches.size === 2) {
          const pts = [...this.touches.values()];
          this.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        }
        return;
      }
      if (this.enabled && (e.button === 0 || e.button === 2)) {
        this.drag = true;
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        this.hasLastClient = true;
      }
    });
    const endTouch = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        this.touches.delete(e.pointerId);
        if (this.touches.size < 2) this.pinchDist = 0;
        return;
      }
      this.drag = false;
      this.hasLastClient = false;
    };
    window.addEventListener("pointerup", endTouch);
    window.addEventListener("pointercancel", endTouch);
    el.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "touch" || !this.enabled) return;
      const prev = this.touches.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      if (this.touches.size === 1) {
        const tdx = (cur.x - prev.x) * 1.45;
        const tdy = (cur.y - prev.y) * 1.35;
        const cap = CONFIG.camera.maxFrameDeltaPx;
        if (Math.abs(tdx) <= 180 && Math.abs(tdy) <= 180) {
          this.dx = Math.max(-cap, Math.min(cap, this.dx + tdx));
          this.dy = Math.max(-cap, Math.min(cap, this.dy + tdy));
        }
      }
      this.touches.set(e.pointerId, cur);
      if (this.touches.size === 2) {
        const pts = [...this.touches.values()];
        const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.pinchDist > 10 && Math.abs(d - this.pinchDist) > 10) {
          this.wheel += d > this.pinchDist ? -0.65 : 0.65;
          this.pinchDist = d;
        }
      }
    });
    window.addEventListener("mousemove", (e) => {
      if (this.isTouch) return;
      const C = CONFIG.camera;
      if (this.locked) {
        if (!this.enabled) return;
        const mx = Number.isFinite(e.movementX) ? e.movementX : 0;
        const my = Number.isFinite(e.movementY) ? e.movementY : 0;
        if (this.lockWarmup > 0) {
          this.lockWarmup--;
          return;
        }
        if (performance.now() < this.lockIgnoreUntil && (Math.abs(mx) > 40 || Math.abs(my) > 40)) {
          return;
        }
        // 过滤 Chrome/Windows 指针锁定边缘归中引发的瞬时巨幅 movementX/Y 尖峰，消除视角突然翻转
        if (Math.abs(mx) > C.maxEventDeltaPx || Math.abs(my) > C.maxEventDeltaPx) {
          return;
        }
        if ((Math.abs(mx) > 180 && Math.abs(this.lastMx) < 25) || (Math.abs(my) > 180 && Math.abs(this.lastMy) < 25)) {
          return;
        }
        this.lastMx = mx;
        this.lastMy = my;
        this.dx = Math.max(-C.maxFrameDeltaPx, Math.min(C.maxFrameDeltaPx, this.dx + mx));
        this.dy = Math.max(-C.maxFrameDeltaPx, Math.min(C.maxFrameDeltaPx, this.dy + my));
        return;
      }
      if (this.drag && this.enabled) {
        if (e.buttons === 0) {
          this.drag = false;
          this.hasLastClient = false;
          return;
        }
        let mx = 0, my = 0;
        if (this.hasLastClient) {
          mx = e.clientX - this.lastClientX;
          my = e.clientY - this.lastClientY;
        } else {
          mx = Number.isFinite(e.movementX) ? e.movementX : 0;
          my = Number.isFinite(e.movementY) ? e.movementY : 0;
        }
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        this.hasLastClient = true;
        if (Math.abs(mx) > C.maxEventDeltaPx || Math.abs(my) > C.maxEventDeltaPx) return;
        this.dx = Math.max(-C.maxFrameDeltaPx, Math.min(C.maxFrameDeltaPx, this.dx + mx));
        this.dy = Math.max(-C.maxFrameDeltaPx, Math.min(C.maxFrameDeltaPx, this.dy + my));
      }
    });
    el.addEventListener("wheel", (e) => { if (this.enabled) this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }
  clearHeld() {
    this.keys.clear();
    this.virtual.clear();
    this.stickX = 0;
    this.stickY = 0;
    this.touches.clear();
    this.pinchDist = 0;
    this.drag = false;
    this.hasLastClient = false;
    this.lastMx = 0;
    this.lastMy = 0;
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
  }
  tap(code: string) { this.pressed.add(code); }
  setVirtual(code: string, down: boolean) { if (down) this.virtual.add(code); else this.virtual.delete(code); }
  setStick(x: number, y: number) { this.stickX = Math.max(-1, Math.min(1, x)); this.stickY = Math.max(-1, Math.min(1, y)); }
  down(code: string) { return this.keys.has(code) || this.virtual.has(code); }
  hit(code: string) { return this.pressed.has(code); }
  axis(neg: string, pos: string) {
    const d = (this.down(pos) ? 1 : 0) - (this.down(neg) ? 1 : 0);
    if (d !== 0) return d;
    if (neg === "KeyS" && pos === "KeyW") return this.stickY;
    if (neg === "KeyA" && pos === "KeyD") return this.stickX;
    if (neg === "KeyD" && pos === "KeyA") return -this.stickX;
    return 0;
  }
  unlock() { if (this.locked) document.exitPointerLock(); }
  endFrame() { this.pressed.clear(); this.dx = 0; this.dy = 0; this.wheel = 0; }
}
