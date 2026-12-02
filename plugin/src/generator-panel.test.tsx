// @vitest-environment jsdom
import { Document } from '@gltf-transform/core'
import { render } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountPanel } from './panel-app'
import {
  panel,
  panelAvailable,
  resetPanelState,
  selectEntry,
  selection,
  setPanelActions,
  type PanelActions,
} from './panel-state'
import type { PanelSnapshot } from './panel-protocol'
import { collectGenerators, type GeneratorInstance } from './generators'
import {
  clearGeneratorState,
  initialGeneratorState,
  setGeneratorActions,
  setGeneratorCatalog,
  setGeneratorState,
  type GeneratorActions,
} from './generator-ui'
import { attachTenonPayload } from './tenon-extension'
import type { TenonPayload } from './tenon'
import type { ExplorerEntry } from './explorer-model'

function payload(): TenonPayload {
  return {
    version: 1,
    generator: {
      format: 'javascript-esm',
      formatVersion: 1,
      entry: 'createAsset',
      abi: { input: { kind: 'parameter-object' }, output: { kind: 'object3d' } },
      runtime: { name: 'three', version: '0.180.0' },
      source: 'export function createAsset() {}',
      sha256: 'a'.repeat(64),
      license: { name: 'MIT', spdx: 'MIT' },
    },
    parameters: {
      schema: [
        {
          key: 'size',
          type: 'number',
          minimum: 0.5,
          maximum: 2,
          multipleOf: 0.1,
          control: 'range',
          default: 1,
          title: 'Size',
          description: 'Overall size.',
          unit: 'm',
        },
        { key: 'shape', type: 'string', enum: ['box', 'cylinder'], control: 'select', default: 'box' },
        { key: 'color', type: 'string', format: 'color', control: 'color', default: '#6d6660' },
        { key: 'wireframe', type: 'boolean', control: 'toggle', default: false },
      ],
      values: { size: 1, shape: 'box', color: '#6d6660', wireframe: false },
      presets: { tall: { size: 1.6 } },
    },
    provenance: { assetId: 'tenon-box', title: 'TENON Box', url: 'https://example.com/tenon-box' },
  }
}

function instance(): GeneratorInstance {
  const document = new Document()
  const scene = document.createScene('Scene')
  const node = document.createNode('Wrapper')
  scene.addChild(node)
  attachTenonPayload(document, node, payload())
  return collectGenerators(document)[0]
}

function actions(overrides: Partial<GeneratorActions> = {}): GeneratorActions {
  return {
    open: vi.fn(),
    close: vi.fn(),
    setValue: vi.fn(),
    applyPreset: vi.fn(),
    reset: vi.fn(),
    discard: vi.fn(),
    preview: vi.fn(),
    apply: vi.fn(),
    setLive: vi.fn(),
    approveConsent: vi.fn(),
    cancelConsent: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  }
}

