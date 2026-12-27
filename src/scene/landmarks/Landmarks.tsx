import * as THREE from 'three'
import { useEffect, useMemo } from 'react'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { useWorld, type World } from '../../data/world'
import type { PoiId, Vec } from '../../data/types'
import { usePref } from '../../state'
import { atmosphericMaterial, detailNoise } from '../atmosphere/common'

type Rot = [number, number, number]
const TAU = Math.PI * 2
const ochre = '#ba8643',
  timber = '#71452e',
  endGrain = '#493128',
  slate = '#515957',
  stone = '#88847a'
const linen = '#f6ebcc',
  steel = '#a8b7b8',
  brass = '#d4a251',
  ink = '#263736'

/** Draw the small buildings into one vertex-coloured mesh per site. Coordinates
 * are local to each landmark, with the finished ground near y = 0. */
function workshop() {
  const pieces: THREE.BufferGeometry[] = []
  const signs: { title: string; subtitle: string; pos: Vec; size: [number, number]; yaw: number }[] = []
  function add(source: THREE.BufferGeometry, position: Vec, color: string, rotation: Rot = [0, 0, 0]) {
    const g = source.index ? source.toNonIndexed() : source
    if (g !== source) source.dispose()
    if (source.type !== 'PlaneGeometry') {
      const uv = new Float32Array(g.getAttribute('position').count * 2).fill(-1)
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    }
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation, 'YXZ')))
    g.translate(...position)
    const c = new THREE.Color(color)
    const colors = new Float32Array(g.getAttribute('position').count * 3)
    for (let j = 0; j < colors.length; j += 3) c.toArray(colors, j)
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    pieces.push(g)
  }
  const box = (p: Vec, size: Vec, c: string, rot?: Rot) => add(new THREE.BoxGeometry(...size), p, c, rot)
  const cylinder = (p: Vec, top: number, bottom: number, height: number, c: string, n = 12, rot?: Rot) =>
    add(new THREE.CylinderGeometry(top, bottom, height, n), p, c, rot)
  const beam = (a: Vec, b: Vec, r: number, c: string, n = 6) => {
    const v = new THREE.Vector3(...a),
      d = new THREE.Vector3(...b).sub(v)
    const g = new THREE.CylinderGeometry(r, r, d.length(), n)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
    add(g, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], c)
  }
  const sphere = (p: Vec, size: Vec, c: string, n = 1) =>
    add(new THREE.IcosahedronGeometry(1, n).scale(...size), p, c)
  function sign(pos: Vec, size: [number, number], title: string, subtitle: string, yaw = 0) {
    signs.push({ pos, size, title, subtitle, yaw })
    box(
      [pos[0] - 0.112 * Math.sin(yaw), pos[1], pos[2] - 0.112 * Math.cos(yaw)],
      [size[0] + 0.12, size[1] + 0.12, 0.2],
      timber,
      [0, yaw, 0],
    )
  }
  function peak(ba: boolean) {
    const angle = ba ? -0.64 : 0.58
    const height = ba ? '2.167 m' : '2.124 m'
    const name = ba ? 'NÚI BÀ' : 'NÚI ÔNG'
    cylinder([0, -0.72, 0], 2.6, 2.98, 3.15, '#6b716d', 10)
    cylinder([0, 0.25, 0], 2.78, 2.9, 0.25, '#645f54', 10)
    cylinder([0, 0.67, 0], 2.66, 2.68, 0.12, '#a19377', 10)
    cylinder([0, 0.92, 0], 2.65, 2.65, 0.18, stone, 10)
    cylinder([0, 1.13, 0], 1.23, 1.65, 0.32, '#9a7651', 6)
    cylinder([0, 1.42, 0], 1.07, 1.15, 0.32, '#424f4d', 3, [0, angle + Math.PI, 0])
    cylinder([0, 2.63, 0], 0.065, 1, 2.17, '#d7dbd0', 3, [0, angle + Math.PI, 0])
    cylinder([0, 1.73, 0], 0.93, 0.97, 0.078, brass, 3, [0, angle + Math.PI, 0])
    cylinder([0, 3.75, 0], 0.03, 0.13, 0.16, brass, 3, [0, angle + Math.PI, 0])
    for (let i = 0; i < 3; i++) {
      const theta = angle + Math.PI + (i * TAU) / 3
      beam(
        [Math.sin(theta), 1.59, Math.cos(theta)],
        [0.065 * Math.sin(theta), 3.72, 0.065 * Math.cos(theta)],
        0.021,
        brass,
      )
    }
    const step = angle + (ba ? 0.22 : -0.18)
    for (let i = 0; i < 3; i++) {
      const t = 2.7 + (2 - i) * 0.4
      box(
        [Math.sin(step) * t, -0.75 + i * 0.14, Math.cos(step) * t],
        [1.89, 2 + i * 0.26, 0.46],
        i === 1 ? '#867c6d' : '#a19884',
        [0, step, 0],
      )
    }
    const x = ba ? 3.6 : -3.6,
      z = ba ? -0.4 : -0.7
    for (const side of [-1, 1]) {
      const px = x + Math.cos(angle) * side * 1.14,
        pz = z - Math.sin(angle) * side * 1.14
      cylinder([px, 0.45, pz], 0.126, 0.18, 6.2, endGrain, 8)
      cylinder([px, 3.56, pz], 0.035, 0.21, 0.29, ochre, 8)
    }
    sign([x + 0.39 * Math.sin(angle), 2.53, z + 0.39 * Math.cos(angle)], [3.1, 1.3], name, height, angle)
    // Only the flag keeps its original UV coordinates.
    const fx = ba ? -2.7 : 2.9
    cylinder([fx, 2.53, -1.35], 0.042, 0.075, 9.4, steel)
    cylinder([fx, -0.6, -1.35], 0.21, 0.32, 2.25, stone, 8)
    cylinder([fx, 0.54, -1.35], 0.19, 0.21, 0.1, brass)
    sphere([fx, 7.34, -1.35], [0.11, 0.11, 0.11], brass)
    const yaw = angle - 0.14
    const cx = fx - 1.08 * Math.cos(yaw),
      cz = -1.35 + 1.08 * Math.sin(yaw)
    const cloth = new THREE.PlaneGeometry(2.16, 1.44, 28, 5)
    const cp = cloth.getAttribute('position')
    for (let i = 0; i < cp.count; i++) {
      const t = (1.08 - cp.getX(i)) / 2.16
      cp.setZ(i, 0.13 * t * Math.sin(t * 9 + cp.getY(i) * 0.4))
      cp.setY(i, cp.getY(i) - 0.13 * t * t)
    }
    cloth.computeVertexNormals()
    add(cloth, [cx, 6.42, cz], '#ed1721', [0, yaw, 0])
  }
  function jeep(x: number, z: number, c: string, base: number) {
    const y = base + 0.7
    box([x, y, z], [1.95, 0.75, 3.8], c)
    box([x, y + 0.7, z - 0.42], [1.76, 0.67, 2.22], '#273836')
    box([x, y + 1.09, z - 0.42], [1.97, 0.16, 2.45], '#e3dbc1')
    box([x, y - 0.19, z + 1.96], [2, 0.19, 0.15], ink)
    for (let j = -3; j <= 3; j++) box([x + j * 0.125, y + 0.05, z + 1.915], [0.07, 0.38, 0.044], ink)
    for (const u of [-1, 1]) {
      box([x + 0.68 * u, y + 0.13, z + 1.915], [0.35, 0.28, 0.05], linen)
      box([x + 0.88 * u, y + 0.74, z + 0.65], [0.09, 0.82, 0.07], c)
      for (const v of [-1, 1]) {
        cylinder([x + u * 0.99, y - 0.28, z + 1.25 * v], 0.42, 0.42, 0.35, '#212421', 12, [0, 0, Math.PI / 2])
        cylinder([x + u * 1.18, y - 0.28, z + 1.25 * v], 0.21, 0.21, 0.04, steel, 8, [0, 0, Math.PI / 2])
      }
    }
    cylinder([x, y + 0.14, z - 2], 0.4, 0.4, 0.24, ink, 12, [Math.PI / 2, 0, 0])
  }
  function radar(vertical: number) {
    // Domed radome on a concrete plinth with an octagonal service gallery.
    cylinder([0, -0.85, 0], 6.9, 8.1, 3.5, '#776f62', 12)
    cylinder([0, 1.04, 0], 7, 7, 0.32, '#c5bdb1', 12)
    cylinder([0, 5.22, 0], 3.76, 4.45, 8.2, '#d7d5c7', 12)
    for (let j = 0; j < 12; j++) {
      const a = (j * TAU) / 12
      const u = a + TAU / 24
      beam(
        [Math.sin(a) * 4.44, 1.24, Math.cos(a) * 4.44],
        [Math.sin(a) * 3.78, 9.06, Math.cos(a) * 3.78],
        0.14,
        stone,
        6,
      )
      box([Math.sin(u) * 3.91, 6.55, Math.cos(u) * 3.91], [1.48, 1.34, 0.115], ink, [-0.084, u, 0])
      box([Math.sin(u) * 3.99, 5.85, Math.cos(u) * 3.99], [1.62, 0.08, 0.21], steel, [0, u, 0])
      box([Math.sin(u) * 3.99, 6.55, Math.cos(u) * 3.99], [0.065, 1.39, 0.08], stone, [-0.084, u, 0])
    }
    cylinder([0, 9.06, 0], 5.4, 4.3, 0.82, '#525e60', 16)
    cylinder([0, 9.67, 0], 5.34, 5.34, 0.42, '#dad4bc', 16)
    cylinder([0, 10.45, 0], 4.26, 4.26, 1.18, '#a54b37', 16)
    for (let j = 0; j < 32; j++) {
      const a = (j * TAU) / 32,
        b = ((j + 1) * TAU) / 32
      const at = (a: number, y: number): Vec => [Math.sin(a) * 5.16, y, Math.cos(a) * 5.16]
      beam(at(a, 9.74), at(a, 10.95), 0.044, steel)
      beam(at(a, 10.95), at(b, 10.95), 0.05, steel)
    }
    const dome = new THREE.IcosahedronGeometry(5.38, 3)
    const a = dome.getAttribute('position')
    for (let v = 0; v < a.count; v += 3) {
      const tri = new THREE.BufferGeometry()
      tri.setAttribute('position', new THREE.Float32BufferAttribute(a.array.slice(v * 3, v * 3 + 9), 3))
      tri.computeVertexNormals()
      add(tri, [0, 15.02, 0], ['#edece7', '#d3dedf', '#f1f4ee', '#dfe4de', '#eef1f0'][v % 5])
    }
    dome.dispose()
    box([0, 2.65, 4.28], [1.75, 3, 0.21], endGrain)
    sign([0, 4.61, 4.44], [3.5, 1.03], 'ĐỒI RADAR', '1.929 m')
    // West-facing deck, with full-depth supports on the downward slope.
    box([-16, -0.46, 3], [15, 2.55, 14], slate)
    for (let j = 0; j < 34; j++)
      box([-16, 1, 3 + (j - 16.5) * 0.41], [15.4, 0.41, 0.395], j % 2 ? timber : '#956340')
    for (let j = 0; j <= 8; j++)
      for (const edge of [-1, 1]) {
        cylinder([-23 + j * 1.77, 1.11, 3 + edge * 6.6], 0.1, 0.13, 2.35, endGrain, 8)
        if (j === 0) beam([-23, 2.32, 3 + edge * 6.6], [-8.7, 2.32, 3 + edge * 6.6], 0.091, ochre)
      }
    for (let j = 0; j <= 8; j++) cylinder([-23.2, 1.39, -3.6 + j * 1.65], 0.1, 0.13, 2.03, timber)
    beam([-23.2, 2.43, -3.6], [-23.2, 2.43, 9.6], 0.1, ochre)
    // Bronze pair representing K'Lang and H'Biang.
    cylinder([-9, 0.2, 11], 2.46, 2.86, 4.63, slate, 8)
    cylinder([-9, 2.64, 11], 2.59, 2.59, 0.3, '#a78153', 8)
    for (const side of [-1, 1]) {
      const x = -9 + side * 0.79,
        y = side < 0 ? 4.96 : 4.58,
        copper = side < 0 ? '#986d3f' : '#be9152'
      cylinder([x, 3.75, 11], 0.38, side < 0 ? 0.6 : 0.87, 2.1, copper, 7)
      sphere([x, y + 0.22, 11], [0.61, 1.12, 0.54], copper)
      sphere([x - side * 0.21, y + 1.58, 11], [0.47, 0.61, 0.47], copper)
      beam([x, y + 0.68, 11], [-9, 5.14, 11.56], 0.14, copper)
      beam([x + side * 0.34, y + 0.71, 11], [x + side * 0.76, 4.25, 11.2], 0.155, copper)
    }
    const deck = vertical * 1.08 + 0.09
    box([16, deck - 2.4, -8], [17, 4.8, 14], '#5e6461')
    for (let j = 0; j < 5; j++) box([9.65 + j * 3.2, deck + 0.02, -9], [0.11, 0.04, 5.9], linen)
    jeep(11, -9, '#77783f', deck)
    jeep(14.45, -9, '#576042', deck)
    jeep(20.72, -9, '#86442d', deck)
  }
  function gate() {
    for (const x of [-5.7, 5.7]) {
      box([x, 0.32, 0], [2.11, 5, 2.35], slate)
      for (let j = 0; j < 6; j++) box([x, 0.55 + j * 0.48, 0], [2.23, 0.4, 2.47], j % 2 ? stone : '#a0927d')
      for (const z of [-0.7, 0.7]) cylinder([x, 5.1, z], 0.43, 0.56, 6, timber, 9)
      beam([x, 4.33, 0.5], [x * 0.54, 6.87, 0.5], 0.19, ochre)
    }
    box([0, 6.9, 0], [15, 0.6, 2.7], endGrain)
    sign([0, 7.95, 1.42], [10.7, 1.71], 'LANGBIANG', 'ĐÀ LẠT')
    for (const s of [-1, 1]) {
      box([s * 3.75, 9.19, 0], [8, 0.38, 3.78], timber, [0, 0, -s * 0.26])
      box([s * 3.75, 9.39, 1.82], [8, 0.13, 0.16], ochre, [0, 0, -s * 0.26])
      beam([s * 6.92, 8.25, 1.1], [s * 8.35, 9.4, 1.1], 0.15, ochre)
    }
  }
  function station(vertical: number) {
    const x = 6.55
    const foundation = 3.8 * vertical + 3.6
    box([x, 1.48 - foundation * 0.5, 2], [8.1, foundation, 6.86], slate)
    for (let j = 0; j < 13; j++) box([x, 1.54 + j * 0.263, 2], [8.34, 0.25, 6.94], j % 2 ? timber : '#885336')
    for (const d of [-1, 1]) {
      box([x + d * 2.17, 5.7, 2], [5.26, 0.28, 8.55], '#285846', [0, 0, -d * 0.455])
      box([x + d * 2.5, 3.13, 5.52], [1.9, 1.45, 0.13], '#304544')
      box([x + d * 2.5, 3.13, 5.61], [0.07, 1.62, 0.14], linen)
      cylinder([x + d * 3.86, 4.71 - (foundation + 3.2) / 2, 6.03], 0.18, 0.22, foundation + 3.2, timber, 8)
    }
    box([x, 2.83, 5.57], [1.66, 2.77, 0.12], endGrain)
    sign([x, 4.88, 6.39], [5.78, 1.06], 'TRẠM KIỂM SOÁT', 'VQG BIDOUP – NÚI BÀ')
    for (let i = 0; i < 13; i++)
      box([x, 1.49 - i * 0.29 - foundation * 0.5, 5.73 + i * 0.34], [3, foundation, 0.42], stone)
  }
  return {
    peak,
    radar,
    gate,
    station,
    signs,
    finish() {
      const geometry = mergeGeometries(pieces)!
      pieces.forEach((g) => g.dispose())
      return geometry
    },
  }
}

