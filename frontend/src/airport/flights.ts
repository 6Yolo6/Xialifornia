// 模拟航班与机场事件库。航班号、时刻、登机口均为游戏生成的模拟数据，不对应真实航班计划。
export interface Flight { id: string; no: string; airline: string; city: string; intl: boolean; region: boolean; time: number; gate: number; delayMin: number; kind: "dep" | "arr"; belt?: number }
const AIRLINES: [string, string][] = [["MF", "厦门航空"], ["MF", "厦门航空"], ["MF", "厦门航空"], ["CA", "中国国航"], ["MU", "东方航空"], ["CZ", "南方航空"], ["HU", "海南航空"], ["SC", "山东航空"], ["3U", "四川航空"], ["ZH", "深圳航空"]];
const DOM = ["北京大兴", "上海虹桥", "广州", "深圳", "成都天府", "重庆", "杭州", "西安", "昆明", "武汉", "南京", "青岛", "长沙", "哈尔滨"];
const INT: [string, boolean][] = [["新加坡", false], ["曼谷", false], ["东京成田", false], ["首尔仁川", false], ["吉隆坡", false], ["香港", true], ["澳门", true], ["台北松山", true], ["阿姆斯特丹", false], ["悉尼", false]];
const h32 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// 以 10 分钟为一个时隙，按日期确定性生成
export function flightAt(date: string, slot: number, kind: "dep" | "arr"): Flight {
  const h = h32(`${date}|${slot}|${kind}`), al = AIRLINES[h % AIRLINES.length], intl = (h >>> 5) % 100 < 26, it = INT[(h >>> 9) % INT.length];
  return { id: `${kind}${date}${slot}`, no: `${al[0]}${8000 + ((h >>> 12) % 900)}`, airline: al[1], city: intl ? it[0] : DOM[(h >>> 9) % DOM.length], intl, region: intl && it[1], time: slot / 6, gate: 1 + ((h >>> 17) % 5), delayMin: (h >>> 21) % 11 === 0 ? 20 + ((h >>> 24) % 4) * 10 : 0, kind, belt: 1 + ((h >>> 19) % 4) };
}
export function flightBoard(date: string, hour: number, kind: "dep" | "arr", n = 9, from = -0.25): Flight[] {
  const out: Flight[] = []; for (let s = Math.ceil((hour + from) * 6); out.length < n; s++) { if (s / 6 >= 24) break; if (s / 6 < 6 || s % 2 === (kind === "dep" ? 1 : 0)) continue; out.push(flightAt(date, s, kind)); } return out;
}
export const depTime = (f: Flight) => f.time + f.delayMin / 60;
export const BOARD_OPEN = 30 / 60, BOARD_CLOSE = 10 / 60;
export function flightStatus(f: Flight, hour: number): string {
  const t = depTime(f);
  if (f.kind === "arr") return hour >= t ? "已到达" : f.delayMin ? `延误 预计${fmt(t)}` : hour > t - 0.25 ? "即将到达" : "计划";
  if (hour >= t) return "已起飞"; if (hour >= t - BOARD_CLOSE) return "结束登机"; if (hour >= t - BOARD_OPEN) return "正在登机";
  return f.delayMin ? `延误 预计${fmt(t)}` : hour >= t - 2 ? "值机中" : "计划";
}
export const fmt = (h: number) => { const m = Math.round(((h % 24) + 24) % 24 * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

export interface AirportEvent { id: string; name: string; desc: string; sec: number; where: "checkin" | "security" | "gate" | "baggage" | "gtc" | "curb" | "any" }
// 事件库：参考民航机场投运前综合演练的常见科目（旅客流程、行李系统、航班不正常处置、地面交通衔接等）设计，
// 不对应某一次真实演练的具体内容。
export const EVENTS: AirportEvent[] = [
  { id: "delay", name: "航班延误", desc: "流量控制/天气导致航班延误，航显与广播更新，登机时间顺延。", sec: 0, where: "gate" },
  { id: "boarding", name: "航班登机", desc: "登机口开始登机，广播通知旅客。", sec: 0, where: "gate" },
  { id: "gate_change", name: "登机口变更", desc: "机位调整导致登机口变更，请留意航显。", sec: 0, where: "gate" },
  { id: "checkin_queue", name: "值机柜台排队", desc: "集中到达的旅客在人工值机柜台排队，等待时间变长；自助值机不受影响。", sec: 150, where: "checkin" },
  { id: "security_queue", name: "安检排队", desc: "安检通道排队增加，通过时间变长。", sec: 150, where: "security" },
  { id: "belt_fault", name: "行李传送带停转", desc: "值机岛行李传送带短时停转，托运受理变慢，工作人员现场处置。", sec: 90, where: "checkin" },
  { id: "bag_delay", name: "行李延误", desc: "到达行李装卸延迟，提取转盘出包时间推后。", sec: 240, where: "baggage" },
  { id: "missed", name: "旅客错过登机", desc: "旅客在结束登机后到达登机口，需改签后续航班。", sec: 0, where: "gate" },
  { id: "metro_crowd", name: "地铁客流过大", desc: "GTC 地铁站厅客流饱和，采取限流措施，建议改乘公交/BRT。", sec: 180, where: "gtc" },
  { id: "ridehail_jam", name: "网约车上客区拥堵", desc: "网约车上客区排队，候车时间与价格上浮。", sec: 180, where: "curb" },
  { id: "staff", name: "机场工作人员调度", desc: "运行指挥中心向拥堵点增派引导员与柜台人员，排队逐步缓解。", sec: 60, where: "any" },
];
export const TRANSPORT = [
  { id: "metro", name: "地铁 3 / 4 号线", note: "GTC 站厅（机场延伸段，未来运营模拟）", dests: [] as string[], base: 0, perKm: 0, kmh: 0, wait: 0 },
  { id: "brt", name: "BRT 快速公交", note: "模拟线路：机场 GTC ⇄ 翔安新城 ⇄ 岛内", dests: ["xiangan_new_town", "wuyuan_bay", "xiamen_station"], base: 4, perKm: 0, kmh: 38, wait: 8 },
  { id: "bus", name: "常规公交", note: "模拟线路：大嶝 / 翔安片区", dests: ["dadeng", "xiangan_new_town"], base: 2, perKm: 0, kmh: 26, wait: 10 },
  { id: "taxi", name: "出租车", note: "按里程计价（模拟价）", dests: ["zhongshan_road", "xiamen_station", "wuyuan_bay", "jimei_school_village", "haicang_bay_park", "xiamen_north", "zengcuoan"], base: 12, perKm: 2.6, kmh: 46, wait: 3 },
  { id: "ridehail", name: "网约车", note: "上客区候车（模拟价）", dests: ["zhongshan_road", "xmu", "wuyuan_bay", "jimei_software_park", "haicang_cbd", "tongan_old_town", "xiangan_new_town"], base: 10, perKm: 2.2, kmh: 46, wait: 6 },
  { id: "coach", name: "城际巴士", note: "模拟线路：经厦门北站衔接城际方向", dests: ["xiamen_north", "tongan_old_town"], base: 15, perKm: 0.4, kmh: 50, wait: 15 },
  { id: "tour", name: "旅游巴士", note: "模拟线路：直达滨海景区", dests: ["zengcuoan", "huandao_road", "dongdu_terminal"], base: 25, perKm: 0, kmh: 42, wait: 12 },
  { id: "private", name: "私家车接送", note: "亲友把车停在车道边，由你开回市区", dests: [], base: 0, perKm: 0, kmh: 0, wait: 0 },
];
