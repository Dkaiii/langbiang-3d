import * as THREE from 'three'
import type { World } from '../../data/world'
import { clamp, mix } from './terrainSampler'

const SIDE = 128
const STRIDE = SIDE + 1

/** Even the coarsest LOD touches every node of its perimeter. A triangle fan
 * divides only perimeter cells. Neighbour chunks can switch LOD independently. */
export function buildIndices(step: number, side = SIDE) {
  const inds: number[] = [],
    s = side + 1
  for (let j = 0; j < side; j += step)
    for (let i = 0; i < side; i += step) {
      const a = j * s + i,
        b = a + step,
        c = a + s * step,
        d = c + step
      if (step === 1 || (i > 0 && j > 0 && i + step < side && j + step < side)) {
        inds.push(a, c, b, b, c, d)
        continue
      }
      const center = a + ((s + 1) * step) / 2
      const edge = (x: number, y: number, dense: boolean) => {
        const n = dense ? step : 1
        for (let t = 0; t < n; t++) inds.push(center, x + ((y - x) * t) / n, x + ((y - x) * (t + 1)) / n)
      }
      edge(a, c, i === 0)
      edge(c, d, j + step === side)
      edge(d, b, i + step === side)
      edge(b, a, j === 0)
    }
  return Uint16Array.from(inds)
}

function indices() {
  const table = [1, 2, 4, 8].map((step) => buildIndices(step))
  const combined = new Uint16Array(table.reduce((acc, a) => acc + a.length, 0))
  let start = 0
  const ranges = table.map((a) => {
    const range = { start, count: a.length }
    combined.set(a, start)
    start += a.length
    return range
  })
  return { attr: new THREE.BufferAttribute(combined, 1), ranges }
}

function waterGeometry(world: World) {
  const { data: t, minX, minZ } = world.sampler
  const { width: w, height: h, metersPerPixelX: dx, metersPerPixelZ: dz, minElev } = world.meta
  const wet = t.water.bytes,
    hydro = t.hydro.bytes,
    stride = t.water.size
  const geo = new THREE.BufferGeometry()
  const vertices: number[] = [],
    triangles: number[] = []
  const bed = new Float32Array(t.heights.length)
  const lakeTiles = new Set<number>()
  for (let z = 0; z < h; z++)
    for (let x = 0; x < w; x++) {
      const offset = z * w + x
      const a = 8 * (x + z * stride)
      bed[offset] = world.sampler.bedElevation(x, z) - minElev
      if (x === w - 1 || z === h - 1) continue
      let found = -1
      for (let j = 0; j <= 2 && found < 0; j++) {
        const i = a + 4 * stride * j
        if (wet[i] || wet[i + 4] || wet[i + 8]) found = i + (wet[i] ? 0 : wet[i + 4] ? 4 : 8)
      }
      if (found < 0) continue
      const level = (hydro[found] * 256 + hydro[found + 1]) * 0.1 + 1000 - minElev
      const k = vertices.length / 3
      const sx = minX + x * dx,
        sz = minZ + z * dz
      vertices.push(sx, level, sz, sx + dx, level, sz, sx, level, sz + dz, sx + dx, level, sz + dz)
      triangles.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
      lakeTiles.add(Math.floor(z / SIDE) * 8 + Math.floor(x / SIDE))
    }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geo.setIndex(triangles)
  geo.computeBoundingSphere()
  return { water: geo, bed, lakeTiles }
}

