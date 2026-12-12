// GTA 沙盒 & 4S 豪车展厅面板：休闲/GTA 模式切换、5 星通缉管理、海陆空载具提车与定制车漆、可步入室内直达、5 项开放世界挑战、特技跳台与测速门进度。
import type { Game } from "../game/Game";
import type { VehicleKind } from "../characters/models";
import { PAINTS, GtaSandbox } from "../gta/gta";
import { store, useUI } from "../game/store";
import { Panel } from "./panels";

const FLEET: [VehicleKind, string, string][] = [
  ["sports", "GT-X 超级跑车", "209 km/h · 手刹漂移 · 低趴双门碳纤尾翼"],
  ["suv", "全地形越野 SUV", "151 km/h · 沙滩/山路高抓地 · 强劲悬架"],
  ["boat", "厦湾高速快艇", "122 km/h · 畅游厦鼓海域 · 真实波浪浮力"],
  ["heli", "蓝天 H-135 直升机", "三维飞行 · Space 爬升 · 空中按 F 跳伞"],
];

export function GtaPanel({ game: g }: { game: Game }) {
  useUI();
  const gta = g.sys.gta as GtaSandbox;
  if (!gta) return null;

  return (
    <Panel title="GTA 沙盒 · 4S 豪车展厅与海陆空活动" cls="wide" onClose={() => store.set({ panel: null })}>
      <div className="gta-grid">
        <div className="gta-col">
          <h4>世界模式 &amp; 5 星通缉</h4>
          <div className="gta-mode-bar">
            <button className={!gta.gtaMode ? "on" : ""} onClick={() => gta.toggleMode(false)}>休闲生活模式</button>
            <button className={gta.gtaMode ? "on danger" : ""} onClick={() => gta.toggleMode(true)}>GTA 沙盒模式</button>
          </div>
          <p className="gta-note">
            {gta.gtaMode
              ? "GTA 沙盒已开启：超速飙车、碰撞车流或靠近路边车辆按 E 征用将触发 1-5 星警车实景追逐！"
              : "当前为休闲模式：可自由驾驶海陆空载具、游览室内与参加竞速，不会触发警车追逐。"}
          </p>
          <div className="gta-wanted-row">
            <span>通缉星级：</span>
            <b className="stars">{"★".repeat(gta.wanted) + "☆".repeat(5 - gta.wanted)}</b>
            {gta.wanted > 0 ? (
              <button onClick={() => gta.clearWanted()}>立即消星</button>
            ) : (
              <button onClick={() => { gta.toggleMode(true); gta.addWanted(2, "演习触发警方拦截"); }}>测试 2 星追逐</button>
            )}
          </div>

          <h4>4S 豪车展厅 &amp; 海陆空一键提车</h4>
          <div className="gta-cards">
            {FLEET.map(([k, name, desc]) => (
              <button key={k} className="gta-card" onClick={() => gta.spawnAndDrive(k)}>
                <b>{name}</b>
                <small>{desc}</small>
              </button>
            ))}
          </div>

          <h4>定制车漆喷涂</h4>
          <div className="swatches">
            {PAINTS.map((p) => (
              <button
                key={p.name}
                className={"swatch" + (gta.selectedPaint === p.hex ? " on" : "")}
                onClick={() => gta.applyPaint(p.hex)}
              >
                <i style={{ background: p.css }} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>

          <h4>滨海 3D 测速门（{gta.trapsDone} / {gta.speedTraps.length}）</h4>
          <div className="gta-mini-list">
            {gta.speedTraps.map((t) => (
              <div key={t.id} className={"gta-mini-row" + (t.done ? " done" : "")}>
                <span>{t.done ? "✔ " : "⚡ "}{t.name}{t.bestKmh > 0 ? ` (${t.bestKmh} km/h)` : ` (${t.targetKmh} km/h)`}</span>
                <div>
                  <button onClick={() => gta.navToTrap(t.id)}>导航</button>
                  <button onClick={() => gta.teleportToTrap(t.id)}>冲刺</button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="gta-col">
          <h4>可无缝步入的 3D 室内空间</h4>
          <div className="gta-cards">
            {gta.interiors.map((s) => (
              <button key={s.id} className="gta-card" onClick={() => gta.teleportToInterior(s.id)}>
                <b>{s.name}</b>
                <small>{s.desc}</small>
              </button>
            ))}
          </div>

          <h4>GTA 开放世界挑战任务</h4>
          <div className="gta-cards">
            <button className="gta-card" onClick={() => gta.startMission("street_race")}>
              <b>🏁 环岛路滨海飙车赛</b>
              <small>GT-X 超跑 · 3 辆 AI 竞速对手 · 奖金 ¥2,500</small>
            </button>
            <button className="gta-card" onClick={() => gta.startMission("drift_master")}>
              <b>🔥 环岛漂移大师赛</b>
              <small>GT-X 超跑 · 75 秒漂移积分冲刺 3,000 pts · 奖金 ¥2,800</small>
            </button>
            <button className="gta-card" onClick={() => gta.startMission("bridge_heist")}>
              <b>🚨 跨海通道限时押运</b>
              <small>全地形 SUV · 2 星警车追击突围 · 奖金 ¥3,200</small>
            </button>
            <button className="gta-card" onClick={() => gta.startMission("boat_race")}>
              <b>🚤 厦鼓海域快艇竞速</b>
              <small>海上高速快艇 · 5 个海面浮标检查点 · 奖金 ¥2,200</small>
            </button>
            <button className="gta-card" onClick={() => gta.startMission("heli_tour")}>
              <b>🚁 鹭岛直升机高空特技环</b>
              <small>H-135 直升机 · 穿越世茂双子塔空域 · 奖金 ¥2,600</small>
            </button>
          </div>
          {gta.mission && (
            <button className="gta-abort" onClick={() => gta.stopMission()}>取消当前活动：{gta.mission.title}</button>
          )}

          <h4>特技飞跃跳台（{gta.stuntsDone} / {gta.stuntRamps.length}）</h4>
          <div className="gta-mini-list">
            {gta.stuntRamps.map((r) => (
              <div key={r.id} className={"gta-mini-row" + (r.done ? " done" : "")}>
                <span>{r.done ? "✔ " : "🚀 "}{r.name}{r.bestDist > 0 ? ` (${r.bestDist} m)` : ` (${r.targetDist} m)`}</span>
                <div>
                  <button onClick={() => gta.navToRamp(r.id)}>导航</button>
                  <button onClick={() => gta.teleportToRamp(r.id)}>助跑</button>
                </div>
              </div>
            ))}
          </div>
          <p className="gta-note">操作提示：Shift 氮气加速 · Space 手刹漂移 / 直升机爬升 · C/Q 下降 · F 跳伞 · H 鸣笛 · E 征用车辆。</p>
        </div>
      </div>
    </Panel>
  );
}
