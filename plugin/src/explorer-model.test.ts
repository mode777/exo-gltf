import { Document, Extension } from '@gltf-transform/core'
import { describe, expect, it, vi } from 'vitest'
import { buildExplorerModel, focusNodeIndex } from './explorer-model'
import { collectGenerators } from './generators'
import { attachTenonPayload } from './tenon-extension'
import type { ProbeResult } from './resources'

function tenonPayload(title = 'TENON Box') {
  return {
    version: 1,
    generator: {
      format: 'javascript-esm',
      formatVersion: 1,
      entry: 'createAsset',
      abi: { input: { kind: 'parameter-object' }, output: { kind: 'object3d' } },
      runtime: { name: 'three', version: '0.180.0' },
      source: 'export function createAsset() {}',
      sha256: 'a'.repeat(64),
      license: { name: 'MIT' },
    },
    parameters: {
      schema: [
        {
          key: 'size',
          type: 'number',
          minimum: 1,
          maximum: 2,
          default: 1,
          title: 'Size',
        },
      ],
      values: { size: 1 },
    },
    provenance: { assetId: 'tenon-box', title },
  }
}

class TestExtension extends Extension {
  static EXTENSION_NAME = 'KHR_test_extension'
  readonly extensionName = 'KHR_test_extension'
  read(): this {
    return this
  }
  write(): this {
    return this
  }
}

function syntheticDocument(): Document {
  const document = new Document()
  const buffer = document.createBuffer('Buffer A')
  const scene = document.createScene('Scene A')
  const nodeA = document.createNode('Node A')
  const nodeB = document.createNode('Node B')
  scene.addChild(nodeA)
  nodeA.addChild(nodeB)

  const material = document.createMaterial('Material A')
  const texture = document.createTexture('Texture A').setURI('tex.png')
  material.setBaseColorTexture(texture)

  const position = document
    .createAccessor('Position')
    .setType('VEC3')
    .setArray(new Float32Array([0, 0, 0]))
    .setBuffer(buffer)
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', position)
    .setMaterial(material)
  const mesh = document.createMesh('Mesh A').addPrimitive(primitive)
  nodeA.setMesh(mesh)

  document.createAnimation('Animation A')
  document.createSkin('Skin A').addJoint(nodeB)
  document.createExtension(TestExtension).setRequired(true)
  return document
}

const probes: ProbeResult[] = [
  { uri: 'tex.png', kind: 'image', path: '/models/tex.png', ok: true },
  { uri: 'missing.bin', kind: 'buffer', path: '/models/missing.bin', ok: false, code: 'not-found' },
]

