import { Document, Primitive, type TypedArray } from '@gltf-transform/core'
import { KHRMaterialsClearcoat } from '@gltf-transform/extensions'
import { describe, expect, it } from 'vitest'
import {
  AO_UV_SET,
  AoBakeError,
  aoUvConflictReason,
  buildGroundOccluder,
  chooseAoUvSet,
  collectAoBakePlan,
  hasBakeableGeometry,
  type AoBakePlan,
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

function worldBounds(plan: AoBakePlan) {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (const entry of plan.entries) {
    for (let index = 0; index + 2 < entry.positions.length; index += 3) {
      const x = entry.positions[index]!
      const y = entry.positions[index + 1]!
      const z = entry.positions[index + 2]!
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      minZ = Math.min(minZ, z)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
      maxZ = Math.max(maxZ, z)
    }
  }
  const sizeX = maxX - minX
  const sizeY = maxY - minY
  const sizeZ = maxZ - minZ
  const radius = Math.max(0.5 * Math.hypot(sizeX, sizeY, sizeZ), 0.001)
  return {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    radius,
    half: Math.max(sizeX, sizeZ, radius) * 25,
    y: minY - radius * 0.002,
  }
}

function expectGroundMatchesWorldBounds(plan: AoBakePlan): void {
  const bounds = worldBounds(plan)
  const ground = plan.groundOccluder
  expect(ground.name).toBe('AO ground plane')
  expect(ground.positions).toHaveLength(12)
  expect(Array.from(ground.indices)).toEqual([0, 2, 1, 0, 3, 2])

  const expectedX = [
    bounds.centerX - bounds.half,
    bounds.centerX + bounds.half,
    bounds.centerX + bounds.half,
    bounds.centerX - bounds.half,
  ]
  const expectedZ = [
    bounds.centerZ - bounds.half,
    bounds.centerZ - bounds.half,
    bounds.centerZ + bounds.half,
    bounds.centerZ + bounds.half,
  ]
  for (let vertex = 0; vertex < 4; vertex += 1) {
    expect(ground.positions[vertex * 3]).toBeCloseTo(expectedX[vertex]!, 4)
    expect(ground.positions[vertex * 3 + 1]).toBeCloseTo(bounds.y, 4)
    expect(ground.positions[vertex * 3 + 2]).toBeCloseTo(expectedZ[vertex]!, 4)
    expect(ground.normals[vertex * 3]).toBe(0)
    expect(ground.normals[vertex * 3 + 1]).toBe(1)
    expect(ground.normals[vertex * 3 + 2]).toBe(0)
  }

  // Both triangles wind upward; the studio disables culling, so this is a
  // convenience rather than a requirement for occlusion.
  for (const triangle of [
    [0, 2, 1],
    [0, 3, 2],
  ]) {
    const a = triangle[0]! * 3
    const b = triangle[1]! * 3
    const c = triangle[2]! * 3
    const abx = ground.positions[b]! - ground.positions[a]!
    const abz = ground.positions[b + 2]! - ground.positions[a + 2]!
    const acx = ground.positions[c]! - ground.positions[a]!
    const acz = ground.positions[c + 2]! - ground.positions[a + 2]!
    expect(abz * acx - abx * acz).toBeGreaterThan(0)
  }
}

describe('ground occluder', () => {
  it('derives a centred quad below the lowest world-space point', () => {
    const { document } = triangleDocument({ translation: [2, 3, 4] })
    const plan = collectAoBakePlan(document)

    expectGroundMatchesWorldBounds(plan)
    expect(plan.entries).toHaveLength(1)
    expect(plan.inputs).toHaveLength(1)
    expect(plan.inputs.some((input) => input.name === plan.groundOccluder.name)).toBe(false)
    expect(document.getRoot().listMeshes()).toHaveLength(1)
  })

  it('follows node translation, rotation and scale in world space', () => {
    const { document, node } = triangleDocument()
    node
      .setTranslation([10, -2, 4])
      .setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2])
      .setScale([2, 3, 4])
    const plan = collectAoBakePlan(document)

    expect(Array.from(plan.entries[0]!.positions)).toEqual([10, -2, 4, 10, -2, 2, 10, 1, 4])
    expectGroundMatchesWorldBounds(plan)
  })

  it('rejects an empty entry list', () => {
    expect(() => buildGroundOccluder([])).toThrow(/no triangle geometry/i)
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
