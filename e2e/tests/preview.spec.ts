import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { fixtureBase, installFixtureRoutes } from '../fixture-router'

/**
 * End-to-end verification of the glTF preview against the real Exo shell.
 *
 * The shell runs on GitHub Pages; the plugin under test is either the local
 * production build (default) or the deployed Pages build (EXO_MANIFEST_URL).
 * Plugin files and workspace fixtures are served through request
 * interception at a fake https origin, so the folder-picker flow is
 * exercised for real without interactive dialogs or local ports.
 */

declare global {
  interface Window {
    __EXO_E2E__: {
      reads: Record<string, number>
      writes: Record<string, number>
      hash(path: string): Promise<string>
      size(path: string): number
      touch(path: string): void
      write(path: string, content: string): void
      text(path: string): string
      remove(path: string): void
      lastError?: string
    }
  }
}

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const fakeFsaSource = readFileSync(join(repoRoot, 'e2e', 'fake-fsa.js'), 'utf8')
const iframeSelector = 'iframe[title="glTF editor"]'
const panelIframeSelector = 'iframe[title^="Structure"]'

const deployed = process.env.EXO_EXPECT_DEPLOYED === '1'

/** Fails fast unless the deployed artifact is fully served for this checkout. */
async function waitForDeployedBuild(): Promise<void> {
  const manifestUrl = process.env.EXO_MANIFEST_URL
  if (!manifestUrl) throw new Error('EXO_EXPECT_DEPLOYED requires EXO_MANIFEST_URL')
  const pluginBase = manifestUrl.replace(/\/exo-manifest\.json$/, '')

  const expectedAssets = ['plugin.html', 'editor.html', 'panel.html'].map((page) => {
    const html = readFileSync(join(repoRoot, 'plugin', 'dist', page), 'utf8')
    const match = html.match(/assets\/[a-z]+-[^"]+\.js/)
    if (!match) throw new Error(`Local plugin/dist/${page} has no hashed script asset.`)
    return { page, asset: match[0] }
  })

  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    try {
      const pages = await Promise.all(
        expectedAssets.map(async ({ page, asset }) => {
          const response = await fetch(`${pluginBase}/${page}`, { cache: 'no-store' })
          if (!response.ok) return false
          return (await response.text()).includes(asset)
        }),
      )
      if (pages.every(Boolean)) {
        const assets = await Promise.all(
          expectedAssets.map(({ asset }) => fetch(`${pluginBase}/${asset}`, { cache: 'no-store' })),
        )
        if (assets.every((response) => response.ok)) return
      }
    } catch {
      // Pages may still be propagating the new deployment; retry.
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000))
  }
  throw new Error('Deployed plugin never served this build for plugin.html and editor.html.')
}

if (deployed) {
  test.beforeAll(waitForDeployedBuild)
}

async function gotoShell(page: Page): Promise<void> {
  // The shell deploys independently and briefly serves GitHub's 404 while a
  // deployment propagates; retry instead of failing the whole suite.
  let lastStatus = 0
  for (let attempt = 0; attempt < 8; attempt += 1) {
    // './' resolves against baseURL's path (`/exo-editor/`), unlike '/'.
    const response = await page.goto('./', { waitUntil: 'domcontentloaded' }).catch(() => null)
    lastStatus = response?.status() ?? 0
    const missing = await page
      .evaluate(() => document.body.textContent?.includes("There isn't a GitHub Pages site here") ?? true)
      .catch(() => true)
    if (!missing) return
    await page.waitForTimeout(10_000)
  }
  throw new Error(`Exo shell did not become available (last navigation status ${lastStatus}).`)
}

