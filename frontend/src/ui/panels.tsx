// 面板（一）：全市地图、天气/时间控制、职业、设置、暂停、手机。
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../game/Game";
import { CONFIG, DISTRICT_NAMES, QUALITY, QualityKey } from "../game/config";
import { inbox } from "../game/kit";
import { fmtDist, fmtTime, store, TouchMode, useUI } from "../game/store";
import { POI_CATEGORY, TRAIL_SPOTS } from "../city/landmarks";
import { hourForElevation } from "../weather/sun";
import { PRESETS, SEASONS } from "../weather/weather";
import { CAT_COLOR, MapCanvas, MapSel, MapView } from "./MapView";

export const close = () => store.set({ panel: null });
export function Panel({ title, sub, cls = "", children, onClose = close }: { title: string; sub?: string; cls?: string; children: ReactNode; onClose?: () => void }) {
  return <div className={"panel " + cls}><header><div><h2>{title}</h2>{sub && <small>{sub}</small>}</div><button className="x" onClick={onClose}>关闭 Esc</button></header><div className="body">{children}</div></div>;
}
const mins = (sec: number) => (sec >= 3600 ? `${Math.floor(sec / 3600)} 小时 ${Math.round((sec % 3600) / 60)} 分` : `${Math.max(1, Math.round(sec / 60))} 分钟`);
const MODE_NAME: Record<string, string> = { car: "驾车", bike: "骑行", foot: "步行" };
const DISTRICTS = ["siming", "huli", "jimei", "haicang", "tongan", "xiangan", "gulangyu"];
const DEFAULT_CATS = ["landmark", "trail", "attraction", "viewpoint", "beach", "park", "museum", "historic", "ferry", "culture", "temple"];

