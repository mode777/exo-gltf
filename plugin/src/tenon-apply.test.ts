import { Document, PlatformIO } from '@gltf-transform/core'
import { describe, expect, it } from 'vitest'
import { collectAoBakePlan, hasBakeableGeometry } from './ao-bake'
import { SUPPORTED_EXTENSION_CLASSES } from './extensions'
import { serializeDocument } from './serialization'
import { applyTenonOutput, TenonApplyError } from './tenon-apply'
import { attachTenonPayload, TenonGeneratorProperty } from './tenon-extension'
import type { TenonPayload } from './tenon'

function payload(values: Record<string, number> = { size: 1 }): TenonPayload {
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
      metadata: { keep: true },
    },
    parameters: {
      schema: [{ key: 'size', type: 'number', default: 1, minimum: 0.1, maximum: 4 }],
      values,
    },
    metadata: { untouched: true },
  }
}

function io(): PlatformIO {
  return new TestIO().registerExtensions(SUPPORTED_EXTENSION_CLASSES)
}

class TestIO extends PlatformIO {
  protected async readURI(_uri: string, _type: 'view'): Promise<Uint8Array<ArrayBuffer>>
  protected async readURI(_uri: string, _type: 'text'): Promise<string>
  protected async readURI(_uri: string, _type: 'view' | 'text'): Promise<Uint8Array | string> {
    throw new Error('External resources are not available in this test.')
  }

  protected resolve(_base: string, path: string): string {
    return path
  }

  protected dirname(): string {
    return ''
  }
}

