# 许可与署名

本文件说明每一项外部数据和软件的许可、本项目已经做了什么来满足它，以及公开发布前还需要做什么。
它是开发团队对许可条款的理解，**不是法律意见**。公开发布前建议由懂数据许可的人复核，尤其是第 1 节和第 4 节。

项目自身的源代码目前**没有选定许可证**（仓库里没有 `LICENSE` 文件）。在选定之前，默认保留所有权利；见文末"待办"。

## 1. OpenStreetMap —— ODbL 1.0

- 数据：© OpenStreetMap contributors
- 许可：Open Database License 1.0，https://opendatacommons.org/licenses/odbl/1-0/
- 版权页：https://www.openstreetmap.org/copyright
- 获取渠道：Geofabrik 福建省提取（Geofabrik 提供下载服务，数据许可仍是 ODbL）

### 署名（已做）

游戏内以下位置显示"地图数据 © OpenStreetMap contributors (ODbL)"：

- 主菜单页脚（同时显示数据时间、路网长度、建筑数量）
- 游戏画面底部常驻的归属条
- 全市地图面板底部
- 设置面板的"数据与声明"段落（写明 ODbL 1.0、Geofabrik 提取和 replication 时间戳）
- 地铁面板、机场面板分别说明哪些内容来自 OSM

文档：README、本文件和 [data-sources.md](data-sources.md)。

### 衍生数据库的相同方式共享（需要注意）

我们的理解：

- `frontend/public/data/` 下的 `roads.bin`、`buildings.bin`、`districts.bin`、`landcover.bin`、`city.json`，以及 `data/processed/` 下的中间文件，是由 OSM 数据提取、投影、裁剪、合并得到的，属于 ODbL 所说的**衍生数据库（Derivative Database）**。
- 只要这些文件被公开提供（包括把游戏部署到公网，浏览器会下载它们），就必须按 ODbL 提供衍生数据库本身，或者提供能从原始数据重建它的全部改动 / 方法。
- 游戏画面（渲染出来的三维场景、地图面板）属于**制成品（Produced Work）**，可以用别的许可，但必须带上数据来自 OSM、按 ODbL 提供的声明。上面的署名已覆盖这一点。

已经做的：

- 生成这些文件的全部脚本在 `tools/gis/`，原始 PBF 的文件名、MD5、replication 序号记录在 data-sources.md，任何人都能按 README 的步骤重建出同样的数据。这对应 ODbL 4.6(b) 的"提供改动方法"。
- 这些数据文件本身也按 **ODbL 1.0** 提供：如果它们随项目一起分发，接收方可以在 ODbL 下使用。

**混入的非 OSM 内容**：`buildings.bin` 里的 104,602 个程序化填充体块、`city.json` 里的共享单车候选点依据、估计的轮渡航线、机场概念布局，是我们的程序以 OSM 的用地和道路为输入生成的。我们把它们视为衍生数据库的一部分，一并按 ODbL 提供，不单独主张别的许可。

### 不得做的事

- 不得在 OSM 数据上加技术限制阻止他人按 ODbL 使用。
- 不得把程序化填充体块或模拟布局说成是 OSM 数据（游戏内和文档里都做了区分）。

## 2. 地形 —— Mapzen Terrain Tiles（AWS Open Data）

- 数据集登记页：AWS Open Data Registry "Terrain Tiles"，许可字段指向 https://github.com/tilezen/joerd/blob/master/docs/attribution.md
- 核对日期：2026-11-28（读取了上述署名文档和同仓库的 `data-sources.md`）

核对结论：

- 这是多个数据源合成的数据集，**没有单一的统一许可**，要求按实际用到的底层数据源署名，并写明"你需要自行研究每个项目的许可条款"。
- 我们取用的是 z12、厦门范围的 81 张瓦片。按该数据集文档的数据来源表，这个缩放级别和地区的陆地来自 **SRTM**，海域来自 **ETOPO1**。瓦片合成过程中低缩放级别还用到 GMTED2010。
- SRTM 和 GMTED2010 是美国政府的公有领域数据，USGS 要求在再分发和展示时注明出处。ETOPO1 由 NOAA 发布。

采用的署名（游戏设置面板"数据与声明"段落和本文件）：

> 地形高程：Mapzen Terrain Tiles（AWS Open Data）。SRTM / GMTED2010 terrain data courtesy of the U.S. Geological Survey；ETOPO1 terrain data © U.S. National Oceanic and Atmospheric Administration。

**没有核对到的**：没有逐张检查 81 张瓦片的 `X-Imagery-Sources` 响应头来确认每张的实际来源。数据源表显示中国大陆没有其他高分辨率来源，所以我们判断只有 SRTM 和 ETOPO1，但这是根据文档推断的，不是逐张验证的结果。

## 3. Wikidata —— CC0 1.0

- 用途：补充和核对少数地标坐标。
- CC0 没有署名义务；我们仍在 data-sources.md 和设置面板中注明来源。

## 4. 厦门轮渡官网（xmferry.com）—— 没有开放许可

这一项需要单独说明，因为它和上面几项性质不同：

- 该网站是企业官网，**没有声明任何开放许可**。网页内容的著作权属于厦门轮渡有限公司。
- 它是用户需求里指定的轮渡信息参考来源。我们抓取了公开网页，提取首末班时间、班次间隔、票价这些事实性信息，用来生成游戏里的模拟班次。
- `data/landmarks/ferry_official.json` 和 `city.json` 的 `ferry.notices` 里**保存了 8 条公告的正文**，游戏轮渡面板的"官网公告快照"会显示公告标题、日期、正文（每条最多 900 字）和原文链接。

