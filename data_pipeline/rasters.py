"""Build aligned point-sampled rasters directly from Web Mercator pixel centres."""

import logging
import math
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

from geo import (
    DEM_SIZE,
    DX,
    DZ,
    MAP_SIZE,
    MLAT,
    MLON,
    OUT,
    E,
    N,
    S,
    W,
    geographic,
    local,
    pixels,
    slippy,
)
from sources import get_satellite, load_tiles
from worldcover import mosaic

log = logging.getLogger(__name__)


def nodes(size):
    return np.meshgrid(np.linspace(W, E, size), np.linspace(N, S, size))


def tile_array(tiles, terrain):
    z, x0, y0 = min(p[0] for p in tiles), min(p[1] for p in tiles), min(p[2] for p in tiles)
    nx, ny = max(p[1] for p in tiles) + 1 - x0, max(p[2] for p in tiles) + 1 - y0
    shape = (ny * 256, nx * 256) if terrain else (ny * 256, nx * 256, 3)
    full = np.full(shape, np.nan, np.float32)
    for (_, x, y), data in tiles.items():
        if not data:
            continue
        with Image.open(BytesIO(data)) as image:
            if image.size != (256, 256):
                raise ValueError(f"Ô {z}/{x}/{y}: kích thước sai")
            a = np.asarray(image.convert("RGB"), np.float32)
        r, c = 256 * (y - y0), 256 * (x - x0)
        full[r : r + 256, c : c + 256] = (
            a[..., 0] * 256.0 + a[..., 1] + a[..., 2] / 256.0 - 32768.0 if terrain else a
        )
    return full, (z, x0, y0)


def mercator(lon, lat, origin):
    zoom, x0, y0 = origin
    x = ((lon + 180) / 360 * 2**zoom - x0) * 256 - 0.5
    y = ((1 - np.arcsinh(np.tan(np.deg2rad(lat))) / np.pi) * 2 ** (zoom - 1) - y0) * 256 - 0.5
    return y, x


def sample(data, at, order=1):
    if data.ndim == 3:
        return np.stack([sample(data[..., c], at, order) for c in range(data.shape[2])], -1)
    return ndi.map_coordinates(data, at, order=order, mode="nearest")


def repair(raw, zoom):
    # Isolated decoding spikes also occur within successful AWS responses, especially
    # near water. Reject only jumps far beyond local slopes, without smoothing peaks.
    median = ndi.median_filter(raw, size=3, mode="nearest")
    invalid = np.isfinite(raw) & (np.abs(raw - median) > 125 * 2 ** (14 - zoom))
    if zoom >= 13:
        invalid |= (raw < 600) | (raw > 2800)
    raw[invalid] = np.nan
    holes = ~np.isfinite(raw)
    n = int(holes.sum())
    if n:
        log.warning("Terrarium z%d: %d mẫu không hợp lệ, nội suy từ lân cận hữu hạn", zoom, n)
        if n > raw.size * 0.08 or not (~holes).any():
            raise ValueError("Thiếu quá nhiều mẫu DEM. Không xuất địa hình.")
        # Normalised, distance-weighted neighbours. Large connected gaps are rejected.
        for _ in range(5):
            if not holes.any():
                break
            kernel = np.array([[0.707, 1, 0.707], [1, 0, 1], [0.707, 1, 0.707]])
            weights = ndi.convolve((~holes).astype(np.float32), kernel)
            numerator = ndi.convolve(np.where(holes, 0.0, raw), kernel)
            usable = holes & (weights > 0)
            raw[usable] = numerator[usable] / weights[usable]
            holes = ~np.isfinite(raw)
        if holes.any():
            raise ValueError("Lỗ DEM quá rộng để nội suy tin cậy")
    return n


def terrain():
    tiles = load_tiles()
    full, origin = tile_array(tiles, True)
    missing = [k for k, v in tiles.items() if not v]
    if missing:
        log.warning("Đánh dấu NaN cho %s. Dùng cha Terrarium z13.", missing)
        # Request the complete z13 extent so the half-pixel border crosses parent tiles correctly.
        parent, po = tile_array(load_tiles(zoom=13), True)
        for _, x, y in missing:
            r, c = 256 * (y - origin[2]), 256 * (x - origin[1])
            yy, xx = np.mgrid[:256, :256]
            at = (
                (yy + 0.5) * 0.5 - 0.5 + (y * 0.5 - po[2]) * 256,
                (xx + 0.5) * 0.5 - 0.5 + (x * 0.5 - po[1]) * 256,
            )
            full[r : r + 256, c : c + 256] = sample(parent, at)
    bad = repair(full, 14)
    h = sample(full, mercator(*nodes(DEM_SIZE), origin))
    if not np.isfinite(h).all():
        raise ValueError("DEM còn NaN/Inf")
    return h, {"z14": len(tiles) - len(missing), "parentFallback": missing, "interpolatedSourcePixels": bad}


