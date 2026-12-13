import argparse
import json
import math
import pathlib
import re
import subprocess
import sys
import textwrap
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
PACKAGE_JSON = ROOT / "frontend" / "package.json"
VERSION = json.loads(PACKAGE_JSON.read_text(encoding="utf-8"))["version"]
if not isinstance(VERSION, str) or not re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?", VERSION):
    raise ValueError(f"Invalid frontend/package.json version: {VERSION!r}")
LANDMARK_MANIFEST = ROOT / "frontend" / "public" / "models" / "landmarks" / "manifest.json"
LANDMARK_MODEL_COUNT = sum(not model.get("reusable", False) for model in json.loads(LANDMARK_MANIFEST.read_text(encoding="utf-8"))["models"])
PARSER = argparse.ArgumentParser(description="Build the Xialifornia promo video")
PARSER.add_argument("--fps", type=int, choices=(30, 60), default=30)
PARSER.add_argument("--lite", action="store_true")
PARSER.add_argument("--assemble-only", action="store_true")
ARGS = PARSER.parse_args()
WORK = ROOT / "tools" / "promo" / "work"
CLIPS = WORK / "clips"
SHOTS = ROOT / "docs" / "screenshots"
OV_DIR = WORK / "overlays"
SEG_DIR = WORK / "segs"
OUT_DIR = ROOT / "docs" / "promo"
OUT_MP4 = OUT_DIR / f"Xialifornia-Promo-v{VERSION}.mp4"
SOUNDTRACK = WORK / "soundtrack.wav"
REQUIRED_SHOTS = (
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
    "v0.3-skyline.jpg",
)

for d in (OV_DIR, SEG_DIR, OUT_DIR):
    d.mkdir(parents=True, exist_ok=True)

W, H = 1920, 1080
FPS = ARGS.fps
BPM = 116.0
BAR = 4.0 * 60.0 / BPM  # 2.0689655 s

def _pick_font(candidates: list[str]) -> str:
    for c in candidates:
        if pathlib.Path(c).exists():
            return c
    return candidates[0]

FONT_ZH_B = _pick_font([
    "C:/Windows/Fonts/msyhbd.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
])
FONT_ZH = _pick_font([
    "C:/Windows/Fonts/msyh.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
])
FONT_EN_B = _pick_font([
    "C:/Windows/Fonts/bahnschrift.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
])
FONT_MONO = _pick_font([
    "C:/Windows/Fonts/consolab.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
])
FONT_MONO_R = _pick_font([
    "C:/Windows/Fonts/consola.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
])


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def run_ff(args: list[str], desc: str = ""):
    if desc:
        print(f"[ffmpeg] {desc}", flush=True)
    res = subprocess.run(["ffmpeg", "-y", "-loglevel", "warning", *args], capture_output=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        print(res.stderr, file=sys.stderr)
        raise RuntimeError(f"ffmpeg failed ({desc}): {res.returncode}")


def probe_duration(p: pathlib.Path) -> float:
    r0 = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
        capture_output=True, text=True,
    )
    try:
        val = float(r0.stdout.strip())
        if val > 0.5:
            return val
    except Exception:
        pass
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets",
         "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", str(p)],
        capture_output=True, text=True, check=True,
    )
    pkts = int(r.stdout.strip() or "180")
    return max(3.0, pkts / float(FPS))


def find_clip(base_name: str) -> pathlib.Path:
    mp4 = CLIPS / f"{base_name}.mp4"
    webm = CLIPS / f"{base_name}.webm"
    if mp4.exists() and webm.exists():
        return mp4 if mp4.stat().st_mtime >= webm.stat().st_mtime else webm
    if mp4.exists():
        return mp4
    if webm.exists():
        return webm
    raise FileNotFoundError(f"Missing recorded clip: {base_name}.mp4 or .webm in {CLIPS}")


def draw_rounded_box(draw: ImageDraw.ImageDraw, xy, radius, fill, outline=None, width=2):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def add_letterbox(img: Image.Image, bar_h: int = 62, alpha: int = 235):
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, bar_h], fill=(5, 9, 16, alpha))
    d.rectangle([0, H - bar_h, W, H], fill=(5, 9, 16, alpha))
    # Hairline gold-coral accent on top/bottom letterbox edge
    d.rectangle([0, bar_h - 1, W, bar_h], fill=(255, 194, 102, 48))
    d.rectangle([0, H - bar_h, W, H - bar_h + 1], fill=(255, 194, 102, 48))


def draw_glow_text(base: Image.Image, xy, text: str, fnt, fill, glow_color=(255, 145, 70, 150), glow_r=14, anchor="mm"):
    glow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.text(xy, text, font=fnt, fill=glow_color, anchor=anchor)
    glow = glow.filter(ImageFilter.GaussianBlur(glow_r))
    base.alpha_composite(glow)
    d = ImageDraw.Draw(base)
    d.text((xy[0], xy[1] + 4), text, font=fnt, fill=(0, 0, 0, 170), anchor=anchor)
    d.text(xy, text, font=fnt, fill=fill, anchor=anchor)


