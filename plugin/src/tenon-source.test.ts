import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTenonSourceCache, loadTenonSource, sha256Hex, type TenonFetch } from './tenon-source'
import type { TenonPayload } from './tenon'

const SOURCE = 'export function createAsset() { return {} }'

function payload(overrides: Partial<TenonPayload['generator']> = {}): TenonPayload {
  return {
    version: 1,
    generator: {
      format: 'javascript-esm',
      formatVersion: 1,
      entry: 'createAsset',
      abi: { input: { kind: 'parameter-object' }, output: { kind: 'object3d' } },
      runtime: { name: 'three', version: '0.180.0' },
      source: SOURCE,
      sha256: 'a'.repeat(64),
      ...overrides,
    },
    parameters: { schema: [], values: {} },
  }
}

function fakeResponse(
  bytes: Uint8Array,
  options: { url?: string; status?: number; contentLength?: number } = {},
): Response {
  const status = options.status ?? 200
  return {
    ok: status >= 200 && status < 300,
    status,
    url: options.url ?? 'https://example.com/generator.mjs',
    headers: new Headers(
      options.contentLength === undefined
        ? {}
        : { 'content-length': String(options.contentLength) },
    ),
    arrayBuffer: async () => bytes.slice().buffer,
  } as unknown as Response
}

beforeEach(() => clearTenonSourceCache())

describe('sha256Hex', () => {
  it('matches the known SHA-256 of "abc"', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })
})

describe('loadTenonSource', () => {
  it('accepts inline source whose hash matches', async () => {
    const result = await loadTenonSource(payload({ sha256: await sha256Hex(new TextEncoder().encode(SOURCE)) }))
    expect(result).toMatchObject({
      ok: true,
      source: { kind: 'inline', text: SOURCE, origin: 'inline', fetched: false },
    })
  })

  it('rejects inline source with a mismatched hash', async () => {
    const result = await loadTenonSource(payload())
    expect(result).toMatchObject({ ok: false, code: 'source-hash-mismatch', expected: 'a'.repeat(64) })
  })

  it('fetches a URL source once and caches it by URL and hash', async () => {
    const bytes = new TextEncoder().encode(SOURCE)
    const hash = await sha256Hex(bytes)
    const fetchImpl = vi.fn(async () => fakeResponse(bytes))
    const request = payload({ source: undefined, url: 'https://example.com/generator.mjs', sha256: hash })

    const first = await loadTenonSource(request, { fetch: fetchImpl as unknown as TenonFetch })
    expect(first).toMatchObject({
      ok: true,
      source: {
        kind: 'url',
        text: SOURCE,
        origin: 'https://example.com',
        fetched: true,
        url: 'https://example.com/generator.mjs',
      },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    const second = await loadTenonSource(request, { fetch: fetchImpl as unknown as TenonFetch })
    expect(second.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('rejects a non-HTTPS URL without fetching', async () => {
    const fetchImpl = vi.fn()
    const result = await loadTenonSource(
      payload({ source: undefined, url: 'http://example.com/generator.mjs' }),
      { fetch: fetchImpl as unknown as TenonFetch },
    )
    expect(result).toMatchObject({ ok: false, code: 'source-url-invalid' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('reports HTTP errors and fetch failures', async () => {
    const hash = await sha256Hex(new TextEncoder().encode(SOURCE))
    const request = payload({ source: undefined, url: 'https://example.com/generator.mjs', sha256: hash })
    const notFound = await loadTenonSource(request, {
      fetch: (async () => fakeResponse(new Uint8Array(), { status: 404 })) as TenonFetch,
    })
    expect(notFound).toMatchObject({ ok: false, code: 'source-http' })

    const failed = await loadTenonSource(request, {
      fetch: (async () => {
        throw new Error('offline')
      }) as TenonFetch,
    })
    expect(failed).toMatchObject({ ok: false, code: 'source-fetch-failed' })
  })

  it('rejects oversized source before reading it', async () => {
    const result = await loadTenonSource(
      payload({ source: undefined, url: 'https://example.com/generator.mjs' }),
      {
        fetch: (async () =>
          fakeResponse(new Uint8Array(0), {
            contentLength: 3 * 1024 * 1024,
          })) as TenonFetch,
      },
    )
    expect(result).toMatchObject({ ok: false, code: 'source-too-large' })
  })

  it('rejects source that is not valid UTF-8', async () => {
    const bytes = new Uint8Array([0xc3, 0x28])
    const hash = await sha256Hex(bytes)
    const result = await loadTenonSource(
      payload({ source: undefined, url: 'https://example.com/generator.mjs', sha256: hash }),
      { fetch: (async () => fakeResponse(bytes)) as TenonFetch },
    )
    expect(result).toMatchObject({ ok: false, code: 'source-not-utf8' })
  })

  it('rejects a redirect away from HTTPS', async () => {
    const bytes = new TextEncoder().encode(SOURCE)
    const hash = await sha256Hex(bytes)
    const result = await loadTenonSource(
      payload({ source: undefined, url: 'https://example.com/generator.mjs', sha256: hash }),
      {
        fetch: (async () =>
          fakeResponse(bytes, { url: 'http://example.com/generator.mjs' })) as TenonFetch,
      },
    )
    expect(result).toMatchObject({ ok: false, code: 'source-url-invalid' })
  })
})
