import { useMemo, useLayoutEffect, useRef, useEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { useWorld } from '../../data/world'
import { rig, usePref } from '../../state'
import { conditions } from './sky'
import { SkyDome } from './SkyDome'
import { CloudSea } from './CloudSea'
import { rng } from '../foliage/foliageScatter'

function Drizzle() {
  const { uniforms } = useWorld()
  const particles = useMemo(() => {
    const random = rng(3200)
    const geo = new THREE.BufferGeometry()
    const pts = Float32Array.from({ length: 3200 * 3 }, () => random())
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3))
    return geo
  }, [])
  useEffect(() => () => particles.dispose(), [particles])
  return (
    <points geometry={particles} frustumCulled={false} renderOrder={35}>
      <shaderMaterial
        transparent
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={`
      uniform float uTime;
      void main(){
        vec3 motion=vec3(1.3,-7.,-1.07)*uTime;
        vec3 p=cameraPosition+mod(position*145.-cameraPosition+motion,145.)-72.5;
        vec4 view=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp(196./(-view.z),1.,11.);
      }`}
        fragmentShader={`
      void main(){
        vec2 d=gl_PointCoord-.5;
        d.x+=d.y*.11;
        float a=max(0.,1.-length(d*vec2(12.,2.)));
        gl_FragColor=vec4(.75,.88,.98,a*.38);
        #include <colorspace_fragment>
      }`}
      />
    </points>
  )
}
function EveningLights({ night }: { night: number }) {
  const { byId, sampler } = useWorld()
  const scale = usePref('vertical')
  const lamps = useMemo(() => {
    const pts: number[] = []
    for (const p of [byId.radar, byId.gate]) {
      const y = (p.demElevation - sampler.meta.minElev) * scale
      for (let j = 0; j < 12; j++) {
        const t = (j / 12) * Math.PI * 2
        if (p.id === 'radar') pts.push(p.x + Math.cos(t) * 5, y + 10.93, p.z + Math.sin(t) * 5)
        else pts.push(p.x - 6 + j * 1.1, y + 6.9, p.z + 1.42)
      }
      if (p.id === 'radar') {
        pts.push(p.x, y + 20.7, p.z)
        for (let j = 0; j < 9; j++) pts.push(p.x - 23.2, y + 2.55, p.z - 3.6 + j * 1.65)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [byId, sampler, scale])
  useEffect(() => () => lamps.dispose(), [lamps])
  return (
    <points geometry={lamps} renderOrder={15}>
      <shaderMaterial
        uniforms={{ uNight: { value: night } }}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        vertexShader={`
       void main(){
         vec4 p=modelViewMatrix*vec4(position,1.);
         gl_Position=projectionMatrix*p;
         gl_PointSize=clamp(430./max(-p.z,1.),5.,34.);
       }`}
        fragmentShader={`
       uniform float uNight;
       void main(){
         float r=length(gl_PointCoord-.5);
         gl_FragColor=vec4(vec3(3.1,1.32,.28),exp(-r*10.)*uNight);
         #include <tonemapping_fragment>
         #include <colorspace_fragment>
       }`}
      />
    </points>
  )
}

export function AtmosphereController() {
  const gl = useThree((s) => s.gl)
  const time = usePref('time'),
    drizzle = usePref('drizzle'),
    quality = usePref('quality')
  const { uniforms: u } = useWorld()
  const light = useRef<THREE.DirectionalLight>(null)
  const sky = useMemo(() => conditions(time, drizzle), [time, drizzle])
  const target = useMemo(() => new THREE.Object3D(), [])
  const forward = useMemo(() => new THREE.Vector3(), [])
  useLayoutEffect(() => {
    u.uSunDir.value.copy(sky.sun)
    u.uSunColor.value.copy(sky.sunlight)
    u.uHorizon.value.copy(sky.horizon)
    u.uZenith.value.copy(sky.zenith)
    u.uFogColor.value.copy(sky.fog)
    u.uFogDensity.value = sky.density
    u.uFogHeightFalloff.value = sky.falloff
    u.uDay.value = sky.day
  }, [u, sky])
  useFrame(({ camera }) => {
    if (!light.current) return
    const sun = light.current
    const extent =
      rig.distance > 1800
        ? 8300
        : rig.distance > 500
          ? 1660
          : rig.distance > 155
            ? 600
            : rig.distance > 80
              ? 220
              : 94
    const sc = sun.shadow.camera
    const unit = (2 * extent) / sun.shadow.mapSize.x
    if (extent === 8300) target.position.set(-350, 420, 0)
    else {
      camera.getWorldDirection(forward)
      target.position.copy(camera.position).addScaledVector(forward, rig.distance)
      target.position
        .multiplyScalar(1 / unit)
        .round()
        .multiplyScalar(unit)
    }
    target.updateMatrixWorld()
    const reach = extent * 2.05 + 290
    sun.position.copy(target.position).addScaledVector(sky.sun, reach)
    sun.position.y = Math.max(sun.position.y, target.position.y + reach * 0.082)
    if (sc.right !== extent) {
      sc.left = -extent
      sc.right = extent
      sc.top = extent
      sc.bottom = -extent
      sc.near = 5
      sc.far = reach * 2.1
      sc.updateProjectionMatrix()
    }
    sun.shadow.bias = (-0.33 * unit) / (sc.far - sc.near)
    sun.shadow.normalBias = 0.012 + 0.73 * unit
    sun.shadow.radius = 1.42
    if (quality === 'low' && gl.toneMapping !== THREE.ACESFilmicToneMapping)
      gl.toneMapping = THREE.ACESFilmicToneMapping
  })
  return (
    <>
      <SkyDome />
      <primitive object={target} />
      <directionalLight
        key={quality}
        ref={light}
        target={target}
        intensity={sky.intensity}
        color={sky.sunlight}
        castShadow={quality !== 'low' && sky.day > 0.25}
        shadow-mapSize-width={quality === 'high' ? 4096 : 2048}
        shadow-mapSize-height={quality === 'high' ? 4096 : 2048}
      />
      <hemisphereLight args={[sky.ambient, sky.bounce, sky.hemi]} />
      {sky.day < 0.85 && <EveningLights night={1 - sky.day} />}
      <CloudSea />
      {drizzle && <Drizzle />}
      {quality !== 'low' && (
        <EffectComposer multisampling={quality === 'high' ? 4 : 2}>
          <Bloom
            luminanceThreshold={1.18}
            luminanceSmoothing={0.32}
            intensity={0.145}
            mipmapBlur
            levels={4}
            radius={0.48}
          />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  )
}
