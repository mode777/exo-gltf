import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bakeAo, disposeAoStudio, type BakeAoOptions } from './ao-studio'

const mocks = vi.hoisted(() => ({
  bake: vi.fn(),
  dispose: vi.fn(),
  createStudio: vi.fn(),
}))

vi.mock('lightmap-studio', () => ({
  createStudio: mocks.createStudio,
  isAbortError: () => false,
}))

function studio() {
  return {
    bake: mocks.bake,
    dispose: mocks.dispose,
    version: '0.4.0',
    gl: null,
    disposed: false,
    unwrap: vi.fn(),
  }
}

function options(overrides: Partial<BakeAoOptions> = {}): BakeAoOptions {
  return {
    settings: { quality: 'preview', texelsPerUnit: 16, padding: 8 },
    signal: new AbortController().signal,
    onProgress: vi.fn(),
    ...overrides,
  }
}

beforeEach(() => {
  disposeAoStudio()
  mocks.bake.mockReset()
  mocks.bake.mockResolvedValue({})
  mocks.dispose.mockReset()
  mocks.createStudio.mockReset()
  mocks.createStudio.mockResolvedValue(studio())
})

afterEach(() => {
  disposeAoStudio()
})

describe('bakeAo', () => {
  it('passes the uniform sky, one bounce and atlas settings without occluders', async () => {
    await bakeAo([], options())

    expect(mocks.bake).toHaveBeenCalledTimes(1)
    const input = mocks.bake.mock.calls[0]![0]
    expect(input.meshes).toEqual([])
    expect(input.lighting.ambient).toEqual([0, 0, 0])
    expect(input.lighting.environment.width).toBe(2)
    expect(input.lighting.environment.height).toBe(2)
    expect(input.atlas).toEqual({ texelsPerUnit: 16, padding: 8 })
    expect(input.options).toEqual({ bounces: 1 })
    expect('occluders' in input).toBe(false)
  })

  it('passes bake-only occluders through unchanged', async () => {
    const occluders = [
      {
        name: 'AO ground plane',
        positions: new Float32Array([0, -1, 0, 1, -1, 0, 1, -1, 1, 0, -1, 1]),
        normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
        indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
      },
    ]

    await bakeAo([], options({ occluders }))

    expect(mocks.bake.mock.calls[0]![0].occluders).toBe(occluders)
  })

  it('omits an empty occluder list', async () => {
    await bakeAo([], options({ occluders: [] }))

    expect('occluders' in mocks.bake.mock.calls[0]![0]).toBe(false)
  })
})
