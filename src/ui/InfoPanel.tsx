import {
  BookOpen,
  ChevronRight,
  Flag,
  Landmark,
  MapPin,
  Mountain,
  SlidersHorizontal,
  Trees,
  Waves,
  X,
} from 'lucide-react'
import { useWorld } from '../data/world'
import { rig, set, usePref } from '../state'
import type { PoiId, Quality } from '../data/types'
import { distanceText, km, meters } from '../scene/trails/track'
import { useTrack, seek } from '../scene/trails/playback'
import { useMemo } from 'react'

export const poiIcons = {
  radar: Landmark,
  nuiba: Mountain,
  nuiong: Mountain,
  gate: Flag,
  station: Trees,
  lake: Waves,
}
export const poiTitle = {
  nuiba: 'Núi Bà',
  nuiong: 'Núi Ông',
  radar: 'Đồi Radar',
  lake: 'Hồ Đan Kia',
  gate: 'Cổng Langbiang',
  station: 'Trạm kiểm soát',
}
function Locations() {
  const { byId } = useWorld()
  const tr = useTrack()
  const { baseSource, enu, distances, times, elevations, simulatedReturnFromM } = tr.feature.properties
  const station = useMemo(() => {
    let best = Infinity,
      at = 0
    for (let i = 0; i < enu.length; i++) {
      const d = Math.hypot(enu[i][0] - byId.station.x, enu[i][2] - byId.station.z)
      if (d < best) {
        best = d
        at = distances[i]
      }
    }
    return at / tr.length
  }, [byId, enu, distances, tr])
  const local = baseSource === 'gpx'
  const stamps = times?.filter((s): s is string => s !== null) ?? []
  const minutes = stamps.length > 1 ? (Date.parse(stamps.at(-1)!) - Date.parse(stamps[0])) / 60000 : 0
  const count = elevations?.filter((v) => v !== null).length ?? 0
  const list: PoiId[] = ['nuiba', 'nuiong', 'radar', 'lake', 'gate', 'station']
  return (
    <section className="locations">
      <h3>
        <MapPin />
        Điểm đến
      </h3>
      {list.map((id) => {
        const p = byId[id],
          Icon = poiIcons[id]
        return (
          <button
            className="location"
            key={id}
            title={p.description}
            onClick={() => {
              set({ panel: null, trail: false })
              rig.focus(id)
            }}
          >
            <Icon />
            <span>{id === 'station' ? 'Trạm kiểm soát (ước tính)' : p.name}</span>
            <small>{meters(p.elevation)} m</small>
            <ChevronRight />
          </button>
        )
      })}
      <h3>
        <Flag />
        Các chặng · {tr.title}
      </h3>
      <div className="stops">
        {(local
          ? [0, 0.25, 0.5, 0.75, 1]
          : tr.id === 'jeep'
            ? [0, tr.walkStart / tr.length, 0.84, 1]
            : tr.id === 'nuiba'
              ? [0, station, 0.319, 0.413, 0.5, 1]
              : [0, station, 1]
        ).map((f, i) => {
          const name = local
            ? !i
              ? 'Điểm đầu'
              : f === 1
                ? 'Điểm cuối'
                : 'Chặng ' + i
            : tr.id === 'nuiba'
              ? [
                  'Cổng khu du lịch',
                  'Trạm kiểm soát',
                  'Rừng thông',
                  'Rừng già và dốc cuối',
                  'Đỉnh Núi Bà',
                  'Trở về cổng',
                ][i]
              : tr.id === 'radar'
                ? ['Cổng khu du lịch', 'Ngã rẽ', 'Đồi Radar'][i]
                : ['Lên xe tại cổng', 'Bắt đầu đi bộ', 'Qua rừng già', 'Đỉnh Núi Bà'][i]
          return (
            <button
              key={i}
              onClick={() => {
                set({ trail: true, playing: false, mode: 'cinema', panel: null, focused: null })
                seek(f)
              }}
            >
              <small>{distanceText(tr.length * f, tr.length)}</small>
              {name}
              <ChevronRight />
            </button>
          )
        })}
      </div>
      {local && (
        <p className="muted">
          GPX có {meters(simulatedReturnFromM === undefined ? enu.length : (enu.length + 1) / 2)} điểm.{' '}
          {simulatedReturnFromM !== undefined && (
            <>Từ km {km(simulatedReturnFromM)}, lượt về được mô phỏng theo đường lên. </>
          )}
          {count > 0 && <> Có {meters(count)} điểm ghi cao độ.</>}
          {minutes > 0 && (
            <> Thời gian ghi nhận từ điểm đầu đến điểm cuối có mốc giờ là {meters(minutes)} phút.</>
          )}{' '}
          Biểu đồ dùng cao độ từ mô hình địa hình.
        </p>
      )}
    </section>
  )
}

