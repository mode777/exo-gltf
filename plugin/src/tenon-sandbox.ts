/**
 * Host-side client for the TENON generator sandbox.
 *
 * A fresh hidden iframe is created for each run. The host hands it a private
 * MessagePort, waits for the pinned runtime to report its revision, sends the
 * source/entry/values and receives a GLB. The iframe is always removed.
 */

import { TENON_RUNTIME_REVISION, type TenonScalar } from './tenon'

export class TenonSandboxError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'TenonSandboxError'
  }
}

export interface TenonSandboxReady {
  revision: string | null
  runtimeError: string | null
}

export interface TenonSandboxRunMessage {
  token: string
  source: string
  entry: string
  values: Readonly<Record<string, TenonScalar>>
}

export interface TenonSandboxResultMessage {
  type: 'result'
  token: string
  ok: boolean
  glb?: ArrayBuffer
  error?: { code: string; message: string }
}

export interface TenonSandboxSession {
  readonly ready: Promise<TenonSandboxReady>
  run(message: TenonSandboxRunMessage): Promise<TenonSandboxResultMessage>
  dispose(): void
}

export interface TenonSandboxFactory {
  create(): TenonSandboxSession
}

export interface TenonRunOptions {
  loadTimeoutMs?: number
  runTimeoutMs?: number
  factory?: TenonSandboxFactory
  signal?: AbortSignal
}

export type TenonRunResult =
  | { ok: true; glb: ArrayBuffer; revision: string }
  | { ok: false; code: string; message: string }

const DEFAULT_LOAD_TIMEOUT = 5_000
const DEFAULT_RUN_TIMEOUT = 12_000
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024

function token(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function timeout<T>(promise: Promise<T>, ms: number, code: string, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TenonSandboxError(code, message)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** Default browser session: a hidden opaque-origin iframe plus a private port. */
export function createIframeSandbox(
  sandboxUrl = `${import.meta.env.BASE_URL}tenon-sandbox.html`,
): TenonSandboxSession {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.tabIndex = -1
  iframe.title = 'TENON generator sandbox'
  Object.assign(iframe.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '1px',
    height: '1px',
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
  })

  const channel = new MessageChannel()
  let disposed = false
  let pendingToken: string | null = null
  let resolveResult: ((message: TenonSandboxResultMessage) => void) | null = null

  const ready = new Promise<TenonSandboxReady>((resolve, reject) => {
    const loadTimer = setTimeout(() => {
      reject(new TenonSandboxError('sandbox-load-timeout', 'The generator sandbox did not load in time.'))
    }, 5_000)
    iframe.addEventListener(
      'load',
      () => {
        clearTimeout(loadTimer)
        iframe.contentWindow?.postMessage({ type: 'tenon-init' }, '*', [channel.port2])
      },
      { once: true },
    )
    iframe.addEventListener('error', () => {
      clearTimeout(loadTimer)
      reject(new TenonSandboxError('sandbox-load', 'The generator sandbox could not be loaded.'))
    })
    channel.port1.onmessage = (event: MessageEvent) => {
      const message = event.data as
        | { type?: string; revision?: string | null; runtimeError?: string | null }
        | TenonSandboxResultMessage
        | null
      if (!message || typeof message !== 'object') return
      if (message.type === 'ready') {
        const readyMessage = message as { revision?: string | null; runtimeError?: string | null }
        resolve({
          revision: readyMessage.revision ?? null,
          runtimeError: readyMessage.runtimeError ?? null,
        })
        return
      }
      if (message.type === 'result') {
        const result = message as TenonSandboxResultMessage
        if (pendingToken !== null && result.token !== pendingToken) return
        resolveResult?.(result)
        resolveResult = null
        pendingToken = null
      }
    }
    channel.port1.start()
  })

  iframe.src = sandboxUrl
  document.body.append(iframe)

  return {
    ready,
    run(message: TenonSandboxRunMessage): Promise<TenonSandboxResultMessage> {
      if (disposed) {
        return Promise.reject(new TenonSandboxError('sandbox-disposed', 'The generator sandbox is closed.'))
      }
      pendingToken = message.token
      return new Promise<TenonSandboxResultMessage>((resolve, reject) => {
        resolveResult = resolve
        try {
          channel.port1.postMessage({
            type: 'run',
            token: message.token,
            source: message.source,
            entry: message.entry,
            values: Object.entries(message.values),
          })
        } catch (error) {
          resolveResult = null
          pendingToken = null
          reject(
            new TenonSandboxError(
              'sandbox-post',
              `The generator sandbox could not receive the run: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
        }
      })
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      resolveResult = null
      pendingToken = null
      channel.port1.close()
      iframe.remove()
    },
  }
}

/**
 * Runs a generator in a fresh sandbox and returns the GLB. All failures are
 * returned as a stable code plus a short message; nothing throws.
 */
export async function runTenonGenerator(
  message: Omit<TenonSandboxRunMessage, 'token'>,
  options: TenonRunOptions = {},
): Promise<TenonRunResult> {
  if (options.signal?.aborted) {
    return { ok: false, code: 'cancelled', message: 'The generator run was cancelled.' }
  }
  const factory = options.factory ?? { create: () => createIframeSandbox() }
  let session: TenonSandboxSession
  try {
    session = factory.create()
  } catch (error) {
    return {
      ok: false,
      code: 'sandbox-create',
      message: error instanceof Error ? error.message : String(error),
    }
  }

  try {
    const ready = await timeout(
      session.ready,
      options.loadTimeoutMs ?? DEFAULT_LOAD_TIMEOUT,
      'sandbox-load-timeout',
      'The generator sandbox did not become ready in time.',
    )
    if (ready.runtimeError) {
      return {
        ok: false,
        code: 'runtime-unavailable',
        message: `The sandbox runtime could not be loaded: ${ready.runtimeError}`,
      }
    }
    if (ready.revision !== TENON_RUNTIME_REVISION) {
      return {
        ok: false,
        code: 'runtime-mismatch',
        message: `The sandbox reported three.js revision ${ready.revision ?? 'unknown'}; expected ${TENON_RUNTIME_REVISION}.`,
      }
    }

    const result = await timeout(
      session.run({ ...message, token: token() }),
      options.runTimeoutMs ?? DEFAULT_RUN_TIMEOUT,
      'timeout',
      'The generator did not finish within the sandbox time limit.',
    )
    if (!result.ok) {
      return {
        ok: false,
        code: result.error?.code ?? 'generator',
        message: result.error?.message ?? 'The generator failed.',
      }
    }
    const glb = result.glb
    if (!(glb instanceof ArrayBuffer) || glb.byteLength === 0) {
      return { ok: false, code: 'output', message: 'The sandbox returned no binary glTF.' }
    }
    if (glb.byteLength > MAX_OUTPUT_BYTES) {
      return {
        ok: false,
        code: 'output-size',
        message: `The generated asset is ${glb.byteLength} bytes; the limit is ${MAX_OUTPUT_BYTES}.`,
      }
    }
    return { ok: true, glb, revision: ready.revision }
  } catch (error) {
    if (error instanceof TenonSandboxError) {
      return { ok: false, code: error.code, message: error.message }
    }
    return {
      ok: false,
      code: 'sandbox',
      message: error instanceof Error ? error.message : String(error),
    }
  } finally {
    session.dispose()
  }
}
