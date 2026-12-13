#!/usr/bin/env bash
set -euo pipefail

# XIALIFORNIA 一键生成 1080p 宣传片（macOS / Linux）
# 用法示例：
#   bash tools/promo/run_promo.sh                      # 默认 frame-step 60fps ultra
#   bash tools/promo/run_promo.sh realtime 60 ultra    # 高配独显实时 60fps
#   bash tools/promo/run_promo.sh frame-step 30 high   # 省时 30fps

MODE="${1:-frame-step}"
FPS="${2:-60}"
QUALITY="${3:-ultra}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
FRONTEND="$ROOT/frontend"
DATA_DIR="$FRONTEND/public/data"
VENV_PY="$ROOT/tools/.venv/bin/python"
RELEASE_ZIP_URL="https://github.com/6Yolo6/Xialifornia/releases/download/v0.2.0/Xialifornia-Playtest-v0.2.zip"
RELEASE_ZIP_SHA256="0c27eb8dcecbdb87555ba0cce69af9bac53bccc7b5e3197b74254b2e80b2caf9"
MAP_FILES=(city.json height.bin landcover.bin roads.bin buildings.bin districts.bin)
MAP_ASSETS=("${MAP_FILES[@]}" ground.jpg)
SCREENSHOT_FILES=(
  accept-03-ferry-sailing.jpg
  accept-08-metro-cabin.jpg
  model-xiangan-t1.jpg
  upgrade-02-huandao-bikeway-golden.jpg
  model-bagua.jpg
  upgrade-09-health-trail-linhai.jpg
  p1_p4_04_gta_sports_wanted.jpg
  gta_heli_checkpoint.jpg
  v0.3-towers.jpg
  v0.3-baicheng.jpg
  upgrade-12-sky-bikeway.jpg
  v0.3-showroom.jpg
  v0.3-skyline.jpg
)

case "$MODE" in frame-step|realtime) ;; *) echo "[ERROR] 模式仅支持 frame-step 或 realtime。"; exit 2 ;; esac
case "$FPS" in 30|60) ;; *) echo "[ERROR] FPS 仅支持 30 或 60。"; exit 2 ;; esac
case "$QUALITY" in high|ultra) ;; *) echo "[ERROR] 画质仅支持 high 或 ultra。"; exit 2 ;; esac

PROMO_VERSION="$(node -e 'process.stdout.write(require(process.argv[1]).version)' "$FRONTEND/package.json")"
[[ "$PROMO_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$ ]] || { echo "[ERROR] frontend/package.json 版本号无效: $PROMO_VERSION"; exit 1; }

echo "============================================================"
echo "  XIALIFORNIA 一键宣传片生成 ($MODE | ${FPS}fps | $QUALITY)"
echo "============================================================"

for cmd in node npm python3 ffmpeg ffprobe curl unzip; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "[ERROR] 缺少 $cmd，请先安装。"; exit 1; }
done
node -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<20||(major===20&&minor<11))process.exit(1)' || { echo "[ERROR] 宣传片录制需要 Node.js 20.11 或更高版本。"; exit 1; }
python3 -c 'import sys;sys.exit(0 if sys.version_info >= (3, 10) else 1)' || { echo "[ERROR] 需要 Python 3.10 或更高版本。"; exit 1; }
if [[ "$MODE" == frame-step ]]; then
  node -e 'const fs=require("node:fs");if(!/\brenderFrame\s*\(/.test(fs.readFileSync(process.argv[1],"utf8")))process.exit(1)' "$ROOT/frontend/src/game/Game.ts" || { echo "[ERROR] frame-step 需要 Game.ts 提供公开 renderFrame(dtSeconds) 方法。"; exit 1; }
fi

MISSING_SHOTS=()
for file in "${SCREENSHOT_FILES[@]}"; do
  if [[ ! -f "$ROOT/docs/screenshots/$file" ]]; then MISSING_SHOTS+=("$file"); fi
done
if ((${#MISSING_SHOTS[@]})); then
  printf '[ERROR] 宣传片缺少 docs/screenshots 文件: %s\n' "${MISSING_SHOTS[*]}"
  exit 1
fi

MISSING_MAP=()
for file in "${MAP_ASSETS[@]}"; do
  if [[ ! -s "$DATA_DIR/$file" ]]; then MISSING_MAP+=("$file"); fi
done
if ((${#MISSING_MAP[@]})); then
  echo "[1/6] 地图包缺少 ${#MISSING_MAP[@]} 个文件，从官方 v0.2.0 Release 补齐..."
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT
  curl --fail --location --silent --show-error "$RELEASE_ZIP_URL" -o "$TMP_DIR/release.zip"
  ACTUAL_RELEASE_SHA256="$(node -e 'const fs=require("node:fs"),crypto=require("node:crypto");process.stdout.write(crypto.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex"))' "$TMP_DIR/release.zip")"
  [[ "$ACTUAL_RELEASE_SHA256" == "$RELEASE_ZIP_SHA256" ]] || { echo "[ERROR] v0.2.0 Release ZIP SHA256 不匹配: $ACTUAL_RELEASE_SHA256"; exit 1; }
  unzip -q "$TMP_DIR/release.zip" -d "$TMP_DIR/ext"
  FOUND_CITY="$(find "$TMP_DIR/ext" -type f -name city.json -print | sed -n '1p')"
  [[ -n "$FOUND_CITY" ]] || { echo "[ERROR] 官方 Release 中未找到 city.json。"; exit 1; }
  FOUND_DATA="$(dirname "$FOUND_CITY")"
  for file in "${MAP_ASSETS[@]}"; do
    [[ -s "$FOUND_DATA/$file" ]] || { echo "[ERROR] v0.2.0 地图包缺少有效文件: $file"; exit 1; }
  done
  mkdir -p "$DATA_DIR"
  for file in "${MISSING_MAP[@]}"; do cp "$FOUND_DATA/$file" "$DATA_DIR/$file"; done
  for file in "${MAP_ASSETS[@]}"; do
    [[ -s "$DATA_DIR/$file" ]] || { echo "[ERROR] 地图数据补齐后仍缺少: $file"; exit 1; }
  done
  rm -rf "$TMP_DIR"
  trap - EXIT
else
  echo "[1/6] 六个地图文件与地表纹理已就绪。"
fi

cd "$FRONTEND"
[ -d node_modules ] || npm ci
npm run build

cd "$ROOT"
if [ ! -x "$VENV_PY" ]; then
  python3 -m venv "$ROOT/tools/.venv"
fi
"$VENV_PY" -c "import PIL, numpy, scipy" 2>/dev/null || "$VENV_PY" -m pip install pillow numpy scipy

echo "[4/6] 录制 6 段 1080p 实机镜头..."
node tools/promo/record_gameplay.mjs "--$MODE" --fps "$FPS" --quality "$QUALITY"

echo "[5/6] 合成 116 BPM 原声配乐..."
"$VENV_PY" tools/promo/make_soundtrack.py

echo "[6/6] 合成终版 1080p + 720p 轻量宣传片..."
"$VENV_PY" tools/promo/build_promo.py --fps "$FPS" --lite

echo "全部完成！v$PROMO_VERSION 输出位于: $ROOT/docs/promo/"
for video in "$ROOT/docs/promo/Xialifornia-Promo-v${PROMO_VERSION}"*.mp4; do
  [[ -f "$video" ]] && ls -lh "$video"
done
