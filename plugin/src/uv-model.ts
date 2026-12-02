/**
 * Pure UV/texture model for the 2D editor view.
 *
 * The view reads the parsed gltf-transform document, not the three.js
 * viewport, so it works for every previewable document and for baked AO on
 * TEXCOORD_1. UV islands are approximated with index connectivity: xatlas
 * duplicates vertices at chart seams, so this matches the baked atlas layout.
 */

import { Document, Primitive, type Accessor, type Texture, type TextureInfo } from '@gltf-transform/core'

export interface UvBounds {
  minU: number
  minV: number
  maxU: number
  maxV: number
}

export interface UvEdge {
  ax: number
  ay: number
  bx: number
  by: number
  island: number
  /** True when the edge belongs to exactly one triangle. */
  boundary: boolean
  /** True when either endpoint lies outside the normalized [0, 1] square. */
  outside: boolean
}

export interface UvSetLayout {
  uvSet: number
  triangles: number
  islands: number
  edges: UvEdge[]
  bounds: UvBounds
  /** Triangles with at least one UV outside [0, 1]. */
  outsideTriangles: number
  /** Sum of triangle areas in UV space. */
  area: number
}

export type UvTextureSlot =
  | 'baseColor'
  | 'metallicRoughness'
  | 'normal'
  | 'occlusion'
  | 'emissive'

export interface UvTexture {
  id: string
  name: string
  mimeType: string
  uri: string | null
  /** Encoded image bytes, or null when the resource is unresolved. */
  bytes: Uint8Array | null
  slots: UvTextureSlot[]
  /** Texture-coordinate set each slot samples, keyed by slot. */
  texCoords: Partial<Record<UvTextureSlot, number>>
  /** glTF wrap mode for S/T; REPEAT is the default. */
  wrapS: number
  wrapT: number
}

export interface UvDocumentModel {
  sets: UvSetLayout[]
  textures: UvTexture[]
  /** Best general-purpose texture: base color when present, else the first. */
  defaultTextureId: string | null
  /** UV set used by the default texture, or the lowest set present. */
  defaultUvSet: number
  /** First material base-color texture, if any. */
  baseColorTextureId: string | null
  /** First occlusion texture and its UV set, used by the AO atlas action. */
  aoTextureId: string | null
  aoUvSet: number | null
  /** Triangle primitives without a POSITION or without any TEXCOORD set. */
  skippedPrimitives: number
  totalTriangles: number
}

interface SetAccumulator {
  edges: Map<string, UvEdge>
  islandOffset: number
  triangles: number
  outsideTriangles: number
  area: number
  minU: number
  minV: number
  maxU: number
  maxV: number
}

interface TextureRecord {
  texture: Texture
  slots: Set<UvTextureSlot>
  texCoords: Partial<Record<UvTextureSlot, number>>
  wrapS: number
  wrapT: number
  hasWrap: boolean
}

const UV_SEMANTIC = /^TEXCOORD_(\d+)$/

function uvSetOf(semantic: string): number | null {
  const match = UV_SEMANTIC.exec(semantic)
  if (!match) return null
  const value = Number(match[1])
  return Number.isInteger(value) ? value : null
}

function emptyAccumulator(): SetAccumulator {
  return {
    edges: new Map(),
    islandOffset: 0,
    triangles: 0,
    outsideTriangles: 0,
    area: 0,
    minU: Number.POSITIVE_INFINITY,
    minV: Number.POSITIVE_INFINITY,
    maxU: Number.NEGATIVE_INFINITY,
    maxV: Number.NEGATIVE_INFINITY,
  }
}

function readIndices(primitive: Primitive, vertexCount: number): Uint32Array | null {
  const accessor = primitive.getIndices()
  if (!accessor) {
    const count = vertexCount - (vertexCount % 3)
    if (count < 3) return null
    const indices = new Uint32Array(count)
    for (let index = 0; index < count; index += 1) indices[index] = index
    return indices
  }
  const count = accessor.getCount() - (accessor.getCount() % 3)
  if (count < 3) return null
  const indices = new Uint32Array(count)
  for (let index = 0; index < count; index += 1) indices[index] = accessor.getScalar(index)
  return indices
}

function readUv(accessor: Accessor, vertex: number): [number, number] | null {
  const array = accessor.getArray()
  if (!array) return null
  const itemSize = accessor.getElementSize()
  if (itemSize < 2) return null
  const offset = vertex * itemSize
  if (offset + 1 >= array.length) return null
  return [array[offset]!, array[offset + 1]!]
}

function find(parent: Int32Array, value: number): number {
  let current = value
  while (parent[current] !== current) {
    parent[current] = parent[parent[current]!]!
    current = parent[current]!
  }
  return current
}

function union(parent: Int32Array, a: number, b: number): void {
  const rootA = find(parent, a)
  const rootB = find(parent, b)
  if (rootA !== rootB) parent[rootB] = rootA
}

