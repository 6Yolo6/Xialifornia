import json
import shutil
import stat
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "frontend" / "dist"
RELEASE_ROOT = ROOT / "release"
VERSION = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))["version"]
PKG_NAME = f"Xialifornia-Playtest-v{VERSION}"
PKG_DIR = RELEASE_ROOT / PKG_NAME
ZIP_PATH = RELEASE_ROOT / f"{PKG_NAME}.zip"

BAT_CONTENT = (
    "@echo off\r\n"
    "title XIALIFORNIA Playtest Server\r\n"
    "powershell -NoProfile -ExecutionPolicy Bypass -File \"%~dp0launch_server.ps1\" %*\r\n"
    "if errorlevel 1 (\r\n"
    "    echo.\r\n"
    "    echo Failed to start local server. See the error message above.\r\n"
    "    pause\r\n"
    ")\r\n"
)

PS1_CONTENT = r'''param(
    [int]$Port = 18080,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {}

$wwwRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "www"))
$indexFile = Join-Path $wwwRoot "index.html"
if (-not (Test-Path -LiteralPath $indexFile)) {
    Write-Host "[错误] 未找到游戏文件：$indexFile" -ForegroundColor Red
    Write-Host "请确认已完整解压压缩包，再双击启动。" -ForegroundColor Yellow
    exit 1
}

$mimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".htm"  = "text/html; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".mjs"  = "application/javascript; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".bin"  = "application/octet-stream"
    ".glb"  = "model/gltf-binary"
    ".gltf" = "model/gltf+json"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".png"  = "image/png"
    ".webp" = "image/webp"
    ".svg"  = "image/svg+xml"
    ".ico"  = "image/x-icon"
    ".wasm" = "application/wasm"
    ".txt"  = "text/plain; charset=utf-8"
    ".woff2"= "font/woff2"
}

$listener = $null
$boundPort = $null

for ($p = $Port; $p -lt ($Port + 20); $p++) {
    $candidate = New-Object System.Net.HttpListener
    $candidate.Prefixes.Add("http://127.0.0.1:$p/")
    try {
        $candidate.Start()
        $listener = $candidate
        $boundPort = $p
        break
    } catch {
        try { $candidate.Close() } catch {}
    }
}

if ($null -eq $listener) {
    Write-Host "[错误] 无法绑定本地端口 $Port..$($Port + 19)，请检查端口占用或系统权限。" -ForegroundColor Red
    exit 1
}

$url = "http://127.0.0.1:$boundPort/"
Write-Host ""
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  XIALIFORNIA / 厦利福尼亚  试玩测试版已启动" -ForegroundColor Green
Write-Host "  游戏地址: $url" -ForegroundColor Yellow
Write-Host "  游玩期间请保持此窗口开启；按 Ctrl+C 或关闭窗口停止" -ForegroundColor Gray
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host ""

if (-not $NoBrowser) {
    try {
        Start-Process $url
    } catch {
        Write-Host "未能自动打开浏览器，请手动复制上方地址到 Chrome / Edge 打开。" -ForegroundColor Yellow
    }
}

$wwwRootPrefix = $wwwRoot.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar

try {
    while ($listener.IsListening) {
        $contextTask = $listener.GetContextAsync()
        while (-not $contextTask.AsyncWaitHandle.WaitOne(200)) {
            if (-not $listener.IsListening) { break }
        }
        if (-not $listener.IsListening) { break }

        $context = $null
        try {
            $context = $contextTask.GetAwaiter().GetResult()
        } catch {
            continue
        }

        $request = $context.Request
        $response = $context.Response
        try {
            $rawPath = $request.Url.AbsolutePath
            $decodedPath = [System.Uri]::UnescapeDataString($rawPath)
            if ([string]::IsNullOrWhiteSpace($decodedPath) -or $decodedPath -eq "/") {
                $relPath = "index.html"
            } else {
                $relPath = $decodedPath.TrimStart('/')
                if ($relPath.EndsWith("/")) {
                    $relPath = $relPath + "index.html"
                }
            }

            $relFsPath = $relPath -replace '/', [System.IO.Path]::DirectorySeparatorChar
            $fullPath = [System.IO.Path]::GetFullPath((Join-Path $wwwRoot $relFsPath))

            $isInside = $fullPath.Equals($wwwRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
                        $fullPath.StartsWith($wwwRootPrefix, [System.StringComparison]::OrdinalIgnoreCase)

            if (-not $isInside) {
                $response.StatusCode = 403
                $msg = [System.Text.Encoding]::UTF8.GetBytes("403 Forbidden")
                $response.ContentType = "text/plain; charset=utf-8"
                $response.ContentLength64 = $msg.Length
                if ($request.HttpMethod -ne "HEAD") {
                    $response.OutputStream.Write($msg, 0, $msg.Length)
                }
            } elseif (Test-Path -LiteralPath $fullPath -PathType Leaf) {
                $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
                $contentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
                $fileInfo = New-Object System.IO.FileInfo($fullPath)

                $response.StatusCode = 200
                $response.ContentType = $contentType
                $response.Headers["Cache-Control"] = "no-cache"
                $response.ContentLength64 = $fileInfo.Length

                if ($request.HttpMethod -ne "HEAD") {
                    $fs = [System.IO.File]::OpenRead($fullPath)
                    try {
                        $fs.CopyTo($response.OutputStream)
                    } finally {
                        $fs.Dispose()
                    }
                }
            } else {
                $response.StatusCode = 404
                $msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $decodedPath")
                $response.ContentType = "text/plain; charset=utf-8"
                $response.ContentLength64 = $msg.Length
                if ($request.HttpMethod -ne "HEAD") {
                    $response.OutputStream.Write($msg, 0, $msg.Length)
                }
            }
        } catch {
            # Ignore client disconnect / broken pipe during streaming
        } finally {
            try { $response.OutputStream.Close() } catch {}
            try { $response.Close() } catch {}
        }
    }
} finally {
    try { $listener.Stop() } catch {}
    try { $listener.Close() } catch {}
    Write-Host "本地服务已停止。" -ForegroundColor Gray
}
'''.replace("\r\n", "\n").replace("\n", "\r\n")

