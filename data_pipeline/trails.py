"""Curated OSM way sequences at Langbiang. Distances follow the mapped geometry."""

import logging
import math
import unicodedata
from dataclasses import dataclass, field
from itertools import pairwise

from defusedxml import ElementTree as ET
from defusedxml.common import DefusedXmlException

from geo import BASE, OUT, E, N, S, W, local, pixels, write_json

log = logging.getLogger(__name__)

# Reference node locations from Overpass, 2026-12-26. Use these only if a new
# extraction lacks the node. The ranger hut is modelled at the junction, not surveyed.
REFERENCES = {
    "nuiba": (
        2688028631,
        108.4405826,
        12.0472573,
        "Núi Bà",
        2167,
        "Đỉnh cao nhất của cụm Langbiang. Chặng cuối có nhiều bậc dốc qua rừng già.",
    ),
    "nuiong": (
        6267330581,
        108.4454436,
        12.0436419,
        "Núi Ông",
        2124,
        "Đỉnh nằm về phía đông nam Núi Bà, bên kia yên núi.",
    ),
    "radar": (
        2090212777,
        108.4137888,
        12.0325584,
        "Đồi Radar",
        1929,
        "Từ sân ngắm cảnh có thể nhìn về hồ Đan Kia và thung lũng dưới chân núi.",
    ),
    "gate": (
        2090212809,
        108.424435,
        12.019263,
        "Cổng KDL Langbiang",
        None,
        "Điểm bắt đầu đường nhựa và lối đi bộ lên núi.",
    ),
    "station": (
        2688028660,
        108.425497,
        12.037974,
        "Trạm kiểm soát VQG Bidoup – Núi Bà",
        None,
        "Vị trí minh họa tại ngã rẽ từ đường nhựa vào rừng, chưa xác minh vị trí nhà trạm.",
    ),
}

# Each edge between reference endpoints is an OSM way or a subset of one.
# Endpoints used as anchors for a disconnected or unavailable OSM way are only
# joined with explicit "interpolated" provenance. Never force a target distance.
ROAD = [
    (1262942294, 2090212809, 5237593490),
    (198953469, 5237593490, 2090212889),
    (1341385811, 2090212889, 2688028660),
]
RADAR = [
    (1341385810, 2688028660, 14426724051),
    (1585800685, 14426724051, 14426724025),
    (1262942292, 14426724025, 11734266929),
]
WALK = [
    (436401982, 4342965581, 4342957749),
    (1276057836, 4342957749, 4342957743),
    (436401109, 4342957743, 2090212889),
    (1341385811, 2090212889, 2688028660),
]
ASCENT = [
    (263174308, 2688028660, 2688028657),
    (436402725, 2688028657, 2688028639),
    (436404737, 2688028639, 2688028687),
]
ANCHORS = {
    5237593490: (108.424721, 12.024522),
    2090212889: (108.425319, 12.037204),
    14426724051: (108.413066, 12.032678),
    14426724025: (108.412785, 12.032688),
    11734266929: (108.414017, 12.032329),
    4342965581: (108.424439, 12.019195),
    4342957749: (108.426267, 12.023107),
    4342957743: (108.426419, 12.026366),
    2688028657: (108.432513, 12.045989),
    2688028639: (108.438866, 12.047955),
    2688028687: (108.440516, 12.047304),
}
ROUTES = {
    "radar": ("Đường nhựa lên Đồi Radar", "Dễ", ROAD + RADAR, "radar"),
    "nuiba": ("Đường mòn lên Núi Bà", "Trung bình", WALK + ASCENT, "nuiba"),
    "jeep": ("Xe Jeep và đi bộ", "Dễ – Trung bình", ROAD + ASCENT, "nuiba"),
}


def distance(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, [*a, *b])
    s = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 12742017.6 * math.asin(min(1, math.sqrt(s)))


def height(dem, p):
    r, c = pixels(*p)
    if not (0 <= r <= dem.shape[0] - 1 and 0 <= c <= dem.shape[1] - 1):
        raise ValueError(f"Điểm ngoài khung {p}")
    i, j = min(int(r), dem.shape[0] - 2), min(int(c), dem.shape[1] - 2)
    v, u = r - i, c - j
    return float(
        ((1 - u) * dem[i, j] + u * dem[i, j + 1]) * (1 - v)
        + ((1 - u) * dem[i + 1, j] + u * dem[i + 1, j + 1]) * v
    )


