import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  GROUND_COLORS,
  collectNodeObjects,
  createPreviewStage,
  enableMeshShadows,
  frameBounds,
} from './viewport'

describe('frameBounds', () => {
  it('centers the camera on the box and fits it along the direction', () => {
    const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(2, 2, 2))
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
    const direction = new THREE.Vector3(2, 1.4, 2)
    const center = frameBounds(box, camera, direction)

    expect(center?.toArray()).toEqual([1, 1, 1])
    const radius = Math.sqrt(12) / 2
    const distance = radius / Math.sin(THREE.MathUtils.degToRad(25))
    expect(camera.position.distanceTo(center!)).toBeCloseTo(distance)
    expect(camera.near).toBeCloseTo(radius / 100)
    expect(camera.far).toBeCloseTo(radius * 100)
    const expected = new THREE.Vector3(1, 0.7, 1).normalize()
    const offset = camera.position.clone().sub(center!).normalize()
    expect(offset.x).toBeCloseTo(expected.x)
    expect(offset.y).toBeCloseTo(expected.y)
    expect(offset.z).toBeCloseTo(expected.z)
  })

  it('leaves the camera untouched for an empty box', () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
    camera.position.set(4, 5, 6)
    const before = camera.position.clone()
    expect(frameBounds(new THREE.Box3(), camera, new THREE.Vector3(1, 0, 0))).toBeNull()
    expect(camera.position.toArray()).toEqual(before.toArray())
  })
})

describe('createPreviewStage', () => {
  const box = new THREE.Box3(new THREE.Vector3(-1, 0, -2), new THREE.Vector3(1, 2, 2))

  it('places a shadow-receiving ground plane under the asset', () => {
    const stage = createPreviewStage(box, 'dark')
    const { width, height } = stage.ground.geometry.parameters

    expect(stage.ground.receiveShadow).toBe(true)
    expect(stage.ground.castShadow).toBe(false)
    expect(stage.ground.rotation.x).toBeCloseTo(-Math.PI / 2)
    expect(stage.ground.position.x).toBeCloseTo(0)
    expect(stage.ground.position.z).toBeCloseTo(0)
    expect(stage.ground.position.y).toBeLessThanOrEqual(box.min.y)
    expect(stage.ground.position.y).toBeGreaterThan(box.min.y - 0.01)
    expect(width).toBeGreaterThanOrEqual(4)
    expect(height).toBe(width)
    stage.dispose()
  })

  it('aims a shadow-casting key light at the asset center', () => {
    const stage = createPreviewStage(box, 'dark')

    expect(stage.key.castShadow).toBe(true)
    expect(stage.key.shadow.mapSize.x).toBe(2048)
    expect(stage.key.shadow.mapSize.y).toBe(2048)
    expect(stage.key.target.position.toArray()).toEqual([0, 1, 0])
    expect(stage.key.target.parent).toBe(stage.group)
    expect(stage.group.children).toContain(stage.ground)
    expect(stage.group.children).toContain(stage.key)
    stage.dispose()
  })

  it('fits the shadow frustum around every corner of the asset', () => {
    const stage = createPreviewStage(box, 'dark')
    stage.group.updateMatrixWorld(true)
    stage.key.shadow.updateMatrices(stage.key)
    const camera = stage.key.shadow.camera

    const corners = [
      new THREE.Vector3(box.min.x, box.min.y, box.min.z),
      new THREE.Vector3(box.min.x, box.min.y, box.max.z),
      new THREE.Vector3(box.min.x, box.max.y, box.min.z),
      new THREE.Vector3(box.min.x, box.max.y, box.max.z),
      new THREE.Vector3(box.max.x, box.min.y, box.min.z),
      new THREE.Vector3(box.max.x, box.min.y, box.max.z),
      new THREE.Vector3(box.max.x, box.max.y, box.min.z),
      new THREE.Vector3(box.max.x, box.max.y, box.max.z),
    ]
    for (const corner of corners) {
      const point = corner.applyMatrix4(camera.matrixWorldInverse)
      expect(point.x).toBeGreaterThanOrEqual(camera.left - 1e-6)
      expect(point.x).toBeLessThanOrEqual(camera.right + 1e-6)
      expect(point.y).toBeGreaterThanOrEqual(camera.bottom - 1e-6)
      expect(point.y).toBeLessThanOrEqual(camera.top + 1e-6)
      expect(-point.z).toBeGreaterThanOrEqual(camera.near - 1e-6)
      expect(-point.z).toBeLessThanOrEqual(camera.far + 1e-6)
    }
    stage.dispose()
  })

  it('uses the ground color of the requested theme', () => {
    const dark = createPreviewStage(box, 'dark')
    const light = createPreviewStage(box, 'light')
    const contrast = createPreviewStage(box, 'high-contrast')

    expect(dark.ground.material.color.getHex()).toBe(GROUND_COLORS.dark)
    expect(light.ground.material.color.getHex()).toBe(GROUND_COLORS.light)
    expect(contrast.ground.material.color.getHex()).toBe(GROUND_COLORS['high-contrast'])
    dark.dispose()
    light.dispose()
    contrast.dispose()
  })
})

describe('enableMeshShadows', () => {
  it('opts meshes in without touching non-mesh objects', () => {
    const root = new THREE.Group()
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
    const nested = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
    const points = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
    mesh.add(nested)
    root.add(mesh, points)

    enableMeshShadows(root)

    expect(mesh.castShadow).toBe(true)
    expect(mesh.receiveShadow).toBe(true)
    expect(nested.castShadow).toBe(true)
    expect(nested.receiveShadow).toBe(true)
    expect(points.castShadow).toBe(false)
    expect(points.receiveShadow).toBe(false)

    root.traverse((object) => {
      const renderable = object as THREE.Mesh
      renderable.geometry?.dispose()
      const material = renderable.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose())
      else material?.dispose()
    })
  })
})

describe('collectNodeObjects', () => {
  it('maps node indices to objects and ignores other associations', () => {
    const first = new THREE.Object3D()
    const second = new THREE.Object3D()
    const material = new THREE.MeshBasicMaterial()
    const associations = new Map<unknown, { nodes?: number; materials?: number }>([
      [first, { nodes: 0 }],
      [second, { nodes: 2 }],
      [material, { materials: 1 }],
      [{}, {}],
    ])

    const objects = collectNodeObjects(associations)
    expect(objects.get(0)).toBe(first)
    expect(objects.get(2)).toBe(second)
    expect(objects.size).toBe(2)
  })
})
