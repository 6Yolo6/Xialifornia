// 真实天文算法（NOAA Solar Calculator）：按日期、纬度、经度计算太阳方位、高度与日出日落。
import { CONFIG } from "../game/config";

const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;

export interface SolarInfo { az: number; el: number; decl: number; eqTime: number }

export function solar(utcMs: number, lat = CONFIG.geo.lat0, lon = CONFIG.geo.lon0): SolarInfo {
  const jd = utcMs / 86400000 + 2440587.5, T = (jd - 2451545) / 36525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = rad(357.52911 + T * (35999.05029 - 0.0001537 * T));
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M) * (0.019993 - 0.000101 * T) + Math.sin(3 * M) * 0.000289;
  const omega = rad(125.04 - 1934.136 * T);
  const lambda = rad(L0 + C - 0.00569 - 0.00478 * Math.sin(omega));
  const eps = rad(23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega));
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const y = Math.tan(eps / 2) ** 2, l0 = rad(L0);
  const eqTime = 4 * deg(y * Math.sin(2 * l0) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * l0) - 0.5 * y * y * Math.sin(4 * l0) - 1.25 * e * e * Math.sin(2 * M));
  const minutes = (((utcMs / 60000) % 1440) + 1440) % 1440;
  const tst = (((minutes + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  const ha = rad(tst / 4 - 180), la = rad(lat);
  const cosZ = Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha);
  let el = 90 - deg(Math.acos(Math.max(-1, Math.min(1, cosZ))));
  // 大气折射修正（近地平线）
  if (el > -0.575 && el < 85) { const te = Math.tan(rad(el)); el += el > 5 ? (58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5) / 3600 : (1735 + el * (-518.2 + el * (103.4 + el * (-12.79 + el * 0.711)))) / 3600; }
  const az = (deg(Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(decl) * Math.cos(la))) + 180 + 360) % 360;
  return { az, el, decl: deg(decl), eqTime };
}

export function dateToUtc(date: string, hour: number, tz = CONFIG.geo.timezone): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) + (hour - tz) * 3600000;
}

// 当地时（小时）：日出、正午、日落
export function sunTimes(date: string, lat = CONFIG.geo.lat0, lon = CONFIG.geo.lon0, tz = CONFIG.geo.timezone) {
  const s = solar(dateToUtc(date, 12, tz), lat, lon);
  const la = rad(lat), dc = rad(s.decl);
  const ha0 = deg(Math.acos(Math.max(-1, Math.min(1, Math.cos(rad(90.833)) / (Math.cos(la) * Math.cos(dc)) - Math.tan(la) * Math.tan(dc)))));
  const noon = (720 - 4 * lon - s.eqTime + tz * 60) / 60;
  return { sunrise: noon - (ha0 * 4) / 60, noon, sunset: noon + (ha0 * 4) / 60 };
}

// 在当天搜索太阳达到指定高度角的时刻（evening=true 取下午一侧）
export function hourForElevation(date: string, el: number, evening: boolean, lat = CONFIG.geo.lat0, lon = CONFIG.geo.lon0): number {
  const t = sunTimes(date, lat, lon);
  let lo = evening ? t.noon : t.noon - 12, hi = evening ? t.noon + 12 : t.noon;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2, e = solar(dateToUtc(date, mid), lat, lon).el;
    if (e > el === evening) lo = mid; else hi = mid;
  }
  return (((lo + hi) / 2) % 24 + 24) % 24;
}

// 世界坐标：x = 东，y = 上，z = -北
export function dirFromAzEl(az: number, el: number): [number, number, number] {
  const a = rad(az), e = rad(el);
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

// 月相与月球方位为低精度近似（平均朔望月），仅用于夜景表现
export function moon(utcMs: number, lat = CONFIG.geo.lat0, lon = CONFIG.geo.lon0) {
  const phase = ((((utcMs / 86400000 - 10957.76) / 29.530588) % 1) + 1) % 1; // 2000-01-06 新月
  const s = solar(utcMs - phase * 24.84 * 3600000, lat, lon);
  return { az: s.az, el: s.el, phase };
}

export function seasonOf(date: string): "spring" | "summer" | "autumn" | "winter" {
  const m = Number(date.split("-")[1]);
  return m >= 3 && m <= 5 ? "spring" : m >= 6 && m <= 9 ? "summer" : m >= 10 && m <= 11 ? "autumn" : "winter";
}
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
