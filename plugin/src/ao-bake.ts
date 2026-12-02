/**
 * Ambient-occlusion document model.
 *
 * The bake operates on the editable gltf-transform document, not on the
 * three.js viewport: extraction applies node world transforms for the
 * lightmapper, and write-back rebuilds the primitive through the unwrap's
 * vertex mapping while keeping local-space attributes untouched.
 */

import {
  Accessor,
  Document,
  Material,
  Mesh,
  Node,
  Primitive,
  Property,
  TextureInfo,
  type TypedArray,
  type TypedArrayConstructor,
  type mat4,
} from '@gltf-transform/core'
import type { MeshInput, OccluderMeshInput, StudioResult, UnwrappedObject, Vec3 } from 'lightmap-studio'

/** The AO atlas always occupies TEXCOORD_1 (see D-23). */
export const AO_UV_SET = 1

export type AoBakeErrorCode = 'empty' | 'invalid-geometry' | 'invalid-result' | 'uv-conflict'

export class AoBakeError extends Error {
  constructor(
    readonly code: AoBakeErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'AoBakeError'
  }
}

export interface AoBakeSettings {
  quality: 'draft' | 'preview' | 'final'
  /** Atlas density in texels per world unit (glTF meters). */
  texelsPerUnit: number
  padding: number
}

export interface AoEntry {
  name: string
  node: Node
  mesh: Mesh
  primitive: Primitive
  material: Material | null
  /** World-space positions for the lightmapper. */
  positions: Float32Array
  /** World-space normals for the lightmapper. */
  normals: Float32Array
  indices: Uint32Array
  vertexCount: number
  triangleCount: number
}

export interface AoBakePlan {
  entries: AoEntry[]
  inputs: MeshInput[]
  /** Texture-coordinate set shared by every baked primitive (always 1). */
  uvSet: number
  /** Bake-only ground quad derived from the plan's world-space bounds. */
  groundOccluder: OccluderMeshInput
  /** Geometry that could not be baked, with a human-readable reason. */
  skipped: string[]
}

export interface AoBakeOutcome {
  bakedPrimitives: number
  bakedTriangles: number
  droppedTriangles: number
  uvSet: number
  materialCount: number
  atlas: StudioResult['scene']['atlas']
  stats: StudioResult['stats']
  skipped: string[]
}

function rootOf(document: Document) {
  return document.getRoot()
}

function triangleCount(indices: Uint32Array): number {
  return Math.floor(indices.length / 3)
}

/** True when the document has at least one triangle primitive with positions. */
export function hasBakeableGeometry(document: Document): boolean {
  for (const node of sceneNodes(document)) {
    const mesh = node.getMesh()
    if (!mesh) continue
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMode() !== Primitive.Mode.TRIANGLES) continue
      const position = primitive.getAttribute('POSITION')
      if (position && position.getCount() >= 3) return true
    }
  }
  return false
}

function sceneNodes(document: Document): Node[] {
  const root = rootOf(document)
  const scene = root.getDefaultScene() ?? root.listScenes()[0] ?? null
  const nodes: Node[] = []
  if (scene) {
    scene.traverse((node) => {
      nodes.push(node)
    })
    return nodes
  }
  // A document without scenes can still be browsed; use every mesh node.
  root.listNodes().forEach((node) => {
    if (node.getMesh()) nodes.push(node)
  })
  return nodes
}

function collectTextureInfos(document: Document): TextureInfo[] {
  const graph = document.getGraph()
  const seen = new Set<Property>()
  const infos: TextureInfo[] = []
  const visit = (property: Property): void => {
    if (seen.has(property)) return
    seen.add(property)
    for (const edge of graph.listChildEdges(property)) {
      const child = edge.getChild()
      if (child instanceof TextureInfo) infos.push(child)
      if (child instanceof Property) visit(child)
    }
  }
  for (const material of rootOf(document).listMaterials()) visit(material)
  return infos
}

