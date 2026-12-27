import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useWorld } from '../../data/world'
import { usePref } from '../../state'
import { rng } from '../foliage/foliageScatter'
import { airGLSL, geoGLSL } from './common'

const weatherNoise = /* glsl */ `
  uniform sampler2D uVapor;
  uniform float uSlice,uDensity,uCeiling,uLayers;
  float puff(vec2 p){
    vec2 a=floor(p),f=fract(p);
    return texture2D(uVapor,(a+f*f*(3.-2.*f)+.5)/256.).r;
  }
  float body(vec2 p){
    mat2 m=mat2(1.61,1.31,-1.31,1.61);
    float f=.52*puff(p);
    p=m*p+91.2; f+=.254*puff(p);
    p=m*p-57.3; f+=.136*puff(p);
    p=m*p+82.1; f+=.062*puff(p);
    return f+.028*puff(m*p);
  }
`
const vertex = /* glsl */ `
  ${geoGLSL}
  ${weatherNoise}
  varying vec3 vCloud;
  varying float vHeight;
  void main(){
    vec2 p=position.xz;
    // A stack follows the same rising and falling billows. It never exceeds
    // the selected cloud top, including at 1.8x vertical exaggeration.
    vec2 flow=(p-vec2(3.9,-1.7)*uTime)*.0017;
    float bulge=puff(flow)*.64+puff(flow*2.19)*.36;
    vHeight=uCeiling-200.+uSlice*(125.+bulge*75.);
    vCloud=vec3(p.x,(vHeight-uMinElev)*uVerticalExaggeration,p.y);
    gl_Position=projectionMatrix*viewMatrix*vec4(vCloud,1.);
  }
`
const fragment = /* glsl */ `
  uniform sampler2D uOuter;
  ${geoGLSL}
  ${airGLSL}
  ${weatherNoise}
  varying vec3 vCloud;
  varying float vHeight;
  void main(){
    vec2 uv=enuUv(vCloud.xz);
    float outside=max(max(-uv.x,uv.x-1.),max(-uv.y,uv.y-1.));
    float apron=smoothstep(.0,.025,outside);
    float terrainY=terrainMeters(uv);
    if(outside>0.){
      vec2 q=(uv-.5)*2.;
      float radius=max(abs(q.x),abs(q.y));
      vec2 s=q/radius;
      float t=abs(s.x)>abs(s.y)?(s.x>0.?3.+s.y:7.-s.y):(s.y>0.?5.-s.x:1.+s.x);
      vec2 at=vec2(t/8.+.5/1024.,(log(radius)/log(4.75)*77.+.5)/78.);
      terrainY=mix(terrainY,texture2D(uOuter,at).r*2700.,apron);
    }
    float cloudY=vHeight;
    float softIntersection=smoothstep(0.,92.,cloudY-terrainY);
    if(softIntersection<.001)discard;
    vec3 view=vCloud-cameraPosition;
    float range=length(view);
    view/=max(.1,range);
    vec2 flow=(vCloud.xz-vec2(3.9,-1.7)*uTime)*.00185;
    vec2 drift=vec2(.53,-.31)*uSlice;
    vec2 warp=vec2(puff(flow*.59),puff(flow*.59+64.))-.5;
    vec2 p=flow+warp*.74+drift;
    float macro=body(p);
    float top=smoothstep(.54,1.,uSlice);
    float wisp=body(p*4.26+uSlice*.59+vec2(.009*uTime,0.));
    float cover=.66*macro+.34*wisp;
    float threshold=.74-.485*uDensity+.19*top+.075*(1.-smoothstep(.06,.42,uSlice));
    float opacity=smoothstep(threshold-.14,threshold+.12,cover);
    float grazing=1./max(.19,abs(view.y));
    float optical=opacity*(.23+2.5*uDensity)*min(grazing,2.8)/uLayers;
    float alpha=(1.-exp(-optical))*softIntersection*smoothstep(5.,100.,range);
    alpha*=1.-smoothstep(11200.,20100.,length(vCloud.xz));
    if(alpha<.0015)discard;
    float forward=pow(max(dot(view,uSunDir),0.),6.);
    float neighbor=body(p+uSunDir.xz*.20);
    float shade=clamp(.39+(macro-neighbor)*3.65+.27*uSlice+(wisp-.5)*.82,.045,1.);
    float curl=(1.-opacity)*.57+smoothstep(.55,.81,wisp)*.35;
    vec3 shadow=mix(uFogColor*.34,vec3(.132,.187,.296),uDay*.41);
    vec3 lit=mix(uHorizon*.56,vec3(1.12,1.06,1.0)*uSunColor*1.41,uDay);
    vec3 cloud=mix(shadow,lit,shade*(.40+.56*uSlice));
    cloud+=uSunColor*(.24*forward+curl*(.16+1.1*forward))*uDay;
    cloud*=.63+.32*uSlice+.32*wisp;
    gl_FragColor=vec4(haze(cloud,vCloud),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function CloudSea() {
  const world = useWorld()
  const density = usePref('cloud'),
    ceiling = usePref('ceiling'),
    quality = usePref('quality')
  const count = quality === 'low' ? 3 : quality === 'medium' ? 6 : 10
  // The outer mesh is parameterised by perimeter and ring, not geographic rows.
  const outer = useMemo(() => {
    const { segments, rings } = world.meta.horizon
    const view = new DataView(world.far)
    const bytes = Uint8Array.from({ length: segments * rings }, (_, i) =>
      Math.round((view.getFloat32(i * 16 + 4, true) / 2700) * 255),
    )
    const texture = new THREE.DataTexture(bytes, segments, rings, THREE.RedFormat)
    texture.minFilter = texture.magFilter = THREE.LinearFilter
    texture.wrapS = THREE.RepeatWrapping
    texture.needsUpdate = true
    return texture
  }, [world])
  const vapor = useMemo(() => {
    const random = rng(731)
    const texture = new THREE.DataTexture(
      Uint8Array.from({ length: 256 * 256 }, () => Math.floor(random() * 256)),
      256,
      256,
      THREE.RedFormat,
    )
    texture.minFilter = texture.magFilter = THREE.LinearFilter
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.needsUpdate = true
    return texture
  }, [])
  const layers = useMemo(() => {
    const seg = quality === 'low' ? 80 : quality === 'medium' ? 136 : 180
    const geo = new THREE.PlaneGeometry(41000, 41000, seg, seg).rotateX(-Math.PI / 2)
    // Spend cloud vertices over the surveyed region, with wider cells beyond.
    const pos = geo.getAttribute('position')
    const warp = (x: number) => x * (0.57 + (0.43 * Math.abs(x)) / 20500)
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, warp(pos.getX(i)), 0, warp(pos.getZ(i)))
    const items = Array.from({ length: count }, (_, i) => {
      const slice = (i + 0.5) / count
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...world.uniforms,
          uVapor: { value: vapor },
          uOuter: { value: outer },
          uSlice: { value: slice },
          uLayers: { value: count },
          uDensity: { value: 0 },
          uCeiling: { value: 0 },
        },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        forceSinglePass: true,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false
      return { mesh, mat, slice }
    })
    return { geo, items }
  }, [count, world, quality, vapor, outer])
  useEffect(
    () => () => {
      layers.geo.dispose()
      layers.items.forEach((s) => s.mat.dispose())
    },
    [layers],
  )
  useEffect(() => () => vapor.dispose(), [vapor])
  useEffect(() => () => outer.dispose(), [outer])
  useFrame(({ camera }) => {
    const h = camera.position.y / world.sampler.vertical + world.meta.minElev
    for (const layer of layers.items) {
      layer.mat.uniforms.uDensity.value = density
      layer.mat.uniforms.uCeiling.value = ceiling
      layer.mesh.renderOrder = 30 - Math.min(12, Math.abs(h - (ceiling - 191 + layer.slice * 166)) * 0.003)
    }
  })
  return density > 0 ? (
    <group dispose={null}>
      {layers.items.map(({ mesh }) => (
        <primitive object={mesh} key={mesh.uuid} />
      ))}
    </group>
  ) : null
}
