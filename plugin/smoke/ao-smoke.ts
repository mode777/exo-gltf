/**
 * Headless bake/export smoke. Builds a small L-shaped scene, runs the real
 * document extraction -> lightmap-studio bake -> glTF write-back -> save path,
 * and reports structural assertions in the DOM for chrome-headless-shell
 * --dump-dom.
 */

import { Document, type TypedArray } from '@gltf-transform/core'
import { applyAoBakeResult, collectAoBakePlan } from '../src/ao-bake'
import { aoPixels, encodeGrayscalePng } from '../src/ao-png'
import { bakeAo } from '../src/ao-studio'
import { parseDocument } from '../src/document'
import { serializeDocument } from '../src/serialization'

function accessor(
  document: Document,
  name: string,
  array: Float32Array | Uint32Array,
  type: 'VEC3' | 'VEC2' | 'SCALAR',
) {
  const buffer = document.getRoot().listBuffers()[0] ?? document.createBuffer('buffer')
  return document.createAccessor(name, buffer).setArray(array as TypedArray).setType(type)
}

function quad(
  document: Document,
  name: string,
  positions: number[],
  uv: number[],
  indices: number[],
  material: ReturnType<Document['createMaterial']>,
) {
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor(document, `${name}-pos`, new Float32Array(positions), 'VEC3'))
    .setAttribute('TEXCOORD_0', accessor(document, `${name}-uv`, new Float32Array(uv), 'VEC2'))
    .setIndices(accessor(document, `${name}-idx`, new Uint32Array(indices), 'SCALAR'))
    .setMaterial(material)
  const normals = new Float32Array(positions.length)
  for (let index = 0; index < normals.length; index += 3) normals[index + 1] = 1
  primitive.setAttribute('NORMAL', accessor(document, `${name}-nrm`, normals, 'VEC3'))
  return document.createMesh(name).addPrimitive(primitive)
}

function buildDocument(): Document {
  const document = new Document()
  const png = encodeGrayscalePng(Uint8Array.from([220]), 1, 1)
  const texture = document
    .createTexture('base')
    .setImage(png)
    .setMimeType('image/png')
  const material = document
    .createMaterial('surface')
    .setBaseColorTexture(texture)
    .setBaseColorFactor([0.8, 0.8, 0.8, 1])
  material.getBaseColorTextureInfo()!.setTexCoord(0)

  const floor = quad(
    document,
    'floor',
    [-2, 0, -2, 2, 0, -2, 2, 0, 2, -2, 0, 2],
    [0, 0, 1, 0, 1, 1, 0, 1],
    [0, 1, 2, 0, 2, 3],
    material,
  )
  const wall = quad(
    document,
    'wall',
    [-2, 0, -2, 2, 0, -2, 2, 2, -2, -2, 2, -2],
    [0, 0, 1, 0, 1, 1, 0, 1],
    [0, 1, 2, 0, 2, 3],
    material,
  )
  const scene = document.createScene('room')
  scene.addChild(document.createNode('floor-node').setMesh(floor))
  scene.addChild(document.createNode('wall-node').setMesh(wall))
  document.getRoot().setDefaultScene(scene)
  return document
}

function emptyResources() {
  return { urls: new Map(), raw: new Map(), probes: [], missingBuffers: [] }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function glbJson(bytes: Uint8Array): Record<string, unknown> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert(view.getUint32(0, true) === 0x46546c67, 'not a GLB')
  const length = view.getUint32(12, true)
  const type = view.getUint32(16, true)
  assert(type === 0x4e4f534a, 'no JSON chunk')
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as Record<
    string,
    unknown
  >
}