function occlusionTextureInfos(document: Document): Set<TextureInfo> {
  return new Set(
    rootOf(document)
      .listMaterials()
      .map((material) => material.getOcclusionTextureInfo())
      .filter((info): info is TextureInfo => info !== null),
  )
}

/**
 * Explains why `TEXCOORD_1` cannot be used for AO, if a non-occlusion texture
 * already samples it. Existing AO on TEXCOORD_1 is not a conflict: it is the
 * slot a re-bake replaces.
 */
export function aoUvConflictReason(document: Document): string | null {
  const occlusionInfos = occlusionTextureInfos(document)
  for (const info of collectTextureInfos(document)) {
    if (occlusionInfos.has(info)) continue
    if (info.getTexCoord() === AO_UV_SET) {
      return 'TEXCOORD_1 is already used by another texture; baking would overwrite its coordinates.'
    }
  }
  return null
}

export function chooseAoUvSet(document: Document): number {
  const conflict = aoUvConflictReason(document)
  if (conflict) throw new AoBakeError('uv-conflict', conflict)
  return AO_UV_SET
}

function worldPoint(matrix: mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  ]
}

/**
 * Inverse-transpose of the upper 3x3, matching three.js
 * `Matrix3.getNormalMatrix`. Falls back to the upper 3x3 when the node has a
 * non-invertible transform.
 */
function normalMatrix(matrix: mat4): number[] {
  const a = matrix[0]
  const b = matrix[1]
  const c = matrix[2]
  const d = matrix[4]
  const e = matrix[5]
  const f = matrix[6]
  const g = matrix[8]
  const h = matrix[9]
  const i = matrix[10]
  const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e)
  if (Math.abs(det) < 1e-12) return [a, b, c, d, e, f, g, h, i]
  const inverse = 1 / det
  // Cofactor matrix, already transposed into the normal matrix.
  return [
    (e * i - f * h) * inverse,
    (c * h - b * i) * inverse,
    (b * f - c * e) * inverse,
    (f * g - d * i) * inverse,
    (a * i - c * g) * inverse,
    (c * d - a * f) * inverse,
    (d * h - e * g) * inverse,
    (b * g - a * h) * inverse,
    (a * e - b * d) * inverse,
  ]
}

function transformNormal(normal: number[], x: number, y: number, z: number): [number, number, number] {
  const nx = normal[0] * x + normal[1] * y + normal[2] * z
  const ny = normal[3] * x + normal[4] * y + normal[5] * z
  const nz = normal[6] * x + normal[7] * y + normal[8] * z
  const length = Math.hypot(nx, ny, nz)
  if (!Number.isFinite(length) || length < 1e-12) return [0, 1, 0]
  return [nx / length, ny / length, nz / length]
}

function computeVertexNormals(
  positions: Float32Array,
  indices: Uint32Array,
  vertexCount: number,
): Float32Array {
  const normals = new Float32Array(vertexCount * 3)
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const ia = indices[index]!
    const ib = indices[index + 1]!
    const ic = indices[index + 2]!
    const ax = positions[ia * 3]!
    const ay = positions[ia * 3 + 1]!
    const az = positions[ia * 3 + 2]!
    const bx = positions[ib * 3]!
    const by = positions[ib * 3 + 1]!
    const bz = positions[ib * 3 + 2]!
    const cx = positions[ic * 3]!
    const cy = positions[ic * 3 + 1]!
    const cz = positions[ic * 3 + 2]!
    const e1x = bx - ax
    const e1y = by - ay
    const e1z = bz - az
    const e2x = cx - ax
    const e2y = cy - ay
    const e2z = cz - az
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x
    normals[ia * 3] += nx
    normals[ia * 3 + 1] += ny
    normals[ia * 3 + 2] += nz
    normals[ib * 3] += nx
    normals[ib * 3 + 1] += ny
    normals[ib * 3 + 2] += nz
    normals[ic * 3] += nx
    normals[ic * 3 + 1] += ny
    normals[ic * 3 + 2] += nz
  }
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const x = normals[vertex * 3]!
    const y = normals[vertex * 3 + 1]!
    const z = normals[vertex * 3 + 2]!
    const length = Math.hypot(x, y, z)
    if (length < 1e-12) {
      normals[vertex * 3] = 0
      normals[vertex * 3 + 1] = 1
      normals[vertex * 3 + 2] = 0
    } else {
      normals[vertex * 3] = x / length
      normals[vertex * 3 + 1] = y / length
      normals[vertex * 3 + 2] = z / length
    }
  }
  return normals
}

