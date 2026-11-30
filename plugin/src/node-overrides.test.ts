import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { NodeOverrides, disposeObjectResources } from './node-overrides'

function wrapper(): { wrapper: THREE.Object3D; baked: THREE.Mesh } {
  const root = new THREE.Object3D()
  root.name = 'wrapper'
  root.position.set(1, 2, 3)
  const baked = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
  baked.name = 'baked'
  root.add(baked)
  return { wrapper: root, baked }
}

function generated(name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial())
  mesh.name = name
  return mesh
}

describe('NodeOverrides', () => {
  it('replaces the baked children and restores them', () => {
    const { wrapper: root, baked } = wrapper()
    const preview = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial())
    preview.name = 'generated'
    const dispose = vi.fn()
    const overrides = new NodeOverrides(dispose)

    expect(overrides.replace(0, root, [preview])).toBe(true)
    expect(root.children).toEqual([preview])
    expect(baked.parent).toBeNull()
    expect(root.position.toArray()).toEqual([1, 2, 3])
    expect(overrides.has(0)).toBe(true)

    expect(overrides.restore(0, root)).toBe(true)
    expect(root.children).toEqual([baked])
    expect(preview.parent).toBeNull()
    expect(dispose).toHaveBeenCalledWith(preview)
    expect(overrides.has(0)).toBe(false)
  })

  it('replaces an existing preview and disposes the previous one', () => {
    const { wrapper: root } = wrapper()
    const first = generated('first')
    const second = generated('second')
    const dispose = vi.fn()
    const overrides = new NodeOverrides(dispose)

    overrides.replace(0, root, [first])
    overrides.replace(0, root, [second])
    expect(root.children).toEqual([second])
    expect(dispose).toHaveBeenCalledWith(first)
    expect(overrides.size).toBe(1)
  })

  it('clears every override', () => {
    const first = wrapper()
    const second = wrapper()
    const previewA = generated('a')
    const previewB = generated('b')
    const dispose = vi.fn()
    const overrides = new NodeOverrides(dispose)
    overrides.replace(0, first.wrapper, [previewA])
    overrides.replace(1, second.wrapper, [previewB])

    overrides.clear(
      new Map([
        [0, first.wrapper],
        [1, second.wrapper],
      ]),
    )
    expect(first.wrapper.children).toEqual([first.baked])
    expect(second.wrapper.children).toEqual([second.baked])
    expect(dispose).toHaveBeenCalledTimes(2)
    expect(overrides.size).toBe(0)
  })

  it('disposes geometries, materials and textures', () => {
    const geometry = new THREE.BufferGeometry()
    const texture = new THREE.Texture()
    const material = new THREE.MeshBasicMaterial({ map: texture })
    const mesh = new THREE.Mesh(geometry, material)
    const geometrySpy = vi.spyOn(geometry, 'dispose')
    const materialSpy = vi.spyOn(material, 'dispose')
    const textureSpy = vi.spyOn(texture, 'dispose')

    disposeObjectResources(mesh)
    expect(geometrySpy).toHaveBeenCalled()
    expect(materialSpy).toHaveBeenCalled()
    expect(textureSpy).toHaveBeenCalled()
  })
})
