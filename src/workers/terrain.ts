import type { GridData, Metadata, Poi, Quality, RouteFeature } from '../data/types'
import type { Scatter } from '../scene/foliage/foliageScatter'
import type { trailSurface } from './trailSurface'

export interface RequestData {
  meta: Metadata
  binary: ArrayBuffer
  images: ImageBitmap[]
  pois: Poi[]
  routes: RouteFeature[]
}
export interface Prepared {
  grid: GridData
  images: ImageBitmap[]
  levels: Record<Quality, Scatter>
  surface: ReturnType<typeof trailSurface>
  cpuMs: number
}

/** Single-use worker. Transfer the buffers in both directions, then terminate
 * immediately after the result, on cancellation, and also on worker errors. */
export function prepareTerrain(input: RequestData, signal: AbortSignal) {
  return new Promise<Prepared>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), {
      type: 'module',
      name: 'langbiang-gis',
    })
    function close() {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    function abort() {
      close()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = (e) => {
      close()
      reject(new Error(e.message || 'Lỗi xử lý địa hình.'))
    }
    worker.onmessageerror = () => {
      close()
      reject(new Error('Không thể truyền lưới địa hình.'))
    }
    worker.onmessage = ({ data }: MessageEvent<Prepared | { error: string }>) => {
      close()
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
    try {
      worker.postMessage(input, [input.binary, ...input.images])
    } catch (error) {
      close()
      reject(error)
    }
  })
}
