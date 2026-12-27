"""WGS84 node grids. Coordinates, in order, are lon/lat, x/z or row/column as named."""

import json
import math
from pathlib import Path

BASE = Path(__file__).resolve().parent
CACHE, OUT = BASE / "cache", BASE.parent / "public" / "data"
OUT.mkdir(exist_ok=True, parents=True)
LAT, LON = 12.0472, 108.4400
S, W, N, E = 11.987, 108.380, 12.107, 108.500
BBOX = {"south": S, "west": W, "north": N, "east": E}
DEM_SIZE, MAP_SIZE = 1025, 2049
R = math.radians(LAT)
# Meridional and prime vertical radii of the WGS84 ellipsoid.
A, e2 = 6378137.0, 6.6943799901413165e-3
d = 1.0 - e2 * math.sin(R) ** 2
MLAT = math.pi / 180 * A * (1 - e2) / d**1.5
MLON = math.pi / 180 * A * math.cos(R) / math.sqrt(d)
DX, DZ = MLON * (E - W) / (DEM_SIZE - 1), MLAT * (N - S) / (DEM_SIZE - 1)


def local(lon, lat):
    return (lon - LON) * MLON, (LAT - lat) * MLAT


def geographic(x, z):
    return LON + x / MLON, LAT - z / MLAT


def pixels(lon, lat, size=DEM_SIZE):
    return (N - lat) / (N - S) * (size - 1), (lon - W) / (E - W) * (size - 1)


def slippy(lon, lat, zoom):
    return (
        (lon + 180) / 360 * 2**zoom,
        (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 2 ** (zoom - 1),
    )


def tiles(z):
    x0, y0 = slippy(W, N, z)
    x1, y1 = slippy(E, S, z)
    # Include the samples either side of the outermost nodes (bilinear filtering).
    return [
        (z, x, y)
        for y in range(math.floor(y0 - 0.5 / 256), math.floor(y1 + 0.5 / 256) + 1)
        for x in range(math.floor(x0 - 0.5 / 256), math.floor(x1 + 0.5 / 256) + 1)
    ]


def cover_tiles():
    for lat in range(math.floor(S / 3) * 3, math.ceil(N / 3) * 3, 3):
        for lon in range(math.floor(W / 3) * 3, math.ceil(E / 3) * 3, 3):
            name = f"{'N' if lat >= 0 else 'S'}{abs(lat):02}{'E' if lon >= 0 else 'W'}{abs(lon):03}"
            yield name, lon, lat


def write_json(path, data, pretty=False):
    path.write_text(
        json.dumps(
            data, ensure_ascii=False, allow_nan=False, indent=2 if pretty else None, separators=(",", ":")
        )
        + "\n",
        encoding="utf-8",
    )
