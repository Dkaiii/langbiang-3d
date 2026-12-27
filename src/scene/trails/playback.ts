import { useSyncExternalStore } from 'react'
import { read, set, usePref } from '../../state'
import type { RouteId } from '../../data/types'
import { useWorld } from '../../data/world'
import { clamp } from '../terrain/terrainSampler'

let cursor = 0,
  lastTime = 0
const subs = new Set<() => void>()
function subscribe(cb: () => void) {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}
export const progress = () => cursor
export function seek(value: number, force = true) {
  if (!Number.isFinite(value)) return
  cursor = clamp(value, 0, 1)
  if (force || performance.now() - lastTime > 45 || cursor >= 1) {
    subs.forEach((fn) => fn())
    lastTime = performance.now()
  }
}
export const useProgress = () => useSyncExternalStore(subscribe, progress)
export function useTrack() {
  const world = useWorld()
  const id = usePref('route')
  usePref('upload')
  return world.tracks.get(id) ?? world.tracks.get('nuiba')!
}
export function selectRoute(id: RouteId) {
  set({ route: id, playing: false, trail: true, panel: null, focused: null, mode: 'orbit' })
  seek(0)
}
export function togglePlay() {
  if (progress() === 1) seek(0)
  const starting = !read().playing
  set({ playing: starting, trail: true, panel: null, focused: null })
}
