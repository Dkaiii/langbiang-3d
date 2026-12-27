import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useWorld, type World } from '../../data/world'
import { read, set, usePref } from '../../state'
import { slopeColors, slopeIndex, type Track } from './track'
import { progress, seek, useTrack } from './playback'

function buildRibbon(track: Track, world: World, active: boolean, scale: number) {
  const points = track.samples
  // Only one copy is needed where the return journey retraces the outward leg.
  const length =
    track.id === 'nuiba' &&
    (track.feature.properties.baseSource === 'osm' ||
      track.feature.properties.simulatedReturnFromM !== undefined)
      ? Math.ceil((points.length + 1) / 2)
      : points.length
  const positions: number[] = [],
    directions: number[] = [],
    attrs: number[] = [],
    colors: number[] = [],
    idx: number[] = []
  const color = new THREE.Color()
  const terrain = world.sampler
  for (let i = 0; i < length; i++) {
    const p = points[i],
      a = points[Math.max(0, i - 1)],
      b = points[Math.min(length - 1, i + 1)]
    const y = (Math.max(p.elevation, terrain.meshElevation(p.x, p.z)) - world.meta.minElev) * scale + 0.6
    color.set(active ? slopeColors[slopeIndex(p.slope)] : '#ecefdc')
    for (const side of [-1, 1]) {
      positions.push(p.x, y, p.z)
      directions.push(b.x - a.x, (b.elevation - a.elevation) * scale, b.z - a.z)
      attrs.push(side, p.dist)
      colors.push(color.r, color.g, color.b)
    }
    if (i < length - 1) {
      const k = i * 2
      idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('tangent3', new THREE.Float32BufferAttribute(directions, 3))
  geo.setAttribute('sideDistance', new THREE.Float32BufferAttribute(attrs, 2))
  geo.setAttribute('trailColor', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(idx)
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uActive: { value: active ? 1 : 0 },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uWidth: { value: track.id === 'radar' ? 1.4 : 0.48 },
      uExpanded: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: active ? -5 : -2,
    polygonOffsetUnits: active ? -6 : -2,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      attribute vec3 tangent3,trailColor;
      attribute vec2 sideDistance;
      uniform vec2 uResolution;
      uniform float uWidth,uActive;
      varying vec3 vTint;
      varying vec2 vPath;
      varying float vRange;
      void main() {
        vec4 cp=projectionMatrix*modelViewMatrix*vec4(position,1.);
        vec4 dp=projectionMatrix*modelViewMatrix*vec4(tangent3,0.);
        vec2 dir=(dp.xy*cp.w-cp.xy*dp.w)*uResolution;
        dir/=max(.00001,length(dir));
        float px=max(mix(1.58,3.15,uActive),min(13.,uWidth*uResolution.y/max(1.,cp.w)));
        if(uActive<.5)px=min(px,3.15);
        cp.xy+=vec2(-dir.y,dir.x)*(px*2./uResolution)*sideDistance.x*cp.w;
        // A few projected pixels of depth tolerance over steep or forested terrain.
        cp.z-=4.*clamp((cp.w-25.)*.006,0.,42.)/max(2.,cp.w);
        gl_Position=cp;
        vRange=cp.w;
        vTint=trailColor;
        vPath=sideDistance;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying vec2 vPath;
      varying float vRange;
      uniform float uActive, uExpanded;
      void main(){
        float halfWidth=abs(vPath.x);
        float dashes=fract(vPath.y/max(9.,max(0.,vRange)*.022));
        if(uActive<.5 && dashes>.55)discard;
        float line=1.-smoothstep(.57,.78,halfWidth);
        float edge=1.-smoothstep(.81,.99,halfWidth);
        vec3 tint=mix(vec3(.021,.032,.023),vTint,line);
        float alpha=mix(.48,1.,uActive)*edge;
        alpha*=mix(.84,1.,uExpanded);
        alpha*=mix(.45,1.,smoothstep(12.,66.,vRange));
        gl_FragColor=vec4(tint,alpha);
        #include <colorspace_fragment>
      }`,
  })
  return { geo, mat }
}

function Ribbon({ track, active }: { track: Track; active: boolean }) {
  const world = useWorld()
  const scale = usePref('vertical')
  const { geo, mat } = useMemo(() => buildRibbon(track, world, active, scale), [track, world, active, scale])
  useEffect(
    () => () => {
      geo.dispose()
      mat.dispose()
    },
    [geo, mat],
  )
  useFrame(({ size }) => {
    mat.uniforms.uResolution.value.set(size.width, size.height)
    mat.uniforms.uExpanded.value = read().trail ? 1 : 0
  })
  return <mesh geometry={geo} material={mat} dispose={null} renderOrder={active ? 14 : 12} />
}

/** Picking the nearest projected sample keeps the profile in sync even where a
 * screen-width ribbon has zero area in the original unexpanded geometry. */
function TrackPicking() {
  const { gl, camera } = useThree(),
    world = useWorld(),
    track = useTrack()
  useEffect(() => {
    const element = gl.domElement,
      point = new THREE.Vector3()
    let downX = 0,
      downY = 0
    function start(e: PointerEvent) {
      downX = e.clientX
      downY = e.clientY
    }
    function end(e: PointerEvent) {
      if (read().clean || Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return
      const rect = element.getBoundingClientRect()
      const x = e.clientX - rect.left,
        y = e.clientY - rect.top
      let best = 15 ** 2,
        pos = -1
      const m = world.meta
      for (const p of track.samples) {
        point.set(p.x, (p.elevation - m.minElev) * read().vertical + 0.6, p.z).project(camera)
        if (point.z < -1 || point.z > 1) continue
        const d = (((point.x + 1) * rect.width) / 2 - x) ** 2 + (((1 - point.y) * rect.height) / 2 - y) ** 2
        const f = p.dist / track.length
        if (
          d < best - 0.2 ||
          (pos >= 0 && Math.abs(d - best) < 0.2 && Math.abs(progress() - f) < Math.abs(progress() - pos))
        ) {
          best = d
          pos = f
        }
      }
      if (pos >= 0) {
        set({ trail: true, playing: false, focused: null, panel: null })
        seek(pos)
      }
    }
    element.addEventListener('pointerdown', start)
    element.addEventListener('pointerup', end)
    return () => {
      element.removeEventListener('pointerdown', start)
      element.removeEventListener('pointerup', end)
    }
  }, [gl, camera, world, track])
  return null
}

export function TrailLayer() {
  const { tracks } = useWorld(),
    active = usePref('route')
  usePref('upload')
  if (usePref('clean')) return null
  return (
    <>
      {Array.from(tracks.values()).map((track) => (
        <Ribbon key={track.id} track={track} active={track.id === active} />
      ))}
      <TrackPicking />
    </>
  )
}
