# XIALIFORNIA / 厦利福尼亚

**A California Dream on China's Southeast Coast**

基于 OpenStreetMap 真实厦门地理数据的 3D 开放世界城市生活模拟游戏原型。浏览器运行（Three.js + React + TypeScript + Vite），覆盖思明、湖里、集美、海沧、同安、翔安六区以及鼓浪屿、大嶝岛、小嶝岛。

可以步行、骑车、开车、坐地铁、坐轮渡，可以当快递员、外卖骑手或地铁通勤族，也可以只在环岛路看日落。翔安国际机场有一套从 GTC 到登机、再到到达提取行李的完整模拟流程。

![环岛路日落](docs/screenshots/accept-04-huandao-sunset.jpg)

| | |
|---|---|
| ![台风后晚霞](docs/screenshots/accept-05-typhoon-afterglow.jpg) | ![鼓浪屿轮渡](docs/screenshots/accept-03-ferry-sailing.jpg) |
| ![地铁车厢](docs/screenshots/accept-08-metro-cabin.jpg) | ![机场候机区](docs/screenshots/accept-10-airside-lounge.jpg) |
| ![厦门双子塔夜景](docs/screenshots/model-twin-towers-night.jpg) | ![鼓浪屿八卦楼](docs/screenshots/model-bagua.jpg) |

更多截图在 [docs/screenshots/](docs/screenshots/)。

## 实机宣传片与一键重录

