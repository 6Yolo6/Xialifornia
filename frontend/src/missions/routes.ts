// 任务路线模板：只定义“从哪个区域的哪类设施，到哪个地标附近的哪类地址”，
// 具体起终点在运行时从 OSM POI / 建筑数据中选取，并用真实路网验证连通，不手写地址坐标。
export interface CourierTpl { id: string; name: string; depotDistrict: string; depotKind?: string; dropNear: string; dropKinds?: string[]; dropDistrict?: string }
export interface FoodTpl { id: string; name: string; pickupNear: string; dropNear: string[]; dropKinds?: string[] }
export interface CommuteTpl { id: string; name: string; from: string; to: string; note: string; needsAirport?: boolean; homeLabel?: string }

export const COURIER_ROUTES: CourierTpl[] = [
  { id: "c1", name: "湖里配送网点 → 中山路商业区", depotDistrict: "huli", dropNear: "zhongshan_road", dropKinds: ["office"] },
  { id: "c2", name: "湖里配送网点 → 沙坡尾", depotDistrict: "huli", dropNear: "shapowei" },
  { id: "c3", name: "集美物流区域 → 集美学村", depotDistrict: "jimei", dropNear: "jimei_school_village" },
  { id: "c4", name: "翔安物流区域 → 翔安新城", depotDistrict: "xiangan", dropNear: "xiangan_new_town" },
  { id: "c5", name: "海沧配送区域 → 海沧湾住宅区", depotDistrict: "haicang", dropNear: "haicang_bay_park", dropKinds: ["residential"] },
  { id: "c6", name: "机场货运区（模拟布局）→ 翔安周边配送点", depotDistrict: "xiangan", depotKind: "airport_cargo", dropNear: "dadeng", dropDistrict: "xiangan" },
];
export const FOOD_ROUTES: FoodTpl[] = [
  { id: "A", name: "路线 A · 厦大与沙坡尾", pickupNear: "shapowei", dropNear: ["xmu", "baicheng"] },
  { id: "B", name: "路线 B · 曾厝垵与环岛路", pickupNear: "zengcuoan", dropNear: ["huandao_road", "huangcuo"] },
  { id: "C", name: "路线 C · 集美学村", pickupNear: "jimei_school_village", dropNear: ["jimei_school_village", "dragon_boat_pond"], dropKinds: ["campus", "residential"] },
  { id: "D", name: "路线 D · 观音山商务区", pickupNear: "guanyinshan", dropNear: ["guanyinshan"], dropKinds: ["office", "residential"] },
  { id: "E", name: "路线 E · 五缘湾", pickupNear: "wuyuan_bay", dropNear: ["wuyuan_wetland", "wuyuan_bay"], dropKinds: ["residential"] },
];
export const COMMUTE_ROUTES: CommuteTpl[] = [
  { id: "A", name: "路线 A · 厦门北站 → 岛内工作区", from: "厦门北站", to: "吕厝", note: "1 号线跨海进岛通勤" },
  { id: "B", name: "路线 B · 五缘湾 → 城市中心", from: "五缘湾", to: "湖滨中路", note: "3 号线转 2 号线（体育中心换乘）" },
  { id: "C", name: "路线 C · 翔安机场 → 厦门火车站", from: "翔安机场", to: "厦门火车站", note: "3 号线机场延伸段（未来运营模拟）", needsAirport: true, homeLabel: "机场 GTC 地铁站" },
  { id: "D", name: "路线 D · 翔安机场 → 厦门北站", from: "翔安机场", to: "厦门北站", note: "4 号线机场接驳（未来运营模拟）", needsAirport: true, homeLabel: "机场 GTC 地铁站" },
];
export const SURNAMES = "陈林黄张李王吴刘蔡杨许郑谢洪郭邱曾廖赖周叶苏庄吕江何萧罗高潘".split("");
export const PARCELS = ["文件", "数码配件", "服饰", "图书", "茶叶礼盒", "生鲜冷链", "日用百货", "办公用品"];
export const DISHES = { cafe: ["冰美式 ×2", "拿铁与可颂", "生椰拿铁", "芝士蛋糕与手冲"], fast: ["汉堡套餐", "炸鸡桶", "薯条与可乐"], local: ["沙茶面", "海蛎煎", "花生汤与炸枣", "姜母鸭", "土笋冻", "扁食拌面", "卤面"] };