describe('buildExplorerModel', () => {
  it('creates one group per non-empty collection with document counts', () => {
    const model = buildExplorerModel(syntheticDocument(), probes)
    expect(model.groups.map((group) => [group.id, group.count])).toEqual([
      ['scenes', 1],
      ['nodes', 2],
      ['meshes', 1],
      ['materials', 1],
      ['textures', 1],
      ['animations', 1],
      ['skins', 1],
      ['extensions', 1],
      ['resources', 2],
    ])
    expect(model.isEmpty).toBe(false)
  })

  it('reports an empty document explicitly', () => {
    const model = buildExplorerModel(new Document(), [])
    expect(model.groups).toEqual([])
    expect(model.isEmpty).toBe(true)
  })

  it('materialises entries lazily and caches them', () => {
    const document = syntheticDocument()
    const model = buildExplorerModel(document, [])
    const nodesGroup = model.groups.find((group) => group.id === 'nodes')!
    const node = document.getRoot().listNodes()[0]
    const listChildren = vi.spyOn(node, 'listChildren')

    expect(listChildren).not.toHaveBeenCalled()
    const entries = nodesGroup.getEntries()
    expect(entries).toHaveLength(2)
    expect(listChildren).toHaveBeenCalled()

    const calls = listChildren.mock.calls.length
    expect(nodesGroup.getEntries()).toBe(entries)
    expect(listChildren.mock.calls.length).toBe(calls)
  })

  it('uses unique index-based ids across the whole document', () => {
    const model = buildExplorerModel(syntheticDocument(), probes)
    const ids = model.groups.flatMap((group) => group.getEntries().map((entry) => entry.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain('nodes:0')
    expect(ids).toContain('resources:1')
  })

  it('lists used and required extensions', () => {
    const model = buildExplorerModel(syntheticDocument(), [])
    const group = model.groups.find((entry) => entry.id === 'extensions')!
    expect(group.count).toBe(1)
    expect(group.getEntries()[0]).toMatchObject({
      id: 'extensions:0',
      label: 'KHR_test_extension',
      detail: 'required',
    })
  })

  it('reports resolved and missing resources', () => {
    const model = buildExplorerModel(syntheticDocument(), probes)
    const group = model.groups.find((entry) => entry.id === 'resources')!
    expect(group.hasMissing).toBe(true)
    const entries = group.getEntries()
    expect(entries[0]).toMatchObject({
      kind: 'resource',
      label: 'tex.png',
      status: 'resolved',
      detail: 'image · resolved',
    })
    expect(entries[1]).toMatchObject({
      label: 'missing.bin',
      status: 'missing',
      detail: 'buffer · missing',
    })
    expect(entries[1].details).toContainEqual({ label: 'Path', value: '/models/missing.bin' })
    expect(entries[1].details).toContainEqual({ label: 'Error', value: 'not-found' })
  })

  it('builds inspector details for nodes and textures', () => {
    const model = buildExplorerModel(syntheticDocument(), probes)
    const node = model.groups.find((group) => group.id === 'nodes')!.getEntries()[0]
    expect(node).toMatchObject({ label: 'Node A', kind: 'node' })
    expect(node.details).toContainEqual({ label: 'Children', value: '1' })
    expect(node.details).toContainEqual({ label: 'Mesh', value: '#0 Mesh A' })

    const texture = model.groups.find((group) => group.id === 'textures')!.getEntries()[0]
    expect(texture).toMatchObject({ label: 'Texture A', uri: 'tex.png', status: 'resolved' })
    expect(texture.details).toContainEqual({ label: 'URI', value: 'tex.png' })
    expect(texture.details).toContainEqual({ label: 'Status', value: 'resolved' })
  })

  it('treats only node entries as spatial selections', () => {
    const model = buildExplorerModel(syntheticDocument(), probes)
    const node = model.groups.find((group) => group.id === 'nodes')!.getEntries()[0]
    const texture = model.groups.find((group) => group.id === 'textures')!.getEntries()[0]
    const material = model.groups.find((group) => group.id === 'materials')!.getEntries()[0]

    expect(focusNodeIndex(node)).toBe(0)
    expect(focusNodeIndex(texture)).toBeNull()
    expect(focusNodeIndex(material)).toBeNull()
    expect(focusNodeIndex(null)).toBeNull()
  })

  it('lists generator instances and marks their nodes', () => {
    const document = new Document()
    const scene = document.createScene('Scene')
    const wrapper = document.createNode('Wrapper')
    const baked = document.createNode('Baked')
    scene.addChild(wrapper)
    wrapper.addChild(baked)
    attachTenonPayload(document, wrapper, tenonPayload())

    const generators = collectGenerators(document)
    expect(generators).toHaveLength(1)
    expect(generators[0]).toMatchObject({
      nodeIndex: 0,
      nodeName: 'Wrapper',
      title: 'TENON Box',
      status: 'valid',
      parameterCount: 1,
      sourceKind: 'inline',
      runtime: 'three 0.180.0',
      licenseName: 'MIT',
    })

    const model = buildExplorerModel(document, [], generators)
    expect(model.groups.map((group) => group.id)).toEqual([
      'scenes',
      'nodes',
      'generators',
      'extensions',
    ])
    const group = model.groups.find((entry) => entry.id === 'generators')!
    expect(group.count).toBe(1)
    const entry = group.getEntries()[0]
    expect(entry).toMatchObject({
      id: 'generators:0',
      kind: 'generator',
      label: 'TENON Box',
      detail: '1 parameter',
      nodeIndex: 0,
    })
    expect(entry.details).toContainEqual({ label: 'Node', value: '#0 Wrapper' })
    expect(focusNodeIndex(entry)).toBe(0)

    const node = model.groups.find((group) => group.id === 'nodes')!.getEntries()[0]
    expect(node).toMatchObject({ generator: true, nodeIndex: 0 })
    expect(node.details).toContainEqual({
      label: 'Generator',
      value: 'TENON Box (1 parameters)',
    })
  })

  it('keeps a malformed generator visible but not rebuildable', () => {
    const document = new Document()
    const scene = document.createScene('Scene')
    const wrapper = document.createNode('Wrapper')
    scene.addChild(wrapper)
    attachTenonPayload(document, wrapper, { version: 1 })

    const generators = collectGenerators(document)
    expect(generators[0]).toMatchObject({ status: 'invalid', parameterCount: 0 })
    const model = buildExplorerModel(document, [], generators)
    const entry = model.groups.find((group) => group.id === 'generators')!.getEntries()[0]
    expect(entry.detail).toBe('invalid payload')
    expect(entry.details).toContainEqual({
      label: 'Issue',
      value: 'must be an object.',
    })
  })

  it('omits the generators group when there are none', () => {
    const model = buildExplorerModel(syntheticDocument(), probes)
    expect(model.groups.some((group) => group.id === 'generators')).toBe(false)
  })
})
