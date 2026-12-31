// 集中配置：所有可调参数都在这里，系统代码不写死数值。
export type QualityKey = "low" | "medium" | "high" | "ultra";

export interface QualityPreset {
  label: string;
  pixelRatio: number;
  nearRadius: number; // 精细建筑/道路/植被加载半径 (m)
  farRadius: number; // 远景低模建筑半径 (m)
  terrainLevels: number;
  terrainGrid: number;
  cloudSteps: number;
  oceanDetail: number;
  rainCount: number;
  trafficCount: number;
  npcCount: number;
  shadows: boolean;
  shadowSize: number;
  shadowRadius: number;
  bloom: boolean;
  treeDensity: number;
  viewDistance: number;
}

export const QUALITY: Record<QualityKey, QualityPreset> = {
  low: { label: "低", pixelRatio: 0.75, nearRadius: 1350, farRadius: 3800, terrainLevels: 6, terrainGrid: 64, cloudSteps: 0, oceanDetail: 1, rainCount: 2000, trafficCount: 14, npcCount: 20, shadows: false, shadowSize: 1024, shadowRadius: 75, bloom: false, treeDensity: 0.35, viewDistance: 24000 },
  medium: { label: "中", pixelRatio: 0.9, nearRadius: 1950, farRadius: 5200, terrainLevels: 7, terrainGrid: 88, cloudSteps: 6, oceanDetail: 2, rainCount: 4500, trafficCount: 24, npcCount: 38, shadows: true, shadowSize: 1024, shadowRadius: 95, bloom: true, treeDensity: 0.62, viewDistance: 36000 },
  high: { label: "高", pixelRatio: 1, nearRadius: 2450, farRadius: 6400, terrainLevels: 7, terrainGrid: 112, cloudSteps: 9, oceanDetail: 3, rainCount: 7500, trafficCount: 36, npcCount: 58, shadows: true, shadowSize: 2048, shadowRadius: 66, bloom: true, treeDensity: 0.82, viewDistance: 50000 },
  ultra: { label: "极高", pixelRatio: 1.2, nearRadius: 3400, farRadius: 8200, terrainLevels: 8, terrainGrid: 144, cloudSteps: 14, oceanDetail: 3, rainCount: 12000, trafficCount: 52, npcCount: 84, shadows: true, shadowSize: 2048, shadowRadius: 72, bloom: true, treeDensity: 1, viewDistance: 68000 },
};