async function run(): Promise<Record<string, unknown>> {
  const document = buildDocument()
  const source = await serializeDocument(document, { format: 'glb' })
  assert('bytes' in source, 'source GLB missing')
  const parsed = await parseDocument(new Uint8Array(source.bytes), emptyResources())
  assert(parsed.error === null && parsed.document, `source parse failed: ${parsed.error}`)

  const plan = collectAoBakePlan(parsed.document)
  assert(plan.uvSet === 1, `expected TEXCOORD_1, got ${plan.uvSet}`)
  assert(plan.entries.length === 2, `expected 2 entries, got ${plan.entries.length}`)

  const result = await bakeAo(plan.inputs, {
    settings: { quality: 'draft', texelsPerUnit: 16, padding: 8 },
    signal: new AbortController().signal,
    onProgress: () => undefined,
  })
  assert(result.lightmap.length === result.width * result.height * 4, 'lightmap size mismatch')
  assert(
    result.scene.atlas.texelsPerUnit === 16,
    `expected 16 texels/unit, got ${result.scene.atlas.texelsPerUnit}`,
  )

  const pixels = aoPixels(result.lightmap, result.width, result.height)
  const aoPng = encodeGrayscalePng(pixels, result.width, result.height)
  const outcome = applyAoBakeResult(parsed.document, plan, result, aoPng)
  assert(outcome.uvSet === 1, 'apply did not use TEXCOORD_1')

  const saved = await serializeDocument(parsed.document, { format: 'glb' })
  assert('bytes' in saved, 'saved GLB missing')
  const json = glbJson(new Uint8Array(saved.bytes))
  const materials = (json.materials ?? []) as Array<{
    occlusionTexture?: { texCoord?: number }
  }>
  assert(materials.length > 0, 'no materials')
  assert(
    materials.every((material) => material.occlusionTexture?.texCoord === 1),
    'occlusionTexture is not on TEXCOORD_1',
  )
  const meshes = (json.meshes ?? []) as Array<{
    primitives: Array<{ attributes: Record<string, number> }>
  }>
  assert(
    meshes.every((mesh) =>
      mesh.primitives.every(
        (primitive) =>
          primitive.attributes.TEXCOORD_1 !== undefined &&
          primitive.attributes.TEXCOORD_0 !== undefined,
      ),
    ),
    'TEXCOORD_0/TEXCOORD_1 missing from a baked primitive',
  )
  assert(((json.images ?? []) as unknown[]).length >= 2, 'AO image is not embedded')

  const reopened = await parseDocument(new Uint8Array(saved.bytes), emptyResources())
  assert(reopened.error === null && reopened.document, `saved GLB reparse failed`)
  const reopenedMaterial = reopened.document.getRoot().listMaterials()[0]!
  assert(
    reopenedMaterial.getOcclusionTextureInfo()?.getTexCoord() === 1,
    'reopened AO texCoord is not 1',
  )

  const gltf = await serializeDocument(parsed.document, {
    format: 'gltf',
    embedResources: true,
  })
  assert('text' in gltf, 'saved glTF missing')
  const gltfJson = JSON.parse(gltf.text) as {
    buffers?: Array<{ uri?: string }>
    images?: Array<{ uri?: string }>
  }
  assert(
    (gltfJson.buffers ?? []).every((buffer) => buffer.uri?.startsWith('data:')),
    '.gltf buffer was not embedded',
  )
  assert(
    (gltfJson.images ?? []).every((image) => image.uri?.startsWith('data:')),
    '.gltf image was not embedded',
  )

  return {
    ok: true,
    atlas: `${result.width}x${result.height}`,
    texelsPerUnit: result.scene.atlas.texelsPerUnit,
    triangles: outcome.bakedTriangles,
    dropped: outcome.droppedTriangles,
    charts: outcome.atlas.chartCount,
    uvSet: outcome.uvSet,
    glbBytes: saved.bytes.byteLength,
    gltfBytes: gltf.text.length,
    images: ((json.images ?? []) as unknown[]).length,
  }
}

const target = document.getElementById('result')!
run()
  .then((result) => {
    target.textContent = JSON.stringify(result)
  })
  .catch((error) => {
    target.textContent = JSON.stringify({
      ok: false,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    })
  })
