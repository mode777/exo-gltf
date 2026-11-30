import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { fixtureBase, installFixtureRoutes } from '../fixture-router'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const fakeFsaSource = readFileSync(join(repoRoot, 'e2e', 'fake-fsa.js'), 'utf8')
const iframeSelector = 'iframe[title="glTF editor"]'

async function gotoShell(page: Page): Promise<void> {
  let lastStatus = 0
  for (let attempt = 0; attempt < 8; attempt += 1) {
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
  await gotoShell(page)
  await page.getByRole('button', { name: 'Open Folder…' }).click()
  const consentTitle = page.locator('#exo-consent-title')
  await expect(consentTitle).toBeVisible({ timeout: 60_000 })
  await expect(consentTitle).toContainText('glTF Viewer')
  await page.getByRole('button', { name: 'Allow plugin' }).click()
  await expect(page.getByText('e2e-workspace · folder')).toBeVisible({ timeout: 30_000 })
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function treeRow(page: Page, name: string) {
  return page
    .locator('[role="treeitem"]')
    .filter({ has: page.locator('.exo-tree-name', { hasText: new RegExp(`^${escapeRegExp(name)}$`) }) })
    .first()
}

async function openFile(page: Page, path: string): Promise<FrameLocator> {
  const segments = path.split('/')
  for (const directory of segments.slice(0, -1)) {
    const row = treeRow(page, directory)
    if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
    await expect(row).toHaveAttribute('aria-expanded', 'true')
  }
  await treeRow(page, segments[segments.length - 1]).dblclick()
  return page.frameLocator(iframeSelector)
}

async function openFixture(page: Page, path: string): Promise<FrameLocator> {
  const frame = page.frameLocator(iframeSelector)
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await openFile(page, path)
    const mounted = await frame
      .locator('.app[data-phase]')
      .waitFor({ state: 'attached', timeout: attempt === 0 ? 15_000 : 30_000 })
      .then(() => true)
      .catch(() => false)
    if (mounted) {
      await expect(frame.locator('.app')).toHaveAttribute('data-phase', 'ready', {
        timeout: 60_000,
      })
      return frame
    }
    await page.locator('.tab-close').first().click({ timeout: 5_000 }).catch(() => undefined)
    await page.waitForTimeout(1_500)
  }
  throw new Error(`The plugin editor never mounted for ${path}.`)
}

function explorerGroup(frame: FrameLocator, id: string) {
  return frame.locator(`li[role="treeitem"][data-group="${id}"]`)
}

async function expandGroup(frame: FrameLocator, id: string): Promise<void> {
  const group = explorerGroup(frame, id)
  if ((await group.getAttribute('aria-expanded')) !== 'true') {
    await group.locator('.tree-group-row').click()
  }
  await expect(group).toHaveAttribute('aria-expanded', 'true')
}

async function openGeneratorPanel(page: Page, fixture: string): Promise<FrameLocator> {
  const frame = await openFixture(page, fixture)
  await expect(frame.locator('canvas')).toBeVisible()
  await expandGroup(frame, 'generators')
  await expect(explorerGroup(frame, 'generators').locator('.tree-count')).toHaveText('1')
  await frame.locator('[data-entry-id="generators:0"] .tree-row').click()
  await expect(frame.locator('.generator-panel')).toBeVisible()
  return frame
}

test('TENON generator panel previews live, validates and leaves the file untouched', async ({
  page,
}) => {
  const fixture = 'tenon/box-tenon.glb'
  await bootstrap(page, [fixture])
  const frame = await openGeneratorPanel(page, fixture)

  await expect(frame.locator('.generator-title')).toHaveText('TENON Box')
  await expect(frame.locator('[data-param-key="size"]')).toBeVisible()
  await expect(frame.locator('[data-param-key="shape"] select')).toBeVisible()
  await expect(frame.locator('[data-param-key="color"] input[type="color"]')).toBeVisible()
  await expect(frame.locator('[data-param-key="wireframe"] input[type="checkbox"]')).toBeVisible()
  await expect(frame.locator('.generator-source')).toContainText('Source & licence')
  await expect(frame.locator('.generator-note')).toContainText('Preview only')

  // First preview is explicitly gated by the consent dialog.
  await frame.getByRole('button', { name: 'Preview', exact: true }).click()
  const dialog = frame.locator('[role="dialog"]')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Run this generator?')
  await expect(dialog).toContainText('embedded in this file')
  await dialog.getByRole('button', { name: 'Run generator' }).click()
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 60_000,
  })
  await expect(frame.locator('.notice-error')).toHaveCount(0)

  // Live is on: a value change schedules another rebuild.
  const range = frame.locator('[data-param-key="size"] input[type="range"]')
  await range.evaluate((element) => {
    const input = element as HTMLInputElement
    input.value = '1.5'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect(frame.locator('[data-param-key="size"] .generator-modified')).toBeVisible()
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 60_000,
  })

  // An out-of-range value is marked and blocks the rebuild.
  const number = frame.locator('[data-param-key="size"] input[type="number"]')
  await number.fill('9')
  await expect(frame.locator('[data-param-key="size"] .generator-field-error')).toContainText(
    'at most 2',
  )
  await expect(frame.getByRole('button', { name: 'Rebuild preview' })).toBeDisabled()
  await number.fill('1.5')
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 60_000,
  })

  // A boolean parameter toggle keeps the panel mounted and rebuilds live.
  await frame.locator('[data-param-key="wireframe"] .generator-switch').click()
  await expect(frame.locator('.generator-panel')).toBeVisible()
  const togglePanelBox = await frame.locator('.generator-panel').boundingBox()
  expect(togglePanelBox?.y ?? -1).toBeGreaterThanOrEqual(0)
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 60_000,
  })

  // Preview state is viewport-only: Save still writes the baseline bytes.
  const before = await page.evaluate((path) => window.__EXO_E2E__.hash(path), `/${fixture}`)
  await page.locator('.tab-title').first().click()
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(750)
  const after = await page.evaluate((path) => window.__EXO_E2E__.hash(path), `/${fixture}`)
  expect(after).toBe(before)
  await expect(page.locator('.tab-close.is-dirty')).toHaveCount(0)

  // Discard restores the baked state without touching the document.
  await frame.getByRole('button', { name: 'Discard' }).click()
  await expect(frame.locator('.generator-status')).toHaveText('Baked')
  await expect(frame.locator('.generator-modified')).toHaveCount(0)

  await frame.getByRole('button', { name: 'Back to structure' }).click()
  await expect(frame.locator('.generator-panel')).toHaveCount(0)
  await expect(frame.getByRole('tree', { name: 'Document structure' })).toBeVisible()

  await page.locator('.tab-close').first().click()
  await expect(page.locator(iframeSelector)).toHaveCount(0, { timeout: 15_000 })
})

