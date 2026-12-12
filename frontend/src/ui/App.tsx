// 根界面：加载 / 主菜单 / HUD / 面板调度。
import { useState } from "react";
import type { Game } from "../game/Game";
import { CONFIG } from "../game/config";
import { fmtDist, store, useUI } from "../game/store";
import { MapCanvas } from "./MapView";
import { MobileControls } from "./MobileControls";
import { JobsPanel, MapPanel, Panel, PausePanel, PhonePanel, SettingsBody, SettingsPanel, WeatherPanel } from "./panels";
import { AirportPanel, FerryPanel, MetroPanel } from "./transit";
import { MusicPanel } from "./music";
import { GtaPanel } from "./gta";

const eta = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h${Math.round((s % 3600) / 60)}m` : s >= 60 ? `${Math.round(s / 60)} 分钟` : `${Math.max(1, Math.round(s))} 秒`);

function Menu({ game: g }: { game: Game }) {
  const ui = useUI(), [set, setSet] = useState(false), city = g.world.city;
  const items: [string, string, () => void, boolean?][] = [
    ["开始游戏", "从白城沙滩的傍晚开始新的厦门生活", () => g.start("new")], ["继续游戏", ui.hasSave ? "读取本地存档" : "暂无存档", () => g.start("continue"), !ui.hasSave],
    ["自由探索", "环岛路日落 · F4 自由飞行 · 共享单车 · 地图瞬移", () => g.start("free")], ["职业模拟", "快递员 · 外卖骑手 · 地铁上班族", () => g.start("jobs")],
    ["机场体验", "翔安国际机场：投运准备观察 / 正式投运模拟", () => g.start("airport")], ["城市地图", "六区一岛 · 景点 · 地铁 · 轮渡", () => g.start("map")], ["设置", "画质 · 音量 · 操作说明 · 数据声明", () => setSet(true)],
  ];
  return <div className="menu">
    <div className="mleft">
      <div className="brand"><span className="sun" /><h1>XIALIFORNIA</h1><h2>厦利福尼亚</h2><p>A California Dream on China's Southeast Coast</p></div>
      <nav>{items.map(([t, d, fn, dis]) => <button key={t} disabled={dis} onClick={fn}><b>{t}</b><small>{d}</small></button>)}</nav>
    </div>
    <footer>{CONFIG.attribution} · 数据时间 {city.meta.osm.replicationTimestamp.slice(0, 10)} · {city.meta.stats.roadKm.toLocaleString()} km 路网 · {city.meta.stats.osm_buildings.toLocaleString()} 栋 OSM 建筑 + {city.meta.stats.procedural_boxes.toLocaleString()} 个程序化填充体块 · 机场室内与航班为游戏模拟</footer>
    {set && <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) setSet(false); }}><Panel title="设置" cls="mid" onClose={() => setSet(false)}><SettingsBody game={g} /></Panel></div>}
  </div>;
}

function Hud({ game: g }: { game: Game }) {
  const ui = useUI(), h = ui.hud, n = ui.nav, p = g.player.pos, mini = { cx: p.x, cz: p.z, k: g.vehicles.current && g.vehicles.current.mode === "car" ? 0.11 : 0.2 }, st = g.chunks.stats, now = performance.now();
  const [taskFold, setTaskFold] = useState(false);
  const quick: [string, string, () => void][] = [["地图", "M", () => g.togglePanel("map")], ["沙盒", "F6", () => g.togglePanel("gta")], ["职业", "Tab", () => g.togglePanel("jobs")], ["手机", "P", () => g.togglePanel("phone")], ["天气", "F2", () => g.togglePanel("weather")], ["地铁", "", () => g.togglePanel("metro")], ["轮渡", "", () => g.togglePanel("ferry")], ["机场", "", () => g.togglePanel("airport")], [g.sys.fly?.active ? "降落" : "飞行", "F4", () => g.sys.fly?.toggle()], ["音乐", "", () => g.togglePanel("music")], ["菜单", "Esc", () => g.togglePanel("pause")]];
  return <div className="hud">
    <div className="tl box"><div className="clock">{h.time}</div><div className="col"><b>{h.weather}　{h.temp}°C</b><span>{h.date} · {h.season}季 · {h.scene}</span><span>日出 {h.sunrise} · 日落 {h.sunset} · 风 {h.wind} m/s · 湿度 {h.humidity}%</span><span className="loc">{h.district || "厦门海域"}{h.road ? ` · ${h.road}` : ""}</span></div></div>
    <div className="quick click">{quick.map(([t, k, fn]) => <button key={t} onClick={fn}>{t}{k && <kbd>{k}</kbd>}</button>)}</div>
    <div className="tr"><div className="box money"><b>¥{h.money.toFixed(h.money % 1 ? 1 : 0)}</b><span>交通卡 ¥{g.card}{h.gtaMode ? " · GTA 沙盒" : ""}</span></div>
      {h.wanted > 0 && <div className={"box wanted-bar" + (h.evading ? " evading" : h.wantedBlink ? " blink" : "")}><b>{"★".repeat(h.wanted) + "☆".repeat(5 - h.wanted)}</b><span>{h.evading ? `正在摆脱警方！保持距离 ${h.evadeSec} 秒消星` : `警方追击中（最近警车 ${h.nearestPolice < 900 ? h.nearestPolice + " m" : "接近中"}）· 全速拉开或拐进街巷`}</span></div>}
      {ui.task ? <div className={"box task click" + (taskFold ? " folded" : "")} onClick={() => setTaskFold((f) => !f)}><h3>{ui.task.title}{ui.task.timer && <em>{ui.task.timer}</em>}</h3>{!taskFold && ui.task.lines.map((l, i) => <p key={i} className={l.startsWith("▶") ? "cur" : l.startsWith("✔") ? "ok" : ""}>{l}</p>)}</div> : <div className="box task idle"><h3>自由探索</h3><p>Tab 选择职业 · M 地图 / 瞬移 · F2 天气</p><p>F4 自由飞行 · F6 GTA 沙盒 / 4S 豪车展厅</p></div>}</div>
    <div className="toasts">{ui.toasts.map((t) => <div key={t.id} className={"toast " + t.kind} style={{ opacity: Math.min(1, (t.until - now) / 600) }}>{t.text}</div>)}</div>
    <div className="bl box"><b>{h.vehicle}</b><div className="speed">{h.speed}<small>km/h</small></div>
      {h.airborne && <span className="air-badge">🚀 腾空 {h.airDist} m</span>}
      {(h.drift || h.driftScore > 40) && <span className="drift-badge">DRIFT ×{h.driftMult}{h.driftScore > 40 ? ` · ${h.driftScore}` : ""}</span>}
      {h.altitude !== null && <span className="alt-badge">ALT {h.altitude} m</span>}
      {h.nitro !== null && <div className={"batt nitro" + (h.boosting ? " hot" : "")}><i style={{ width: `${Math.max(0, Math.min(100, h.nitro))}%` }} /><span>NOS {h.nitro}%</span></div>}
      {h.battery !== null && <div className="batt"><i style={{ width: `${Math.max(0, Math.min(100, h.battery))}%`, background: h.battery < 20 ? "#ff5f5f" : "#6fe08a" }} /><span>电量 {Math.round(h.battery)}%</span></div>}
      {h.rental && <span className="rent">{h.rental}</span>}
      <span>{h.view}{h.autopilot ? " · 辅助驾驶 ON" : ""}</span>
      {h.music && <span className="np click" title="K 播放 / 暂停 · L 下一首" onClick={() => g.togglePanel("music")}>{h.music}</span>}</div>
    <div className="br"><div className={"box navi" + (n ? "" : " empty")}>{n ? <><b>{n.name}</b><span>{fmtDist(n.dist)} · 约 {eta(n.eta)} · {n.mode}{n.ok ? "" : " · 直线方向"}</span>{n.next && <span>沿 {n.next}</span>}<span className="dim">G 辅助驾驶 · M 更换目的地</span></> : <span className="dim">未设置导航 · M 打开地图选择目的地</span>}</div>
      <div className="mini click" title="点击打开全市地图" onClick={() => g.togglePanel("map")}><MapCanvas game={g} view={mini} mini className="minicv" /></div><div className="ll">{h.lonlat}</div></div>
    {ui.actions.length > 0 ? (
      <div className="prompt prompt-actions click">
        {ui.actions.map((a) => (
          <button key={a.key} type="button" className="prompt-btn" onClick={() => g.input.tap(a.key)}>
            {a.label}
          </button>
        ))}
      </div>
    ) : (
      ui.prompt && <div className="prompt">{ui.prompt}</div>
    )}
    {ui.subtitle && <div className="subtitle">{ui.subtitle}</div>}
    {g.showPerf && <div className="perf box">FPS {g.perf.fps} · {g.perf.ms.toFixed(1)} ms<br />draw calls {g.perf.calls} · tris {(g.perf.tris / 1000).toFixed(0)}k<br />近景块 {st.near} · 远景块 {st.far} · 天际线HLOD {st.hlod} · 待建 {st.pending}<br />车流 {g.sys.traffic?.count ?? 0} · 行人 {g.sys.crowd?.count ?? 0} · 几何 {g.renderer.info.memory.geometries} · 贴图 {g.renderer.info.memory.textures} · 画质 {ui.quality}</div>}
    <div className="attrib">{CONFIG.attribution} · 灰白体块为程序化填充建筑 · 机场室内 / 航班 / 共享单车计费为游戏模拟</div>
  </div>;
}

export function App({ game }: { game: Game }) {
  const ui = useUI();
  if (ui.screen === "loading") return <div className="loading"><div className="brand"><span className="sun" /><h1>XIALIFORNIA</h1><h2>厦利福尼亚</h2></div><p>{ui.loading.msg}</p><div className="bar"><i style={{ width: `${ui.loading.f * 100}%` }} /></div><small>首次加载会把地图数据包缓存到 IndexedDB，之后可离线读取</small></div>;
  if (ui.screen === "error") return <div className="loading"><h1>出错了</h1><p>{ui.error}</p><small>请确认已运行数据管线生成 frontend/public/data（见 README），然后刷新页面。</small></div>;
  if (ui.screen === "menu") return <Menu game={game} />;
  const P = ui.panel;
  return <>
    <Hud game={game} />
    <MobileControls game={game} />
    {P && <div className={"overlay " + (P === "weather" || P === "music" ? "clear" : "")} onClick={(e) => { if (e.target === e.currentTarget && P !== "weather" && P !== "music") store.set({ panel: null }); }}>
      {P === "map" && <MapPanel game={game} />}{P === "weather" && <WeatherPanel game={game} />}{P === "jobs" && <JobsPanel game={game} />}{P === "metro" && <MetroPanel game={game} />}{P === "airport" && <AirportPanel game={game} />}
      {P === "ferry" && <FerryPanel game={game} />}{P === "settings" && <SettingsPanel game={game} />}{P === "pause" && <PausePanel game={game} />}{P === "phone" && <PhonePanel game={game} />}{P === "music" && <MusicPanel game={game} />}{P === "gta" && <GtaPanel game={game} />}
    </div>}
    <div className="fade" style={{ opacity: ui.fade }} />
  </>;
}
