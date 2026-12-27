import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null, hmr: false },
})
try {
  const { buildIndices } = await vite.ssrLoadModule('/src/scene/terrain/mesh.ts')
  const { TerrainSampler, decodeHeightmap } = await vite.ssrLoadModule('/src/scene/terrain/terrainSampler.ts')
  const raw = readFileSync('public/data/heightmap.bin')
  const meta = JSON.parse(readFileSync('public/data/metadata.json'))
  const t = new TerrainSampler({
    meta,
    heights: decodeHeightmap(meta, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)),
  })
  for (const p of JSON.parse(readFileSync('public/data/pois.json'))) {
    const [x, y, z] = t.geoToWorld(p.lat, p.lon)
    const check = t.worldToGeo(x, z)
    assert.ok(Math.abs(check.lat - p.lat) < 1e-9 && Math.abs(check.lon - p.lon) < 1e-9)
    assert.ok(Math.abs(p.demElevation - y - meta.minElev) < 0.01)
    assert.ok(Math.abs(Math.hypot(...t.sampleNormal(x, z)) - 1) < 1e-7)
    t.vertical = 1.8
    assert.ok(Math.abs(t.sampleHeight(x, z) - y * 1.8) < 1e-6)
    t.vertical = 1
  }
  assert.ok(t.minZ < 0 && t.minX < 0 && t.maxZ > 0 && t.maxX > 0)
  assert.equal(t.sampleElevation(t.minX, t.minZ), t.data.heights[0])
  const { makeTrack, atDistance } = await vite.ssrLoadModule('/src/scene/trails/track.ts')
  for (const route of JSON.parse(readFileSync('public/data/trails.geojson')).features) {
    const track = makeTrack(route, t)
    const { distances, enu, jeepMeters } = route.properties
    const gpx = makeTrack({ ...route, properties: { ...route.properties, baseSource: 'gpx' } }, t)
    for (let i = 0; i < enu.length; i++) {
      const p = atDistance(gpx, distances[i])
      assert.ok(Math.hypot(p.x - enu[i][0], p.z - enu[i][2]) < 1e-6)
    }
    for (const r of [track, gpx]) {
      for (let j = 1; j < r.samples.length; j++)
        assert.ok(r.samples[j].dist - r.samples[j - 1].dist < 6.60001)
      const atStop = atDistance(r, jeepMeters)
      assert.equal(atStop.minutes, 0)
      assert.equal(atStop.ascent, 0)
      if (jeepMeters < r.length) assert.ok(atDistance(r, jeepMeters + 1).minutes > 0)
      assert.ok(Math.abs(atDistance(r, r.length).minutes - r.minutes) < 1e-8)
    }
  }
  for (const step of [1, 2, 4, 8]) {
    const idx = buildIndices(step)
    const counts = new Map()
    let area = 0
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = idx.subarray(i, i + 3)
      const x = (n) => n % 129,
        z = (n) => Math.floor(n / 129)
      const signed = (z(b) - z(a)) * (x(c) - x(a)) - (z(c) - z(a)) * (x(b) - x(a))
      assert.ok(signed > 0)
      area += signed / 2
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const edge = Math.min(u, v) * 20000 + Math.max(u, v)
        counts.set(edge, (counts.get(edge) || 0) + 1)
      }
    }
    assert.equal(area, 128 ** 2)
    const edges = [...counts].filter(([, n]) => n === 1)
    assert.equal(edges.length, 4 * 128)
    for (const [e] of edges) assert.ok([1, 129].includes((e % 20000) - Math.floor(e / 20000)))
    assert.ok([...counts.values()].every((n) => n === 1 || n === 2))
  }
  console.log('Kiểm tra đạt. Tọa độ 6 POI, hệ số 1,8 và 512 cạnh biên khớp ở cả bốn mức chi tiết.')
} finally {
  await vite.close()
}
