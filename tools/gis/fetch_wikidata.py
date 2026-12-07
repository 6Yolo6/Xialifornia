import json
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from xl_common import LANDMARK_DIR

NAMES = ["八卦楼", "鼓浪石", "同安影视城", "椰风寨", "日光岩", "菽庄花园", "鼓浪屿钢琴博物馆", "胡里山炮台", "南普陀寺", "厦门大学",
         "曾厝垵", "沙坡尾", "中山路步行街", "厦门国际会展中心", "厦门国际邮轮中心", "五缘湾", "五缘湾湿地公园", "集美学村",
         "嘉庚公园", "厦门园林博览苑", "厦门北站", "海沧大桥", "厦门大桥", "集美大桥", "杏林大桥", "翔安大桥", "天竺山森林公园",
         "梵天寺", "厦门方特梦幻王国", "厦门翔安国际机场", "大嶝岛", "小嶝岛", "鼓浪屿", "厦门高崎国际机场", "白城沙滩", "龙舟池",
         "同安孔庙", "翔安隧道", "演武大桥", "厦门世茂海峡大厦", "鳌园", "厦门科技馆", "万石植物园", "厦门火车站", "环岛路"]
UA = {"User-Agent": "xialifornia-dev/0.1 (local game prototype; contact: local)"}


def get(params):
    url = "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(params)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as ex:
            err = ex
            time.sleep(6 + attempt * 6)
    raise err


def main():
    out = {"source": "Wikidata (CC0 1.0)", "api": "https://www.wikidata.org/w/api.php",
           "retrieved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "items": [], "not_found": []}
    for name in NAMES:
        try:
            res = get({"action": "wbsearchentities", "search": name, "language": "zh", "uselang": "zh", "format": "json", "limit": 6})
            time.sleep(1.6)
            ids = [s["id"] for s in res.get("search", [])]
            hit = None
            if ids:
                ent = get({"action": "wbgetentities", "ids": "|".join(ids), "props": "claims|labels", "languages": "zh|zh-cn|zh-hans|en", "format": "json"})["entities"]
                for qid in ids:
                    e = ent.get(qid, {})
                    claim = e.get("claims", {}).get("P625")
                    if not claim:
                        continue
                    v = claim[0]["mainsnak"].get("datavalue", {}).get("value")
                    if not v:
                        continue
                    lat, lon = v["latitude"], v["longitude"]
                    if not (117.8 < lon < 118.5 and 24.3 < lat < 25.0):
                        continue
                    labels = e.get("labels", {})
                    label = (labels.get("zh-cn") or labels.get("zh-hans") or labels.get("zh") or labels.get("en") or {}).get("value")
                    hit = {"query": name, "qid": qid, "label": label, "label_en": (labels.get("en") or {}).get("value"), "lon": lon, "lat": lat}
                    break
            if hit:
                out["items"].append(hit)
                print("ok ", name, hit["qid"], hit["label"], round(hit["lon"], 5), round(hit["lat"], 5))
            else:
                out["not_found"].append(name)
                print("-- ", name, ids[:3])
        except Exception as ex:
            out["not_found"].append(name)
            print("ERR", name, ex)
        time.sleep(1.6)
    (LANDMARK_DIR / "wikidata.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
