import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, Primitive, type TypedArray } from '@gltf-transform/core'
import type { StudioResult, UnwrappedObject } from 'lightmap-studio'
import { describe, expect, it } from 'vitest'
import { applyAoBakeResult, collectAoBakePlan, type AoBakePlan } from './ao-bake'
import { parseDocument } from './document'
import { readDocumentJson } from './glb'
import {
  collectExternalReferences,
  prefetchReferences,
  type PrefetchResult,
} from './resources'
import { serializeDocument } from './serialization'

const root = fileURLToPath(new URL('..', import.meta.url))
const assets = join(root, 'test-assets')

function accessor(
  document: Document,
  name: string,
  array: Float32Array | Uint32Array,
  type: 'VEC3' | 'VEC2' | 'SCALAR',
) {
  const buffer = document.getRoot().listBuffers()[0] ?? document.createBuffer('buffer')
  return document.createAccessor(name, buffer).setArray(array as TypedArray).setType(type)
}

function litObject(overrides: Partial<UnwrappedObject> = {}): UnwrappedObject {
  return {
    name: 'plane[0]',
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0.1, 0.1, 0.9, 0.1, 0.5, 0.9, 0.2, 0.2]),
    indices: new Uint32Array([0, 1, 2, 3, 1, 2]),
    charts: new Uint32Array([0, 0, 0, 1]),
    xref: new Uint32Array([0, 1, 2, 0]),
    albedo: [0.8, 0.8, 0.8],
    triangleCount: 2,
    degenerateTriangleCount: 1,
    chartCount: 2,
    ...overrides,
  }
}

function studioResult(objects: UnwrappedObject[]): StudioResult {
  return {
    scene: {
      litObjects: objects,
      emissiveObjects: [],
      atlas: { width: 4, height: 4, chartCount: 2, utilization: 0.5, padding: 8, texelsPerUnit: 16 },
    },
    lightmap: new Float32Array(4 * 4 * 4).fill(0.75),
    width: 4,
    height: 4,
    channels: 4,
    stats: { mean: 0.75, min: 0.5, max: 1, nonBlackRatio: 1, litPixels: 16 },
    durationMs: 1,
    bounces: 1,
    objectCount: objects.length,
    triangleCount: objects.reduce((sum, object) => sum + object.triangleCount, 0),
  }
}

function png(): Uint8Array {
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])
}

/** Produces a valid unwrap stand-in from the source geometry (identity xref). */
function identityResult(plan: AoBakePlan): StudioResult {
  const objects = plan.entries.map((entry) => {
    const uv0 = entry.primitive.getAttribute('TEXCOORD_0')
    const uvs = new Float32Array(entry.vertexCount * 2)
    for (let vertex = 0; vertex < entry.vertexCount; vertex += 1) {
      const value = uv0?.getElement(vertex, [0, 0]) ?? [0.5, 0.5]
      uvs[vertex * 2] = Math.min(0.999, Math.max(0, value[0]!))
      uvs[vertex * 2 + 1] = Math.min(0.999, Math.max(0, value[1]!))
    }
    return {
      ...litObject(),
      name: entry.name,
      positions: entry.positions,
      normals: entry.normals,
      indices: entry.indices,
      uvs,
      charts: new Uint32Array(entry.vertexCount),
      xref: Uint32Array.from({ length: entry.vertexCount }, (_, index) => index),
      triangleCount: entry.triangleCount,
      degenerateTriangleCount: 0,
      chartCount: 1,
    }
  })
  return studioResult(objects)
}

function fixtureBytes(path: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(join(assets, path))) as Uint8Array<ArrayBuffer>
}

function fixtureReader(directory: string) {
  return {
    readFile: async (path: string, _encoding: 'binary'): Promise<{ bytes: ArrayBuffer }> => {
      const prefix = '/models/'
      if (!path.startsWith(prefix)) throw Object.assign(new Error('not found'), { code: 'not-found' })
      const bytes = readFileSync(join(assets, directory, path.slice(prefix.length)))
      const copy = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(copy).set(bytes)
      return { bytes: copy }
    },
  }
}

