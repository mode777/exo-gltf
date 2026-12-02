/** Editor-only state published to the shell side panel as serialisable snapshots. */

import { signal } from '@preact/signals'
import type { ExplorerModel } from './explorer-model'
import type { RepairModel } from './repair-model'

export const explorer = signal<ExplorerModel | null>(null)
export const repair = signal<RepairModel | null>(null)

/** The editor's workspace path; changes when the shell renames the file. */
export const documentPath = signal('')

/** Bumped whenever the parsed document or its explorer model is replaced. */
export const documentRevision = signal(0)

/** Mirrors the shell's dirty-tab state for the side panel. */
export const documentDirtyState = signal(false)

export function setExplorer(model: ExplorerModel | null): void {
  explorer.value = model
}

export function setRepair(model: RepairModel | null): void {
  repair.value = model
}

export function setDocumentPath(path: string): void {
  documentPath.value = path
}

export function setDocumentDirty(dirty: boolean): void {
  documentDirtyState.value = dirty
}

export function bumpDocumentRevision(): void {
  documentRevision.value += 1
}