async function generatedGlb(options: { roots?: number } = {}): Promise<ArrayBuffer> {
  const document = new Document()
  const buffer = document.createBuffer('Generated buffer')
  const scene = document.createScene('Generated scene')
  const roots = options.roots ?? 1
  for (let index = 0; index < roots; index += 1) {
    const root = document.createNode(`Generated root ${index}`).setTranslation([1, 2, 3])
    const child = document.createNode(`Generated child ${index}`)
    const mesh = document.createMesh(`Generated mesh ${index}`)
    const position = document
      .createAccessor('POSITION', buffer)
      .setType('VEC3')
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    const primitive = document.createPrimitive().setAttribute('POSITION', position)
    const material = document.createMaterial(`Generated material ${index}`)
    primitive.setMaterial(material)
    mesh.addPrimitive(primitive)
    child.setMesh(mesh)
    root.addChild(child)
    scene.addChild(root)
  }
  const bytes = await io().writeBinary(document)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function targetDocument(): { document: Document; wrapper: ReturnType<Document['createNode']> } {
  const document = new Document()
  const buffer = document.createBuffer('Target buffer')
  const scene = document.createScene('Target scene')
  const wrapper = document.createNode('Wrapper').setTranslation([4, 5, 6])
  const oldChild = document.createNode('Old baked child')
  const oldMesh = document.createMesh('Old baked mesh')
  const oldMaterial = document.createMaterial('Old baked material')
  const position = document
    .createAccessor('POSITION', buffer)
    .setType('VEC3')
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
  oldMesh.addPrimitive(document.createPrimitive().setAttribute('POSITION', position).setMaterial(oldMaterial))
  oldChild.setMesh(oldMesh)
  wrapper.addChild(oldChild)
  scene.addChild(wrapper)
  attachTenonPayload(document, wrapper, payload({ size: 1 }))
  return { document, wrapper }
}

async function apply(
  document: Document,
  glb: ArrayBuffer,
  values: Record<string, number> = { size: 2 },
) {
  return applyTenonOutput({
    document,
    nodeIndex: 0,
    payload: payload({ size: 1 }),
    values,
    glb,
  })
}

describe('applyTenonOutput', () => {
  it('replaces the baked children and writes the values on a clone', async () => {
    const { document } = targetDocument()
    const originalWrapper = document.getRoot().listNodes()[0]!
    const outcome = await apply(document, await generatedGlb())

    expect(outcome.document).not.toBe(document)
    expect(outcome.values).toEqual({ size: 2 })
    expect(outcome.nodeIndex).toBe(0)

    // The source document is untouched by a failed or successful apply.
    expect(originalWrapper.listChildren()).toHaveLength(1)
    expect(document.getRoot().listNodes().map((node) => node.getName())).toEqual([
      'Wrapper',
      'Old baked child',
    ])

    const root = outcome.document.getRoot()
    const wrapper = root.listNodes()[0]!
    expect(wrapper.getName()).toBe('Wrapper')
    expect(Array.from(wrapper.getTranslation())).toEqual([4, 5, 6])
    expect(wrapper.listChildren().map((node) => node.getName())).toEqual(['Generated root 0'])
    expect(root.listNodes().map((node) => node.getName())).not.toContain('Old baked child')
    expect(root.listMaterials().map((material) => material.getName())).toEqual([
      'Generated material 0',
    ])
    expect(root.listBuffers()).toHaveLength(1)
    expect(hasBakeableGeometry(outcome.document)).toBe(true)
    const plan = collectAoBakePlan(outcome.document)
    expect(plan.entries).toHaveLength(1)
    expect(plan.entries[0]!.name).toContain('Generated mesh 0')

    const stored = (
      wrapper.getExtension<TenonGeneratorProperty>('TENON_generator')?.getPayload() as TenonPayload
    )
    expect(stored.parameters.values).toEqual({ size: 2 })
    expect(stored.metadata).toEqual({ untouched: true })
    expect(stored.generator.metadata).toEqual({ keep: true })

    // The applied document still serializes as a self-contained GLB.
    const bytes = await io().writeBinary(outcome.document)
    const reread = await io().readBinary(bytes)
    expect(reread.getRoot().listNodes().map((node) => node.getName())).toContain('Generated root 0')
  })

  it('returns the wrapper index after pruning nodes that preceded it', async () => {
    const document = new Document()
    const buffer = document.createBuffer('Target buffer')
    const scene = document.createScene('Target scene')
    const oldChild = document.createNode('Old baked child')
    const wrapper = document.createNode('Wrapper')
    const oldMesh = document.createMesh('Old baked mesh')
    oldMesh.addPrimitive(
      document
        .createPrimitive()
        .setAttribute(
          'POSITION',
          document
            .createAccessor('POSITION', buffer)
            .setType('VEC3')
            .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])),
        ),
    )
    oldChild.setMesh(oldMesh)
    wrapper.addChild(oldChild)
    scene.addChild(wrapper)
    attachTenonPayload(document, wrapper, payload({ size: 1 }))
    expect(document.getRoot().listNodes().indexOf(wrapper)).toBe(1)

    const outcome = await applyTenonOutput({
      document,
      nodeIndex: 1,
      payload: payload({ size: 1 }),
      values: { size: 2 },
      glb: await generatedGlb(),
    })

    expect(outcome.nodeIndex).toBe(0)
    expect(outcome.document.getRoot().listNodes()[0]!.getName()).toBe('Wrapper')
  })

  it('embeds generated geometry when saving an external .gltf', async () => {
    const { document } = targetDocument()
    document.getRoot().listBuffers()[0]!.setURI('scene.bin')
    const outcome = await apply(document, await generatedGlb())
    const content = await serializeDocument(outcome.document, {
      format: 'gltf',
      embedResources: true,
    })
    if (!('text' in content)) throw new Error('expected JSON content')
    const json = JSON.parse(content.text) as {
      buffers: Array<{ uri?: string }>
      nodes: Array<{ name?: string }>
    }
    expect(json.buffers.length).toBeGreaterThan(0)
    expect(json.buffers.every((buffer) => buffer.uri?.startsWith('data:'))).toBe(true)
    expect(json.nodes.map((node) => node.name)).toContain('Generated root 0')
  })

  it('rejects values that violate the schema without changing the document', async () => {
    const { document } = targetDocument()
    const before = document.getRoot().listNodes().length

    await expect(apply(document, await generatedGlb(), { size: 9 })).rejects.toMatchObject({
      code: 'invalid-values',
    } satisfies Partial<TenonApplyError>)
    expect(document.getRoot().listNodes()).toHaveLength(before)
  })

  it('rejects output with more than one root without changing the document', async () => {
    const { document } = targetDocument()
    await expect(apply(document, await generatedGlb({ roots: 2 }))).rejects.toMatchObject({
      code: 'root-count',
    } satisfies Partial<TenonApplyError>)
  })

  it('rejects a node that is not a generator', async () => {
    const { document } = targetDocument()
    const plain = document.createNode('Plain')
    document.getRoot().listScenes()[0]!.addChild(plain)
    const index = document.getRoot().listNodes().indexOf(plain)
    await expect(
      applyTenonOutput({
        document,
        nodeIndex: index,
        payload: payload(),
        values: { size: 2 },
        glb: await generatedGlb(),
      }),
    ).rejects.toMatchObject({ code: 'not-a-generator' } satisfies Partial<TenonApplyError>)
  })

  it('rejects an invalid generated GLB', async () => {
    const { document } = targetDocument()
    await expect(
      applyTenonOutput({
        document,
        nodeIndex: 0,
        payload: payload(),
        values: { size: 2 },
        glb: new TextEncoder().encode('not a glb').buffer,
      }),
    ).rejects.toMatchObject({ code: 'invalid-output' } satisfies Partial<TenonApplyError>)
  })
})
