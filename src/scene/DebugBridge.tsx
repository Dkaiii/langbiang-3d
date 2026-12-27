import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { WebGLRenderer } from 'three'
import type { PoiId, Quality, RouteId, Vec } from '../data/types'
import { useWorld } from '../data/world'
import { read, rig, set } from '../state'
import { changeTime } from './atmosphere/sky'
import { forestCounts } from './foliage/Forest'
import { clamp } from './terrain/terrainSampler'
import { progress, seek, selectRoute } from './trails/playback'
import { atDistance } from './trails/track'

type Point = Vec | { x: number; y: number; z: number }
function asArray(v: Point): Vec {
  return Array.isArray(v) ? v : [v.x, v.y, v.z]
}
function lookup(s: string) {
  const k = s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace('đ', 'd')
    .replace(/[^a-z]/g, '')
  if (k.includes('tram')) return 'station'
  if (k.includes('radar')) return 'radar'
  if (k.includes('nuiba')) return 'nuiba'
  if (k.includes('nuiong')) return 'nuiong'
  if (k.includes('dankia') || k.includes('suoivang')) return 'lake'
  if (k.includes('cong')) return 'gate'
  return k as PoiId
}

function install(
  world: ReturnType<typeof useWorld>,
  gl: WebGLRenderer,
  stats: { drawCalls: number; triangles: number; fps: number; frame: number; position: Vec },
) {
  const point = (name: string) => {
    const poi = world.byId[lookup(name)]
    if (!poi) throw new Error('Không có địa danh ' + name)
    const { x, z } = poi
    const y = poi.id === 'lake' ? world.sampler.waterHeight(x, z) : world.sampler.sampleHeight(x, z)
    return { x, y, z, elevation: poi.demElevation }
  }
  return {
    setCamera(pos: Point, target: Point) {
      set({ mode: 'orbit', playing: false, focused: null, panel: null })
      rig.setCamera(asArray(pos), asArray(target))
    },
    getStats() {
      const s = read(),
        tr = world.tracks.get(s.route)!
      const at = atDistance(tr, tr.length * progress())
      const instances = forestCounts.pine + forestCounts.broadleaf + forestCounts.shrub
      return {
        ...stats,
        calls: stats.drawCalls,
        instanceCount: instances,
        instances,
        trees: { ...forestCounts },
        quality: s.quality,
        verticalExaggeration: s.vertical,
        clock: s.time,
        cloud: s.cloud,
        memory: { ...gl.info.memory },
        position: [...stats.position],
        workerMs: Math.round(world.cpuMs),
        playback: { ...at, progress: progress(), id: s.route, mode: s.mode, playing: s.playing },
        shadow: gl.shadowMap.enabled,
      }
    },
    getPeakWorldPos: point,
    setVerticalExaggeration: (v: number) => set({ vertical: clamp(v, 1, 1.8) }),
    selectRoute(id: RouteId) {
      if (!world.tracks.has(id)) throw new Error('Không tìm thấy tuyến ' + id)
      selectRoute(id)
    },
    setPlaybackProgress(fraction: number) {
      set({ playing: false })
      seek(fraction)
    },
    focusPoi(id: string) {
      set({ trail: false, panel: null })
      rig.focus(lookup(id))
    },
    setTimeOfDay: changeTime,
    setCloudDensity: (v: number) => set({ cloud: clamp(v > 1 ? v / 100 : v, 0, 1) }),
    setQuality: (level: Quality) => {
      if (['low', 'medium', 'high'].includes(level)) set({ quality: level })
    },
    setClean: (clean: boolean) =>
      set({ clean, playing: false, focused: null, panel: null, mode: 'orbit', trail: false }),
    setSceneTime(seconds: number | null) {
      rig.captureClock = seconds
    },
    home: () => {
      set({ trail: false, panel: null, playing: false })
      rig.home()
    },
    sampleHeight: (x: number, z: number) => world.sampler.sampleHeight(x, z),
    sampleFloor: (x: number, z: number) => world.sampler.floor(x, z),
    geoToWorld: (lat: number, lon: number, elev?: number) => world.sampler.geoToWorld(lat, lon, elev),
    worldToGeo: (x: number, z: number) => world.sampler.worldToGeo(x, z),
  }
}
declare global {
  interface Window {
    __LANGBIANG_DEBUG__?: ReturnType<typeof install>
  }
}
export function DebugBridge() {
  const world = useWorld()
  const renderer = useThree((s) => s.gl)
  const stats = useRef({ drawCalls: 0, triangles: 0, fps: 0, frame: 0, position: [0, 0, 0] as Vec })
  const times = useRef<number[]>([])
  useEffect(() => {
    const info = renderer.info,
      prev = info.autoReset
    info.autoReset = false
    const api = install(world, renderer, stats.current)
    window.__LANGBIANG_DEBUG__ = api
    return () => {
      if (window.__LANGBIANG_DEBUG__ === api) delete window.__LANGBIANG_DEBUG__
      info.autoReset = prev
    }
  }, [world, renderer])
  // Count the entire previous frame, including shadows, bloom and tone mapping.
  // A single reset here also works when the composer is disabled on low.
  useFrame(({ gl, camera }) => {
    const info = gl.info,
      values = stats.current
    const now = performance.now(),
      samples = times.current
    if (info.render.calls > 0) {
      values.drawCalls = info.render.calls
      values.triangles = info.render.triangles
      camera.position.toArray(values.position)
      values.frame++
      samples.push(now)
      while (samples.length > 2 && samples[0] < now - 1450) samples.shift()
      if (samples.length > 1)
        values.fps = Math.round((10000 * (samples.length - 1)) / (now - samples[0])) / 10
    }
    info.reset()
  }, -100)
  return null
}
