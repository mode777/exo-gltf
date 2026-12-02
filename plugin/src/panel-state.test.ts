import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExplorerEntry } from './explorer-model'
import {
  applyGroupEntries,
  applySnapshot,
  expandedGroups,
  groupEntries,
  panel,
  resetPanelState,
  selectEntry,
  selection,
  setPanelActions,
  toggleGroup,
  type PanelActions,
} from './panel-state'
import type { PanelSnapshot } from './panel-protocol'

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
      availability: { enabled: false, reason: 'not ready' },
    },
    generators: [],
    generator: null,
    pickerAvailable: true,
    ...overrides,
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

const entry: ExplorerEntry = {
  id: 'nodes:0',
  kind: 'node',
  index: 0,
  label: 'Wrapper',
  detail: 'mesh',
  details: [],
}

afterEach(() => {
  resetPanelState()
  setPanelActions(null)
})

describe('panel state', () => {
  it('ignores stale revisions from the same editor', () => {
    applySnapshot(snapshot({ revision: 3 }))
    applySnapshot(snapshot({ revision: 2, path: '/models/Old.gltf' }))
    expect(panel.value?.revision).toBe(3)
    expect(panel.value?.path).toBe('/models/Box.gltf')
  })

  it('clears local selection and caches when the active editor changes', () => {
    setPanelActions(actions())
    applySnapshot(snapshot({ editorId: 'editor-1', revision: 1, documentRevision: 1 }))
    selection.value = entry
    expandedGroups.value = new Set(['nodes'])
    groupEntries.value = { nodes: [entry] }

    applySnapshot(snapshot({ editorId: 'editor-2', revision: 1, documentRevision: 1 }))
    expect(selection.value).toBeNull()
    expect(expandedGroups.value.size).toBe(0)
    expect(groupEntries.value).toEqual({})
  })

  it('clears local selection and caches when the document revision changes', () => {
    setPanelActions(actions())
    applySnapshot(snapshot({ revision: 1, documentRevision: 1 }))
    selection.value = entry
    expandedGroups.value = new Set(['nodes'])
    groupEntries.value = { nodes: [entry] }

    applySnapshot(snapshot({ revision: 2, documentRevision: 2 }))
    expect(selection.value).toBeNull()
    expect(expandedGroups.value.size).toBe(0)
    expect(groupEntries.value).toEqual({})
  })

  it('requests entries the first time a group expands', () => {
    const api = actions()
    setPanelActions(api)
    applySnapshot(snapshot())

    toggleGroup('nodes')
    expect(expandedGroups.value.has('nodes')).toBe(true)
    expect(api.requestGroup).toHaveBeenCalledWith('nodes')

    applyGroupEntries('nodes', [entry])
    toggleGroup('nodes')
    toggleGroup('nodes')
    expect(api.requestGroup).toHaveBeenCalledTimes(1)
    expect(groupEntries.value.nodes).toEqual([entry])
  })

  it('opens the generator view when a generator entry is selected', () => {
    const api = actions()
    setPanelActions(api)
    selectEntry({
      id: 'generators:0',
      kind: 'generator',
      index: 0,
      nodeIndex: 0,
      label: 'TENON Box',
      detail: '4 parameters',
      details: [],
    })
    expect(api.select).toHaveBeenCalled()
    expect(api.openGenerator).toHaveBeenCalledWith(0)
  })
})
