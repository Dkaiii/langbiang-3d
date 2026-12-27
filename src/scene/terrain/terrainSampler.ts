import type { GridData, Metadata, Mask, Vec } from '../../data/types'

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

export function decodeHeightmap(meta: Metadata, data: ArrayBuffer) {
  if (
    data.byteLength !== meta.width * meta.height * 4 ||
    meta.rowOrder !== 'north-to-south' ||
    meta.columnOrder !== 'west-to-east' ||
    Object.values(meta.grids).some((grid) => grid.flipY)
  )
    throw new Error('Lưới địa hình không khớp thông tin tọa độ.')
  const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1
  const heights = new Float32Array(data)
  const view = new DataView(data)
  for (let i = 0; i < heights.length; i++) {
    if (!littleEndian) heights[i] = view.getFloat32(i * 4, true)
    if (!Number.isFinite(heights[i]) || heights[i] < meta.minElev - 0.01 || heights[i] > meta.maxElev + 0.01)
      throw new Error('Phát hiện điểm cao độ bị lỗi.')
  }
  return heights
}

/** Sampling is independent of React, Three and the GPU. Elevation is absolute in
 * sampleElevation. Every other height returned is local metres above minElev. */
export class TerrainSampler {
  // A value from 0 to 3 per chunk, written by the terrain before vegetation.
  readonly lod = new Uint8Array(64)
  readonly meta: Metadata
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
  readonly spanX: number
  readonly spanZ: number
  vertical = 1
  readonly data: GridData
  constructor(data: GridData) {
    this.data = data
    const m = (this.meta = data.meta),
      b = m.bbox,
      o = m.origin
    this.minX = (b.west - o.lon) * m.metersPerDegLon
    this.minZ = (o.lat - b.north) * m.metersPerDegLat
    this.maxX = (b.east - o.lon) * m.metersPerDegLon
    this.maxZ = (o.lat - b.south) * m.metersPerDegLat
    this.spanX = this.maxX - this.minX
    this.spanZ = this.maxZ - this.minZ
  }
  within(x: number, z: number, margin = 0) {
    return (
      x >= this.minX + margin && x <= this.maxX - margin && z >= this.minZ + margin && z <= this.maxZ - margin
    )
  }
  geoToWorld(lat: number, lon: number, elev?: number): Vec {
    const m = this.meta,
      x = (lon - m.origin.lon) * m.metersPerDegLon,
      z = (m.origin.lat - lat) * m.metersPerDegLat
    return [x, elev === undefined ? this.sampleHeight(x, z) : (elev - m.baseElevOffset) * this.vertical, z]
  }
  worldToGeo(x: number, z: number) {
    const m = this.meta
    return { lat: m.origin.lat - z / m.metersPerDegLat, lon: m.origin.lon + x / m.metersPerDegLon }
  }
  sampleElevation(x: number, z: number) {
    const { width: w, height: h, metersPerPixelX: dx, metersPerPixelZ: dz } = this.meta
    const a = this.data.heights
    const u = clamp((x - this.minX) / dx, 0, w - 1),
      v = clamp((z - this.minZ) / dz, 0, h - 1)
    const i = Math.min(w - 2, Math.floor(u)),
      j = Math.min(h - 2, Math.floor(v)),
      p = i + j * w
    return mix(mix(a[p], a[p + 1], u - i), mix(a[p + w], a[p + w + 1], u - i), v - j)
  }
  sampleHeight(x: number, z: number) {
    return (this.sampleElevation(x, z) - this.meta.baseElevOffset) * this.vertical
  }
  /** Absolute height of a render vertex. The shoreline adjustment never modifies the GIS grid. */
  bedElevation(i: number, j: number) {
    const { water, hydro, heights } = this.data
    const h = heights[i + j * this.meta.width],
      wet = water.bytes
    const a = 8 * (i + j * water.size),
      row = water.size * 4
    if (
      !wet[a] &&
      !(i > 0 && wet[a - 4]) &&
      !(i + 1 < this.meta.width && wet[a + 4]) &&
      !wet[a - row] &&
      !wet[a + row]
    )
      return h
    const level = 1000 + (256 * hydro.bytes[a] + hydro.bytes[a + 1]) * 0.1
    const depth = 0.5 + Math.min(5, hydro.bytes[a + 2] * 0.04)
    return mix(h, level - depth, wet[a] ? 1 : 0.36)
  }
  chunkIndex(x: number, z: number) {
    return (
      clamp(Math.floor(((x - this.minX) * 8) / this.spanX), 0, 7) +
      8 * clamp(Math.floor(((z - this.minZ) * 8) / this.spanZ), 0, 7)
    )
  }
  /** Exact piecewise linear surface, including the seam fans at coarser levels.
   * Project from the fan centre onto the nearest side and interpolate along it. */
  meshElevation(x: number, z: number, step = 1) {
    const { width: w, height: h, metersPerPixelX: dx, metersPerPixelZ: dz } = this.meta
    const u = clamp((x - this.minX) / dx, 0, w - 1),
      v = clamp((z - this.minZ) / dz, 0, h - 1)
    const i = Math.min(w - 1 - step, Math.floor(u / step) * step),
      j = Math.min(h - 1 - step, Math.floor(v / step) * step)
    const a = (u - i) / step,
      b = (v - j) / step
    if (step > 1 && (i % 128 === 0 || j % 128 === 0 || (i + step) % 128 === 0 || (j + step) % 128 === 0)) {
      const center = this.bedElevation(i + step / 2, j + step / 2)
      const du = a - 0.5,
        dv = b - 0.5,
        r = 2 * Math.max(Math.abs(du), Math.abs(dv))
      if (r < 1e-9) return center
      const leftRight = Math.abs(du) > Math.abs(dv)
      const side = leftRight ? i + (du < 0 ? 0 : step) : j + (dv < 0 ? 0 : step)
      const n = side % 128 === 0 ? step : 1
      const q = clamp(0.5 + (leftRight ? dv : du) / r, 0, 1) * n
      const first = Math.min(Math.floor(q), n - 1),
        d = step / n
      const x0 = i + first * d,
        z0 = j + first * d
      const e0 = leftRight ? this.bedElevation(side, z0) : this.bedElevation(x0, side)
      const e1 = leftRight ? this.bedElevation(side, z0 + d) : this.bedElevation(x0 + d, side)
      return mix(center, mix(e0, e1, q - first), r)
    }
    const ne = this.bedElevation(i + step, j),
      sw = this.bedElevation(i, j + step)
    return a + b < 1
      ? this.bedElevation(i, j) * (1 - a - b) + ne * a + sw * b
      : ne * (1 - b) + sw * (1 - a) + this.bedElevation(i + step, j + step) * (a + b - 1)
  }
  sampleNormal(x: number, z: number, vertical = this.vertical): Vec {
    const dx = this.meta.metersPerPixelX,
      dz = this.meta.metersPerPixelZ
    const nx = ((this.sampleElevation(x - dx, z) - this.sampleElevation(x + dx, z)) * vertical) / (2 * dx)
    const nz = ((this.sampleElevation(x, z - dz) - this.sampleElevation(x, z + dz)) * vertical) / (2 * dz)
    const inv = 1 / Math.hypot(nx, 1, nz)
    return [nx * inv, inv, nz * inv]
  }
  sampleSlopeDeg(x: number, z: number) {
    return (Math.acos(this.sampleNormal(x, z, 1)[1]) * 180) / Math.PI
  }
  index(mask: Mask, x: number, z: number) {
    const s = mask.size - 1
    const u = clamp(Math.round(((x - this.minX) * s) / this.spanX), 0, s)
    const v = clamp(Math.round(((z - this.minZ) * s) / this.spanZ), 0, s)
    return 4 * (u + v * mask.size)
  }
  isWater(x: number, z: number) {
    const { water } = this.data
    return water.bytes[this.index(water, x, z)] > 127
  }
  waterHeight(x: number, z: number) {
    const { hydro } = this.data,
      i = this.index(hydro, x, z)
    return (
      (1000 + (256 * hydro.bytes[i] + hydro.bytes[i + 1]) * 0.1 - this.meta.baseElevOffset) * this.vertical
    )
  }
  floor(x: number, z: number) {
    const height = Math.max(
      this.sampleHeight(x, z),
      (this.meshElevation(x, z) - this.meta.minElev) * this.vertical,
    )
    return this.isWater(x, z) ? Math.max(height, this.waterHeight(x, z)) : height
  }
}

let active: TerrainSampler | undefined
export function bindTerrain(t: TerrainSampler) {
  active = t
}
export function unbindTerrain(t: TerrainSampler) {
  if (active === t) active = undefined
}
export const geoToWorld = (lat: number, lon: number, elev?: number) => active!.geoToWorld(lat, lon, elev)
export const worldToGeo = (x: number, z: number) => active!.worldToGeo(x, z)
export const sampleHeight = (x: number, z: number) => active!.sampleHeight(x, z)
export const sampleNormal = (x: number, z: number) => active!.sampleNormal(x, z)
export const sampleSlopeDeg = (x: number, z: number) => active!.sampleSlopeDeg(x, z)