/** Adds one primitive/UV-set to the accumulated layout and returns its island count. */
function addPrimitive(
  primitive: Primitive,
  accessor: Accessor,
  accumulator: SetAccumulator,
): number {
  const position = primitive.getAttribute('POSITION')
  if (!position) return 0
  const vertexCount = position.getCount()
  if (vertexCount < 3) return 0
  if (accessor.getCount() < vertexCount) return 0
  const indices = readIndices(primitive, vertexCount)
  if (!indices || indices.length < 3) return 0

  const parent = new Int32Array(vertexCount)
  for (let vertex = 0; vertex < vertexCount; vertex += 1) parent[vertex] = vertex
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const a = indices[index]!
    const b = indices[index + 1]!
    const c = indices[index + 2]!
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) continue
    union(parent, a, b)
    union(parent, b, c)
  }

  const roots = new Map<number, number>()
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const root = find(parent, vertex)
    if (!roots.has(root)) roots.set(root, accumulator.islandOffset + roots.size)
  }
  const islandCount = roots.size
  accumulator.islandOffset += islandCount

  const add = (a: number, b: number): void => {
    const ua = readUv(accessor, a)
    const ub = readUv(accessor, b)
    if (!ua || !ub) return
    const island = roots.get(find(parent, a))!
    const key = a < b ? `${a}:${b}` : `${b}:${a}`
    const existing = accumulator.edges.get(key)
    if (existing) {
      existing.boundary = false
      return
    }
    accumulator.edges.set(key, {
      ax: ua[0],
      ay: ua[1],
      bx: ub[0],
      by: ub[1],
      island,
      boundary: true,
      outside: isOutside(ua[0], ua[1]) || isOutside(ub[0], ub[1]),
    })
  }

  for (let index = 0; index + 2 < indices.length; index += 3) {
    const a = indices[index]!
    const b = indices[index + 1]!
    const c = indices[index + 2]!
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) continue
    const ua = readUv(accessor, a)
    const ub = readUv(accessor, b)
    const uc = readUv(accessor, c)
    if (!ua || !ub || !uc) continue
    accumulator.triangles += 1
    accumulator.area += Math.abs((ub[0] - ua[0]) * (uc[1] - ua[1]) - (uc[0] - ua[0]) * (ub[1] - ua[1])) * 0.5
    if (isOutside(ua[0], ua[1]) || isOutside(ub[0], ub[1]) || isOutside(uc[0], uc[1])) {
      accumulator.outsideTriangles += 1
    }
    for (const [u, v] of [ua, ub, uc]) {
      accumulator.minU = Math.min(accumulator.minU, u)
      accumulator.minV = Math.min(accumulator.minV, v)
      accumulator.maxU = Math.max(accumulator.maxU, u)
      accumulator.maxV = Math.max(accumulator.maxV, v)
    }
    add(a, b)
    add(b, c)
    add(c, a)
  }

  return islandCount
}

function isOutside(u: number, v: number): boolean {
  const epsilon = 1e-6
  return u < -epsilon || u > 1 + epsilon || v < -epsilon || v > 1 + epsilon
}

function finishSet(uvSet: number, accumulator: SetAccumulator): UvSetLayout {
  const bounds =
    accumulator.triangles === 0
      ? { minU: 0, minV: 0, maxU: 1, maxV: 1 }
      : {
          minU: accumulator.minU,
          minV: accumulator.minV,
          maxU: accumulator.maxU,
          maxV: accumulator.maxV,
        }
  return {
    uvSet,
    triangles: accumulator.triangles,
    islands: accumulator.islandOffset,
    edges: [...accumulator.edges.values()],
    bounds,
    outsideTriangles: accumulator.outsideTriangles,
    area: accumulator.area,
  }
}

function slotLabel(slot: UvTextureSlot): string {
  switch (slot) {
    case 'baseColor':
      return 'base color'
    case 'metallicRoughness':
      return 'metallic-roughness'
    case 'normal':
      return 'normal'
    case 'occlusion':
      return 'occlusion'
    case 'emissive':
      return 'emissive'
  }
}

