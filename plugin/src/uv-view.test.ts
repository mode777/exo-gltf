// @vitest-environment jsdom
import { Document, type TypedArray } from '@gltf-transform/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UvView } from './uv-view'

function accessor(
  document: Document,
  name: string,
  array: Float32Array | Uint32Array,
  type: 'VEC3' | 'VEC2' | 'SCALAR',
) {
  const buffer = document.getRoot().listBuffers()[0] ?? document.createBuffer('buffer')
  return document.createAccessor(name, buffer).setArray(array as TypedArray).setType(type)
}

function documentWithTextures(): Document {
  const document = new Document()
  const base = document
    .createTexture('Albedo')
    .setImage(Uint8Array.from([1, 2, 3]))
    .setMimeType('image/ktx2')
  const ao = document
    .createTexture('Baked ambient occlusion')
    .setImage(Uint8Array.from([4, 5, 6]))
    .setMimeType('image/ktx2')
  const material = document
    .createMaterial('surface')
    .setBaseColorTexture(base)
    .setOcclusionTexture(ao)
  material.getBaseColorTextureInfo()!.setTexCoord(0)
  material.getOcclusionTextureInfo()!.setTexCoord(1)
  const primitive = document
    .createPrimitive()
    .setAttribute(
      'POSITION',
      accessor(document, 'pos', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3'),
    )
    .setAttribute('TEXCOORD_0', accessor(document, 'uv0', new Float32Array([0, 0, 1, 0, 0, 1]), 'VEC2'))
    .setAttribute('TEXCOORD_1', accessor(document, 'uv1', new Float32Array([0.2, 0.2, 0.8, 0.2, 0.2, 0.8]), 'VEC2'))
    .setIndices(accessor(document, 'idx', new Uint32Array([0, 1, 2]), 'SCALAR'))
    .setMaterial(material)
  document.createMesh('triangle').addPrimitive(primitive)
  return document
}

let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    drawImage: vi.fn(),
    strokeRect: vi.fn(),
    createPattern: vi.fn(() => ({})),
    stroke: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('UV view', () => {
  it('populates controls and switches to the AO atlas', () => {
    const view = new UvView(host)
    view.setDocument(documentWithTextures())

    const setSelect = host.querySelector('[data-uv-set]') as HTMLSelectElement
    const textureSelect = host.querySelector('[data-uv-texture]') as HTMLSelectElement
    expect([...setSelect.options].map((option) => option.textContent)).toEqual(['UV0', 'UV1'])
    expect([...textureSelect.options].map((option) => option.textContent)).toContain(
      'Baked ambient occlusion · occlusion',
    )

    expect(view.selectAtlas()).toBe(true)
    expect(setSelect.value).toBe('1')
    expect(textureSelect.value).toBe('texture:1')

    view.setAtlasSummary({
      width: 512,
      height: 256,
      texelsPerUnit: 16,
      padding: 8,
      charts: 42,
      utilization: 0.75,
      uvSet: 1,
    })
    const status = host.querySelector('[data-uv-status]')?.textContent ?? ''
    expect(status).toContain('UV1 · 1 triangles · 1 islands')
    expect(status).toContain('Atlas 512×256')
    expect(status).toContain('padding 8')
    expect(status).toContain('75% used')

    view.dispose()
    expect(host.querySelector('.uv-view-panel')).toBeNull()
  })

  it('shows an empty message without UV geometry', () => {
    const view = new UvView(host)
    view.setDocument(new Document())
    expect((host.querySelector('[data-uv-set]') as HTMLSelectElement).disabled).toBe(true)
    expect(host.querySelector('.uv-empty')?.hasAttribute('hidden')).toBe(false)
    view.dispose()
  })
})