function primitiveName(mesh: Mesh, index: number): string {
  const meshName = mesh.getName() || 'mesh'
  return `${meshName}[${index}]`
}

function readIndices(primitive: Primitive, vertexCount: number, label: string): Uint32Array {
  const accessor = primitive.getIndices()
  if (!accessor) {
    const count = vertexCount - (vertexCount % 3)
    if (count < 3) throw new AoBakeError('invalid-geometry', `${label} has fewer than three vertices`)
    const indices = new Uint32Array(count)
    for (let index = 0; index < count; index += 1) indices[index] = index
    return indices
  }
  const count = accessor.getCount() - (accessor.getCount() % 3)
  if (count < 3) throw new AoBakeError('invalid-geometry', `${label} has fewer than three indices`)
  const indices = new Uint32Array(count)
  for (let index = 0; index < count; index += 1) {
    const value = accessor.getScalar(index)
    if (!Number.isInteger(value) || value < 0 || value >= vertexCount) {
      throw new AoBakeError('invalid-geometry', `${label} has an out-of-range index`)
    }
    indices[index] = value
  }
  return indices
}

function baseColor(material: Material | null): Vec3 {
  if (!material) return [0.8, 0.8, 0.8]
  const factor = material.getBaseColorFactor()
  return [factor[0], factor[1], factor[2]]
}

/**
 * Bake-only ground plane derived from the same world-space positions as the
 * bake inputs. It matches the preview stage's placement (D-28): just below the
 * lowest point, centred on the bounds, and sized from the asset. The plane is
 * never written to the document.
 */
export function buildGroundOccluder(entries: readonly AoEntry[]): OccluderMeshInput {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (const entry of entries) {
    const positions = entry.positions
    for (let index = 0; index + 2 < positions.length; index += 3) {
      const x = positions[index]!
      const y = positions[index + 1]!
      const z = positions[index + 2]!
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (z < minZ) minZ = z
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
      if (z > maxZ) maxZ = z
    }
  }
  if (!Number.isFinite(minX)) {
    throw new AoBakeError('empty', 'The document has no triangle geometry that can be baked.')
  }

  const sizeX = maxX - minX
  const sizeY = maxY - minY
  const sizeZ = maxZ - minZ
  const radius = Math.max(0.5 * Math.hypot(sizeX, sizeY, sizeZ), 0.001)
  const centerX = (minX + maxX) / 2
  const centerZ = (minZ + maxZ) / 2
  const half = Math.max(sizeX, sizeZ, radius) * 25
  const y = minY - radius * 0.002

  const positions = new Float32Array([
    centerX - half,
    y,
    centerZ - half,
    centerX + half,
    y,
    centerZ - half,
    centerX + half,
    y,
    centerZ + half,
    centerX - half,
    y,
    centerZ + half,
  ])
  const normals = new Float32Array(12)
  for (let index = 1; index < normals.length; index += 3) normals[index] = 1

  return {
    name: 'AO ground plane',
    positions,
    normals,
    // Upward-facing winding. The studio disables face culling, so the quad is
    // a valid occluder from either side regardless.
    indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
  }
}

