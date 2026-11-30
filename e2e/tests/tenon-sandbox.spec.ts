import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

/**
 * Focused sandbox spike: serves the static TENON sandbox page and its pinned
 * runtime from `plugin/public`, runs the synthetic generator through an
 * opaque-origin iframe, and checks that a GLB comes back over the private port.
 */

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const publicDir = join(repoRoot, 'plugin', 'public')
const generatorSource = readFileSync(
  join(repoRoot, 'plugin', 'test-assets', 'tenon', 'generator.mjs'),
  'utf8',
)

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
}

test('sandbox runs a generator and returns a GLB', async ({ page }) => {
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
          source: ${JSON.stringify(generatorSource)},
          entry: 'createAsset',
          values: [['size', 1], ['shape', 'box'], ['color', '#6d6660'], ['wireframe', false]],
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
  const result = await page.evaluate(() => (window as unknown as { __TENON_TEST__: Promise<unknown> }).__TENON_TEST__)
  expect(result).toMatchObject({ ok: true, magic: 'glTF' })
  expect((result as { bytes: number }).bytes).toBeGreaterThan(100)
})
