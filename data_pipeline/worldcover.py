"""Windowed COG access for WorldCover v200. Read the original level, not its overviews."""

import logging
import math
import struct
import zlib
from concurrent.futures import ThreadPoolExecutor

from geo import MAP_SIZE, E, N, S, W, cover_tiles
from sources import read_range

log = logging.getLogger(__name__)

PPD = 12000  # pixels per degree at native resolution


def blocks(name, lon, lat):
    # Explicitly validate TIFF layout so a future change cannot silently move the grid.
    data = read_range(name, 0, 65536)
    if data[:4] != b"II*\x00":
        raise ValueError(f"{name}: định dạng TIFF không hỗ trợ")
    pos = struct.unpack_from("<I", data, 4)[0]
    num = struct.unpack_from("<H", data, pos)[0]
    tags = {}
    for i in range(num):
        tag, kind, count, offset = struct.unpack_from("<HHII", data, pos + 2 + 12 * i)
        tags[tag] = kind, count, offset

    def array(tag, kind):
        _, count, offset = tags[tag]
        return struct.unpack_from(f"<{count}{kind}", data, offset)

    for tag, value in {256: 36000, 257: 36000, 258: 8, 259: 8, 277: 1, 317: 1}.items():
        if tags[tag][2] != value:
            raise ValueError(f"{name}: thẻ TIFF {tag} đã thay đổi")
    tx, ty = tags[322][2], tags[323][2]
    offsets, sizes = array(324, "I"), array(325, "I")
    sx, sy, _ = array(33550, "d")
    x0, y0 = array(33922, "d")[3:5]
    if abs(sx * PPD - 1) + abs(sy * PPD - 1) + abs(x0 - lon) + abs(y0 - lat - 3) > 1e-7:
        raise ValueError(f"{name}: sai phạm vi địa lý")
    left, right = max(W, lon), min(E, lon + 3)
    bottom, top = max(S, lat), min(N, lat + 3)
    for r in range(math.floor((y0 - top) * PPD / ty), math.ceil((y0 - bottom) * PPD / ty)):
        for c in range(math.floor((left - x0) * PPD / tx), math.ceil((right - x0) * PPD / tx)):
            i = r * math.ceil(36000 / tx) + c
            yield (
                name,
                offsets[i],
                sizes[i],
                round((N - y0) * PPD) + r * ty,
                round((x0 - W) * PPD) + c * tx,
                min(ty, 36000 - r * ty),
                min(tx, 36000 - c * tx),
                ty,
                tx,
            )


def unpack(block):
    name, offset, length, row, col, h, w, ty, tx = block
    raw = zlib.decompress(read_range(name, offset, length))
    if len(raw) != ty * tx:
        raise ValueError(f"{name}: khối nén COG thiếu byte")
    return raw, row, col, h, w, ty, tx


def windows():
    keys = [block for land in cover_tiles() for block in blocks(*land)]
    with ThreadPoolExecutor(4) as pool:
        result = list(pool.map(unpack, keys))
    log.info("WorldCover %s: %d khối COG", [key[0] for key in cover_tiles()], len(result))
    return result


def mosaic():
    import numpy as np

    # Retain all overlapping blocks from both sources on ONE continuous native lattice
    # before cutting and sampling node locations. The latitude 12 row belongs to N09.
    pieces = windows()
    w, h = round((E - W) * PPD), round((N - S) * PPD)
    padded = np.zeros((h + 2048, w + 2048), dtype=np.uint8)
    for raw, row, col, hh, ww, ty, tx in pieces:
        a = np.frombuffer(raw, np.uint8).reshape(ty, tx)
        r, c = row + 1024, col + 1024
        padded[r : r + hh, c : c + ww] = a[:hh, :ww]
    native = padded[1024 : h + 1024, 1024 : w + 1024]
    if not np.isin(native, [10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100]).all():
        raise ValueError("Khoảng trống trong WorldCover")
    rows = np.minimum((np.arange(MAP_SIZE) * h) // (MAP_SIZE - 1), h - 1)
    cols = np.minimum((np.arange(MAP_SIZE) * w) // (MAP_SIZE - 1), w - 1)
    return native[np.ix_(rows, cols)]


if __name__ == "__main__":
    windows()