export const CONFIG = {
  dataBase: "/data/",
  dataFiles: ["height.bin", "landcover.bin", "roads.bin", "buildings.bin", "districts.bin"],
  cacheDb: "xialifornia-cache",
  saveDb: "xialifornia-save",
  chunkSize: 2048,
  chunkGrid: 30,
  geo: { lon0: 118.1, lat0: 24.52, timezone: 8 },
  time: {
    startDate: "2026-11-26",
    startHour: 16.6,
    secondsPerRealSecond: 30, // 1 现实秒 = 30 游戏秒
  },
  player: { walk: 2.2, run: 6.4, jump: 5.2, gravity: 16, radius: 0.38, eye: 1.62, swimDepth: 1.25 },
  camera: {
    baseSensitivity: 0.0018, // rad/px at 1.00x (controlled, smooth default)
    minSensitivity: 0.2,
    maxSensitivity: 2.5,
    defaultSensitivity: 1.0,
    stepSensitivity: 0.05,
    maxEventDeltaPx: 260,    // reject anomalous single-event pointer-lock warp spikes
    maxFrameDeltaPx: 200,    // clamp per-frame pixel delta to prevent sudden snap/flip
    lockWarmupEvents: 2,     // drop initial mousemove events right after pointer-lock acquisition
    lockWarmupMs: 65,        // reject large spikes right after pointer-lock acquisition
    pitchMin1P: -1.38,       // ~-79° (safe margin from ±π/2 gimbal singularity)
    pitchMax1P: 1.38,        // ~+79°
    pitchMin3P: -0.95,       // ~-54° (prevents camera burying underground / flipping over target)
    pitchMax3P: 1.26,        // ~+72° (keeps horizontal orbit radius clear of vertical pole)
  },
  vehicles: {
    bicycle: { name: "自行车", maxSpeed: 7.5, accel: 3.2, brake: 7, steer: 1.9, length: 1.8, width: 0.6, mode: "bike" as const },
    ebike: { name: "电动自行车", maxSpeed: 12.5, accel: 5.5, brake: 9, steer: 1.8, length: 1.8, width: 0.7, mode: "bike" as const, batteryKm: 48 },
    van: { name: "快递面包车", maxSpeed: 25, accel: 4.2, brake: 11, steer: 0.75, length: 4.6, width: 1.8, mode: "car" as const },
    car: { name: "轿车", maxSpeed: 36, accel: 6.5, brake: 13, steer: 0.8, length: 4.5, width: 1.8, mode: "car" as const },
    sports: { name: "GT-X 超级跑车", maxSpeed: 58, accel: 13.5, brake: 21, steer: 0.98, length: 4.55, width: 1.96, mode: "car" as const },
    suv: { name: "全地形越野 SUV", maxSpeed: 42, accel: 8.6, brake: 15, steer: 0.84, length: 4.9, width: 2.02, mode: "car" as const },
    boat: { name: "厦湾高速快艇", maxSpeed: 34, accel: 9.2, brake: 10, steer: 1.15, length: 6.4, width: 2.35, mode: "car" as const },
    heli: { name: "蓝天 H-135 直升机", maxSpeed: 64, accel: 16, brake: 14, steer: 1.35, length: 9.2, width: 2.8, mode: "car" as const },
  },
  fly: { tiers: [16, 55, 160, 480, 1200], boost: 3, maxAlt: 12000, minClear: 1.5, landSearch: 8000 },
  // 共享单车 / 电动车：价格为游戏模拟值，不对应任何真实运营商；停放点由真实坐标（地铁站 / 地标 / POI）吸附到 OSM 可骑行道路旁生成
  sharing: {
    bicycle: { name: "共享单车", color: 0x12c4a4, start: 1.5, includedMin: 15, blockMin: 15, perBlock: 1.5 },
    ebike: { name: "共享电动车", color: 0xff7a1a, start: 2.5, includedMin: 10, blockMin: 5, perBlock: 1 },
    outOfZoneFee: 5, minBalance: 5, dockSpacing: 280, snapDist: 140, showRadius: 520, zoneRadius: 26, autoLockDist: 400, bikesPerDock: 4, ebikesPerDock: 3,
    dockHalfLength: 3.8, dockHalfWidth: 1.15, dockCollisionHeight: 2.4,
  },
  music: { defaultVolume: 0.4, autoSwitchSec: 5, cacheMaxMB: 300 },
  metro: { cruise: 22, dwell: 9, headwaySec: 55, fare: [2, 7] as [number, number], platformDepth: 14 },
  ferry: { cruise: 13, boardWindowMin: 6, windLimit: 17 /* m/s，约 8 级风，游戏规则 */ },
  jobs: {
    courier: { base: 22, perKm: 9, timePerKm: 150, minTime: 300, lateFactor: 0.4, streakBonus: 0.12 },
    food: { base: 7, perKm: 5.5, timePerKm: 260, minTime: 420, rainBonus: 0.5, peakBonus: 0.35, streakBonus: 0.1, lunch: [11, 13.5] as [number, number], dinner: [17.5, 20] as [number, number] },
    commute: { salary: 260, lateAfter: 9 },
  },
  airport: {
    public: { t1AreaM2: 550000, northRunway: "4F", southRunway: "4E", stands: 195, paxPerYear: 45000000, cargoTonsPerYear: 750000 },
    note: "以上为公开规划参数，不代表全部设施已实际投运；航站楼、GTC 与室内为游戏模拟布局。",
  },
  attribution: "地图数据 © OpenStreetMap contributors (ODbL)",
};

export const DISTRICT_NAMES: Record<string, string> = { siming: "思明区", huli: "湖里区", jimei: "集美区", haicang: "海沧区", tongan: "同安区", xiangan: "翔安区", gulangyu: "鼓浪屿", "": "海域/市界外" };
export const DISTRICT_KEYS = ["", "siming", "huli", "jimei", "haicang", "tongan", "xiangan", "gulangyu"];
