import type { Metadata, Poi, RouteFeature } from './types'

const root = import.meta.env.BASE_URL + 'data/'
const rasters = [
  'albedo.webp',
  'normalmap.png',
  'ao_cavity.png',
  'landcover_biome.png',
  'landcover_water.png',
  'lake_field.png',
]

export class DataError extends Error {}

async function readFile(name: string, signal: AbortSignal, manifest?: Metadata) {
  try {
    const response = await fetch(root + name, { signal, cache: 'no-cache' })
    if (!response.ok) throw new DataError(`Không tải được ${name} (HTTP ${response.status}).`)
    const bytes = await response.arrayBuffer()
    // Compare against the same byte manifest as verify_data.py. Web Crypto is
    // available on localhost and HTTPS. Structural checks run on all origins.
    if (manifest && globalThis.crypto?.subtle) {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      const hex = Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')
      if (hex !== manifest.hashes[name])
        throw new DataError(`Tệp ${name} bị hỏng hoặc thuộc phiên bản dữ liệu khác.`)
    }
    signal.throwIfAborted()
    return bytes
  } catch (error) {
    if (error instanceof DataError || signal.aborted) throw error
    throw new DataError(`Không tải được ${name}. Hãy kiểm tra máy chủ bản đồ.`, { cause: error })
  }
}

function json<T>(name: string, bytes: ArrayBuffer): T {
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch (cause) {
    throw new DataError(`Tệp ${name} không đúng định dạng JSON.`, { cause })
  }
}

function validateMeta(m: Metadata) {
  const b = m?.bbox
  if (
    m?.origin?.lat !== 12.0472 ||
    m.origin.lon !== 108.44 ||
    b?.north !== 12.107 ||
    b.south !== 11.987 ||
    b.west !== 108.38 ||
    b.east !== 108.5 ||
    m.width !== 1025 ||
    m.height !== 1025 ||
    m.baseElevOffset !== m.minElev ||
    !Number.isFinite(m.minElev) ||
    !Number.isFinite(m.maxElev) ||
    m.maxElev <= m.minElev ||
    ![m.metersPerPixelX, m.metersPerPixelZ, m.metersPerDegLat, m.metersPerDegLon].every(
      (value) => Number.isFinite(value) && value > 0,
    ) ||
    Math.abs(m.metersPerPixelX * (m.width - 1) - (b.east - b.west) * m.metersPerDegLon) > 0.001 ||
    Math.abs(m.metersPerPixelZ * (m.height - 1) - (b.north - b.south) * m.metersPerDegLat) > 0.001 ||
    m.rowOrder !== 'north-to-south' ||
    m.columnOrder !== 'west-to-east' ||
    !m.hashes ||
    !m.grids ||
    m.horizon?.stride !== 16 ||
    m.horizon.segments !== m.width - 1 ||
    !Number.isInteger(m.horizon.rings) ||
    m.horizon.rings < 2
  )
    throw new DataError('Thông số trong metadata.json không khớp khung địa hình Langbiang.')
  for (const name of ['heightmap.bin', ...rasters]) {
    const grid = m.grids[name]
    const size = ['heightmap.bin', 'normalmap.png', 'ao_cavity.png'].includes(name)
      ? m.width
      : m.width * 2 - 1
    if (
      !grid ||
      grid.width !== size ||
      grid.height !== size ||
      grid.flipY !== false ||
      grid.first !== 'NW' ||
      grid.last !== 'SE' ||
      grid.sampling !== 'nodes' ||
      grid.bbox?.west !== b.west ||
      grid.bbox.east !== b.east ||
      grid.bbox.north !== b.north ||
      grid.bbox.south !== b.south
    )
      throw new DataError(`Lưới ${name} không khớp khung địa hình.`)
  }
}

export async function loadAssets(parent: AbortSignal) {
  const controller = new AbortController()
  const signal = AbortSignal.any([parent, controller.signal])
  const opened: ImageBitmap[] = []
  try {
    const meta = json<Metadata>('metadata.json', await readFile('metadata.json', signal))
    validateMeta(meta)
    const get = (name: string) => readFile(name, signal, meta)
    const decode = async (name: string) => {
      const data = await get(name)
      const type = name.endsWith('.webp') ? 'image/webp' : 'image/png'
      const bitmap = await createImageBitmap(new Blob([data], { type }), {
        imageOrientation: 'none',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      }).catch((cause) => {
        throw new DataError(`Không đọc được ảnh ${name}.`, { cause })
      })
      // Decoding cannot be cancelled, even after a sibling request has failed.
      if (signal.aborted) {
        bitmap.close()
        signal.throwIfAborted()
      }
      opened.push(bitmap)
      const grid = meta.grids[name]
      if (bitmap.width !== grid.width || bitmap.height !== grid.height)
        throw new DataError(`Kích thước ảnh ${name} không đúng với metadata.json.`)
      return bitmap
    }
    const [binary, far, places, geojson, attribution, maps] = await Promise.all([
      get('heightmap.bin'),
      get('horizon.bin'),
      get('pois.json'),
      get('trails.geojson'),
      get('ATTRIBUTION.md'),
      Promise.all(rasters.map(decode)),
    ])
    const { rings, segments, stride } = meta.horizon
    if (far.byteLength !== rings * segments * stride)
      throw new DataError('Kích thước tệp horizon.bin không đúng.')
    const pois = json<Poi[]>('pois.json', places)
    const routes = json<{ features: RouteFeature[] }>('trails.geojson', geojson)
    if (
      !Array.isArray(pois) ||
      pois.length !== 6 ||
      !['gate', 'station', 'nuiba', 'nuiong', 'radar', 'lake'].every((id) =>
        pois.some((p) => p?.id === id && Number.isFinite(p.x) && Number.isFinite(p.z)),
      )
    )
      throw new DataError('Tệp pois.json thiếu địa danh hoặc tọa độ.')
    if (
      !Array.isArray(routes?.features) ||
      routes.features.length !== 3 ||
      !['radar', 'nuiba', 'jeep'].every((id) =>
        routes.features.some((r) => r?.id === id && r.properties?.enu?.length >= 2),
      )
    )
      throw new DataError('Tệp trails.geojson thiếu tuyến đường hoặc tọa độ.')
    return { meta, binary, far, maps, pois, routes, credits: new TextDecoder().decode(attribution) }
  } catch (error) {
    controller.abort()
    opened.forEach((bitmap) => bitmap.close())
    throw error
  }
}