我们的判断：

- 时刻和票价是事实，本身一般不受著作权保护；在本地单机使用、注明来源和抓取时间，风险较低。
- 公告正文是对方的文字表达。**如果项目要公开发布或部署到公网，应当先删掉公告正文**（数据文件和面板里都只保留标题、日期、链接），或者取得对方许可。
- 抓取是一次性的（2026-11-25），脚本 `fetch_ferry.py` 不做周期性抓取。

游戏内的处理：轮渡面板显示"官网公开网页快照 · 抓取时间 · 实际航班、票价以当日码头及售票系统公布为准"，不把快照表述为实时或官方授权数据。

## 5. 没有使用的数据源

以下来源**没有使用**，记录在此以便核查：

- Google、百度、高德、腾讯的地图瓦片、POI 接口或三维建筑数据
- 任何商业地图 API 或需要密钥的服务
- 任何第三方三维模型、贴图、字体文件、音频素材

游戏运行时不发出任何外部网络请求；所有数据都从本地 `frontend/public/data/` 读取，并缓存在浏览器 IndexedDB。

## 6. 美术与音频

- 地标、桥梁、交通枢纽、载具与人物由 Blender 脚本构建并导出到 `frontend/public/models/`。普通建筑、天空、海面与植被由游戏运行时生成。
- 主角的头、眼睛、眉毛、短发、皮肤和长袖衬衫使用 MakeHuman 的 CC0 素材。基网 [hm08](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj) 适配 [asian-male-young](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/targets/macrodetails/asian-male-young.target)，[系统素材包](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip) 中使用 young_asian_male、low-poly、brown_eye、eyebrow001、short04 和 male_casualsuit03。拟合后的源网格、贴图和袖部权重打包在 `tools/assets/commuter.blend`，由 `build_vehicles.py` 装配。 四套街头 NPC 由 `build_npcs.py` 复用同源头部与眼睛，简化后将贴图颜色烘焙到顶点。
- `frontend/public/textures/` 使用 Poly Haven 的 [CC0](https://polyhaven.com/license) 素材，包括环境反射 [Urban Street 02](https://polyhaven.com/a/urban_street_02)、路面 [Asphalt 02](https://polyhaven.com/a/asphalt_02)、棉布 [Cotton Jersey](https://polyhaven.com/a/cotton_jersey)、沙滩 [Sand 03](https://polyhaven.com/a/sand_03) 和墙面 [Rough Plaster 03](https://polyhaven.com/a/rough_plaster_03)。街景 HDR 只参与环境照明和反射。
- 背景音乐与环境音：WebAudio 实时合成，旋律、和声、节奏型为本项目原创，不包含采样或外部音频文件。
- 界面字体使用系统字体（Segoe UI、微软雅黑等），不分发字体文件。
- 玩家通过"本地音乐"功能添加的音频文件只保存在本机浏览器的 IndexedDB 中，不上传、不随项目分发；这些文件的版权由玩家自己负责。

## 7. 软件依赖

前端（`frontend/package.json`，版本取自当前 `node_modules`）：

| 包 | 版本 | 许可 |
|---|---|---|
| three | 0.170.0 | MIT |
| react / react-dom | 18.3.1 | MIT |
| vite | 5.4.21 | MIT |
| @vitejs/plugin-react | 4.7.0 | MIT |
| typescript | 5.9.3 | Apache-2.0 |
| puppeteer-core（仅测试） | 23.11.1 | Apache-2.0 |
| @types/react、@types/react-dom、@types/three | — | MIT |

数据管线（`tools/requirements.txt`，版本取自当前虚拟环境）：

| 包 | 版本 | 许可 |
|---|---|---|
| osmium (PyOsmium) | 4.3.2 | BSD-2-Clause |
| numpy | 2.2.6 | BSD-3-Clause |
| scipy | 1.15.3 | BSD-3-Clause |
| shapely | 2.1.2 | BSD-3-Clause |
| pyproj | 3.7.1 | MIT |
| pillow | 12.3.0 | MIT-CMU |

这些都是宽松许可，构建产物里只打包了 three、react、react-dom。分发构建产物时应保留它们的版权声明；目前 `vite build` 的输出没有单独生成第三方声明文件，见待办。

## 8. 商标与名称

- "厦门""鼓浪屿""翔安国际机场"等是地名和设施名，游戏里用来指代真实地点。
- 航空公司名称和航班号只用于模拟航显，航班本身是虚构的，游戏内标注"模拟航班"。
- 共享单车和共享电动车没有使用任何真实运营商的名称或标志，游戏内统一叫"共享单车""共享电动车"。车身是纯色（青绿、橙），没有刻意模仿某一家运营商。
- 本项目与上述任何机构没有关联，也没有得到它们的授权或背书。

## 待办（公开发布前）

1. 为项目源代码选定并添加 `LICENSE`。
2. 删除或取得许可：`ferry_official.json` 和 `city.json` 里的轮渡公告正文。
3. 构建时生成第三方依赖声明文件（three、react 的 MIT 声明）。
4. 逐张核对地形瓦片的 `X-Imagery-Sources`，确认署名列表完整。
5. 请熟悉 ODbL 的人复核第 1 节对衍生数据库范围的判断。