async function bootstrap(page: Page, fixturePaths: string[]): Promise<void> {
  const config = {
    base: fixtureBase,
    name: 'e2e-workspace',
    paths: ['exo.json', ...fixturePaths],
  }
  await installFixtureRoutes(page)
  await page.addInitScript({ content: fakeFsaSource })
  await page.addInitScript({ content: `window.__EXO_E2E_CONFIG__ = ${JSON.stringify(config)};` })
  page.on('console', (message) => {
    if (message.text().includes('EXO_E2E')) console.log('[e2e console]', message.text())
  })
  page.on('requestfailed', (request) => {
    if (request.url().includes('exo-gltf-e2e.test')) {
      console.log('[e2e requestfailed]', request.url(), request.failure()?.errorText)
    }
  })
  await gotoShell(page)

  await page.getByRole('button', { name: 'Open Folder…' }).click()

  // The workspace exo.json names the plugin manifest; consent gates its load.
  const consentTitle = page.locator('#exo-consent-title')
  await expect(consentTitle).toBeVisible({ timeout: 60_000 })
  await expect(consentTitle).toContainText('glTF Viewer')
  await expect(page.getByText('**/*.{gltf,glb}')).toBeVisible()
  const consent = page.locator('.exo-consent')
  await expect(consent).toContainText(
    'Read workspace files it opens or requests, including files you select in its picker.',
  )
  await expect(consent).toContainText('Write changes to workspace files when you save.')
  await expect(consent).toContainText(
    'Receive shell notifications such as theme and file changes',
  )
  await expect(consent).not.toContainText('List folder contents and file names')
  await page.getByRole('button', { name: 'Allow plugin' }).click()

  await expect(page.getByText('e2e-workspace · folder')).toBeVisible({ timeout: 30_000 })
}

function treeRow(page: Page, name: string) {
  return page
    .locator('[role="treeitem"]')
    .filter({ has: page.locator('.exo-tree-name', { hasText: new RegExp(`^${escapeRegExp(name)}$`) }) })
    .first()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function openFile(page: Page, path: string): Promise<FrameLocator> {
  const segments = path.split('/')
  for (const directory of segments.slice(0, -1)) {
    const row = treeRow(page, directory)
    if ((await row.getAttribute('aria-expanded')) !== 'true') {
      // The shell expands directories on a single click; a double-click would
      // toggle them twice and leave the folder collapsed.
      await row.click()
    }
    await expect(row).toHaveAttribute('aria-expanded', 'true')
  }
  await treeRow(page, segments[segments.length - 1]).dblclick()
  return page.frameLocator(iframeSelector)
}

async function openWithPhase(
  page: Page,
  path: string,
  phase: 'ready' | 'error',
): Promise<FrameLocator> {
  const frame = page.frameLocator(iframeSelector)
  // Registration is asynchronous: opening a matching file before the plugin
  // is ready yields the shell's text fallback, which never auto-switches.
  // Reopen like a user would until the plugin editor mounts.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await openFile(page, path)
    const mounted = await frame
      .locator('.app[data-phase]')
      .waitFor({ state: 'attached', timeout: attempt === 0 ? 15_000 : 30_000 })
      .then(() => true)
      .catch(() => false)
    if (mounted) {
      await expect(frame.locator('.app')).toHaveAttribute('data-phase', phase, {
        timeout: 60_000,
      })
      return frame
    }
    await page.locator('.tab-close').first().click({ timeout: 5_000 }).catch(() => undefined)
    await page.waitForTimeout(1_500)
  }
  throw new Error(`The plugin editor never mounted for ${path}.`)
}

async function openFixture(page: Page, path: string): Promise<FrameLocator> {
  return openWithPhase(page, path, 'ready')
}

async function openPanel(page: Page): Promise<FrameLocator> {
  const frame = page.frameLocator(panelIframeSelector)
  await expect(frame.locator('.panel-app')).toBeVisible({ timeout: 30_000 })
  return frame
}

function explorerGroup(frame: FrameLocator, id: string) {
  return frame.locator(`li[role="treeitem"][data-group="${id}"]`)
}

function explorerEntry(frame: FrameLocator, id: string) {
  return frame.locator(`li[role="treeitem"][data-entry-id="${id}"]`)
}

async function expectGroupCount(frame: FrameLocator, id: string, count: number): Promise<void> {
  await expect(explorerGroup(frame, id).locator('.tree-count')).toHaveText(String(count))
}

