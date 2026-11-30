import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseDocument } from './document'
import { findUnsupportedExtensions } from './extensions'
import { readDocumentJson } from './glb'
import { serializeDocument, type SaveContent } from './serialization'
import { TENON_EXTENSION, getTenonPayload } from './tenon-extension'
import { PLACEHOLDER_TEXTURE_DATA_URL, type PrefetchResult } from './resources'

const fixtureDir = join(process.cwd(), 'test-assets', 'tenon')

function fixtureBytes(name: string): Uint8Array<ArrayBuffer> {
  const buffer = readFileSync(join(fixtureDir, name))
  return new Uint8Array(buffer)
}

function emptyPrefetch(): PrefetchResult {
  return {
    urls: new Map(),
    raw: new Map(),
    probes: [],
    missingBuffers: [],
  }
}

function wrapperNode(document: NonNullable<Awaited<ReturnType<typeof parseDocument>>['document']>) {
  const node = document.getRoot().listNodes().find((entry) => entry.getName() === 'tenon-box-wrapper')
  if (!node) throw new Error('Fixture has no TENON wrapper node.')
  return node
}

function contentBytes(content: SaveContent): Uint8Array<ArrayBuffer> {
  if ('text' in content) return new TextEncoder().encode(content.text)
  return new Uint8Array(content.bytes)
}

describe('TENON_generator round-trip', () => {
  it('treats the extension as supported and keeps the payload through a GLB save', async () => {
    const bytes = fixtureBytes('box-tenon.glb')
    const { json } = readDocumentJson(bytes.buffer)
    expect(findUnsupportedExtensions(json)).toEqual([])

    const parsed = await parseDocument(bytes, emptyPrefetch())
    expect(parsed.error).toBeNull()
    expect(parsed.unsupportedExtensions).toEqual([])
    expect(parsed.document).not.toBeNull()

    const payload = getTenonPayload(wrapperNode(parsed.document!))
    expect(payload).toMatchObject({
      version: 1,
      generator: {
        format: 'javascript-esm',
        formatVersion: 1,
        entry: 'createAsset',
        runtime: { name: 'three', version: '0.180.0' },
      },
      parameters: { values: { size: 1, shape: 'box' } },
    })
    expect((payload as { generator: { sha256: string } }).generator.sha256).toMatch(/^[0-9a-f]{64}$/)

    const saved = await serializeDocument(parsed.document!, { format: 'glb' })
    const savedJson = readDocumentJson(contentBytes(saved).buffer).json
    expect(savedJson.extensionsUsed).toContain(TENON_EXTENSION)
    expect(savedJson.extensionsRequired ?? []).not.toContain(TENON_EXTENSION)
    const savedWrapper = (savedJson.nodes as Array<Record<string, unknown>>).find(
      (node) => node.name === 'tenon-box-wrapper',
    )
    expect(savedWrapper?.extensions).toMatchObject({ [TENON_EXTENSION]: payload })
  })

  it('preserves a malformed payload verbatim', async () => {
    const bytes = fixtureBytes('box-tenon-invalid.glb')
    const parsed = await parseDocument(bytes, emptyPrefetch())
    expect(parsed.document).not.toBeNull()
    expect(getTenonPayload(wrapperNode(parsed.document!))).toEqual({ version: 1 })

    const saved = await serializeDocument(parsed.document!, { format: 'glb' })
    const savedJson = readDocumentJson(contentBytes(saved).buffer).json
    const savedWrapper = (savedJson.nodes as Array<Record<string, unknown>>).find(
      (node) => node.name === 'tenon-box-wrapper',
    )
    expect((savedWrapper?.extensions as Record<string, unknown>)[TENON_EXTENSION]).toEqual({
      version: 1,
    })
  })

  it('keeps the payload when a relink re-parses the document', async () => {
    const payload = { version: 1, marker: 'keep-me' }
    const json = {
      asset: { version: '2.0' },
      extensionsUsed: [TENON_EXTENSION],
      scenes: [{ nodes: [0] }],
      nodes: [{ name: 'tenon-box-wrapper', extensions: { [TENON_EXTENSION]: payload } }],
      images: [{ uri: 'missing.png', mimeType: 'image/png' }],
      textures: [{ source: 0 }],
    }
    const bytes = new TextEncoder().encode(JSON.stringify(json)) as Uint8Array<ArrayBuffer>
    const png = Buffer.from(PLACEHOLDER_TEXTURE_DATA_URL.split(',')[1], 'base64')
    const parsed = await parseDocument(bytes, emptyPrefetch(), {
      overrides: new Map([['missing.png', new Uint8Array(png)]]),
    })
    expect(parsed.error).toBeNull()
    expect(parsed.document).not.toBeNull()
    expect(getTenonPayload(wrapperNode(parsed.document!))).toEqual(payload)
  })

  it('writes a required declaration as used-only', async () => {    const payload = {
      version: 1,
      generator: {
        format: 'javascript-esm',
        formatVersion: 1,
        entry: 'createAsset',
        abi: { input: { kind: 'parameter-object' }, output: { kind: 'object3d' } },
        runtime: { name: 'three', version: '0.180.0' },
        source: 'export function createAsset() {}',
        sha256: '0'.repeat(64),
      },
      parameters: { schema: [], values: {} },
    }
    const json = {
      asset: { version: '2.0' },
      extensionsUsed: [TENON_EXTENSION],
      extensionsRequired: [TENON_EXTENSION],
      scenes: [{ nodes: [0] }],
      nodes: [
        {
          name: 'wrapper',
          extensions: { [TENON_EXTENSION]: payload },
        },
      ],
    }
    const bytes = new TextEncoder().encode(JSON.stringify(json)) as Uint8Array<ArrayBuffer>
    const parsed = await parseDocument(bytes, emptyPrefetch())
    expect(parsed.document).not.toBeNull()

    const saved = await serializeDocument(parsed.document!, { format: 'gltf' })
    const savedJson = readDocumentJson(contentBytes(saved).buffer).json
    expect(savedJson.extensionsUsed).toContain(TENON_EXTENSION)
    expect(savedJson.extensionsRequired ?? []).not.toContain(TENON_EXTENSION)
    expect(
      (savedJson.nodes as Array<Record<string, unknown>>)[0].extensions,
    ).toMatchObject({ [TENON_EXTENSION]: payload })
  })
})