// ---------------- 全市地图
export function MapPanel({ game: g }: { game: Game }) {
  useUI(); const city = g.world.city, p = g.player.pos;
  const [view, setView] = useState<MapView>({ cx: p.x, cz: p.z, k: 0.045 }), [cats, setCats] = useState(() => new Set(DEFAULT_CATS)), [q, setQ] = useState(""), [sel, setSel] = useState<MapSel | null>(null), [dist, setDist] = useState(""), [msg, setMsg] = useState("");
  const selRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (sel) selRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [sel]);
  const counts = useMemo(() => { const m: Record<string, number> = {}; for (const x of city.pois) m[x.c] = (m[x.c] ?? 0) + 1; return m; }, [city]);
  const trailSels = useMemo<MapSel[]>(() => TRAIL_SPOTS.map((t) => ({ name: t.name, x: t.x, z: t.z, cat: "trail", district: t.district, note: `${t.lineName} · ${t.note}`, trailKey: t.key, elevated: t.elevated })), []);
  const all = useMemo<MapSel[]>(() => [...trailSels, ...city.landmarks.map((l: any) => ({ name: l.name, x: l.x, z: l.z, cat: "landmark", district: l.district, source: l.source, note: (l.approx ? "【近似定位】" : "") + (l.note ?? "") })), ...city.pois.filter((x: any) => x.c !== "landmark").map((x: any) => ({ name: x.n, x: x.x, z: x.z, cat: x.c, district: x.d, source: x.s, note: x.en }))], [city, trailSels]);
  const list = useMemo(() => { const s = q.trim().toLowerCase(); return all.filter((a) => (s ? a.name.toLowerCase().includes(s) || (a.note ?? "").toLowerCase().includes(s) : cats.has(a.cat)) && (!dist || a.district === dist)).slice(0, 80); }, [all, q, cats, dist]);
  const mode = g.travelMode(), route = useMemo(() => (sel ? g.world.route(p.x, p.z, sel.x, sel.z, mode) : null), [sel, mode]);
  const choose = (s: MapSel, focus = false) => { setSel(s); setMsg(""); if (focus) setView((v) => ({ cx: s.x, cz: s.z, k: Math.max(v.k, 0.16) })); };
  const ll = sel ? g.world.toLonLat(sel.x, sel.z) : null, taxi = sel ? g.taxiQuote(sel.x, sel.z) : null, fly = g.sys.fly, sh = g.sys.sharing, flyWhy = fly?.blocker() ?? null;
  const dock = sh?.nearest(p.x, p.z), selDock = sel ? sh?.nearest(sel.x, sel.z) : null;
  return <Panel title="厦门全市地图" sub="拖动平移 · 滚轮缩放 · 点击景点/车站/码头或任意位置选择目的地" cls="map">
    <div className="mapwrap">
      <MapCanvas game={g} view={view} onView={setView} cats={cats} sel={sel} onPick={(s) => choose(s)} className="mapcv" />
      <div className="maptools"><button onClick={() => setView({ cx: p.x, cz: p.z, k: 0.16 })}>◎ 我的位置</button><button onClick={() => setView({ cx: 6144, cz: -14336, k: 0.0135 })}>全市</button><button onClick={() => setView((v) => ({ ...v, k: Math.min(3, v.k * 1.5) }))}>＋</button><button onClick={() => setView((v) => ({ ...v, k: Math.max(0.009, v.k / 1.5) }))}>－</button><button onClick={() => { choose(trailSels[0], true); }}>🌿 山海健康步道</button>{dock && <button onClick={() => { choose({ name: `共享单车停放点（${dock.dock.name}）`, x: dock.dock.x, z: dock.dock.z, cat: "share", district: dock.dock.district, note: `最近的停放点 · ${dock.dock.src}` }, true); }}>🚲 最近停放点 {fmtDist(dock.dist)}</button>}</div>
      <div className="maplegend"><span><i style={{ background: "#ffd23a" }} />地标</span><span><i style={{ background: "#ff6b4a", transform: "rotate(45deg)" }} />空中步道打卡点</span><span><i className="ln" style={{ background: "#EC7000" }} />地铁（运营）</span><span><i className="ln dash" />在建 / 模拟延伸段</span><span><i className="ln" style={{ background: "#7fd6ff" }} />轮渡航线</span><span><i className="ln" style={{ background: "#38d9ff" }} />导航路线</span><span><i style={{ background: "#12c4a4", borderRadius: 2 }} />共享单车停放点（放大可见）</span></div>
      <div className="attr">{CONFIG.attribution} · 底图由本项目数据管线生成 · 地铁运营状态依据 OSM {city.meta.osm.replicationTimestamp.slice(0, 10)} 数据</div>
    </div>
    <aside>
      <input className="search" placeholder="搜索地名 / POI（例如：沙坡尾、Museum、码头）" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips">{["", ...DISTRICTS].map((d) => <button key={d} className={dist === d ? "on" : ""} onClick={() => { setDist(d); const D = city.districts.find((x: any) => x.key === d); if (D) setView({ cx: D.label[0], cz: D.label[1], k: d === "gulangyu" ? 0.3 : d === "siming" || d === "huli" ? 0.06 : 0.03 }); }}>{d ? DISTRICT_NAMES[d] : "全部区域"}</button>)}</div>
      <div className="chips small">{Object.keys(POI_CATEGORY).filter((c) => c === "landmark" || c === "trail" || counts[c]).map((c) => <button key={c} className={cats.has(c) ? "on" : ""} onClick={() => { const n = new Set(cats); n.has(c) ? n.delete(c) : n.add(c); setCats(n); }}><i style={{ background: CAT_COLOR[c] }} />{POI_CATEGORY[c]}{c === "trail" ? <em>{TRAIL_SPOTS.length}</em> : c !== "landmark" && <em>{counts[c]}</em>}</button>)}</div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <b style={{ fontSize: 13 }}>🌿 山海健康步道 · 空中骑行快捷打卡</b>
          <span className="dim tiny">已打卡 {g.sys.landmarks?.trailVisitedCount?.() ?? 0}/{TRAIL_SPOTS.length}</span>
        </div>
        <div className="chips small">
          {trailSels.map((t) => {
            const done = g.sys.landmarks?.visited.has(t.trailKey!);
            return <button key={t.trailKey} className={sel?.trailKey === t.trailKey ? "on" : ""} onClick={() => choose(t, true)} title={t.note}><i style={{ background: done ? "#7dffb0" : t.trailKey === "trail:skybike" ? "#26dfb4" : "#ff6b4a" }} />{t.name.replace(/^.*?·/, "")}{done ? " ✓" : ""}</button>;
          })}
        </div>
      </div>
      {sel && <div ref={selRef} className="card sel">
        <h3>{sel.name}</h3>
        <p>{POI_CATEGORY[sel.cat] ?? (sel.cat === "road" ? "道路" : sel.cat === "share" ? "共享单车停放点" : "选点")} · {DISTRICT_NAMES[sel.district ?? ""] ?? "—"}{sel.source ? ` · OSM ${sel.source}` : ""}</p>
        {sel.note && <p className="dim">{sel.note}</p>}
        <p className="dim">{ll![1].toFixed(5)}°N {ll![0].toFixed(5)}°E · 直线 {fmtDist(Math.hypot(sel.x - p.x, sel.z - p.z))}</p>
        {route && <p className={route.ok ? "good" : "warn"}>{route.ok ? `${MODE_NAME[mode]}路线 ${fmtDist(route.length)} · 预计 ${mins(route.seconds)}` : `当前${MODE_NAME[mode]}方式在路网上不连通（例如需乘轮渡/换交通方式）`}</p>}
        <div className="row"><button className="pri" onClick={() => { g.nav.set({ x: sel.x, z: sel.z, name: sel.name, radius: 22 }); close(); }}>设为导航目的地</button>
          <button onClick={() => { const r = g.taxiTo(sel.x, sel.z, sel.name); if (r !== "ok") setMsg(r); }}>打车前往 ¥{taxi!.fare}（约 {taxi!.min} 分）</button></div>
        <div className="row"><button disabled={!!flyWhy} title={flyWhy ?? "自由探索：不消耗游戏时间与金钱"} onClick={() => { const r = fly.warp(sel.x, sel.z, sel.name, !!sel.elevated); if (r !== "ok") setMsg(r); else if (fly.active) close(); }}>{fly?.active ? "飞到这里上空" : sel.elevated ? "⚡ 瞬移上空中步道" : "⚡ 瞬移到此处"}</button>
          {!fly?.active && <button disabled={!!flyWhy} title={flyWhy ?? ""} onClick={() => { if (fly.takeoff({ x: sel.x, z: sel.z })) close(); }}>🛸 飞到上空俯瞰</button>}</div>
        {sel.trailKey && <div className="row"><button className="pri" disabled={!!flyWhy} title={flyWhy ?? ""} onClick={() => { if (flyWhy) { setMsg(flyWhy); return; } g.sys.landmarks?.visitTrail(sel.trailKey!); if (!fly.active) { const r = fly.warp(sel.x, sel.z, sel.name, true); if (r !== "ok") setMsg(r); } else { fly.moveTo(sel.x, sel.z); close(); } }}>{g.sys.landmarks?.visited.has(sel.trailKey) ? "🌿 前往空中步道（已打卡）" : "🌿 前往并快捷打卡（+¥12）"}</button></div>}
        {flyWhy && <p className="dim tiny">瞬移 / 飞行暂不可用：{flyWhy}</p>}
        {selDock && sel.cat !== "share" && <p className="dim tiny">最近的共享单车停放点：{selDock.dock.name}（距该点 {fmtDist(selDock.dist)}）</p>}
        {g.nav.dest && <div className="row"><button onClick={() => { g.nav.set(null); store.bump(); }}>清除当前导航</button></div>}
        {msg && <p className="warn">{msg}</p>}
      </div>}
      <div className="list">{list.map((a, i) => <button key={i} onClick={() => choose(a, true)}><i style={{ background: CAT_COLOR[a.cat] }} /><b>{a.name}</b><span>{POI_CATEGORY[a.cat]} · {DISTRICT_NAMES[a.district ?? ""] ?? ""}</span></button>)}{!list.length && <p className="dim">没有匹配的地点。</p>}</div>
      <p className="dim tiny">共 {city.landmarks.length} 个代表性地标、{city.pois.length} 条 POI（OSM tourism / historic / leisure / amenity 等标签）。导航按当前交通方式（{MODE_NAME[mode]}）规划；G 开启辅助驾驶。共享单车 / 电动车停放点 {sh?.docks.length ?? 0} 个（由地铁站、地标与 POI 坐标吸附到 OSM 道路旁生成，计费为游戏模拟）。</p>
    </aside>
  </Panel>;
}

