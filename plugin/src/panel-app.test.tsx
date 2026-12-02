// @vitest-environment jsdom
import { render } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  resetAo,
  setAoAvailability,
  updateAo,
} from './ao-ui'
import type { ExplorerEntry } from './explorer-model'
import {
  panel,
  panelActions,
  panelAvailable,
  resetPanelState,
  selection,
  setManualEntry,
  setPanelActions,
  setPendingUri,
  type PanelActions,
} from './panel-state'
import { mountPanel } from './panel-app'
import type { PanelRepairItem, PanelSnapshot } from './panel-protocol'

function baseSnapshot(overrides: Partial<PanelSnapshot> = {}): PanelSnapshot {
  return {
    editorId: 'editor-1',
    revision: 1,
    documentRevision: 1,
    path: '/models/Box.gltf',
    phase: 'ready',
    dirty: false,
    documentEditable: true,
    unsupportedExtensions: [],
    explorer: { groups: [], isEmpty: true },
    repairs: null,
    ao: {
      state: {
        phase: 'idle',
        quality: 'preview',
        texelsPerUnit: 16,
        padding: 8,
        groundPlane: false,
        progress: 0,
        result: null,
        error: null,
      },
      availability: { enabled: false, reason: 'The opened document is not ready.' },
    },
    generators: [],
    generator: null,
    pickerAvailable: true,
    ...overrides,
  }
}

function makeItem(overrides: Partial<PanelRepairItem> = {}): PanelRepairItem {
  return {
    id: 'reference:0',
    originalUri: 'missing.png',
    uri: 'missing.png',
    kind: 'image',
    path: '/relink/missing.png',
    status: 'missing',
    relinked: false,
    ...overrides,
  }
}

function resourceEntry(uri: string): ExplorerEntry {
  return {
    id: 'resources:0',
    kind: 'resource',
    index: 0,
    label: 'missing.png',
    detail: 'image · missing',
    details: [],
    status: 'missing',
    uri,
  }
}

function actions(overrides: Partial<PanelActions> = {}): PanelActions {
  return {
    select: vi.fn(),
    openGenerator: vi.fn(),
    closeGenerator: vi.fn(),
    setGeneratorValue: vi.fn(),
    applyGeneratorPreset: vi.fn(),
    resetGenerator: vi.fn(),
    discardGenerator: vi.fn(),
    previewGenerator: vi.fn(),
    applyGenerator: vi.fn(),
    setGeneratorLive: vi.fn(),
    approveGeneratorConsent: vi.fn(),
    cancelGeneratorConsent: vi.fn(),
    retryGenerator: vi.fn(),
    relink: vi.fn(),
    revert: vi.fn(),
    applyManual: vi.fn(),
    setAoQuality: vi.fn(),
    setAoTexelsPerUnit: vi.fn(),
    setAoPadding: vi.fn(),
    setAoGroundPlane: vi.fn(),
    showAtlas: vi.fn(),
    bakeAo: vi.fn(),
    cancelAo: vi.fn(),
    requestGroup: vi.fn(),
    ...overrides,
  }
}

let root: HTMLElement | null = null

function mount(snapshot: PanelSnapshot = baseSnapshot()): void {
  panel.value = snapshot
  document.body.innerHTML = '<div id="panel"></div>'
  root = document.getElementById('panel')
  mountPanel(root!)
}

afterEach(() => {
  if (root) render(null, root)
  root = null
  resetPanelState()
  panelAvailable.value = true
  selection.value = null
  setManualEntry(null)
  setPendingUri(null)
  setPanelActions(null)
  panelActions.current = null
  resetAo()
  setAoAvailability({ enabled: false, reason: 'The opened document is not ready.' })
  document.body.innerHTML = ''
})

describe('reference repair UI', () => {
  it('offers relink for a missing reference and calls the action', () => {
    const api = actions()
    setPanelActions(api)
    const item = makeItem()
    mount(baseSnapshot({ repairs: [item] }))

    const row = root!.querySelector('[data-repair-uri="missing.png"]')!
    expect(row.getAttribute('data-status')).toBe('missing')
    const button = row.querySelector('[data-action="relink"]') as HTMLButtonElement
    expect(button).not.toBeNull()
    expect(row.querySelector('[data-action="revert"]')).toBeNull()
    button.click()
    expect(api.relink).toHaveBeenCalledWith(item)
  })

  it('offers change and revert for a relinked reference', () => {
    const api = actions()
    setPanelActions(api)
    const item = makeItem({
      status: 'resolved',
      relinked: true,
      uri: 'assets/Logo.png',
      id: 'reference:1',
    })
    mount(baseSnapshot({ repairs: [item] }))

    const row = root!.querySelector('[data-repair-uri="missing.png"]')!
    expect(row.querySelector('[data-action="change"]')).not.toBeNull()
    expect(row.querySelector('[data-action="relink"]')).toBeNull()
    ;(row.querySelector('[data-action="revert"]') as HTMLButtonElement).click()
    expect(api.revert).toHaveBeenCalledWith(item)
  })

  it('shows the inline path field on a shell without the picker', () => {
    mount(baseSnapshot({ repairs: [makeItem()], pickerAvailable: false }))

    expect(root!.querySelector('[data-action="relink"]')).toBeNull()
    expect(root!.querySelector('input[aria-label="Workspace path for missing.png"]')).not.toBeNull()
    expect(root!.querySelector('[data-action="apply-manual"]')).not.toBeNull()
  })

  it('disables repair actions while a read is in flight', () => {
    const item = makeItem()
    setPendingUri('missing.png')
    mount(baseSnapshot({ repairs: [item] }))

    const button = root!.querySelector('[data-action="relink"]') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(root!.textContent).toContain('Reading the replacement')
  })

  it('hides all repair actions for a read-only document', () => {
    mount(
      baseSnapshot({
        documentEditable: false,
        unsupportedExtensions: ['KHR_draco_mesh_compression'],
        repairs: [makeItem()],
      }),
    )

    expect(root!.querySelector('.repairs')).toBeNull()
  })

  it('shows relink in the inspector for a selected resource', () => {
    setPanelActions(actions())
    selection.value = resourceEntry('missing.png')
    mount(baseSnapshot({ repairs: [makeItem()] }))

    expect(root!.querySelector('.inspector-actions [data-action="relink"]')).not.toBeNull()
  })
})

