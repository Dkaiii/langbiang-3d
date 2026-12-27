import { useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Footprints,
  Mountain,
  Pause,
  Play,
  Route,
  Upload,
  X,
  RotateCcw,
  ArrowRightLeft,
} from 'lucide-react'
import { read, rig, set, usePref } from '../state'
import { useWorld } from '../data/world'
import type { CameraMode } from '../data/types'
import {
  atDistance,
  distanceText,
  duration,
  makeTrack,
  meters,
  parseGPX,
  slopeColors,
  type Track,
} from '../scene/trails/track'
import { seek, selectRoute, togglePlay, useProgress, useTrack } from '../scene/trails/playback'
import { ElevationProfile, MiniProfile } from './ElevationProfile'

function Summary({ track }: { track: Track }) {
  return (
    <div className="metrics">
      <span title={track.description}>
        <ArrowRightLeft />
        {distanceText(track.length, track.length)}
      </span>
      <span title="Tổng độ cao đã leo">
        <ArrowUpRight />
        {meters(track.gain)} m
      </span>
      <span title="Thời gian đi bộ theo quy tắc Naismith">
        <Clock3 />
        {duration(track.minutes)}
      </span>
    </div>
  )
}
function Picker() {
  const world = useWorld()
  const [error, setError] = useState(''),
    input = useRef<HTMLInputElement>(null)
  const selected = useTrack()
  const pending = useRef(0)
  function choose(track: Track) {
    selectRoute(track.id)
    if (track.id === 'gpx') rig.fitTrack(track)
    else rig.home()
  }
  async function load(file?: File) {
    if (!file) return
    const request = ++pending.current
    setError('')
    try {
      if (file.size > 12 * 1024 * 1024) throw new Error('Hãy chọn tệp GPX tối đa 12 MiB.')
      const text = await file.text()
      if (request !== pending.current || !input.current) return
      const track = makeTrack(parseGPX(text, file.name, world.sampler), world.sampler)
      world.tracks.set('gpx', track)
      set({ upload: read().upload + 1 })
      choose(track)
    } catch (e) {
      if (request === pending.current && input.current)
        setError(e instanceof Error ? e.message : 'Không thể đọc tệp GPX.')
    } finally {
      if (request === pending.current && input.current) input.current.value = ''
    }
  }
  return (
    <section className="picker glass" aria-label="Chọn tuyến đường">
      <header>
        <h2>Chọn tuyến đường</h2>
        <button className="bare" aria-label="Đóng danh sách" onClick={() => set({ panel: null })}>
          <X />
        </button>
      </header>
      {Array.from(world.tracks.values()).map((t) => (
        <button
          className={'route-option ' + (t.id === selected.id ? 'picked' : '')}
          key={t.id}
          onClick={() => choose(t)}
        >
          <span className="route-symbol">
            {t.id === 'nuiba' ? <Mountain /> : t.id === 'radar' ? <Route /> : <Footprints />}
          </span>
          <span className="stack">
            <strong>{t.title}</strong>
            <small>
              {distanceText(t.length, t.length)} · {t.description} · {t.feature.properties.difficulty}
            </small>
          </span>
          {selected.id === t.id && <Check size={17} />}
        </button>
      ))}
      <input
        ref={input}
        type="file"
        accept=".gpx,application/gpx+xml"
        hidden
        onChange={(e) => load(e.target.files?.[0])}
      />
      <button className="upload" onClick={() => input.current?.click()}>
        <Upload /> Tải lên tệp .gpx
      </button>
      <small className="muted">Tệp chỉ được xử lý trong trình duyệt của bạn.</small>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  )
}
function Controls() {
  const track = useTrack(),
    p = useProgress(),
    mode = usePref('mode'),
    playing = usePref('playing'),
    speed = usePref('speed')
  const now = atDistance(track, p * track.length)
  const unit = track.length < 100 ? 1 : 1000
  const distance = distanceText(now.dist, track.length)
  const total = distanceText(track.length, track.length)
  const scrubTo = (meters: number) => {
    set({ playing: false })
    seek(meters / track.length)
  }
  return (
    <div className="player">
      <div className="scrub">
        <button className="play" aria-label={playing ? 'Tạm dừng' : 'Phát hành trình'} onClick={togglePlay}>
          {playing ? <Pause fill="currentColor" /> : p === 1 ? <RotateCcw /> : <Play fill="currentColor" />}
        </button>
        <span className="distance">
          {distance.split(' ')[0]}
          <span className="compact-unit"> {unit === 1 ? 'm' : 'km'}</span>
          <small> / {total}</small>
        </span>
        <input
          aria-label={unit === 1 ? 'Tua theo mét' : 'Tua theo kilômét'}
          type="range"
          value={now.dist / unit}
          aria-valuetext={distance + ' / ' + total}
          min={0}
          max={track.length / unit}
          step="any"
          style={{ background: `linear-gradient(90deg,var(--lime) ${p * 100}%,#ffffff35 ${p * 100}%)` }}
          onChange={(e) => scrubTo(+e.target.value >= +e.target.max ? track.length : +e.target.value * unit)}
          onKeyDown={(e) => {
            const step = track.length < 10 ? 0.1 : 1
            const keys: Record<string, number> = {
              Home: 0,
              End: track.length,
              ArrowLeft: now.dist - step,
              ArrowRight: now.dist + step,
              ArrowDown: now.dist - step,
              ArrowUp: now.dist + step,
            }
            if (Object.hasOwn(keys, e.key)) {
              e.preventDefault()
              scrubTo(keys[e.key])
            }
          }}
        />
        <select
          title="Tốc độ phát"
          aria-label="Tốc độ phát"
          value={speed}
          onChange={(e) => set({ speed: +e.target.value })}
        >
          {[0.5, 1, 3, 10].map((n) => (
            <option key={n} value={n}>
              {String(n).replace('.', ',')}×
            </option>
          ))}
        </select>
        <select
          title="Chế độ máy quay"
          aria-label="Chế độ máy quay"
          value={mode}
          onChange={(e) => set({ mode: e.target.value as CameraMode, focused: null })}
        >
          <option value="orbit">Tự do</option>
          <option value="chase">Bám sát</option>
          <option value="cinema">Bay điện ảnh</option>
        </select>
      </div>
      <div className="player-foot">
        <div className="grades">
          {['Dưới 8%', '8–18%', 'Trên 18%'].map((v, k) => (
            <span key={v}>
              <i style={{ background: slopeColors[k] }} />
              {v}
            </span>
          ))}
        </div>
        <span>
          {meters(now.elevation)} m · Dốc {now.slope.toFixed(1).replace('.', ',')}%
        </span>
      </div>
    </div>
  )
}

