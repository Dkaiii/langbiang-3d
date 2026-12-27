import * as THREE from 'three'
import type { World } from '../../data/world'

export const geoGLSL = /* glsl */ `
uniform vec4 uBounds;
uniform float uMinElev, uVerticalExaggeration, uTime;
uniform sampler2D uDem;
vec2 enuUv(vec2 xz) {return (xz-uBounds.xy)/uBounds.zw;}
// Centres of first and last texels, not their outer boundaries.
vec2 nodeUv(vec2 uv,float size){return (uv*(size-1.)+.5)/size;}
float terrainMeters(vec2 uv) {
  vec2 grid=clamp(uv,vec2(0.),vec2(1.))*1024.;
  ivec2 ij=min(ivec2(grid), ivec2(1023));
  vec2 t=grid-vec2(ij);
  float a=mix(texelFetch(uDem,ij,0).r,texelFetch(uDem,ij+ivec2(1,0),0).r,t.x);
  float b=mix(texelFetch(uDem,ij+ivec2(0,1),0).r,texelFetch(uDem,ij+ivec2(1,1),0).r,t.x);
  return mix(a,b,t.y);
}
`

export const airGLSL = /* glsl */ `
uniform vec3 uSunDir, uSunColor, uFogColor, uZenith, uHorizon;
uniform float uFogDensity,uFogHeightFalloff,uDay;
vec3 haze(vec3 radiance,vec3 p) {
  vec3 v=p-cameraPosition;
  float dist=length(v);
  float avgHeight=(cameraPosition.y+p.y)*.5/uVerticalExaggeration;
  float density=uFogDensity*exp(clamp((315.-avgHeight)*uFogHeightFalloff,-1.95,1.1));
  float mu=max(dot(normalize(v),uSunDir),0.);
  float air=1.-exp(-dist*density);
  float rim=smoothstep(14500.,30000.,dist);
  vec3 tint=mix(uFogColor,uHorizon,rim*.93)+uSunColor*(.11*pow(mu,6.)+.25*pow(mu,36.))*uDay;
  return mix(radiance,tint,max(air,rim*.98));
}
vec3 skyLight(vec3 dir){
  float h=max(.001,dir.y+.038);
  float mu=clamp(dot(dir,uSunDir),-1.,1.);
  // Optical air mass with finite path length near the geometric horizon.
  float air=1./(h+.025*pow(abs(1.02-h),4.));
  vec3 betaR=vec3(.0058,.0135,.0331);
  vec3 betaM=vec3(.015,.014,.013);
  vec3 extinction=exp(-(8.*betaR+1.25*betaM)*air);
  float g=.79;
  float rayleigh=.0596831*(1.+mu*mu);
  float mie=.0795775*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*mu),1.5);
  vec3 scatter=(betaR*rayleigh+betaM*mie)/(betaR+betaM)*(1.-extinction);
  vec3 base=mix(uHorizon,uZenith,1.-exp(-h*8.4));
  float edge=smoothstep(-.035,.19,dir.y);
  vec3 light=scatter*uSunColor*(.16+edge*1.76)*uDay;
  float glow=pow(max(mu,0.),19.)*.38+pow(max(mu,0.),310.)*.67;
  return base+light+glow*uSunColor*uDay;
}
`
export const detailNoise = /* glsl */ `
float hash21(vec2 p){
  vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise2(vec2 p) {
  vec2 a=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(a),hash21(a+vec2(1,0)),f.x),
             mix(hash21(a+vec2(0,1)),hash21(a+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p){
  mat2 m=mat2(1.63,-1.24,1.24,1.63);
  return .54*noise2(p)+.265*noise2(m*p+17.3)+.13*noise2(m*m*p-8.7)+.065*noise2(m*m*m*p+6.2);
}
`

/** Transform world points after instancing and wind, then apply fog in linear light. */
export function atmosphericMaterial<
  T extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial,
>(
  material: T,
  world: World,
  key: string,
  change?: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
): T {
  material.customProgramCacheKey = () => key
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world.uniforms)
    shader.vertexShader =
      'varying vec3 vScenePos;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
      #include <project_vertex>
      vScenePos=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz+cameraPosition;
    `,
      )
    shader.fragmentShader =
      'varying vec3 vScenePos;\n' +
      geoGLSL +
      airGLSL +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      outgoingLight=haze(outgoingLight,vScenePos);
      #include <opaque_fragment>
    `,
      )
    change?.(shader)
  }
  return material
}
