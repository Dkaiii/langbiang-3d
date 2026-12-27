import { BackSide } from 'three'
import { useWorld } from '../../data/world'
import { airGLSL, detailNoise } from './common'

const vertex = /* glsl */ `
  varying vec3 vRay;
  void main(){
    vRay=position;
    vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
    gl_Position=clip.xyww;
  }
`

const fragment = /* glsl */ `
  varying vec3 vRay;
  uniform float uVerticalExaggeration,uTime;
  ${airGLSL}
  ${detailNoise}
  float stars(vec3 d,float frequency) {
    vec2 pos=d.xz/(1.+abs(d.y))*frequency;
    vec2 id=floor(pos);
    float lit=hash21(id+42.);
    vec2 star=vec2(hash21(id+138.),hash21(id+561.))*.78+.11;
    float radius=(.035+.055*hash21(id-13.));
    float r=length(fract(pos)-star);
    return step(.984,lit)*(1.-smoothstep(radius*.19,radius+fwidth(pos.x)*.53,r))*
      (.65+.35*sin(uTime*(.43+lit)+hash21(id)*126.));
  }
  void main(){
    vec3 d=normalize(vRay);
    vec3 rgb=skyLight(d);
    float mu=clamp(dot(d,uSunDir),-1.,1.);
    float above=smoothstep(-.015,.008,uSunDir.y);
    float disc=1.-smoothstep(.005,.010,acos(mu));
    rgb+=uSunColor*above*(disc*6.2+.54*pow(max(mu,0.),1400.));
    // Thin wind-swept cirrus, above the lower cloud layer.
    vec2 p=d.xz/max(.025,d.y+.026);
    vec2 flow=p*vec2(2.15,4.65)+vec2(uTime*.003,0.);
    float hazeCloud=fbm(flow+vec2(fbm(flow*.74),fbm(flow*.69-33.))*.78);
    float wisps=smoothstep(.50,.8,hazeCloud)*smoothstep(.052,.44,d.y)*.19;
    rgb=mix(rgb,uHorizon*1.18+uSunColor*.33,wisps*uDay);
    float night=1.-smoothstep(-.15,-.08716,uSunDir.y);
    if(night>.001){
      float field=stars(d,285.)+.7*stars(d.yzx+vec3(.018,.04,.01),172.);
      float belt=pow(max(0.,1.-abs(dot(d,normalize(vec3(.46,.3,.7))))),12.);
      rgb+=night*smoothstep(.012,.21,d.y)*(field*vec3(1.56,1.79,2.1)
        +belt*vec3(.032,.036,.072)*fbm(d.xy*14.));
    }
    gl_FragColor=vec4(rgb,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
export function SkyDome() {
  const { uniforms } = useWorld()
  return (
    <mesh frustumCulled={false} renderOrder={9}>
      <sphereGeometry args={[1, 48, 24]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertex}
        fragmentShader={fragment}
        side={BackSide}
        depthWrite={false}
      />
    </mesh>
  )
}
