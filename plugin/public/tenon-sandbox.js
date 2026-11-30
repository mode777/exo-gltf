/**
 * TENON generator sandbox.
 *
 * This page runs in an opaque-origin iframe (`sandbox="allow-scripts"`) with a
 * CSP that denies network, nested frames and workers. It imports the pinned
 * three.js runtime through the import map in the HTML, receives a private
 * MessagePort from the host, and never touches the Exo SDK or the parent DOM.
 */

let THREE = null
let GLTFExporter = null
let runtimeError = null

// Load the pinned runtime without blocking the message listener. A failed
// import is reported to the host instead of silently leaving the frame dead.
const runtimeReady = (async () => {
  try {
    THREE = await import('three')
    ;({ GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'))
  } catch (error) {
    runtimeError = error instanceof Error ? error.message : String(error)
  }
})()

const LIMITS = {
  sourceBytes: 2 * 1024 * 1024,
  glbBytes: 8 * 1024 * 1024,
  values: 256,
}

const ALLOWED_SPECIFIERS = new Set([
  'three',
  'three/addons/exporters/GLTFExporter.js',
  'three/addons/geometries/ConvexGeometry.js',
  'three/addons/utils/BufferGeometryUtils.js',
])

class SandboxError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'SandboxError'
    this.code = code
  }
}

let port = null
let running = false

window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return
  if (!event.data || event.data.type !== 'tenon-init') return
  if (port) return
  const next = event.ports && event.ports[0]
  if (!next) return
  port = next
  port.onmessage = (message) => {
    void handleRun(message.data)
  }
  port.start?.()
  void runtimeReady.then(() => {
    port?.postMessage({
      type: 'ready',
      revision: THREE?.REVISION ?? null,
      runtimeError,
      limits: LIMITS,
    })
  })
})

function post(message, transfer) {
  try {
    port?.postMessage(message, transfer)
  } catch {
    // The host removed the iframe; there is nothing left to report to.
  }
}

function describe(error) {
  return {
    code: error instanceof SandboxError ? error.code : 'generator',
    message:
      error instanceof Error
        ? String(error.message).slice(0, 500)
        : String(error).slice(0, 500),
  }
}

async function handleRun(message) {
  if (!message || message.type !== 'run') return
  const token = typeof message.token === 'string' ? message.token : ''
  if (running) {
    post({ type: 'result', token, ok: false, error: describe(new SandboxError('busy', 'A generator is already running.')) })
    return
  }
  running = true
  try {
    const glb = await run(message)
    post({ type: 'result', token, ok: true, glb }, [glb])
  } catch (error) {
    post({ type: 'result', token, ok: false, error: describe(error) })
  } finally {
    running = false
  }
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function preflight(source) {
  if (typeof source !== 'string' || source.length === 0) {
    throw new SandboxError('source', 'The generator source is empty.')
  }
  if (new TextEncoder().encode(source).byteLength > LIMITS.sourceBytes) {
    throw new SandboxError('source-size', 'The generator source exceeds the sandbox limit.')
  }
  const code = stripComments(source)
  if (/\bimport\s*\.\s*meta\b/.test(code)) {
    throw new SandboxError('import-meta', 'The generator uses import.meta, which version 1 does not support.')
  }
  if (/\bimport\s*\(\s*['"`]/.test(code)) {
    throw new SandboxError('dynamic-import', 'The generator uses a dynamic import, which version 1 does not support.')
  }
  if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(code)) {
    throw new SandboxError('eval', 'The generator uses eval or Function, which the sandbox denies.')
  }

  const specifiers = []
  const pattern = /^\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm
  for (const match of code.matchAll(pattern)) specifiers.push(match[1])
  for (const specifier of specifiers) {
    if (specifier.startsWith('.') || specifier.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(specifier)) {
      throw new SandboxError(
        'unsupported-import',
        `The generator imports "${specifier}"; relative and URL imports are not supported.`,
      )
    }
    if (!ALLOWED_SPECIFIERS.has(specifier)) {
      throw new SandboxError(
        'unsupported-import',
        `The generator imports "${specifier}", which this plugin's local three.js runtime does not provide.`,
      )
    }
  }
}

async function run(message) {
  await runtimeReady
  if (runtimeError || !THREE || !GLTFExporter) {
    throw new SandboxError(
      'runtime-unavailable',
      `The sandbox runtime could not be loaded: ${runtimeError ?? 'unknown error'}`,
    )
  }
  const source = message.source
  preflight(source)

  const entry = typeof message.entry === 'string' ? message.entry : ''
  if (entry.length === 0) throw new SandboxError('entry', 'The generator entry is empty.')
  if (!Array.isArray(message.values) || message.values.length > LIMITS.values) {
    throw new SandboxError('values', 'The generator input is missing or too large.')
  }

  const input = Object.create(null)
  for (const pair of message.values) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string') continue
    const value = pair[1]
    if (
      typeof value !== 'string' &&
      typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))
    ) {
      throw new SandboxError('values', `The value for "${pair[0]}" is not a JSON scalar.`)
    }
    input[pair[0]] = value
  }

  const blob = new Blob([source], { type: 'text/javascript' })
  const url = URL.createObjectURL(blob)
  let module
  try {
    module = await import(/* @vite-ignore */ url)
  } catch (error) {
    throw new SandboxError(
      'module-import',
      `The generator module could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
    )
  } finally {
    URL.revokeObjectURL(url)
  }

  const fn = entry === 'default' ? module.default : module[entry]
  if (typeof fn !== 'function') {
    throw new SandboxError('entry-missing', `The generator module has no function export named "${entry}".`)
  }

  let result
  try {
    result = await fn(input)
  } catch (error) {
    throw new SandboxError(
      'generator',
      `The generator threw: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  if (!result || result.isObject3D !== true) {
    throw new SandboxError('abi-output', 'The generator did not return a three.js Object3D.')
  }
  if (result.isScene === true) {
    throw new SandboxError('abi-scene', 'The generator returned a Scene; the ABI requires a non-Scene Object3D.')
  }

  result.traverse((object) => {
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : []
    for (const material of materials) {
      if (material && (material.isShaderMaterial === true || material.isRawShaderMaterial === true)) {
        throw new SandboxError(
          'material',
          'The generator returned a ShaderMaterial, which the isolated exporter cannot represent.',
        )
      }
    }
  })

  clearUserData(result)
  const scene = new THREE.Scene()
  scene.name = 'tenon-sandbox-scene'
  scene.add(result)

  let glb
  try {
    const exporter = new GLTFExporter()
    glb = await exporter.parseAsync(scene, {
      binary: true,
      trs: true,
      onlyVisible: false,
      includeCustomExtensions: false,
      maxTextureSize: 2048,
    })
  } catch (error) {
    throw new SandboxError(
      'export',
      `The generated object could not be serialized: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  if (!(glb instanceof ArrayBuffer)) {
    throw new SandboxError('export', 'The exporter did not return binary glTF.')
  }
  if (glb.byteLength > LIMITS.glbBytes) {
    throw new SandboxError('output-size', 'The generated asset exceeds the sandbox output limit.')
  }
  return glb
}

function clearUserData(root) {
  root.traverse((object) => {
    const userData = object.userData
    if (userData && typeof userData === 'object') {
      for (const key of Object.keys(userData)) delete userData[key]
    }
  })
}
