import { useMemo, useState, type PointerEvent } from 'react'
import {
  atDistance,
  distanceText,
  duration,
  km,
  meters,
  slopeColors,
  slopeIndex,
  type Track,
} from '../scene/trails/track'
import { seek, useProgress, useTrack } from '../scene/trails/playback'
import { clamp } from '../scene/terrain/terrainSampler'
import { set, usePref } from '../state'

const format = (n: number) => n.toFixed(1).replace('.', ',')
function outline(t: Track, min: number, max: number) {
  const changes: { at: number; color: string }[] = []
  let last = -1,
    d = ''
  for (const p of t.samples) {
    const fraction = p.dist / t.length
    const x = (fraction * 1000).toFixed(2),
      y = (((max - p.elevation) * 100) / (max - min)).toFixed(2)
    d += (last === -1 ? 'M' : 'L') + x + ' ' + y
    const k = slopeIndex(p.slope)
    if (k !== last) {
      if (last >= 0) changes.push({ at: fraction, color: slopeColors[last] })
      changes.push({ at: fraction, color: slopeColors[k] })
      last = k
    }
  }
  return { d, changes }
}
export function MiniProfile({ track }: { track: Track }) {
  const d = useMemo(() => outline(track, track.min - 45, track.max + 20).d, [track])
  return (
    <svg className="mini-profile" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="mini-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".39" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + 'L1000 100 L0 100Z'} fill="url(#mini-fade)" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.45" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function ElevationProfile() {
  const track = useTrack(),
    ratio = useProgress(),
    playing = usePref('playing')
  const [hover, hovering] = useState(false)
  const span = track.max - track.min,
    step = span > 220 ? 100 : span > 80 ? 50 : 10
  const min = Math.floor(track.min / step) * step,
    max = Math.max(min + step, Math.ceil(track.max / step) * step)
  const shape = useMemo(() => outline(track, min, max), [track, min, max])
  const stops = useMemo(
    () => shape.changes.map((c, i) => <stop key={i} offset={c.at} stopColor={c.color} />),
    [shape],
  )
  const current = atDistance(track, track.length * ratio)
  const top = ((max - current.elevation) / (max - min)) * 100
  function update(e: PointerEvent, pressed = false) {
    if (!pressed && playing) return
    if (pressed) set({ playing: false })
    const rect = e.currentTarget.getBoundingClientRect()
    seek((e.clientX - rect.left) / rect.width)
    hovering(true)
  }
  return (
    <section className="profile" aria-label="Biểu đồ độ cao">
      <div className="axis-y">
        {[max, (max + min) / 2, min].map((n) => (
          <span key={n}>{meters(n)} m</span>
        ))}
      </div>
      <div
        className="plot"
        data-qa="profile"
        role="slider"
        aria-label="Vị trí trên biểu đồ độ cao"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuetext={distanceText(current.dist, track.length) + ', ' + meters(current.elevation) + ' m'}
        onPointerMove={(e) => update(e)}
        onPointerLeave={() => hovering(false)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          update(e, true)
        }}
        onKeyDown={(e) => {
          const target: Record<string, number> = {
            Home: 0,
            End: 1,
            ArrowLeft: ratio - 0.01,
            ArrowRight: ratio + 0.01,
            ArrowDown: ratio - 0.01,
            ArrowUp: ratio + 0.01,
          }
          if (Object.hasOwn(target, e.key)) {
            e.preventDefault()
            set({ playing: false })
            seek(target[e.key])
            hovering(true)
          }
        }}
        onBlur={() => hovering(false)}
      >
        <svg width="100%" height="100%" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="grade" x1="0" y1="0" x2="1" y2="0">
              {stops}
            </linearGradient>
          </defs>
          {[0, 50, 100].map((y) => (
            <path
              key={y}
              d={`M0 ${y}H1000`}
              stroke="rgba(221,241,238,.25)"
              strokeDasharray="4 5"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={shape.d + 'L1000 100 L0 100Z'} fill="url(#grade)" opacity={0.29} />
          <path
            d={shape.d}
            stroke="url(#grade)"
            fill="none"
            strokeWidth="2.3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="guide" style={{ left: ratio * 100 + '%' }}>
          <i style={{ top: top + '%' }} />
        </div>
        <div className="axis-x">
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <span key={f}>
              {track.length < 100
                ? distanceText(f * track.length, track.length)
                : (f ? km(f * track.length, f === 1 || track.length < 500 ? 2 : 1) : '0') + ' km'}
            </span>
          ))}
        </div>
        {(hover || playing) && (
          <div
            role="tooltip"
            className="profile-tip"
            style={{ left: `clamp(78px, ${clamp(ratio, 0, 1) * 100}%, 100% - 78px)` }}
          >
            <strong>
              {distanceText(current.dist, track.length)} · {meters(current.elevation)} m
            </strong>
            <span style={{ color: slopeColors[slopeIndex(current.slope)] }}>
              Dốc {current.slope > 0 ? '+' : ''}
              {format(current.slope)}%
            </span>
            <span>
              {current.dist < track.walkStart ? 'Đoạn xe Jeep' : 'Naismith · ' + duration(current.minutes)}
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