// ---------------- 天气 / 时间 / 季节
const SCENES: [string, number | null, boolean, number?][] = [["凌晨蓝调", -9, false], ["日出前海面", -3.5, false], ["金色日出", 2.5, false], ["上午晴空", null, false, 9.6], ["正午烈日", null, false, 12.2], ["午后暖光", null, true, 15.4], ["黄金时刻", 6, true], ["橘红日落", 0.6, true], ["粉紫晚霞", -3, true], ["紫色蓝调", -7, true], ["城市夜景", null, true, 21.5]];
export function WeatherPanel({ game: g }: { game: Game }) {
  const ui = useUI(), w = g.weather, t = w.times, [jump, setJump] = useState(true), lmk = g.sys.landmarks, [spot, setSpot] = useState("huandao_road");
  const info = lmk?.spotInfo(spot), set = (fn: () => void) => { fn(); store.bump(); };
  const groups: [string, string][] = [["basic", "基础天气"], ["cinematic", "电影化天空预设"]];
  return <Panel title="天气 · 时间 · 季节" sub="开发者面板 F2：程序化天空与真实太阳位置（按日期与厦门经纬度计算）" cls="side">
    <div className="readout"><b>{ui.hud.time}</b><span>{w.date} · {SEASONS[w.season].name}季 · {w.describe()}</span><span>太阳方位 {w.sunAz.toFixed(0)}° / 高度 {w.sunEl.toFixed(1)}° · 日出 {fmtTime(t.sunrise)} · 日落 {fmtTime(t.sunset)}</span><span>风 {w.cur.wind.toFixed(1)} m/s · 浪 {w.cur.wave.toFixed(1)} · 云量 {(w.cur.cover * 100).toFixed(0)}% · 降水 {(w.cur.rain * 100).toFixed(0)}% · 湿度 {w.humidity}% · {w.temperature}°C · 潮位 {(w.tide * 100).toFixed(0)}%</span></div>
    {groups.map(([gk, gn]) => <div key={gk}><h4>{gn}</h4><div className="grid2">{PRESETS.filter((p) => p.group === gk).map((p) => <button key={p.id} className={w.presetId === p.id ? "on" : ""} title={p.note} onClick={() => set(() => w.setPreset(p.id, jump && gk === "cinematic"))}>{p.name}<small>{p.en}</small></button>)}</div></div>)}
    <label className="check"><input type="checkbox" checked={jump} onChange={(e) => setJump(e.target.checked)} />选择电影化预设时自动跳到推荐的太阳高度</label>
    {w.preset.note && <p className="dim">※ {w.preset.note}</p>}
    {w.ferrySuspended && <p className="warn">⚠ 当前风速超过 {CONFIG.ferry.windLimit} m/s：轮渡停航{w.outdoorSuspended ? "，户外配送暂停" : ""}（游戏模拟规则）。</p>}
    <h4>时间 {ui.hud.time}</h4>
    <input type="range" min={0} max={23.98} step={0.02} value={w.hour} onChange={(e) => set(() => w.setHour(+e.target.value))} />
    <div className="chips small">{SCENES.map(([n, el, eve, h]) => <button key={n} onClick={() => set(() => w.setHour(el === null ? h! : hourForElevation(w.date, el, eve)))}>{n}</button>)}</div>
    <h4>时间流速</h4>
    <div className="chips">{[[0, "暂停"], [1, "实时"], [30, "30×"], [120, "120×"], [600, "600×"]].map(([s, n]) => <button key={s} className={w.timeScale === s ? "on" : ""} onClick={() => set(() => (w.timeScale = s as number))}>{n}</button>)}</div>
    <h4>日期与季节</h4>
    <div className="row wrap"><input type="date" value={w.date} onChange={(e) => e.target.value && set(() => { w.date = e.target.value; w.setPreset(w.presetId, false); })} />{(Object.keys(SEASONS) as (keyof typeof SEASONS)[]).map((k) => <button key={k} className={w.season === k ? "on" : ""} title={SEASONS[k].note} onClick={() => set(() => w.setSeason(k))}>{SEASONS[k].name}</button>)}</div>
    <p className="dim">{SEASONS[w.season].note}。气温、湿度为按季节的简化模拟值，非实测气象数据。</p>
    <h4>日出日落观景点</h4>
    <div className="row wrap"><select value={spot} onChange={(e) => setSpot(e.target.value)}>{g.world.city.spots.map((s: any) => <option key={s.key} value={s.key}>{s.name}</option>)}</select><button className="pri" onClick={() => { const r = g.sys.fly.warp(info!.x, info!.z, info!.name); if (r === "ok") { lmk.watch(spot, false); close(); } else store.toast(`当前无法前往观景：${r}`, "warn"); }}>前往观景</button></div>
    {info && <p className="dim">向海方位 {info.seaward.toFixed(0)}° · 今日日出 {fmtTime(info.sunrise)}（方位 {info.azRise.toFixed(0)}°，{info.riseOverSea ? "海上日出" : "陆地一侧"}）· 日落 {fmtTime(info.sunset)}（方位 {info.azSet.toFixed(0)}°，{info.setOverSea ? "海上落日" : "落向陆地/城市一侧"}）</p>}
  </Panel>;
}