SH_CONTENT = """#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
WWW_DIR="$DIR/www"

if [ ! -f "$WWW_DIR/index.html" ]; then
  echo "[Error] www/index.html not found. Please unzip the full archive first."
  exit 1
fi

PY_BIN=""
if command -v python3 >/dev/null 2>&1; then
  PY_BIN="python3"
elif command -v python >/dev/null 2>&1; then
  PY_BIN="python"
else
  echo "[Error] Python 3 is required on macOS/Linux (or deploy the www/ folder to any static web server)."
  exit 1
fi

PORT="$($PY_BIN - <<'PY'
import socket
for p in range(18080, 18100):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", p))
            print(p)
            break
        except OSError:
            pass
PY
)"

if [ -z "$PORT" ]; then
  echo "[Error] No free port found in 18080..18099."
  exit 1
fi

URL="http://127.0.0.1:${PORT}/"
echo "====================================================="
echo "  XIALIFORNIA / 厦利福尼亚 试玩测试版已启动"
echo "  游戏地址: ${URL}"
echo "  按 Ctrl+C 停止本地服务"
echo "====================================================="

if command -v open >/dev/null 2>&1; then
  (sleep 1 && open "$URL") >/dev/null 2>&1 &
elif command -v xdg-open >/dev/null 2>&1; then
  (sleep 1 && xdg-open "$URL") >/dev/null 2>&1 &
fi

exec "$PY_BIN" -m http.server "$PORT" --bind 127.0.0.1 --directory "$WWW_DIR"
"""