async function expandGroup(frame: FrameLocator, id: string): Promise<void> {
  const group = explorerGroup(frame, id)
  if ((await group.getAttribute('aria-expanded')) !== 'true') {
    await group.locator('.tree-group-row').click()
  }
  await expect(group).toHaveAttribute('aria-expanded', 'true')
}

async function relinkViaPicker(
  page: Page,
  panel: FrameLocator,
  uri: string,
  directory: string,
  fileName: string,
): Promise<void> {
  await panel.locator(`[data-repair-uri="${uri}"] [data-action="relink"]`).click()
  const dialog = page.getByRole('dialog', { name: 'Select workspace files' })
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  if (directory) {
    await dialog.locator('[data-picker-row]').filter({ hasText: `${directory}/` }).first().click()
    await expect(dialog.locator('.exo-file-picker-crumbs')).toContainText(directory)
  }
  await dialog.locator('[data-picker-row]').filter({ hasText: fileName }).first().click()
  await dialog.getByRole('button', { name: 'Select', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 20_000 })
}

function inspectorValue(frame: FrameLocator, label: string) {
  return frame.locator(`.inspector-row:has(dt:text-is("${label}")) dd`)
}

test('external references, pass-through save, external change, delete and disposal', async ({
  page,
}) => {
  const documentPath = 'box-textured/BoxTextured.gltf'
  await bootstrap(page, [
    'box-textured/BoxTextured.gltf',
    'box-textured/BoxTextured0.bin',
    'box-textured/CesiumLogoFlat.png',
  ])
  const frame = await openFixture(page, documentPath)
  const panel = await openPanel(page)

  // The visible-frame editor actually rendered.
  await expect(frame.locator('canvas')).toBeVisible()
  await expect(frame.locator('.notice-error')).toHaveCount(0)

  // The shell and the plugin both touch the file while opening it; what
  // matters for the spec is that no idle polling keeps re-reading it.
  const readsAfterOpen = await page.evaluate((p) => window.__EXO_E2E__.reads[p], `/${documentPath}`)
  expect(readsAfterOpen).toBeGreaterThan(0)
  await page.waitForTimeout(1_500)
  expect(await page.evaluate((p) => window.__EXO_E2E__.reads[p], `/${documentPath}`)).toBe(
    readsAfterOpen,
  )

  await test.step('structure explorer and inspector', async () => {
    await expect(panel.getByRole('tree', { name: 'Document structure' })).toBeVisible()
    await expectGroupCount(panel, 'scenes', 1)
    await expectGroupCount(panel, 'nodes', 2)
    await expectGroupCount(panel, 'meshes', 1)
    await expectGroupCount(panel, 'materials', 1)
    await expectGroupCount(panel, 'textures', 1)
    await expectGroupCount(panel, 'resources', 2)

    // Groups are collapsed until the user expands them.
    await expect(panel.locator('[data-entry-id^="nodes:"]')).toHaveCount(0)
    await expandGroup(panel, 'nodes')
    await expect(panel.locator('[data-entry-id^="nodes:"]')).toHaveCount(2)

    await explorerEntry(panel, 'nodes:1').locator('.tree-row').click()
    await expect(explorerEntry(panel, 'nodes:1')).toHaveAttribute('aria-selected', 'true')
    await expect(inspectorValue(panel, 'Kind')).toHaveText('node')
    await expect(inspectorValue(panel, 'Name')).toHaveText('Node 1')
    await expect(inspectorValue(panel, 'Children')).toHaveText('0')
    await expect(inspectorValue(panel, 'Mesh')).toHaveText('#0 Mesh')
    await expect(frame.locator('canvas')).toBeVisible()
    await expect(frame.locator('.notice-error')).toHaveCount(0)
  })

  // Shell Save round-trips the exact bytes and never marks the tab dirty.
  await test.step('save round-trip', async () => {
    const before = await page.evaluate((p) => window.__EXO_E2E__.hash(p), `/${documentPath}`)
    await page.locator('.tab-title').first().click()
    await page.keyboard.press('Control+S')
    await page.waitForFunction(
      (p) => (window.__EXO_E2E__.writes[p] ?? 0) > 0,
      `/${documentPath}`,
      { timeout: 20_000 },
    )
    const after = await page.evaluate((p) => window.__EXO_E2E__.hash(p), `/${documentPath}`)
    expect(after).toBe(before)
    await expect(page.locator('.tab-close.is-dirty')).toHaveCount(0)
  })

  await test.step('external change rebuilds the explorer', async () => {
    const readsBefore = await page.evaluate((p) => window.__EXO_E2E__.reads[p], `/${documentPath}`)
    const source = readFileSync(join(repoRoot, 'plugin', 'test-assets', documentPath), 'utf8')
    const json = JSON.parse(source) as { nodes: Array<Record<string, unknown>> }
    json.nodes.push({ name: 'Injected Node' })

    await page.evaluate(
      ({ p, content }) => {
        window.__EXO_E2E__.write(p, content)
        window.dispatchEvent(new Event('focus'))
      },
      { p: `/${documentPath}`, content: JSON.stringify(json) },
    )
    await page.waitForFunction(
      ({ p, previous }) => (window.__EXO_E2E__.reads[p] ?? 0) > previous,
      { p: `/${documentPath}`, previous: readsBefore },
      { timeout: 20_000 },
    )
    await expect(frame.locator('.app')).toHaveAttribute('data-phase', 'ready')

    // The new structure is shown, expansion reset, and the old selection gone.
    await expectGroupCount(panel, 'nodes', 3)
    await expect(explorerGroup(panel, 'nodes')).toHaveAttribute('aria-expanded', 'false')
    await expect(panel.locator('.inspector-body')).toHaveCount(0)
    await expect(panel.locator('.inspector')).toContainText('Select an entry')
  })

  await test.step('tab close disposes the handler', async () => {
    await page.locator('.tab-close').first().click()
    await expect(page.locator(iframeSelector)).toHaveCount(0, { timeout: 15_000 })
  })

  await test.step('reopening builds a fresh explorer', async () => {
    await openFixture(page, documentPath)
    const reopenedPanel = await openPanel(page)
    await expect(frame.locator('canvas')).toBeVisible()
    await expectGroupCount(reopenedPanel, 'nodes', 3)
    await expect(explorerGroup(reopenedPanel, 'nodes')).toHaveAttribute('aria-expanded', 'false')
    await expect(reopenedPanel.locator('.inspector-body')).toHaveCount(0)
  })

  await test.step('external delete notice', async () => {
    await page.evaluate((p) => {
      window.__EXO_E2E__.remove(p)
      window.dispatchEvent(new Event('focus'))
    }, `/${documentPath}`)
    await expect(frame.locator('.notice-error')).toContainText('was deleted from the workspace')
  })

  await test.step('final disposal', async () => {
    await page.locator('.tab-close').first().click()
    await expect(page.locator(iframeSelector)).toHaveCount(0, { timeout: 15_000 })
  })
})