function horizon(world: World, bed: Float32Array) {
  const { rings, segments: s, stride } = world.meta.horizon
  const n = s * rings
  const p = new Float32Array((n + 4 * s) * 3),
    colors = new Float32Array((n + 4 * s) * 3),
    idx: number[] = []
  const view = new DataView(world.far)
  const color = new THREE.Color()
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < s; i++) {
      const k = j * s + i,
        o = k * stride,
        l = j * s + ((i + 1) % s)
      const wet = view.getUint8(o + 15) === 255
      p[k * 3] = view.getFloat32(o, true)
      p[k * 3 + 1] = (wet ? world.meta.lake.level : view.getFloat32(o + 4, true)) - world.meta.minElev
      p[k * 3 + 2] = view.getFloat32(o + 8, true)
      if (wet) color.setRGB(0.022, 0.112, 0.124)
      else
        color.setRGB(
          view.getUint8(o + 12) / 255,
          view.getUint8(o + 13) / 255,
          view.getUint8(o + 14) / 255,
          THREE.SRGBColorSpace,
        )
      color.toArray(colors, k * 3)
      if (j > 0 && j < rings - 1) idx.push(k, l, k + s, l, l + s, k + s)
    }
  // The four samples on each side of a coarse cell meet the exact bed vertices.
  // A triangle fan replaces the original first ring. No T-junction at the seam.
  const t = world.sampler,
    w = world.meta.width
  for (let i = 0; i < 4 * s; i++) {
    const side = Math.floor(i / s),
      h = i % s,
      k = n + i,
      l = n + ((i + 1) % (4 * s))
    const x = [h, s, s - h, 0][side],
      z = [0, h, s, s - h][side]
    const a = Math.floor(i / 4),
      b = (a + 1) % s
    p.set(
      [t.minX + x * world.meta.metersPerPixelX, bed[z * w + x], t.minZ + z * world.meta.metersPerPixelZ],
      k * 3,
    )
    for (let c = 0; c < 3; c++) colors[k * 3 + c] = mix(colors[a * 3 + c], colors[b * 3 + c], (i % 4) * 0.25)
    idx.push(k, l, a + s)
    if (i % 4 === 3) idx.push(l, b + s, a + s)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

export function buildTerrain(world: World) {
  const { sampler, meta } = world
  const { width: w, metersPerPixelX: dx, metersPerPixelZ: dz } = meta
  const { water, bed, lakeTiles } = waterGeometry(world)
  const { attr, ranges } = indices()
  const chunks: { geo: THREE.BufferGeometry; box: THREE.Box3; detail: boolean }[] = []
  const skirt: number[] = [],
    skirtIdx: number[] = []
  const up = new Uint8Array(STRIDE * STRIDE * 3)
  for (let i = 1; i < up.length; i += 3) up[i] = 255
  const normal = new THREE.BufferAttribute(up, 3, true)
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 8; i++) {
      const geo = new THREE.BufferGeometry()
      const positions = new Float32Array(STRIDE * STRIDE * 3)
      for (let v = 0; v < STRIDE; v++)
        for (let u = 0; u < STRIDE; u++) {
          const k = (v * STRIDE + u) * 3,
            x = i * SIDE + u,
            z = j * SIDE + v
          positions[k] = sampler.minX + x * dx
          positions[k + 1] = bed[z * w + x]
          positions[k + 2] = sampler.minZ + z * dz
        }
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geo.setAttribute('normal', normal)
      geo.setIndex(attr)
      geo.computeBoundingBox()
      geo.computeBoundingSphere()
      const box = geo.boundingBox!
      chunks.push({ geo, box, detail: lakeTiles.has(j * 8 + i) })
    }
  // A skirt hides sub-sample differences at the lower resolution horizon only.
  for (let side = 0; side < 4; side++)
    for (let i = 0; i < w; i++) {
      const x = [i, w - 1, w - 1 - i, 0][side],
        z = [0, i, w - 1, w - 1 - i][side]
      const k = skirt.length / 3,
        y = bed[z * w + x],
        xx = sampler.minX + x * dx,
        zz = sampler.minZ + z * dz
      skirt.push(xx, y, zz, xx, y - 62, zz)
      if (i !== w - 1) skirtIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
    }
  const edge = new THREE.BufferGeometry()
  edge.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3))
  edge.setIndex(skirtIdx)
  edge.computeVertexNormals()
  const far = horizon(world, bed)
  return {
    chunks,
    water,
    far,
    edge,
    update(pos: THREE.Vector3, vertical: number, factor: number, routeCells: Uint8Array) {
      for (let id = 0; id < chunks.length; id++) {
        const { geo, box, detail } = chunks[id]
        const d = Math.hypot(
          pos.x - clamp(pos.x, box.min.x, box.max.x),
          pos.z - clamp(pos.z, box.min.z, box.max.z),
          Math.max(0, pos.y - box.max.y * vertical),
        )
        const lod =
          detail || routeCells[id] || d < 1250 * factor
            ? 0
            : d < 3350 * factor
              ? 1
              : d < 8100 * factor
                ? 2
                : 3
        const { start, count } = ranges[lod]
        sampler.lod[id] = lod
        geo.setDrawRange(start, count)
      }
    },
    dispose() {
      chunks.forEach((c) => c.geo.dispose())
      water.dispose()
      far.dispose()
      edge.dispose()
    },
  }
}
