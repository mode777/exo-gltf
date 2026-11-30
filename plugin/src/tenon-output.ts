/**
 * Validation and parsing for sandbox output.
 *
 * The sandbox is untrusted even after the source hash check: its GLB is
 * inspected before anything reaches three.js or the document. Only core
 * glTF plus the plugin's registered extensions are allowed, external URIs and
 * generator recipes are rejected, and size/structure caps are enforced.
 */

import type { Object3D } from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { SUPPORTED_EXTENSION_NAMES } from './extensions'
import { readDocumentJson } from './glb'
import { TENON_EXTENSION } from './tenon-extension'

export const TENON_OUTPUT_LIMITS = {
  glbBytes: 8 * 1024 * 1024,
  jsonBytes: 2 * 1024 * 1024,
  nodes: 20_000,
  meshes: 2_000,
  primitives: 10_000,
  triangles: 2_000_000,
  materials: 1_000,
  textures: 64,
  images: 64,
  accessors: 50_000,
  buffers: 1,
} as const

export interface TenonOutputStats {
  nodes: number
  meshes: number
  primitives: number
  triangles: number
  materials: number
  textures: number
  images: number
}

export type TenonOutputInspection =
  | { ok: true; stats: TenonOutputStats }
  | { ok: false; code: string; message: string }

function failure(code: string, message: string): TenonOutputInspection {
  return { ok: false, code, message }
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function findExtras(value: unknown, path: string, depth = 0): string | null {
  if (depth > 8 || value === null || typeof value !== 'object') return null
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) {
      const found = findExtras(entry, `${path}[${index}]`, depth + 1)
      if (found) return found
    }
    return null
  }
  const object = value as Record<string, unknown>
  if (Object.prototype.hasOwnProperty.call(object, 'extras')) return `${path}.extras`
  for (const [key, entry] of Object.entries(object)) {
    const found = findExtras(entry, path ? `${path}.${key}` : key, depth + 1)
    if (found) return found
  }
  return null
}

function triangleCount(json: Record<string, unknown>): number {
  const accessors = array(json.accessors)
  const meshes = array(json.meshes)
  let total = 0
  for (const meshRaw of meshes) {
    const mesh = record(meshRaw)
    if (!mesh) continue
    for (const primitiveRaw of array(mesh.primitives)) {
      const primitive = record(primitiveRaw)
      if (!primitive) continue
      if (primitive.mode !== undefined && primitive.mode !== 4) continue
      const indices = typeof primitive.indices === 'number' ? accessors[primitive.indices] : null
      const attributes = record(primitive.attributes)
      const position =
        attributes && typeof attributes.POSITION === 'number'
          ? accessors[attributes.POSITION]
          : null
      const source = record(indices) ?? record(position)
      const count = source && typeof source.count === 'number' ? source.count : 0
      total += Math.floor(count / 3)
    }
  }
  return total
}

