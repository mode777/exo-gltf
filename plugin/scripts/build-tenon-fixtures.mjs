/**
 * Builds the synthetic TENON_generator fixtures used by unit and e2e tests.
 *
 * The baked mesh is a 1 m box and the inline generator recreates the same box
 * (or a cylinder) from the four parameters. The fixtures are deterministic;
 * rerun with `node plugin/scripts/build-tenon-fixtures.mjs` from the repo root.
 */

import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, PlatformIO } from '@gltf-transform/core'

const here = dirname(fileURLToPath(import.meta.url))
const outputDir = join(here, '..', 'test-assets', 'tenon')

const GENERATOR_SOURCE = `import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function createAsset(input = {}) {
  const size = Number(input.size ?? 1)
  const color = typeof input.color === 'string' ? input.color : '#6d6660'
  const wireframe = input.wireframe === true
  const shape = input.shape === 'cylinder' ? 'cylinder' : 'box'
  const geometry =
    shape === 'cylinder'
      ? new THREE.CylinderGeometry(size * 0.5, size * 0.5, size, 24)
      : new THREE.BoxGeometry(size, size, size)
  const merged = mergeGeometries([geometry])
  const material = new THREE.MeshStandardMaterial({
    color,
    wireframe,
    flatShading: true,
    roughness: 0.85,
    metalness: 0,
  })
  const mesh = new THREE.Mesh(merged, material)
  mesh.name = 'tenon-box-body'
  const group = new THREE.Group()
  group.name = 'tenon-box'
  group.add(mesh)
  return group
}

export default createAsset
`

const SOURCE_HASH = createHash('sha256').update(GENERATOR_SOURCE, 'utf8').digest('hex')

const SCHEMA = [
  {
    key: 'size',
    type: 'number',
    minimum: 0.5,
    maximum: 2,
    multipleOf: 0.1,
    control: 'range',
    default: 1,
    title: 'Size',
    description: 'Overall box size in metres.',
    unit: 'm',
    metadata: { affects: 'geometry' },
  },
  {
    key: 'shape',
    type: 'string',
    enum: ['box', 'cylinder'],
    control: 'select',
    default: 'box',
    title: 'Shape',
    description: 'Which primitive the generator builds.',
    metadata: { affects: 'geometry' },
  },
  {
    key: 'color',
    type: 'string',
    format: 'color',
    control: 'color',
    default: '#6d6660',
    title: 'Body colour',
    description: 'Base colour of the generated body.',
  },
  {
    key: 'wireframe',
    type: 'boolean',
    control: 'toggle',
    default: false,
    title: 'Wireframe',
    description: 'Render edges only.',
  },
]

const VALUES = { size: 1, shape: 'box', color: '#6d6660', wireframe: false }

function payload(malformed = false) {
  if (malformed) return { version: 1 }
  return {
    version: 1,
    generator: {
      format: 'javascript-esm',
      formatVersion: 1,
      entry: 'createAsset',
      abi: {
        input: { kind: 'parameter-object' },
        output: { kind: 'object3d' },
      },
      runtime: { name: 'three', version: '0.180.0' },
      source: GENERATOR_SOURCE,
      sha256: SOURCE_HASH,
      license: { name: 'MIT', spdx: 'MIT' },
    },
    parameters: {
      schema: SCHEMA,
      values: VALUES,
      presets: {
        tall: { size: 1.6 },
        blue: { color: '#688795' },
      },
    },
    provenance: {
      assetId: 'tenon-box',
      title: 'TENON Box',
      url: 'https://example.com/tenon-box',
    },
  }
}

class MemoryIO extends PlatformIO {
  async readURI() {
    return new Uint8Array()
  }
  resolve(_base, path) {
    return path
  }
  dirname() {
    return ''
  }
}