/** Builds lightmapper inputs and the write-back bookkeeping from a document. */
export function collectAoBakePlan(document: Document): AoBakePlan {
  const entries: AoEntry[] = []
  const inputs: MeshInput[] = []
  const skipped: string[] = []

  for (const node of sceneNodes(document)) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const world = node.getWorldMatrix()
    const normal = normalMatrix(world)
    mesh.listPrimitives().forEach((primitive, primitiveIndex) => {
      const label = primitiveName(mesh, primitiveIndex)
      if (primitive.getMode() !== Primitive.Mode.TRIANGLES) {
        skipped.push(`${label}: not a triangle primitive`)
        return
      }
      const position = primitive.getAttribute('POSITION')
      if (!position) {
        skipped.push(`${label}: missing POSITION`)
        return
      }
      const vertexCount = position.getCount()
      if (vertexCount < 3) {
        skipped.push(`${label}: fewer than three vertices`)
        return
      }

      let indices: Uint32Array
      try {
        indices = readIndices(primitive, vertexCount, label)
      } catch (error) {
        skipped.push(error instanceof Error ? error.message : String(error))
        return
      }

      const localPositions = new Float32Array(vertexCount * 3)
      const positions = new Float32Array(vertexCount * 3)
      for (let vertex = 0; vertex < vertexCount; vertex += 1) {
        const value = position.getElement(vertex, [0, 0, 0])
        localPositions[vertex * 3] = value[0]!
        localPositions[vertex * 3 + 1] = value[1]!
        localPositions[vertex * 3 + 2] = value[2]!
        const point = worldPoint(world, value[0]!, value[1]!, value[2]!)
        positions[vertex * 3] = point[0]
        positions[vertex * 3 + 1] = point[1]
        positions[vertex * 3 + 2] = point[2]
      }

      const normalAccessor = primitive.getAttribute('NORMAL')
      const localNormals = normalAccessor
        ? (() => {
            const values = new Float32Array(vertexCount * 3)
            for (let vertex = 0; vertex < vertexCount; vertex += 1) {
              const value = normalAccessor.getElement(vertex, [0, 0, 0])
              values[vertex * 3] = value[0]!
              values[vertex * 3 + 1] = value[1]!
              values[vertex * 3 + 2] = value[2]!
            }
            return values
          })()
        : computeVertexNormals(localPositions, indices, vertexCount)
      const normals = new Float32Array(vertexCount * 3)
      for (let vertex = 0; vertex < vertexCount; vertex += 1) {
        const value = transformNormal(
          normal,
          localNormals[vertex * 3]!,
          localNormals[vertex * 3 + 1]!,
          localNormals[vertex * 3 + 2]!,
        )
        normals[vertex * 3] = value[0]
        normals[vertex * 3 + 1] = value[1]
        normals[vertex * 3 + 2] = value[2]
      }

      const material = primitive.getMaterial()
      const entry: AoEntry = {
        name: label,
        node,
        mesh,
        primitive,
        material,
        positions,
        normals,
        indices,
        vertexCount,
        triangleCount: triangleCount(indices),
      }
      entries.push(entry)
      inputs.push({
        name: label,
        positions,
        normals,
        indices,
        albedo: baseColor(material),
      })
    })
  }

  if (entries.length === 0) {
    throw new AoBakeError('empty', 'The document has no triangle geometry that can be baked.')
  }

  return { entries, inputs, uvSet: chooseAoUvSet(document), skipped, groundOccluder: buildGroundOccluder(entries) }
}

type AttributeType = ReturnType<Accessor['getType']>

interface RebuiltAttribute {
  semantic: string
  array: TypedArray
  type: AttributeType
  normalized: boolean
}

interface RebuiltPrimitive {
  entry: AoEntry
  attributes: RebuiltAttribute[]
  targets: RebuiltAttribute[][]
  indices: Uint32Array
}