def normals(h):
    gz, gx = np.gradient(h, DZ, DX, edge_order=2)
    norm = np.stack([-gx, np.ones_like(h), -gz], -1)
    norm /= np.linalg.norm(norm, axis=2, keepdims=True)
    return norm


def cavity(h):
    # Approximate sky occlusion by the positive local horizon in eight azimuths.
    exposure = np.zeros_like(h)
    for a in np.arange(8) * math.pi / 4:
        horizon = np.zeros_like(h)
        for radius in (2, 6, 14, 32, 68, 128):
            dr, dc = round(math.sin(a) * radius), round(math.cos(a) * radius)
            higher = ndi.shift(h, (dr, dc), order=0, mode="nearest") - h
            horizon = np.maximum(horizon, higher / math.hypot(dr * DZ, dc * DX))
        exposure += np.arctan(horizon) / 8
    crease = np.maximum(ndi.gaussian_filter(h, 1.9) - h, 0)
    return np.clip(1 - exposure * 0.82 - crease * 0.035, 0.46, 1)


def photo_adjust(rgb):
    # Lift the dark EOX forest shadows, retain local hue and restrain bright greenhouses.
    base = np.clip((rgb - np.array([3, 4, 5], np.float32)) / 249, 0, 1)
    y = np.sum(base * np.array([0.213, 0.715, 0.072], np.float32), axis=-1, keepdims=True)
    return np.clip((base * 0.9 + y * 0.10) ** 0.86 * 251 + 4, 0, 255).astype(np.uint8)


def satellite():
    year, tiles = get_satellite()
    full, origin = tile_array(tiles, False)
    color = photo_adjust(sample(full, mercator(*nodes(MAP_SIZE), origin), order=3))
    return color, year


def water_polygons(elements):
    """Accept closed ways and assemble complete outer/inner rings from OSM relations."""
    from shapely.geometry import LineString
    from shapely.ops import polygonize, unary_union

    polygons = []
    for row in elements:
        tags = row.get("tags", {})
        if not ("water" in tags or tags.get("natural") == "water"):
            continue
        rings = {"outer": [], "inner": []}
        for seg in row.get("members", [row]):
            coords = [(n["lon"], n["lat"]) for n in seg.get("geometry", []) if n]
            if len(coords) >= 2:
                rings["inner" if seg.get("role") == "inner" else "outer"].append(LineString(coords))
        if not rings["outer"]:
            continue
        outer, inner = (unary_union(list(polygonize(rings[key]))) for key in ("outer", "inner"))
        if not outer.is_empty:
            polygons.append((row["id"], outer.difference(inner)))
    return polygons


def landcover(h, elements):
    classes = mosaic()
    osm = Image.new("L", (MAP_SIZE, MAP_SIZE))
    draw = ImageDraw.Draw(osm)
    polygons = water_polygons(elements)
    for _, shape in polygons:
        for polygon in getattr(shape, "geoms", [shape]):
            draw.polygon(
                [tuple(round(v) for v in pixels(x, y, MAP_SIZE)[::-1]) for x, y in polygon.exterior.coords],
                fill=255,
            )
            for hole in polygon.interiors:
                draw.polygon(
                    [tuple(round(v) for v in pixels(x, y, MAP_SIZE)[::-1]) for x, y in hole.coords], fill=0
                )
    water = (classes == 80) | (np.asarray(osm) > 0)
    rgb = np.stack([classes == 10, np.isin(classes, [20, 30]), np.isin(classes, [40, 50, 60])], -1)
    rgb[water] = False
    # Separate surfaces for disconnected ponds. Encode decimetres relative to
    # 1000 m with RG and the distance from shore with B.
    groups, n = ndi.label(water, structure=np.ones((3, 3)))
    heights = sample(h, pixels(*nodes(MAP_SIZE)))
    levels = ndi.median(heights, labels=groups, index=np.arange(1, n + 1))
    areas = np.bincount(groups.ravel())
    sizes = np.argsort(areas[1:])[::-1] + 1
    inner = ndi.distance_transform_edt(water, sampling=(DZ / 2, DX / 2))
    index = ndi.distance_transform_edt(~water, return_distances=False, return_indices=True)
    nearest = groups[tuple(index)] - 1
    level = np.rint((levels[nearest] - 1000) * 10).astype(np.uint16)
    packed = np.stack([level >> 8, level & 255, np.minimum(255, inner * 1.7)], -1).astype(np.uint8)
    lake_id = next((idx for idx in sizes if np.argwhere(groups == idx)[0, 1] < MAP_SIZE * 0.16), None)
    if lake_id is None:
        raise ValueError("Không tìm thấy mặt hồ Đan Kia trong lớp nước")
    # POI at an interior point of the mapped reservoir, not a point on the shore.
    rows, cols = np.nonzero(groups == lake_id)
    interior = np.minimum(inner[rows, cols], cols * DX * 0.5)
    score = interior / (1 + np.hypot(rows - rows.mean(), cols - cols.mean()) / 460)
    r, c = int(rows[score.argmax()]), int(cols[score.argmax()])
    lake = {
        "id": int(lake_id),
        "lat": N - r * (N - S) / (MAP_SIZE - 1),
        "lon": W + c * (E - W) / (MAP_SIZE - 1),
        "level": round(float(levels[lake_id - 1]), 2),
        "inBoundsPixels": int(areas[lake_id]),
        "polygons": [k for k, _ in polygons],
    }
    return rgb.astype(np.uint8) * 255, water.astype(np.uint8) * 255, packed, lake, polygons


