import { useMemo, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { usePref } from '../../state'
import { useWorld } from '../../data/world'
import { createAsset } from './treeAssets'
import { counts, SPECIES, STRIDE, excludeCustom } from './foliageScatter'

export let forestCounts = { pine: 0, broadleaf: 0, shrub: 0 }
export function Forest() {
  const world = useWorld()
  const quality = usePref('quality'),
    vertical = usePref('vertical')
  const upload = usePref('upload')
  const base = world.levels[quality]
  const positions = useMemo(() => {
    // The imported trail remains visible as a dashed line after switching routes.
    const custom = world.tracks.get('gpx')
    return custom ? excludeCustom(base, custom.feature.properties.enu) : base
  }, [world, base, upload])
  const assets = useMemo(() => SPECIES.map((kind) => createAsset(world, kind)), [world])
  useEffect(() => () => assets.forEach((a) => a.dispose()), [assets])
  const { meshes, update } = useMemo(() => {
    const batches: { mesh: THREE.InstancedMesh; cells: number[][]; data: Float32Array }[] = []
    const obj = new THREE.Object3D(),
      color = new THREE.Color()
    forestCounts = counts(positions)
    SPECIES.forEach((kind, i) => {
      const data = positions[kind],
        n = forestCounts[kind]
      const { geo, material, depth } = assets[i]
      if (!n) return
      const cells = Array.from({ length: 64 }, (): number[] => [])
      const mesh = new THREE.InstancedMesh(geo, material, n)
      mesh.castShadow = kind !== 'shrub' && quality !== 'low'
      mesh.receiveShadow = quality !== 'low'
      mesh.customDepthMaterial = depth
      for (let j = 0; j < n; j++) {
        const o = j * STRIDE
        const h = data[o + 1],
          v = data[o + 7]
        cells[world.sampler.chunkIndex(data[o], data[o + 2])].push(j)
        obj.position.set(data[o], h * vertical - data[o + 6], data[o + 2])
        obj.rotation.y = data[o + 3]
        obj.scale.set(data[o + 4], data[o + 5], data[o + 4])
        obj.updateMatrix()
        mesh.setMatrixAt(j, obj.matrix)
        const tint = (h - 330) * 0.0005
        mesh.setColorAt(j, color.setRGB(v * (1 - tint * 0.62), v * (0.92 - tint * 0.4), v * (0.87 + tint)))
      }
      mesh.computeBoundingSphere()
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 160
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      batches.push({ mesh, cells, data })
    })
    const last = new Uint8Array(64)
    const update = () => {
      const lod = world.sampler.lod
      for (let cell = 0; cell < 64; cell++) {
        if (lod[cell] === last[cell]) continue
        last[cell] = lod[cell]
        const offset = lod[cell] === 0 ? 1 : 7 + lod[cell]
        for (const { mesh, data, cells } of batches) {
          const indices = cells[cell]
          if (!indices.length) continue
          for (const j of indices) {
            const k = j * STRIDE
            mesh.instanceMatrix.array[j * 16 + 13] = data[k + offset] * vertical - data[k + 6]
          }
          mesh.instanceMatrix.needsUpdate = true
        }
      }
    }
    return { meshes: batches.map((batch) => batch.mesh), update }
  }, [positions, quality, vertical, assets, world])
  useFrame(update, -0.7)
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes])
  return (
    <group dispose={null}>
      {meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  )
}
