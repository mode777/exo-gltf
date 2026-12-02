import { Document, type TypedArray } from '@gltf-transform/core'
import { describe, expect, it } from 'vitest'
import { buildUvDocumentModel, uvTextureLabel } from './uv-model'

function accessor(
  document: Document,
  name: string,
  array: Float32Array | Uint32Array,
  type: 'VEC3' | 'VEC2' | 'SCALAR',
) {
  const buffer = document.getRoot().listBuffers()[0] ?? document.createBuffer('buffer')
  return document.createAccessor(name, buffer).setArray(array as TypedArray).setType(type)
}

function quadDocument(): Document {
  const document = new Document()
  const base = document
    .createTexture('Albedo')
    .setImage(Uint8Array.from([137, 80, 78, 71]))
    .setMimeType('image/png')
  const ao = document
    .createTexture('Baked ambient occlusion')
    .setImage(Uint8Array.from([137, 80, 78, 71, 1]))
    .setMimeType('image/png')
  const material = document
    .createMaterial('surface')
    .setBaseColorTexture(base)
    .setOcclusionTexture(ao)
    .setOcclusionStrength(1)
  material.getBaseColorTextureInfo()!.setTexCoord(0)
  material.getOcclusionTextureInfo()!.setTexCoord(1)

  const positions = new Float32Array([
    // quad A
    0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0,
    // quad B
    2, 0, 0, 3, 0, 0, 3, 1, 0, 2, 1, 0,
  ])
  const uv0 = new Float32Array([
    0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5,
    0.5, 0.5, 1, 0.5, 1, 1, 0.5, 1,
  ])
  const uv1 = new Float32Array([
    0.1, 0.1, 0.4, 0.1, 0.4, 0.4, 0.1, 0.4,
    0.6, 0.6, 0.9, 0.6, 0.9, 0.9, 0.6, 0.9,
  ])
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor(document, 'position', positions, 'VEC3'))
    .setAttribute('TEXCOORD_0', accessor(document, 'uv0', uv0, 'VEC2'))
    .setAttribute('TEXCOORD_1', accessor(document, 'uv1', uv1, 'VEC2'))
    .setIndices(accessor(document, 'indices', indices, 'SCALAR'))
    .setMaterial(material)
  document.createMesh('two-quads').addPrimitive(primitive)

  const noUv = document
    .createPrimitive()
    .setAttribute('POSITION', accessor(document, 'no-uv-pos', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3'))
    .setIndices(accessor(document, 'no-uv-idx', new Uint32Array([0, 1, 2]), 'SCALAR'))
  document.createMesh('no-uv').addPrimitive(noUv)
  document.createScene('scene').addChild(document.createNode('node').setMesh(document.getRoot().listMeshes()[0]!))
  return document
}

describe('UV document model', () => {
  it('lists every UV set with islands, edges and bounds', () => {
    const model = buildUvDocumentModel(quadDocument())
    expect(model.sets.map((set) => set.uvSet)).toEqual([0, 1])
    const [uv0, uv1] = model.sets
    expect(uv0!.triangles).toBe(4)
    expect(uv0!.islands).toBe(2)
    expect(uv0!.bounds).toEqual({ minU: 0, minV: 0, maxU: 1, maxV: 1 })
    expect(uv0!.area).toBeCloseTo(0.5)
    expect(uv0!.outsideTriangles).toBe(0)
    expect(uv0!.edges).toHaveLength(10)
    expect(uv0!.edges.filter((edge) => edge.boundary)).toHaveLength(8)
    expect(uv1!.triangles).toBe(4)
    expect(uv1!.islands).toBe(2)
    expect(uv1!.bounds.minU).toBeCloseTo(0.1)
    expect(model.totalTriangles).toBe(8)
    expect(model.skippedPrimitives).toBe(1)
  })

  it('finds base-color and occlusion textures with their UV sets', () => {
    const model = buildUvDocumentModel(quadDocument())
    expect(model.baseColorTextureId).not.toBeNull()
    expect(model.aoTextureId).not.toBeNull()
    expect(model.aoUvSet).toBe(1)
    expect(model.defaultTextureId).toBe(model.baseColorTextureId)
    expect(model.defaultUvSet).toBe(0)
    expect(model.textures).toHaveLength(2)
    const labels = model.textures.map(uvTextureLabel)
    expect(labels.some((label) => label.includes('base color'))).toBe(true)
    expect(labels.some((label) => label.includes('occlusion'))).toBe(true)
  })

  it('handles documents without textures or UVs', () => {
    const document = new Document()
    const primitive = document
      .createPrimitive()
      .setAttribute('POSITION', accessor(document, 'pos', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3'))
      .setIndices(accessor(document, 'idx', new Uint32Array([0, 1, 2]), 'SCALAR'))
    document.createMesh('plain').addPrimitive(primitive)

    const model = buildUvDocumentModel(document)
    expect(model.sets).toEqual([])
    expect(model.textures).toEqual([])
    expect(model.defaultTextureId).toBeNull()
    expect(model.aoTextureId).toBeNull()
    expect(model.skippedPrimitives).toBe(1)
    expect(model.totalTriangles).toBe(0)
  })
})