test('texture selection shows the external URI and status', async ({ page }) => {
  await bootstrap(page, [
    'box-textured/BoxTextured.gltf',
    'box-textured/BoxTextured0.bin',
    'box-textured/CesiumLogoFlat.png',
  ])
  const frame = await openFixture(page, 'box-textured/BoxTextured.gltf')
  const panel = await openPanel(page)

  await expandGroup(panel, 'textures')
  await explorerEntry(panel, 'textures:0').locator('.tree-row').click()
  await expect(explorerEntry(panel, 'textures:0')).toHaveAttribute('aria-selected', 'true')
  await expect(inspectorValue(panel, 'Kind')).toHaveText('texture')
  await expect(inspectorValue(panel, 'URI')).toHaveText('CesiumLogoFlat.png')
  await expect(inspectorValue(panel, 'Status')).toHaveText('resolved')
  await expect(panel.locator('.status-resolved')).toBeVisible()
  await expect(frame.locator('canvas')).toBeVisible()
})

test('self-contained GLB renders', async ({ page }) => {
  await bootstrap(page, ['damaged-helmet/DamagedHelmet.glb'])
  const frame = await openFixture(page, 'damaged-helmet/DamagedHelmet.glb')
  await expect(frame.locator('canvas')).toBeVisible()
  await expect(frame.locator('.notice-error')).toHaveCount(0)
})