// ---------------- 职业
export function JobsPanel({ game: g }: { game: Game }) {
  useUI(); const J = g.sys.jobs, [tab, setTab] = useState<"courier" | "food" | "commute" | "history">("courier"), [n, setN] = useState(0), o = J.order, c = J.commute;
  const offers = useMemo(() => (tab === "courier" || tab === "food" ? J.offers(tab) : []), [tab, n, g.weather.date, Math.floor(g.weather.hour)]);
  const why = tab !== "history" ? J.canWork(tab) : null, vname = tab === "courier" ? "快递面包车" : "电动自行车";
  return <Panel title="职业与任务" sub="Tab：快递员 · 外卖骑手 · 地铁上班族。起终点取自 OSM 数据并经真实路网验证" cls="wide">
    <div className="tabs">{([["courier", "快递员 Courier"], ["food", "外卖骑手 Food Delivery"], ["commute", "地铁上班族 Commuter"], ["history", `完成记录 (${J.history.length})`]] as const).map(([k, t]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t}</button>)}</div>
    {(o || (c && c.stage !== "done")) && <div className="card cur"><h3>进行中：{o ? `${o.job === "courier" ? "快递" : "外卖"}订单 ${o.id}` : c!.tpl.name}</h3>
      {o && <p>{o.pickup.name} → {o.drop.name}（{o.recipient}）· {o.cargo} · 剩余 {Math.max(0, Math.floor(o.left / 60))} 分 {Math.max(0, Math.floor(o.left % 60))} 秒{o.late ? " · 已超时" : ""}</p>}
      {c && c.stage !== "done" && <p>工作地点：{c.office.name} · {c.legsText.join(" ")}</p>}
      <div className="row"><button onClick={() => { J.cancel(); setN(n + 1); }}>取消任务{o ? "（违约金 ¥5）" : ""}</button><button className="pri" onClick={close}>继续任务</button></div></div>}
    {why && !J.active && <p className="warn">{why}</p>}
    {(tab === "courier" || tab === "food") && <>
      <p className="dim">{tab === "courier" ? "流程：到网点 → 装车（E）→ 驾驶面包车按导航配送 → 下车步行找到收件人 → 交付（E）。超时扣减报酬，连续完成有连单奖励。" : `流程：到店取餐（E）→ 骑电动车配送 → 下车步行交给顾客（E）。午/晚高峰与雨天有补贴，顾客按时效评价，注意电量（F 换电）。当前${J.foodPeak() ? "是" : "不是"}用餐高峰。`} 连单：×{J.streak[tab]}{tab === "food" && J.rating.n ? ` · 平均评价 ${(J.rating.sum / J.rating.n).toFixed(1)}★` : ""}</p>
      <div className="offers">{offers.map((f: any) => <div className="card" key={f.id}>
        <h3>{f.route}</h3><p className="dim">订单 {f.id} · {f.cargo} · 收件人 {f.recipient}</p>
        <p>取：{f.pickup.name}（{DISTRICT_NAMES[f.pickup.district] ?? ""}）<br />送：{f.drop.name}（{DISTRICT_NAMES[f.drop.district] ?? ""}）</p>
        <p>{f.km.toFixed(1)} km · 限时 {Math.round(f.limitSec / 60)} 分钟 · <b className="money">¥{f.reward}</b>{!f.roadOk && <span className="warn"> · 路网未连通</span>}</p>
        {f.tags.length > 0 && <p className="tags">{f.tags.map((t: string) => <span key={t}>{t}</span>)}</p>}
        <p className="dim tiny">数据：取货点 {f.pickup.source ?? "—"} · 收货点 {f.drop.source ?? "—"}</p>
        <div className="row"><button className="pri" disabled={!!why} onClick={() => { if (J.accept(f, true)) close(); }}>接单并前往取货点</button><button disabled={!!why} onClick={() => { if (J.accept(f, false)) close(); }}>接单（自行前往）</button></div>
      </div>)}{!offers.length && <p className="dim">暂无订单。</p>}</div>
      <div className="row"><button onClick={() => { (J as any).offersCache = {}; setN(n + 1); }}>刷新订单</button><span className="dim">配送工具：{vname}（接单后自动提供）</span></div></>}
    {tab === "commute" && <>
      <p className="dim">流程：家中起床（E）→ 查看工作地点（F）→ 步行到地铁站 → 充值/刷卡过闸 → 站台候车 → 乘车/换乘 → 出站 → 到公司打卡（9:00 前）。当前{g.isPeak() ? "为早晚高峰，站台与车厢客流较大" : "为平峰时段"}。</p>
      <div className="offers">{J.commuteOptions().map((t: any) => <div className="card" key={t.id}><h3>{t.name}</h3><p>{t.from} → {t.to} · {t.note}</p>
        {t.legs.map((l: any, i: number) => <p key={i} className="dim">{i + 1}. {l.line} 号线 {l.from} → {l.to}（开往 {l.towards} 方向，{l.stops} 站）</p>)}
        {t.reason && <p className="warn">{t.reason}</p>}
        <div className="row"><button className="pri" disabled={!t.available || !!why} onClick={() => { if (J.startCommute(t.id)) close(); }}>开始今天的通勤（07:21 起床）</button></div></div>)}</div></>}
    {tab === "history" && <div className="list plain">{J.history.map((h: any, i: number) => <div key={i}><b>{h.title}</b><span>{h.time} · {h.note}{h.stars ? ` · ${"★".repeat(h.stars)}` : ""} · <em className="money">¥{h.reward}</em></span></div>)}{!J.history.length && <p className="dim">还没有完成的任务。</p>}</div>}
  </Panel>;
}

