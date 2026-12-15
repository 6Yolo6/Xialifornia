// 移动端虚拟触控操控层：左侧 360° 虚拟摇杆 + 右侧情境动作按键（步行 / 载具 / 快艇 / 直升机 / 自由飞行 / 乘坐交通）。
import { useEffect, useRef, useState } from "react";
import type { Game } from "../game/Game";
import { useUI } from "../game/store";

function HoldBtn({
  label, sub, code, game, cls = "", onTap,
}: {
  label: string; sub?: string; code?: string; game: Game; cls?: string; onTap?: () => void;
}) {
  const [down, setDown] = useState(false);
  const activeRef = useRef(false);
  const release = () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    setDown(false);
    if (code) game.input.setVirtual(code, false);
  };
  useEffect(() => () => { if (code && activeRef.current) game.input.setVirtual(code, false); }, [code, game]);
  return (
    <button
      type="button"
      className={`mc-btn ${cls} ${down ? "act" : ""}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
        activeRef.current = true;
        setDown(true);
        if (code) {
          game.input.tap(code);
          game.input.setVirtual(code, true);
        }
        onTap?.();
      }}
      onPointerUp={(e) => { e.preventDefault(); e.stopPropagation(); release(); }}
      onPointerCancel={(e) => { e.preventDefault(); e.stopPropagation(); release(); }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <b>{label}</b>
      {sub && <small>{sub}</small>}
    </button>
  );
}

export function MobileControls({ game: g }: { game: Game }) {
  const ui = useUI();
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });
  const [sprintLock, setSprintLock] = useState(false);
  const stickRef = useRef<HTMLDivElement>(null);
  const pidRef = useRef<number | null>(null);
  const autoBoostRef = useRef(false);
  const cur = g.vehicles.current;
  const fly = !!g.sys.fly?.active;
  const ride = !!g.sys.director?.ride;
  const chute = g.vehicles.parachuteActive;
  const isHeli = !!cur?.isAir;
  const isBoat = !!cur?.isSea;
  const isCar = !!cur && cur.mode === "car" && !isHeli && !isBoat;
  const isBike = !!cur && cur.mode === "bike";

  const show =
    ui.screen === "playing" &&
    !ui.panel &&
    (ui.touchMode === "on" || (ui.touchMode === "auto" && (g.isMobile || g.input.isTouch)));

  useEffect(() => {
    if (!show) {
      g.input.setStick(0, 0);
      if (autoBoostRef.current) { autoBoostRef.current = false; g.input.setVirtual("ShiftLeft", false); }
      if (sprintLock) { setSprintLock(false); g.input.setVirtual("ShiftLeft", false); }
      pidRef.current = null;
      setKnob({ x: 0, y: 0, active: false });
    }
  }, [show, g, sprintLock]);

  useEffect(() => {
    if (!isCar && !isBoat) return;
    if (autoBoostRef.current || sprintLock) g.input.setVirtual("ShiftLeft", false);
    autoBoostRef.current = false;
    if (sprintLock) setSprintLock(false);
  }, [g, isCar, isBoat, sprintLock]);

  useEffect(() => {
    return () => {
      g.input.setStick(0, 0);
      g.input.setVirtual("ShiftLeft", false);
    };
  }, [g]);

  if (!show) return null;

  const updateStick = (clientX: number, clientY: number) => {
    const el = stickRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const maxR = Math.max(32, r.width * 0.4);
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    const nx = Math.abs(dx / maxR) < 0.1 ? 0 : dx / maxR;
    const ny = Math.abs(dy / maxR) < 0.1 ? 0 : -dy / maxR;
    g.input.setStick(nx, ny);
    // 步行或飞行推满外圈自动冲刺/加速
    const wantBoost = !cur && !ride && dist > maxR * 0.88 && ny > 0.35;
    if (wantBoost !== autoBoostRef.current) {
      autoBoostRef.current = wantBoost;
      if (!sprintLock) g.input.setVirtual("ShiftLeft", wantBoost);
    }
    setKnob({ x: dx, y: dy, active: true });
  };

  const resetStick = () => {
    pidRef.current = null;
    g.input.setStick(0, 0);
    if (autoBoostRef.current) {
      autoBoostRef.current = false;
      if (!sprintLock) g.input.setVirtual("ShiftLeft", false);
    }
    setKnob({ x: 0, y: 0, active: false });
  };

  const toggleSprint = () => {
    const next = !sprintLock;
    setSprintLock(next);
    g.input.setVirtual("ShiftLeft", next);
  };

  return (
    <div className="mobile-controls">
      {!ride && (
        <div
          ref={stickRef}
          className={`mc-stick click ${knob.active ? "act" : ""}`}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (pidRef.current !== null) return;
            pidRef.current = e.pointerId;
            try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
            updateStick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.pointerId !== pidRef.current) return;
            e.preventDefault();
            e.stopPropagation();
            updateStick(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (e.pointerId !== pidRef.current) return;
            e.preventDefault();
            e.stopPropagation();
            resetStick();
          }}
          onPointerCancel={(e) => {
            if (e.pointerId !== pidRef.current) return;
            resetStick();
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="mc-stick-ring" />
          <div className="mc-stick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
          <span className="mc-stick-hint">{cur ? (isHeli ? "飞行" : "转向/油门") : fly ? "飞行" : chute ? "滑翔" : "移动"}</span>
        </div>
      )}

      <div className="mc-right click">
        {ride && (
          <>
            <HoldBtn label="快进" sub="×4" code="ShiftLeft" game={g} cls="pri" />
            <HoldBtn label="视角" sub="V" game={g} onTap={() => g.input.tap("KeyV")} />
            {g.sys.metro?.state === "riding" && <HoldBtn label="下车" sub="E" game={g} cls="warn" onTap={() => g.input.tap("KeyE")} />}
            {g.sys.airport?.fl?.stage === "parked" && <HoldBtn label="下机" sub="E" game={g} cls="warn" onTap={() => g.input.tap("KeyE")} />}
          </>
        )}

        {!ride && fly && (
          <>
            <HoldBtn label="上升" sub="▲" code="Space" game={g} cls="pri" />
            <HoldBtn label="下降" sub="▼" code="KeyC" game={g} />
            <HoldBtn label="加速" sub="×3" code="ShiftLeft" game={g} />
            <div className="mc-pair">
              <HoldBtn label="慢" game={g} cls="sm" onTap={() => { g.input.wheel += 1; }} />
              <HoldBtn label="快" game={g} cls="sm" onTap={() => { g.input.wheel -= 1; }} />
            </div>
            <HoldBtn label="降落" sub="F4" game={g} cls="warn" onTap={() => g.sys.fly?.toggle()} />
          </>
        )}

        {!ride && !fly && isHeli && (
          <>
            <HoldBtn label="爬升" sub="▲" code="Space" game={g} cls="pri" />
            <HoldBtn label="下降" sub="▼" code="KeyC" game={g} />
            <HoldBtn label="跳伞" sub="F" game={g} cls="danger" onTap={() => g.input.tap("KeyF")} />
            <HoldBtn label="离机" sub="E" game={g} cls="warn" onTap={() => g.input.tap("KeyE")} />
          </>
        )}

        {!ride && !fly && (isCar || isBike || isBoat) && (
          <>
            <div className="mc-pair">
              <HoldBtn label="视角" sub="V" game={g} cls="sm" onTap={() => g.input.tap("KeyV")} />
              {isCar && <HoldBtn label="喇叭" sub="H" game={g} cls="sm" onTap={() => g.input.tap("KeyH")} />}
              {!isBoat && <HoldBtn label={ui.hud.autopilot ? "辅驾开" : "辅驾"} game={g} cls={`sm ${ui.hud.autopilot ? "on" : ""}`} onTap={() => g.input.tap("KeyG")} />}
              {(isCar || isBoat) && <HoldBtn label={isBoat ? "冲刺" : "NOS"} sub="Shift" code="ShiftLeft" game={g} cls="sm pri" />}
              <HoldBtn label={isBoat ? "离艇" : "下车"} sub="E" game={g} cls="sm warn" onTap={() => g.input.tap("KeyE")} />
            </div>
            <div className="mc-pedals">
              {isCar && <HoldBtn label="漂移" sub="手刹" code="Space" game={g} cls="danger" />}
              <HoldBtn label="刹车" sub="倒车" code="KeyS" game={g} />
              <HoldBtn label="油门" sub="前进" code="KeyW" game={g} cls="pri big" />
            </div>
          </>
        )}

        {!ride && !fly && !cur && (
          <>
            <div className="mc-pair">
              <button type="button" className={`mc-btn sm ${sprintLock ? "on" : ""}`} onClick={toggleSprint}>
                <b>{sprintLock ? "奔跑中" : "奔跑"}</b>
              </button>
              <HoldBtn label="视角" sub="V" game={g} cls="sm" onTap={() => g.input.tap("KeyV")} />
            </div>
            {!chute && <HoldBtn label="跳跃" sub="跳" code="Space" game={g} cls="pri big" />}
          </>
        )}
      </div>
    </div>
  );
}
