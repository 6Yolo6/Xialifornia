// 面板（二）：地铁线路与站点查询、翔安机场（情景/航显/流程/事件/地面交通）、轮渡船班。
import { useMemo, useState } from "react";
import type { Game } from "../game/Game";
import { CONFIG, DISTRICT_NAMES } from "../game/config";
import { fmtDist, store, useUI } from "../game/store";
import { close, Panel } from "./panels";

// ---------------- 地铁
export function MetroPanel({ game: g }: { game: Game }) {
  useUI(); const M = g.sys.metro, lines = M.info() as any[], city = g.world.city, p = g.player.pos, op = g.sys.airport.mode === "operational";
  const open = useMemo(() => [...new Set(lines.flatMap((l) => l.stations.filter((s: any) => s.open).map((s: any) => s.name)))] as string[], [op]);
  const near = M.nearestStation(p.x, p.z), [from, setFrom] = useState<string>(near?.st.name ?? open[0]), [to, setTo] = useState("吕厝"), [sel, setSel] = useState(lines[0].ref);
  const safeFrom = open.includes(from) ? from : (open[0] ?? "");
  const safeTo = open.includes(to) ? to : (open.find((n) => n !== safeFrom) ?? open[0] ?? "");
  const legs = safeFrom && safeTo && safeFrom !== safeTo ? M.plan(safeFrom, safeTo) : null, L = lines.find((l) => l.ref === sel) ?? lines[0], st = (n: string) => lines.flatMap((l) => l.stations).find((s: any) => s.name === n);
  const km = legs ? legs.reduce((a: number, l: any) => { const li = lines.find((x) => x.ref === l.line), A = li.stations.find((s: any) => s.name === l.from), B = li.stations.find((s: any) => s.name === l.to); return a + (Math.hypot(A.x - B.x, A.z - B.z) * 1.15) / 1000; }, 0) : 0;
  return <Panel title="厦门地铁 · 线路与站点查询" sub={`线路、站序与运营状态依据 OpenStreetMap ${city.meta.osm.replicationTimestamp.slice(0, 10)} 数据，可能与最新实际运营存在差异`} cls="wide">
    <div className="cols">
      <div>
        <h4>路线查询</h4>
        <div className="row"><select value={safeFrom} onChange={(e) => setFrom(e.target.value)}>{open.map((n) => <option key={n}>{n}</option>)}</select><span>→</span><select value={safeTo} onChange={(e) => setTo(e.target.value)}>{open.map((n) => <option key={n}>{n}</option>)}</select></div>
        {near && <p className="dim">最近的车站：{near.st.name}（{near.line.ref} 号线，{fmtDist(near.dist)}）<button className="link" onClick={() => setFrom(near.st.name)}>设为起点</button></p>}
        {legs ? <div className="card"><h3>{safeFrom} → {safeTo}</h3>{legs.map((l: any, i: number) => <p key={i}><b style={{ color: lines.find((x) => x.ref === l.line)?.colour }}>{l.line} 号线</b> {l.from} → {l.to}　开往 {l.towards} 方向 · {l.stops} 站{i < legs.length - 1 ? `　（在 ${l.to} 换乘）` : ""}</p>)}
          <p className="dim">估算里程 {km.toFixed(1)} km · 票价约 ¥{M.fare(km)}（游戏模拟票价：起步 ¥{CONFIG.metro.fare[0]}，上限 ¥{CONFIG.metro.fare[1]}）</p>
          <div className="row"><button className="pri" onClick={() => { M.setItinerary(legs); const s = M.entrance(safeFrom) ?? st(safeFrom); g.nav.set({ x: s.x, z: s.z, name: `${safeFrom} 地铁站`, radius: 14 }); close(); }}>设为行程并导航到 {safeFrom} 站</button></div></div>
          : <p className="warn">{safeFrom === safeTo ? "请选择不同的起终点。" : "当前线网无法连通这两站。"}</p>}
        {M.state !== "none" && <p className="good">当前位置：{M.station?.name} 站 · {M.line?.ref} 号线 · {M.paid ? "已刷卡进站" : "未进站"}</p>}
        <p className="dim">交通卡余额 ¥{g.card}（站厅售票机 F 充值）。站厅 / 站台为游戏概念化同层布局；隧道与高架区间沿 OSM 轨道线运行。</p>
        <h4>运营状态说明</h4>
        <p className="dim">· 实线：OSM 标注为运营的 1、2、3、4、6 号线区段；未开通车站以灰色显示且列车不停靠。<br />· 3 号线南延段（{city.metro.otherStations.map((s: any) => s.name).join("、")}）为建设中，不运营。<br />· 3、4 号线机场延伸段：现实中尚未运营，仅在「机场正式投运模拟」情景下开放（当前：{op ? "已开放（模拟）" : "未开放"}），终点站名「翔安机场」及中间站为模拟设定。</p>
      </div>
      <div>
        <div className="tabs">{lines.map((l) => <button key={l.ref} className={sel === l.ref ? "on" : ""} style={{ borderColor: l.colour }} onClick={() => setSel(l.ref)}>{l.ref} 号线</button>)}</div>
        <p className="dim">{L.name} · 约 {L.lengthKm.toFixed(1)} km · {L.stations.filter((s: any) => s.open).length} 座运营车站{L.extended ? " · 含机场延伸段（模拟）" : ""}</p>
        <div className="stations">{L.stations.map((s: any) => <div key={s.name} className={(s.open ? "" : "off ") + (s.sim ? "sim" : "")}><i style={{ borderColor: L.colour }} /><b>{s.name}</b>{s.transfer.length > 0 && <em>换乘 {s.transfer.join("/")}</em>}{!s.open && <em className="g">未开通</em>}{s.sim && <em className="s">模拟</em>}
          {s.open && <span><button className="link" onClick={() => setFrom(s.name)}>起</button><button className="link" onClick={() => setTo(s.name)}>终</button><button className="link" onClick={() => { const en = M.entrance(s.name) ?? s; g.nav.set({ x: en.x, z: en.z, name: `${s.name} 地铁站`, radius: 14 }); close(); }}>导航</button></span>}</div>)}</div>
      </div>
    </div>
  </Panel>;
}

