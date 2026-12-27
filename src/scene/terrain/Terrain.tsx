import { useMemo, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { useWorld } from '../../data/world'
import { usePref } from '../../state'
import { buildTerrain } from './mesh'
import { terrainShader, horizonShader } from './terrainShader'
import { waterShader } from './waterShader'
import { BackSide, DoubleSide } from 'three'

export function Terrain() {
  const world = useWorld()
  const scale = usePref('vertical'),
    quality = usePref('quality')
  const upload = usePref('upload')
  const routeCells = useMemo(() => {
    const cells = new Uint8Array(64)
    for (const track of world.tracks.values()) {
      // Dense samples also cover chunks crossed between distant GPX vertices.
      for (const { x, z } of track.samples) {
        cells[world.sampler.chunkIndex(x - 80, z - 80)] = 1
        cells[world.sampler.chunkIndex(x - 80, z + 80)] = 1
        cells[world.sampler.chunkIndex(x + 80, z - 80)] = 1
        cells[world.sampler.chunkIndex(x + 80, z + 80)] = 1
      }
    }
    return cells
  }, [world, upload])
  const made = useMemo(() => {
    const geom = buildTerrain(world)
    const ground = terrainShader(world),
      horizon = horizonShader(world),
      water = waterShader(world)
    ground.side = DoubleSide
    ground.shadowSide = BackSide
    return { geom, ground, horizon, water }
  }, [world])
  const { geom, ground, horizon, water } = made
  useEffect(
    () => () => {
      geom.dispose()
      ground.dispose()
      horizon.dispose()
      water.dispose()
    },
    [made, geom, ground, horizon, water],
  )
  useFrame(({ camera }) => {
    geom.update(camera.position, scale, quality === 'high' ? 1.5 : quality === 'low' ? 0.54 : 1, routeCells)
  }, -0.8)
  return (
    <group scale={[1, scale, 1]} dispose={null}>
      <mesh geometry={geom.far} material={horizon} />
      <mesh geometry={geom.edge} material={ground} />
      {geom.chunks.map(({ geo }, id) => (
        <mesh key={id} geometry={geo} material={ground} receiveShadow castShadow={quality !== 'low'} />
      ))}
      <mesh geometry={geom.water} material={water} />
    </group>
  )
}