describe('ambient occlusion UI', () => {
  it('offers a quality choice and bake action for an eligible document', () => {
    const api = actions()
    setPanelActions(api)
    setAoAvailability({ enabled: true, reason: null })
    mount()

    const button = root!.querySelector('[data-action="bake-ao"]') as HTMLButtonElement
    expect(button).not.toBeNull()
    expect(button.disabled).toBe(false)
    button.click()
    expect(api.bakeAo).toHaveBeenCalledTimes(1)

    const select = root!.querySelector('[data-ao-quality]') as HTMLSelectElement
    select.value = 'final'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    expect(api.setAoQuality).toHaveBeenCalledWith('final')

    const density = root!.querySelector('[data-ao-texels-per-unit]') as HTMLInputElement
    expect(density.value).toBe('16')
    density.value = '32'
    density.dispatchEvent(new Event('input', { bubbles: true }))
    density.dispatchEvent(new Event('blur', { bubbles: true }))
    expect(api.setAoTexelsPerUnit).toHaveBeenCalledWith(32)

    density.value = '0'
    density.dispatchEvent(new Event('input', { bubbles: true }))
    density.dispatchEvent(new Event('blur', { bubbles: true }))
    expect(api.setAoTexelsPerUnit).toHaveBeenCalledTimes(1)
    expect(density.value).toBe('16')

    const padding = root!.querySelector('[data-ao-padding]') as HTMLSelectElement
    expect(padding.value).toBe('8')
    expect([...padding.options].map((option) => option.value)).toContain('0')
    padding.value = '4'
    padding.dispatchEvent(new Event('change', { bubbles: true }))
    expect(api.setAoPadding).toHaveBeenCalledWith(4)

    const ground = root!.querySelector('[data-ao-ground-plane]') as HTMLInputElement
    expect(ground.checked).toBe(false)
    ground.checked = true
    ground.dispatchEvent(new Event('change', { bubbles: true }))
    expect(api.setAoGroundPlane).toHaveBeenCalledWith(true)
  })

  it('hides the section for a read-only document', () => {
    mount(
      baseSnapshot({
        documentEditable: false,
        unsupportedExtensions: ['KHR_draco_mesh_compression'],
      }),
    )

    expect(root!.querySelector('.ao-bake')).toBeNull()
  })

  it('disables the action and shows the reason when a reference is missing', () => {
    setAoAvailability({
      enabled: false,
      reason: 'Resolve the missing external references before baking.',
    })
    mount()

    const button = root!.querySelector('[data-action="bake-ao"]') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(root!.querySelector('[data-ao-reason]')?.textContent).toContain(
      'Resolve the missing external references',
    )
  })

  it('shows progress, the selected quality and a cancel action while baking', () => {
    const api = actions()
    setPanelActions(api)
    setAoAvailability({ enabled: true, reason: null })
    updateAo({ phase: 'baking', progress: 0.42, quality: 'draft', result: null, error: null })
    mount()

    const progress = root!.querySelector('[data-ao-progress]') as HTMLProgressElement
    expect(progress.value).toBeCloseTo(0.42)
    expect((root!.querySelector('[data-action="bake-ao"]') as HTMLButtonElement).disabled).toBe(
      true,
    )
    expect(
      (root!.querySelector('[data-ao-ground-plane]') as HTMLInputElement).disabled,
    ).toBe(true)
    ;(root!.querySelector('[data-action="cancel-ao"]') as HTMLButtonElement).click()
    expect(api.cancelAo).toHaveBeenCalledTimes(1)
  })

  it('reports the atlas, triangles and TEXCOORD_1 after a bake', () => {
    const api = actions()
    setPanelActions(api)
    setAoAvailability({ enabled: true, reason: null })
    updateAo({
      phase: 'ready',
      progress: 1,
      result: {
        width: 1024,
        height: 1024,
        triangles: 120,
        charts: 9,
        uvSet: 1,
        texelsPerUnit: 16,
        padding: 8,
        groundPlane: true,
        utilization: 0.81,
        droppedTriangles: 2,
        skippedPrimitives: 1,
        mean: 0.5,
        min: 0,
        max: 1,
      },
    })
    mount()

    const text = root!.querySelector('[data-ao-result]')?.textContent ?? ''
    expect(text).toContain('16 texels/unit')
    expect(text).toContain('1024×1024')
    expect(text).toContain('padding 8')
    expect(text).toContain('81% used')
    expect(text).toContain('120 triangles')
    expect(text).toContain('TEXCOORD_1')
    expect(text).toContain('ground plane')
    expect(text).toContain('2 dropped triangles')
    ;(root!.querySelector('[data-action="show-atlas"]') as HTMLButtonElement).click()
    expect(api.showAtlas).toHaveBeenCalledTimes(1)
  })
})
