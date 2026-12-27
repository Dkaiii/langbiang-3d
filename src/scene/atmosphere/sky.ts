import { Color, Vector3 } from 'three'
import { clamp, smooth, mix } from '../terrain/terrainSampler'
import { set } from '../../state'

export const PRESETS = [
  { time: 5.5, name: 'Bình minh săn mây', density: 0.84, ceiling: 1850 },
  { time: 6.75, name: 'Sáng sớm', density: 0.23, ceiling: 1810 },
  { time: 12, name: 'Trưa nắng', density: 0.04, ceiling: 1690 },
  { time: 17.5, name: 'Hoàng hôn', density: 0.32, ceiling: 1745 },
  { time: 21, name: 'Đêm đầy sao', density: 0.12, ceiling: 1660 },
]
export function timeString(t: number) {
  const minutes = Math.round(t * 60)
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
}
export function changeTime(hour: number, applyPreset = true) {
  const time = clamp(hour, 5, 23)
  const preset = PRESETS.find((p) => Math.abs(p.time - time) < 0.001)
  set(preset && applyPreset ? { time, cloud: preset.density, ceiling: preset.ceiling } : { time })
}

/** Solar arc for a representative day, in local ENU. The time control is
 * illustrative. It is intentionally not a date-specific ephemeris. */
export function conditions(time: number, drizzle: boolean) {
  const phase = (Math.PI * (time - 5.32)) / 12.36
  const lat = (12.0472 * Math.PI) / 180
  const sun = new Vector3(
    Math.cos(phase),
    Math.sin(phase) * Math.cos(lat),
    Math.sin(phase) * Math.sin(lat) - 0.19,
  ).normalize()
  const day = smooth(-0.16, 0.1, sun.y),
    light = smooth(-0.005, 0.42, sun.y)
  const dawn = (1 - smooth(0.045, 0.45, sun.y)) * day
  const evening = time > 12
  const palette = (night: string, twilight: string, midday: string) =>
    new Color(night).lerp(new Color(twilight).lerp(new Color(midday), light), day)
  const sunlight = palette('#849cd6', evening ? '#ffa55e' : '#ffc28a', '#fff4dc')
  const fog = palette('#344877', evening ? '#937587' : '#8c8caa', '#7b9bb7')
  const horizon = palette('#243761', evening ? '#ff905b' : '#ffbf85', '#c3e3ff')
  const zenith = palette('#040b26', evening ? '#404382' : '#395b96', '#246595')
  const ambient = palette('#90a9dc', '#c1cef2', '#dbeeff')
  const bounce = palette('#556e9c', '#daa275', '#b59b73')
  if (drizzle) {
    const gray = palette('#202a3b', '#9894a2', '#b1c3c9')
    fog.lerp(gray, 0.48)
    horizon.lerp(gray, 0.57)
    zenith.lerp(gray, 0.49)
    sunlight.lerp(gray, 0.4)
  }
  const density = (0.000044 + 0.000045 * dawn + 0.000008 * (1 - day)) * (drizzle ? 2.08 : 1)
  const hemi = (0.8 + day * 0.75 + light * 0.17 + dawn * 0.19) * (drizzle ? 1.04 : 1)
  const intensity = (0.57 + day * mix(3.85, 3.41, light)) * (drizzle ? 0.58 : 1)
  return {
    sun,
    day,
    dawn,
    fog,
    horizon,
    zenith,
    sunlight,
    density,
    ambient,
    bounce,
    hemi,
    intensity,
    falloff: mix(0.00062, 0.00113, dawn),
  }
}