test('UV view shows the texture layout and switches back to 3D', async ({ page }) => {
  await bootstrap(page, ['damaged-helmet/DamagedHelmet.glb'])
  const frame = await openFixture(page, 'damaged-helmet/DamagedHelmet.glb')

  await frame.locator('[data-view="uv"]').click()
  const uv = frame.locator('.uv-view-panel')
  await expect(uv).toBeVisible()
  await expect(frame.locator('.hint')).toContainText('Wheel to zoom')
  await expect(uv.locator('[data-uv-set] option').first()).toHaveText('UV0')
  await expect(uv.locator('[data-uv-status]')).toContainText('triangles')
  await expect(uv.locator('[data-uv-status]')).toContainText('islands')
  await expect(uv.locator('canvas')).toBeVisible()

  await frame.locator('[data-view="3d"]').click()
  await expect(uv).toBeHidden()
  await expect(frame.locator('.stage canvas')).toBeVisible()
})

test('AO bake with the ground plane opens the atlas in the UV view', async ({ page }) => {
  await bootstrap(page, [
    'box-textured/BoxTextured.gltf',
    'box-textured/BoxTextured0.bin',
    'box-textured/CesiumLogoFlat.png',
  ])
  const frame = await openFixture(page, 'box-textured/BoxTextured.gltf')
  const panel = await openPanel(page)

  const density = panel.locator('[data-ao-texels-per-unit]')
  await density.fill('4')
  await density.blur()
  await panel.locator('[data-ao-padding]').selectOption('0')
  const ground = panel.locator('[data-ao-ground-plane]')
  await expect(ground).not.toBeChecked()
  await ground.check()
  await panel.locator('[data-action="bake-ao"]').click()
  await expect(panel.locator('[data-ao-result]')).toBeVisible({ timeout: 60_000 })
  await expect(panel.locator('[data-ao-result]')).toContainText('padding 0')
  await expect(panel.locator('[data-ao-result]')).toContainText('ground plane')

  await panel.locator('[data-action="show-atlas"]').click()
  const uv = frame.locator('.uv-view-panel')
  await expect(uv).toBeVisible()
  await expect(uv.locator('[data-uv-set]')).toHaveValue('1')
  await expect(uv.locator('[data-uv-status]')).toContainText('Atlas')
  await expect(uv.locator('[data-uv-status]')).toContainText('padding 0')

  await page.locator('.tab-title').first().click()
  await page.keyboard.press('Control+S')
  await page.waitForFunction(
    () => (window.__EXO_E2E__.writes['/box-textured/BoxTextured.gltf'] ?? 0) > 0,
    undefined,
    { timeout: 20_000 },
  )
  const saved = await page.evaluate(
    () => window.__EXO_E2E__.text('/box-textured/BoxTextured.gltf'),
  )
  const savedJson = JSON.parse(saved) as { nodes?: unknown[]; meshes?: unknown[] }
  expect(savedJson.nodes).toHaveLength(2)
  expect(savedJson.meshes).toHaveLength(1)
  expect(saved).not.toContain('AO ground plane')
})

test('Draco-compressed mesh renders with vendored decoders', async ({ page }) => {
  await bootstrap(page, ['box-draco/Box.gltf', 'box-draco/Box.bin'])
  const frame = await openFixture(page, 'box-draco/Box.gltf')
  await expect(frame.locator('canvas')).toBeVisible()
  await expect(frame.locator('.notice-error')).toHaveCount(0)
})