function cloneArrayByXref(
  accessor: Accessor,
  xref: Uint32Array,
  outputCount: number,
): TypedArray {
  const source = accessor.getArray()
  if (!source) throw new AoBakeError('invalid-geometry', 'A primitive attribute has no data.')
  const itemSize = accessor.getElementSize()
  const required = accessor.getCount() * itemSize
  if (source.length < required) {
    throw new AoBakeError('invalid-geometry', 'A primitive attribute is shorter than its declared count.')
  }
  const Ctor = source.constructor as TypedArrayConstructor
  const target = new Ctor(outputCount * itemSize) as TypedArray
  for (let vertex = 0; vertex < outputCount; vertex += 1) {
    const sourceVertex = xref[vertex]!
    if (sourceVertex >= accessor.getCount()) {
      throw new AoBakeError('invalid-result', 'The unwrap xref points outside the source primitive.')
    }
    for (let component = 0; component < itemSize; component += 1) {
      target[vertex * itemSize + component] = source[sourceVertex * itemSize + component]!
    }
  }
  return target
}

function preparePrimitive(
  entry: AoEntry,
  unwrapped: UnwrappedObject,
  uvSet: number,
): RebuiltPrimitive {
  const outputCount = Math.floor(unwrapped.positions.length / 3)
  if (outputCount <= 0) {
    throw new AoBakeError('invalid-result', `${entry.name}: the unwrap returned no vertices.`)
  }
  if (unwrapped.uvs.length !== outputCount * 2) {
    throw new AoBakeError('invalid-result', `${entry.name}: the unwrap returned malformed UVs.`)
  }
  if (unwrapped.xref.length !== outputCount) {
    throw new AoBakeError('invalid-result', `${entry.name}: the unwrap returned an incomplete xref.`)
  }
  for (const index of unwrapped.indices) {
    if (index >= outputCount) {
      throw new AoBakeError('invalid-result', `${entry.name}: the unwrap returned an out-of-range index.`)
    }
  }

  const uvSemantic = `TEXCOORD_${uvSet}`
  const attributes: RebuiltAttribute[] = []
  for (const semantic of entry.primitive.listSemantics()) {
    if (semantic === uvSemantic) continue
    const accessor = entry.primitive.getAttribute(semantic)
    if (!accessor) continue
    attributes.push({
      semantic,
      array: cloneArrayByXref(accessor, unwrapped.xref, outputCount),
      type: accessor.getType(),
      normalized: accessor.getNormalized(),
    })
  }
  attributes.push({
    semantic: uvSemantic,
    array: new Float32Array(unwrapped.uvs),
    type: Accessor.Type.VEC2,
    normalized: false,
  })

  const targets = entry.primitive.listTargets().map((target) => {
    const targetAttributes: RebuiltAttribute[] = []
    for (const semantic of target.listSemantics()) {
      const accessor = target.getAttribute(semantic)
      if (!accessor) continue
      targetAttributes.push({
        semantic,
        array: cloneArrayByXref(accessor, unwrapped.xref, outputCount),
        type: accessor.getType(),
        normalized: accessor.getNormalized(),
      })
    }
    return targetAttributes
  })

  return {
    entry,
    attributes,
    targets,
    indices: new Uint32Array(unwrapped.indices),
  }
}

function ensureBuffer(document: Document) {
  const root = rootOf(document)
  return root.listBuffers()[0] ?? document.createBuffer('AO buffer')
}

function createAccessor(
  document: Document,
  buffer: ReturnType<typeof ensureBuffer>,
  name: string,
  array: TypedArray,
  type: AttributeType,
  normalized: boolean,
): Accessor {
  const accessor = document.createAccessor(name, buffer).setArray(array).setType(type)
  if (normalized) accessor.setNormalized(true)
  return accessor
}

function cloneAccessor(
  document: Document,
  buffer: ReturnType<typeof ensureBuffer>,
  accessor: Accessor,
): Accessor {
  const source = accessor.getArray()
  if (!source) throw new AoBakeError('invalid-geometry', 'A primitive attribute has no data.')
  const Ctor = source.constructor as TypedArrayConstructor
  const copy = new Ctor(source) as TypedArray
  return createAccessor(
    document,
    buffer,
    accessor.getName(),
    copy,
    accessor.getType(),
    accessor.getNormalized(),
  )
}