function Story() {
  const { credits } = useWorld()
  return (
    <article className="prose">
      <h3>
        <BookOpen />
        Về Langbiang
      </h3>
      <p>
        Từ ngày 01/07/2025, khu du lịch thuộc phường Lang Biang – Đà Lạt, tỉnh Lâm Đồng, theo{' '}
        <a href="https://vanban.chinhphu.vn/?docid=213977&pageid=27160" target="_blank" rel="noreferrer">
          Nghị quyết 1671/NQ-UBTVQH15
        </a>
        .
      </p>
      <p>
        Ba mốc thường được nhắc đến là Núi Bà (2.167 m), Núi Ông (2.124 m) và Đồi Radar (1.929 m). Năm 2015,{' '}
        <a href="https://www.unesco.org/en/mab/langbiang" target="_blank" rel="noreferrer">
          UNESCO
        </a>{' '}
        công nhận khu dự trữ sinh quyển thế giới Langbiang rộng 275.439 ha.
      </p>
      <p>
        Theo một dị bản của người K’Ho, K’Lang và H’Biang yêu nhau nhưng hai bộ tộc ngăn cản. Sau khi họ mất,
        nơi an táng đôi trai gái hóa thành hai đỉnh núi đứng cạnh nhau.
      </p>
      <p>
        Khí hậu cao nguyên mát mẻ, thường khoảng 15–25 °C. Mùa khô ở Đà Lạt thường từ tháng 11 đến tháng 3.
        Nhiệt độ trên đỉnh có thể thấp hơn. Giờ mở cửa, giá vé và quyền tiếp cận các lối mòn có thể thay đổi.
        Hãy kiểm tra với ban quản lý trước khi đi.
      </p>
      <h3>Đọc mô hình</h3>
      <p>
        Giữ chuột trái để xoay, chuột phải để dịch chuyển, cuộn để thu phóng. Trên điện thoại, kéo một ngón để
        xoay và dùng hai ngón để dịch chuyển hoặc thu phóng.
      </p>
      <p>
        Cao độ trên biểu đồ lấy từ địa hình vệ tinh nên có thể khác biển mốc. Naismith ước tính 1 giờ cho 5 km
        đi bộ và thêm 1 giờ cho mỗi 600 m leo lên, chưa tính lúc nghỉ. Ở tốc độ phát 1×, dấu chỉ đường đi được
        58 m mỗi giây.
      </p>
      <p>
        Vị trí công trình và cây chỉ có tính minh họa. Một số đoạn đường được nội suy. Không dùng mô hình để
        dẫn đường ngoài thực địa.
      </p>
      <details>
        <summary>Nguồn dữ liệu và giấy phép</summary>
        {credits
          .split('\n')
          .filter((line) => line.startsWith('- '))
          .map((line, i) => (
            <p key={i}>
              {line
                .slice(2)
                .split(/(\[[^\]]+\]\(https?:\/\/[^)]+\))/g)
                .map((s, k) => {
                  const link = s.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
                  return link ? (
                    <a key={k} href={link[2]} rel="noreferrer" target="_blank">
                      {link[1]}
                    </a>
                  ) : (
                    s
                  )
                })}
            </p>
          ))}
      </details>
    </article>
  )
}
export function InfoPanel() {
  return (
    <aside className="glass drawer" aria-label="Thông tin Langbiang">
      <header>
        <h2>Khám phá Langbiang</h2>
        <button className="bare" aria-label="Đóng thông tin" onClick={() => set({ panel: null })}>
          <X />
        </button>
      </header>
      <div className="scroll-body">
        <Locations />
        <Story />
      </div>
    </aside>
  )
}

export function Settings() {
  const quality = usePref('quality'),
    vertical = usePref('vertical'),
    labels = usePref('labels')
  return (
    <section className="glass popover" aria-label="Cài đặt bản đồ">
      <header>
        <h2>
          <SlidersHorizontal />
          Bản đồ 3D
        </h2>
        <button className="bare" aria-label="Đóng cài đặt" onClick={() => set({ panel: null })}>
          <X />
        </button>
      </header>
      <label className="row">
        Nhãn địa danh
        <button
          role="switch"
          aria-checked={labels}
          aria-label="Nhãn địa danh"
          className="switch"
          onClick={() => set({ labels: !labels })}
        >
          <i />
        </button>
      </label>
      <label className="slider">
        Tỉ lệ độ cao <b>{vertical.toFixed(1).replace('.', ',')}×</b>
        <input
          type="range"
          aria-label="Tỉ lệ độ cao"
          min={1}
          max={1.8}
          step={0.1}
          value={vertical}
          onChange={(e) => set({ vertical: +e.target.value })}
        />
      </label>
      <label className="row">Chất lượng hình ảnh</label>
      <div className="segmented">
        {(['low', 'medium', 'high'] as Quality[]).map((q, i) => (
          <button key={q} aria-pressed={q === quality} onClick={() => set({ quality: q })}>
            {['Thấp', 'Trung bình', 'Cao'][i]}
          </button>
        ))}
      </div>
      <p className="muted">
        {{ low: '8.000 cây, tắt hậu kỳ', medium: '20.000 cây', high: '45.000 cây' }[quality]}. Tỉ lệ độ cao
        chỉ thay đổi cách hiển thị.
      </p>
      <button
        className="text-action"
        onClick={() => {
          set({ vertical: 1, labels: true, quality: 'medium' })
          rig.home()
        }}
      >
        Khôi phục mặc định
      </button>
    </section>
  )
}
