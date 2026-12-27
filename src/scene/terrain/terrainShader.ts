import * as THREE from 'three'
import type { World } from '../../data/world'
import { atmosphericMaterial, detailNoise } from '../atmosphere/common'

const details = /* glsl */ `
uniform sampler2D uAlbedo, uNormalTerrain, uCavity, uBiome, uWater, uHydro;
uniform sampler2D uPathField;
uniform vec4 uPathBox;
uniform vec3 uClearings[5];
float stratified(vec2 p){
  vec2 f=p*.19;
  float fracture=fbm(f);
  float seam=abs(fracture-.48);
  float grain=fbm(p*1.68+fracture*4.);
  float vein=smoothstep(.023,.085,seam);
  return .35+.39*grain+.32*vein+.18*fracture;
}
float cliff(vec3 p, vec3 n) {
  vec3 w=pow(abs(n),vec3(5.));
  w/=max(dot(w,vec3(1.)),.001);
  return dot(w,vec3(stratified(p.zy),stratified(p.zx),stratified(p.xy)));
}
// Layer irregular needles and basalt chips into the last few metres of soil.
// An analytical footprint suppresses sub-pixel detail as the camera rises.
vec3 debris(vec2 p,float pixel,inout vec2 n){
  const mat2 turn=mat2(.866,.5,-.5,.866);
  vec2 q=turn*p*4.65;
  vec2 cell=floor(q);
  float h=hash21(cell),r=hash21(cell+31.9);
  vec2 local=fract(q)-.5+(vec2(h,r)-.5)*.48;
  float a=r*6.28;
  vec2 d=mat2(cos(a),sin(a),-sin(a),cos(a))*local;
  float edge=max(.012,pixel*3.4);
  float rock=1.-smoothstep(.075*h,.15*h+edge,length(d*vec2(.7,1.12)));
  float needle=(1.-smoothstep(.006,.014+edge,abs(d.y+d.x*d.x*.38)))*(1.-smoothstep(.13,.26,abs(d.x)));
  float fade=1.-smoothstep(.013,.058,pixel);
  n+=local*rock*.72*fade;
  return vec3(rock*fade,needle*fade,mix(.25,1.,h));
}
`

