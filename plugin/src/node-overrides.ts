/**
 * Transient child replacement for generator previews.
 *
 * The wrapper object and its baked children belong to the loaded scene; a
 * preview only detaches the baked children and attaches a generated root.
 * Restoring re-attaches the originals and disposes the generated resources.
 */

import * as THREE from 'three'

export interface NodeOverride {
  baked: THREE.Object3D[]
  generated: THREE.Object3D[]
}

export function disposeObjectResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.geometry) geometries.add(mesh.geometry)
    const material = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material
    if (Array.isArray(material)) material.forEach((entry) => materials.add(entry))
    else if (material) materials.add(material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) value.dispose()
    }
    material.dispose()
  }
}

export class NodeOverrides {
  private readonly overrides = new Map<number, NodeOverride>()

  constructor(private readonly dispose: (root: THREE.Object3D) => void = disposeObjectResources) {}

  has(index: number): boolean {
    return this.overrides.has(index)
  }

  replace(index: number, wrapper: THREE.Object3D, generated: THREE.Object3D[]): boolean {
    if (generated.length === 0) return false
    const existing = this.overrides.get(index)
    if (existing) {
      for (const child of existing.generated) {
        wrapper.remove(child)
        this.dispose(child)
      }
      existing.generated = generated
    } else {
      const baked = [...wrapper.children]
      for (const child of baked) wrapper.remove(child)
      this.overrides.set(index, { baked, generated })
    }
    for (const child of generated) {
      child.removeFromParent()
      wrapper.add(child)
    }
    return true
  }

  restore(index: number, wrapper: THREE.Object3D): boolean {
    const existing = this.overrides.get(index)
    if (!existing) return false
    for (const child of existing.generated) {
      wrapper.remove(child)
      this.dispose(child)
    }
    for (const child of existing.baked) {
      child.removeFromParent()
      wrapper.add(child)
    }
    this.overrides.delete(index)
    return true
  }

  clear(wrappers: ReadonlyMap<number, THREE.Object3D>): void {
    for (const index of [...this.overrides.keys()]) {
      const wrapper = wrappers.get(index)
      if (wrapper) this.restore(index, wrapper)
      else this.overrides.delete(index)
    }
  }

  get size(): number {
    return this.overrides.size
  }
}
