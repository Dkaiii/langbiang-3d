import type { RouteFeature } from '../data/types'
import { clamp } from '../scene/terrain/terrainSampler'

/** Render-only distance field in local metres. Its smaller ENU extent is sent to
 * the shader explicitly. No road texture is painted over an interpolated gap. */
export function trailSurface(routes: RouteFeature[]) {
  const paths = routes.filter((r) => r.properties.baseSource === 'osm')
  const width = 2048
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const r of paths)
    for (const [x, , z] of r.properties.enu) {
      left = Math.min(left, x)
      top = Math.min(top, z)
      right = Math.max(right, x)
      bottom = Math.max(bottom, z)
    }
  if (!paths.length) return { bytes: new Uint8Array([255, 255]), size: 1, box: [0, 0, 1, 1] }
  const range = 12
  left -= range * 2
  top -= range * 2
  const span = Math.max(right - left, bottom - top) + range * 2
  const pixel = span / width
  const bytes = new Uint8Array(width * width * 2).fill(255)
  for (const route of paths) {
    const p = route.properties
    const gaps = new Set(p.gaps.map((g) => g.start))
    for (let j = 0; j < p.enu.length - 1; j++) {
      if (gaps.has(j)) continue
      const [x, , z] = p.enu[j],
        [x1, , z1] = p.enu[j + 1]
      const dx = x1 - x,
        dz = z1 - z,
        inv = 1 / Math.max(0.0001, dx * dx + dz * dz)
      const channel = route.id === 'radar' || (route.id === 'jeep' && p.distances[j] < p.jeepMeters) ? 0 : 1
      const i0 = Math.floor((Math.min(x, x1) - left - range) / pixel)
      const i1 = Math.ceil((Math.max(x, x1) - left + range) / pixel)
      const k0 = Math.floor((Math.min(z, z1) - top - range) / pixel)
      const k1 = Math.ceil((Math.max(z, z1) - top + range) / pixel)
      for (let k = k0; k <= k1; k++)
        for (let i = i0; i <= i1; i++) {
          const a = left + (i + 0.5) * pixel - x,
            b = top + (k + 0.5) * pixel - z
          const t = clamp((a * dx + b * dz) * inv, 0, 1)
          const dist = Math.sqrt((a - t * dx) ** 2 + (b - t * dz) ** 2)
          const index = (k * width + i) * 2 + channel
          bytes[index] = Math.min(bytes[index], Math.round((dist / range) * 255))
        }
    }
  }
  return { bytes, size: width, box: [left, top, span, span] }
}
