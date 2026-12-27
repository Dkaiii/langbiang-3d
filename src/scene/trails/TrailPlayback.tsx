import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { read, set, rig, usePref } from '../../state'
import { useWorld } from '../../data/world'
import { progress, seek, useTrack } from './playback'
import { atDistance } from './track'
import { clamp } from '../terrain/terrainSampler'
import type { Vec } from '../../data/types'

export function TrailPlayback() {
  const world = useWorld(),
    track = useTrack(),
    marker = useRef<THREE.Group>(null)
  const clean = usePref('clean')
  const fwd = useMemo(() => new THREE.Vector3(0, 0, -1), [])
  const sample = useMemo(
    () => ({
      current: atDistance(track, 0),
      before: atDistance(track, 0),
      after: atDistance(track, 0),
      ahead: atDistance(track, 0),
    }),
    [track],
  )
  const eyePos = useMemo<Vec>(() => [0, 0, 0], [])
  const lookPos = useMemo<Vec>(() => [0, 0, 0], [])
  const icon = useRef<THREE.Group>(null)
  const arrowMesh = useRef<THREE.Mesh>(null)
  const previous = useRef(new THREE.Vector3())
  const lastClock = useRef<number | null>(null)
  const eye = useMemo(() => new THREE.Vector3(), []),
    look = useMemo(() => new THREE.Vector3(), [])
  const active = useRef(false)
  const arrow = useMemo(() => {
    const path = new THREE.Shape()
    path.moveTo(0, 0.85)
    path.lineTo(-0.56, -0.57)
    path.lineTo(0, -0.32)
    path.lineTo(0.56, -0.57)
    path.closePath()
    return path
  }, [])
  useFrame(({ camera, size }, delta) => {
    const pref = read(),
      dt = Math.min(0.15, delta),
      terrain = world.sampler
    const step =
      rig.captureClock === null ? dt : Math.max(0, rig.captureClock - (lastClock.current ?? rig.captureClock))
    lastClock.current = rig.captureClock
    if (pref.playing && step > 0) {
      seek(progress() + (step * pref.speed * 58) / track.length, rig.captureClock !== null)
      if (progress() >= 1) set({ playing: false })
    }
    const d = track.length * progress()
    const p = atDistance(track, d, sample.current)
    const span = Math.min(12, track.length * 0.2)
    const a = atDistance(track, d - span, sample.before),
      b = atDistance(track, d + span, sample.after)
    const y = terrain.floor(p.x, p.z)
    let dx = b.x - a.x,
      dz = b.z - a.z
    if (Math.hypot(dx, dz) < 0.01) {
      // The two sides of a switchback can coincide exactly at the summit.
      dx = b.x - p.x
      dz = b.z - p.z
    }
    const len = Math.hypot(dx, dz)
    if (len > 0.01) {
      // Interpolate angles so an exact 180° reversal cannot stall the arrow.
      const turn = Math.atan2(fwd.x * dz - fwd.z * dx, fwd.x * dx + fwd.z * dz)
      const angle = Math.atan2(fwd.z, fwd.x) + turn * (1 - Math.exp(-dt * 9))
      fwd.set(Math.cos(angle), 0, Math.sin(angle))
    }
    if (marker.current) {
      marker.current.position.set(p.x, y + 0.63, p.z)
      const scale = clamp(
        (camera.position.distanceTo(marker.current.position) / size.height) * 9.3,
        0.28,
        175,
      )
      marker.current.scale.setScalar(scale)
      if (icon.current && arrowMesh.current) {
        icon.current.quaternion.copy(camera.quaternion)
        const m = camera.matrixWorld.elements
        const tx = m[0] * fwd.x + m[2] * fwd.z,
          ty = m[4] * fwd.x + m[6] * fwd.z
        arrowMesh.current.rotation.z = Math.atan2(-tx, ty)
      }
    }
    if (pref.mode === 'orbit') {
      active.current = false
      return
    }
    const cinema = pref.mode === 'cinema'
    const radius = cinema ? 132 : 38
    const azimuth = cinema ? Math.sin(progress() * Math.PI * 3.2 + 0.48) * 0.72 : 0
    const dirX = fwd.x * Math.cos(azimuth) - fwd.z * Math.sin(azimuth)
    const dirZ = fwd.z * Math.cos(azimuth) + fwd.x * Math.sin(azimuth)
    const x = p.x - dirX * radius,
      z = p.z - dirZ * radius
    const h = Math.max(y + (cinema ? 81 : 29), terrain.floor(x, z) + (cinema ? 42 : 21))
    const ahead = atDistance(track, d + (cinema ? 12 : 2.5), sample.ahead)
    if (!active.current) {
      eye.copy(camera.position)
      look.set(p.x, y + 4, p.z)
      previous.current.set(p.x, y, p.z)
      active.current = true
    }
    // Subtract traversal lag at high speed without teleporting after a seek.
    if (pref.playing && Math.hypot(p.x - previous.current.x, p.z - previous.current.z) < 110) {
      eye.x += p.x - previous.current.x
      eye.z += p.z - previous.current.z
      eye.y += y - previous.current.y
      look.x += p.x - previous.current.x
      look.z += p.z - previous.current.z
      look.y += y - previous.current.y
    }
    previous.current.set(p.x, y, p.z)
    const weight = 1 - Math.exp(-dt * (cinema ? 2.3 : 5.1))
    eye.x += (x - eye.x) * weight
    eye.y += (h - eye.y) * weight
    eye.z += (z - eye.z) * weight
    eye.y = Math.max(eye.y, terrain.floor(eye.x, eye.z) + 12)
    look.x += (ahead.x - look.x) * weight
    look.z += (ahead.z - look.z) * weight
    look.y += (terrain.floor(ahead.x, ahead.z) + 2 - look.y) * weight
    eye.toArray(eyePos)
    look.toArray(lookPos)
    rig.setCamera(eyePos, lookPos)
  }, -2)
  if (clean) return null
  const overlay = { transparent: true, depthWrite: false, depthTest: false, toneMapped: false }
  return (
    <group ref={marker} renderOrder={36}>
      <mesh position={[0, 1, 0]}>
        <cylinderGeometry args={[0.066, 0.066, 2, 6]} />
        <meshBasicMaterial color="#dbfd77" />
      </mesh>
      <group ref={icon} position={[0, 1.93, 0]} renderOrder={36}>
        <mesh renderOrder={36}>
          <circleGeometry args={[1.63, 48]} />
          <meshBasicMaterial color="#10271e" opacity={0.89} {...overlay} />
        </mesh>
        <mesh renderOrder={37}>
          <ringGeometry args={[1.34, 1.5, 48]} />
          <meshBasicMaterial color="#fcffea" {...overlay} />
        </mesh>
        <mesh renderOrder={38}>
          <circleGeometry args={[1.04, 48]} />
          <meshBasicMaterial color="#ccfa65" {...overlay} />
        </mesh>
        <mesh ref={arrowMesh} renderOrder={39}>
          <shapeGeometry args={[arrow]} />
          <meshBasicMaterial color="#14291e" {...overlay} />
        </mesh>
      </group>
    </group>
  )
}
