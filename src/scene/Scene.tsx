import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { HOME, usePref } from '../state'
import { Terrain } from './terrain/Terrain'
import { CameraRig } from './CameraRig'
import { Forest } from './foliage/Forest'
import { Landmarks } from './landmarks/Landmarks'
import { TrailLayer } from './trails/TrailLayer'
import { TrailPlayback } from './trails/TrailPlayback'
import { ProjectLabels } from '../ui/Labels'
import { AtmosphereController } from './atmosphere/AtmosphereController'
import { DebugBridge } from './DebugBridge'

export function Scene() {
  const quality = usePref('quality')
  return (
    <Canvas
      camera={{ near: 2, far: 45000, fov: 48, position: HOME.pos }}
      dpr={quality === 'high' ? [1, 1.65] : quality === 'medium' ? [1, 1.25] : 1}
      gl={{
        powerPreference: 'high-performance',
        antialias: true,
        alpha: false,
        toneMapping: THREE.ACESFilmicToneMapping,
        outputColorSpace: THREE.SRGBColorSpace,
      }}
      shadows={{ type: THREE.PCFSoftShadowMap, enabled: quality !== 'low' }}
    >
      <AtmosphereController />
      <CameraRig />
      <Terrain />
      <Forest />
      <Landmarks />
      <TrailLayer />
      <TrailPlayback />
      <ProjectLabels />
      <DebugBridge />
    </Canvas>
  )
}
