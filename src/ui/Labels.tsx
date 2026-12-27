import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Vector3 } from 'three'
import { useWorld } from '../data/world'
import { smooth } from '../scene/terrain/terrainSampler'
import { rig, read, set, usePref } from '../state'
import { meters } from '../scene/trails/track'
import { poiIcons, poiTitle } from './InfoPanel'
import type { PoiId } from '../data/types'

const nodes = new Map<PoiId, HTMLButtonElement>()
export function LocationLabels() {
  const world = useWorld()
  const visible = usePref('labels')
  if (!visible) return null
  return (
    <div className="labels">
      {world.pois.map((p) => {
        const Icon = poiIcons[p.id]
        const peak = ['nuiba', 'radar', 'nuiong'].includes(p.id)
        return (
          <button
            className={'pin pin-' + p.id + (peak ? ' peak' : '')}
            key={p.id}
            data-poi={p.id}
            ref={(node) => {
              if (node) nodes.set(p.id, node)
              else nodes.delete(p.id)
            }}
            title={p.description}
            onClick={() => {
              set({ panel: null, trail: false })
              rig.focus(p.id)
            }}
          >
            <span className="pin-content">
              <Icon />
              <span>
                <strong>{poiTitle[p.id]}</strong>
                {peak && <small>{meters(p.elevation)} m</small>}
              </span>
            </span>
            <span className="stem" />
            <span className="dot" />
          </button>
        )
      })}
    </div>
  )
}

/** Project in CSS pixels, prioritise summits and hide labels occulted by a ridge. */
export function ProjectLabels() {
  const { byId, sampler } = useWorld(),
    v = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size }) => {
    const pref = read(),
      eye = camera.position
    if (pref.clean) return
    const needle = document.getElementById('needle')
    if (needle) needle.style.transform = `rotate(${-rig.heading}deg)`
    if (!pref.labels) return
    const placed: { x: number; y: number; w: number; h: number }[] = []
    for (const id of ['nuiba', 'nuiong', 'radar', 'lake', 'gate', 'station'] as PoiId[]) {
      const btn = nodes.get(id)
      if (!btn) continue
      const poi = byId[id],
        { x, z } = poi
      const y =
        (id === 'lake' ? sampler.waterHeight(x, z) : sampler.sampleHeight(x, z)) + (id === 'radar' ? 22 : 5)
      v.set(x, y, z)
      const distance = v.distanceTo(eye)
      v.project(camera)
      const sx = ((v.x + 1) * size.width) / 2,
        sy = ((1 - v.y) * size.height) / 2
      const max = id === 'station' ? 3200 : id === 'gate' ? 4350 : 14000
      let opacity = smooth(52, 155, distance) * (1 - smooth(max * 0.73, max, distance))
      if (
        v.z < -1 ||
        v.z > 1 ||
        sy < 90 ||
        sy > size.height - 24 ||
        sx < 12 ||
        sx > size.width - 12 ||
        pref.focused === id
      )
        opacity = 0
      if (opacity > 0.02 && distance < 7600) {
        for (let i = 1; i < 24; i++) {
          const u = i / 24
          if (sampler.sampleHeight(x + (eye.x - x) * u, z + (eye.z - z) * u) > y + (eye.y - y) * u + 11) {
            opacity = 0
            break
          }
        }
      }
      if (opacity > 0.02) {
        const mobile = size.width <= 650,
          peak = ['nuiba', 'nuiong', 'radar'].includes(id)
        const h = peak ? 49 : 31,
          w = mobile ? 94 : peak ? 114 : id === 'gate' ? 160 : 140
        let stem =
          (id === 'nuiba' ? 57 : id === 'nuiong' ? 30 : id === 'radar' ? 38 : 31) * (mobile ? 0.78 : 1)
        if (mobile && id === 'nuiba') stem += 38
        const push =
          (id === 'nuiba' ? -32 : id === 'nuiong' ? 33 : 0) *
          (mobile ? 0.42 : 1) *
          smooth(2600, 5600, distance)
        const avoidTools = mobile && sy - stem > size.height * 0.15 && sy - stem < size.height * 0.58
        const dx = Math.min(Math.max(sx + push, w / 2 + 7), size.width - w / 2 - (avoidTools ? 59 : 9)) - sx
        for (let attempt = 0; attempt < 3; attempt++) {
          const top = sy - stem - h
          if (
            !placed.some(
              (a) =>
                Math.abs(a.x - sx - dx) < (a.w + w) / 2 + 6 &&
                Math.abs(a.y - (top + h / 2)) < (a.h + h) / 2 + 5,
            )
          )
            break
          stem += h + 8
        }
        if (sy - stem - h < 64 || stem > 150) opacity = 0
        if (pref.trail && sy > size.height - (mobile ? 275 : 320) && Math.abs(sx - size.width / 2) < 435)
          opacity = 0
        if (!pref.trail && sy > size.height - 185 && (mobile || Math.abs(sx - size.width / 2) < 245))
          opacity = 0
        if (opacity > 0.02) {
          placed.push({ x: sx + dx, y: sy - stem - h / 2, w, h })
          btn.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0)`
          btn.style.setProperty('--stem', stem + 'px')
          btn.style.setProperty('--dx', dx + 'px')
        }
      }
      btn.style.opacity = opacity.toFixed(2)
      btn.style.visibility = opacity > 0.08 ? 'visible' : 'hidden'
    }
  })
  return null
}
