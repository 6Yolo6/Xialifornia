"""Snapshot the public Xiamen Ferry timetable pages into data/landmarks/ferry_official.json.

Timetables change; rerun this tool to refresh. The game only reads the JSON snapshot.
"""
import json
import re
import subprocess
from datetime import datetime, timezone

from xl_common import LANDMARK_DIR

BASE = "https://www.xmferry.com"
INDEX = [BASE + "/hxjpj/yk/hx/index.htm", BASE + "/hxjpj/shm/hx/index.htm"]
NOTICES = BASE + "/xwzx/zxgg/"


def get(url):
    raw = subprocess.run(["curl.exe", "-sL", "--max-time", "25", "-A", "Mozilla/5.0", url], capture_output=True).stdout
    for enc in ("utf-8", "gbk"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            pass
    return raw.decode("utf-8", "ignore")


def text(html):
    html = re.sub(r"<script.*?</script>|<style.*?</style>|<!--.*?-->", " ", html, flags=re.S)
    html = re.sub(r"<(br|/p|/tr|/div|/li|/h\d)[^>]*>", "\n", html)
    html = re.sub(r"<[^>]+>", " ", html)
    for a, b in (("&nbsp;", " "), ("&rarr;", "→"), ("&mdash;", "—"), ("&gt;", ">"), ("&middot;", "·")):
        html = html.replace(a, b)
    return re.sub(r"[ \t\r\u3000]+", " ", re.sub(r"\n\s*\n+", "\n", html))


def parse(body):
    info = {"departures_out": [], "departures_back": []}
    for key, label in (("hours", "运营时间"), ("duration", "航程时间"), ("fare", "票价"), ("type", "航线类型"), ("riders", "乘坐对象")):
        m = re.search(label + r"[:：]\s*([^\n]+)", body)
        if m:
            info[key] = m.group(1).strip()
    m = re.search(r"约\s*(\d+)\s*分钟", info.get("duration", ""))
    if m:
        info["duration_min"] = int(m.group(1))
    start = body.find("发船时间")
    end = body.find("注：", start)
    for line in body[start:end if end > 0 else None].split("\n"):
        cells = re.findall(r"(\\|\d{1,2}:\d{2})\s*(（[^）]*）)?", line.strip())
        if not cells or len(cells) > 2:
            continue
        if len(cells) == 2:
            for (t, note), key in zip(cells, ("departures_out", "departures_back")):
                if t != "\\":
                    info[key].append({"t": t.zfill(5), "note": note.strip("（）")} if note else {"t": t.zfill(5)})
    return info


def main():
    out = {"source": "厦门轮渡有限公司官网 " + BASE, "retrieved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "disclaimer": "公开网页快照，仅用于游戏模拟；实际航班、票价以当日码头及售票系统公布为准。", "routes": [], "notices": []}
    seen = set()
    for idx in INDEX:
        html = get(idx)
        for href, title in re.findall(r'href="([^"]+/hx/(\d+)\.htm)"[^>]*>\s*([^<]+)<', html) and re.findall(r'href="([^"]+/hx/\d+\.htm)"[^>]*>\s*([^<]+)<', html):
            path = re.sub(r"^(\.\./)+", "/", href)
            url = BASE + path
            if url in seen:
                continue
            seen.add(url)
            body = text(get(url))
            m = re.search(r"发布日期：(\d{4}-\d{2}-\d{2})", body)
            rec = {"title": title.strip(), "url": url, "published": m.group(1) if m else None,
                   "audience": "resident" if "/shm/" in idx else "visitor"}
            rec.update(parse(body))
            out["routes"].append(rec)
            print(rec["title"], rec.get("hours"), rec.get("duration_min"), len(rec["departures_out"]), len(rec["departures_back"]))
    html = get(NOTICES)
    for href, title in re.findall(r'href="([^"]*\d+\.htm)"[^>]*>\s*([^<]{6,})<', html)[:12]:
        url = href if href.startswith("http") else NOTICES + href.split("/")[-1]
        body = text(get(url))
        i = body.find("发布日期")
        j = body.find("关闭", i)
        m = re.search(r"发布日期：(\d{4}-\d{2}-\d{2})", body)
        out["notices"].append({"title": title.strip(), "url": url, "published": m.group(1) if m else None, "text": body[i:j].strip()[:1500]})
    print("notices", len(out["notices"]), [n["title"][:24] for n in out["notices"]][:6])
    (LANDMARK_DIR / "ferry_official.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