def make_gradient_text(text: str, fnt, c_top=(255, 224, 128), c_bot=(255, 118, 66)) -> Image.Image:
    tmp = Image.new("RGBA", (1800, 320), (0, 0, 0, 0))
    mask = Image.new("L", tmp.size, 0)
    md = ImageDraw.Draw(mask)
    md.text((900, 160), text, font=fnt, fill=255, anchor="mm")
    bbox = mask.getbbox()
    if not bbox:
        return tmp
    grad = Image.new("RGBA", tmp.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    y0, y1 = bbox[1], bbox[3]
    for y in range(y0, y1 + 1):
        u = (y - y0) / max(1, y1 - y0)
        col = tuple(int(c_top[i] * (1 - u) + c_bot[i] * u) for i in range(3)) + (255,)
        gd.line([(bbox[0], y), (bbox[2], y)], fill=col)
    grad.putalpha(mask)
    return grad.crop((bbox[0] - 20, bbox[1] - 20, bbox[2] + 20, bbox[3] + 20))


def make_title_overlay(out_path: pathlib.Path):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    # Subtle dark radial scrim behind center title for readability
    scrim = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scrim)
    sd.ellipse([240, 210, 1680, 870], fill=(4, 10, 20, 155))
    scrim = scrim.filter(ImageFilter.GaussianBlur(75))
    img.alpha_composite(scrim)

    add_letterbox(img)
    d = ImageDraw.Draw(img)

    # Top pill eyebrow
    draw_rounded_box(d, [640, 112, 1280, 158], 23, fill=(8, 18, 32, 190), outline=(255, 198, 108, 130), width=2)
    d.text((960, 135), "OPEN WORLD XIAMEN  ·  REAL OSM & DEM 3D ENGINE", font=font(FONT_EN_B, 20), fill=(255, 224, 155, 255), anchor="mm")

    # Main hero gradient title
    hero_f = font(FONT_EN_B, 142)
    gt = make_gradient_text("XIALIFORNIA", hero_f, (255, 232, 145), (255, 112, 62))
    # Glow behind hero text
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.text((960, 445), "XIALIFORNIA", font=hero_f, fill=(255, 128, 56, 155), anchor="mm")
    glow = glow.filter(ImageFilter.GaussianBlur(24))
    img.alpha_composite(glow)
    # Shadow + gradient composite
    d.text((960, 452), "XIALIFORNIA", font=hero_f, fill=(0, 0, 0, 180), anchor="mm")
    img.alpha_composite(gt, (960 - gt.width // 2, 445 - gt.height // 2))

    # Chinese title + decorative flanking bars
    d.line([(590, 565), (745, 565)], fill=(255, 186, 98, 210), width=3)
    d.line([(1175, 565), (1330, 565)], fill=(255, 186, 98, 210), width=3)
    draw_glow_text(img, (960, 565), "厦 利 福 尼 亚", font(FONT_ZH_B, 58), (255, 248, 235, 255), (255, 165, 80, 120), 10)

    # Subtitle
    draw_glow_text(img, (960, 648), "A California Dream on China's Southeast Coast", font(FONT_EN_B, 30), (218, 234, 248, 245), (40, 140, 220, 90), 8)
    draw_glow_text(img, (960, 706), "基于真实厦门地理数据的浏览器次时代 3D 开放世界", font(FONT_ZH, 26), (195, 220, 240, 230), (0, 0, 0, 120), 6)

    img.save(out_path)


def make_caption_overlay(out_path: pathlib.Path, tag: str, title: str, sub: str, badge_right: str = ""):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    add_letterbox(img)
    d = ImageDraw.Draw(img)

    # Sleek lower-left editorial glass card
    x0, y0, x1, y1 = 84, 792, 1080, 972
    draw_rounded_box(d, [x0, y0, x1, y1], 18, fill=(8, 15, 28, 188), outline=(255, 255, 255, 42), width=2)
    # Left glowing vertical bar
    d.rounded_rectangle([x0 + 18, y0 + 22, x0 + 26, y1 - 22], radius=4, fill=(255, 152, 68, 255))

    d.text((x0 + 48, y0 + 36), tag, font=font(FONT_ZH_B, 21), fill=(255, 198, 108, 255), anchor="lm")
    d.text((x0 + 48, y0 + 88), title, font=font(FONT_ZH_B, 42), fill=(248, 252, 255, 255), anchor="lm")
    d.text((x0 + 48, y0 + 140), sub, font=font(FONT_ZH, 23), fill=(188, 214, 236, 240), anchor="lm")

    if badge_right:
        bx0, by0, bx1, by1 = 1480, 96, 1836, 146
        draw_rounded_box(d, [bx0, by0, bx1, by1], 24, fill=(8, 16, 30, 185), outline=(255, 198, 108, 120), width=2)
        d.text(((bx0 + bx1) // 2, (by0 + by1) // 2), badge_right, font=font(FONT_MONO, 20), fill=(255, 224, 152, 255), anchor="mm")

    img.save(out_path)


def fit_cover(im: Image.Image, tw: int, th: int) -> Image.Image:
    sw, sh = im.size
    scale = max(tw / sw, th / sh)
    nw, nh = int(round(sw * scale)), int(round(sh * scale))
    r = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x0 = (nw - tw) // 2
    y0 = (nh - th) // 2
    return r.crop((x0, y0, x0 + tw, y0 + th))


def make_quad_collage(out_path: pathlib.Path, heading_en: str, heading_zh: str, items: list[tuple[str, str, str]]):
    """Build a crisp 2x2 showcase board from 4 real screenshots (rendered at 2112x1188 for smooth Ken Burns)."""
    cw, ch = 2112, 1188
    bg = Image.new("RGBA", (cw, ch), (7, 13, 24, 255))
    # Subtle warm/cyan ambient glow corners
    glow = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-250, -200, 950, 700], fill=(255, 120, 56, 42))
    gd.ellipse([1150, 500, 2350, 1400], fill=(42, 168, 235, 42))
    glow = glow.filter(ImageFilter.GaussianBlur(120))
    bg.alpha_composite(glow)

    d = ImageDraw.Draw(bg)
    # Header bar
    d.text((106, 62), heading_en, font=font(FONT_ZH_B, 24), fill=(255, 192, 98, 255), anchor="lm")
    d.text((106, 108), heading_zh, font=font(FONT_ZH_B, 46), fill=(246, 250, 255, 255), anchor="lm")
    d.line([(106, 144), (480, 144)], fill=(255, 152, 68, 220), width=4)

    # 2x2 grid cards
    gx0, gy0 = 106, 174
    gap = 28
    card_w = (cw - 2 * gx0 - gap) // 2
    card_h = (ch - gy0 - 82 - gap) // 2

    for idx, (fname, title_zh, tag_en) in enumerate(items):
        row, col = divmod(idx, 2)
        x = gx0 + col * (card_w + gap)
        y = gy0 + row * (card_h + gap)
        shot_im = fit_cover(Image.open(SHOTS / fname).convert("RGBA"), card_w, card_h)

        # Rounded corner mask
        mask = Image.new("L", (card_w, card_h), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, card_w, card_h], radius=20, fill=255)
        card = Image.new("RGBA", (card_w, card_h), (0, 0, 0, 0))
        card.paste(shot_im, (0, 0), mask)

        # Bottom gradient caption bar inside card
        grad = Image.new("RGBA", (card_w, 104), (0, 0, 0, 0))
        gg = ImageDraw.Draw(grad)
        for yy in range(104):
            a = int(215 * (yy / 104.0) ** 1.3)
            gg.line([(0, yy), (card_w, yy)], fill=(6, 12, 22, a))
        card.alpha_composite(grad, (0, card_h - 104))

        cd = ImageDraw.Draw(card)
        cd.rounded_rectangle([1, 1, card_w - 2, card_h - 2], radius=20, outline=(255, 255, 255, 72), width=2)
        cd.text((28, card_h - 58), title_zh, font=font(FONT_ZH_B, 30), fill=(255, 252, 245, 255), anchor="lm")
        cd.text((28, card_h - 24), tag_en, font=font(FONT_ZH_B, 19), fill=(255, 198, 110, 240), anchor="lm")

        bg.alpha_composite(card, (x, y))

    bg.convert("RGB").save(out_path, quality=95)


def source_lines(filename: str, start: str, end: str) -> list[tuple[str, str]]:
    code = (ROOT / filename).read_text(encoding="utf-8")
    begin = code.index(start)
    excerpt = textwrap.dedent(code[code.rfind("\n", 0, begin) + 1:code.index(end, begin) + len(end)])
    lines = []
    for line in excerpt.splitlines():
        kind = "kw" if line.strip().startswith(("const ", "if ", "for ", "return ")) else "fn" if "(" in line else "plain"
        lines.append((kind, line))
    return lines


def draw_code_window(base: Image.Image, box, filename: str, lines: list[tuple[str, str]]):
    x0, y0, x1, y1 = box
    d = ImageDraw.Draw(base)
    draw_rounded_box(d, [x0, y0, x1, y1], 20, fill=(10, 16, 28, 228), outline=(110, 190, 255, 105), width=2)
    # Window top bar
    d.rounded_rectangle([x0, y0, x1, y0 + 50], radius=20, fill=(17, 27, 45, 245))
    d.rectangle([x0, y0 + 30, x1, y0 + 50], fill=(17, 27, 45, 245))
    d.line([(x0, y0 + 50), (x1, y0 + 50)], fill=(255, 255, 255, 26), width=1)
    # Traffic light dots
    for i, col in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        cx = x0 + 28 + i * 24
        d.ellipse([cx - 7, y0 + 18, cx + 7, y0 + 32], fill=col)
    d.text((x0 + 112, y0 + 25), filename, font=font(FONT_MONO, 21), fill=(210, 228, 248, 245), anchor="lm")

    # Syntax-colored code lines
    palette = {
        "comment": (118, 154, 186, 235),
        "kw": (255, 154, 96, 255),
        "fn": (116, 216, 255, 255),
        "str": (152, 235, 152, 255),
        "plain": (232, 242, 252, 250),
    }
    longest = max(len(text) for _, text in lines)
    f_code = font(FONT_MONO_R, min(20, int((x1 - x0 - 80) / (longest * 0.61))))
    f_code_zh = font(FONT_ZH, 20)
    f_ln = font(FONT_MONO_R, 19)
    cy = y0 + 78
    for idx, (kind, text) in enumerate(lines, start=1):
        d.text((x0 + 22, cy), f"{idx:02d}", font=f_ln, fill=(92, 118, 146, 180), anchor="lm")
        use_f = f_code_zh if any(ord(ch) > 127 for ch in text) else f_code
        d.text((x0 + 64, cy), text, font=use_f, fill=palette.get(kind, palette["plain"]), anchor="lm")
        cy += 34


def make_code_overlay(out_path: pathlib.Path, eyebrow: str, title_zh: str, filename: str, code_lines: list[tuple[str, str]], metrics: list[tuple[str, str]]):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    # Left gradient backdrop so code is razor-sharp while right side reveals live 3D 4S showroom!
    grad = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for x in range(990):
        u = x / 990.0
        a = int(238 * (1.0 - max(0.0, (u - 0.56) / 0.44) ** 1.5))
        gd.line([(x, 0), (x, H)], fill=(6, 12, 22, a))
    img.alpha_composite(grad)
    add_letterbox(img)

    d = ImageDraw.Draw(img)
    d.text((86, 118), eyebrow, font=font(FONT_ZH_B, 22), fill=(116, 216, 255, 255), anchor="lm")
    d.text((86, 168), title_zh, font=font(FONT_ZH_B, 40), fill=(250, 252, 255, 255), anchor="lm")

    draw_code_window(img, (86, 224, 762, 640), filename, code_lines)

    # 3 Engineering Metric Pills along the bottom
    mx = 86
    mw = 216
    gap = 14
    for val, lbl in metrics:
        draw_rounded_box(d, [mx, 674, mx + mw, 824], 18, fill=(10, 20, 36, 215), outline=(255, 188, 96, 125), width=2)
        d.text((mx + mw // 2, 722), val, font=font(FONT_EN_B, 34), fill=(255, 206, 112, 255), anchor="mm")
        d.text((mx + mw // 2, 776), lbl, font=font(FONT_ZH, 20), fill=(214, 232, 248, 245), anchor="mm")
        mx += mw + gap

    # Right corner subtle badge
    draw_rounded_box(d, [1520, 96, 1836, 146], 24, fill=(8, 16, 30, 185), outline=(116, 216, 255, 130), width=2)
    d.text((1678, 121), f"ENGINE CAPTURE · {FPS} FPS", font=font(FONT_MONO, 17), fill=(158, 230, 255, 255), anchor="mm")

    img.save(out_path)


def make_end_slate(out_path: pathlib.Path):
    # Blurred moody backdrop from our high-altitude golden skyline screenshot
    bg = fit_cover(Image.open(SHOTS / "v0.3-skyline.jpg").convert("RGBA"), W, H)
    bg = bg.filter(ImageFilter.GaussianBlur(18))
    tint = Image.new("RGBA", (W, H), (6, 12, 24, 198))
    bg.alpha_composite(tint)

    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([380, 120, 1540, 780], fill=(255, 128, 56, 55))
    glow = glow.filter(ImageFilter.GaussianBlur(110))
    bg.alpha_composite(glow)

    add_letterbox(bg)
    d = ImageDraw.Draw(bg)

    hero_f = font(FONT_EN_B, 128)
    gt = make_gradient_text("XIALIFORNIA", hero_f, (255, 234, 150), (255, 112, 62))
    d.text((960, 326), "XIALIFORNIA", font=hero_f, fill=(0, 0, 0, 170), anchor="mm")
    bg.alpha_composite(gt, (960 - gt.width // 2, 320 - gt.height // 2))

    draw_glow_text(bg, (960, 434), "厦 利 福 尼 亚", font(FONT_ZH_B, 54), (255, 248, 236, 255), (255, 160, 76, 120), 10)
    draw_glow_text(bg, (960, 508), "A California Dream on China's Southeast Coast", font(FONT_EN_B, 28), (212, 232, 248, 240), (40, 140, 220, 80), 8)

    # 3 feature pills
    pills = [
        (f"PLAYTEST v{VERSION}", (255, 198, 108)),
        ("单文件离线直玩", (130, 228, 255)),
        ("Three.js · WebGL2 · OSM", (166, 240, 166)),
    ]
    pw, ph, gap = 360, 56, 26
    sx = (W - (3 * pw + 2 * gap)) // 2
    for txt, col in pills:
        draw_rounded_box(d, [sx, 588, sx + pw, 588 + ph], 28, fill=(12, 24, 42, 210), outline=col + (165,), width=2)
        d.text((sx + pw // 2, 588 + ph // 2), txt, font=font(FONT_ZH_B, 23), fill=col + (255,), anchor="mm")
        sx += pw + gap

    # GitHub CTA box
    draw_rounded_box(d, [540, 704, 1380, 796], 20, fill=(10, 20, 36, 225), outline=(255, 255, 255, 78), width=2)
    d.text((960, 734), "OPEN SOURCE ON GITHUB  ·  DOWNLOAD SINGLE-HTML RELEASE", font=font(FONT_EN_B, 19), fill=(176, 206, 232, 235), anchor="mm")
    d.text((960, 768), "github.com/6Yolo6/Xialifornia", font=font(FONT_MONO, 28), fill=(255, 228, 148, 255), anchor="mm")

    d.text((960, 916), f"Map Data © OpenStreetMap contributors (ODbL)  ·  {LANDMARK_MODEL_COUNT} Blender PBR Landmark Models  ·  Live Engine Capture", font=font(FONT_EN_B, 18), fill=(142, 168, 194, 210), anchor="mm")

    bg.convert("RGB").save(out_path, quality=95)


def render_video_seg(clip_path: pathlib.Path, overlay_path: pathlib.Path, target_dur: float, out_seg: pathlib.Path,
                     ov_in: float = 0.45, ov_out_before_end: float = 0.55, grade: str = "eq=contrast=1.06:saturation=1.10:brightness=0.01",
                     start: float = 0.0):
    if probe_duration(clip_path) + 1 / FPS < start + target_dur:
        raise ValueError(f"{clip_path.name} 时长不足，请重新录制该镜头。")
    ov_fade_out_start = max(ov_in + 0.5, target_dur - ov_out_before_end)
    fc = (
        f"[0:v]setpts=PTS-STARTPTS,fps={FPS},scale={W}:{H}:flags=lanczos,"
        f"{grade},vignette=PI/6,trim=duration={target_dur:.4f},setpts=PTS-STARTPTS[base];"
        f"[1:v]format=rgba,fade=t=in:st={ov_in:.3f}:d=0.45:alpha=1,"
        f"fade=t=out:st={ov_fade_out_start:.3f}:d=0.45:alpha=1[ov];"
        f"[base][ov]overlay=0:0:shortest=1,format=yuv420p[v]"
    )
    run_ff([
        "-ss", f"{start:.6f}", "-i", str(clip_path),
        "-loop", "1", "-framerate", str(FPS), "-t", f"{target_dur:.4f}", "-i", str(overlay_path),
        "-filter_complex", fc, "-map", "[v]",
        "-r", str(FPS), "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
        str(out_seg),
    ], desc=f"Video seg {out_seg.name} ({target_dur:.2f}s)")


def render_kenburns_seg(img_path: pathlib.Path, target_dur: float, out_seg: pathlib.Path,
                        zoom_start: float = 1.0, zoom_end: float = 1.09,
                        overlay_path: pathlib.Path | None = None, ov_in: float = 0.25):
    frames = max(1, int(round(target_dur * FPS)))
    z_step = (zoom_end - zoom_start) / max(1, frames - 1)
    # Smooth zoompan at native 1920x1080
    zp = (
        f"scale=2304:1296:flags=lanczos,"
        f"zoompan=z='{zoom_start:.4f}+on*{z_step:.6f}':"
        f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
        f"d={frames}:s={W}x{H}:fps={FPS},"
        f"eq=contrast=1.05:saturation=1.08,vignette=PI/6"
    )
    if overlay_path is not None:
        ov_out = max(ov_in + 0.4, target_dur - 0.45)
        fc = (
            f"[0:v]{zp}[base];"
            f"[1:v]format=rgba,fade=t=in:st={ov_in:.3f}:d=0.35:alpha=1,"
            f"fade=t=out:st={ov_out:.3f}:d=0.35:alpha=1[ov];"
            f"[base][ov]overlay=0:0:shortest=1,format=yuv420p[v]"
        )
        run_ff([
            "-i", str(img_path),
            "-loop", "1", "-framerate", str(FPS), "-t", f"{target_dur:.4f}", "-i", str(overlay_path),
            "-filter_complex", fc, "-map", "[v]",
            "-r", str(FPS), "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
            str(out_seg),
        ], desc=f"KenBurns+OV {out_seg.name} ({target_dur:.2f}s)")
    else:
        run_ff([
            "-i", str(img_path),
            "-vf", f"{zp},format=yuv420p",
            "-t", f"{target_dur:.4f}",
            "-r", str(FPS), "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
            str(out_seg),
        ], desc=f"KenBurns {out_seg.name} ({target_dur:.2f}s)")


def main():
    missing_shots = [name for name in REQUIRED_SHOTS if not (SHOTS / name).is_file()]
    if missing_shots:
        listing = "\n".join(f"  {SHOTS / name}" for name in missing_shots)
        raise FileNotFoundError(f"Missing promo screenshots:\n{listing}")

    assemble_only = ARGS.assemble_only
    if not assemble_only:
        print("=== Step 1: Generating cinematic overlays, code cards & screenshot collages ===", flush=True)
    ov_title = OV_DIR / "ov01_title.png"
    make_title_overlay(ov_title)

    ov_timelapse = OV_DIR / "ov02_timelapse.png"
    make_caption_overlay(
        ov_timelapse,
        "REAL-TIME ATMOSPHERE  ·  实机昼夜延时",
        "从最后一缕夕阳到双子塔亮灯",
        "世茂海峡大厦  ·  动态阴影  ·  逐窗亮灯  ·  鹭江夜色",
        badge_right="16:54 - 20:36",
    )

    ov_drive = OV_DIR / "ov03_drive.png"
    make_caption_overlay(
        ov_drive,
        "LIVE GAMEPLAY  ·  环岛路实机超跑驾驶",
        "椰风海韵 · GT-X 超级跑车滨海巡航",
        "沿着环岛路加速出弯，穿过凤凰木和椰林",
        badge_right="GT-X SUPERCAR · LIVE",
    )

    ov_rain = OV_DIR / "ov04_rain.png"
    make_caption_overlay(
        ov_rain,
        "AFTER DARK  ·  暴雨夜航",
        "雨幕下的演武大桥",
        "沿海岸线升高，俯瞰灯火中的思明区",
        badge_right="RAINSTORM · 21:15",
    )

    quad1 = OV_DIR / "quad05a_transit.jpg"
    make_quad_collage(
        quad1,
        "LIVING COASTAL METROPOLIS  ·  全城实机截图精选",
        "海陆空立体交通 · 沉浸式厦门城市生活",
        [
            ("accept-03-ferry-sailing.jpg", "鼓浪屿双层轮渡航行", "EAST DONGDU → SANQIUTIAN FERRY"),
            ("accept-08-metro-cabin.jpg", "厦门地铁「白鹭号」实景车厢", "LINE 1/2/3/4/6 METRO NETWORK"),
            ("model-xiangan-t1.jpg", "翔安国际机场 T1 & 空管塔台", "FULL DEPARTURE & ARRIVAL FLOW"),
            ("upgrade-02-huandao-bikeway-golden.jpg", "环岛路黄金日落滨海骑行", "4-LAYER COASTAL BIKEWAY & PROMENADE"),
        ],
    )

    quad2 = OV_DIR / "quad05b_sandbox.jpg"
    make_quad_collage(
        quad2,
        f"SIX DISTRICTS, ONE ISLAND  ·  {LANDMARK_MODEL_COUNT} 组 BLENDER PBR 地标与沙盒玩法",
        "从闽南古韵到五星通缉海陆空沙盒",
        [
            ("model-bagua.jpg", "鼓浪屿八卦楼（风琴博物馆）", "HAND-CRAFTED BLENDER 5.1 PBR"),
            ("upgrade-09-health-trail-linhai.jpg", "厦门山海健康步道林海线", "ELEVATED MOUNTAIN-SEA SKYWAY"),
            ("p1_p4_04_gta_sports_wanted.jpg", "GT-X 超跑与五星警车追逐", "GTA SANDBOX · DRIFT & PURSUIT"),
            ("gta_heli_checkpoint.jpg", "H-135 直升机低空特技巡航", "FREE FLIGHT · BOAT · PARACHUTE"),
        ],
    )

    ov_code1 = OV_DIR / "ov06a_code_engine.png"
    make_code_overlay(
        ov_code1,
        "BUILT WITH CODE  ·  架构与渲染核心",
        "靠近时，树冠和叶片逐株切换",
        "frontend/src/world/treeBatches.ts",
        source_lines("frontend/src/world/treeBatches.ts", "const near = this.near;", "near.computeBoundingSphere();"),
        [
            ("270 m", "切入近景模型"),
            ("330 m", "换回远景模型"),
            ("LOD", "按距离分配细节"),
        ],
    )

    ov_code2 = OV_DIR / "ov06b_code_pack.png"
    make_code_overlay(
        ov_code2,
        "OFFLINE PLAY  ·  单文件试玩版",
        "把厦门装进一个 HTML 文件",
        "tools/package_single_html.py",
        source_lines("tools/package_single_html.py", "function getBlobUrl(path)", "\n    }"),
        [
            (f"{LANDMARK_MODEL_COUNT} PBR", "城市地标模型"),
            ("Blob URL", "本地资源读取"),
            ("HTML", "双击离线游玩"),
        ],
    )

    ov_bridge = OV_DIR / "ov07a_bridge.png"
    make_caption_overlay(
        ov_bridge,
        "FIVE CROSS-SEA BRIDGES  ·  跨海大桥实机航拍",
        "飞跃海沧悬索大桥 · 贯通鹭岛山海",
        "厦门大桥 · 海沧大桥 · 集美大桥 · 杏林大桥 · 翔安大桥 全境还原",
        badge_right="HAICANG BRIDGE · LIVE",
    )

    ov_skyline = OV_DIR / "ov07c_skyline.png"
    make_caption_overlay(
        ov_skyline,
        "1,850 M  ·  鹭岛全景",
        "思明 · 湖里 · 集美 · 海沧 · 同安 · 翔安 · 鼓浪屿",
        "越过山脊，沿海湾看向城市天际线",
        badge_right="XIAMEN · SKYLINE",
    )

    ov_fast_labels = [
        ("v0.3-towers.jpg", "世茂双子塔 · 鹭岛星夜", "SHIMAO TWIN TOWERS · NIGHT"),
        ("v0.3-baicheng.jpg", "白城沙滩 · 加州黄金日落", "BAICHENG BEACH · GOLDEN HOUR"),
        ("upgrade-12-sky-bikeway.jpg", "云顶空中自行车道", "XIAMEN ELEVATED SKY BIKEWAY"),
        ("v0.3-showroom.jpg", "GT-X · 旋转展台", "GT-X · SHOWROOM"),
    ]
    fast_ovs = []
    for i, (_, tzh, ten) in enumerate(ov_fast_labels):
        p = OV_DIR / f"ov07b_{i}.png"
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        add_letterbox(img)
        d = ImageDraw.Draw(img)
        draw_rounded_box(d, [84, 854, 780, 962], 16, fill=(8, 15, 28, 192), outline=(255, 194, 102, 120), width=2)
        d.text((116, 890), ten, font=font(FONT_EN_B, 19), fill=(255, 198, 108, 255), anchor="lm")
        d.text((116, 930), tzh, font=font(FONT_ZH_B, 34), fill=(250, 252, 255, 255), anchor="lm")
        img.save(p)
        fast_ovs.append(p)

    end_slate = OV_DIR / "end_slate.jpg"
    make_end_slate(end_slate)

    print(f"=== Step 2: Rendering normalized 1080p{FPS} segments synced to 116 BPM ===", flush=True)
    XF = 0.45  # crossfade overlap between major acts

    # Beat-synced timeline (each entry: (seg_path, visible_duration_s, xfade_after_s, xfade_type))
    # Total visible sum = 4+3+3+3 + 1.5+1.5 + 2.5+2.5 + 3 + 2 + 2 + 3.5 = 31.5 bars (~65.17s)
    plan = []

    # Seg 01: Opening Aerial Reveal + Title (4 bars = 8.276s)
    s01 = SEG_DIR / "seg01_aerial.mp4"
    d01 = 4.0 * BAR
    if not assemble_only:
        render_video_seg(find_clip("clip01_aerial_reveal"), ov_title, d01 + XF, s01, ov_in=1.2, ov_out_before_end=0.8)
    plan.append((s01, d01, XF, "fade"))

    # Seg 02: Twin Towers Day-to-Night Timelapse (3 bars = 6.207s)
    s02 = SEG_DIR / "seg02_timelapse.mp4"
    d02 = 3.0 * BAR
    if not assemble_only:
        render_video_seg(find_clip("clip02_twin_towers_timelapse"), ov_timelapse, d02 + XF, s02, ov_in=0.45)
    plan.append((s02, d02, XF, "smoothleft"))

    # Seg 03: Huandao GT-X Supercar Drive (3 bars = 6.207s)
    s03 = SEG_DIR / "seg03_drive.mp4"
    d03 = 3.0 * BAR
    if not assemble_only:
        render_video_seg(find_clip("clip03_huandao_gtx_drive"), ov_drive, d03 + XF, s03, ov_in=0.45)
    plan.append((s03, d03, XF, "fade"))

    # Seg 04: Rainstorm Neon Night City (3 bars = 6.207s)
    s04 = SEG_DIR / "seg04_rain.mp4"
    d04 = 3.0 * BAR
    if not assemble_only:
        render_video_seg(find_clip("clip04_night_rain_city"), ov_rain, d04 + XF, s04, ov_in=0.45,
                         grade="eq=contrast=1.10:saturation=1.14:brightness=0.02")
    plan.append((s04, d04, XF, "wipeleft"))

    # Seg 05a & 05b: Curated Live Screenshots 2x2 Showcases (1.5 + 1.5 bars = 6.207s)
    s05a = SEG_DIR / "seg05a_quad1.mp4"
    d05a = 1.5 * BAR
    if not assemble_only:
        render_kenburns_seg(quad1, d05a + XF, s05a, zoom_start=1.00, zoom_end=1.06)
    plan.append((s05a, d05a, XF, "slideleft"))

    s05b = SEG_DIR / "seg05b_quad2.mp4"
    d05b = 1.5 * BAR
    if not assemble_only:
        render_kenburns_seg(quad2, d05b + XF, s05b, zoom_start=1.06, zoom_end=1.00)
    plan.append((s05b, d05b, XF, "fade"))

    # Seg 06a & 06b: Built With Code + Live 4S Showroom Orbit (2.5 + 2.5 bars = 10.345s, Bars 16..21)
    s06a = SEG_DIR / "seg06a_code1.mp4"
    d06a = 2.5 * BAR
    if not assemble_only:
        render_video_seg(find_clip("clip06_4s_showroom_orbit"), ov_code1, d06a + XF, s06a, ov_in=0.35, ov_out_before_end=0.45)
    plan.append((s06a, d06a, XF, "dissolve"))

    s06b = SEG_DIR / "seg06b_code2.mp4"
    d06b = 2.5 * BAR
    if not assemble_only:
        render_video_seg(find_clip("clip06_4s_showroom_orbit"), ov_code2, d06b + XF, s06b, ov_in=0.35, ov_out_before_end=0.45, start=d06a)
    plan.append((s06b, d06b, XF, "fade"))

    # Seg 07a: Climax Drop (Bar 21!) — Haicang Suspension Bridge Live Flyby (3 bars = 6.207s)
    s07a = SEG_DIR / "seg07a_bridge.mp4"
    d07a = 3.0 * BAR
    if not assemble_only:
        render_video_seg(find_clip("clip05_haicang_bridge_fly"), ov_bridge, d07a + XF, s07a, ov_in=0.45)
    plan.append((s07a, d07a, 0.20, "fade"))

    # Seg 07b: Rhythmic 4-shot rapid screenshot montage (0.5 bar = 1.034s each, total 2 bars = 4.138s)
    XF_FAST = 0.20
    for i, (fname, _, _) in enumerate(ov_fast_labels):
        sf = SEG_DIR / f"seg07b_{i}.mp4"
        df = 0.5 * BAR
        z0, z1 = (1.02, 1.11) if i % 2 == 0 else (1.10, 1.02)
        if not assemble_only:
            render_kenburns_seg(SHOTS / fname, df + XF_FAST, sf, zoom_start=z0, zoom_end=z1, overlay_path=fast_ovs[i], ov_in=0.08)
        plan.append((sf, df, XF_FAST if i < 3 else XF, "fade"))

    s07c = SEG_DIR / "seg07c_skyline.mp4"
    d07c = 2.0 * BAR
    if not assemble_only:
        render_kenburns_seg(SHOTS / "v0.3-skyline.jpg", d07c + XF, s07c, zoom_start=1.10, zoom_end=1.00,
                            overlay_path=ov_skyline, ov_in=0.25)
    plan.append((s07c, d07c, XF, "fade"))

    # Seg 08: Cinematic End Slate (Bar 28..31.5 = 7.24s)
    s08 = SEG_DIR / "seg08_endslate.mp4"
    d08 = 3.5 * BAR
    if not assemble_only:
        render_kenburns_seg(end_slate, d08, s08, zoom_start=1.04, zoom_end=1.00)
    plan.append((s08, d08, 0.0, "fade"))

    print("=== Step 3: Assembling final master trailer with xfade + 116 BPM soundtrack ===", flush=True)
    inputs = []
    for seg_p, _, _, _ in plan:
        inputs.extend(["-i", str(seg_p)])
    inputs.extend(["-i", str(SOUNDTRACK)])
    audio_idx = len(plan)

    fc_parts = []
    cur_label = "[0:v]"
    cum_offset = 0.0
    for i in range(len(plan) - 1):
        _, vis_d, xf_d, xf_type = plan[i]
        cum_offset += vis_d
        nxt = f"[{i + 1}:v]"
        out_l = f"[v{i + 1}]" if i < len(plan) - 2 else "[vcat]"
        fc_parts.append(f"{cur_label}{nxt}xfade=transition={xf_type}:duration={xf_d:.3f}:offset={cum_offset:.3f}{out_l}")
        cur_label = out_l

    total_dur = sum(p[1] for p in plan)
    fc_parts.append(f"{cur_label}fade=t=in:st=0:d=0.6,fade=t=out:st={total_dur - 1.2:.3f}:d=1.2,format=yuv420p[vout]")
    fc_parts.append(f"[{audio_idx}:a]atrim=duration={total_dur:.3f},afade=t=out:st={total_dur - 1.5:.3f}:d=1.5[aout]")
    filter_complex = ";".join(fc_parts)

    tmp_mp4 = OUT_DIR / f"Xialifornia-Promo-v{VERSION}.tmp.mp4"
    run_ff([
        *inputs,
        "-filter_complex", filter_complex,
        "-map", "[vout]", "-map", "[aout]",
        "-r", str(FPS),
        "-c:v", "libx264", "-profile:v", "high", "-level", "4.2",
        "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
        "-movflags", "+faststart",
        str(tmp_mp4),
    ], desc=f"Master encode -> {OUT_MP4.name} ({total_dur:.2f}s)")
    tmp_mp4.replace(OUT_MP4)

    sz_mb = OUT_MP4.stat().st_size / 1048576
    print(f"DONE! Created promo video: {OUT_MP4} ({sz_mb:.2f} MB, {total_dur:.2f}s, 1920x1080 @ {FPS}fps)")

    if ARGS.lite:
        lite_mp4 = OUT_DIR / f"Xialifornia-Promo-v{VERSION}-lite.mp4"
        lite_tmp = OUT_DIR / f"Xialifornia-Promo-v{VERSION}-lite.tmp.mp4"
        run_ff([
            "-i", str(OUT_MP4),
            "-vf", "scale=1280:720:flags=lanczos",
            "-c:v", "libx264", "-profile:v", "high", "-preset", "slow",
            "-b:v", "920k", "-maxrate", "1200k", "-bufsize", "2400k",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-ar", "48000",
            "-movflags", "+faststart",
            str(lite_tmp),
        ], desc=f"Lite 720p encode -> {lite_mp4.name}")
        lite_tmp.replace(lite_mp4)
        print(f"DONE! Created lite video:  {lite_mp4} ({lite_mp4.stat().st_size / 1048576:.2f} MB)")


if __name__ == "__main__":
    main()