function clonePrimitive(
  document: Document,
  buffer: ReturnType<typeof ensureBuffer>,
  primitive: Primitive,
): Primitive {
  const clone = document.createPrimitive().setMode(primitive.getMode())
  if (primitive.getName()) clone.setName(primitive.getName())
  if (Object.keys(primitive.getExtras()).length > 0) clone.setExtras(primitive.getExtras())
  for (const semantic of primitive.listSemantics()) {
    const accessor = primitive.getAttribute(semantic)
    if (accessor) clone.setAttribute(semantic, cloneAccessor(document, buffer, accessor))
  }
  const indices = primitive.getIndices()
  if (indices) clone.setIndices(cloneAccessor(document, buffer, indices))
  for (const target of primitive.listTargets()) {
    const targetClone = document.createPrimitiveTarget(target.getName())
    for (const semantic of target.listSemantics()) {
      const accessor = target.getAttribute(semantic)
      if (accessor) targetClone.setAttribute(semantic, cloneAccessor(document, buffer, accessor))
    }
    clone.addTarget(targetClone)
  }
  clone.setMaterial(primitive.getMaterial())
  return clone
}

function cloneMesh(
  document: Document,
  buffer: ReturnType<typeof ensureBuffer>,
  mesh: Mesh,
): Mesh {
  const clone = document.createMesh(mesh.getName())
  clone.setWeights(mesh.getWeights())
  if (Object.keys(mesh.getExtras()).length > 0) clone.setExtras(mesh.getExtras())
  for (const primitive of mesh.listPrimitives()) clone.addPrimitive(clonePrimitive(document, buffer, primitive))
  return clone
}

/**
 * Writes a bake result into the document. All validation and array copies
 * happen before the first document mutation.
 */