export function TrailPanel() {
  const expanded = usePref('trail'),
    panel = usePref('panel'),
    track = useTrack()
  const open = () => set({ panel: panel === 'routes' ? null : 'routes' })
  const close = () => set({ trail: false, playing: false, mode: 'orbit', panel: null })
  return (
    <>
      {panel === 'routes' && <Picker />}
      {!expanded ? (
        <section className="glass trip-compact" aria-label="Tuyến đang chọn">
          <div className="trip-top">
            <button
              onClick={open}
              className="route-choice"
              aria-label="Chọn tuyến đường"
              aria-expanded={panel === 'routes'}
            >
              <Route size={16} /> Tuyến đường <ChevronDown size={14} />
            </button>
            <button
              className="chart-toggle"
              title="Xem biểu đồ độ cao"
              aria-label="Mở biểu đồ độ cao"
              onClick={() => set({ trail: true, panel: null })}
            >
              <ChartNoAxesCombined size={15} />
              <span>Độ cao</span>
              <ChevronUp size={13} />
            </button>
          </div>
          <div className="trip-body">
            <button className="trip-desc" onClick={() => set({ trail: true, panel: null })}>
              <div className="trip-title">
                <strong>{track.title}</strong>
              </div>
              <Summary track={track} />
            </button>
            <button
              className="play"
              aria-label="Phát hành trình"
              title="Phát hành trình"
              onClick={() => {
                set({ mode: 'cinema' })
                togglePlay()
              }}
            >
              <Play fill="currentColor" size={20} />
            </button>
          </div>
          <button
            className="mini"
            aria-label="Xem hành trình"
            onClick={() => set({ trail: true, panel: null })}
          >
            <MiniProfile track={track} />
          </button>
        </section>
      ) : (
        <section className="glass trip-expanded" aria-label="Hành trình">
          <div className="track-heading">
            <button
              className="route-choice"
              aria-label="Chọn tuyến đường"
              aria-expanded={panel === 'routes'}
              onClick={open}
            >
              <Route />
              <strong>{track.title}</strong>
              <ChevronDown size={15} />
            </button>
            <Summary track={track} />
            <button className="bare" aria-label="Thu gọn hành trình" onClick={close}>
              <ChevronDown />
            </button>
          </div>
          <div className="track-sub">
            {track.feature.properties.difficulty} · {track.description}
            {track.gaps > 0 ? ` · ${Math.round(track.gaps)} m nội suy` : ''}
            {track.walkStart > 0 ? ' · Chỉ tính thời gian đi bộ' : ''}
          </div>
          <ElevationProfile />
          <Controls />
        </section>
      )}
    </>
  )
}