// ---------------- 设置 / 暂停
export function SettingsBody({ game: g }: { game: Game }) {
  const ui = useUI(), city = g.world.city, a = g.sys.audio, [, re] = useState(0);
  return <>
    <h4>画质</h4>
    <div className="chips">{(Object.keys(QUALITY) as QualityKey[]).map((k) => <button key={k} className={ui.quality === k ? "on" : ""} onClick={() => g.applyQuality(k)}>{QUALITY[k].label}</button>)}</div>
    <p className="dim">低：关闭体积云与阴影、缩短加载半径（核显 / 低端设备）；中：默认；高 / 极高：更远的视距、更多车流与行人、体积云步数更高。当前近景半径 {QUALITY[g.quality].nearRadius} m，远景 {QUALITY[g.quality].farRadius} m。</p>
    <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
      <h4>鼠标灵敏度</h4>
      <span className="dim" style={{ fontVariantNumeric: "tabular-nums" }}>{ui.mouseSensitivity.toFixed(2)}×</span>
    </div>
    <input
      type="range"
      min={CONFIG.camera.minSensitivity}
      max={CONFIG.camera.maxSensitivity}
      step={CONFIG.camera.stepSensitivity}
      value={ui.mouseSensitivity}
      onChange={(e) => g.setMouseSensitivity(+e.target.value)}
    />
    <div className="chips small">
      {([[0.5, "低 0.5×"], [0.8, "柔和 0.8×"], [1.0, "默认 1.0×"], [1.5, "快速 1.5×"], [2.0, "极快 2.0×"]] as [number, string][]).map(([v, lbl]) => (
        <button key={v} className={Math.abs(ui.mouseSensitivity - v) < 0.01 ? "on" : ""} onClick={() => g.setMouseSensitivity(v)}>{lbl}</button>
      ))}
    </div>
    <p className="dim">调节鼠标与触控旋转视角的速度（步行、驾驶、自由飞行与第一/第三人称均实时生效）。</p>
    <h4>触控虚拟手柄（手机 / 平板）</h4>
    <div className="chips">{([["auto", "自动检测"], ["on", "始终开启"], ["off", "关闭"]] as [TouchMode, string][]).map(([k, lbl]) => <button key={k} className={ui.touchMode === k ? "on" : ""} onClick={() => g.setTouchMode(k)}>{lbl}</button>)}</div>
    <p className="dim">手机端支持单指滑动屏幕旋转镜头、双指捏合调节镜头距离、左侧 360° 虚拟摇杆移动/转向，以及右侧情境动作按键和点击屏幕下方交互按钮。</p>
    <h4>环境音音量</h4><input type="range" min={0} max={1} step={0.05} value={a?.volume ?? 0} onChange={(e) => { a?.setVolume(+e.target.value); re((x) => x + 1); }} />
    <h4>背景音乐音量</h4><input type="range" min={0} max={1} step={0.02} value={g.sys.music?.volume ?? 0} onChange={(e) => { g.sys.music?.setVolume(+e.target.value); re((x) => x + 1); }} />
    <p className="dim">当前：{g.sys.music?.title() ?? "音乐已关闭"}。游戏内 HUD 的“音乐”按钮可切换曲目，或添加本机音乐文件 / 文件夹作为歌单。</p>
    <div className="row"><label className="check"><input type="checkbox" checked={g.showPerf} onChange={(e) => { g.showPerf = e.target.checked; re((x) => x + 1); }} />显示性能监测（F3）</label></div>
    <h4>操作</h4>
    <div className="keys">{[["WASD / 摇杆", "移动 / 油门刹车转向"], ["鼠标 / 单指滑动", "旋转镜头（桌面点击锁指针）"], ["滚轮 / 双指捏合", "镜头距离 / 地图缩放"], ["Shift", "奔跑 / 乘坐时快进"], ["Space", "跳跃 / 漂移 / 爬升"], ["E / 点交互条", "交互 / 上下车"], ["F / 点交互条", "互动 / 打卡 / 跳伞"], ["V", "第一 / 第三人称"], ["G", "导航辅助驾驶 / 机场室内引导"], ["M / 点小地图", "全市地图"], ["Tab", "职业与任务"], ["P", "手机"], ["F2", "天气面板"], ["F3", "性能监测"], ["F4", "自由飞行 / 就地降落"], ["Space / C", "飞行与直升机：上升 / 下降"], ["滚轮 / 1–5", "飞行：速度档位"], ["K / L", "音乐 播放暂停 / 下一首"], ["Esc", "菜单 / 关闭面板"]].map(([k, d]) => <div key={k}><kbd>{k}</kbd><span>{d}</span></div>)}</div>
    <h4>数据与声明</h4>
    <p className="dim">地图数据 © OpenStreetMap contributors，采用 ODbL 1.0 许可（Geofabrik 福建省提取，数据时间 {city.meta.osm.replicationTimestamp}）。地形高程来自 Mapzen Terrain Tiles（AWS 公开数据集，Terrarium 格式）：陆地为 SRTM、海域为 ETOPO1 —— SRTM / GMTED2010 terrain data courtesy of the U.S. Geological Survey；ETOPO1 © U.S. National Oceanic and Atmospheric Administration（详见 docs/licenses.md）。部分地标坐标参考 Wikidata（CC0）。</p>
    <p className="dim">城区中 {city.meta.stats.osm_buildings.toLocaleString()} 栋建筑使用 OSM 轮廓；另有 {city.meta.stats.procedural_boxes.toLocaleString()} 个程序化填充体块用于补足 OSM 未覆盖的城区密度，它们不是真实建筑。翔安机场的航站楼、GTC 与室内为游戏模拟布局；轮渡时刻为官网公开页面快照（{city.ferry.retrievedAt.slice(0, 10)}），实际以码头公布为准。</p>
  </>;
}
export function SettingsPanel({ game }: { game: Game }) { return <Panel title="设置" cls="mid"><SettingsBody game={game} /></Panel>; }
export function PausePanel({ game: g }: { game: Game }) {
  const ui = useUI(), [set, setSet] = useState(false);
  if (set) return <Panel title="设置" cls="mid" onClose={() => setSet(false)}><SettingsBody game={g} /></Panel>;
  return <div className="pause"><h1>已暂停</h1><p>{ui.hud.date} {ui.hud.time} · {ui.hud.district}</p>
    <button className="pri" onClick={close}>继续游戏</button><button onClick={() => g.save()}>保存进度</button><button disabled={!ui.hasSave} onClick={() => { close(); g.load(); }}>读取存档</button><button onClick={() => setSet(true)}>设置</button><button onClick={() => store.set({ screen: "menu", panel: null })}>返回主菜单</button>
    <small>存档保存在本机浏览器 IndexedDB；每分钟自动保存一次。</small></div>;
}

