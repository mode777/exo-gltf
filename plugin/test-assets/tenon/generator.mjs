// Synthetic MIT generator used by the TENON fixtures.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function createAsset(input = {}) {
  const size = Number(input.size ?? 1)
  const color = typeof input.color === 'string' ? input.color : '#6d6660'
  const wireframe = input.wireframe === true
  const shape = input.shape === 'cylinder' ? 'cylinder' : 'box'
  const geometry =
    shape === 'cylinder'
      ? new THREE.CylinderGeometry(size * 0.5, size * 0.5, size, 24)
      : new THREE.BoxGeometry(size, size, size)
  const merged = mergeGeometries([geometry])
  const material = new THREE.MeshStandardMaterial({
    color,
    wireframe,
    flatShading: true,
    roughness: 0.85,
    metalness: 0,
  })
  const mesh = new THREE.Mesh(merged, material)
  mesh.name = 'tenon-box-body'
  const group = new THREE.Group()
  group.name = 'tenon-box'
  group.add(mesh)
  return group
}

export default createAsset
