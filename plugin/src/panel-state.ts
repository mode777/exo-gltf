/** Local state for the shell-owned side-panel frame. */

import { signal } from '@preact/signals'
import type { ExplorerCollectionId, ExplorerEntry } from './explorer-model'
import type { PanelRepairItem, PanelSnapshot } from './panel-protocol'

/** Latest accepted snapshot from the active editor. */
export const panel = signal<PanelSnapshot | null>(null)

/** False while no glTF editor is the active shell tab. */
export const panelAvailable = signal(true)

/** Last local or bridge error shown inside the panel. */
export const panelError = signal<string | null>(null)

/** Selected explorer entry; local to the panel and cleared on document reload. */
export const selection = signal<ExplorerEntry | null>(null)

/** Expanded group ids; reset whenever the editor rebuilds the document. */
export const expandedGroups = signal<ReadonlySet<ExplorerCollectionId>>(new Set())

/** Materialised entries requested lazily from the editor. */
export const groupEntries = signal<
  Readonly<Partial<Record<ExplorerCollectionId, ExplorerEntry[]>>>
>({})

/** Groups with an outstanding entries request. */
export const loadingGroups = signal<ReadonlySet<ExplorerCollectionId>>(new Set())

/** Missing reference currently being picked or read. */
export const pendingUri = signal<string | null>(null)

/** Reference whose manual path field is explicitly revealed. */
export const manualEntryUri = signal<string | null>(null)

export interface PanelActions {
  select(entry: ExplorerEntry | null): void
  openGenerator(nodeIndex: number): void
  closeGenerator(): void
  setGeneratorValue(key: string, value: string | number | boolean): void
  applyGeneratorPreset(name: string): void
  resetGenerator(): void
  discardGenerator(): void
  previewGenerator(): void
  applyGenerator(): void
  setGeneratorLive(live: boolean): void
  approveGeneratorConsent(): void
  cancelGeneratorConsent(): void
  retryGenerator(): void
  relink(item: PanelRepairItem): void
  revert(item: PanelRepairItem): void
  applyManual(item: PanelRepairItem, path: string): void
  setAoQuality(quality: 'draft' | 'preview' | 'final'): void
  setAoTexelsPerUnit(texelsPerUnit: number): void
  setAoPadding(padding: number): void
  setAoGroundPlane(groundPlane: boolean): void
  showAtlas(): void
  bakeAo(): void
  cancelAo(): void
  requestGroup(groupId: ExplorerCollectionId): void
}

/** Installed by the panel bridge; null in tests that only render UI. */
export const panelActions: { current: PanelActions | null } = { current: null }

export function setPanelActions(actions: PanelActions | null): void {
  panelActions.current = actions
}

export function resetPanelState(): void {
  panel.value = null
  panelError.value = null
  selection.value = null
  expandedGroups.value = new Set()
  groupEntries.value = {}
  loadingGroups.value = new Set()
  pendingUri.value = null
  manualEntryUri.value = null
}

/**
 * Apply a newer snapshot. A new document revision invalidates selection,
 * expansion and cached entries because ids are only stable within one parse.
 */
export function applySnapshot(snapshot: PanelSnapshot): void {
  const previous = panel.value
  if (previous && previous.editorId === snapshot.editorId && snapshot.revision <= previous.revision) {
    return
  }
  if (
    !previous ||
    previous.editorId !== snapshot.editorId ||
    previous.documentRevision !== snapshot.documentRevision
  ) {
    selection.value = null
    expandedGroups.value = new Set()
    groupEntries.value = {}
    loadingGroups.value = new Set()
    pendingUri.value = null
    manualEntryUri.value = null
  }
  panel.value = snapshot
  panelError.value = null
}

export function applyGroupEntries(groupId: ExplorerCollectionId, entries: ExplorerEntry[]): void {
  groupEntries.value = { ...groupEntries.value, [groupId]: entries }
  const loading = new Set(loadingGroups.value)
  loading.delete(groupId)
  loadingGroups.value = loading
}

export function failGroupEntries(groupId: ExplorerCollectionId, message: string): void {
  const loading = new Set(loadingGroups.value)
  loading.delete(groupId)
  loadingGroups.value = loading
  panelError.value = message
}

export function selectEntry(entry: ExplorerEntry | null): void {
  selection.value = entry
  panelActions.current?.select(entry)
  if (entry?.kind === 'generator' && entry.nodeIndex !== undefined) {
    panelActions.current?.openGenerator(entry.nodeIndex)
  }
}

export function toggleGroup(groupId: ExplorerCollectionId): void {
  const next = new Set(expandedGroups.value)
  if (next.has(groupId)) {
    next.delete(groupId)
    expandedGroups.value = next
    return
  }
  next.add(groupId)
  expandedGroups.value = next
  if (!groupEntries.value[groupId] && !loadingGroups.value.has(groupId)) {
    const loading = new Set(loadingGroups.value)
    loading.add(groupId)
    loadingGroups.value = loading
    panelActions.current?.requestGroup(groupId)
  }
}

export function setManualEntry(uri: string | null): void {
  manualEntryUri.value = uri
}

export function setPendingUri(uri: string | null): void {
  pendingUri.value = uri
}
