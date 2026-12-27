"""Regression tests. Run with python -m unittest discover -s data_pipeline -v."""

import json
import unittest
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import call, patch
from urllib.error import HTTPError

import numpy as np

import geo
import rasters
import sources
import trails
from verify_data import check_route_sources


class SourceTests(unittest.TestCase):
    def test_404_retries_and_reuses_cache(self):
        # No live request. Two 404 responses followed by a valid cached payload.
        error = HTTPError(sources.OVERPASS[0], 404, "Not found", {}, None)
        valid = (geo.OUT / "pois.json").read_bytes()
        stream = BytesIO(valid)
        stream.headers = {}
        with (
            TemporaryDirectory() as folder,
            patch.object(sources, "CACHE", Path(folder)),
            patch.object(sources, "urlopen", side_effect=[error, error, stream]) as http,
            patch.object(sources.time, "sleep") as sleep,
        ):

            def download():
                return sources.fetch(sources.OVERPASS[0], "fixture.json", lambda raw: raw == valid)

            self.assertEqual(download(), valid)
            self.assertEqual(download(), valid)
            self.assertEqual(http.call_count, 3)
            self.assertEqual(sleep.call_args_list, [call(1.5), call(3.0)])

    def test_damaged_tile_is_rejected(self):
        self.assertFalse(sources.is_png(b"not-a-tile IEND"))
        self.assertFalse(sources.is_jpg(b"xx" * 800 + b"\xff\xd9"))

    def test_complete_eox_year_fallback(self):
        with (
            patch.object(sources, "raster_tile", side_effect=[None, b"ok"]),
            patch.object(sources, "load_tiles", return_value={"verified": b"ok"}) as get,
        ):
            year, _ = sources.get_satellite()
            self.assertEqual(year, 2024)
            get.assert_called_once_with(2024)

    def test_large_dem_hole_is_rejected(self):
        h = np.fromfile(geo.OUT / "heightmap.bin", "<f4").reshape((1025, 1025))
        h[320:366, 630:670] = np.nan
        with self.assertRaisesRegex(ValueError, "rộng"):
            rasters.repair(h, 14)

    def test_parent_fallback_with_real_cached_tile(self):
        def download(year=None, zoom=14):
            self.assertIsNone(year)
            result = {}
            for z, x, y in geo.tiles(zoom):
                file = geo.CACHE / f"terrarium/{z}/{x}/{y}.png"
                if not file.exists():
                    self.skipTest("Cần bộ nhớ đệm Terrarium z13 và z14 để kiểm tra ô cha")
                result[(z, x, y)] = file.read_bytes()
            if zoom == 14:
                result[missing] = None
            return result

        coord = geo.slippy(geo.LON, geo.LAT, 14)
        missing = (14, int(coord[0]), int(coord[1]))
        with patch.object(rasters, "load_tiles", side_effect=download):
            grid, description = rasters.terrain()
        self.assertEqual(description["parentFallback"], [missing])
        self.assertTrue(np.isfinite(grid).all() and (grid > 600).all())
        direct = np.fromfile(geo.OUT / "heightmap.bin", "<f4").reshape(grid.shape)
        error = np.abs(grid - direct)
        self.assertGreater(np.sum(error > 0.001), 1000)
        self.assertLess(np.percentile(error, 99.9), 25)

    def test_osm_gap_is_never_silent(self):
        anchors = {**trails.ANCHORS, **{ref[0]: ref[1:3] for ref in trails.REFERENCES.values()}}
        path = trails.from_osm(trails.ROAD, {}, anchors, anchors[2688028660])
        self.assertTrue(path.gaps)
        self.assertTrue(all(item["source"] == "interpolated" for item in path.sources))

    def test_local_gpx_named_and_interrupted(self):
        source = json.loads((geo.OUT / "trails.geojson").read_text("utf8"))["features"][0]["geometry"][
            "coordinates"
        ]
        body = ['<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk>']
        for segment in [source[:5], source[6:12]]:
            body.append("<trkseg>")
            for lon, lat, elevation in segment:
                body.append(f'<trkpt lat="{lat}" lon="{lon}"><ele>{elevation}</ele></trkpt>')
            body.append("</trkseg>")
        body.append("</trk></gpx>")
        with TemporaryDirectory() as folder:
            (Path(folder) / "Đồi Radar.gpx").write_text("".join(body), "utf8")
            result = trails.imports(Path(folder))
        self.assertEqual(list(result), ["radar"])
        self.assertEqual(len(result["radar"].gaps), 1)
        self.assertEqual([s["source"] for s in result["radar"].sources], ["gpx", "interpolated", "gpx"])

    def test_gpx_too_short_does_not_replace_a_valid_route(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)
            (path / "radar.gpx").write_text(
                '<gpx><trk><trkseg><trkpt lat="12.030000" lon="108.44"/>'
                '<trkpt lat="12.030001" lon="108.44"/></trkseg></trk></gpx>',
                "utf8",
            )
            with self.assertLogs("trails", level="WARNING") as log:
                self.assertEqual(trails.imports(path), {})
            self.assertIn("ngắn hơn 1 m", log.output[0])

    def test_simulated_descent_has_its_own_source(self):
        # Feed the outward half of the shipped route back through the offline pipeline.
        features = json.loads((geo.OUT / "trails.geojson").read_text("utf8"))["features"]
        coords = next(f["geometry"]["coordinates"] for f in features if f["id"] == "nuiba")
        outbound = [(lon, lat) for lon, lat, _ in coords[: len(coords) // 2 + 1]]
        body = "".join(f'<trkpt lat="{lat}" lon="{lon}"/>' for lon, lat in outbound)
        h = np.fromfile(geo.OUT / "heightmap.bin", "<f4").reshape((1025, 1025))
        lake = json.loads((geo.OUT / "metadata.json").read_text("utf8"))["lake"]
        with TemporaryDirectory() as folder:
            path = Path(folder)
            (path / "nuiba.gpx").write_text(f"<gpx><trk><trkseg>{body}</trkseg></trk></gpx>", "utf8")
            local = trails.imports(path)
            with (
                patch.object(trails, "imports", return_value=local),
                self.assertLogs("trails", level="WARNING"),
            ):
                trails.build_paths(h, [], lake, path)
            result = json.loads((path / "trails.geojson").read_text("utf8"))["features"]
        feature = next(f for f in result if f["id"] == "nuiba")
        props, route = feature["properties"], feature["geometry"]["coordinates"]
        self.assertEqual(len(route), 2 * len(outbound) - 1)
        self.assertEqual([leg["source"] for leg in props["segments"]], ["gpx", "retraced"])
        check_route_sources(props, route)
        props["segments"][-1]["source"] = "gpx"
        with self.assertRaisesRegex(ValueError, "Lượt về mô phỏng"):
            check_route_sources(props, route)

    def test_missing_interpolation_is_rejected(self):
        routes = json.loads((geo.OUT / "trails.geojson").read_text("utf8"))["features"]
        feature = next(f for f in routes if f["properties"]["gaps"])
        props = feature["properties"]
        props["gaps"].pop()
        with self.assertRaisesRegex(ValueError, "đoạn nối"):
            check_route_sources(props, feature["geometry"]["coordinates"])


if __name__ == "__main__":
    unittest.main()
