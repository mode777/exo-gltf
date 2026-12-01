import { Document, Primitive, type TypedArray } from '@gltf-transform/core'
import { KHRMaterialsClearcoat } from '@gltf-transform/extensions'
import { describe, expect, it } from 'vitest'
import {
  AO_UV_SET,
  AoBakeError,
  aoUvConflictReason,
  chooseAoUvSet,
  collectAoBakePlan,
  hasBakeableGeometry,
} from './ao-bake'

function accessor(
  document: Document,
  name: string,
  array: Float32Array | Uint32Array,
  type: 'VEC3' | 'VEC2' | 'SCALAR',
) {
  const buffer = document.getRoot().listBuffers()[0] ?? document.createBuffer('buffer')
  return document.createAccessor(name, buffer).setArray(array as TypedArray).setType(type)
}

function triangleDocument(options: { normals?: boolean; translation?: [number, number, number] } = {}) {
  const document = new Document()
  const positions = accessor(
    document,
    'POSITION',
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    'VEC3',
  )
  const indices = accessor(document, 'indices', new Uint32Array([0, 1, 2]), 'SCALAR')
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', positions)
    .setIndices(indices)
  if (options.normals) {
    const normals = accessor(
      document,
      'NORMAL',
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      'VEC3',
    )
    primitive.setAttribute('NORMAL', normals)
  }
  const mesh = document.createMesh('plane').addPrimitive(primitive)
  const node = document.createNode('plane-node').setMesh(mesh)
  if (options.translation) node.setTranslation(options.translation)
  const scene = document.createScene('scene').addChild(node)
  document.getRoot().setDefaultScene(scene)
  return { document, primitive, mesh, node }
}

function texture(document: Document) {
  return document
    .createTexture('map')
    .setImage(new Uint8Array([137, 80, 78, 71]))
    .setMimeType('image/png')
    .setURI('map.png')
}

describe('collectAoBakePlan', () => {
  it('uses world-space positions, computes missing normals and picks TEXCOORD_1', () => {
    const { document } = triangleDocument({ translation: [2, 3, 4] })
    const plan = collectAoBakePlan(document)

    expect(plan.uvSet).toBe(AO_UV_SET)
    expect(plan.entries).toHaveLength(1)
    const input = plan.inputs[0]!
    expect(Array.from(input.positions)).toEqual([2, 3, 4, 3, 3, 4, 2, 4, 4])
    expect(Array.from(input.normals.slice(0, 3))).toEqual([0, 0, 1])
    expect(Array.from(input.indices)).toEqual([0, 1, 2])
  })

  it('reports primitives it cannot bake instead of aborting the whole plan', () => {
    const { document, mesh } = triangleDocument()
    const lines = document
      .createPrimitive()
      .setMode(Primitive.Mode.LINES)
      .setAttribute('POSITION', accessor(document, 'line-pos', new Float32Array(6), 'VEC3'))
    mesh.addPrimitive(lines)
    const plan = collectAoBakePlan(document)

    expect(plan.entries).toHaveLength(1)
    expect(plan.skipped).toEqual(['plane[1]: not a triangle primitive'])
  })

  it('throws a dedicated error when there is nothing to bake', () => {
    const document = new Document()
    document.createScene('empty')
    expect(() => collectAoBakePlan(document)).toThrow(AoBakeError)
    expect(() => collectAoBakePlan(document)).toThrow(/no triangle geometry/i)
  })
})

describe('TEXCOORD_1 policy', () => {
  it('allows an existing occlusion texture on TEXCOORD_1', () => {
    const { document, primitive } = triangleDocument()
    const map = texture(document)
    const material = document.createMaterial('ao').setOcclusionTexture(map)
    material.getOcclusionTextureInfo()!.setTexCoord(1)
    primitive.setMaterial(material)

    expect(aoUvConflictReason(document)).toBeNull()
    expect(chooseAoUvSet(document)).toBe(1)
  })

  it('refuses TEXCOORD_1 when a non-occlusion texture already samples it', () => {
    const { document, primitive } = triangleDocument()
    const map = texture(document)
    const material = document.createMaterial('base').setBaseColorTexture(map)
    material.getBaseColorTextureInfo()!.setTexCoord(1)
    primitive.setMaterial(material)

    expect(aoUvConflictReason(document)).toContain('TEXCOORD_1')
    expect(() => chooseAoUvSet(document)).toThrow(AoBakeError)
    expect(() => collectAoBakePlan(document)).toThrow(/TEXCOORD_1/)
  })

  it('detects a conflicting texture inside a material extension', () => {
    const { document, primitive } = triangleDocument()
    const map = texture(document)
    const material = document.createMaterial('clearcoat')
    const clearcoat = document.createExtension(KHRMaterialsClearcoat).createClearcoat()
    clearcoat.setClearcoatTexture(map)
    clearcoat.getClearcoatTextureInfo()!.setTexCoord(1)
    material.setExtension('KHR_materials_clearcoat', clearcoat)
    primitive.setMaterial(material)

    expect(aoUvConflictReason(document)).toContain('TEXCOORD_1')
  })

  it('does not treat another UV set as a conflict', () => {
    const { document, primitive } = triangleDocument()
    const map = texture(document)
    const material = document.createMaterial('base').setBaseColorTexture(map)
    material.getBaseColorTextureInfo()!.setTexCoord(2)
    primitive.setMaterial(material)

    expect(aoUvConflictReason(document)).toBeNull()
    expect(chooseAoUvSet(document)).toBe(1)
  })
})

describe('hasBakeableGeometry', () => {
  it('detects triangle primitives and ignores empty documents', () => {
    const { document } = triangleDocument()
    expect(hasBakeableGeometry(document)).toBe(true)

    const empty = new Document()
    empty.createScene('empty')
    expect(hasBakeableGeometry(empty)).toBe(false)
  })

  it('ignores non-triangle primitives', () => {
    const document = new Document()
    const positions = accessor(document, 'pos', new Float32Array(6), 'VEC3')
    const primitive = document
      .createPrimitive()
      .setMode(Primitive.Mode.LINES)
      .setAttribute('POSITION', positions)
    const mesh = document.createMesh('lines').addPrimitive(primitive)
    document.createScene('scene').addChild(document.createNode('node').setMesh(mesh))
    expect(hasBakeableGeometry(document)).toBe(false)
  })
})
