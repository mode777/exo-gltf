import { describe, expect, it } from 'vitest'
import type { GeneratorInstanceView } from './generators'
import type { PanelGeneratorState, PanelRepairItem } from './panel-protocol'
import {
  generatorStateFromPanel,
  isPanelRequest,
  isPanelResponse,
  toPanelGenerator,
  toPanelGeneratorState,
  toPanelRepairItems,
} from './panel-protocol'
import type { TenonPayload } from './tenon'

const payload: TenonPayload = {
  version: 1,
  generator: {
    format: 'javascript-esm',
    formatVersion: 1,
    entry: 'createAsset',
    abi: { input: { kind: 'parameter-object' }, output: { kind: 'object3d' } },
    url: 'https://example.com/generator.js',
    source: 'x'.repeat(2_000_000),
    sha256: 'a'.repeat(64),
    imports: { three: 'https://example.com/three.js' },
  },
  parameters: {
    schema: [{ key: 'size', type: 'number', default: 1 }],
    values: { size: 1 },
  },
}

const instance: GeneratorInstanceView = {
  nodeIndex: 2,
  nodeName: 'Wrapper',
  title: 'TENON Box',
  payload,
  status: 'valid',
  issues: [],
  parameterCount: 1,
  sourceKind: 'inline',
  runtime: 'three 0.180.0',
}

describe('panel protocol', () => {
  it('strips inline generator source but keeps control metadata', () => {
    const view = toPanelGenerator(instance)
    expect(view.payload?.generator.source).toBeUndefined()
    expect(view.payload?.generator.url).toBe('https://example.com/generator.js')
    expect(view.payload?.parameters.schema).toHaveLength(1)
    expect(view.sourceKind).toBe('inline')
  })

  it('never forwards the gltf-transform node from the editor instance', () => {
    const withNode = { ...instance, node: { name: 'not cloneable' } }
    const view = toPanelGenerator(withNode as unknown as GeneratorInstanceView)
    expect('node' in view).toBe(false)
    expect(JSON.parse(JSON.stringify(view))).toEqual(view)
  })

  it('converts editor repair items to plain data without document targets', () => {
    const items = toPanelRepairItems([
      {
        id: 'reference:0',
        originalUri: 'missing.png',
        uri: 'assets/Logo.png',
        kind: 'image',
        targets: [{ kind: 'image', index: 0, property: {} as never }],
        path: '/relink/assets/Logo.png',
        status: 'resolved',
        relinked: true,
      },
    ])
    expect(items).toEqual([
      {
        id: 'reference:0',
        originalUri: 'missing.png',
        uri: 'assets/Logo.png',
        kind: 'image',
        path: '/relink/assets/Logo.png',
        status: 'resolved',
        relinked: true,
      },
    ])
  })

  it('round-trips generator state through the panel data shape', () => {
    const panelState: PanelGeneratorState = {
      nodeIndex: 2,
      draft: { size: 1.5 },
      phase: 'ready',
      error: null,
      live: true,
      previewValues: { size: 1.5 },
      applied: false,
      consent: null,
      sourceText: 'source',
      sourceTruncated: false,
    }
    const state = generatorStateFromPanel(panelState, [toPanelGenerator(instance)])
    expect(state?.instance.title).toBe('TENON Box')
    expect(state?.draft).toEqual({ size: 1.5 })
    expect(toPanelGeneratorState(state)).toEqual(panelState)
  })

  it('validates request and response envelopes', () => {
    expect(isPanelRequest({ type: 'panel-hello', editorId: 'editor-1' })).toBe(true)
    expect(isPanelRequest({ type: 'panel-command', editorId: 'editor-1' })).toBe(false)
    expect(
      isPanelResponse({
        type: 'panel-result',
        editorId: 'editor-1',
        requestId: 'panel-1',
        ok: true,
      }),
    ).toBe(true)
    expect(isPanelResponse({ type: 'panel-snapshot', editorId: 'editor-1' })).toBe(false)
  })

  it('round-trips repair rows as plain JSON', () => {
    const item: PanelRepairItem = {
      id: 'reference:0',
      originalUri: 'missing.png',
      uri: 'missing.png',
      kind: 'image',
      path: '/relink/missing.png',
      status: 'missing',
      relinked: false,
    }
    expect(JSON.parse(JSON.stringify(item))).toEqual(item)
  })
})
