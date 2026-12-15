// 键鼠与多点触控输入：桌面支持指针锁定/鼠标拖拽，移动端支持单指滑屏旋转视角、双指捏合缩放与虚拟模拟摇杆。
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
      if (this.enabled && !this.locked) el.requestPointerLock?.();
    });
    document.addEventListener("pointerlockchange", () => { this.locked = document.pointerLockElement === el; });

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
      this.drag = true;
    });
    const endTouch = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        this.touches.delete(e.pointerId);
        if (this.touches.size < 2) this.pinchDist = 0;
        return;
      }
      this.drag = false;
    };
    window.addEventListener("pointerup", endTouch);
    window.addEventListener("pointercancel", endTouch);
    el.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "touch" || !this.enabled) return;
      const prev = this.touches.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      if (this.touches.size === 1) {
        this.dx += (cur.x - prev.x) * 1.45;
        this.dy += (cur.y - prev.y) * 1.35;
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
    window.addEventListener("mousemove", (e) => { if (!this.isTouch && (this.locked || (this.drag && this.enabled))) { this.dx += e.movementX; this.dy += e.movementY; } });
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