function collectTextures(document: Document): {
  textures: UvTexture[]
  baseColorTextureId: string | null
  aoTextureId: string | null
  aoUvSet: number | null
  defaultTextureId: string | null
  defaultUvSet: number
} {
  const records = new Map<Texture, TextureRecord>()
  const record = (texture: Texture): TextureRecord => {
    let entry = records.get(texture)
    if (!entry) {
      entry = { texture, slots: new Set(), texCoords: {}, wrapS: 10497, wrapT: 10497, hasWrap: false }
      records.set(texture, entry)
    }
    return entry
  }
  const add = (
    texture: Texture | null,
    slot: UvTextureSlot,
    info: TextureInfo | null,
  ): void => {
    if (!texture) return
    const entry = record(texture)
    entry.slots.add(slot)
    entry.texCoords[slot] = info?.getTexCoord() ?? 0
    if (!entry.hasWrap) {
      entry.wrapS = info?.getWrapS() ?? 10497
      entry.wrapT = info?.getWrapT() ?? 10497
      entry.hasWrap = true
    }
  }

  let baseColorTextureId: string | null = null
  let aoTextureId: string | null = null
  let aoUvSet: number | null = null
  for (const material of document.getRoot().listMaterials()) {
    const base = material.getBaseColorTexture()
    const baseInfo = material.getBaseColorTextureInfo()
    if (base && !baseColorTextureId) baseColorTextureId = textureId(document, base)
    add(base, 'baseColor', baseInfo)
    add(material.getMetallicRoughnessTexture(), 'metallicRoughness', material.getMetallicRoughnessTextureInfo())
    add(material.getNormalTexture(), 'normal', material.getNormalTextureInfo())
    const occlusion = material.getOcclusionTexture()
    const occlusionInfo = material.getOcclusionTextureInfo()
    if (occlusion && !aoTextureId) {
      aoTextureId = textureId(document, occlusion)
      aoUvSet = occlusionInfo?.getTexCoord() ?? 0
    }
    add(occlusion, 'occlusion', occlusionInfo)
    add(material.getEmissiveTexture(), 'emissive', material.getEmissiveTextureInfo())
  }

  const textures: UvTexture[] = []
  const byId = new Map<string, UvTexture>()
  const all = document.getRoot().listTextures()
  all.forEach((texture, index) => {
    const id = textureId(document, texture)
    const image = texture.getImage()
    const entry: UvTexture = {
      id,
      name: texture.getName() || `Texture ${index + 1}`,
      mimeType: texture.getMimeType() || '',
      uri: texture.getURI() || null,
      bytes: image ?? null,
      slots: [...(records.get(texture)?.slots ?? [])],
      texCoords: { ...(records.get(texture)?.texCoords ?? {}) },
      wrapS: records.get(texture)?.wrapS ?? 10497,
      wrapT: records.get(texture)?.wrapT ?? 10497,
    }
    textures.push(entry)
    byId.set(id, entry)
  })

  const defaultTexture =
    (baseColorTextureId ? byId.get(baseColorTextureId) : null) ?? textures[0] ?? null
  const defaultUvSet =
    defaultTexture && defaultTexture.slots.includes('baseColor')
      ? (defaultTexture.texCoords.baseColor ?? 0)
      : 0

  return {
    textures,
    baseColorTextureId,
    aoTextureId,
    aoUvSet,
    defaultTextureId: defaultTexture?.id ?? null,
    defaultUvSet,
  }
}

const textureIds = new WeakMap<Texture, string>()

function textureId(document: Document, texture: Texture): string {
  const existing = textureIds.get(texture)
  if (existing) return existing
  const index = document.getRoot().listTextures().indexOf(texture)
  const id = `texture:${index >= 0 ? index : 0}`
  textureIds.set(texture, id)
  return id
}

export function buildUvDocumentModel(document: Document): UvDocumentModel {
  const sets = new Map<number, SetAccumulator>()
  let skippedPrimitives = 0
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMode() !== Primitive.Mode.TRIANGLES) continue
      if (!primitive.getAttribute('POSITION')) {
        skippedPrimitives += 1
        continue
      }
      let found = false
      for (const semantic of primitive.listSemantics()) {
        const uvSet = uvSetOf(semantic)
        if (uvSet === null) continue
        const accessor = primitive.getAttribute(semantic)
        if (!accessor) continue
        found = true
        let accumulator = sets.get(uvSet)
        if (!accumulator) {
          accumulator = emptyAccumulator()
          sets.set(uvSet, accumulator)
        }
        addPrimitive(primitive, accessor, accumulator)
      }
      if (!found) skippedPrimitives += 1
    }
  }

  const layouts = [...sets.entries()]
    .map(([uvSet, accumulator]) => finishSet(uvSet, accumulator))
    .filter((layout) => layout.triangles > 0)
    .sort((a, b) => a.uvSet - b.uvSet)
  const textureInfo = collectTextures(document)
  const defaultUvSet = layouts.some((layout) => layout.uvSet === textureInfo.defaultUvSet)
    ? textureInfo.defaultUvSet
    : (layouts[0]?.uvSet ?? 0)

  return {
    sets: layouts,
    textures: textureInfo.textures,
    defaultTextureId: textureInfo.defaultTextureId,
    defaultUvSet,
    baseColorTextureId: textureInfo.baseColorTextureId,
    aoTextureId: textureInfo.aoTextureId,
    aoUvSet: textureInfo.aoUvSet,
    skippedPrimitives,
    totalTriangles: layouts.reduce((sum, layout) => sum + layout.triangles, 0),
  }
}

/** Human-readable texture label for the selector. */
export function uvTextureLabel(texture: UvTexture): string {
  const slots = texture.slots.map(slotLabel).join(', ')
  return slots ? `${texture.name} · ${slots}` : texture.name
}
