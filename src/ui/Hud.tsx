import { useEffect, useState, type ReactNode } from 'react'
import {
  Info,
  Minus,
  Plus,
  Maximize,
  Minimize,
  LocateFixed,
  SlidersHorizontal,
  ChevronLeft,
  MapPin,
} from 'lucide-react'
import { useWorld } from '../data/world'
import { read, rig, set, usePref } from '../state'
import { InfoPanel, Settings } from './InfoPanel'
import { LocationLabels } from './Labels'
import { TrailPanel } from './TrailPanel'
import { meters } from '../scene/trails/track'

function Compass() {
  return (
    <button
      className="compass glass"
      aria-label="Xoay về hướng bắc"
      title="Xoay về hướng bắc"
      onClick={() => rig.north()}
    >
      <svg viewBox="-32 -32 64 64" id="needle">
        {Array.from({ length: 36 }, (_, i) => (
          <path
            key={i}
            d={i % 9 ? 'M0 -29v2' : 'M0 -29v4'}
            transform={`rotate(${10 * i})`}
            fill="none"
            stroke="currentColor"
            opacity={i % 9 ? 0.4 : 1}
            strokeWidth={i % 9 ? 1 : 1.45}
          />
        ))}
        <text y="-16" textAnchor="middle" fontSize="9" fontWeight={700} fill="currentColor">
          B
        </text>
        <path d="M0 -13 6 4 0 2-6 4Z" fill="#f77961" />
        <path d="M0 20 6 4 0 2-6 4Z" fill="#f0f4ef" />
      </svg>
    </button>
  )
}

function FocusCard() {
  const id = usePref('focused')
  const { byId } = useWorld()
  if (!id) return null
  const p = byId[id]
  return (
    <section className="glass focus-card">
      <button onClick={() => rig.home()} className="route-choice">
        <ChevronLeft size={16} />
        Toàn cảnh
      </button>
      <h2>{p.name}</h2>
      <div className="metrics">
        <MapPin />
        {meters(p.elevation)} m · {p.lat.toFixed(4)}°B, {p.lon.toFixed(4)}°Đ
      </div>
      <p>{p.description}</p>
    </section>
  )
}
function MapControls() {
  const [full, update] = useState(!!document.fullscreenElement)
  const [unavailable, limit] = useState(false)
  useEffect(() => {
    const change = () => update(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      limit(true)
    }
  }
  return (
    <div className="tools">
      <Compass />
      <div className="tool-stack glass">
        <button aria-label="Phóng to" title="Phóng to" onClick={() => rig.zoom(0.65)}>
          <Plus />
        </button>
        <button aria-label="Thu nhỏ" title="Thu nhỏ" onClick={() => rig.zoom(1.48)}>
          <Minus />
        </button>
      </div>
      <button
        className="round glass"
        aria-label="Trở về toàn cảnh"
        title="Trở về toàn cảnh"
        onClick={() => rig.home()}
      >
        <LocateFixed />
      </button>
      {!unavailable && document.fullscreenEnabled && (
        <button
          className="round glass"
          aria-label={full ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          title={full ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          onClick={fullscreen}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      )}
    </div>
  )
}
export function Hud({ sky }: { sky?: ReactNode }) {
  const { credits } = useWorld()
  const panel = usePref('panel'),
    clean = usePref('clean'),
    focused = usePref('focused')
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (read().panel) set({ panel: null })
        else if (read().focused) rig.home()
        else if (read().trail) set({ trail: false, playing: false, mode: 'orbit' })
      }
    }
    function dismiss(e: PointerEvent) {
      if (e.target instanceof HTMLCanvasElement && read().panel) set({ panel: null })
    }
    window.addEventListener('keydown', key)
    document.addEventListener('pointerdown', dismiss)
    return () => {
      window.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [])
  if (clean) return null
  const toggleInfo = () => set({ panel: panel === 'info' ? null : 'info' })
  return (
    <div className="hud">
      <div className="shade" />
      <LocationLabels />
      <header className="masthead">
        <button className="brand" onClick={() => rig.home()} title="Langbiang · Trở về toàn cảnh">
          <svg viewBox="0 0 56 50" role="img" aria-label="Biểu tượng núi Langbiang">
            <g
              fill="none"
              stroke="currentColor"
              strokeLinejoin="round"
              strokeWidth="3.15"
              strokeLinecap="round"
            >
              <path d="M2 41 21 8 29 22 36 10 54 41H2Z" />
              <path d="m10 41 11-19 11 19m0 0 5-9 5 9M24 27l5-5 7 11" />
            </g>
          </svg>
          <span>
            <span className="wordmark">
              Langbiang <b>3D</b>
            </span>
            <small>Đà Lạt, Lâm Đồng</small>
          </span>
        </button>
        <div className="mast-actions">
          {sky}
          <button
            className="round glass"
            title="Cài đặt bản đồ"
            aria-label="Cài đặt bản đồ"
            aria-expanded={panel === 'settings'}
            onClick={() => set({ panel: panel === 'settings' ? null : 'settings' })}
          >
            <SlidersHorizontal />
          </button>
          <button
            className="round glass"
            title="Thông tin và địa điểm"
            aria-label="Thông tin và địa điểm"
            aria-expanded={panel === 'info'}
            onClick={toggleInfo}
          >
            <Info />
          </button>
        </div>
      </header>
      <MapControls />
      {focused ? <FocusCard /> : <TrailPanel />}
      <footer>
        <button title="Xem nguồn và giấy phép" onClick={toggleInfo}>
          {credits.split('\n')[0]}
        </button>
      </footer>
      {panel === 'info' && <InfoPanel />}
      {panel === 'settings' && <Settings />}
    </div>
  )
}
