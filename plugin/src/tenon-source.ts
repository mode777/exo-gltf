/**
 * Generator source acquisition for `TENON_generator`.
 *
 * The host, never the sandbox, fetches the source. Only absolute HTTPS URLs
 * are accepted; inline source is hashed from its UTF-8 encoding. Every source
 * is size-limited, decoded as strict UTF-8 and verified against the payload's
 * SHA-256 before it can reach the sandbox.
 */

import { TENON_SUPPORTED_SOURCE_LIMIT, type TenonPayload } from './tenon'

export type TenonSourceCode =
  | 'source-missing'
  | 'source-url-invalid'
  | 'source-too-large'
  | 'source-fetch-failed'
  | 'source-http'
  | 'source-not-utf8'
  | 'source-hash-mismatch'

export interface TenonSource {
  kind: 'url' | 'inline'
  text: string
  bytes: Uint8Array<ArrayBuffer>
  sha256: string
  origin: string
  url?: string
  fetched: boolean
}

export type TenonSourceResult =
  | { ok: true; source: TenonSource }
  | {
      ok: false
      code: TenonSourceCode
      message: string
      url?: string
      expected?: string
      actual?: string
    }

export type TenonFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

const sourceCache = new Map<string, TenonSource>()

/** Session cache is intentionally in-memory; a reload re-verifies the hash. */
export function clearTenonSourceCache(): void {
  sourceCache.clear()
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer> | ArrayBuffer): Promise<string> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const digest = await crypto.subtle.digest('SHA-256', view)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function failure(
  code: TenonSourceCode,
  message: string,
  extra: { url?: string; expected?: string; actual?: string } = {},
): TenonSourceResult {
  return { ok: false, code, message, ...extra }
}

function httpsUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

function decodeUtf8(bytes: Uint8Array<ArrayBuffer>): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

async function verified(
  kind: 'url' | 'inline',
  bytes: Uint8Array<ArrayBuffer>,
  expected: string,
  origin: string,
  url: string | undefined,
  fetched: boolean,
): Promise<TenonSourceResult> {
  if (bytes.byteLength > TENON_SUPPORTED_SOURCE_LIMIT) {
    return failure(
      'source-too-large',
      `The generator source is ${bytes.byteLength} bytes; the limit is ${TENON_SUPPORTED_SOURCE_LIMIT}.`,
      url ? { url } : {},
    )
  }
  const actual = await sha256Hex(bytes)
  if (actual !== expected) {
    return failure(
      'source-hash-mismatch',
      'The generator source does not match the SHA-256 declared in the file.',
      { ...(url ? { url } : {}), expected, actual },
    )
  }
  const text = decodeUtf8(bytes)
  if (text === null) {
    return failure('source-not-utf8', 'The generator source is not valid UTF-8.', url ? { url } : {})
  }
  return {
    ok: true,
    source: {
      kind,
      text,
      bytes,
      sha256: actual,
      origin,
      ...(url ? { url } : {}),
      fetched,
    },
  }
}

export interface LoadTenonSourceOptions {
  fetch?: TenonFetch
  signal?: AbortSignal
}

/**
 * Resolves the payload's source. Inline source wins over a URL when both are
 * present, matching the extension contract. A URL source is fetched only when
 * it is not already cached for the same URL and hash.
 */
export async function loadTenonSource(
  payload: TenonPayload,
  options: LoadTenonSourceOptions = {},
): Promise<TenonSourceResult> {
  const generator = payload.generator
  const expected = generator.sha256

  if (typeof generator.source === 'string' && generator.source.length > 0) {
    const bytes = new TextEncoder().encode(generator.source)
    return verified('inline', bytes, expected, 'inline', undefined, false)
  }

  if (typeof generator.url !== 'string' || generator.url.length === 0) {
    return failure('source-missing', 'The generator has neither inline source nor a source URL.')
  }
  const url = httpsUrl(generator.url)
  if (!url) {
    return failure('source-url-invalid', 'The generator URL must be an absolute https:// URL.', {
      url: generator.url,
    })
  }

  const cacheKey = `${url.href}\n${expected}`
  const cached = sourceCache.get(cacheKey)
  if (cached) return { ok: true, source: cached }

  const fetchImpl = options.fetch ?? fetch
  let response: Response
  try {
    response = await fetchImpl(url.href, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-cache',
      redirect: 'follow',
      signal: options.signal,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return failure('source-fetch-failed', `The generator source could not be fetched: ${message}`, {
      url: url.href,
    })
  }

  if (!response.ok) {
    return failure('source-http', `The generator source returned HTTP ${response.status}.`, {
      url: response.url || url.href,
    })
  }
  const finalUrl = response.url ? httpsUrl(response.url) : url
  if (!finalUrl) {
    return failure('source-url-invalid', 'The generator source redirected to a non-HTTPS URL.', {
      url: response.url,
    })
  }

  const declaredLength = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declaredLength) && declaredLength > TENON_SUPPORTED_SOURCE_LIMIT) {
    return failure(
      'source-too-large',
      `The generator source declares ${declaredLength} bytes; the limit is ${TENON_SUPPORTED_SOURCE_LIMIT}.`,
      { url: finalUrl.href },
    )
  }

  let buffer: ArrayBuffer
  try {
    buffer = await response.arrayBuffer()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return failure('source-fetch-failed', `The generator source could not be read: ${message}`, {
      url: finalUrl.href,
    })
  }
  if (buffer.byteLength > TENON_SUPPORTED_SOURCE_LIMIT) {
    return failure(
      'source-too-large',
      `The generator source is ${buffer.byteLength} bytes; the limit is ${TENON_SUPPORTED_SOURCE_LIMIT}.`,
      { url: finalUrl.href },
    )
  }

  const bytes = new Uint8Array(buffer)
  const result = await verified('url', bytes, expected, finalUrl.origin, finalUrl.href, true)
  if (result.ok) sourceCache.set(cacheKey, result.source)
  return result
}