test('KTX2-textured mesh renders with vendored transcoders', async ({ page }) => {
  await bootstrap(page, [
    'chronograph-watch/ChronographWatch.gltf',
    'chronograph-watch/ChronographWatch.data.bin',
    'chronograph-watch/band_occlusion.ktx2',
    'chronograph-watch/carbonfiber_normal.ktx2',
    'chronograph-watch/dgg_basecolor.ktx2',
    'chronograph-watch/dgg_rm.ktx2',
    'chronograph-watch/khronos_basecolor.ktx2',
    'chronograph-watch/khronos_rm.ktx2',
    'chronograph-watch/watchface_basecolor.ktx2',
    'chronograph-watch/watchface_orm.ktx2',
  ])
  const frame = await openFixture(page, 'chronograph-watch/ChronographWatch.gltf')
  await expect(frame.locator('canvas')).toBeVisible()
  await expect(frame.locator('.notice-error')).toHaveCount(0)
})

test('missing texture renders a placeholder and is flagged in the explorer', async ({ page }) => {
  await bootstrap(page, [
    'box-missing-texture/BoxTextured.gltf',
    'box-missing-texture/BoxTextured0.bin',
  ])
  const frame = await openFixture(page, 'box-missing-texture/BoxTextured.gltf')
  const panel = await openPanel(page)
  await expect(frame.locator('canvas')).toBeVisible()
  await expect(frame.locator('.notice-warning')).toContainText('missing.png')

  await expectGroupCount(panel, 'resources', 2)
  await expect(explorerGroup(panel, 'resources').locator('.badge-missing')).toHaveCount(1)
  await expandGroup(panel, 'resources')
  const missing = explorerEntry(panel, 'resources:1')
  await expect(missing.locator('.tree-name')).toHaveText('missing.png')
  await expect(missing.locator('.tree-detail')).toHaveText('image · missing')
  await expect(missing.locator('.badge-missing')).toBeVisible()
  await missing.locator('.tree-row').click()
  await expect(inspectorValue(panel, 'Kind')).toHaveText('resource')
  await expect(inspectorValue(panel, 'Resource')).toHaveText('image')
  await expect(inspectorValue(panel, 'URI')).toHaveText('missing.png')
  await expect(inspectorValue(panel, 'Status')).toHaveText('missing')
  await expect(panel.locator('.status-missing')).toBeVisible()
})

test('missing buffer blocks the scene while the structure stays browsable', async ({ page }) => {
  await bootstrap(page, ['missing-buffer/scene.gltf'])
  const frame = await openWithPhase(page, 'missing-buffer/scene.gltf', 'error')
  const panel = await openPanel(page)
  await expect(frame.locator('.notice-error')).toContainText('missing.bin', { timeout: 60_000 })
  await expect(frame.locator('canvas')).toHaveCount(0)

  await expectGroupCount(panel, 'scenes', 1)
  await expectGroupCount(panel, 'resources', 1)
  await expandGroup(panel, 'resources')
  const missing = explorerEntry(panel, 'resources:0')
  await expect(missing.locator('.tree-name')).toHaveText('missing.bin')
  await expect(missing.locator('.badge-missing')).toBeVisible()
  await missing.locator('.tree-row').click()
  await expect(inspectorValue(panel, 'Status')).toHaveText('missing')
})