- **直接下载观看**：[1080p 高清原片（64.77 MB）](https://github.com/6Yolo6/Xialifornia/releases/download/v0.1.0/Xialifornia-Promo-v0.1.mp4) · [720p 轻量分享版（7.67 MB）](https://github.com/6Yolo6/Xialifornia/releases/download/v0.1.0/Xialifornia-Promo-v0.1-lite.mp4) · [离线试玩包 v0.1.0](https://github.com/6Yolo6/Xialifornia/releases/tag/v0.1.0)
- **在新主机一键生成零卡顿 60fps 宣传片**（需已安装 Node.js 20.11+、Python 3.10+、FFmpeg 与 Chrome/Edge；若缺少 `frontend/public/data/` 地图包会自动从 Release 拉取）：
  - **Windows**：直接双击 `tools\promo\一键生成宣传片.bat`，或在终端执行：
    ```powershell
    powershell -ExecutionPolicy Bypass -File tools\promo\run_promo.ps1 -Mode frame-step -Fps 60 -Quality ultra
    ```
  - **macOS / Linux**：
    ```bash
    bash tools/promo/run_promo.sh frame-step 60 ultra
    ```
  - Windows 启动入口使用 ASCII 批处理，中文菜单在 UTF-8 BOM 编码的 PowerShell 脚本中显示，兼容系统自带的 Windows PowerShell 5.1。保存该 `.ps1` 时请保留 UTF-8 BOM。
  - 可先执行 `powershell -NoProfile -ExecutionPolicy Bypass -File tools\promo\run_promo.ps1 -CheckOnly` 检查基础工具。FFmpeg 可加入 PATH，也可将 `ffmpeg.exe` 和 `ffprobe.exe` 放在 `tools/promo/work/ffmpeg/bin/`，脚本会自动使用。
  - 支持两种录制模式：`frame-step`（逐帧采集并按指定帧率编码，生成耗时取决于本机性能）与 `realtime`（高配独显实时 60fps 极速录屏）。成片输出到 `docs/promo/`。

> 这是一个可玩的原型，不是成品。哪些做完了、哪些没做、哪些内容不是真实数据，见 [docs/development-plan.md](docs/development-plan.md) 和 [docs/data-sources.md](docs/data-sources.md)。

## 运行

需要 Node.js 20 以上（开发用的是 24）和一个支持 WebGL2 的浏览器（Chrome / Edge）。

```powershell
cd frontend
npm install
npm run dev
```

打开 http://127.0.0.1:5173/ 。

生产构建与本地预览：

```powershell
npm run build      # 先做 tsc 类型检查，再打包到 frontend/dist
npm run preview    # http://127.0.0.1:4173/
```

**注意**：游戏运行需要 `frontend/public/data/` 下的地图数据包（约 22 MB，7 个文件）。这个目录被 `.gitignore` 忽略，全新克隆后要先按下一节生成一次。

## 重建地图数据

数据管线在 `tools/gis/`，Python 3.10。全部脚本不带参数，路径固定在 `tools/gis/xl_common.py`。

```powershell
# 1. 下载 OSM 数据（约 43 MB）到 data/osm/fujian-latest.osm.pbf
#    https://download.geofabrik.de/asia/china/fujian.html

# 2. Python 环境
python -m venv tools\.venv
tools\.venv\Scripts\pip install -r tools\requirements.txt

# 3. 依次运行（每一步都依赖前一步的输出）
$py = "tools\.venv\Scripts\python"
& $py -X utf8 tools\gis\extract_osm.py       # PBF → 厦门范围的道路、建筑、水系、POI、地铁、轮渡
& $py -X utf8 tools\gis\fetch_terrain.py     # 下载 81 张地形瓦片（需要网络）
& $py -X utf8 tools\gis\stage_terrain.py     # 高程 + 陆海 + 地表 → height.bin / landcover.bin / ground.jpg
& $py -X utf8 tools\gis\stage_roads.py       # 路网 → roads.bin
& $py -X utf8 tools\gis\stage_buildings.py   # 建筑 → buildings.bin
& $py -X utf8 tools\gis\fetch_wikidata.py    # 地标坐标核对（需要网络）
& $py -X utf8 tools\gis\fetch_ferry.py       # 轮渡官网时刻快照（需要网络）
& $py -X utf8 tools\gis\stage_city.py        # 行政区、POI、地标、地铁、轮渡、机场 → city.json / districts.bin
```

输出写到 `frontend/public/data/`。游戏首次加载后把 5 个二进制数据包缓存到 IndexedDB（`xialifornia-cache`），以 `city.json` 里的 `generatedAt` 为版本，重建数据后会自动失效。

想更新轮渡时刻，只需重跑 `fetch_ferry.py` 和 `stage_city.py`。

## 重建 Blender 3D 模型（可选）

仓库已随附 **46 个**由 Blender 5.1.1 生成的高精度 PBR GLB 模型（`frontend/public/models/`，34 组全市六区一岛地标/跨海大桥/铁水空枢纽 + 8 款载具与玩家角色 + 4 套全城多职业群演 NPC，内嵌程序化 BaseColor / Roughness / Normal / 夜间 Emissive 贴图，总计 **195,498 三角面、约 9.70 MB**），直接运行游戏无需安装 Blender。如需修改或重新导出：

```powershell
& "E:\Steam\steamapps\common\Blender\blender.exe" --background --python tools\buildings\build_landmarks.py
& "E:\Steam\steamapps\common\Blender\blender.exe" --background --python tools\assets\build_vehicles.py
& "E:\Steam\steamapps\common\Blender\blender.exe" --background --python tools\assets\build_npcs.py
```

- 地标、跨海大桥与铁水空枢纽模型（34 组，覆盖厦门六区一岛全境）：
  - **思明区**：世茂海峡大厦（双子塔）、厦门绿发新时代广场（340 m）、南普陀寺大雄宝殿与万寿塔、胡里山炮台（克虏伯大炮）、厦门大学嘉庚主楼群（颂恩楼）、厦门国际会展中心、中山路步行街南洋骑楼牌坊与街群、演武大桥观景平台、沙坡尾避风坞与艺术西区、曾厝垵文创村牌坊、厦门火车站（白鹭展翅南站房与钟塔）、环岛路椰风寨海滨冲浪风帆广场、厦利福尼亚滨海观景亭（复用于 10 处观景点）。
  - **湖里区**：五缘湾帆船港、五缘湾湿地公园水上木栈道迷宫与黑天鹅观鸟亭、东渡邮轮中心厦鼓码头海浪候船大厅。
  - **鼓浪屿**：八卦楼（风琴博物馆）、日光岩巨石与顶亭、三丘田码头南洋红砖候船亭与海滨大钢琴雕塑、菽庄花园四十四桥与钢琴博物馆听涛轩。
  - **集美区**：集美学村南薰楼、集美龙舟池水榭与竞渡龙舟群、园博苑杏林阁七重檐汉唐宝塔、厦门北站闽南双曲燕尾飞翼高铁站房。
  - **海沧区**：海沧湾公园海岸双帆拱门与滨海玻璃咖啡驿站。
  - **同安区**：同安梵天寺千年古刹与宋代八角花岗岩婆罗门佛塔、同安影视城太和殿皇宫红墙金瓦建筑群。
  - **翔安区**：翔安国际机场 T1 闽南三叠重檐大屋顶、95 m“白鹭”空管塔台与 GTC 综合交通中心双曲飞翼大屋顶。
  - **五座跨海大桥全覆盖**：厦门大桥、海沧大桥、集美大桥、杏林大桥、翔安大桥。
- 全城植被升级：环岛路双层 14 叶弯干椰树 + 全城阔叶行道树全面升级为**厦门市树凤凰木**（火红伞状花冠）与**闽南大榕树**（板根分叉树干、垂挂气根与多层次绿冠），以及双层柔化山地林冠。
- 载具与角色模型（8 款）：轿跑、快递面包车、电动自行车（含可切换外卖箱）、自行车、鼓浪屿双层轮渡、双发窄体客机、厦门地铁“白鹭号”流线型 4 编组列车（动态按 1/2/3/4/6 号线染色）、现代滨海风玩家角色（带肩/髋关节骨骼层级，兼容步行/奔跑/骑行姿态）。
- 全城多职业 PBR 群演 NPC（4 套，`InstancedMesh` 四池合批）：滨海游客/休闲市民（草帽/墨镜/珊瑚衬衫/斜挎包）、地铁上班族/通勤白领（西装/领带/公文包与背包）、外卖骑手/快递员（头盔/亮黄反光工装/保温配送箱）、机场与枢纽工作人员（大檐帽/荧光安全马甲/对讲机）。

## 操作

### 基础

| 按键 | 作用 |
|---|---|
| WASD | 移动；在车上是油门、刹车、转向 |
| 鼠标 | 镜头（点击画面锁定指针） |
| 滚轮 | 镜头距离 |
| Shift | 奔跑；乘坐地铁、轮渡、航班时按住快进 |
| Space | 跳跃 |
| E | 交互、上下车 |
| F | 互动、景点打卡 |
| V | 第一人称 / 第三人称 |
| G | 导航辅助驾驶；在机场室内是步行引导 |
| M | 全市地图 |
| Tab | 职业与任务 |
| P | 手机 |
| F2 | 天气、时间、季节控制面板 |
| F3 | 性能监测 |
| Esc | 菜单 / 关闭面板 |

### 自由飞行与地图瞬移

- **F4** 起飞，再按一次就地降落（下方是海面或建筑时，会落到 5 km 内最近的步行可达位置）。
- 飞行中 WASD 平移，鼠标转向，**Space** 上升，**C** 或 **Q** 下降，**Shift** 三倍速。
- 滚轮或数字键 **1–4** 切换速度档：12 / 40 / 120 / 360 m/s。
- 打开地图（M），点任意位置或景点，选"瞬移到此处"；也可以选"飞到上空俯瞰"。瞬移和飞行不消耗游戏时间与金钱，乘坐地铁、轮渡、航班或在机场室内流程中不可用。

### 共享单车 / 共享电动车

- 停放点分布在地铁站、景点和商业点附近的路边（青色是单车，橙色是电动车），地图上有图标。
- 走到车旁按 **E** 扫码解锁，还车时从游戏资金里扣费（资金不足 ¥5 不能解锁）。
- 骑到任意停放点内按 **E** 还车结算；下车后按 **F** 可以就地锁车，不在停放点内加收调度费 ¥5。
- 计费是游戏模拟值，不对应任何真实运营商：单车 ¥1.5 起（含 15 分钟），之后每 15 分钟 ¥1.5；电动车 ¥2.5 起（含 10 分钟），之后每 5 分钟 ¥1。

### 背景音乐

- **K** 播放 / 暂停，**L** 下一首。点屏幕底部快捷栏的"音乐"（或 Esc 菜单里的"音乐播放器"）打开面板，可以选曲、调音量。
- 内置 5 首曲目由 WebAudio 实时合成（环岛路日光、黄金时刻、鹭岛夜色、琴岛漫步、雨天窗边），默认按时间、天气和所在区域自动切换。
- **本地音乐**：在音乐面板的"本地音乐"一栏选择自己的音频文件或整个文件夹（能否播放取决于浏览器的解码支持，Chrome / Edge 支持 mp3、m4a、ogg、opus、wav、flac）。文件只在本机浏览器里读取，不会上传；总大小 300 MB 以内时歌单会存进 IndexedDB，下次打开还在。

### 职业

按 Tab 打开职业面板接单。

- **快递员**：到网点装货，开面包车按导航送到收件人手里。
- **外卖骑手**：骑电动车到店取餐、送达。有午晚高峰和雨天加价，恶劣天气停止派单，电动车有电量。
- **地铁通勤**：起床、看工作地点、走到地铁站、刷卡进站、候车、乘车（需要时换乘）、出站、打卡。

### 机场

机场面板里有两种情景，默认是第一种：

- **建设及转场观察模式**：翔安机场处于投运准备阶段，航站楼和 GTC 不办理业务，地铁机场延伸段不开放。
- **正式投运模拟模式**：游戏假设的未来运营场景，可以走完出发和到达全流程。

## 测试

自动化测试用 puppeteer-core 驱动本机 Chrome，在真实浏览器里运行游戏并截图。验收脚本调用的是和按键相同的游戏逻辑，并不发送物理按键（细节和局限见 [docs/architecture.md](docs/architecture.md) 第 11 节）。先启动 `npm run dev`，然后：

```powershell
cd frontend
npm run test:e2e              # 10 项验收 + 地理、分块、UI 检查，约 30 分钟
node tests/e2e.mjs ferry      # 只跑一项：drive bridge ferry sunset weather courier food metro gtc flight geo world ui
node tests/features.mjs       # 自由飞行、共享单车、音乐（用真实键盘事件）
node tests/keys-metro.mjs     # 用真实键盘事件走一遍地铁乘车流程，打印每步状态
node tests/models.mjs         # 全部 46 个 Blender PBR 地标/枢纽/载具/角色/群演 NPC 加载校验与多角度截图
```

- 结果写入 `docs/acceptance-report.json` 和 `docs/features-report.json`，截图写入 `docs/screenshots/`。
- 环境变量：`XL_URL`（默认 `http://127.0.0.1:5173/`）、`CHROME_PATH`、`XL_QUALITY`（low / medium / high / ultra）。
- 测试运行期间不要改 `frontend/src` 下的文件，热更新会刷新页面并让用例失败。

## 目录

```text
frontend/src/            游戏源码（game、world、city、weather、ocean、vehicles、characters、ai、airport、metro、ferry、jobs、missions、ui）
frontend/public/models/  Blender 5.1 导出的 46 组重点地标、枢纽、载具与多职业群演 NPC GLB 模型及 manifest
frontend/tests/          自动化验收脚本
tools/gis/               地图数据处理管线（Python）
tools/buildings/         Blender 地标建模脚本（bl_kit.py、build_landmarks.py、build_landmarks_ext.py）
tools/assets/            Blender 载具与群演 NPC 建模脚本（build_vehicles.py、build_npcs.py）
data/                    原始数据与中间产物（大文件不入库）
docs/                    文档、验收报告、截图
```

## 文档

- [docs/architecture.md](docs/architecture.md)：架构、坐标系、数据包格式、各系统说明
- [docs/data-sources.md](docs/data-sources.md)：每项数据的来源、版本，以及哪些内容不是真实数据
- [docs/licenses.md](docs/licenses.md)：许可、署名义务和待办
- [docs/development-plan.md](docs/development-plan.md)：各阶段进度、验收结果、未完成事项

## 数据署名

地图数据 © OpenStreetMap contributors，依据 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 使用。地形来自 Mapzen Terrain Tiles（SRTM / GMTED2010 courtesy of the U.S. Geological Survey；ETOPO1 © NOAA）。完整说明见 [docs/licenses.md](docs/licenses.md)。

游戏里的机场室内布局、航班、轮渡班次、共享单车和大量填充建筑是模拟内容，不代表现实，不能用于真实出行。