/** Pure inspection of a generated glTF JSON object. */
export function inspectTenonOutputJson(json: Record<string, unknown>): TenonOutputInspection {
  const asset = record(json.asset)
  if (!asset || asset.version !== '2.0') {
    return failure('asset', 'The generated asset is not glTF 2.0.')
  }

  const extensionsUsed = array(json.extensionsUsed).filter(
    (entry): entry is string => typeof entry === 'string',
  )
  for (const name of extensionsUsed) {
    if (name === TENON_EXTENSION) {
      return failure('extension', 'The generated asset carries TENON_generator; generator output must not recurse.')
    }
    if (!SUPPORTED_EXTENSION_NAMES.has(name)) {
      return failure('extension', `The generated asset uses the unsupported extension "${name}".`)
    }
  }
  for (const name of array(json.extensionsRequired)) {
    if (typeof name !== 'string' || !SUPPORTED_EXTENSION_NAMES.has(name)) {
      return failure('extension', `The generated asset requires the unsupported extension "${String(name)}".`)
    }
  }

  const extras = findExtras(json, '')
  if (extras) {
    return failure('extras', `The generated asset contains extras at ${extras}.`)
  }

  const buffers = array(json.buffers)
  if (buffers.length > TENON_OUTPUT_LIMITS.buffers) {
    return failure('buffers', 'The generated asset has more than one buffer.')
  }
  for (const bufferRaw of buffers) {
    const buffer = record(bufferRaw)
    if (!buffer) return failure('buffers', 'The generated asset has a malformed buffer.')
    if (typeof buffer.uri === 'string' && !buffer.uri.startsWith('data:')) {
      return failure('external-uri', 'The generated asset references an external buffer.')
    }
    if (typeof buffer.byteLength === 'number' && buffer.byteLength > TENON_OUTPUT_LIMITS.glbBytes) {
      return failure('buffers', 'The generated asset declares an oversized buffer.')
    }
  }
  for (const imageRaw of array(json.images)) {
    const image = record(imageRaw)
    if (!image) return failure('images', 'The generated asset has a malformed image.')
    if (typeof image.uri === 'string' && !image.uri.startsWith('data:')) {
      return failure('external-uri', 'The generated asset references an external image.')
    }
  }

  const nodes = array(json.nodes)
  const meshes = array(json.meshes)
  const materials = array(json.materials)
  const textures = array(json.textures)
  const images = array(json.images)
  const accessors = array(json.accessors)
  const scenes = array(json.scenes)
  const animations = array(json.animations)
  let primitives = 0
  for (const meshRaw of meshes) {
    const mesh = record(meshRaw)
    if (mesh) primitives += array(mesh.primitives).length
  }
  const triangles = triangleCount(json)

  if (nodes.length > TENON_OUTPUT_LIMITS.nodes) {
    return failure('nodes', `The generated asset has ${nodes.length} nodes; the limit is ${TENON_OUTPUT_LIMITS.nodes}.`)
  }
  if (meshes.length > TENON_OUTPUT_LIMITS.meshes) {
    return failure('meshes', `The generated asset has ${meshes.length} meshes; the limit is ${TENON_OUTPUT_LIMITS.meshes}.`)
  }
  if (primitives > TENON_OUTPUT_LIMITS.primitives) {
    return failure(
      'primitives',
      `The generated asset has ${primitives} primitives; the limit is ${TENON_OUTPUT_LIMITS.primitives}.`,
    )
  }
  if (triangles > TENON_OUTPUT_LIMITS.triangles) {
    return failure(
      'triangles',
      `The generated asset has ${triangles} triangles; the limit is ${TENON_OUTPUT_LIMITS.triangles}.`,
    )
  }
  if (materials.length > TENON_OUTPUT_LIMITS.materials) {
    return failure('materials', 'The generated asset has too many materials.')
  }
  if (textures.length > TENON_OUTPUT_LIMITS.textures) {
    return failure('textures', 'The generated asset has too many textures.')
  }
  if (images.length > TENON_OUTPUT_LIMITS.images) {
    return failure('images', 'The generated asset has too many images.')
  }
  if (accessors.length > TENON_OUTPUT_LIMITS.accessors) {
    return failure('accessors', 'The generated asset has too many accessors.')
  }
  if (scenes.length === 0) {
    return failure('scene', 'The generated asset has no scene.')
  }
  if (typeof json.scene === 'number' && (json.scene < 0 || json.scene >= scenes.length)) {
    return failure('scene', 'The generated asset selects an invalid scene.')
  }
  if (animations.length > 0) {
    return failure('animations', 'The generated asset contains animations, which the ABI does not allow.')
  }

  return {
    ok: true,
    stats: {
      nodes: nodes.length,
      meshes: meshes.length,
      primitives,
      triangles,
      materials: materials.length,
      textures: textures.length,
      images: images.length,
    },
  }
}

/** Validates a sandbox GLB before parsing or previewing it. */
export function inspectTenonGlb(bytes: ArrayBuffer): TenonOutputInspection {
  if (bytes.byteLength > TENON_OUTPUT_LIMITS.glbBytes) {
    return failure(
      'output-size',
      `The generated asset is ${bytes.byteLength} bytes; the limit is ${TENON_OUTPUT_LIMITS.glbBytes}.`,
    )
  }
  let parsed: ReturnType<typeof readDocumentJson>
  try {
    parsed = readDocumentJson(bytes)
  } catch (error) {
    return failure(
      'invalid-glb',
      `The generated output is not a valid GLB: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (parsed.container !== 'glb') {
    return failure('invalid-glb', 'The generated output is not a binary glTF container.')
  }
  const jsonBytes = new TextEncoder().encode(JSON.stringify(parsed.json)).byteLength
  if (jsonBytes > TENON_OUTPUT_LIMITS.jsonBytes) {
    return failure('json-size', 'The generated asset has an oversized JSON chunk.')
  }
  return inspectTenonOutputJson(parsed.json)
}

/**
 * Parses a validated generated GLB into its single root `Object3D`. The
 * result is detached from the temporary scene so it can be added to the
 * TENON wrapper without inheriting the scene transform.
 */
export async function parseTenonPreview(bytes: ArrayBuffer): Promise<Object3D> {
  const loader = new GLTFLoader()
  const gltf = await new Promise<GLTF>((resolve, reject) => {
    loader.parse(bytes, '', resolve, reject)
  })
  const children = gltf.scene.children
  if (children.length !== 1) {
    throw new Error(`The generated scene has ${children.length} root objects; expected one.`)
  }
  const root = children[0]
  if (root.type === 'Scene') {
    throw new Error('The generated root is a Scene; the ABI requires an Object3D.')
  }
  root.removeFromParent()
  return root
}
