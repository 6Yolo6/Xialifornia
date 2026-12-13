<#
.SYNOPSIS
  XIALIFORNIA 厦利福尼亚 · 一键宣传片生成脚本（Windows）
.DESCRIPTION
  在新主机拉取仓库后直接运行即可：
  1. 自动检测 Node.js / Python / FFmpeg / Chrome 或 Edge；
  2. 若缺少 6 个地图文件，自动从 GitHub Release v0.2.0 下载并补齐；
  3. 自动安装前端依赖并构建 frontend/dist，自动配置 Python venv（Pillow/numpy/scipy）；
  4. 支持 frame-step（固定模拟步长逐帧锁帧）与 realtime（高配 GPU 实时录屏）两种模式；
  5. 按 frontend/package.json 版本输出 1080p 原片与 720p 分享版。
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\promo\run_promo.ps1
  powershell -ExecutionPolicy Bypass -File tools\promo\run_promo.ps1 -Mode frame-step -Fps 60 -Quality ultra
  powershell -ExecutionPolicy Bypass -File tools\promo\run_promo.ps1 -Mode realtime -Fps 60 -Quality ultra
#>
param(
    [ValidateSet("frame-step", "realtime")]
    [string]$Mode = "frame-step",
    [ValidateSet(30, 60)]
    [int]$Fps = 60,
    [ValidateSet("high", "ultra")]
    [string]$Quality = "ultra",
    [switch]$SkipBuild,
    [switch]$SkipSoundtrack,
    [switch]$Interactive,
    [switch]$PrepareOnly,
    [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Frontend = Join-Path $Root "frontend"
$DataDir = Join-Path $Frontend "public\data"
$VenvPy = Join-Path $Root "tools\.venv\Scripts\python.exe"
$ReleaseZipUrl = "https://github.com/6Yolo6/Xialifornia/releases/download/v0.2.0/Xialifornia-Playtest-v0.2.zip"
$ReleaseZipSha256 = "0c27eb8dcecbdb87555ba0cce69af9bac53bccc7b5e3197b74254b2e80b2caf9"
$MapFiles = @("city.json", "height.bin", "landcover.bin", "roads.bin", "buildings.bin", "districts.bin")
$MapAssets = @($MapFiles + "ground.jpg")
$ScreenshotFiles = @(
    "accept-03-ferry-sailing.jpg",
    "accept-08-metro-cabin.jpg",
    "model-xiangan-t1.jpg",
    "upgrade-02-huandao-bikeway-golden.jpg",
    "model-bagua.jpg",
    "upgrade-09-health-trail-linhai.jpg",
    "p1_p4_04_gta_sports_wanted.jpg",
    "gta_heli_checkpoint.jpg",
    "v0.3-towers.jpg",
    "v0.3-baicheng.jpg",
    "upgrade-12-sky-bikeway.jpg",
    "v0.3-showroom.jpg",
    "v0.3-skyline.jpg"
)
$PackageJson = Get-Content -LiteralPath (Join-Path $Frontend "package.json") -Raw | ConvertFrom-Json
$PromoVersion = [string]$PackageJson.version
if ($PromoVersion -notmatch '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$') {
    throw "frontend/package.json 中的版本号无效: $PromoVersion"
}

if ($Interactive) {
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host "  XIALIFORNIA 厦利福尼亚 · 一键生成 1080p 宣传片" -ForegroundColor Yellow
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "  请选择录制模式（直接回车默认选 [1]）："
    Write-Host "  [1] 逐帧 60fps + Ultra 画质（推荐，生成时间取决于本机性能）"
    Write-Host "  [2] GPU 实时 60fps + Ultra 画质（需充足的 GPU 性能）"
    Write-Host "  [3] 逐帧 30fps + High 画质（省时）"
    do {
        $Selection = (Read-Host "请输入选项 [1/2/3]").Trim()
        if ($Selection -notin @("", "1", "2", "3")) {
            Write-Host "请输入 1、2 或 3。" -ForegroundColor Yellow
        }
    } while ($Selection -notin @("", "1", "2", "3"))
    $Mode = "frame-step"
    $Fps = 60
    $Quality = "ultra"
    if ($Selection -eq "2") { $Mode = "realtime" }
    if ($Selection -eq "3") { $Fps = 30; $Quality = "high" }
    Write-Host ""
}

# 本机便携版 FFmpeg 不需要修改系统 PATH。
$FfmpegBin = Join-Path $Root "tools\promo\work\ffmpeg\bin"
if (Test-Path -LiteralPath (Join-Path $FfmpegBin "ffmpeg.exe")) {
    $env:PATH = "$FfmpegBin;$env:PATH"
}
$Npm = if ($env:OS -eq "Windows_NT") { "npm.cmd" } else { "npm" }

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  XIALIFORNIA 厦利福尼亚 · 一键宣传片生成流水线" -ForegroundColor Yellow
Write-Host "  版本: $PromoVersion  |  模式: $Mode  |  帧率: ${Fps}fps  |  画质: $Quality" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# 1. 基础工具检查
foreach ($tool in @("node", $Npm, "python", "ffmpeg", "ffprobe")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Host "[ERROR] 未检测到 ${tool}，请先安装并加入 PATH：" -ForegroundColor Red
        if ($tool -eq "ffmpeg" -or $tool -eq "ffprobe") {
            Write-Host "        推荐命令: winget install Gyan.FFmpeg" -ForegroundColor Yellow
        } elseif ($tool -eq "node" -or $tool -eq $Npm) {
            Write-Host "        推荐命令: winget install OpenJS.NodeJS.LTS" -ForegroundColor Yellow
        } elseif ($tool -eq "python") {
            Write-Host "        推荐命令: winget install Python.Python.3.11" -ForegroundColor Yellow
        }
        exit 1
    }
}

$NodeVersion = & node -p "process.versions.node"
if ($LASTEXITCODE -ne 0 -or [version]$NodeVersion -lt [version]"20.11.0") {
    throw "宣传片录制需要 Node.js 20.11+，当前版本: $NodeVersion"
}
& python -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)"
if ($LASTEXITCODE -ne 0) { throw "需要 Python 3.10 或更高版本。" }

