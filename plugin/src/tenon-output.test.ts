import { Document, PlatformIO } from '@gltf-transform/core'
import { describe, expect, it } from 'vitest'
import {
  inspectTenonGlb,
  inspectTenonOutputJson,
  parseTenonPreview,
  TENON_OUTPUT_LIMITS,
} from './tenon-output'

function validJson(): Record<string, unknown> {
  return {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    accessors: [
      { count: 3, type: 'VEC3' },
      { count: 3, type: 'SCALAR' },
    ],
    buffers: [{ byteLength: 36 }],
  }
}

describe('inspectTenonOutputJson', () => {
  it('accepts a minimal generated mesh', () => {
    expect(inspectTenonOutputJson(validJson())).toEqual({
      ok: true,
      stats: {
        nodes: 1,
        meshes: 1,
        primitives: 1,
        triangles: 1,
        materials: 0,
        textures: 0,
        images: 0,
      },
    })
  })

  it('rejects external URIs', () => {
    const json = validJson()
    ;(json.buffers as Array<Record<string, unknown>>)[0].uri = 'buffer.bin'
    expect(inspectTenonOutputJson(json)).toMatchObject({ ok: false, code: 'external-uri' })

    const imageJson = validJson()
    imageJson.images = [{ uri: 'https://example.com/a.png' }]
    expect(inspectTenonOutputJson(imageJson)).toMatchObject({ ok: false, code: 'external-uri' })
  })

  it('rejects TENON recursion and unsupported extensions', () => {
    const tenon = validJson()
    tenon.extensionsUsed = ['TENON_generator']
    expect(inspectTenonOutputJson(tenon)).toMatchObject({ ok: false, code: 'extension' })

    const unknown = validJson()
    unknown.extensionsUsed = ['KHR_unknown_extension']
    expect(inspectTenonOutputJson(unknown)).toMatchObject({ ok: false, code: 'extension' })
  })

  it('rejects extras and oversized structures', () => {
    const extras = validJson()
    ;(extras.nodes as Array<Record<string, unknown>>)[0].extras = { anything: true }
    expect(inspectTenonOutputJson(extras)).toMatchObject({ ok: false, code: 'extras' })

    const nodes = validJson()
    nodes.nodes = Array.from({ length: TENON_OUTPUT_LIMITS.nodes + 1 }, () => ({}))
    expect(inspectTenonOutputJson(nodes)).toMatchObject({ ok: false, code: 'nodes' })

    const triangles = validJson()
    triangles.accessors = [{ count: 6_000_003, type: 'VEC3' }]
    triangles.meshes = [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }]
    expect(inspectTenonOutputJson(triangles)).toMatchObject({ ok: false, code: 'triangles' })

    const buffers = validJson()
    buffers.buffers = [{ byteLength: 1 }, { byteLength: 1 }]
    expect(inspectTenonOutputJson(buffers)).toMatchObject({ ok: false, code: 'buffers' })
  })

  it('requires a scene and rejects animations', () => {
    const noScene = validJson()
    delete noScene.scenes
    expect(inspectTenonOutputJson(noScene)).toMatchObject({ ok: false, code: 'scene' })

    const animations = validJson()
    animations.animations = [{ channels: [], samplers: [] }]
    expect(inspectTenonOutputJson(animations)).toMatchObject({ ok: false, code: 'animations' })
  })
})

describe('inspectTenonGlb', () => {
  it('rejects malformed bytes', () => {
    expect(inspectTenonGlb(new ArrayBuffer(8))).toMatchObject({ ok: false, code: 'invalid-glb' })
  })

  it('rejects an oversized container before parsing', () => {
    expect(inspectTenonGlb(new ArrayBuffer(TENON_OUTPUT_LIMITS.glbBytes + 1))).toMatchObject({
      ok: false,
      code: 'output-size',
    })
  })
})

class MemoryIO extends PlatformIO {
  protected async readURI(_uri: string, _type: 'view'): Promise<Uint8Array<ArrayBuffer>>
  protected async readURI(_uri: string, _type: 'text'): Promise<string>
  protected async readURI(_uri: string, _type: 'view' | 'text'): Promise<Uint8Array | string> {
    throw new Error('The generated fixture has no external resources.')
  }
  protected resolve(_base: string, path: string) {
    return path
  }
  protected dirname() {
    return ''
  }
}

async function boxGlb(): Promise<ArrayBuffer> {
  const document = new Document()
  const buffer = document.createBuffer('box')
  const position = document
    .createAccessor('POSITION')
    .setType('VEC3')
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setBuffer(buffer)
  const mesh = document
    .createMesh('box')
    .addPrimitive(document.createPrimitive().setAttribute('POSITION', position))
  const node = document.createNode('box').setMesh(mesh)
  document.createScene('Scene').addChild(node)
  const bytes = await new MemoryIO().writeBinary(document)
  return bytes.slice().buffer as ArrayBuffer
}

describe('parseTenonPreview', () => {
  it('parses a generated GLB into one detached root object', async () => {
    const glb = await boxGlb()
    const inspection = inspectTenonGlb(glb)
    expect(inspection.ok).toBe(true)
    const root = await parseTenonPreview(glb)
    expect(root.isObject3D).toBe(true)
    expect(root.parent).toBeNull()
  })
})
