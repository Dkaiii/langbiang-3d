"""Offline integrity + georegistration gate. When local source tiles exist, additionally
check a regular set of sample points against the original downloads without HTTP."""

import json
import math
from hashlib import sha256
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

from geo import (
    BBOX,
    CACHE,
    DEM_SIZE,
    DX,
    DZ,
    LAT,
    LON,
    MAP_SIZE,
    MLAT,
    MLON,
    OUT,
    E,
    N,
    S,
    W,
    local,
    pixels,
    slippy,
    tiles,
)
from rasters import cavity, normals, photo_adjust
from trails import distance, height


def check(test, description):
    if not test:
        raise ValueError(description)


def check_sources(h, color, biome, water, meta):
    year = meta["satelliteYear"]
    dem_paths = [CACHE / f"terrarium/{z}/{x}/{y}.png" for z, x, y in tiles(14)]
    paths = [CACHE / f"eox{year}/{z}/{x}/{y}.jpg" for z, x, y in tiles(14)]
    if meta["terrain"]["parentFallback"] or not all(p.is_file() for p in paths + dem_paths):
        print("Bộ nhớ đệm không đầy đủ. Kiểm tra gói ngoại tuyến bằng mã băm và các mốc độc lập.")
        return
    raw_h, raw_color = {}, {}
    for (_, x, y), terr, pic in zip(tiles(14), dem_paths, paths):
        with Image.open(terr) as img:
            a = np.asarray(img.convert("RGB"), np.float64)
            raw_h[x, y] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        with Image.open(pic) as img:
            raw_color[x, y] = np.array(img.convert("RGB"))
    e, hue = [], []
    for r in range(0, 1025, 32):
        for c in range(0, 1025, 32):
            lon, lat = W + c * (E - W) / 1024, N - r * (N - S) / 1024
            tx, ty = slippy(lon, lat, 14)
            ax, ay = tx * 256 - 0.5, ty * 256 - 0.5
            x, y = int(ax), int(ay)

            # Independent point sampler, including inter-tile boundaries.
            def source(arr, i, j):
                return arr[i // 256, j // 256][j % 256, i % 256]

            def interp(arr, x=x, y=y, ax=ax, ay=ay):
                return sum(
                    source(arr, dx, dy) * wx * wy
                    for dx, wx in [(x, 1 - ax + x), (x + 1, ax - x)]
                    for dy, wy in [(y, 1 - ay + y), (y + 1, ay - y)]
                )

            e.append(abs(h[r, c] - interp(raw_h)))
            hue.append(abs(color[2 * r, 2 * c].astype(float) - photo_adjust(interp(raw_color))).mean())
    check(np.percentile(e, 99) < 0.01, "Sai căn chỉnh DEM / nguồn Terrarium")
    check(np.mean(hue) < 7, "Sai căn chỉnh EOX hoặc màu bất thường")
    if len(list((CACHE / "worldcover").glob("*/*.bin"))) >= 10:
        import sources
        from worldcover import mosaic

        # Forbid any network request during offline verification.
        def no_network(*args, **kwargs):
            raise ValueError("Thiếu khối WorldCover trong bộ nhớ đệm")

        with patch.object(sources, "urlopen", no_network):
            wc = mosaic()
        check(np.all(water[wc == 80] == 255), "Mất nước WorldCover")
        check(np.array_equal(biome[..., 0] > 0, (wc == 10) & (water == 0)), "Sai lớp cây")
        check(np.array_equal(biome[..., 1] > 0, np.isin(wc, [20, 30]) & (water == 0)), "Sai lớp bụi/cỏ")
        check(
            np.array_equal(biome[..., 2] > 0, np.isin(wc, [40, 50, 60]) & (water == 0)), "Sai lớp đất trống"
        )
    print(
        f"{len(e)} điểm đối chiếu ô gốc. P99 sai lệch DEM {np.percentile(e, 99):.4f} m, sai số màu TB {np.mean(hue):.2f}/255."
    )


def verify(output=OUT):
    def read(name):
        return json.loads((output / name).read_text("utf8"))

    meta = read("metadata.json")
    check(meta["bbox"] == BBOX and meta["origin"] == {"lat": LAT, "lon": LON}, "Sai hệ tọa độ")
    check(meta["rowOrder"] == "north-to-south" and meta["columnOrder"] == "west-to-east", "Sai chiều lưới")
    check(set(meta["files"]) == set(meta["hashes"]) | {"metadata.json"}, "Danh mục tệp và mã băm không khớp")
    check(meta["worldCoverTiles"] == ["N09E108", "N12E108"], "Thiếu ô WorldCover")
    for k, v in zip(
        ("metersPerDegLon", "metersPerDegLat", "metersPerPixelX", "metersPerPixelZ"), (MLON, MLAT, DX, DZ)
    ):
        check(math.isclose(meta[k], v), k)
    for path in meta["files"]:
        check((output / path).exists(), f"Thiếu {path}")
        if path != "metadata.json":
            check(
                sha256((output / path).read_bytes()).hexdigest() == meta["hashes"][path],
                f"{path} đã thay đổi",
            )
    w, h = meta["width"], meta["height"]
    n_bytes = (output / "heightmap.bin").stat().st_size
    check(w == h == DEM_SIZE and n_bytes == w * h * 4, "Sai kích thước DEM")
    dem = np.fromfile(output / "heightmap.bin", "<f4").reshape(h, w)
    check(
        np.isfinite(dem).all() and dem.min() > 600 and dem.max() < 2750, "DEM NaN/Inf hoặc giá trị bất thường"
    )
    check(
        meta["minElev"] == meta["baseElevOffset"] == dem.min() and meta["maxElev"] == dem.max(), "Sai min/max"
    )
    check(all(np.abs(np.diff(dem, axis=k)).max() < 90 for k in [0, 1]), "Đột biến cao độ")
    print(f"DEM {w}×{h}, {n_bytes:,} byte, NaN/Inf = 0, min {dem.min():.2f} m, max {dem.max():.2f} m.")
    pois = {p["id"]: p for p in read("pois.json")}
    check(set(pois) == {"nuiba", "nuiong", "radar", "gate", "station", "lake"}, "Thiếu POI")
    for k, ref in [("nuiba", 2167), ("nuiong", 2124), ("radar", 1929)]:
        p = pois[k]
        z = height(dem, (p["lon"], p["lat"]))
        check(abs(z - ref) <= 50 and abs(z - p["demElevation"]) < 0.01, f"{k}: {z:.2f} m ngoài dung sai")
        print(f"{p['name']}: {z:.2f} m, mốc {ref} m, chênh {z - ref:+.2f} m.")
    arrays = {}
    for name, spec in meta["grids"].items():
        expected = (
            DEM_SIZE
            if name in ("heightmap.bin", "heightmap_preview.png", "normalmap.png", "ao_cavity.png")
            else MAP_SIZE
        )
        check(
            spec["bbox"] == BBOX
            and (spec["first"], spec["last"]) == ("NW", "SE")
            and not spec["flipY"]
            and spec["sampling"] == "nodes"
            and spec["width"] == spec["height"] == expected,
            f"{name}: sai lưới",
        )
        if name.endswith(".bin"):
            continue
        with Image.open(output / name) as image:
            check(image.size == (expected, expected) and image.mode == spec["mode"], f"{name}: sai ảnh")
            arrays[Path(name).stem] = np.asarray(image)
    preview = arrays["heightmap_preview"]
    check(
        preview.dtype == np.uint16
        and np.abs(preview.astype(float) / 65535 * np.ptp(dem) + dem.min() - dem).max() < 0.01,
        "Sai ảnh 16 bit",
    )
    check(
        np.abs(arrays["normalmap"].astype(float) / 127.5 - 1 - normals(dem)).max() < 0.0041, "Sai pháp tuyến"
    )
    check(np.abs(arrays["ao_cavity"] / 255 - cavity(dem)).max() < 0.002, "Sai AO")
    water, biome = arrays["landcover_water"], arrays["landcover_biome"]
    hydro, color = arrays["lake_field"], arrays["albedo"]
    check(water.ndim == 2 and biome.shape[2] == 3 and color.shape[0] >= 2048, "Sai cấu trúc lớp phủ")
    check(
        np.array_equal(hydro[..., 2] > 0, water > 0) and not biome[water > 0].any(), "Mặt nước lệch lớp phủ"
    )
    r, c = [round(n) for n in pixels(pois["lake"]["lon"], pois["lake"]["lat"], MAP_SIZE)]
    check(water[r, c] and not water[-1 - r, c] and hydro[r, c, 2] > 120, "Mốc hồ lệch vị trí")
    check(
        abs(1000 + (int(hydro[r, c, 0]) * 256 + int(hydro[r, c, 1])) / 10 - meta["lake"]["level"]) < 0.06,
        "Sai mực hồ",
    )
    check(color[biome[..., 0] > 0].mean() + 14 < color[biome[..., 2] > 0].mean(), "Sai hướng ảnh vệ tinh")
    check_sources(dem, color, biome, water, meta)
    hr = meta["horizon"]
    far = np.fromfile(output / "horizon.bin", dtype=[("xyz", "<f4", (3,)), ("rgba", "u1", (4,))])
    check(
        hr["segments"] == w - 1
        and hr["stride"] == far.itemsize
        and hr["rings"] >= 2
        and len(far) == hr["rings"] * hr["segments"]
        and np.isfinite(far["xyz"]).all(),
        "Sai dữ liệu đường chân trời",
    )
    print(
        f"{meta['satelliteSource']}, {len(meta['grids'])} lưới thống nhất tây bắc → đông nam. Hồ {meta['lake']['level']} m."
    )
    print(f"OSM {meta['osmElements']} đối tượng. GPX: {meta['gpx'] or 'không có'}.")
    routes = read("trails.geojson")["features"]
    check(len(routes) == 3 and {f["id"] for f in routes} == {"radar", "nuiba", "jeep"}, "Thiếu tuyến")
    for feature in routes:
        p = feature["properties"]
        coords = feature["geometry"]["coordinates"]
        check(
            len(coords) == len(p["distances"]) == len(p["enu"]) > 1 and p["distances"][0] == 0,
            "Thiếu thông số tuyến",
        )
        check(p["distanceM"] == p["distances"][-1] >= 1, "Sai chiều dài tuyến")
        check(0 <= p["jeepMeters"] <= p["distanceM"], "Sai cự ly xe Jeep")
        check(all(a < b for a, b in zip(p["distances"], p["distances"][1:])), "Trùng cự ly liên tiếp")
        check_route_sources(p, coords)
        length = 0
        for i, (lon, lat, z) in enumerate(coords):
            x, y = local(lon, lat)
            if i:
                length += distance(coords[i - 1][:2], (lon, lat))
            check(
                math.dist(p["enu"][i], [x, z - meta["baseElevOffset"], y]) < 0.012
                and abs(z - height(dem, (lon, lat))) < 0.01,
                "Sai tọa độ tuyến",
            )
            check(abs(p["distances"][i] - length) < 0.011, "Sai cự ly cộng dồn")
        gap = sum(g["meters"] for g in p["gaps"])
        print(f"{feature['id']} {length / 1000:.3f} km, {p['baseSource']}, nội suy {gap:.2f} m.")
    size = sum(p.stat().st_size for p in output.rglob("*") if p.is_file())
    print(f"ĐẠT · public/data {size:,} byte ({size / 1048576:.2f} MiB).")


def check_route_sources(p, coords):
    turn = p.get("simulatedReturnFromM")
    if turn is not None:
        check(p["baseSource"] == "gpx" and p["roundTrip"], "Sai nguồn lượt về")
        check(len(coords) % 2 == 1 and coords == coords[::-1], "Lượt về không trùng lối lên")
        check(p["distances"][len(coords) // 2] == turn, "Sai điểm quay đầu")
    bridges = {g["start"]: g["meters"] for g in p["gaps"]}
    check(len(bridges) == len(p["gaps"]), "Lặp đoạn nối nội suy")
    check(not bridges or p["source"] == "interpolated", "Thiếu nhãn nội suy")
    cursor = 0
    for leg in p["segments"]:
        check(leg["start"] == cursor and cursor < leg["end"] < len(coords), "Chặng chưa liền nhau")
        if leg["source"] == "interpolated":
            check(leg["end"] == cursor + 1 and cursor in bridges, "Thiếu chiều dài đoạn nối")
            check(
                abs(bridges.pop(cursor) - distance(coords[cursor][:2], coords[cursor + 1][:2])) < 0.011,
                "Sai chiều dài nội suy",
            )
        elif turn is not None and p["distances"][cursor] >= turn:
            check(leg["source"] == "retraced", "Lượt về mô phỏng bị ghi nhầm thành GPX")
        else:
            check(
                leg["source"] == p["baseSource"] and (leg["source"] == "gpx" or leg.get("way")), "Thiếu nguồn"
            )
            check(turn is None or p["distances"][leg["end"]] <= turn, "Chặng GPX vượt điểm quay đầu")
        cursor = leg["end"]
    check(cursor == len(coords) - 1, "Thiếu nguồn gốc đoạn cuối")
    check(not bridges, "Đoạn nối chưa được gắn nguồn")


if __name__ == "__main__":
    verify()