test('relink repairs missing references, saves and reopens', async ({ page }) => {
  const documentPath = 'relink/BoxTextured.gltf'
  await bootstrap(page, [
    documentPath,
    'relink/assets/BoxTextured0.bin',
    'relink/assets/CesiumLogoFlat.png',
    'relink/assets/Box #1.png',
  ])
  const frame = await openWithPhase(page, documentPath, 'error')
  const panel = await openPanel(page)
  const saveTimes: number[] = []
  page.on('console', (message) => {
    const match = message.text().match(/EXO_GLTF_SAVE_MS (\d+)/)
    if (match) saveTimes.push(Number(match[1]))
  })
  await expect(panel.locator('.repairs')).toContainText('missing.bin')
  await expect(panel.locator('.repairs')).toContainText('missing.png')

  await test.step('relink the buffer and the texture', async () => {
    await relinkViaPicker(page, panel, 'missing.bin', 'assets', 'BoxTextured0.bin')
    await expect(frame.locator('.app')).toHaveAttribute('data-phase', 'ready', { timeout: 30_000 })
    await expect(panel.locator('[data-repair-uri="missing.bin"]')).toHaveAttribute(
      'data-status',
      'resolved',
    )
    await expect(frame.locator('canvas')).toBeVisible()
    await expect(page.locator('.tab-close.is-dirty')).toHaveCount(1)

    // Revert restores the original state and clears dirty; relinking again
    // re-applies the repair.
    await panel.locator('[data-repair-uri="missing.bin"] [data-action="revert"]').click()
    await expect(panel.locator('[data-repair-uri="missing.bin"]')).toHaveAttribute(
      'data-status',
      'missing',
    )
    await expect(page.locator('.tab-close.is-dirty')).toHaveCount(0)
    await expect(frame.locator('.app')).toHaveAttribute('data-phase', 'error')

    await relinkViaPicker(page, panel, 'missing.bin', 'assets', 'BoxTextured0.bin')
    await expect(frame.locator('.app')).toHaveAttribute('data-phase', 'ready', { timeout: 30_000 })
    await expect(page.locator('.tab-close.is-dirty')).toHaveCount(1)

    await relinkViaPicker(page, panel, 'missing.png', 'assets', 'CesiumLogoFlat.png')
    await expect(panel.locator('[data-repair-uri="missing.png"]')).toHaveAttribute(
      'data-status',
      'resolved',
    )
    await expect(frame.locator('.notice-error')).toHaveCount(0)
  })

  await test.step('save the repaired document', async () => {
    await page.locator('.tab-title').first().click()
    await page.keyboard.press('Control+S')
    await page.waitForFunction(
      (p) => (window.__EXO_E2E__.writes[p] ?? 0) > 0,
      `/${documentPath}`,
      { timeout: 20_000 },
    )
    await expect(page.locator('.tab-close.is-dirty')).toHaveCount(0)

    await expect.poll(() => saveTimes.length, { timeout: 10_000 }).toBeGreaterThan(0)
    expect(saveTimes[0]).toBeLessThan(4_000)
    console.log('EXO_E2E_SAVE_MS', saveTimes[0])

    const saved = await page.evaluate(
      (p) => window.__EXO_E2E__.text(p),
      `/${documentPath}`,
    )
    const json = JSON.parse(saved) as {
      buffers: Array<{ uri?: string }>
      images: Array<{ uri?: string }>
    }
    expect(json.buffers[0].uri).toBe('assets/BoxTextured0.bin')
    expect(json.images[0].uri).toBe('assets/CesiumLogoFlat.png')
  })

  await test.step('reopen the saved file', async () => {
    await page.locator('.tab-close').first().click()
    await expect(page.locator(iframeSelector)).toHaveCount(0, { timeout: 15_000 })
    const reopened = await openFixture(page, documentPath)
    const reopenedPanel = await openPanel(page)
    await expect(reopened.locator('canvas')).toBeVisible()
    await expect(reopenedPanel.locator('.repairs')).toHaveCount(0)
    await expectGroupCount(reopenedPanel, 'resources', 2)
    await expandGroup(reopenedPanel, 'resources')
    await expect(reopenedPanel.locator('[data-entry-id="resources:0"]')).toContainText('resolved')
    await expect(reopenedPanel.locator('[data-entry-id="resources:1"]')).toContainText('resolved')
  })
})