// ---------------- 手机
export function PhonePanel({ game: g }: { game: Game }) {
  const ui = useUI(), J = g.sys.jobs, A = g.sys.airport, tab = ui.phoneTab, p = g.player.pos, [view, setView] = useState<MapView>({ cx: p.x, cz: p.z, k: 0.12 }), o = J.order, c = J.commute, s = g.stats, lm = g.sys.landmarks;
  const todo: [boolean, string][] = [[s.courier > 0, "完成一次快递配送"], [s.food > 0, "完成一次外卖配送"], [s.commute > 0, "完成一次地铁通勤打卡"], [s.ferry > 0, "乘轮渡往返鼓浪屿"], [s.flights > 0, "在翔安机场完成一次航班流程（模拟情景）"], [lm.visited.size >= 5, `到访 5 个地标（${lm.visited.size}/${g.world.city.landmarks.length}）`]];
  return <div className="phone"><div className="notch">{ui.hud.time}<span>{ui.hud.weather} {ui.hud.temp}°C</span></div>
    <div className="ptabs">{[["orders", "订单"], ["messages", "消息"], ["map", "地图"], ["tasks", "任务"]].map(([k, t]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => store.set({ phoneTab: k })}>{t}</button>)}</div>
    <div className="pbody">
      {tab === "orders" && <>
        {o ? <div className="card"><h3>{o.job === "courier" ? "快递" : "外卖"} {o.id}</h3><p>{o.pickup.name}<br />→ {o.drop.name}</p><p>{o.cargo} · {o.recipient} · <b className="money">¥{o.reward}</b></p><p className="dim">{{ to_pickup: "前往取货点", loading: "装货中", to_drop: "配送中", handover: "交付中" }[o.stage as string]} · 剩余 {Math.max(0, Math.round(o.left / 60))} 分钟</p></div>
          : c && c.stage !== "done" ? <div className="card"><h3>{c.tpl.name}</h3><p>工作地点：{c.office.name}</p>{c.legsText.map((t: string, i: number) => <p key={i} className="dim">{t}</p>)}</div>
          : A.trip ? <div className="card"><h3>航班 {A.trip.f.no} → {A.trip.f.city}</h3><p>登机口 {A.trip.f.gate} · {A.trip.pass ? "已值机" : "未值机"} · {A.trip.secured ? "已过安检" : "未安检"}</p></div>
          : <p className="dim">当前没有进行中的订单。</p>}
        {ui.hud.rental ? <div className="card"><h3>共享出行 · 用车中</h3><p>{ui.hud.rental}</p><div className="row"><button onClick={() => { g.sys.sharing.guide(); close(); }}>导航到最近停放点</button><button onClick={() => g.sys.sharing.end()}>立即锁车还车</button></div></div>
          : <div className="card"><h3>共享单车 / 电动车</h3><p className="dim">单车 {g.sys.sharing.priceText("bicycle")}；电动车 {g.sys.sharing.priceText("ebike")}（模拟计费）。</p><button onClick={() => { if (g.sys.sharing.guide()) close(); }}>导航到最近的停放点</button></div>}
        <button className="pri" onClick={() => store.set({ panel: "jobs" })}>打开接单大厅（Tab）</button>
        <button onClick={() => store.set({ panel: "metro" })}>地铁线路与站点查询</button><button onClick={() => store.set({ panel: "ferry" })}>轮渡船班</button><button onClick={() => store.set({ panel: "airport" })}>翔安机场 · 航班</button><button onClick={() => store.set({ panel: "music" })}>音乐播放器</button>
        <p className="dim">现金 ¥{g.money.toFixed(0)} · 交通卡 ¥{g.card}</p></>}
      {tab === "messages" && (inbox.length ? inbox.map((m, i) => <div className="msg" key={i}><b>{m.from}</b><span>{m.time}</span><p>{m.text}</p></div>) : <p className="dim">暂无消息。接单、值机、机场事件等通知会出现在这里。</p>)}
      {tab === "map" && <><MapCanvas game={g} view={view} onView={setView} className="pmap" onPick={(sel) => { g.nav.set({ x: sel.x, z: sel.z, name: sel.name, radius: 22 }); store.bump(); }} /><p className="dim">点击地图任意位置设为导航目的地。{ui.nav ? `当前：${ui.nav.name} · ${fmtDist(ui.nav.dist)}` : ""}</p><button onClick={() => store.set({ panel: "map" })}>打开全市地图（M）</button></>}
      {tab === "tasks" && <><h4>城市生活清单</h4>{todo.map(([ok, t]) => <p key={t} className={ok ? "good" : ""}>{ok ? "✔" : "○"} {t}</p>)}<h4>统计</h4><p className="dim">快递 {s.courier} 单 · 外卖 {s.food} 单 · 通勤 {s.commute} 次 · 轮渡 {s.ferry} 次 · 航班流程 {s.flights} 次 · 共享骑行 {s.shared ?? 0} 次<br />累计收入 ¥{s.earned.toFixed(0)}</p></>}
    </div><button className="home" type="button" aria-label="关闭手机" title="关闭手机" onClick={close}><span /></button></div>;
}
