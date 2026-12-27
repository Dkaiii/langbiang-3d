import * as THREE from 'three'
import type { World } from '../../data/world'
import { atmosphericMaterial, detailNoise } from '../atmosphere/common'
import { rng, type Species } from './foliageScatter'

const TAU = 2 * Math.PI
function canopy(kind: Species) {
  const image = document.createElement('canvas')
  image.width = 768
  image.height = 1024
  const c = image.getContext('2d')!
  const random = rng(kind === 'pine' ? 110 : kind === 'broadleaf' ? 274 : 620)
  function line(x: number, y: number, x1: number, y1: number, color: string, w: number) {
    c.strokeStyle = color
    c.lineWidth = w
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x1, y1)
    c.stroke()
  }
  function tuft(x: number, y: number, r: number, light: number) {
    const pine = kind === 'pine'
    const hue = pine ? 73 + random() * 24 : 79 + random() * 30
    const saturation = pine ? 23 + random() * 13 : 20 + random() * 17
    for (let i = 0; i < (pine ? 75 : 95); i++) {
      const a = random() * TAU,
        d = Math.sqrt(random()) * r
      const xx = x + Math.cos(a) * d,
        yy = y + Math.sin(a) * d * 0.66
      const l = light + random() * 10 - (yy - y) * 0.235
      const color = `hsl(${hue} ${saturation}% ${Math.max(10, l)}%)`
      if (pine) {
        const endX = xx + Math.cos(a) * (4 + random() * 15),
          endY = yy - 6 - random() * 12
        line(xx, yy, endX, endY, color, 2 + random() * 4)
        line(xx, yy, xx + (endX - xx) * 1.5, yy - 4, color, 2)
      } else {
        c.fillStyle = color
        c.beginPath()
        c.ellipse(xx, yy, 3 + random() * 10, 1 + random() * 5, a, 0, TAU)
        c.fill()
      }
    }
  }
  if (kind !== 'shrub') {
    const isPine = kind === 'pine'
    // Only the crown is cut out. A solid tapered trunk remains visible even when
    // the canopy texture has been reduced to a very small mip level.
    line(384, 85, 384, 490, '#493528', 12)
    // The forked crown grows in uneven tiers, leaving a tall section of clear bole.
    const n = isPine ? 20 : 17
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      const yy = (isPine ? 615 : 812) - (isPine ? 445 : 567) * t + random() * 58
      const width =
        (isPine ? 133 + 174 * Math.sin(Math.PI * t * 0.89) : 131 + 176 * Math.sin(Math.PI * t)) *
        (0.72 + random() * 0.29)
      const sign = i % 2 ? -1 : 1
      const bx = 384 + sign * width,
        by = yy - 60 - random() * 80
      const bend = yy - 11 - random() * 43
      line(384, yy, 384 + sign * width * 0.57, bend, '#493323', isPine ? 9 : 15)
      line(384 + sign * width * 0.57, bend, bx, by, '#483323', isPine ? 5 : 9)
      for (let j = 0; j < (isPine ? 12 : 24); j++) {
        const f = 0.25 + random() * 0.75
        const xx = 384 + (bx - 384) * f + random() * 56 - 28
        const y = by * f + yy * (1 - f) - random() * (isPine ? 50 : 135)
        line(384 + (bx - 384) * f * 0.76, yy + (bend - yy) * f, xx, y, '#4f3929', 2.4)
        tuft(
          xx,
          Math.max(74, y),
          isPine ? 14 + random() * 35 : 24 + random() * 48,
          (isPine ? 14 : 11) + t * 11 - j * 0.17 + random() * 6,
        )
      }
    }
    for (let i = 0; i < 30; i++)
      tuft(384 + random() * 178 - 89, 69 + random() * 76, 27 + random() * 22, isPine ? 26 : 23)
  } else {
    for (let j = 0; j < 54; j++) {
      const x = 380 + (random() - 0.5) * 205,
        d = (random() - 0.5) * 550
      const top = 94 + random() * 332 + Math.abs(d) * 0.8
      const color = `hsl(${65 + random() * 44} 40% ${23 + random() * 22}%)`
      let px = x,
        py = 1024
      for (let i = 0; i <= 21; i++) {
        const t = i / 21
        const xx = x + d * t,
          yy = 1024 + (top - 1024) * t - 172 * Math.sin(t * Math.PI)
        line(px, py, xx, yy, color, 4 - t * 2)
        for (const sign of [-1, 1])
          line(
            xx,
            yy,
            xx + sign * (5 + 42 * Math.sin(t * Math.PI)) + d * 0.06,
            yy - 24 - random() * 19,
            color,
            6,
          )
        px = xx
        py = yy
      }
    }
  }
  const tex = new THREE.CanvasTexture(image)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function shape(kind: Species) {
  const p: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  // Each half-crown has its own angle, height and rake. Keep the inner edge
  // on the trunk, so branches meet the stem all the way down to the lowest tier.
  for (let j = 0; j < 6; j++) {
    const a = (j * TAU) / 6 + 0.16 * Math.sin(j * 13.47),
      co = Math.cos(a),
      si = Math.sin(a),
      k = p.length / 3
    const sign = j % 2 ? 1 : -1
    for (const [x, y] of [
      [0, 0],
      [0.5, 0],
      [0, 1],
      [0.5, 1],
    ]) {
      const lean = x * (y - 0.54) * (j % 2 ? 0.76 : -0.68)
      const level = y * (0.965 + 0.07 * Math.sin(j * 1.73)) - 0.12 * x * Math.sin(j * 6.98)
      p.push(co * x - si * lean, level, si * x + co * lean)
      const n = new THREE.Vector3(x * co, 0.53 + y * 0.42, x * si).normalize()
      normals.push(n.x, n.y, n.z)
      uv.push(x * sign + 0.5, y)
    }
    idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
  }
  const capStart = p.length / 3
  if (kind !== 'shrub') {
    // Two inclined crowns close the gap visible when the camera looks down.
    // Sample different sections of the texture to break the radial symmetry.
    for (let j = 0; j < 2; j++) {
      const k = p.length / 3,
        a = j * 1.34 + 0.35,
        s = Math.sin(a),
        c = Math.cos(a)
      const radius = (j === 0 ? 0.425 : 0.32) * (kind === 'pine' ? 0.93 : 1)
      for (const [x, z] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        p.push(radius * (c * x - s * z), 0.628 + 0.18 * j + z * 0.1 + x * 0.048, radius * (s * x + c * z))
        normals.push(0.34 * x, 1, 0.34 * z)
        uv.push(0.5 + 0.44 * x, 0.635 + 0.134 * j + 0.178 * z)
      }
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
    for (let j = 0; j < 5; j++) {
      const angle = (j / 5) * TAU,
        k = p.length / 3
      for (const [a, y] of [
        [angle, 0],
        [angle + TAU / 5, 0],
        [angle, 0.81],
        [angle + TAU / 5, 0.81],
      ]) {
        const rad = (kind === 'pine' ? 0.026 : 0.022) * (1 - y * 0.72)
        p.push(Math.cos(a) * rad, y, Math.sin(a) * rad)
        normals.push(Math.cos(a), 0.05, Math.sin(a))
        uv.push(-1, y)
      }
      idx.push(k, k + 2, k + 1, k + 2, k + 3, k + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  const cap = new Float32Array(uv.length)
  if (kind !== 'shrub')
    for (let j = 0; j < 8; j++) {
      cap.set([j % 2 ? 1 : -1, j % 4 < 2 ? -1 : 1], (capStart + j) * 2)
    }
  geo.setAttribute('canopyClip', new THREE.BufferAttribute(cap, 2))
  geo.setIndex(idx)
  return geo
}

const wind = /* glsl */ `
  #include <begin_vertex>
  vBark=step(uv.x,-.5);
  vCanopyClip=canopyClip;
  vec2 origin=instanceMatrix[3].xz;
  float wave=sin(uTime*1.42+dot(origin,vec2(.079,.064)))+.45*sin(uTime*2.06+origin.y*.15);
  transformed.x+=wave*.018*position.y*position.y;
  transformed.z+=wave*.008*position.y;
`
function treeProgram(shader: THREE.WebGLProgramParametersWithUniforms, depth = false) {
  const varying = 'varying float vBark; varying vec2 vCanopyClip;\n'
  shader.vertexShader =
    'uniform float uTime; attribute vec2 canopyClip;\n' +
    varying +
    shader.vertexShader.replace('#include <begin_vertex>', wind)
  const trunk = depth
    ? 'diffuseColor.a=1.;'
    : `
    vec2 bark=vec2(vScenePos.x+vScenePos.z,vScenePos.y);
    float ridges=fbm(bark*vec2(18.,.88));
    diffuseColor=vec4(mix(vec3(.034,.021,.012),vec3(.184,.108,.059),ridges),1.);`
  shader.fragmentShader =
    varying +
    (depth ? '' : detailNoise) +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      diffuseColor.a*=1.-smoothstep(.64,1.,length(vCanopyClip));
      if(vBark>.5){ ${trunk} }
    `,
    )
}
export function createAsset(world: World, kind: Species) {
  const geo = shape(kind),
    map = canopy(kind)
  const material = atmosphericMaterial(
    new THREE.MeshLambertMaterial({
      map,
      side: THREE.DoubleSide,
      alphaTest: 0.45,
      depthWrite: true,
      alphaToCoverage: true,
    }),
    world,
    'foliage-' + kind,
    (shader) => {
      treeProgram(shader)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `
      #include <normal_fragment_begin>
      normal=normalize(vNormal);
    `,
      )
    },
  )
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  })
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = world.uniforms.uTime
    treeProgram(shader, true)
  }
  return {
    geo,
    material,
    depth,
    dispose() {
      geo.dispose()
      material.dispose()
      depth.dispose()
      map.dispose()
    },
  }
}