// ---------------- 翔安机场
export function AirportPanel({ game: g }: { game: Game }) {
  useUI(); const A = g.sys.airport, I = A.info(), [msg, setMsg] = useState(""), [tab, setTab] = useState<"flow" | "boards" | "events" | "about">("flow"), op = I.mode === "operational", P = I.public, t = I.trip, a = I.arr;
  const run = (r: string | boolean, closeOnOk = true) => { if (r === "ok" || r === true) { setMsg(""); if (closeOnOk) close(); } else setMsg(typeof r === "string" ? r : "当前无法执行该操作（请查看任务卡提示的位置）。"); };
  const board = (rows: any[], dep: boolean) => <div className="table-wrap"><table className="fids"><thead><tr><th>计划</th><th>航班</th><th>{dep ? "目的地" : "始发地"}</th><th>{dep ? "登机口" : "转盘"}</th><th>状态</th></tr></thead><tbody>{rows.map((f) => <tr key={f.id} className={(t && f.id === t.id) || (a && f.id === a.id) ? "mine" : ""}><td>{f.time}</td><td>{f.no}</td><td>{f.city}{f.intl ? (f.region ? "（地区）" : "（国际）") : ""}</td><td>{dep ? f.gate : f.belt}</td><td className={/延误|结束/.test(f.status) ? "warn" : ""}>{f.status}</td></tr>)}</tbody></table></div>;
  return <Panel title="厦门翔安国际机场" sub="跑道位置来自 OSM（在建）；航站楼 / GTC / 室内流程 / 航班均为游戏模拟，不代表现实运营状态" cls="wide">
    <div className="modes">
      <button className={!op ? "on" : ""} onClick={() => A.setMode("construction")}><b>建设及转场观察模式</b><small>机场处于投运准备阶段：可观察航站楼、GTC、跑道与综合演练，旅客流程与机场地铁延伸段关闭</small></button>
      <button className={op ? "on" : ""} onClick={() => A.setMode("operational")}><b>机场正式投运模拟模式</b><small>游戏中的未来运营情景：完整出发 / 到达流程、航显、地面交通与地铁 3 / 4 号线机场延伸段</small></button>
    </div>
    <div className="tabs">{([["flow", "旅客流程"], ["boards", "航班显示"], ["events", `运行事件 (${I.events.length})`], ["about", "规划参数与说明"]] as const).map(([k, n]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{n}</button>)}</div>
    {msg && <p className="warn">{msg}</p>}
    {tab === "flow" && <div className="cols">
      <div>
        <h4>前往机场</h4>
        {I.atAirport ? <p className="good">你已在机场范围内（距 GTC 约 {fmtDist(I.distKm * 1000)}）。</p> : <>
          <p className="dim">可自行驾车 / 骑行沿真实路网前往（地图 M 选择「翔安国际机场」），{op ? "或乘地铁 3 / 4 号线机场延伸段到「翔安机场」站，" : ""}也可选择：</p>
          <div className="row wrap">{["taxi", "ridehail", "brt", "bus", "coach", "tour"].map((id) => { const q = A.quote(id, undefined, true); return <button key={id} onClick={() => run(A.goToAirport(id))}>{q.name} ¥{q.fare} · 约 {q.min} 分</button>; })}<button onClick={() => { close(); A.enterExperience(); }}>直接传送到 GTC（体验入口）</button></div></>}
        {!op && <p className="warn">当前为投运准备阶段：航站楼内仅有演练人员与联调中的设备，旅客流程未开放。切换到「正式投运模拟」后可体验值机、安检、候机、登机与到达流程。</p>}
        {op && !t && !a && <>
          <h4>出发：选择模拟航班</h4>
          <div className="list plain">{I.bookable.map((f: any) => <div key={f.id}><b>{f.time} {f.no} → {f.city}</b><span>{f.airline} · 登机口 {f.gate}{f.intl ? (f.region ? " · 地区航班" : " · 国际航班") : " · 国内航班"}{f.delay ? ` · 延误至 ${f.est}` : ""} <button className="link" onClick={() => run(A.book(f.id), false)}>选择</button></span></div>)}{!I.bookable.length && <p className="dim">今日已无可订航班（模拟航班 06:00–24:00），可在天气面板调整时间。</p>}</div>
          <label className="check"><input type="checkbox" checked={A.chainArrival} onChange={(e) => { A.chainArrival = e.target.checked; store.bump(); }} />起飞后衔接「次日返程到达」流程</label>
          <h4>到达：直接体验到达流程</h4>
          <div className="row"><button onClick={() => run(A.startArrival(true))}>乘坐到达航班降落翔安（含托运行李）</button><button onClick={() => run(A.startArrival(false))}>无托运行李</button></div></>}
        {t && <div className="card cur"><h3>出发 {t.no} {t.airline} → {t.city}</h3>
          <p>计划 {t.time}{t.delay ? `（延误，预计 ${t.est}）` : ""} · 登机口 {t.gate} · {t.boardAt} 开始登机 · {t.closeAt} 结束登机</p>
          <p>{t.pass ? "✔" : "○"} 值机　{t.bag === "checked" ? "✔" : "○"} 行李托运　{t.secured ? "✔" : "○"} 安检　{["bridge", "cabin", "flying"].includes(t.phase) ? "✔" : "○"} 登机</p>
          <p className="dim">在场景中按提示键办理：GTC 自助值机 / T1 自助值机 / A 岛人工柜台（E）→ 自助托运（F，可选）→ 安检（E）→ 候机座椅（F 快进）→ 登机口检票（E）→ 步行经廊桥进入客舱。黄色光柱为下一步位置，G 开启室内自动步行引导。</p>
          <div className="row"><button onClick={() => run(A.cancelTrip(), false)}>取消行程</button><button onClick={() => run(A.rebook(false), false)}>改签下一班</button><button className="pri" onClick={close}>继续</button></div></div>}
        {a && <div className="card cur"><h3>到达 {a.no} {a.city} → 厦门翔安</h3><p>{a.intl ? (a.region ? "地区航班：需办理边检与海关" : "国际航班：需办理边检与海关") : "国内航班：边检 / 海关直接通行"} · 行李转盘 {a.belt} · {a.bag ? "有托运行李" : "无托运行李"}</p>
          <p className="dim">下机（E）→ 沿指廊到到达通道（E）→ 边检（E）→ 行李提取（E）→ 海关通道 → 到达大厅 → 步行连廊 → GTC 地面交通服务台。</p><div className="row"><button className="pri" onClick={close}>继续</button></div></div>}
      </div>
      <div>
        <h4>GTC 地面交通{I.atGtc ? "" : "（到达 GTC 后可用）"}</h4>
        {I.transport.map((T: any) => <div className="card" key={T.id}><h3>{T.name}</h3><p className="dim">{T.note}</p>
          <div className="row wrap">{T.id === "metro" ? <button disabled={!op || !I.atGtc} onClick={() => run(A.takeTransport("metro"))}>进入「翔安机场」地铁站</button> : T.id === "private" ? <button disabled={!op || !I.atGtc} onClick={() => run(A.takeTransport("private"))}>到上客区取车</button>
            : T.quotes.map((q: any) => <button key={q.key} disabled={!op || !I.atGtc} onClick={() => run(A.takeTransport(T.id, q.key))}>{q.dest} ¥{q.fare} · {q.min} 分{q.jam ? " ⚠" : ""}</button>)}</div></div>)}
        <p className="dim tiny">BRT / 公交 / 巴士线路、票价与用时均为游戏模拟设定，不对应真实线路。</p>
      </div>
    </div>}
    {tab === "boards" && (op ? <div className="cols"><div><h4>出发 Departures（模拟航班）</h4>{board(I.departures, true)}</div><div><h4>到达 Arrivals（模拟航班）</h4>{board(I.arrivals, false)}</div></div> : <p className="warn">投运准备阶段：航显系统联调中，暂无商业航班。</p>)}
    {tab === "events" && <div className="cols">
      <div><h4>进行中的事件</h4>{I.events.length ? I.events.map((e: any) => <div className="card" key={e.id}><h3>{e.name}</h3><p className="dim">{e.desc}　剩余约 {e.left} 秒</p></div>) : <p className="dim">当前没有进行中的运行事件。</p>}
        <h4>运行日志</h4><div className="list plain">{I.log.map((l: any, i: number) => <div key={i}><b>{l.time}</b><span>{l.text}</span></div>)}{!I.log.length && <p className="dim">暂无记录。</p>}</div></div>
      <div><h4>模拟事件库</h4><p className="dim">参考民航机场投运前综合演练的常见科目设计（旅客流程、行李系统、航班不正常处置、地面交通衔接），不对应某次真实演练的具体内容。{op ? "事件会随机发生，也可手动触发：" : "投运准备阶段事件以「演练科目」形式播报。"}</p>
        {I.library.map((e: any) => <div className="evt" key={e.id}><div><b>{e.name}</b><span>{e.desc}</span></div><button disabled={!op} onClick={() => { A.fire(e.id); store.bump(); }}>触发</button></div>)}</div>
    </div>}
    {tab === "about" && <div className="cols"><div>
      <h4>公开规划参数</h4>
      <div className="table-wrap"><table className="fids"><tbody><tr><td>T1 航站楼面积</td><td>约 {(P.t1AreaM2 / 10000).toFixed(0)} 万平方米</td></tr><tr><td>北一跑道</td><td>{P.northRunway} 标准（OSM 在建跑道 07/25，约 3803 m）</td></tr><tr><td>南一跑道</td><td>{P.southRunway} 标准（OSM 在建跑道 06/24，约 3524 m）</td></tr><tr><td>规划机位</td><td>{P.stands} 个</td></tr><tr><td>规划年旅客吞吐量</td><td>{(P.paxPerYear / 10000).toFixed(0)} 万人次</td></tr><tr><td>规划年货邮吞吐量</td><td>{(P.cargoTonsPerYear / 10000).toFixed(0)} 万吨</td></tr></tbody></table></div>
      <p className="dim">{CONFIG.airport.note}</p></div>
      <div><h4>数据与模拟边界</h4><p className="dim">· 位置：翔安区大嶝岛。跑道、滑行道与工地范围取自 OpenStreetMap（均标注为在建）。<br />· 航站楼、GTC、步行连廊、值机岛、安检、候机指廊、行李提取 / 分拣、货运区、塔台与车道边：按常规民航旅客流程组织的概念化模块，不是真实建筑平面，场景内均标注「游戏模拟布局」。<br />· 游戏内可进入的登机口为中央指廊 1–5 号；停机位数量远少于规划的 {P.stands} 个。<br />· 航班号、时刻、登机口、行李转盘为按日期生成的模拟数据。<br />· 游戏默认处于「建设及转场观察」模式，不把机场视为已正式开放；「正式投运模拟」是未来运营情景。</p></div></div>}
  </Panel>;
}

// ---------------- 轮渡
const SRC: Record<string, string> = { official_snapshot: "官网时刻表快照", official_hours_only: "官网仅公布营运时段（班次为模拟）", simulated: "模拟班次（无官方时刻）" };
export function FerryPanel({ game: g }: { game: Game }) {
  const ui = useUI(), F = g.sys.ferry, fd = g.world.city.ferry, p = g.player.pos, [msg, setMsg] = useState("");
  const nearest = useMemo(() => fd.terminals.map((t: any) => ({ t, d: Math.hypot(t.x - p.x, t.z - p.z) })).sort((a: any, b: any) => a.d - b.d), [ui.panel]);
  const here: string | null = F.at && nearest.find((n: any) => n.t.name === F.at)?.d < 400 ? F.at : nearest[0].d < 400 ? nearest[0].t.name : null, [view, setView] = useState<string>(here ?? nearest[0].t.name), rows = F.board(view) as any[];
  return <Panel title="厦门轮渡 · 船班与购票" sub={`时刻表来源：${fd.officialSource}（页面快照 ${fd.retrievedAt.slice(0, 10)}）`} cls="wide">
    <p className="warn">{fd.disclaimer} 时刻表页面发布于 2022–2023 年，之后的调整公告见下方；游戏不保证与当日实际一致。</p>
    {g.weather.ferrySuspended && <p className="bad">⚠ 大风停航：当前风速 {g.weather.cur.wind.toFixed(0)} m/s，超过游戏设定的适航阈值 {CONFIG.ferry.windLimit} m/s，全线停航（游戏模拟规则）。</p>}
    <div className="chips">{fd.terminals.map((t: any) => <button key={t.name} className={view === t.name ? "on" : ""} onClick={() => { setView(t.name); setMsg(""); }}>{t.name}{here === t.name ? " · 当前" : ""}</button>)}</div>
    <div className="cols">
      <div>
        <h4>{view} 出发{here === view ? "" : `（距你 ${fmtDist(nearest.find((n: any) => n.t.name === view)!.d)}，需到码头购票）`}</h4>
        {here !== view && <div className="row"><button onClick={() => { const t = fd.terminals.find((x: any) => x.name === view); g.nav.set({ x: t.x, z: t.z, name: view, radius: 25 }); close(); }}>导航到该码头</button></div>}
        {msg && <p className="warn">{msg}</p>}
        {rows.map((r) => <div className="card" key={r.id + r.dir}><h3>→ {r.dest}{r.resident ? "（居民航线）" : ""}</h3>
          <p>{r.name} · 航程约 {r.durationMin} 分钟 · {fmtDist(r.lengthM)}{r.estimated ? "（航线几何为估计线）" : ""}</p>
          <p className="dim">票价：{r.fareText} · 营运：{r.hours}</p>
          <p className="dim">{SRC[r.source] ?? r.source}{r.published ? ` · 页面发布 ${r.published}` : ""} · 今日共 {r.total} 班</p>
          <p className="tags">{r.upcoming.map((d: any) => <span key={d.t} title={d.note}>{d.t}{d.simulated ? "*" : ""}{d.note ? ` · ${d.note}` : ""}</span>)}{!r.upcoming.length && <em className="dim">今日该方向已无船班</em>}</p>
          <div className="row"><button className="pri" disabled={here !== view || r.resident || !r.upcoming.length || g.weather.ferrySuspended} onClick={() => { const x = F.buy(r.id, r.dir, true); if (x !== "ok") setMsg(x); }}>购票 ¥{r.fare} 并候船{r.upcoming[0] ? `（${r.upcoming[0].t} 班）` : ""}</button></div></div>)}
        {!rows.length && <p className="dim">该码头没有可用航线数据。</p>}
        <p className="dim tiny">* 为模拟班次。{fd.aliasNote} 鼓浪屿禁止机动车与电动车上岛。</p>
      </div>
      <div><h4>官网公告快照</h4>{fd.notices.map((n: any, i: number) => <details key={i}><summary>{n.published} · {n.title}</summary><p className="dim pre">{String(n.text).slice(0, 900)}</p><p className="dim tiny">{n.url}</p></details>)}
        <p className="dim tiny">公告未并入上方时刻表的，以公告为准；实际航班、票价以当日码头及官方售票系统公布为准。</p></div>
    </div>
  </Panel>;
}
export const DN = DISTRICT_NAMES;
