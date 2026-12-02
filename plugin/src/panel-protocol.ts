/**
 * Editor <-> shell side-panel protocol.
 *
 * The panel is a separate, sandboxed view frame with no access to the editor's
 * document, three.js scene or save path. It receives serialisable snapshots
 * over the plugin-local event bus and sends intents back to the active editor
 * instance. The editor remains the only writer.
 */

import type { AoAvailability, AoQuality, AoUiState } from './ao-ui'
import type { ExplorerCollectionId, ExplorerEntry } from './explorer-model'
import type {
  GeneratorConsent,
  GeneratorError,
  GeneratorPhase,
  GeneratorUiState,
} from './generator-ui'
import type { GeneratorInstanceView } from './generators'
import type { RepairItem, RepairKind } from './repair-model'
import type { TenonPayload, TenonScalar } from './tenon'

/** Panel intents are published here; only editors subscribe. */
export const PANEL_REQUEST_TOPIC = 'local/gltf-panel'
/** Editor snapshots and replies are published here; only the panel subscribes. */
export const PANEL_STATE_TOPIC = 'local/gltf-panel-state'

export type PanelPhase = 'loading' | 'ready' | 'error'

export interface PanelExplorerGroup {
  id: ExplorerCollectionId
  label: string
  count: number
  hasMissing?: boolean
}

export interface PanelExplorerSnapshot {
  groups: PanelExplorerGroup[]
  isEmpty: boolean
}

export interface PanelRepairItem {
  id: string
  originalUri: string
  uri: string
  kind: RepairKind
  path: string
  status: 'resolved' | 'missing'
  code?: string
  relinked: boolean
}

export interface PanelAoSnapshot {
  state: AoUiState
  availability: AoAvailability
}

export interface PanelGenerator extends GeneratorInstanceView {
  payload: TenonPayload | null
}

export interface PanelGeneratorState {
  nodeIndex: number
  draft: Record<string, TenonScalar>
  phase: GeneratorPhase
  error: GeneratorError | null
  live: boolean
  previewValues: Record<string, TenonScalar> | null
  applied: boolean
  consent: GeneratorConsent | null
  sourceText: string | null
  sourceTruncated: boolean
}

export interface PanelSnapshot {
  editorId: string
  /** Monotonic per editor instance; the panel applies only newer snapshots. */
  revision: number
  /** Bumped whenever the parsed document or its explorer model is replaced. */
  documentRevision: number
  path: string
  phase: PanelPhase
  dirty: boolean
  documentEditable: boolean
  unsupportedExtensions: string[]
  explorer: PanelExplorerSnapshot | null
  repairs: PanelRepairItem[] | null
  ao: PanelAoSnapshot
  generators: PanelGenerator[]
  generator: PanelGeneratorState | null
  pickerAvailable: boolean
}

export type PanelCommand =
  | { kind: 'relink'; originalUri: string; targetPath: string }
  | { kind: 'revert'; originalUri: string }
  | { kind: 'bake-ao' }
  | { kind: 'cancel-ao' }
  | { kind: 'set-ao-quality'; quality: AoQuality }
  | { kind: 'set-ao-texels-per-unit'; texelsPerUnit: number }
  | { kind: 'set-ao-padding'; padding: number }
  | { kind: 'set-ao-ground-plane'; groundPlane: boolean }
  | { kind: 'show-atlas' }
  | { kind: 'open-generator'; nodeIndex: number }
  | { kind: 'close-generator' }
  | { kind: 'generator-value'; key: string; value: TenonScalar }
  | { kind: 'generator-preset'; name: string }
  | { kind: 'generator-reset' }
  | { kind: 'generator-discard' }
  | { kind: 'generator-preview' }
  | { kind: 'generator-apply' }
  | { kind: 'generator-live'; live: boolean }
  | { kind: 'generator-approve-consent' }
  | { kind: 'generator-cancel-consent' }
  | { kind: 'generator-retry' }

export interface PanelHello {
  type: 'panel-hello'
  editorId: string
}

export interface PanelGroupRequest {
  type: 'panel-group-request'
  editorId: string
  requestId: string
  groupId: ExplorerCollectionId
  documentRevision: number
}

export interface PanelSelect {
  type: 'panel-select'
  editorId: string
  entry: ExplorerEntry | null
}

export interface PanelCommandRequest {
  type: 'panel-command'
  editorId: string
  requestId: string
  command: PanelCommand
}

export type PanelRequest = PanelHello | PanelGroupRequest | PanelSelect | PanelCommandRequest

export interface PanelSnapshotMessage {
  type: 'panel-snapshot'
  editorId: string
  snapshot: PanelSnapshot
}

