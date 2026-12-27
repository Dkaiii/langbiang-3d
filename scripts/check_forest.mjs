import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { PNG } from 'pngjs'
import { readFileSync } from 'node:fs'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null, hmr: false },
})
const file = (name) => readFileSync('public/data/' + name)
const json = (name) => JSON.parse(file(name))
const mask = (name) => {
  const img = PNG.sync.read(file(name + '.png'))
  return { size: img.width, bytes: img.data }
}
try {
  const { TerrainSampler } = await vite.ssrLoadModule('/src/scene/terrain/terrainSampler.ts')
  const { buildIndices } = await vite.ssrLoadModule('/src/scene/terrain/mesh.ts')
  const { BUDGET, scatterTrees, counts, STRIDE, EXCLUSIONS, corridors } = await vite.ssrLoadModule(
    '/src/scene/foliage/foliageScatter.ts',
  )
  const bytes = file('heightmap.bin')
  const grid = {
    meta: json('metadata.json'),
    biome: mask('landcover_biome'),
    water: mask('landcover_water'),
    hydro: mask('lake_field'),
    heights: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4),
  }
  const t = new TerrainSampler(grid)
  const pois = json('pois.json'),
    routes = json('trails.geojson').features
  const { blocked } = corridors(routes)
  let previous
  // Build a cell -> actual triangle lookup from the renderer's index buffers.
  // This exercises fan triangles without duplicating the sampler's formula.
  const tables = [1, 2, 4, 8].map((step) => {
    const table = new Map(),
      indices = buildIndices(step)
    for (let k = 0; k < indices.length; k += 3) {
      const vertices = Array.from(indices.subarray(k, k + 3), (n) => [n % 129, Math.floor(n / 129)])
      const x = vertices.reduce((s, v) => s + v[0], 0) / 3,
        z = vertices.reduce((s, v) => s + v[1], 0) / 3
      const cell = Math.floor(x / step) + Math.floor(z / step) * 128
      if (!table.has(cell)) table.set(cell, [])
      table.get(cell).push(vertices)
    }
    return table
  })
  function meshHeight(x, z, lod) {
    const u = (x - t.minX) / grid.meta.metersPerPixelX,
      v = (z - t.minZ) / grid.meta.metersPerPixelZ
    const sx = u % 128,
      sz = v % 128,
      ox = u - sx,
      oz = v - sz,
      step = 1 << lod
    const cell = Math.floor(sx / step) + Math.floor(sz / step) * 128
    for (const [[a, b], [c, d], [e, f]] of tables[lod].get(cell)) {
      const det = (d - f) * (a - e) + (e - c) * (b - f)
      const i = ((d - f) * (sx - e) + (e - c) * (sz - f)) / det
      const j = ((f - b) * (sx - e) + (a - e) * (sz - f)) / det
      const k = 1 - i - j
      if (Math.min(i, j, k) < -1e-8) continue
      return (
        i * t.bedElevation(ox + a, oz + b) +
        j * t.bedElevation(ox + c, oz + d) +
        k * t.bedElevation(ox + e, oz + f) -
        grid.meta.minElev
      )
    }
    throw new Error('Mặt lưới bị hở')
  }
  for (const [quality, total] of Object.entries(BUDGET)) {
    const start = performance.now()
    const trees = scatterTrees({ grid, routes, pois, quality })
    const duration = performance.now() - start
    let floating = 0,
      maxError = 0,
      beforeCorrection = 0
    assert.equal(
      Object.values(counts(trees)).reduce((s, n) => s + n),
      total,
    )
    for (const [key, pts] of Object.entries(trees)) {
      if (previous) assert.deepEqual(pts.subarray(0, previous[key].length), previous[key])
      for (let i = 0; i < pts.length; i += STRIDE) {
        const x = pts[i],
          z = pts[i + 2],
          sink = pts[i + 6]
        assert.ok(!t.isWater(x, z) && !blocked(x, z))
        assert.ok(!pois.some((p) => Math.hypot(x - p.x, z - p.z) < EXCLUSIONS[p.id]))
        assert.ok(t.sampleSlopeDeg(x, z) <= 40.001 && grid.biome.bytes[t.index(grid.biome, x, z) + 2] === 0)
        assert.ok(sink >= 0.79999 && sink <= 1.5001)
        for (let lod = 0; lod < 4; lod++) {
          const actual = meshHeight(x, z, lod)
          const error = pts[i + (lod === 0 ? 1 : 7 + lod)] - actual
          if ((pts[i + 1] - actual) * 1.8 > sink) beforeCorrection++
          if (error * 1.8 > sink) floating++
          maxError = Math.max(maxError, Math.abs(error))
        }
      }
    }
    console.log(quality, counts(trees), Math.round(duration) + ' ms', {
      tests: 4 * total,
      floating,
      maxError,
      beforeCorrection,
    })
    assert.ok(maxError < 0.0001)
    assert.equal(floating, 0, 'Có gốc cây cao hơn lưới tam giác')
    previous = trees
  }
} finally {
  await vite.close()
}
