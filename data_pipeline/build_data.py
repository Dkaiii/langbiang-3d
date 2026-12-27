"""Run from any directory with python data_pipeline/build_data.py."""

import json
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

from geo import (
    BBOX,
    CACHE,
    DEM_SIZE,
    DX,
    DZ,
    LAT,
    LON,
    MLAT,
    MLON,
    OUT,
    cover_tiles,
    write_json,
)
from rasters import bake, horizon, landcover, satellite, terrain
from sources import EOX, ESA, TERRARIUM, get_osm
from trails import build_paths
from verify_data import verify

RASTERS = (
    "heightmap.bin",
    "heightmap_preview.png",
    "normalmap.png",
    "ao_cavity.png",
    "albedo.webp",
    "landcover_biome.png",
    "landcover_water.png",
    "lake_field.png",
)


def attribution(year, date):
    return f"""AWS Terrain Tiles · EOxCloudless {year} · ESA WorldCover · © OpenStreetMap contributors

# Nguồn dữ liệu Langbiang 3D

- [Terrain Tiles trên AWS](https://registry.opendata.aws/terrain-tiles/) của Mapzen, định dạng Terrarium. Dữ liệu độ cao toàn cầu SRTM của NASA, xem [nguồn và ghi công](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Truy cập ngày {date}.
- Ảnh Sentinel-2 cloudless. EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data {year}). Ảnh đã ghép, cắt, đổi lưới, cân màu và nén. [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Chỉ dùng phi thương mại theo giấy phép này, ghi công và chia sẻ bản phái sinh theo cùng điều kiện. Liên hệ EOX nếu cần [giấy phép thương mại](https://cloudless.eox.at/pricing). [Quy định ghi công](https://cloudless.eox.at/license-non-commercial).
- Lớp phủ và nước được phân nhóm lại từ © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Zanaga và cộng sự, [ESA WorldCover 10 m 2021 v200](https://doi.org/10.5281/zenodo.7254221), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), dữ liệu theo [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Truy vấn Overpass, ghép các đoạn đường, mốc và đa giác nước. Các đoạn nối nội suy và tệp GPX bổ sung được ghi trong trails.geojson.
- Các công trình, loại cây và thời tiết là hình ảnh mô phỏng. Độ cao ghi trên biển mốc khác với độ cao do vệ tinh đo. Mô hình không phải bản đồ dẫn đường.
"""


def generate(output):
    dem, terrarium = terrain()
    color, year = satellite()
    elements, overpass = get_osm()
    biome, water, hydrology, lake, polygons = landcover(dem, elements)
    bake(dem, color, biome, water, hydrology, output)
    far = horizon(dem, color, year, lake, polygons, output)
    gpx = build_paths(dem, elements, lake, output)
    used = {
        ("terrarium", "14"),
        ("terrarium", str(far["zoom"])),
        (f"eox{year}", "14"),
        (f"eox{year}", str(far["zoom"])),
    }
    if terrarium["parentFallback"]:
        used.add(("terrarium", "13"))
    times = [
        json.loads(p.read_text())["received"]
        for p in CACHE.rglob("*.http.json")
        if p.relative_to(CACHE).parts[:2] in used or "worldcover" in p.parts
    ]
    if overpass:
        times.append(overpass["received"])
    date = max(times)[:10]
    (output / "ATTRIBUTION.md").write_text(attribution(year, date), encoding="utf-8")
    grids = {}
    files = [*RASTERS, "horizon.bin", "pois.json", "trails.geojson", "ATTRIBUTION.md"]
    for name in RASTERS:
        size, mode = (DEM_SIZE, DEM_SIZE), "Float32LE"
        if name != "heightmap.bin":
            with Image.open(output / name) as img:
                size, mode = img.size, img.mode
        grids[name] = {
            "bbox": BBOX,
            "width": size[0],
            "height": size[1],
            "mode": mode,
            "first": "NW",
            "last": "SE",
            "sampling": "nodes",
            "flipY": False,
        }
    info = {
        "origin": {"lat": LAT, "lon": LON},
        "bbox": BBOX,
        "width": DEM_SIZE,
        "height": DEM_SIZE,
        "minElev": float(dem.min()),
        "maxElev": float(dem.max()),
        "baseElevOffset": float(dem.min()),
        "verticalExaggeration": 1,
        "metersPerDegLat": MLAT,
        "metersPerDegLon": MLON,
        "metersPerPixelX": DX,
        "metersPerPixelZ": DZ,
        "crs": "WGS84 / EPSG:4326",
        "enu": "x east, y elevation minus minElev, z south, meters",
        "rowOrder": "north-to-south",
        "columnOrder": "west-to-east",
        "pixelRegistration": "nodes including edges",
        "normalEncoding": "RGB=round(127.5*(worldNormal.xyz+1))",
        "grids": grids,
        "files": files + ["metadata.json"],
        "hashes": {name: sha256((output / name).read_bytes()).hexdigest() for name in files},
        "satelliteSource": f"EOxCloudless Sentinel-2 {year}",
        "satelliteYear": year,
        "downloadDate": date,
        "acquired": {"start": min(times), "end": max(times)},
        "generatedUTC": datetime.now(UTC).isoformat(),
        "urls": {"terrain": TERRARIUM, "satellite": EOX.replace("{year}", str(year)), "worldcover": ESA},
        "worldCoverTiles": [v[0] for v in cover_tiles()],
        "terrain": terrarium,
        "osm": overpass,
        "osmElements": len(elements),
        "gpx": gpx,
        "lake": lake,
        "horizon": far,
    }
    write_json(output / "metadata.json", info, True)
    return info["files"]


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=CACHE, prefix="build-") as folder:
        stage = Path(folder)
        files = generate(stage)
        verify(stage)
        # Same volume. Replace each validated asset atomically, manifest last.
        for name in files:
            (stage / name).replace(OUT / name)
        print(f"Đã xuất và kiểm chứng {len(files)} tệp trong public/data.")


if __name__ == "__main__":
    main()