@dataclass
class Track:
    points: list = field(default_factory=list)
    sources: list = field(default_factory=list)
    gaps: list = field(default_factory=list)

    def append(self, path, source, oid=None):
        if not path:
            return
        if self.points and distance(self.points[-1], path[0]) > 0.05:
            gap = round(distance(self.points[-1], path[0]), 2)
            log.warning("Đoạn nối %.2f m từ %s tới %s: source=interpolated", gap, self.points[-1], path[0])
            self.gaps.append({"start": len(self.points) - 1, "meters": gap})
            self.sources.append(
                {"start": len(self.points) - 1, "end": len(self.points), "source": "interpolated"}
            )
            self.points.append(path[0])
        elif not self.points:
            self.points.append(path[0])
        start = len(self.points) - 1
        for point in path[1:]:
            if distance(self.points[-1], point) > 0.05:
                self.points.append(point)
        if start < len(self.points) - 1:
            self.sources.append({"start": start, "end": len(self.points) - 1, "source": source, "way": oid})


def from_osm(parts, ways, anchors, goal):
    t = Track()
    t.append([anchors[2090212809]], "osm")
    for way, start, end in parts:
        item = ways.get(way, {})
        try:
            a, b = (item["nodes"].index(i) for i in (start, end))
            step = 1 if b > a else -1
            coords = [item["geometry"][i] for i in range(a, b + step, step)]
            t.append([(pt["lon"], pt["lat"]) for pt in coords], "osm", way)
        except (KeyError, IndexError, TypeError, ValueError):
            log.warning("Thiếu OSM way %d. Dùng mốc OSM đã lưu, source=interpolated", way)
            t.append([anchors[start]], "interpolated")
            t.append([anchors[end]], "interpolated")
    t.append([goal], "osm")
    return t


def folded(name):
    return "".join(c for c in unicodedata.normalize("NFD", name.lower()) if c.isalnum()).replace("đ", "d")


def needs_return(key, route):
    return key == "nuiba" and distance(route[0], route[-1]) > 300


def imports(folder=BASE / "input_gpx"):
    tracks = {}
    if not folder.is_dir():
        return tracks
    for path in sorted(folder.iterdir()):
        if path.suffix.lower() != ".gpx":
            continue
        try:
            if path.stat().st_size > 12 * 1024 * 1024:
                raise ValueError("Tệp GPX vượt quá 12 MiB")
            tree = ET.parse(path, forbid_dtd=True)
            if tree.getroot().tag.split("}")[-1] != "gpx":
                raise ValueError("Không đúng định dạng GPX")
            track = Track()
            segments = tree.findall(".//{*}trkseg") or tree.findall(".//{*}rte")
            count = 0
            for seg in segments:
                pts = [
                    (float(p.attrib["lon"]), float(p.attrib["lat"]))
                    for p in seg
                    if p.tag.split("}")[-1] in ("trkpt", "rtept")
                ]
                count += len(pts)
                if count > 100000:
                    raise ValueError("Tệp GPX vượt quá 100.000 điểm")
                if not all(W <= x <= E and S <= y <= N for x, y in pts):
                    raise ValueError("Tuyến ra ngoài phạm vi DEM")
                track.append(pts, "gpx")
            if len(track.points) < 2:
                raise ValueError("Thiếu điểm GPX")
            key = next((k for k in ROUTES if k in folded(path.stem)), None)
            if not key:
                nearest = {
                    k: min(distance(p, REFERENCES[k][1:3]) for p in track.points) for k in ("radar", "nuiba")
                }
                if min(nearest.values()) > 350:
                    raise ValueError("Không xác định được tuyến. Đặt tên nuiba.gpx, radar.gpx hoặc jeep.gpx")
                key = min(nearest, key=nearest.get)
            if key in tracks:
                raise ValueError(f"Đã có tệp ưu tiên cho {key}")
            legs = [distance(a, b) for a, b in pairwise(track.points)]
            if sum(legs) < 1:
                raise ValueError("Tuyến GPX ngắn hơn 1 m")
            factor = 2 if needs_return(key, track.points) else 1
            # Allow for centimetre rounding of the stored cumulative distances.
            if factor * sum(math.ceil((d + 0.01) / 6.6) for d in legs) > 200000:
                raise ValueError("Tuyến GPX vượt giới hạn lấy mẫu của trình duyệt")
            tracks[key] = track
            log.info("Ưu tiên GPX %s (%d điểm) cho %s", path.name, len(track.points), key)
        except (ValueError, KeyError, ET.ParseError, OSError, DefusedXmlException) as exc:
            log.warning("Bỏ qua GPX %s: %s", path.name, exc)
    return tracks


