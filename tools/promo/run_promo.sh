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

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
FRONTEND="$ROOT/frontend"
DATA_DIR="$FRONTEND/public/data"
VENV_PY="$ROOT/tools/.venv/bin/python"
RELEASE_ZIP_URL="https://github.com/6Yolo6/Xialifornia/releases/download/v0.1.0/Xialifornia-Playtest-v0.1.zip"

echo "============================================================"
echo "  XIALIFORNIA 一键宣传片生成 ($MODE | ${FPS}fps | $QUALITY)"
echo "============================================================"

for cmd in node npm python3 ffmpeg ffprobe; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "[ERROR] 缺少 $cmd，请先安装。"; exit 1; }
done

if [ ! -f "$DATA_DIR/city.json" ]; then
  echo "[1/6] 未检测到 frontend/public/data/，正在从 GitHub Release 自动拉取..."
  TMP_DIR="$(mktemp -d)"
  curl -fL "$RELEASE_ZIP_URL" -o "$TMP_DIR/release.zip"
  unzip -q "$TMP_DIR/release.zip" -d "$TMP_DIR/ext"
  FOUND_DATA="$(find "$TMP_DIR/ext" -type f -name "city.json" -exec dirname {} \; | head -n 1)"
  mkdir -p "$DATA_DIR"
  cp -R "$FOUND_DATA/"* "$DATA_DIR/"
  rm -rf "$TMP_DIR"
fi

cd "$FRONTEND"
[ -d node_modules ] || npm install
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

echo "全部完成！输出位于: $ROOT/docs/promo/"
ls -lh "$ROOT/docs/promo/"*.mp4