README_TXT = """======================================================
  XIALIFORNIA / 厦利福尼亚  试玩测试版 (v{version})
  基于真实厦门地理数据的 3D 开放世界城市生活 & GTA 沙盒原型
======================================================

【一、如何启动（无需安装任何环境）】
1. 请先将整个压缩包完整解压到本地文件夹（不要直接在压缩软件里双击运行）。
2. Windows 用户：
   - 直接双击「双击开始游戏.bat」。
   - 保持弹出的命令行窗口不要关闭，浏览器会自动打开 http://127.0.0.1:18080/。
   - 如未自动弹出浏览器，复制黑框里的网址到 Chrome / Edge 打开即可。
3. macOS / Linux 用户：
   - 在终端执行：chmod +x start_mac_linux.sh && ./start_mac_linux.sh
4. 线上静态托管（可选）：
   - 如需发链接给多人远程试玩，直接将本目录内的「www」文件夹部署到任意静态托管平台
     （Vercel / Netlify / Cloudflare Pages / Nginx 等）即可在线访问。

【二、运行环境建议】
- 推荐使用最新版 Chrome 或 Microsoft Edge 浏览器，并确保开启浏览器硬件加速（WebGL2）。
- 首次进入游戏会加载并缓存约 22 MB 厦门全境地图数据到浏览器 IndexedDB，通常需 3~8 秒；
  再次打开会秒进。
- 如电脑核显帧率偏低，可按 Esc 打开「设置」调低画质档位；按 F3 可查看实时帧率与渲染统计。

【三、核心操作指南】
- 基础移动：W / A / S / D 移动，Shift 加速/冲刺，鼠标拖拽或锁定视角观察
- 交互与上车：E 上/下车、进出室内、征用路边社会车辆、打卡/交互
- 车辆驾驶：W / S 油门刹车，A / D 转向，Space 手刹漂移，H 喇叭，G 导航辅助驾驶
- 直升机 / 跳伞：Space 爬升，C / Ctrl 下降，W / A / S / D 飞行，空中按 F 跳伞，落地按 E 离机
- 游艇快艇：W / S 推进倒车，A / D 掌舵，Shift 冲刺，E 离艇
- 常用快捷键：
  [M]   全市交互地图（可点击任意地点、地标或景点一键瞬移/设导航）
  [F6]  GTA 沙盒面板（切换休闲/沙盒模式、4S 豪车展厅改色刷车、海陆空竞速与押运任务）
  [F4]  自由飞行模式（最高 12,000 米俯瞰厦门六区一岛全景，再按 F4 就地降落）
  [Tab] 职业模拟（快递员 / 外卖骑手 / 地铁通勤族）
  [F2]  实时天气与时间切换（晴日、日落火烧云、紫霞、暴雨台风等）
  [P]   手机面板
  [K/L] 背景音乐开关 / 切歌（被通缉时自动切入紧张追逐配乐）
  [F3]  性能与渲染监控（FPS / Draw Calls / HLOD）
  [Esc] 暂停菜单 / 画质与声音设置

【四、推荐测试亮点】
1. 环岛路日落与海滨风光：选择「自由探索」模式，沿环岛路骑行或按 F2 切换火烧云/日落。
2. 山海健康步道林海线：按 M 打开地图，瞬移至「盼归塔」「万石沧海（大面筋）」「上李水库公园」打卡观景。
3. GTA 沙盒 & 警匪追逐：按 F6 开启 GTA 沙盒，去 4S 展厅试驾跑车/SUV/快艇/直升机，体验飙车赛、
   5 星警车追击（拉开距离或拐入街巷可进入 7.5 秒消星倒计时）与高空跳伞。
4. 全城交通与万米高空：体验厦门地铁、鼓浪屿轮渡、翔安国际机场完整乘机流程，或按 F4 飞升至高空
   欣赏 60×60 km 厦门全岛及岛外城市群天际线。

祝试玩愉快！欢迎反馈任何 Bug、穿模或玩法体验建议。
""".replace("\r\n", "\n").replace("\n", "\r\n")


def main() -> int:
    if not DIST_DIR.is_dir() or not (DIST_DIR / "index.html").is_file():
        print(f"[ERROR] Missing frontend/dist build at {DIST_DIR}. Run `npm run build` first.", file=sys.stderr)
        return 1

    RELEASE_ROOT.mkdir(parents=True, exist_ok=True)
    if PKG_DIR.resolve().parent != RELEASE_ROOT.resolve() or not PKG_DIR.name.startswith("Xialifornia-Playtest-v"):
        raise ValueError("Unexpected release directory")
    if PKG_DIR.exists():
        shutil.rmtree(PKG_DIR)
    PKG_DIR.mkdir(parents=True, exist_ok=True)

    www_dest = PKG_DIR / "www"
    shutil.copytree(DIST_DIR, www_dest)

    (PKG_DIR / "双击开始游戏.bat").write_bytes(BAT_CONTENT.encode("ascii"))
    (PKG_DIR / "launch_server.ps1").write_bytes(PS1_CONTENT.encode("utf-8-sig"))
    (PKG_DIR / "start_mac_linux.sh").write_bytes(SH_CONTENT.encode("utf-8"))
    (PKG_DIR / "游玩说明.txt").write_bytes(README_TXT.replace("{version}", VERSION).encode("utf-8-sig"))

    if ZIP_PATH.exists():
        ZIP_PATH.unlink()

    file_count = 0
    total_raw_bytes = 0
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for path in sorted(PKG_DIR.rglob("*")):
            if path.is_dir():
                continue
            rel = path.relative_to(RELEASE_ROOT).as_posix()
            data = path.read_bytes()
            total_raw_bytes += len(data)
            file_count += 1

            st = path.stat()
            mtime = time.localtime(st.st_mtime)[:6]
            zinfo = zipfile.ZipInfo(rel, date_time=mtime)
            zinfo.compress_type = zipfile.ZIP_DEFLATED
            zinfo.flag_bits |= 0x800
            if path.name == "start_mac_linux.sh":
                zinfo.external_attr = (stat.S_IFREG | 0o755) << 16
            else:
                zinfo.external_attr = (stat.S_IFREG | 0o644) << 16
            zf.writestr(zinfo, data)

    zip_mb = ZIP_PATH.stat().st_size / (1024 * 1024)
    raw_mb = total_raw_bytes / (1024 * 1024)
    print(f"Packaged {file_count} files ({raw_mb:.2f} MB uncompressed) -> {ZIP_PATH} ({zip_mb:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
