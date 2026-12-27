"""Cache original downloads. Never substitute a constant for unavailable terrain."""

import hashlib
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from io import BytesIO
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from PIL import Image

from geo import CACHE, E, N, S, W, cover_tiles, tiles

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
log = logging.getLogger(__name__)
TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
EOX = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-{year}_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg"
ESA = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{name}_Map.tif"
OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
QUERY = f"""[out:json][timeout:100][bbox:{S},{W},{N},{E}];
(
nwr["natural"="peak"];
nwr["water"];
nwr["natural"="water"];
way["highway"~"^(path|track|tertiary|unclassified|secondary|service|footway|steps)$"];
node["tourism"];
node["barrier"~"gate|lift_gate"];
node["amenity"="ranger_station"];
node["information"];
way["tourism"="viewpoint"];
);
out body geom;"""


def valid_tile(data, expected):
    try:
        with Image.open(BytesIO(data)) as image:
            if image.size != (256, 256) or image.format != expected:
                return False
            image.load()
        return True
    except (OSError, ValueError, SyntaxError):
        return False


def is_png(data):
    return b"IEND" in data[-20:] and valid_tile(data, "PNG")


def is_jpg(data):
    return data[-2:] == b"\xff\xd9" and len(data) > 1400 and valid_tile(data, "JPEG")


def is_osm(data):
    payload = json.loads(data)
    return isinstance(payload, dict) and not payload.get("remark") and bool(payload.get("elements"))


def fetch(url, key, check, *, body=None, headers=None, attempts=3, timeout=45):
    """Check signatures and cache only complete HTTP responses, with original retrieval dates."""
    path = CACHE / key
    meta = path.with_name(path.name + ".http.json")
    if path.exists() and meta.exists():
        try:
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() == json.loads(meta.read_text())["sha256"] and check(raw):
                return raw
        except (ValueError, KeyError, TypeError, OSError) as err:
            log.warning("Không đọc được %s: %s", key, err)
        log.warning("Tải lại tệp hỏng: %s", key)
    path.parent.mkdir(exist_ok=True, parents=True)
    for i in range(attempts):
        delay = 1.5 * (2**i)
        try:
            request = Request(
                url,
                data=body,
                headers={"User-Agent": "Langbiang3D/1.0 (non-commercial GIS study)", **(headers or {})},
            )
            with urlopen(request, timeout=timeout) as resp:
                if headers and "Range" in headers:
                    expected = headers["Range"].split("=", 1)[-1]
                    if resp.status != 206 or not resp.headers.get("Content-Range", "").startswith(
                        "bytes " + expected + "/"
                    ):
                        raise ValueError("Máy chủ không trả chính xác dải byte HTTP 206")
                raw = resp.read()
                if not check(raw):
                    raise ValueError(f"Nội dung không hợp lệ, {len(raw)} byte, {raw[:75]!r}")
                details = {
                    "url": url,
                    "received": datetime.now(UTC).isoformat(),
                    "sha256": hashlib.sha256(raw).hexdigest(),
                    "bytes": len(raw),
                    "etag": resp.headers.get("ETag"),
                    "range": resp.headers.get("Content-Range"),
                }
            tmp = path.with_suffix(path.suffix + ".part")
            tmp.write_bytes(raw)
            tmp.replace(path)
            meta.write_text(json.dumps(details))
            return raw
        except (ValueError, OSError, HTTPException) as err:
            if isinstance(err, HTTPError) and err.headers and err.headers.get("Retry-After"):
                value = err.headers.get("Retry-After")
                try:
                    delay = max(
                        delay,
                        int(value)
                        if value.isdigit()
                        else parsedate_to_datetime(value).timestamp() - time.time(),
                    )
                except (TypeError, ValueError):
                    pass
            log.warning("%s lần %d/%d: %s (%s)", key, i + 1, attempts, err, url.split("?")[0])
            if i + 1 < attempts:
                time.sleep(delay)
    log.error("Hết lượt tải %s", key)
    return None


def raster_tile(args, year=None):
    z, x, y = args
    url = (EOX if year else TERRARIUM).format(year=year, z=z, x=x, y=y)
    key = f"eox{year}/{z}/{x}/{y}.jpg" if year else f"terrarium/{z}/{x}/{y}.png"
    return fetch(url, key, is_jpg if year else is_png)


def load_tiles(year=None, zoom=14, coords=None):
    keys = coords or tiles(zoom)
    with ThreadPoolExecutor(4) as pool:
        data = dict(zip(keys, pool.map(lambda k: raster_tile(k, year), keys)))
    log.info(
        "%s z%d: %d/%d ô hợp lệ",
        f"EOX {year}" if year else "Terrarium",
        zoom,
        sum(raw is not None for raw in data.values()),
        len(keys),
    )
    return data


def get_satellite():
    for year in (2025, 2024):
        # Test one tile first to avoid querying an absent layer 42 times.
        if raster_tile(tiles(14)[0], year):
            data = load_tiles(year)
            if all(data.values()):
                return year, data
        log.warning("Không đủ ô EOX %d. Không trộn các năm.", year)
    raise RuntimeError("Thiếu ảnh cả hai năm EOX")


def get_osm():
    encoded = urlencode({"data": QUERY})
    key = "osm/" + hashlib.sha256(QUERY.encode()).hexdigest()[:16] + ".json"
    for endpoint in OVERPASS:
        for post in (True, False):
            raw = fetch(
                endpoint if post else endpoint + "?" + encoded,
                key,
                is_osm,
                body=encoded.encode() if post else None,
                timeout=130,
                attempts=2,
            )
            if raw:
                info = json.loads((CACHE / (key + ".http.json")).read_text())
                obj = json.loads(raw)
                log.info("OSM %s: %d đối tượng", info["url"].split("?")[0], len(obj["elements"]))
                return obj["elements"], {
                    "url": info["url"].split("?")[0],
                    "received": info["received"],
                    "timestamp": obj.get("osm3s", {}).get("timestamp_osm_base"),
                }
    log.warning("Overpass không khả dụng. Chỉ dùng GPX hoặc các đoạn nội suy có ghi nguồn.")
    return [], None


def read_range(name, start, length):
    end = start + length - 1
    data = fetch(
        ESA.format(name=name),
        f"worldcover/{name}/{start}-{end}.bin",
        lambda b: len(b) == length,
        headers={"Range": f"bytes={start}-{end}"},
    )
    if data is None:
        raise RuntimeError(f"Thiếu WorldCover {name} [{start}:{end}]")
    return data


if __name__ == "__main__":
    with ThreadPoolExecutor(3) as pool:
        jobs = [pool.submit(get_osm), pool.submit(load_tiles), pool.submit(get_satellite)]
        for name, _, _ in cover_tiles():
            head = read_range(name, 0, 65536)
            log.info("COG %s: %r", name, head[:24])
        for job in jobs:
            job.result()