test('external change while dirty keeps repairs until explicit reload', async ({ page }) => {
  const documentPath = 'relink/BoxTextured.gltf'
  await bootstrap(page, [
    documentPath,
    'relink/assets/BoxTextured0.bin',
    'relink/assets/CesiumLogoFlat.png',
  ])
  const frame = await openWithPhase(page, documentPath, 'error')
  const panel = await openPanel(page)

  await relinkViaPicker(page, panel, 'missing.bin', 'assets', 'BoxTextured0.bin')
  await expect(frame.locator('.app')).toHaveAttribute('data-phase', 'ready', { timeout: 30_000 })
  await expect(page.locator('.tab-close.is-dirty')).toHaveCount(1)

  const source = JSON.parse(
    readFileSync(join(repoRoot, 'plugin', 'test-assets', documentPath), 'utf8'),
  ) as Record<string, unknown> & { asset: Record<string, unknown> }
  source.asset.generator = 'external writer'
  await page.evaluate(
    ({ p, content }) => {
      window.__EXO_E2E__.write(p, content)
      window.dispatchEvent(new Event('focus'))
    },
    { p: `/${documentPath}`, content: JSON.stringify(source) },
  )

  const notice = frame.locator('.notice', { hasText: 'The file changed on disk' })
  await expect(notice).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.tab-close.is-dirty')).toHaveCount(1)
  await expect(panel.locator('[data-repair-uri="missing.bin"]')).toHaveAttribute(
    'data-status',
    'resolved',
  )

  // A save against the externally changed version is rejected; the repair
  // buffer and dirty flag survive.
  await page.locator('.tab-title').first().click()
  await page.keyboard.press('Control+S')
  await expect(
    frame.locator('.notice-error', { hasText: 'Saving the file failed' }),
  ).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.tab-close.is-dirty')).toHaveCount(1)
  await expect(panel.locator('[data-repair-uri="missing.bin"]')).toHaveAttribute(
    'data-status',
    'resolved',
  )

  await notice.locator('[data-notice-action="reload"]').click()
  await expect(panel.locator('[data-repair-uri="missing.bin"]')).toHaveAttribute(
    'data-status',
    'missing',
    { timeout: 30_000 },
  )
  await expect(panel.locator('[data-repair-uri="missing.png"]')).toHaveAttribute(
    'data-status',
    'missing',
  )
  await expect(page.locator('.tab-close.is-dirty')).toHaveCount(0)
  await expect(frame.locator('.app')).toHaveAttribute('data-phase', 'error')
})

test('oversized file shows the too-large state', async ({ page }) => {
  await bootstrap(page, ['large/oversized.glb'])
  const frame = await openWithPhase(page, 'large/oversized.glb', 'error')
  await expect(frame.locator('.notice-error')).toContainText('exceeds the editor size limit', {
    timeout: 60_000,
  })
  await expect(frame.locator('canvas')).toHaveCount(0)
})

test('the side panel follows the active glTF tab', async ({ page }) => {
  await bootstrap(page, [
    'box-textured/BoxTextured.gltf',
    'box-textured/BoxTextured0.bin',
    'box-textured/CesiumLogoFlat.png',
    'damaged-helmet/DamagedHelmet.glb',
  ])

  await openFixture(page, 'box-textured/BoxTextured.gltf')
  const panel = await openPanel(page)
  await expectGroupCount(panel, 'nodes', 2)

  await openFile(page, 'damaged-helmet/DamagedHelmet.glb')
  const active = page.frameLocator(`${iframeSelector}:visible`)
  await expect(active.locator('.app')).toHaveAttribute('data-phase', 'ready', {
    timeout: 60_000,
  })
  await expectGroupCount(panel, 'nodes', 1)
  await expect(panel.locator('.inspector')).toContainText('Select an entry')

  await page.locator('.tab-title', { hasText: 'BoxTextured.gltf' }).click()
  await expectGroupCount(panel, 'nodes', 2)
})

test('theme follows the shell', async ({ page }) => {
  await bootstrap(page, [
    'box-textured/BoxTextured.gltf',
    'box-textured/BoxTextured0.bin',
    'box-textured/CesiumLogoFlat.png',
  ])
  const frame = await openFixture(page, 'box-textured/BoxTextured.gltf')
  const panel = await openPanel(page)
  await expect(frame.locator('canvas')).toBeVisible()

  await page.locator('button[aria-label="Settings"]').click()
  await expect(page.locator('#exo-settings-title')).toBeVisible()
  await page.locator('input[name="exo-theme"][value="light"]').check()
  await page.locator('[aria-label="Close settings"]').click()

  await expect(page.getByText('Theme: light')).toBeVisible()
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(panel.locator('html')).toHaveAttribute('data-theme', 'light')
})
