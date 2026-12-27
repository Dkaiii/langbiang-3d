import type { Mask, Quality } from '../data/types'
import { decodeHeightmap } from '../scene/terrain/terrainSampler'
import { scatterTrees, SPECIES, STRIDE, type Scatter } from '../scene/foliage/foliageScatter'
import type { RequestData, Prepared } from './terrain'
import { trailSurface } from './trailSurface'

function mask(image: ImageBitmap): Mask {
  const canvas = new OffscreenCanvas(image.width, image.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const bytes = ctx.getImageData(0, 0, image.width, image.height).data
  canvas.width = canvas.height = 1
  return { size: image.width, bytes }
}

self.onmessage = (event: MessageEvent<RequestData>) => {
  try {
    const start = performance.now()
    const { meta, binary, images, pois, routes } = event.data
    const heights = decodeHeightmap(meta, binary)
    const [biome, water, hydro] = images.map(mask)
    const grid = { meta, heights, biome, water, hydro }
    // Per-species prefixes of one deterministic scatter are the lower LODs.
    const limits: Partial<Record<Quality, number[]>> = {}
    const high = scatterTrees({ grid, routes, pois, quality: 'high' }, (key, counts) => {
      limits[key] = counts
    })
    function prefix(key: Quality) {
      const result = {} as Scatter
      SPECIES.forEach((species, i) => {
        result[species] = high[species].subarray(0, limits[key]![i] * STRIDE)
      })
      return result
    }
    const levels = { low: prefix('low'), medium: prefix('medium'), high }
    const surface = trailSurface(routes)
    const payload: Prepared = { grid, images, levels, surface, cpuMs: performance.now() - start }
    const transfer = [
      binary,
      surface.bytes.buffer,
      ...images,
      ...[biome, water, hydro].map((m) => m.bytes.buffer),
      ...SPECIES.map((k) => high[k].buffer),
    ]
    self.postMessage(payload, { transfer })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Lỗi xử lý lưới địa hình.' })
  }
}
