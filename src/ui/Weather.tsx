import { Sunrise, Sun, Sunset, CloudSun, MoonStar, ChevronDown, X, Cloudy } from 'lucide-react'
import { set, usePref } from '../state'
import { changeTime, PRESETS, timeString } from '../scene/atmosphere/sky'
import { meters } from '../scene/trails/track'

const icons = [Sunrise, CloudSun, Sun, Sunset, MoonStar]
export function Weather() {
  const time = usePref('time'),
    cloud = usePref('cloud'),
    ceiling = usePref('ceiling')
  const drizzle = usePref('drizzle'),
    panel = usePref('panel')
  const i = time < 6.1 ? 0 : time < 9.5 ? 1 : time < 16 ? 2 : time < 18.75 ? 3 : 4
  const Icon = icons[i]
  const current = PRESETS.find((p) => Math.abs(p.time - time) < 0.001)
  return (
    <>
      <button
        className="weather-toggle glass"
        aria-label="Thời gian và mây"
        aria-expanded={panel === 'sky'}
        onClick={() => set({ panel: panel === 'sky' ? null : 'sky' })}
      >
        <Icon />
        <strong>{timeString(time)}</strong>
        <span>{current?.name ?? 'Tùy chỉnh'}</span>
        <ChevronDown />
      </button>
      {panel === 'sky' && (
        <section className="glass popover weather" aria-label="Mô phỏng thời tiết">
          <header>
            <h2>
              <Cloudy />
              Thời gian và mây
            </h2>
            <button className="bare" onClick={() => set({ panel: null })} aria-label="Đóng thời tiết">
              <X />
            </button>
          </header>
          <div className="presets">
            {PRESETS.map((p, j) => {
              const Symbol = icons[j]
              return (
                <button key={p.time} onClick={() => changeTime(p.time)} aria-pressed={p.time === time}>
                  <Symbol />
                  {p.name}
                  <small>{timeString(p.time)}</small>
                </button>
              )
            })}
          </div>
          <label className="slider">
            Giờ mô phỏng<b>{timeString(time)}</b>
            <input
              type="range"
              min={300}
              max={1380}
              step={1}
              value={Math.round(time * 60)}
              aria-label="Giờ mô phỏng"
              aria-valuetext={timeString(time)}
              onChange={(e) => changeTime(+e.target.value / 60, false)}
            />
            <span className="time-limits">
              <span>05:00</span>
              <span>23:00</span>
            </span>
          </label>
          <label className="slider">
            Mật độ mây<b>{Math.round(cloud * 100)}%</b>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(cloud * 100)}
              aria-label="Mật độ mây"
              onChange={(e) => set({ cloud: +e.target.value / 100 })}
            />
          </label>
          <label className="slider">
            Độ cao trần mây<b>{meters(ceiling)} m</b>
            <input
              type="range"
              min={1550}
              max={1950}
              step={5}
              value={ceiling}
              aria-label="Độ cao trần mây"
              onChange={(e) => set({ ceiling: +e.target.value })}
            />
          </label>
          <label className="row">
            Mưa phùn
            <button
              aria-label="Mưa phùn"
              className="switch"
              role="switch"
              aria-checked={drizzle}
              onClick={() => set({ drizzle: !drizzle })}
            >
              <i />
            </button>
          </label>
        </section>
      )}
    </>
  )
}