function plaque(title: string, subtitle: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 384
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#402919'
  ctx.fillRect(0, 0, 1024, 384)
  for (let i = 0; i < 224; i++) {
    ctx.fillStyle = `rgba(213,147,81,${0.04 + (Math.sin(i * 103) + 1) * 0.035})`
    ctx.fillRect(0, (i * 211) % 384, 1024, 1 + (i % 5))
  }
  ctx.strokeStyle = '#d1aa72'
  ctx.lineWidth = 6
  ctx.strokeRect(17, 17, 990, 350)
  ctx.fillStyle = '#faf4dc'
  ctx.textAlign = 'center'
  ctx.font = '700 124px Arial'
  ctx.fillText(title, 512, 162, 925)
  ctx.fillStyle = '#f5c770'
  ctx.font = 'bold 112px Arial'
  ctx.fillText(subtitle, 512, 303, 935)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return map
}

function makeSite(id: Exclude<PoiId, 'lake'>, world: World, vertical: number) {
  const kit = workshop()
  if (id === 'nuiba' || id === 'nuiong') kit.peak(id === 'nuiba')
  else kit[id](vertical)
  const geometry = kit.finish()
  const signs = kit.signs.map((s) => ({ ...s, map: plaque(s.title, s.subtitle) }))
  const material = atmosphericMaterial(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.74,
      side: THREE.DoubleSide,
      flatShading: true,
    }),
    world,
    'landmark',
    (shader) => {
      shader.vertexShader =
        'varying vec2 vCloth;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
        #include <begin_vertex>
        vCloth=uv;
      `,
        )
      shader.fragmentShader =
        'varying vec2 vCloth;\n' +
        detailNoise +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        if(vCloth.x>=0.){
          vec2 p=(vCloth-.5)*vec2(1.5,1.);
          float a=abs(mod(atan(p.x,p.y)+.62831853,1.25663706)-.62831853);
          float radius=.3*.11459*sin(.62831853)/(.30*sin(a)+.11459*sin(.62831853-a));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.795,.006),1.-smoothstep(radius-.006,radius+.006,length(p)));
        }
        vec2 grain=vScenePos.xz+vScenePos.y*vec2(.51,1.23);
        float closeUp=1.-smoothstep(26.,142.,distance(vScenePos,cameraPosition));
        diffuseColor.rgb*=1.+(.14*(fbm(grain*3.5)-.5)+.14*(noise2(grain*28.)-.5))*closeUp;
      `,
        )
    },
  )
  return { geometry, material, signs }
}
function Site({ id }: { id: Exclude<PoiId, 'lake'> }) {
  const world = useWorld(),
    poi = world.byId[id]
  const vertical = usePref('vertical')
  const site = useMemo(() => makeSite(id, world, vertical), [id, world, vertical])
  useEffect(
    () => () => {
      site.geometry.dispose()
      site.material.dispose()
      site.signs.forEach((s) => s.map.dispose())
    },
    [site],
  )
  return (
    <group position={[poi.x, (poi.demElevation - world.meta.minElev) * vertical, poi.z]}>
      <mesh geometry={site.geometry} material={site.material} castShadow receiveShadow dispose={null} />
      {site.signs.map((s, i) => (
        <mesh key={i} position={s.pos} rotation={[0, s.yaw, 0]}>
          <planeGeometry args={s.size} />
          <meshBasicMaterial map={s.map} />
        </mesh>
      ))}
    </group>
  )
}
export function Landmarks() {
  return (
    <>
      {(['nuiba', 'nuiong', 'radar', 'gate', 'station'] as const).map((id) => (
        <Site key={id} id={id} />
      ))}
    </>
  )
}
