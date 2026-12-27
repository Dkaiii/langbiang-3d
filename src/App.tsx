import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { loadWorld, WorldContext, type World } from './data/world'
import { DataError } from './data/load'
import { Scene } from './scene/Scene'
import { Hud } from './ui/Hud'
import { Weather } from './ui/Weather'
import { set } from './state'
import './style.css'
import './ui/ui.css'

class Recovery extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  render() {
    return this.state.broken ? (
      <div className="loading">
        Không thể dựng cảnh 3D. Hãy kiểm tra WebGL 2.
        <button onClick={() => location.reload()}>Tải lại</button>
      </div>
    ) : (
      this.props.children
    )
  }
}

function MapView() {
  const container = useRef<HTMLElement>(null)
  const [lost, setLost] = useState(false)
  useEffect(() => {
    const map = container.current!
    function pause(e: Event) {
      e.preventDefault()
      set({ playing: false })
      setLost(true)
    }
    const restore = () => setLost(false)
    map.addEventListener('webglcontextlost', pause, true)
    map.addEventListener('webglcontextrestored', restore, true)
    return () => {
      map.removeEventListener('webglcontextlost', pause, true)
      map.removeEventListener('webglcontextrestored', restore, true)
    }
  }, [])
  return (
    <main className="map" ref={container}>
      <Scene />
      <Hud sky={<Weather />} />
      {lost && (
        <div className="loading interrupted" role="alert">
          <span>Đang khôi phục hiển thị 3D. Nếu bản đồ chưa hiện lại, hãy tải lại trang.</span>
          <button onClick={() => location.reload()}>Tải lại</button>
        </div>
      )}
    </main>
  )
}

export function App() {
  const [world, setWorld] = useState<World>()
  const [error, setError] = useState('')
  useEffect(() => {
    let disposed = false,
      value: World | undefined
    const controller = new AbortController()
    loadWorld(controller.signal)
      .then((data) => {
        if (disposed) {
          data.dispose()
          return
        }
        value = data
        setWorld(data)
      })
      .catch((e) => {
        if (!disposed) {
          console.error(e)
          setError(e instanceof DataError ? e.message : 'Không thể đọc dữ liệu địa hình Langbiang.')
        }
      })
    return () => {
      disposed = true
      controller.abort()
      value?.dispose()
    }
  }, [])
  if (!world)
    return (
      <div className="loading">
        <img src="./langbiang.svg" alt="" />
        <span role={error ? 'alert' : 'status'}>{error || 'Đang tải địa hình Langbiang…'}</span>
        {error && <button onClick={() => location.reload()}>Thử lại</button>}
      </div>
    )
  return (
    <Recovery>
      <WorldContext.Provider value={world}>
        <MapView />
      </WorldContext.Provider>
    </Recovery>
  )
}