$BrowserCandidates = @(
    $env:CHROME_PATH,
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$Browser = $BrowserCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
if (-not $Browser) { throw "未检测到 Chrome 或 Edge，请安装浏览器或设置 CHROME_PATH。" }
$env:CHROME_PATH = $Browser
Write-Host "  浏览器: $Browser" -ForegroundColor Cyan
if ($CheckOnly) {
    Write-Host "本机基础工具检查通过。" -ForegroundColor Green
    exit 0
}

if ($Mode -eq "frame-step" -and -not (Select-String -LiteralPath (Join-Path $Frontend "src\game\Game.ts") -Pattern '\brenderFrame\s*\(' -Quiet)) {
    throw "逐帧宣传片需要 frontend/src/game/Game.ts 提供公开 renderFrame(dtSeconds) 方法。"
}

$ScreenshotDir = Join-Path $Root "docs\screenshots"
$MissingShots = @($ScreenshotFiles | Where-Object { -not (Test-Path -LiteralPath (Join-Path $ScreenshotDir $_) -PathType Leaf) })
if ($MissingShots.Count -gt 0) {
    throw "宣传片缺少截图资源，请确认 git checkout 包含 docs/screenshots：$($MissingShots -join ', ')"
}

# 2. 地图数据目录被 .gitignore 忽略；从官方 v0.2.0 Release 补齐任一缺失文件
$MissingData = @()
foreach ($MapFile in $MapAssets) {
    $MapPath = Join-Path $DataDir $MapFile
    $MapItem = Get-Item -LiteralPath $MapPath -ErrorAction SilentlyContinue
    if (-not $MapItem -or $MapItem.Length -eq 0) {
        $MissingData += $MapFile
    }
}
if ($MissingData.Count -gt 0) {
    Write-Host "`n[1/6] 地图数据缺少 $($MissingData.Count) 个文件，正在从官方 v0.2.0 Release 补齐..." -ForegroundColor Green
    $TmpRoot = [System.IO.Path]::GetFullPath($env:TEMP)
    $TmpDir = Join-Path $TmpRoot ("xialifornia-promo-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $TmpDir | Out-Null
    try {
        $TmpZip = Join-Path $TmpDir "release.zip"
        $TmpExt = Join-Path $TmpDir "extract"
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $ReleaseZipUrl -OutFile $TmpZip -UseBasicParsing
        $ActualReleaseHash = (Get-FileHash -LiteralPath $TmpZip -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($ActualReleaseHash -ne $ReleaseZipSha256) { throw "Release v0.2.0 ZIP SHA256 不匹配: $ActualReleaseHash" }
        Expand-Archive -LiteralPath $TmpZip -DestinationPath $TmpExt
        $FoundCity = Get-ChildItem -LiteralPath $TmpExt -File -Recurse -Filter "city.json" | Select-Object -First 1
        if (-not $FoundCity) { throw "下载的 Release 压缩包中未找到 city.json" }
        $FoundData = $FoundCity.Directory.FullName
        foreach ($MapFile in $MapAssets) {
            $SourcePath = Join-Path $FoundData $MapFile
            $SourceItem = Get-Item -LiteralPath $SourcePath -ErrorAction SilentlyContinue
            if (-not $SourceItem -or $SourceItem.Length -eq 0) {
                throw "Release v0.2.0 地图包缺少有效文件: $MapFile"
            }
        }
        New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
        foreach ($MapFile in $MissingData) {
            Copy-Item -LiteralPath (Join-Path $FoundData $MapFile) -Destination (Join-Path $DataDir $MapFile) -Force
        }
        $StillMissing = @($MapAssets | Where-Object {
            $MapPath = Join-Path $DataDir $_
            $MapItem = Get-Item -LiteralPath $MapPath -ErrorAction SilentlyContinue
            -not $MapItem -or $MapItem.Length -eq 0
        })
        if ($StillMissing.Count -gt 0) { throw "地图数据未能补齐: $($StillMissing -join ', ')" }
    } finally {
        # 仅删除本次创建、且位于系统临时目录内的独立目录。
        $ResolvedTmpDir = [System.IO.Path]::GetFullPath($TmpDir)
        $TmpPrefix = $TmpRoot.TrimEnd('\') + '\'
        if ($ResolvedTmpDir.StartsWith($TmpPrefix, [System.StringComparison]::OrdinalIgnoreCase) -and
            (Split-Path -Leaf $ResolvedTmpDir) -like "xialifornia-promo-*") {
            Remove-Item -LiteralPath $ResolvedTmpDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    Write-Host "      已从 v0.2.0 自动补齐 $($MissingData -join ', ') -> $DataDir" -ForegroundColor Cyan
} else {
    Write-Host "`n[1/6] 六个地图文件与地表纹理已就绪 ($DataDir)" -ForegroundColor DarkGreen
}

# 3. 前端依赖与生产构建
Push-Location $Frontend
try {
    if (-not (Test-Path "node_modules")) {
        Write-Host "`n[2/6] 正在安装前端依赖 (npm ci)..." -ForegroundColor Green
        & $Npm ci
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
    }
    if (-not $SkipBuild -or -not (Test-Path "dist\index.html")) {
        Write-Host "`n[2/6] 正在构建前端生产包 (npm run build)..." -ForegroundColor Green
        & $Npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }
    } else {
        Write-Host "`n[2/6] 跳过构建，直接复用已有 frontend/dist" -ForegroundColor DarkGreen
    }
} finally {
    Pop-Location
}

# 4. Python 虚拟环境与图像处理依赖（Pillow / numpy / scipy）
Write-Host "`n[3/6] 检查 Python 环境与依赖 (pillow / numpy / scipy)..." -ForegroundColor Green
if (-not (Test-Path $VenvPy)) {
    python -m venv (Join-Path $Root "tools\.venv")
    if ($LASTEXITCODE -ne 0) { throw "python -m venv failed" }
}
& $VenvPy -c "import importlib.util, sys; sys.exit(int(any(importlib.util.find_spec(m) is None for m in ('PIL', 'numpy', 'scipy'))))"
if ($LASTEXITCODE -ne 0) {
    Write-Host "      正在安装 pillow numpy scipy..." -ForegroundColor Yellow
    & $VenvPy -m pip install --upgrade pip
    if ($LASTEXITCODE -ne 0) { throw "pip upgrade failed" }
    & $VenvPy -m pip install pillow numpy scipy
    if ($LASTEXITCODE -ne 0) { throw "pip install failed" }
}

if ($PrepareOnly) {
    Write-Host "地图、依赖和前端构建已就绪，未启动录制。" -ForegroundColor Green
    exit 0
}

Push-Location $Root
try {
    # 5. 实机录制 6 段 1080p 镜头
    Write-Host "`n[4/6] 启动 Chrome GPU 录制 6 段 1080p 实机镜头 ($Mode / ${Fps}fps / $Quality)..." -ForegroundColor Green
    node tools/promo/record_gameplay.mjs "--$Mode" --fps $Fps --quality $Quality
    if ($LASTEXITCODE -ne 0) { throw "record_gameplay.mjs failed" }

    # 6. 合成 116 BPM 滨海 Synthwave 原声配乐
    if (-not $SkipSoundtrack -or -not (Test-Path "tools\promo\work\soundtrack.wav")) {
        Write-Host "`n[5/6] 正在合成 116 BPM 原声配乐..." -ForegroundColor Green
        & $VenvPy tools/promo/make_soundtrack.py
        if ($LASTEXITCODE -ne 0) { throw "make_soundtrack.py failed" }
    }

    # 7. 合成 1080p 原片 + <10MB 720p 分享版
    Write-Host "`n[6/6] 正在剪辑合成终版 1080p 宣传片与 720p 轻量分享版..." -ForegroundColor Green
    & $VenvPy tools/promo/build_promo.py --fps $Fps --lite
    if ($LASTEXITCODE -ne 0) { throw "build_promo.py failed" }
} finally {
    Pop-Location
}

$OutDir = Join-Path $Root "docs\promo"
Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  全部完成！输出文件位于: $OutDir" -ForegroundColor Yellow
Get-ChildItem (Join-Path $OutDir "Xialifornia-Promo-v$PromoVersion*.mp4") | ForEach-Object {
    Write-Host ("  - {0} ({1:N2} MB)" -f $_.Name, ($_.Length / 1MB)) -ForegroundColor Cyan
}
Write-Host "============================================================" -ForegroundColor Green
