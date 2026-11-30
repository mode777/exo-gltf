import { describe, expect, it, vi } from 'vitest'
import {
  runTenonGenerator,
  type TenonSandboxFactory,
  type TenonSandboxResultMessage,
  type TenonSandboxSession,
} from './tenon-sandbox'

function session(
  overrides: Partial<TenonSandboxSession> = {},
): TenonSandboxSession {
  return {
    ready: Promise.resolve({ revision: '180', runtimeError: null }),
    run: vi.fn(async (): Promise<TenonSandboxResultMessage> => ({
      type: 'result',
      token: 't',
      ok: true,
      glb: new ArrayBuffer(64),
    })),
    dispose: vi.fn(),
    ...overrides,
  }
}

function factory(value: TenonSandboxSession): TenonSandboxFactory {
  return { create: () => value }
}

const message = {
  source: 'export function createAsset() {}',
  entry: 'createAsset',
  values: { size: 1 },
}

describe('runTenonGenerator', () => {
  it('returns a GLB and disposes the sandbox', async () => {
    const fake = session()
    const result = await runTenonGenerator(message, { factory: factory(fake) })
    expect(result).toMatchObject({ ok: true, revision: '180' })
    expect(fake.run).toHaveBeenCalledWith(
      expect.objectContaining({ source: message.source, entry: 'createAsset' }),
    )
    expect(fake.dispose).toHaveBeenCalledTimes(1)
  })

  it('reports a runtime load error', async () => {
    const fake = session({
      ready: Promise.resolve({ revision: null, runtimeError: 'Failed to fetch' }),
    })
    const result = await runTenonGenerator(message, { factory: factory(fake) })
    expect(result).toMatchObject({ ok: false, code: 'runtime-unavailable' })
    expect(fake.dispose).toHaveBeenCalledTimes(1)
  })

  it('rejects a runtime revision mismatch', async () => {
    const fake = session({
      ready: Promise.resolve({ revision: '181', runtimeError: null }),
    })
    const result = await runTenonGenerator(message, { factory: factory(fake) })
    expect(result).toMatchObject({ ok: false, code: 'runtime-mismatch' })
  })

  it('reports generator errors', async () => {
    const fake = session({
      run: vi.fn(async (): Promise<TenonSandboxResultMessage> => ({
        type: 'result',
        token: 't',
        ok: false,
        error: { code: 'abi-output', message: 'Not an Object3D.' },
      })),
    })
    const result = await runTenonGenerator(message, { factory: factory(fake) })
    expect(result).toMatchObject({ ok: false, code: 'abi-output', message: 'Not an Object3D.' })
  })

  it('times out a hung generator and disposes it', async () => {
    const fake = session({
      run: vi.fn(() => new Promise<TenonSandboxResultMessage>(() => undefined)),
    })
    const result = await runTenonGenerator(message, {
      factory: factory(fake),
      runTimeoutMs: 10,
    })
    expect(result).toMatchObject({ ok: false, code: 'timeout' })
    expect(fake.dispose).toHaveBeenCalledTimes(1)
  })

  it('rejects empty and oversized output', async () => {
    const empty = session({
      run: vi.fn(async (): Promise<TenonSandboxResultMessage> => ({
        type: 'result',
        token: 't',
        ok: true,
        glb: new ArrayBuffer(0),
      })),
    })
    expect(await runTenonGenerator(message, { factory: factory(empty) })).toMatchObject({
      ok: false,
      code: 'output',
    })

    const huge = session({
      run: vi.fn(async (): Promise<TenonSandboxResultMessage> => ({
        type: 'result',
        token: 't',
        ok: true,
        glb: new ArrayBuffer(8 * 1024 * 1024 + 1),
      })),
    })
    expect(await runTenonGenerator(message, { factory: factory(huge) })).toMatchObject({
      ok: false,
      code: 'output-size',
    })
  })

  it('does not create a sandbox when already aborted', async () => {
    const create = vi.fn()
    const controller = new AbortController()
    controller.abort()
    const result = await runTenonGenerator(message, {
      factory: { create },
      signal: controller.signal,
    })
    expect(result).toMatchObject({ ok: false, code: 'cancelled' })
    expect(create).not.toHaveBeenCalled()
  })
})
