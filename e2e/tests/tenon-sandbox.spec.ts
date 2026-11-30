import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

/**
 * Focused sandbox tests: serves the static TENON sandbox page and its pinned
 * runtime from `plugin/public`, runs generator sources through an
 * opaque-origin iframe, and checks that a GLB comes back over the private port.
 */

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const publicDir = join(repoRoot, 'plugin', 'public')
const generatorSource = readFileSync(
  join(repoRoot, 'plugin', 'test-assets', 'tenon', 'generator.mjs'),
  'utf8',
)

const convexSource = `import * as THREE from 'three'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'

export function createAsset() {
  const points = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 1, 1),
  ]
  const mesh = new THREE.Mesh(
    new ConvexGeometry(points),
    new THREE.MeshBasicMaterial({ color: '#6d6660' }),
  )
  mesh.name = 'convex-hull'
  return mesh
}
`

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
}

async function installRoutes(page: Page): Promise<void> {
  await page.route('https://tenon.test/**', async (route) => {
    const url = new URL(route.request().url())
    const path = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    const file = join(publicDir, path)
    try {
      const body = readFileSync(file)
      await route.fulfill({
        status: 200,
        headers: {
          'content-type': MIME[extname(file)] ?? 'application/octet-stream',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store',
        },
        body,
      })
    } catch {
      await route.fulfill({ status: 404, body: 'not found' })
    }
  })
}

interface SandboxResult {
  ok: boolean
  bytes: number
  magic: string
  error: unknown
}

async function runSandbox(
  page: Page,
  source: string,
  values: Array<[string, string | number | boolean]>,
): Promise<SandboxResult> {
  const html = `<!doctype html>
<html><body>
<script>
window.__TENON_TEST__ = new Promise((resolve) => {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.src = 'https://tenon.test/tenon-sandbox.html'
  iframe.style.width = '1px'
  iframe.style.height = '1px'
  document.body.append(iframe)
  iframe.addEventListener('load', () => {
    const channel = new MessageChannel()
    channel.port1.onmessage = (event) => {
      const data = event.data || {}
      if (data.type === 'ready') {
        channel.port1.postMessage({
          type: 'run',
          token: 'test-run',
          source: ${JSON.stringify(source)},
          entry: 'createAsset',
          values: ${JSON.stringify(values)},
        })
      }
      if (data.type === 'result') {
        const glb = data.glb
        resolve({
          ok: data.ok,
          bytes: glb ? glb.byteLength : 0,
          magic: glb ? new TextDecoder().decode(new Uint8Array(glb, 0, 4)) : '',
          error: data.error || null,
        })
      }
    }
    iframe.contentWindow.postMessage({ type: 'tenon-init' }, '*', [channel.port2])
  })
})
</script>
</body></html>`

  await page.setContent(html)
  return page.evaluate(
    () => (window as unknown as { __TENON_TEST__: Promise<SandboxResult> }).__TENON_TEST__,
  )
}

test('sandbox runs a generator and returns a GLB', async ({ page }) => {
  await installRoutes(page)
  const result = await runSandbox(page, generatorSource, [
    ['size', 1],
    ['shape', 'box'],
    ['color', '#6d6660'],
    ['wireframe', false],
  ])
  expect(result).toMatchObject({ ok: true, magic: 'glTF' })
  expect(result.bytes).toBeGreaterThan(100)
})

test('sandbox resolves the vendored ConvexGeometry addon', async ({ page }) => {
  await installRoutes(page)
  const result = await runSandbox(page, convexSource, [])
  expect(result).toMatchObject({ ok: true, magic: 'glTF' })
  expect(result.bytes).toBeGreaterThan(100)
})
