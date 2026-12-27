import { createContext, useContext } from 'react'
import * as THREE from 'three'
import { TerrainSampler, bindTerrain, unbindTerrain } from '../scene/terrain/terrainSampler'
import type { Poi } from './types'
import { DataError, loadAssets } from './load'
import { prepareTerrain } from '../workers/terrain'
import { makeTrack } from '../scene/trails/track'

function texture(source: ImageBitmap, color = false) {
  const map = new THREE.Texture(source)
  map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  map.flipY = false
  map.anisotropy = color ? 8 : 2
  map.needsUpdate = true
  return map
}
export async function loadWorld(signal: AbortSignal) {
  const { meta, binary, far, pois, routes, credits, maps } = await loadAssets(signal)
  const [photo, normal, ao] = maps
  const { grid, images, levels, surface, cpuMs } = await prepareTerrain(
    { binary, meta, images: maps.slice(3), pois, routes: routes.features },
    signal,
  ).catch((err) => {
    maps.forEach((img) => img.close())
    throw err
  })
  const [biome, water, hydro] = images
  const { heights } = grid
  const sampler = new TerrainSampler(grid)
  const tracks = (() => {
    try {
      return new Map(routes.features.map((f) => [f.id, makeTrack(f, sampler)]))
    } catch (cause) {
      ;[photo, normal, ao, ...images].forEach((map) => map.close())
      throw new DataError('Không đọc được tuyến trong trails.geojson.', { cause })
    }
  })()
  const dem = new THREE.DataTexture(heights, meta.width, meta.height, THREE.RedFormat, THREE.FloatType)
  dem.flipY = false
  dem.needsUpdate = true
  const paths = new THREE.DataTexture(surface.bytes, surface.size, surface.size, THREE.RGFormat)
  paths.minFilter = paths.magFilter = THREE.LinearFilter
  paths.needsUpdate = true
  const tex = {
    paths,
    photo: texture(photo, true),
    normal: texture(normal),
    ao: texture(ao),
    biome: texture(biome),
    water: texture(water),
    hydro: texture(hydro),
    dem,
  }
  const bounds = new THREE.Vector4(sampler.minX, sampler.minZ, sampler.spanX, sampler.spanZ)
  const uniforms = {
    uBounds: { value: bounds },
    uMinElev: { value: meta.minElev },
    uDem: { value: dem },
    uVerticalExaggeration: { value: 1 },
    uTime: { value: 0 },
    uFogColor: { value: new THREE.Color('#afc7d7') },
    uFogDensity: { value: 0.000088 },
    uFogHeightFalloff: { value: 0.0008 },
    uSunDir: { value: new THREE.Vector3(0.86, 0.42, 0.25).normalize() },
    uSunColor: { value: new THREE.Color('#ffe6c8') },
    uDay: { value: 1 },
    uHorizon: { value: new THREE.Color('#fae5be') },
    uZenith: { value: new THREE.Color('#5d9dc4') },
    uAlbedo: { value: tex.photo },
    uNormalTerrain: { value: tex.normal },
    uCavity: { value: tex.ao },
    uBiome: { value: tex.biome },
    uWater: { value: tex.water },
    uHydro: { value: tex.hydro },
    uPathField: { value: paths },
    uPathBox: { value: new THREE.Vector4().fromArray(surface.box) },
    uClearings: {
      value: pois
        .filter((p) => p.id !== 'lake')
        .map(
          (p) =>
            new THREE.Vector3(
              p.x,
              p.z,
              p.id === 'radar' ? 31 : p.id === 'station' || p.id === 'gate' ? 12 : 8,
            ),
        ),
    },
  }
  const byId = Object.fromEntries(pois.map((p) => [p.id, p])) as Record<Poi['id'], Poi>
  function dispose() {
    Object.values(tex).forEach((t) => t.dispose())
    ;[photo, normal, ao, ...images].forEach((map) => map.close())
    unbindTerrain(sampler)
  }
  bindTerrain(sampler)
  return {
    meta,
    sampler,
    far,
    pois,
    byId,
    routes: routes.features,
    tracks,
    credits,
    tex,
    uniforms,
    levels,
    cpuMs,
    dispose,
  }
}
export type World = Awaited<ReturnType<typeof loadWorld>>
export const WorldContext = createContext<World | null>(null)
export function useWorld() {
  return useContext(WorldContext)!
}