export interface PanelGroupMessage {
  type: 'panel-group'
  editorId: string
  requestId: string
  documentRevision: number
  groupId: ExplorerCollectionId
  entries: ExplorerEntry[]
}

export interface PanelResultMessage {
  type: 'panel-result'
  editorId: string
  requestId: string
  ok: boolean
  code?: string
  message?: string
}

export type PanelResponse = PanelSnapshotMessage | PanelGroupMessage | PanelResultMessage

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isPanelRequest(value: unknown): value is PanelRequest {
  if (!isRecord(value)) return false
  if (typeof value.type !== 'string' || typeof value.editorId !== 'string') return false
  switch (value.type) {
    case 'panel-hello':
      return true
    case 'panel-select':
      return value.entry === null || isRecord(value.entry)
    case 'panel-group-request':
      return (
        typeof value.requestId === 'string' &&
        typeof value.groupId === 'string' &&
        typeof value.documentRevision === 'number'
      )
    case 'panel-command':
      return (
        typeof value.requestId === 'string' &&
        isRecord(value.command) &&
        typeof value.command.kind === 'string'
      )
    default:
      return false
  }
}

export function isPanelResponse(value: unknown): value is PanelResponse {
  if (!isRecord(value)) return false
  if (typeof value.type !== 'string' || typeof value.editorId !== 'string') return false
  switch (value.type) {
    case 'panel-snapshot':
      return isRecord(value.snapshot)
    case 'panel-group':
      return (
        typeof value.requestId === 'string' &&
        typeof value.documentRevision === 'number' &&
        typeof value.groupId === 'string' &&
        Array.isArray(value.entries)
      )
    case 'panel-result':
      return typeof value.requestId === 'string' && typeof value.ok === 'boolean'
    default:
      return false
  }
}

function generatorPayloadForPanel(payload: TenonPayload | null): TenonPayload | null {
  if (!payload || !isRecord(payload.generator)) return payload
  // Inline source can be megabytes and is already represented by sourceKind.
  // The panel never executes it and never needs the text to render controls.
  const { source: _source, ...generator } = payload.generator
  return { ...payload, generator } as TenonPayload
}

export function toPanelGenerator(instance: GeneratorInstanceView): PanelGenerator {
  // Build the wire object explicitly: the editor's instance still carries its
  // gltf-transform `node`, which is not structured-cloneable.
  return {
    nodeIndex: instance.nodeIndex,
    nodeName: instance.nodeName,
    title: instance.title,
    ...(instance.assetId === undefined ? {} : { assetId: instance.assetId }),
    payload: generatorPayloadForPanel(instance.payload),
    status: instance.status,
    issues: instance.issues.map((issue) => ({ ...issue })),
    parameterCount: instance.parameterCount,
    sourceKind: instance.sourceKind,
    runtime: instance.runtime,
    ...(instance.licenseName === undefined ? {} : { licenseName: instance.licenseName }),
    ...(instance.provenanceUrl === undefined
      ? {}
      : { provenanceUrl: instance.provenanceUrl }),
  }
}

export function toPanelGeneratorState(
  state: GeneratorUiState | null,
): PanelGeneratorState | null {
  if (!state) return null
  return {
    nodeIndex: state.instance.nodeIndex,
    draft: { ...state.draft },
    phase: state.phase,
    error: state.error ? { ...state.error } : null,
    live: state.live,
    previewValues: state.previewValues ? { ...state.previewValues } : null,
    applied: state.applied,
    consent: state.consent ? { ...state.consent } : null,
    sourceText: state.sourceText,
    sourceTruncated: state.sourceTruncated,
  }
}

export function toPanelRepairItems(items: readonly RepairItem[] | null): PanelRepairItem[] | null {
  if (!items) return null
  return items.map((item) => ({
    id: item.id,
    originalUri: item.originalUri,
    uri: item.uri,
    kind: item.kind,
    path: item.path,
    status: item.status,
    ...(item.code === undefined ? {} : { code: item.code }),
    relinked: item.relinked,
  }))
}

/** The panel rebuilds the editor's mutable state type from a snapshot. */
export function generatorStateFromPanel(
  state: PanelGeneratorState | null,
  generators: readonly PanelGenerator[],
): GeneratorUiState | null {
  if (!state) return null
  const instance = generators.find((entry) => entry.nodeIndex === state.nodeIndex)
  if (!instance) return null
  return {
    instance,
    draft: state.draft,
    phase: state.phase,
    error: state.error,
    live: state.live,
    previewValues: state.previewValues,
    applied: state.applied,
    consent: state.consent,
    sourceText: state.sourceText,
    sourceTruncated: state.sourceTruncated,
  }
}
