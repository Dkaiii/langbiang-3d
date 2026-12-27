import * as THREE from 'three'
import { airGLSL, geoGLSL, detailNoise } from '../atmosphere/common'
import type { World } from '../../data/world'

export function waterShader(world: World) {
  return new THREE.ShaderMaterial({
    uniforms: world.uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
    varying vec3 vPositionW;
    void main(){
      vPositionW=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(vPositionW,1.);
    }`,
    fragmentShader: /* glsl */ `
    ${geoGLSL}
    ${airGLSL}
    ${detailNoise}
    varying vec3 vPositionW;
    uniform sampler2D uWater, uHydro, uAlbedo;
    vec2 ripples(vec2 p,vec2 velocity) {
      vec2 q=p+uTime*velocity;
      float a=noise2(q);
      return vec2(noise2(q+vec2(.135,0)),noise2(q+vec2(0,.135)))-a;
    }
    // Approximate the reflected skyline by its elevation angle. The blend
    // across the ray cone replaces a binary hit that sparkles at grazing angles.
    vec3 reflection(vec3 ray,vec3 sky,float span){
      vec2 dir=normalize(ray.xz);
      float slope=ray.y/max(length(ray.xz),.01);
      float horizon=-.07;
      vec3 land=vec3(.04,.08,.033);
      float travel=13.;
      for(int i=0;i<21;i++){
        vec2 xz=vPositionW.xz+dir*travel;
        vec2 st=enuUv(xz);
        if(any(lessThan(st,vec2(0.)))||any(greaterThan(st,vec2(1.))))break;
        float h=(terrainMeters(st)-uMinElev)*uVerticalExaggeration;
        vec2 at=nodeUv(st,2049.);
        float dry=1.-smoothstep(.24,.61,textureLod(uWater,at,0.).r);
        float next=(h-vPositionW.y-.9)/travel;
        float influence=dry*smoothstep(-.025,.014,next-horizon);
        if(influence>.001){
          vec3 soil=textureLod(uAlbedo,at,clamp(log2(travel*.003),.35,3.)).rgb;
          vec3 shade=haze((.78*soil+vec3(.028,.047,.019))*(.09+.88*uDay),vec3(xz.x,h,xz.y));
          land=mix(land,shade,influence);
          horizon=max(horizon,mix(horizon,next,dry));
        }
        travel*=1.34;
      }
      float edge=.014+clamp(span*.62,0.,.026);
      float amount=1.-smoothstep(horizon-edge,horizon+edge,slope);
      return mix(sky,land,amount);
    }
    void main(){
      vec2 p=vPositionW.xz;
      vec2 uv=nodeUv(enuUv(p),2049.);
      float mask=textureLod(uWater,uv,0.).r;
      float shore=textureLod(uHydro,uv,0.).b;
      vec3 v=cameraPosition-vPositionW;
      float dist=length(v);
      v/=dist;
      float footprint=max(length(dFdx(p)),length(dFdy(p)));
      float small=1.-smoothstep(.13,1.44,footprint);
      float medium=1.-smoothstep(.54,3.1,footprint);
      float large=1.-smoothstep(2.6,11.,footprint);
      mat2 skew=mat2(.894,.447,-.447,.894);
      vec2 flow=ripples(p*vec2(.38,.96),vec2(.28,.45))*.124*medium;
      flow+=skew*ripples(skew*p*vec2(1.8,3.1),vec2(-.72,-.42))*.103*small;
      flow+=ripples(p*vec2(.079,.165),vec2(.08,.14))*.06*large;
      vec3 n=normalize(vec3(flow.x,1.,flow.y));
      vec3 reflected=reflect(-v,n);
      float span=fwidth(reflected.y);
      if(mask<.42)discard;
      float fresnel=.066+.884*pow(1.-clamp(dot(v,n),0.,1.),4.5);
      vec3 sky=skyLight(reflected);
      if(v.y<.51 && dist<3400.){
        float weight=(1.-smoothstep(.27,.51,v.y))*(1.-smoothstep(1750.,3400.,dist));
        sky=mix(sky,reflection(reflected,sky,span),weight);
      }
      float bank=1.-smoothstep(0.,.23,shore);
      vec3 deep=mix(vec3(.025,.14,.121),vec3(.009,.071,.08),smoothstep(.06,1.,shore));
      vec3 tint=mix(deep,vec3(.22,.201,.089),bank*.65)*(.09+uDay*.88);
      float wave=sin(shore*130.-uTime*1.7+noise2(p*.1)*4.);
      tint+=(wave*.009+.012)*bank*uDay;
      float spec=pow(max(dot(reflected,uSunDir),0.),620.);
      fresnel*=.77+.23*small;
      vec3 c=mix(tint,sky,clamp(fresnel,.09,.92))+spec*uSunColor*2.6*uDay;
      gl_FragColor=vec4(haze(c,vPositionW),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  })
}