export function applyAoBakeResult(
  document: Document,
  plan: AoBakePlan,
  result: StudioResult,
  png: Uint8Array,
): AoBakeOutcome {
  const litObjects = result.scene.litObjects
  if (litObjects.length !== plan.entries.length) {
    throw new AoBakeError(
      'invalid-result',
      `The bake returned ${litObjects.length} objects for ${plan.entries.length} primitives.`,
    )
  }
  if (!(png instanceof Uint8Array) || png.byteLength === 0) {
    throw new AoBakeError('invalid-result', 'The AO image is empty.')
  }

  const prepared = plan.entries.map((entry, index) =>
    preparePrimitive(entry, litObjects[index]!, plan.uvSet),
  )

  const buffer = ensureBuffer(document)
  const root = rootOf(document)
  const texture = document
    .createTexture('Baked ambient occlusion')
    .setImage(png)
    .setMimeType('image/png')
  texture.setURI(`data:image/png;base64,${base64(png)}`)

  const targetPrimitive = new Map<AoEntry, Primitive>()
  const entriesByMesh = new Map<Mesh, AoEntry[]>()
  for (const entry of plan.entries) {
    const entries = entriesByMesh.get(entry.mesh) ?? []
    entries.push(entry)
    entriesByMesh.set(entry.mesh, entries)
  }

  for (const [mesh, entries] of entriesByMesh) {
    const byNode = new Map<Node, AoEntry[]>()
    for (const entry of entries) {
      const nodeEntries = byNode.get(entry.node) ?? []
      nodeEntries.push(entry)
      byNode.set(entry.node, nodeEntries)
    }
    const allNodeUsers = root.listNodes().filter((node) => node.getMesh() === mesh)
    if (allNodeUsers.length <= 1) {
      for (const entry of entries) targetPrimitive.set(entry, entry.primitive)
      continue
    }

    const originals = mesh.listPrimitives()
    for (const [node, nodeEntries] of byNode) {
      const clone = cloneMesh(document, buffer, mesh)
      node.setMesh(clone)
      const clones = clone.listPrimitives()
      for (const entry of nodeEntries) {
        const index = originals.indexOf(entry.primitive)
        const target = clones[index]
        if (!target) {
          throw new AoBakeError('invalid-geometry', `${entry.name}: could not clone the instanced mesh.`)
        }
        targetPrimitive.set(entry, target)
      }
    }
    if (!root.listNodes().some((node) => node.getMesh() === mesh)) mesh.dispose()
  }

  const bakedTargets = new Set(targetPrimitive.values())
  const allPrimitives = root.listMeshes().flatMap((mesh) => mesh.listPrimitives())
  const materialUsers = new Map<Material | null, Primitive[]>()
  for (const primitive of allPrimitives) {
    const material = primitive.getMaterial()
    const users = materialUsers.get(material) ?? []
    users.push(primitive)
    materialUsers.set(material, users)
  }

  const materialTargets = new Map<Material | null, Material>()
  const oldTextures = new Set<ReturnType<Material['getOcclusionTexture']>>()
  const touchedMaterials = new Set<Material>()
  for (const [material, users] of materialUsers) {
    const bakedUsers = users.filter((primitive) => bakedTargets.has(primitive))
    if (bakedUsers.length === 0) continue
    let target: Material
    if (material === null) {
      target = document.createMaterial('Baked AO')
    } else if (users.every((primitive) => bakedTargets.has(primitive))) {
      target = material
    } else {
      target = material.clone()
    }
    const previous = target.getOcclusionTexture()
    if (previous) oldTextures.add(previous)
    target.setOcclusionTexture(texture)
    target.setOcclusionStrength(1)
    target.getOcclusionTextureInfo()?.setTexCoord(plan.uvSet)
    materialTargets.set(material, target)
    touchedMaterials.add(target)
  }

  for (const item of prepared) {
    const target = targetPrimitive.get(item.entry)
    if (!target) throw new AoBakeError('invalid-geometry', `${item.entry.name}: missing target primitive.`)
    for (const attribute of item.attributes) {
      target.setAttribute(
        attribute.semantic,
        createAccessor(
          document,
          buffer,
          `${item.entry.name} ${attribute.semantic}`,
          attribute.array,
          attribute.type,
          attribute.normalized,
        ),
      )
    }
    target.setIndices(
      createAccessor(
        document,
        buffer,
        `${item.entry.name} indices`,
        item.indices as TypedArray,
        Accessor.Type.SCALAR,
        false,
      ),
    )
    for (const existing of target.listTargets()) target.removeTarget(existing)
    for (const targetAttributes of item.targets) {
      const morph = document.createPrimitiveTarget()
      for (const attribute of targetAttributes) {
        morph.setAttribute(
          attribute.semantic,
          createAccessor(
            document,
            buffer,
            `${item.entry.name} morph ${attribute.semantic}`,
            attribute.array,
            attribute.type,
            attribute.normalized,
          ),
        )
      }
      target.addTarget(morph)
    }
    target.setMaterial(materialTargets.get(item.entry.material) ?? item.entry.material)
  }

  for (const old of oldTextures) {
    if (!old || old === texture) continue
    const stillUsed = root.listMaterials().some((material) => material.getOcclusionTexture() === old)
    if (!stillUsed) old.dispose()
  }

  return {
    bakedPrimitives: plan.entries.length,
    bakedTriangles: litObjects.reduce((sum, object) => sum + object.triangleCount, 0),
    droppedTriangles: litObjects.reduce(
      (sum, object) => sum + object.degenerateTriangleCount,
      0,
    ),
    uvSet: plan.uvSet,
    materialCount: touchedMaterials.size,
    atlas: result.scene.atlas,
    stats: result.stats,
    skipped: plan.skipped,
  }
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step))
  }
  return btoa(binary)
}