test('TENON hash mismatch keeps the baked preview and reports the problem', async ({ page }) => {
  const fixture = 'tenon/box-tenon-bad-hash.glb'
  await bootstrap(page, [fixture])
  const frame = await openGeneratorPanel(page, fixture)

  await frame.getByRole('button', { name: 'Preview', exact: true }).click()
  await frame
    .locator('[role="dialog"]')
    .getByRole('button', { name: 'Run generator' })
    .click()

  await expect(frame.locator('.generator-status')).toHaveText('Failed', { timeout: 30_000 })
  await expect(frame.locator('.generator-error')).toContainText('does not match')
  await expect(frame.locator('.notice-error')).toContainText('does not match')
  await expect(frame.locator('canvas')).toBeVisible()
})

const realFixture = process.env.EXO_TENON_REAL_FIXTURE

test('real Polyfork generator fetches, verifies and previews live', async ({ page }) => {
  test.skip(!realFixture, 'Set EXO_TENON_REAL_FIXTURE to a workspace TENON GLB path.')
  const fixture = realFixture!
  await bootstrap(page, [fixture])
  const frame = await openGeneratorPanel(page, fixture)

  await expect(frame.locator('.generator-title')).toHaveText('Stable')
  await expect(frame.locator('.generator-source')).toContainText('polyfork.dev')
  await expect(frame.locator('[data-param-key="faction"] select')).toBeVisible()
  await expect(frame.locator('[data-param-key="roofPitch"] input[type="range"]')).toBeVisible()

  await frame.getByRole('button', { name: 'Preview', exact: true }).click()
  const dialog = frame.locator('[role="dialog"]')
  await expect(dialog).toContainText('will be fetched from https://polyfork.dev')
  await dialog.getByRole('button', { name: 'Run generator' }).click()
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 120_000,
  })
  await expect(frame.locator('.notice-error')).toHaveCount(0)

  await frame.locator('[data-param-key="faction"] select').selectOption({ label: 'shu' })
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 120_000,
  })

  await frame.locator('[data-param-key="roofPitch"] input[type="range"]').evaluate((element) => {
    const input = element as HTMLInputElement
    input.value = '33'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 120_000,
  })

  await frame.locator('[data-param-key="platform"] input[type="text"]').fill('#aabbcc')
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 120_000,
  })
  await expect(frame.locator('canvas')).toBeVisible()

  const before = await page.evaluate((path) => window.__EXO_E2E__.hash(path), `/${fixture}`)
  await page.locator('.tab-title').first().click()
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(750)
  const after = await page.evaluate((path) => window.__EXO_E2E__.hash(path), `/${fixture}`)
  expect(after).toBe(before)
  await expect(page.locator('.tab-close.is-dirty')).toHaveCount(0)
})


const stackerFixture = process.env.EXO_TENON_STACKER_FIXTURE

test('real stacker generator runs', async ({ page }) => {
  test.skip(!stackerFixture, 'Set EXO_TENON_STACKER_FIXTURE to a workspace TENON GLB path.')
  const fixture = stackerFixture!
  await bootstrap(page, [fixture])
  const frame = await openGeneratorPanel(page, fixture)
  await expect(frame.locator('.generator-title')).toHaveText('Electric Pallet Stacker')
  await frame.getByRole('button', { name: 'Preview', exact: true }).click()
  const dialog = frame.locator('[role="dialog"]')
  await expect(dialog).toContainText('will be fetched from https://polyfork.dev')
  await dialog.getByRole('button', { name: 'Run generator' }).click()
  await expect(frame.locator('.generator-status')).toHaveText('Preview updated', {
    timeout: 120_000,
  })
  await expect(frame.locator('.notice-error')).toHaveCount(0)
})


test('stacker parameter toggle keeps the panel in view', async ({ page }) => {
  test.skip(!stackerFixture, 'Set EXO_TENON_STACKER_FIXTURE to a workspace TENON GLB path.')
  const fixture = stackerFixture!
  await bootstrap(page, [fixture])
  const frame = await openGeneratorPanel(page, fixture)

  // The first parameter change opens the consent dialog. The hidden checkbox
  // must not scroll the whole iframe document out of view.
  await frame.locator('[data-param-key="loadGuard"] .generator-switch').click()
  await expect(frame.locator('.generator-consent')).toBeVisible()
  const box = await frame.locator('.generator-panel').boundingBox()
  expect(box).not.toBeNull()
  expect(box!.y).toBeGreaterThanOrEqual(0)
})
