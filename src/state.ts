import { useSyncExternalStore } from 'react'
import type { Quality, CameraMode, RouteId, PoiId, Vec } from './data/types'
import type { Track } from './scene/trails/track'

export interface Preferences {
  vertical: number
  quality: Quality
  time: number
  cloud: number
  ceiling: number
  drizzle: boolean
  labels: boolean
  mode: CameraMode
  route: RouteId
  panel: 'info' | 'sky' | 'settings' | 'routes' | null
  trail: boolean
  playing: boolean
  speed: number
  focused: PoiId | null
  clean: boolean
  upload: number
}

let state: Preferences = {
  vertical: 1,
  quality: 'medium',
  time: 6.75,
  cloud: 0.23,
  ceiling: 1810,
  drizzle: false,
  labels: true,
  mode: 'orbit',
  route: 'nuiba',
  panel: null,
  trail: false,
  playing: false,
  speed: 1,
  focused: null,
  clean: false,
  upload: 0,
}
const subs = new Set<() => void>()
export const read = () => state
export const set = (patch: Partial<Preferences>) => {
  state = { ...state, ...patch }
  subs.forEach((cb) => cb())
}
function subscribe(cb: () => void) {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}
export function usePref<K extends keyof Preferences>(key: K) {
  return useSyncExternalStore(subscribe, () => read()[key])
}

export const HOME: { pos: Vec; target: Vec } = { pos: [-5250, 2050, 6950], target: [-2930, 345, 900] }
export const rig = {
  setCamera: (_pos: Vec, _target: Vec, _duration = 0) => {},
  home: () => {},
  fitTrack: (_track: Track) => {},
  zoom: (_factor: number) => {},
  focus: (_poi: PoiId) => {},
  north: () => {},
  heading: 0,
  distance: 0,
  altitude: 0,
  captureClock: null as number | null,
}