function panelApi(overrides: Partial<PanelActions> = {}): PanelActions {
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

function snapshot(overrides: Partial<PanelSnapshot> = {}): PanelSnapshot {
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

let root: HTMLElement | null = null

function mount(overrides: Partial<PanelSnapshot> = {}): void {
  panel.value = snapshot(overrides)
  panelAvailable.value = true
  document.body.innerHTML = '<div id="panel"></div>'
  root = document.getElementById('panel')
  mountPanel(root!)
}

afterEach(() => {
  if (root) render(null, root)
  root = null
  resetPanelState()
  panelAvailable.value = true
  setPanelActions(null)
  setGeneratorCatalog([])
  clearGeneratorState()
  setGeneratorActions(null)
  selection.value = null
  document.body.innerHTML = ''
})

describe('generator panel', () => {
  it('renders schema controls, presets and source metadata', () => {
    const generatorInstance = instance()
    setGeneratorCatalog([generatorInstance])
    setGeneratorState(initialGeneratorState(generatorInstance))
    setGeneratorActions(actions())
    mount()

    expect(root!.querySelector('.generator-title')?.textContent).toBe('TENON Box')
    expect(root!.querySelector('[data-param-key="size"]')).not.toBeNull()
    expect(root!.querySelector('[data-param-key="shape"] select')).not.toBeNull()
    expect(root!.querySelector('[data-param-key="color"] input[type="color"]')).not.toBeNull()
    expect(root!.querySelector('[data-param-key="wireframe"] input[type="checkbox"]')).not.toBeNull()
    expect(root!.textContent).toContain('tall')
    expect(root!.textContent).toContain('a'.repeat(64))
    expect(root!.textContent).toContain('Preview is temporary')
    expect(root!.querySelector('[data-action="apply-generator"]')).not.toBeNull()
  })

  it('edits a range value and applies a preset through the actions', () => {
    const generatorInstance = instance()
    const api = actions()
    setGeneratorCatalog([generatorInstance])
    setGeneratorState(initialGeneratorState(generatorInstance))
    setGeneratorActions(api)
    mount()

    const range = root!.querySelector('[data-param-key="size"] input[type="range"]') as HTMLInputElement
    range.value = '1.5'
    range.dispatchEvent(new Event('input', { bubbles: true }))
    expect(api.setValue).toHaveBeenCalledWith('size', 1.5)

    const preset = [...root!.querySelectorAll('button')].find((button) => button.textContent === 'tall')
    preset!.click()
    expect(api.applyPreset).toHaveBeenCalledWith('tall')
  })

  it('enables apply only for a current preview and calls the action', async () => {
    const generatorInstance = instance()
    const api = actions()
    const state = initialGeneratorState(generatorInstance)
    setGeneratorCatalog([generatorInstance])
    setGeneratorState({ ...state, previewValues: { ...state.draft } })
    setGeneratorActions(api)
    mount()

    const apply = root!.querySelector('[data-action="apply-generator"]') as HTMLButtonElement
    expect(apply.disabled).toBe(false)
    apply.click()
    expect(api.apply).toHaveBeenCalledTimes(1)

    setGeneratorState({ ...state, previewValues: { ...state.draft, size: 1.5 } })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(
      (root!.querySelector('[data-action="apply-generator"]') as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('shows unsaved applied state until the shell tab is clean', () => {
    const generatorInstance = instance()
    const state = initialGeneratorState(generatorInstance, true)
    setGeneratorCatalog([generatorInstance])
    setGeneratorState(state)
    setGeneratorActions(actions())
    mount({ dirty: true })

    expect(root!.querySelector('.generator-status')?.textContent).toBe('Applied — unsaved')
    expect(root!.querySelector('.generator-note')?.textContent).toContain(
      'Applied to the open document',
    )
  })

  it('marks an invalid value and disables preview', () => {
    const generatorInstance = instance()
    const state = initialGeneratorState(generatorInstance)
    setGeneratorCatalog([generatorInstance])
    setGeneratorState({ ...state, draft: { ...state.draft, size: 9 } })
    setGeneratorActions(actions())
    mount()

    expect(root!.querySelector('[data-param-key="size"] .generator-field-error')?.textContent).toContain(
      'at most 2',
    )
    const preview = [...root!.querySelectorAll('button')].find(
      (button) => button.textContent === 'Preview',
    ) as HTMLButtonElement
    expect(preview.disabled).toBe(true)
  })

  it('shows the consent dialog and runs on approval', () => {
    const generatorInstance = instance()
    const api = actions()
    const state = initialGeneratorState(generatorInstance)
    setGeneratorCatalog([generatorInstance])
    setGeneratorState({
      ...state,
      phase: 'consent',
      consent: {
        kind: 'inline',
        origin: 'inline',
        expectedSha256: 'a'.repeat(64),
        runtime: 'three 0.180.0',
        licenseName: 'MIT',
        provenanceTitle: 'TENON Box',
        sourceSize: 1024,
      },
    })
    setGeneratorActions(api)
    mount()

    expect(root!.querySelector('[role="dialog"]')?.textContent).toContain('Run this generator?')
    const run = [...root!.querySelectorAll('[role="dialog"] button')].find(
      (button) => button.textContent === 'Run generator',
    ) as HTMLButtonElement
    run.click()
    expect(api.approveConsent).toHaveBeenCalledTimes(1)
  })

  it('closes the panel back to the structure', () => {
    const generatorInstance = instance()
    const api = actions()
    setGeneratorCatalog([generatorInstance])
    setGeneratorState(initialGeneratorState(generatorInstance))
    setGeneratorActions(api)
    mount()

    ;(root!.querySelector('.generator-back') as HTMLButtonElement).click()
    expect(api.close).toHaveBeenCalledTimes(1)
  })

  it('opens the panel from a generator-bearing node inspector', () => {
    const generatorInstance = instance()
    const api = panelApi()
    setGeneratorCatalog([generatorInstance])
    setPanelActions(api)
    const entry: ExplorerEntry = {
      id: 'nodes:0',
      kind: 'node',
      index: 0,
      nodeIndex: 0,
      generator: true,
      label: 'Wrapper',
      detail: 'generator',
      details: [],
    }
    selection.value = entry
    mount()

    const button = root!.querySelector('[data-action="open-generator"]') as HTMLButtonElement
    expect(button).not.toBeNull()
    button.click()
    expect(api.openGenerator).toHaveBeenCalledWith(0)
  })

  it('opens the panel when a generator entry is selected', () => {
    const generatorInstance = instance()
    const api = panelApi()
    setGeneratorCatalog([generatorInstance])
    setPanelActions(api)
    const entry: ExplorerEntry = {
      id: 'generators:0',
      kind: 'generator',
      index: 0,
      nodeIndex: 0,
      label: 'TENON Box',
      detail: '4 parameters',
      details: [],
    }
    selectEntry(entry)
    expect(api.openGenerator).toHaveBeenCalledWith(0)
    expect(selection.value).toBe(entry)
  })
})
