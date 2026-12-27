import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { useWorld } from '../data/world'
import { HOME, read, rig, set, usePref } from '../state'
import { clamp } from './terrain/terrainSampler'
import type { Vec } from '../data/types'

type Motion = {
  elapsed: number
  duration: number
  from: Vector3
  to: Vector3
  start: Vector3
  end: Vector3
  arc: number
}
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const point = (v: Vector3): Vec => [v.x, v.y, v.z]
const PORTRAIT_HOME: typeof HOME = { pos: [-5000, 2350, 7200], target: [-1250, 100, 1100] }

export function CameraRig() {
  const { camera, gl, get } = useThree()
  const portrait = useThree((s) => s.size.width / s.size.height < 0.86)
  const { sampler: s, uniforms, byId } = useWorld()
  const controls = useMemo(() => new OrbitControls(camera), [camera])
  const vertical = usePref('vertical')
  const tween = useRef<Motion | null>(null)
  const shift = useRef(0)
  const old = useRef(vertical)
  const atHome = useRef(true)
  useLayoutEffect(() => {
    const ratio = vertical / old.current
    s.vertical = vertical
    uniforms.uVerticalExaggeration.value = vertical
    camera.position.y *= ratio
    controls.target.y *= ratio
    old.current = vertical
    // A scale change can be batched with a request to return home. Keep both
    // endpoints in the same coordinate system as the scene throughout the flight.
    const motion = tween.current
    if (motion) {
      for (const v of [motion.from, motion.to, motion.start, motion.end]) v.y *= ratio
    }
    controls.update()
  }, [camera, s, uniforms, controls, vertical])
  useLayoutEffect(() => {
    if (camera instanceof PerspectiveCamera) {
      camera.fov = portrait ? 58 : 48
      camera.updateProjectionMatrix()
    }
    // Reframe the initial overview on rotation, preserving user-selected views.
    if (atHome.current) {
      tween.current = null
      const { pos, target } = portrait ? PORTRAIT_HOME : HOME
      camera.position.set(pos[0], pos[1] * s.vertical, pos[2])
      controls.target.set(target[0], target[1] * s.vertical, target[2])
      controls.update()
    }
  }, [camera, controls, portrait, s])
  useEffect(() => {
    controls.connect(gl.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.088
    controls.screenSpacePanning = false
    controls.minDistance = 8
    controls.maxDistance = 17600
    controls.maxPolarAngle = Math.PI * 0.533
    controls.zoomSpeed = 1.05
    controls.rotateSpeed = 0.53
    const start = () => {
      tween.current = null
      atHome.current = false
      if (read().mode !== 'orbit' || read().focused) set({ mode: 'orbit', focused: null })
    }
    controls.addEventListener('start', start)
    rig.setCamera = (pos, target, duration = 0) => {
      atHome.current = false
      tween.current = null
      controls.enableDamping = false
      controls.update()
      controls.enableDamping = true
      if (duration > 0) {
        const to = new Vector3(...pos)
        tween.current = {
          elapsed: 0,
          duration,
          from: camera.position.clone(),
          to,
          start: controls.target.clone(),
          end: new Vector3(...target),
          arc: Math.min(900, camera.position.distanceTo(to) * 0.19),
        }
      } else {
        controls.target.set(...target)
        camera.position.set(...pos)
        controls.update()
      }
    }
    rig.home = () => {
      set({ mode: 'orbit', focused: null })
      const { width, height } = get().size
      const home = width / height < 0.86 ? PORTRAIT_HOME : HOME
      rig.setCamera(
        [home.pos[0], home.pos[1] * s.vertical, home.pos[2]],
        [home.target[0], home.target[1] * s.vertical, home.target[2]],
        1.55,
      )
      atHome.current = true
    }
    rig.fitTrack = (track) => {
      if (!(camera instanceof PerspectiveCamera)) return
      const { width, height } = get().size
      const bounds = new Box3()
      const v = new Vector3()
      for (const p of track.samples)
        bounds.expandByPoint(v.set(p.x, (p.elevation - s.meta.minElev) * s.vertical, p.z))
      const center = bounds.getCenter(new Vector3())
      const eye = new Vector3(-0.14, 1.1, 1).normalize()
      const side = new Vector3().crossVectors(camera.up, eye).normalize()
      const up = new Vector3().crossVectors(eye, side)
      const tan = Math.tan((camera.fov * Math.PI) / 360)
      const halfX = tan * (width / height) * 0.83
      const halfY = tan * clamp(1 - 340 / height, 0.34, 0.8)
      let range = 115
      // Fit the entire route, including the last leg of a one-way track.
      for (const p of track.samples) {
        v.set(p.x, (p.elevation - s.meta.minElev) * s.vertical, p.z).sub(center)
        range = Math.max(
          range,
          v.dot(eye) + Math.max(Math.abs(v.dot(side)) / halfX, Math.abs(v.dot(up)) / halfY),
        )
      }
      const position = eye.multiplyScalar(Math.min(range, controls.maxDistance)).add(center)
      rig.setCamera(point(position), point(center), 1.23)
    }
    rig.zoom = (factor) => {
      set({ mode: 'orbit' })
      const p = controls.target.clone().lerp(camera.position, factor)
      rig.setCamera(point(p), point(controls.target), 0.34)
    }
    rig.north = () => {
      set({ mode: 'orbit' })
      const p = camera.position.clone().sub(controls.target)
      p.set(0, Math.max(p.y, Math.hypot(p.x, p.z) * 0.22), Math.hypot(p.x, p.z)).add(controls.target)
      rig.setCamera(point(p), point(controls.target), 0.87)
    }
    rig.focus = (id) => {
      const marker = byId[id]
      if (!marker) return
      const { x, z } = marker
      const y = id === 'lake' ? s.waterHeight(x, z) : s.sampleHeight(x, z)
      const offsets: Record<string, Vec> = {
        nuiba: [-10, 8.1, 12],
        nuiong: [9, 8, 11],
        radar: [36, 14, -17],
        lake: [-213, 13, 452],
        gate: [-6, 7.5, 20],
        station: [12, 9, 15],
      }
      const [dx, dy, dz] = offsets[id]
      set({ mode: 'orbit', focused: id, playing: false })
      rig.setCamera(
        [x + dx, Math.max(y + dy, s.floor(x + dx, z + dz) + 7), z + dz],
        [
          x + (id === 'station' ? 5 : 0),
          y + (id === 'lake' ? 16 : id === 'radar' ? 8 : id === 'gate' ? 5 : 3),
          z,
        ],
        1.85,
      )
    }
    return () => {
      controls.removeEventListener('start', start)
      controls.dispose()
      rig.setCamera = rig.zoom = rig.focus = rig.north = rig.home = rig.fitTrack = () => {}
      rig.captureClock = null
    }
  }, [camera, controls, gl, byId, s, get])
  useFrame(({ clock, size }, dt) => {
    uniforms.uTime.value = rig.captureClock ?? clock.elapsedTime
    const tr = tween.current
    const pos = camera.position
    if (tr) {
      tr.elapsed += Math.min(0.1, dt)
      const t = ease(Math.min(1, tr.elapsed / tr.duration))
      pos.lerpVectors(tr.from, tr.to, t)
      pos.y += tr.arc * Math.sin(t * Math.PI)
      controls.target.lerpVectors(tr.start, tr.end, t)
      if (t >= 1) tween.current = null
    }
    const focus = controls.target
    focus.x = clamp(focus.x, s.minX, s.maxX)
    focus.z = clamp(focus.z, s.minZ, s.maxZ)
    focus.y = clamp(focus.y, 0, 1700 * s.vertical)
    controls.update()
    const floor = s.floor(pos.x, pos.z) + (read().mode === 'chase' ? 12 : 5)
    if (pos.y < floor) {
      pos.y = floor
      camera.lookAt(focus)
    }
    rig.heading = (Math.atan2(focus.x - pos.x, pos.z - focus.z) * 180) / Math.PI
    rig.distance = pos.distanceTo(focus)
    rig.altitude = pos.y / s.vertical + s.meta.minElev
    if (camera instanceof PerspectiveCamera) {
      // Keep the selected point in the unobscured part of the canvas. A lens
      // shift preserves the actual target and orbit radius while the panel opens.
      const compact = rig.distance > 2200
      const goal = read().trail && !read().clean ? Math.min(compact ? 68 : 132, size.height * 0.179) : 0
      shift.current += (goal - shift.current) * (1 - Math.exp(-dt * 16))
      if (Math.abs(shift.current - goal) < 0.1) shift.current = goal
      if (shift.current > 0) {
        const v = camera.view
        if (
          !v?.enabled ||
          v.offsetY !== shift.current ||
          v.width !== size.width ||
          v.height !== size.height
        ) {
          camera.setViewOffset(size.width, size.height, 0, shift.current, size.width, size.height)
        }
      } else if (camera.view?.enabled) camera.clearViewOffset()
    }
  }, -1)
  return null
}
