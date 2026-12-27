import type { RouteFeature, RouteId, Vec } from '../../data/types'
import { TerrainSampler, clamp, mix } from '../terrain/terrainSampler'

export interface Waypoint {
  x: number
  z: number
  elevation: number
  dist: number
  slope: number
  ascent: number
  minutes: number
}
export interface Track {
  id: RouteId
  title: string
  description: string
  feature: RouteFeature
  samples: Waypoint[]
  length: number
  gain: number
  minutes: number
  min: number
  max: number
  walkStart: number
  gaps: number
}
export const slopeColors = ['#53eca2', '#ffc258', '#ff693f']
export const slopeIndex = (v: number) => (Math.abs(v) < 8 ? 0 : Math.abs(v) <= 18 ? 1 : 2)
export const km = (value: number, digits = 2) => (value / 1000).toFixed(digits).replace('.', ',')
export const meters = (value: number) => Math.round(value).toLocaleString('vi-VN')
export function distanceText(value: number, length: number) {
  if (length >= 100) return km(value) + ' km'
  return (length < 10 ? value.toFixed(1).replace('.', ',') : meters(value)) + ' m'
}
export const duration = (value: number) => {
  const minutes = Math.round(value)
  return minutes >= 60
    ? `${Math.floor(minutes / 60)} giờ ${String(minutes % 60).padStart(2, '0')}`
    : `${minutes} phút`
}

export function haversine(a: Vec, b: Vec) {
  const r = Math.PI / 180
  const h =
    Math.sin(((a[1] - b[1]) * r) / 2) ** 2 +
    Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((a[0] - b[0]) * r) / 2) ** 2
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, h)))
}

export function makeTrack(feature: RouteFeature, sampler: TerrainSampler): Track {
  const a = feature.properties,
    points = a.enu,
    dist = a.distances
  const length = dist.at(-1)!
  if (
    points.length < 2 ||
    points.length !== dist.length ||
    dist[0] !== 0 ||
    !Number.isFinite(length) ||
    length < 0.5 ||
    length > 200000 * 6.6 ||
    dist.some((d, j) => !Number.isFinite(d) || (j > 0 && d <= dist[j - 1]))
  )
    throw new Error('Chiều dài tuyến không hợp lệ.')
  // Keep original GPX vertices at their exact chainages. A uniform pass over
  // the whole line can cut corners or collapse a short out-and-back to a point.
  const stops = [0]
  if (a.baseSource === 'gpx') {
    for (let k = 1; k < dist.length; k++) {
      const span = dist[k] - dist[k - 1]
      const parts = Math.ceil(span / 6.6)
      for (let j = 1; j < parts; j++) stops.push(dist[k - 1] + (span * j) / parts)
      stops.push(dist[k])
    }
  } else {
    const count = feature.id === 'nuiba' ? 2 * Math.ceil(length / 13.2) : Math.ceil(length / 6.6)
    for (let j = 1; j < count; j++) stops.push((j * length) / count)
    stops.push(length)
  }
  const n = stops.length - 1
  if (n > 200000) throw new Error('Tuyến có quá nhiều điểm. Hãy rút gọn tệp GPX.')
  const samples: Waypoint[] = []
  let min = Infinity,
    max = -Infinity,
    ascent = 0,
    minutes = 0,
    i = 1
  const walkStart = a.jeepMeters || 0
  for (let j = 0; j <= n; j++) {
    const d = stops[j]
    while (i < dist.length - 1 && dist[i] < d) i++
    const ratio = clamp((d - dist[i - 1]) / Math.max(0.0001, dist[i] - dist[i - 1]), 0, 1)
    const x = mix(points[i - 1][0], points[i][0], ratio),
      z = mix(points[i - 1][2], points[i][2], ratio)
    const elevation = sampler.sampleElevation(x, z)
    if (j && d > walkStart) {
      const walk = Math.min(d - walkStart, d - samples[j - 1].dist)
      ascent += (Math.max(0, elevation - samples[j - 1].elevation) * walk) / (d - samples[j - 1].dist)
    }
    minutes = Math.max(0, d - walkStart) * 0.012 + ascent * 0.1
    min = Math.min(min, elevation)
    max = Math.max(max, elevation)
    samples.push({ x, z, elevation, dist: d, slope: 0, minutes, ascent })
  }
  const radius = n < 4 ? 1 : 2
  for (let j = 0; j <= n; j++) {
    const l = samples[Math.max(0, j - radius)],
      r = samples[Math.min(n, j + radius)]
    samples[j].slope = ((r.elevation - l.elevation) / (r.dist - l.dist)) * 100
  }
  const title =
    feature.id === 'nuiba' ? 'Đường mòn Núi Bà' : feature.id === 'radar' ? 'Đường lên Đồi Radar' : a.name
  const description =
    a.simulatedReturnFromM !== undefined
      ? 'Khứ hồi · Lượt về mô phỏng'
      : feature.id === 'jeep'
        ? `Đi bộ ${km(length - walkStart)} km`
        : a.roundTrip
          ? 'Khứ hồi'
          : 'Một chiều'
  return {
    id: feature.id,
    title,
    description,
    feature,
    samples,
    length,
    gain: ascent,
    minutes,
    min,
    max,
    walkStart,
    gaps: a.gaps.reduce((s, g) => s + g.meters, 0),
  }
}