const albedo = /* glsl */ `
  vec2 grid=enuUv(vScenePos.xz);
  vec2 uv=nodeUv(grid,2049.);
  vec2 small=nodeUv(grid,1025.);
  vec3 geom=normalize(texture2D(uNormalTerrain,small).rgb*2.-1.);
  vec3 worldN=normalize(geom*vec3(uVerticalExaggeration,1.,uVerticalExaggeration));
  vec3 base=texture2D(uAlbedo,uv).rgb;
  vec3 cover=texture2D(uBiome,uv).rgb;
  float water=texture2D(uWater,uv).r;
  float ao=texture2D(uCavity,small).r;
  float ground=vScenePos.y/uVerticalExaggeration+uMinElev;
  vec2 p=vScenePos.xz;
  float range=distance(vScenePos,cameraPosition);
  float pixel=max(length(dFdx(p)),length(dFdy(p)));
  float detail=1.-smoothstep(230.,2350.,range);
  float closeDetail=1.-smoothstep(22.,370.,range);
  float rock=1.-smoothstep(.635,.819152,geom.y);
  float high=smoothstep(1840.,1970.,ground);
  float pine=smoothstep(1430.,1510.,ground)*(1.-high);
  float macro=noise2(p*.016);
  float canopy=noise2(p*.145);
  float crowns=fbm(p*.079+vec2(macro*1.6));
  float forest=cover.r;
  vec3 canopyTint=mix(vec3(.115,.174,.071),vec3(.033,.095,.066),high);
  base*=vec3(1.15,1.09,1.03);
  base=mix(base,base*.72+canopyTint*(.36+.24*macro),.89*forest);
  float aliasFade=1.-smoothstep(5200.,11000.,range);
  base*=1.+forest*((canopy-.5)*.32*aliasFade+(macro-.5)*.28+(crowns-.48)*.83);
  base=mix(base,base*vec3(1.04,.98,.86),cover.g);
  if(detail>.001) {
    float undergrowth=fbm(p*.55);
    float litter=fbm(p*3.8);
    vec3 pineEarth=mix(vec3(.123,.051,.024),vec3(.266,.202,.07),undergrowth);
    vec3 grass=mix(vec3(.098,.136,.051),vec3(.275,.227,.097),undergrowth);
    vec3 moss=mix(vec3(.045,.026,.011),vec3(.057,.09,.025),smoothstep(.25,.71,undergrowth));
    vec3 soil=mix(mix(grass,pineEarth,pine*.8),moss,high)*(.68+.62*litter);
    float opening=(1.-cover.b)*(.44+.5*closeDetail);
    base=mix(base,soil,opening*detail*.72);
    base*=1.+(undergrowth-.5)*.54*detail + (litter-.5)*closeDetail*.78;
    if(rock>.001){
      float strata=cliff(vec3(p.x,ground,p.y),geom);
      vec3 stone=mix(vec3(.11,.102,.086),vec3(.33,.29,.24),smoothstep(.42,1.25,strata));
      base=mix(base,stone*strata,rock*detail);
    }
    float clearing=0.;
    for(int i=0;i<5;i++){
      vec3 poi=uClearings[i];
      float r=length(p-poi.xy)/poi.z+(.5-undergrowth)*.37+(.5-macro)*.22;
      clearing=max(clearing,1.-smoothstep(.4,1.36,r));
    }
    vec2 paths=textureLod(uPathField,(p-uPathBox.xy)/uPathBox.zw,0.).rg*12.;
    float road=1.-smoothstep(2.18,2.63,paths.r);
    float tread=1.-smoothstep(1.,2.13,paths.g+.45*(undergrowth-.5));
    float worn=max(1.-smoothstep(2.52,4.56,paths.r),max(tread,clearing));
    vec3 dust=mix(vec3(.067,.035,.018),vec3(.27,.172,.082),.66*litter+.34*undergrowth);
    dust*=.76+.19*macro+.33*canopy;
    base=mix(base,dust,worn*.87*detail);
    base=mix(base,vec3(.08,.077,.073)*(.72+.55*litter),road*detail);
    float grain=noise2(p*15.);
    float fineGrain=1.-smoothstep(.021,.16,pixel);
    base*=1.+(grain-.5)*.81*closeDetail*fineGrain;
    if(pixel<.06){
      vec2 tilt=vec2(0.);
      vec3 bits=debris(p,pixel,tilt);
      base=mix(base,vec3(.28,.25,.19)*bits.z,bits.x*.91);
      base=mix(base,vec3(.51,.34,.15)*bits.z,bits.y*.72*(1.-road));
      worldN.xz+=tilt;
    }
    worldN.xz+=vec2(undergrowth-.5,litter-.5)*(.21*detail+.26*closeDetail)*(1.-road*.75);
    worldN.xz+=vec2(grain-.5,noise2(p*15.+4.2)-.5)*.26*fineGrain;
    worldN=normalize(worldN);
  }
  // Soft, metre-scale shore darkening and a discrete tree-canopy shadow.
  base=mix(base,vec3(.079,.063,.031),water*.8);
  float occluder=noise2((p+uSunDir.xz*4.)*.145);
  base*=1.-forest*(1.-smoothstep(.33,.64,occluder))*.18*aliasFade;
  vec2 edge=min(grid,1.-grid)*uBounds.zw;
  float fine=smoothstep(0.,470.,min(edge.x,edge.y));
  vec3 coarse=textureLod(uAlbedo,uv,3.1).rgb*.91+vec3(.022,.036,.014);
  vec3 edgeN=normalize(textureLod(uNormalTerrain,small,3.1).rgb*2.-1.);
  edgeN=normalize(edgeN*vec3(uVerticalExaggeration,1.,uVerticalExaggeration));
  worldN=normalize(mix(edgeN,worldN,fine));
  coarse*=1.+.32*(macro-.5)+.39*(canopy-.5)*aliasFade;
  diffuseColor.rgb=max(mix(coarse,base*mix(.24,1.,ao),max(water,fine)),vec3(.003));
`

export function terrainShader(world: World) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0 })
  return atmosphericMaterial(material, world, 'terrain-v1', (shader) => {
    shader.fragmentShader =
      detailNoise +
      details +
      shader.fragmentShader
        .replace('#include <map_fragment>', albedo)
        .replace('#include <normal_fragment_maps>', 'normal=normalize(mat3(viewMatrix)*worldN);')
  })
}

export function horizonShader(world: World) {
  return atmosphericMaterial(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
    world,
    'far-v1',
    (shader) => {
      shader.fragmentShader =
        detailNoise +
        'uniform sampler2D uAlbedo,uNormalTerrain;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `
      #include <color_fragment>
      vec2 grid=enuUv(vScenePos.xz);
      vec2 border=clamp(grid,vec2(0.),vec2(1.));
      float weight=1.-smoothstep(0.,430.,length((grid-border)*uBounds.zw));
      diffuseColor.rgb=diffuseColor.rgb*.9+vec3(.022,.036,.014);
      vec3 inside=textureLod(uAlbedo,nodeUv(border,2049.),3.1).rgb*.91+vec3(.022,.036,.014);
      diffuseColor.rgb=mix(diffuseColor.rgb,inside,weight);
      float macro=noise2(vScenePos.xz*.016);
      float canopy=noise2(vScenePos.xz*.145);
      float fade=1.-smoothstep(5200.,11000.,distance(cameraPosition,vScenePos));
      diffuseColor.rgb*=1.+.32*(macro-.5)+.39*(canopy-.5)*fade;
    `,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `
      vec3 n=normalize(textureLod(uNormalTerrain,nodeUv(border,1025.),3.1).rgb*2.-1.);
      n=normalize(n*vec3(uVerticalExaggeration,1.,uVerticalExaggeration));
      normal=normalize(mix(normal,mat3(viewMatrix)*n,weight));
    `,
          )
    },
  )
}
