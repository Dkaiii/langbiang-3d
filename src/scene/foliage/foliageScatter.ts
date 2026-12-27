import type { GridData, Poi, PoiId, RouteFeature, Vec, Quality } from '../../data/types'
import { TerrainSampler, smooth } from '../terrain/terrainSampler'

export const BUDGET: Record<Quality, number> = { low: 8000, medium: 20000, high: 45000 }
export const EXCLUSIONS: Record<PoiId, number> = {
  gate: 27,
  station: 25,
  radar: 62,
  nuiba: 26,
  nuiong: 23,
  lake: 0,
}
export const SPECIES = ['pine', 'broadleaf', 'shrub'] as const
export type Species = (typeof SPECIES)[number]
// X, base height, Z, yaw, width, height, sink, tint and the 3 coarser base heights.
export const STRIDE = 11
export type Scatter = Record<Species, Float32Array>
export interface ScatterInput {
  grid: GridData
  routes: RouteFeature[]
  pois: Poi[]
  quality: Quality
}
export function rng(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export type Segment = { x: number; z: number; dx: number; dz: number; inv: number; gap: number }
export function distSq(p: Segment, x: number, z: number) {
  const u = Math.max(0, Math.min(1, ((x - p.x) * p.dx + (z - p.z) * p.dz) * p.inv))
  return (p.x + p.dx * u - x) ** 2 + (p.z + p.dz * u - z) ** 2
}
const key = (x: number, z: number) => x * 65536 + z
const cell = 32
export function corridors(routes: RouteFeature[]) {
  const buckets = new Map<number, Segment[]>()
  const pieces: Segment[] = []
  for (const f of routes) {
    const { enu } = f.properties
    const gap = f.id === 'radar' ? 5 : 4
    for (let i = 1; i < enu.length; i++) {
      const [x, , z] = enu[i - 1],
        [x2, , z2] = enu[i]
      const dx = x2 - x,
        dz = z2 - z
      if (dx * dx + dz * dz < 0.001) continue
      const seg = { x, z, dx, dz, inv: 1 / (dx * dx + dz * dz), gap }
      // Split long uploaded GPX legs for bounded spatial lookups.
      const steps = Math.ceil(Math.hypot(dx, dz) / cell)
      for (let n = 0; n < steps; n++) {
        const a = x + (dx * n) / steps,
          b = z + (dz * n) / steps,
          c = a + dx / steps,
          d = b + dz / steps
        for (
          let u = Math.floor((Math.min(a, c) - gap - 1) / cell);
          u <= Math.floor((Math.max(a, c) + gap + 1) / cell);
          u++
        )
          for (
            let v = Math.floor((Math.min(b, d) - gap - 1) / cell);
            v <= Math.floor((Math.max(b, d) + gap + 1) / cell);
            v++
          ) {
            const k = key(u, v)
            let list = buckets.get(k)
            if (!list) {
              list = []
              buckets.set(k, list)
            }
            list.push(seg)
          }
        if (f.id !== 'jeep' && (!f.properties.roundTrip || i <= enu.length / 2)) pieces.push(seg)
      }
    }
  }
  function blocked(x: number, z: number) {
    const neighbors = buckets.get(key(Math.floor(x / cell), Math.floor(z / cell)))
    if (!neighbors) return false
    for (const p of neighbors) if (distSq(p, x, z) < (p.gap + 0.18) ** 2) return true
    return false
  }
  return { blocked, pieces }
}

export function scatterTrees(
  { grid, routes, pois, quality }: ScatterInput,
  checkpoint?: (quality: Quality, counts: number[]) => void,
): Scatter {
  const random = rng(20251207)
  const t = new TerrainSampler(grid)
  const total = BUDGET[quality]
  const canopies: Record<Species, number[]> = { pine: [], broadleaf: [], shrub: [] }
  const { blocked, pieces } = corridors(routes)
  const clearings = pois.filter((p) => EXCLUSIONS[p.id] > 0)
  const occupied = new Set<number>()
  const { biome } = grid
  let count = 0
  for (let iter = 0; count < total && iter < total * 50; iter++) {
    const r = random()
    let x: number, z: number
    if (r < 0.51 && pieces.length > 0) {
      const seg = pieces[Math.floor(random() * pieces.length)],
        f = random()
      const lateral = (random() > 0.5 ? 1 : -1) * (seg.gap + 0.2 + random() ** 1.7 * 84)
      x = seg.x + seg.dx * f + seg.dz * Math.sqrt(seg.inv) * lateral
      z = seg.z + seg.dz * f - seg.dx * Math.sqrt(seg.inv) * lateral
    } else if (r < 0.68) {
      const p = pois[Math.floor(random() * pois.length)],
        a = random() * Math.PI * 2
      const d = EXCLUSIONS[p.id] + random() ** 1.5 * (p.id === 'lake' ? 1280 : 450)
      x = p.x + Math.cos(a) * d
      z = p.z + Math.sin(a) * d
    } else if (r < 0.85) {
      x = -3600 + random() * 5100
      z = -1500 + random() * 4300
    } else {
      x = t.minX + random() * t.spanX
      z = t.minZ + random() * t.spanZ
    }
    if (!t.within(x, z, 9)) continue
    x = Math.fround(x)
    z = Math.fround(z)
    const pixel = t.index(biome, x, z)
    const tree = biome.bytes[pixel] > 127,
      grass = biome.bytes[pixel + 1] > 127
    if (
      (!tree && !grass) ||
      biome.bytes[pixel + 2] > 0 ||
      t.isWater(x, z) ||
      t.isWater(x - 2, z - 2) ||
      t.isWater(x + 2, z - 2) ||
      t.isWater(x - 2, z + 2) ||
      t.isWater(x + 2, z + 2)
    )
      continue
    if (grass && random() > 0.48) continue
    if (blocked(x, z) || clearings.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < EXCLUSIONS[p.id] ** 2))
      continue
    const bucket = key(Math.floor(x / 3.4), Math.floor(z / 3.4))
    if (occupied.has(bucket)) continue
    const slope = t.sampleSlopeDeg(x, z)
    if (slope > 40) continue
    const elev = t.sampleElevation(x, z)
    const base = t.meshElevation(x, z) - grid.meta.minElev
    const forestWeight = 0.085 + 0.82 * smooth(1800, 1970, elev)
    const kind: Species = grass || random() < 0.068 ? 'shrub' : random() < forestWeight ? 'broadleaf' : 'pine'
    const size =
      kind === 'pine'
        ? 13 + random() ** 0.75 * 13
        : kind === 'broadleaf'
          ? 10 + random() * 13
          : 2 + random() * 2.2
    const width =
      kind === 'pine'
        ? size * (0.38 + random() * 0.21)
        : kind === 'broadleaf'
          ? size * (0.56 + random() * 0.33)
          : size * (0.83 + random() * 0.6)
    const sink = 0.8 + (0.7 * slope) / 40
    const yaw = random() * Math.PI * 2
    const color = 0.69 + random() * 0.54
    canopies[kind].push(
      x,
      base,
      z,
      yaw,
      width,
      size,
      sink,
      color,
      t.meshElevation(x, z, 2) - grid.meta.minElev,
      t.meshElevation(x, z, 4) - grid.meta.minElev,
      t.meshElevation(x, z, 8) - grid.meta.minElev,
    )
    count++
    occupied.add(bucket)
    if (checkpoint && (count === BUDGET.low || count === BUDGET.medium))
      checkpoint(
        count === BUDGET.low ? 'low' : 'medium',
        SPECIES.map((k) => canopies[k].length / STRIDE),
      )
  }
  if (count !== total) throw new Error('Không đủ vị trí cây hợp lệ trong vùng dữ liệu.')
  return {
    pine: new Float32Array(canopies.pine),
    broadleaf: new Float32Array(canopies.broadleaf),
    shrub: new Float32Array(canopies.shrub),
  }
}

export function counts(scatter: Scatter) {
  return Object.fromEntries(SPECIES.map((kind) => [kind, scatter[kind].length / STRIDE])) as Record<
    Species,
    number
  >
}

export function excludeCustom(s: Scatter, points: Vec[]): Scatter {
  const { blocked } = corridors([{ id: 'gpx', properties: { enu: points } } as RouteFeature])
  const result = {} as Scatter
  for (const kind of SPECIES) {
    const keep: number[] = []
    for (let i = 0; i < s[kind].length; i += STRIDE) {
      if (!blocked(s[kind][i], s[kind][i + 2])) for (let k = 0; k < STRIDE; k++) keep.push(s[kind][i + k])
    }
    result[kind] = new Float32Array(keep)
  }
  return result
}