def build_paths(h, elements, lake, output=OUT):
    points = {row["id"]: (row["lon"], row["lat"]) for row in elements if row["type"] == "node"}
    ways = {row["id"]: row for row in elements if row["type"] == "way"}
    waypoints = {
        i: (p["lon"], p["lat"])
        for way in ways.values()
        for i, p in zip(way.get("nodes", []), way.get("geometry", []))
        if p
    }
    anchors = {**ANCHORS, **{v[0]: v[1:3] for v in REFERENCES.values()}, **waypoints, **points}
    pois = []
    for key, (node, _, _, name, ref, description) in REFERENCES.items():
        lon, lat = anchors[node]
        pois.append(
            {
                "id": key,
                "name": name,
                "lon": lon,
                "lat": lat,
                "osmNode": node,
                "surveyed": False if key == "station" else None,
                "source": "osm-junction"
                if key == "station"
                else ("osm" if node in points else "osm-snapshot"),
                "elevation": ref or round(height(h, (lon, lat))),
                "description": description,
            }
        )
    pois.append(
        {
            "id": "lake",
            "name": "Hồ Đan Kia / Suối Vàng",
            "lon": lake["lon"],
            "lat": lake["lat"],
            "elevation": round(lake["level"]),
            "source": "water-mask",
            "description": "Hồ chứa phía tây nam dãy Langbiang. Mực nước mô phỏng theo trung vị địa hình trong lòng hồ.",
        }
    )
    for poi in pois:
        pos = (poi["lon"], poi["lat"])
        poi.update(
            demElevation=round(height(h, pos), 2), x=round(local(*pos)[0], 3), z=round(local(*pos)[1], 3)
        )
    write_json(output / "pois.json", pois, True)
    tracks = imports()
    features = []
    base_elevation = float(h.min())
    for key, (name, rating, parts, target) in ROUTES.items():
        track = tracks.get(key) or from_osm(parts, ways, anchors, anchors[REFERENCES[target][0]])
        route = track.points
        # An uploaded return trip may already include the descent.
        return_index = None
        if needs_return(key, route):
            n = len(route) - 1
            if key in tracks:
                return_index = n
                log.warning("GPX Núi Bà chỉ có lượt đi. Lượt về mô phỏng theo đường lên, source=retraced")
            route.extend(route[-2::-1])
            for leg in track.sources[::-1]:
                reverse = {**leg, "start": 2 * n - leg["end"], "end": 2 * n - leg["start"]}
                if leg["source"] == "gpx":
                    reverse["source"] = "retraced"
                track.sources.append(reverse)
            track.gaps += [{"start": 2 * n - i["start"] - 1, "meters": i["meters"]} for i in track.gaps[::-1]]
        distances = [0.0]
        for a, b in pairwise(route):
            distances.append(distances[-1] + distance(a, b))
        enu, coords = [], []
        for pt in route:
            x, z = local(*pt)
            y = height(h, pt)
            enu.append([round(x, 3), round(y - base_elevation, 3), round(z, 3)])
            coords.append([*pt, round(y, 2)])
        stop = min(range(len(route)), key=lambda i: distance(route[i], anchors[2688028660]))
        source = "interpolated" if track.gaps else "gpx" if key in tracks else "osm"
        props = {
            "id": key,
            "name": name,
            "difficulty": rating,
            "source": source,
            "baseSource": "gpx" if key in tracks else "osm",
            "roundTrip": distance(route[0], route[-1]) < min(100, distances[-1] * 0.08),
            "distanceM": round(distances[-1], 2),
            "enu": enu,
            "distances": [round(m, 2) for m in distances],
            "segments": track.sources,
            "gaps": track.gaps,
            "jeepMeters": round(distances[stop], 2) if key == "jeep" else 0,
            "caution": "Tuyến mô phỏng. Một số đoạn có thể hạn chế ra vào. Hãy hỏi ban quản lý trước khi đi.",
        }
        if return_index is not None:
            props["simulatedReturnFromM"] = props["distances"][return_index]
        features.append(
            {
                "type": "Feature",
                "id": key,
                "properties": props,
                "geometry": {"type": "LineString", "coordinates": coords},
            }
        )
        log.info(
            "%s: %.3f km, %s, %.1f m nội suy",
            key,
            distances[-1] / 1000,
            props["baseSource"],
            sum(v["meters"] for v in track.gaps),
        )
    write_json(output / "trails.geojson", {"type": "FeatureCollection", "features": features})
    return list(tracks)