def png(name, values):
    Image.fromarray(values).save(name, optimize=True)


def bake(h, color, biome, water, hydrology, output=OUT):
    h.astype("<f4").tofile(output / "heightmap.bin")
    png(
        output / "heightmap_preview.png",
        np.rint((h - h.min()) / (h.max() - h.min()) * 65535).astype(np.uint16),
    )
    png(output / "normalmap.png", np.rint((normals(h) + 1) * 127.5).astype(np.uint8))
    png(output / "ao_cavity.png", np.rint(cavity(h) * 255).astype(np.uint8))
    Image.fromarray(color).save(output / "albedo.webp", method=6, quality=93, exact=True)
    png(output / "landcover_biome.png", biome)
    png(output / "landcover_water.png", water)
    png(output / "lake_field.png", hydrology)


def horizon_samples(lon, lat, year):
    """Use a real, coarser level if a peripheral tile cannot be retrieved."""
    for zoom in (11, 10):
        x0, y0 = slippy(lon.min(), lat.max(), zoom)
        x1, y1 = slippy(lon.max(), lat.min(), zoom)
        coords = [
            (zoom, i, j)
            for i in range(int(x0 - 0.5 / 256), int(x1 + 0.5 / 256) + 1)
            for j in range(int(y0 - 0.5 / 256), int(y1 + 0.5 / 256) + 1)
        ]
        dem, origin = tile_array(load_tiles(None, zoom, coords), True)
        rgb, _ = tile_array(load_tiles(year, zoom, coords), False)
        if np.isfinite(rgb).all() and np.isfinite(dem).all():
            repair(dem, zoom)
            return (
                sample(dem, mercator(lon, lat, origin)),
                photo_adjust(sample(rgb, mercator(lon, lat, origin))),
                zoom,
            )
        log.warning("Thiếu nguồn vùng xa ở z%d. Loại bỏ mức này.", zoom)
    raise RuntimeError("Cả hai mức lưới của vùng chân trời đều thiếu ô nguồn")


def horizon(h, color, year, lake, polygons, output=OUT):
    """Non-raster perimeter mesh. Extend sight lines using lower resolution real data.
    The core has its own exact geographic bounds. No synthetic mountains at the edge.
    """
    from shapely import contains_xy

    seg, rings = 256, 78
    u = np.linspace(-1, 1, seg, endpoint=False)
    sx = np.concatenate((u, np.ones_like(u), -u, -np.ones_like(u)))
    sz = np.roll(sx, seg)
    # North edge, then clockwise. Use closer spacing near the edge of the DEM.
    scale = 1 + np.expm1(np.linspace(0, np.log(4.75), rings))[:, None]
    x = sx[None, :] * scale * (E - W) * MLON / 2
    z = sz[None, :] * scale * (N - S) * MLAT / 2 + local(W, (S + N) / 2)[1]
    lon, lat = geographic(x, z)
    elev, colors, zoom = horizon_samples(lon, lat, year)
    elev[0] = sample(h, pixels(lon[0], lat[0]))
    colors[0] = sample(color, pixels(lon[0], lat[0], MAP_SIZE))
    water = np.zeros(elev.shape, np.uint8)
    for oid, poly in polygons:
        if oid == 64737684:
            inside = contains_xy(poly, lon, lat)
            elev[1:][inside[1:]] = lake["level"]
            water[inside] = 255
    vertices = np.empty(elev.shape, dtype=[("xyz", "<f4", (3,)), ("rgb", "u1", (3,)), ("water", "u1")])
    vertices["xyz"] = np.stack([x, elev, z], -1)
    vertices["rgb"], vertices["water"] = colors, water
    vertices.tofile(output / "horizon.bin")
    return {
        "rings": rings,
        "segments": seg * 4,
        "stride": 16,
        "zoom": zoom,
        "layout": "float32 LE x,elev,z + uint8 sRGB,water",
    }
