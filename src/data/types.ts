export type Vec = [number, number, number]
export type Quality = 'low' | 'medium' | 'high'
export type CameraMode = 'orbit' | 'chase' | 'cinema'
export type PoiId = 'nuiba' | 'nuiong' | 'radar' | 'station' | 'gate' | 'lake'
export interface Poi {
  id: PoiId
  name: string
  lat: number
  lon: number
  x: number
  z: number
  elevation: number
  demElevation: number
  description: string
  source: string
}
export interface Metadata {
  origin: { lon: number; lat: number }
  bbox: { north: number; south: number; west: number; east: number }
  width: number
  height: number
  minElev: number
  maxElev: number
  baseElevOffset: number
  metersPerDegLat: number
  metersPerDegLon: number
  metersPerPixelX: number
  metersPerPixelZ: number
  satelliteSource: string
  lake: { lon: number; lat: number; level: number }
  horizon: { segments: number; rings: number; stride: number }
  rowOrder: string
  columnOrder: string
  hashes: Record<string, string>
  grids: Record<
    string,
    {
      width: number
      height: number
      flipY: boolean
      bbox: Metadata['bbox']
      first: string
      last: string
      sampling: string
    }
  >
}
export type RouteId = 'nuiba' | 'radar' | 'jeep' | 'gpx'
export interface RouteFeature {
  id: RouteId
  geometry: { coordinates: Vec[] }
  properties: {
    name: string
    difficulty: string
    roundTrip: boolean
    simulatedReturnFromM?: number
    distanceM: number
    jeepMeters: number
    baseSource: 'osm' | 'gpx'
    source: 'osm' | 'gpx' | 'interpolated'
    gaps: { start: number; meters: number }[]
    enu: Vec[]
    distances: number[]
    times?: (string | null)[]
    elevations?: (number | null)[]
  }
}
export interface Mask {
  size: number
  bytes: Uint8ClampedArray
}
export interface GridData {
  meta: Metadata
  heights: Float32Array
  biome: Mask
  water: Mask
  hydro: Mask
}