async function parsedFixture(directory: string, file: string) {
  const bytes = fixtureBytes(`${directory}/${file}`)
  const { json } = readDocumentJson(bytes.buffer as ArrayBuffer)
  const prefetch: PrefetchResult = await prefetchReferences(
    fixtureReader(directory),
    '/models',
    collectExternalReferences(json),
    { createObjectUrl: (buffer) => `blob:fake/${buffer.byteLength}` },
  )
  const parsed = await parseDocument(bytes, prefetch)
  if (!parsed.document) throw new Error(parsed.error ?? 'fixture did not parse')
  return parsed.document
}

function sceneDocument() {
  const document = new Document()
  const positions = accessor(
    document,
    'POSITION',
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    'VEC3',
  )
  const normals = accessor(
    document,
    'NORMAL',
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    'VEC3',
  )
  const uv0 = accessor(
    document,
    'TEXCOORD_0',
    new Float32Array([0, 0, 1, 0, 0, 1]),
    'VEC2',
  )
  const colors = accessor(
    document,
    'COLOR_0',
    new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    'VEC3',
  )
  const indices = accessor(document, 'indices', new Uint32Array([0, 1, 2]), 'SCALAR')
  const material = document.createMaterial('surface')
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', positions)
    .setAttribute('NORMAL', normals)
    .setAttribute('TEXCOORD_0', uv0)
    .setAttribute('COLOR_0', colors)
    .setIndices(indices)
    .setMaterial(material)
  const mesh = document.createMesh('plane').addPrimitive(primitive)
  const node = document.createNode('plane-node').setMesh(mesh)
  const scene = document.createScene('scene').addChild(node)
  document.getRoot().setDefaultScene(scene)
  return { document, primitive, mesh, node, material, positions }
}