export function atDistance(track: Track, meters: number, out?: Waypoint): Waypoint {
  const m = clamp(meters, 0, track.length)
  let lo = 0,
    hi = track.samples.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1
    if (track.samples[mid].dist <= m) lo = mid
    else hi = mid
  }
  const a = track.samples[lo],
    b = track.samples[hi],
    f = (m - a.dist) / (b.dist - a.dist)
  const result = out ?? { ...a }
  result.x = mix(a.x, b.x, f)
  result.z = mix(a.z, b.z, f)
  result.elevation = mix(a.elevation, b.elevation, f)
  result.dist = m
  result.slope = mix(a.slope, b.slope, f)
  const walkStart = Math.max(a.dist, track.walkStart)
  const walking = m <= walkStart ? 0 : (m - walkStart) / (b.dist - walkStart)
  result.minutes = mix(a.minutes, b.minutes, walking)
  result.ascent = mix(a.ascent, b.ascent, walking)
  return result
}

export function parseGPX(text: string, filename: string, t: TerrainSampler): RouteFeature {
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'gpx' || xml.doctype)
    throw new Error('Không đọc được GPX. Hãy kiểm tra định dạng XML của tệp.')
  let pts = Array.from(xml.getElementsByTagNameNS('*', 'trkpt'))
  const routeOnly = !pts.length
  if (routeOnly) pts = Array.from(xml.getElementsByTagNameNS('*', 'rtept'))
  if (pts.length > 100000) throw new Error('Tệp vượt quá 100.000 điểm. Hãy rút gọn tuyến trước khi tải.')
  const coordinates: Vec[] = [],
    enu: Vec[] = [],
    times: (string | null)[] = [],
    elevations: (number | null)[] = []
  const distances: number[] = [],
    gaps: { start: number; meters: number }[] = []
  let total = 0,
    prev: Element | null = null
  for (const p of pts) {
    const lat = Number(p.getAttribute('lat')),
      lon = Number(p.getAttribute('lon'))
    if (!p.hasAttribute('lat') || !p.hasAttribute('lon') || !Number.isFinite(lat + lon))
      throw new Error('Điểm GPX thiếu kinh độ hoặc vĩ độ.')
    const [x, , z] = t.geoToWorld(lat, lon, t.meta.minElev)
    if (!t.within(x, z, -0.01))
      throw new Error('Tuyến vượt khung Langbiang. Hãy chọn GPX nằm trong khu vực bản đồ.')
    const h = t.sampleElevation(x, z),
      current: Vec = [lon, lat, h]
    if (coordinates.length) {
      const d = haversine(coordinates.at(-1)!, current)
      if (d < 0.1) {
        // Two segments may share a recorded endpoint. The next leg then
        // belongs to the new segment and must not be counted as a gap.
        prev = p.parentElement
        continue
      }
      if (prev !== p.parentElement) gaps.push({ start: coordinates.length - 1, meters: d })
      total += d
    }
    const ele = p.getElementsByTagNameNS('*', 'ele')[0]?.textContent?.trim()
    const time = p.getElementsByTagNameNS('*', 'time')[0]?.textContent?.trim()
    elevations.push(ele && Number.isFinite(+ele) ? +ele : null)
    times.push(time && Number.isFinite(Date.parse(time)) ? time : null)
    prev = p.parentElement
    coordinates.push(current)
    enu.push([x, h - t.meta.minElev, z])
    distances.push(total)
  }
  if (total < 1 || coordinates.length < 2)
    throw new Error('Tệp phải chứa ít nhất hai điểm khác nhau trong vùng núi.')
  const nameOf = (element?: Element) =>
    element &&
    Array.from(element.children)
      .find((node) => node.localName === 'name')
      ?.textContent?.trim()
  const name =
    nameOf(xml.getElementsByTagNameNS('*', routeOnly ? 'rte' : 'trk')[0]) ||
    nameOf(xml.getElementsByTagNameNS('*', 'metadata')[0]) ||
    nameOf(xml.documentElement) ||
    filename.replace(/\.gpx$/i, '')
  return {
    id: 'gpx',
    geometry: { coordinates },
    properties: {
      name: name.slice(0, 72) || 'Tuyến GPX',
      difficulty: 'Tự tải lên',
      roundTrip: haversine(coordinates[0], coordinates.at(-1)!) < Math.min(100, total * 0.08),
      distanceM: total,
      jeepMeters: 0,
      baseSource: 'gpx',
      source: gaps.length ? 'interpolated' : 'gpx',
      enu,
      distances,
      times,
      elevations,
      gaps,
    },
  }
}