function cube() {
  const document = new Document()
  const buffer = document.createBuffer('box')
  const faces = [
    { normal: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
    { normal: [-1, 0, 0], corners: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]] },
    { normal: [0, 1, 0], corners: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
    { normal: [0, -1, 0], corners: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
    { normal: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
    { normal: [0, 0, -1], corners: [[-1, 1, -1], [1, 1, -1], [1, -1, -1], [-1, -1, -1]] },
  ]
  const positions = []
  const normals = []
  const indices = []
  for (const [faceIndex, face] of faces.entries()) {
    for (const corner of face.corners) {
      positions.push(corner[0] * 0.5, corner[1] * 0.5, corner[2] * 0.5)
      normals.push(...face.normal)
    }
    const base = faceIndex * 4
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const position = document
    .createAccessor('POSITION')
    .setType('VEC3')
    .setArray(new Float32Array(positions))
    .setBuffer(buffer)
  const normal = document
    .createAccessor('NORMAL')
    .setType('VEC3')
    .setArray(new Float32Array(normals))
    .setBuffer(buffer)
  const index = document
    .createAccessor('indices')
    .setType('SCALAR')
    .setArray(new Uint16Array(indices))
    .setBuffer(buffer)
  const material = document
    .createMaterial('tenon-box-baked')
    .setBaseColorFactor([0.14, 0.12, 0.1, 1])
    .setRoughnessFactor(0.85)
    .setMetallicFactor(0)
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', position)
    .setAttribute('NORMAL', normal)
    .setIndices(index)
    .setMaterial(material)
  const mesh = document.createMesh('tenon-box-baked').addPrimitive(primitive)
  const node = document.createNode('tenon-box-baked').setMesh(mesh)
  document.createScene('Scene').addChild(node)
  return document
}

function readGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB')
  const total = view.getUint32(8, true)
  let offset = 12
  let json = null
  let bin = null
  while (offset + 8 <= total) {
    const length = view.getUint32(offset, true)
    const type = view.getUint32(offset + 4, true)
    const data = bytes.subarray(offset + 8, offset + 8 + length)
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data).trim())
    if (type === 0x004e4942) bin = data
    offset += 8 + length
  }
  if (!json) throw new Error('GLB has no JSON chunk')
  return { json, bin }
}

function writeGlb(json, bin) {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json))
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4
  const binPad = bin ? (4 - (bin.byteLength % 4)) % 4 : 0
  const jsonLength = jsonBytes.byteLength + jsonPad
  const binLength = bin ? bin.byteLength + binPad : 0
  const total = 12 + 8 + jsonLength + (bin ? 8 + binLength : 0)
  const output = new Uint8Array(total)
  const view = new DataView(output.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  output.set(jsonBytes, 20)
  output.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonLength)
  if (bin) {
    const binStart = 20 + jsonLength
    view.setUint32(binStart, binLength, true)
    view.setUint32(binStart + 4, 0x004e4942, true)
    output.set(bin, binStart + 8)
  }
  return output
}

function withWrapper(bytes, wrapperPayload) {
  const { json, bin } = readGlb(bytes)
  const wrapperIndex = json.nodes.length
  json.nodes.push({
    name: 'tenon-box-wrapper',
    children: [0],
    extensions: { TENON_generator: wrapperPayload },
  })
  json.scenes[0].nodes = [wrapperIndex]
  json.extensionsUsed = [...(json.extensionsUsed ?? []), 'TENON_generator']
  return writeGlb(json, bin)
}

const io = new MemoryIO()
const baked = await io.writeBinary(cube())
mkdirSync(outputDir, { recursive: true })
writeFileSync(join(outputDir, 'box-tenon.glb'), withWrapper(baked, payload(false)))
writeFileSync(join(outputDir, 'box-tenon-invalid.glb'), withWrapper(baked, payload(true)))
const badHash = payload(false)
badHash.generator.sha256 = '0'.repeat(64)
writeFileSync(join(outputDir, 'box-tenon-bad-hash.glb'), withWrapper(baked, badHash))
writeFileSync(
  join(outputDir, 'generator.mjs'),
  `// Synthetic MIT generator used by the TENON fixtures.\n${GENERATOR_SOURCE}`,
)
console.log(`Wrote TENON fixtures to ${outputDir} (source sha256 ${SOURCE_HASH}).`)