describe('applyAoBakeResult', () => {
  it('leaves the bake-only ground occluder out of the document', () => {
    const { document } = sceneDocument()
    const plan = collectAoBakePlan(document)
    expect(plan.groundOccluder.positions).toHaveLength(12)

    const nodesBefore = document.getRoot().listNodes().length
    const meshesBefore = document.getRoot().listMeshes().length
    const materialsBefore = document.getRoot().listMaterials().length
    const outcome = applyAoBakeResult(document, plan, studioResult([litObject()]), png())

    expect(document.getRoot().listNodes()).toHaveLength(nodesBefore)
    expect(document.getRoot().listMeshes()).toHaveLength(meshesBefore)
    expect(document.getRoot().listMaterials()).toHaveLength(materialsBefore)
    expect(
      document
        .getRoot()
        .listNodes()
        .some((node) => node.getName().includes('ground')),
    ).toBe(false)
    expect(outcome.bakedPrimitives).toBe(1)
    expect(outcome.bakedTriangles).toBe(2)
    expect(outcome.droppedTriangles).toBe(1)
  })

  it('rebuilds attributes through xref, attaches AO on TEXCOORD_1 and round-trips', async () => {
    const { document, primitive, material } = sceneDocument()
    const plan = collectAoBakePlan(document)
    const object = litObject()
    const outcome = applyAoBakeResult(document, plan, studioResult([object]), png())

    expect(outcome.uvSet).toBe(1)
    expect(outcome.bakedTriangles).toBe(2)
    expect(outcome.droppedTriangles).toBe(1)

    expect(primitive.getAttribute('TEXCOORD_1')!.getCount()).toBe(4)
    expect(Array.from(primitive.getAttribute('TEXCOORD_1')!.getArray()!)).toEqual(
      Array.from(object.uvs),
    )
    expect(primitive.getAttribute('TEXCOORD_0')!.getCount()).toBe(4)
    expect(Array.from(primitive.getAttribute('TEXCOORD_0')!.getArray()!)).toEqual([
      0, 0, 1, 0, 0, 1, 0, 0,
    ])
    expect(Array.from(primitive.getAttribute('COLOR_0')!.getArray()!)).toEqual([
      1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0,
    ])
    expect(Array.from(primitive.getIndices()!.getArray()!)).toEqual([0, 1, 2, 3, 1, 2])

    expect(material.getOcclusionTexture()).not.toBeNull()
    expect(material.getOcclusionTextureInfo()!.getTexCoord()).toBe(1)
    expect(material.getOcclusionStrength()).toBe(1)
    expect(Array.from(material.getOcclusionTexture()!.getImage()!.subarray(0, 8))).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ])

    const content = await serializeDocument(document, { format: 'glb' })
    if (!('bytes' in content)) throw new Error('expected GLB bytes')
    const reopened = await parseDocument(new Uint8Array(content.bytes), {
      urls: new Map(),
      raw: new Map(),
      probes: [],
      missingBuffers: [],
    })
    expect(reopened.error).toBeNull()
    const reopenedPrimitive = reopened.document!.getRoot().listMeshes()[0]!.listPrimitives()[0]!
    expect(reopenedPrimitive.getAttribute('TEXCOORD_1')).not.toBeNull()
    expect(reopenedPrimitive.getAttribute('TEXCOORD_0')).not.toBeNull()
    expect(
      reopened.document!.getRoot().listMaterials()[0]!.getOcclusionTextureInfo()!.getTexCoord(),
    ).toBe(1)
  })

  it('copies morph targets through xref', () => {
    const { document, primitive } = sceneDocument()
    const target = document.createPrimitiveTarget('bend')
    target.setAttribute(
      'POSITION',
      accessor(document, 'target-pos', new Float32Array([0, 0, 1, 0, 0, 2, 0, 0, 3]), 'VEC3'),
    )
    primitive.addTarget(target)

    const plan = collectAoBakePlan(document)
    applyAoBakeResult(document, plan, studioResult([litObject()]), png())

    const copied = primitive.listTargets()[0]!.getAttribute('POSITION')!
    expect(copied.getCount()).toBe(4)
    expect(Array.from(copied.getArray()!)).toEqual([0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 1])
  })

  it('clones a material that is shared with an unbaked primitive', () => {
    const { document, mesh } = sceneDocument()
    const line = document
      .createPrimitive()
      .setMode(Primitive.Mode.LINES)
      .setAttribute('POSITION', accessor(document, 'line-pos', new Float32Array(6), 'VEC3'))
      .setMaterial(mesh.listPrimitives()[0]!.getMaterial())
    mesh.addPrimitive(line)
    const before = mesh.listPrimitives()[0]!.getMaterial()

    const plan = collectAoBakePlan(document)
    applyAoBakeResult(document, plan, studioResult([litObject()]), png())

    const bakedMaterial = mesh.listPrimitives()[0]!.getMaterial()
    const unbakedMaterial = mesh.listPrimitives()[1]!.getMaterial()
    expect(bakedMaterial).not.toBe(before)
    expect(unbakedMaterial).toBe(before)
    expect(bakedMaterial!.getOcclusionTexture()).not.toBeNull()
    expect(unbakedMaterial!.getOcclusionTexture()).toBeNull()
  })

  it('bakes each node instance of a shared mesh separately', () => {
    const { document, node, mesh } = sceneDocument()
    const second = document.createNode('second').setMesh(mesh).setTranslation([5, 0, 0])
    document.getRoot().getDefaultScene()!.addChild(second)

    const plan = collectAoBakePlan(document)
    expect(plan.entries).toHaveLength(2)
    const secondObject = litObject({
      uvs: new Float32Array([0.2, 0.2, 0.8, 0.2, 0.4, 0.8, 0.3, 0.3]),
    })
    applyAoBakeResult(document, plan, studioResult([litObject(), secondObject]), png())

    const firstMesh = node.getMesh()!
    const secondMesh = second.getMesh()!
    expect(firstMesh).not.toBe(secondMesh)
    expect(document.getRoot().listMeshes()).toHaveLength(2)
    expect(Array.from(firstMesh.listPrimitives()[0]!.getAttribute('TEXCOORD_1')!.getArray()!)).toEqual(
      Array.from(litObject().uvs),
    )
    expect(
      Array.from(secondMesh.listPrimitives()[0]!.getAttribute('TEXCOORD_1')!.getArray()!),
    ).toEqual(Array.from(secondObject.uvs))
  })

  it('bakes and self-contains a .gltf with an external buffer and image', async () => {
    const document = await parsedFixture('box-textured', 'BoxTextured.gltf')
    const plan = collectAoBakePlan(document)
    applyAoBakeResult(document, plan, identityResult(plan), png())

    const content = await serializeDocument(document, {
      format: 'gltf',
      embedResources: true,
    })
    if (!('text' in content)) throw new Error('expected text content')
    const json = JSON.parse(content.text) as {
      buffers: Array<{ uri?: string }>
      images: Array<{ uri?: string }>
      materials: Array<{ occlusionTexture?: { texCoord?: number } }>
      meshes: Array<{ primitives: Array<{ attributes: Record<string, number> }> }>
    }
    expect(json.buffers.every((buffer) => buffer.uri?.startsWith('data:'))).toBe(true)
    expect(json.images.every((image) => image.uri?.startsWith('data:'))).toBe(true)
    expect(json.materials[0]!.occlusionTexture?.texCoord).toBe(1)
    expect(json.meshes[0]!.primitives[0]!.attributes.TEXCOORD_1).toBeDefined()
    expect(json.meshes[0]!.primitives[0]!.attributes.TEXCOORD_0).toBeDefined()

    const reopened = await parseDocument(
      new TextEncoder().encode(content.text) as Uint8Array<ArrayBuffer>,
      { urls: new Map(), raw: new Map(), probes: [], missingBuffers: [] },
    )
    expect(reopened.error).toBeNull()
    expect(
      reopened.document!.getRoot().listMaterials()[0]!.getOcclusionTextureInfo()!.getTexCoord(),
    ).toBe(1)
    expect(
      reopened.document!.getRoot().listMeshes()[0]!.listPrimitives()[0]!.getAttribute('TEXCOORD_1'),
    ).not.toBeNull()
  })

  it('bakes and reopens a GLB fixture with embedded AO', async () => {
    const document = await parsedFixture('damaged-helmet', 'DamagedHelmet.glb')
    const plan = collectAoBakePlan(document)
    applyAoBakeResult(document, plan, identityResult(plan), png())

    const content = await serializeDocument(document, { format: 'glb' })
    if (!('bytes' in content)) throw new Error('expected GLB bytes')
    const reopened = await parseDocument(new Uint8Array(content.bytes), {
      urls: new Map(),
      raw: new Map(),
      probes: [],
      missingBuffers: [],
    })
    expect(reopened.error).toBeNull()
    const root = reopened.document!.getRoot()
    expect(root.listMaterials().some((material) => material.getOcclusionTexture() !== null)).toBe(
      true,
    )
    expect(
      root
        .listMeshes()
        .some((mesh) =>
          mesh.listPrimitives().some((primitive) => primitive.getAttribute('TEXCOORD_1') !== null),
        ),
    ).toBe(true)
  })

  it('disposes the previous AO texture when nothing else uses it', () => {
    const { document, material } = sceneDocument()
    const old = document
      .createTexture('old AO')
      .setImage(Uint8Array.from([1, 2, 3]))
      .setMimeType('image/png')
    material.setOcclusionTexture(old)
    material.getOcclusionTextureInfo()!.setTexCoord(1)

    const plan = collectAoBakePlan(document)
    applyAoBakeResult(document, plan, studioResult([litObject()]), png())

    const textures = document.getRoot().listTextures()
    expect(textures).not.toContain(old)
    expect(textures).toHaveLength(1)
    expect(material.getOcclusionTexture()).toBe(textures[0])
  })
})
