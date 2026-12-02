import type { Document } from '@gltf-transform/core'
import { effect } from '@preact/signals'
import { payloadTooLarge } from '@exo/plugin-sdk'
import { connectBrowserPlugin } from '@exo/plugin-sdk/browser'
import {
  aoUvConflictReason,
  applyAoBakeResult,
  collectAoBakePlan,
  hasBakeableGeometry,
  type AoBakePlan,
  type AoBakeSettings,
} from './ao-bake'
import { aoPixels, encodeGrayscalePng } from './ao-png'
import { bakeAo, disposeAoStudio, isAbortError } from './ao-studio'
import {
  ao,
  aoAvailability,
  normalizeAoPadding,
  normalizeAoTexelsPerUnit,
  resetAo,
  setAoAvailability,
  setAoError,
  updateAo,
} from './ao-ui'
import {
  clearNotice,
  clearNotices,
  documentEditable,
  mountStage,
  pushNotice,
  setDocumentCapabilities,
  setPhase,
  setStageActions,
  setStageView,
  stageView,
  ui,
  unsupportedExtensions,
  uvHost,
  viewportHost,
  type StageView,
} from './stage'
import {
  bumpDocumentRevision,
  documentDirtyState,
  documentPath,
  documentRevision,
  explorer,
  repair,
  setDocumentDirty,
  setDocumentPath,
  setExplorer,
  setRepair,
} from './editor-model'
import { parseDocument } from './document'
import { buildExplorerModel, focusNodeIndex } from './explorer-model'
import { GlbParseError, readDocumentJson } from './glb'
import {
  initialGeneratorState,
  generator,
  generatorCatalog,
  setGeneratorCatalog,
  setGeneratorState,
  updateGeneratorState,
  type GeneratorActions,
  type GeneratorConsent,
} from './generator-ui'
import { collectGenerators, type GeneratorInstanceView } from './generators'
import {
  noticeForAoBakeCancelled,
  noticeForAoBakeFailure,
  noticeForAoBakeSkipped,
  noticeForAoPreviewFailure,
  noticeForDeletion,
  noticeForExternalChangeWhileDirty,
  noticeForGeneratorApplied,
  noticeForGeneratorPreviewFailure,
  noticeForInvalidDocument,
  noticeForMissingReferences,
  noticeForReadError,
  noticeForRelinkFailure,
  noticeForSerializationFailure,
  noticeForStructureUnavailable,
  noticeForUnsavedEditRelinkBlocked,
  noticeForUnsupportedExtensions,
} from './notices'
import { disposeObjectResources } from './node-overrides'
import { buildRepairModel, type RepairItem } from './repair-model'
import {
  refreshProbes,
  relinkState,
  relinkStatesEqual,
  type RelinkMap,
} from './relink'
import { RelinkError, planRelink, planRevert } from './relink-workflow'
import {
  collectExternalReferences,
  prefetchReferences,
  revokeResourceUrls,
  type PrefetchResult,
} from './resources'
import {
  captureDocumentRevision,
  confirmDocumentSave,
  createDocumentRevisions,
  documentDirty,
  markDocumentEdited,
  resetDocumentRevisions,
} from './revisions'
import { SaveQueue } from './save-queue'
import {
  copyArrayBuffer,
  copySaveContent,
  formatForFileName,
  saveContentBytes,
  serializeDocument,
  type DocumentFormat,
  type SaveContent,
} from './serialization'
import { applyPreset, buildGeneratorInput, draftFromPayload, resetDraft, sameParameterValues, validateDraft, type TenonScalar } from './tenon'
import { applyTenonOutput, TenonApplyError } from './tenon-apply'
import { inspectTenonGlb, parseTenonPreview } from './tenon-output'
import { runTenonGenerator } from './tenon-sandbox'
import { clearTenonSourceCache, loadTenonSource } from './tenon-source'
import {
  isPanelRequest,
  PANEL_REQUEST_TOPIC,
  PANEL_STATE_TOPIC,
  toPanelGenerator,
  toPanelGeneratorState,
  toPanelRepairItems,
  type PanelCommand,
  type PanelResponse,
  type PanelSnapshot,
} from './panel-protocol'
import { createViewport, type ThemeName, type Viewport } from './viewport'
import { UvView, type UvAtlasSummary } from './uv-view'
import './styles.css'

function applyTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme
}

function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : 'internal'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function main(): Promise<void> {
  const connection = await connectBrowserPlugin()
  if (connection.mode !== 'editor') {
    throw new Error('The editor entry must be mounted in editor mode.')
  }
  const editor = connection.editor
  const root = document.getElementById('app')
  if (!root) throw new Error('Missing #app root element.')

  const initialTheme = connection.init.theme
  applyTheme(initialTheme)
  mountStage(root)

  const editorId = editor.instanceId ?? ''
  let panelRevision = 0
  let path = editor.file.path
  setDocumentPath(path)
  let format: DocumentFormat = formatForFileName(editor.file.name)
  let sourceBytes: Uint8Array<ArrayBuffer> | null = null
  let baselineContent: SaveContent | null = null
  let resources: PrefetchResult | null = null
  let documentModel: Document | null = null
  let relinks: RelinkMap = new Map()
  let savedRelinks = new Map<string, string>()
  let unsupported: string[] = []
  let viewport: Viewport | null = null
  let uvView: UvView | null = null
  let uvRevision = -1
  let uvDocument: Document | null = null
  let relinkUrls: string[] = []
  let dirty = false
  let disposed = false
  let pending: Promise<void> | null = null
  let applying: Promise<void> | null = null
  let lastSaveContent: SaveContent | null = null
  let lastSaveRelinks: Map<string, string> | null = null
  let generatorApproved = new Set<string>()
  let generatorTimer: ReturnType<typeof setTimeout> | null = null
  let generatorRunning = false
  let generatorApplying = false
  let generatorQueued = false
  let generatorRevision = 0
  let generatorPreview: {
    nodeIndex: number
    values: Record<string, TenonScalar>
    glb: ArrayBuffer
  } | null = null
  const revisions = createDocumentRevisions()
  let documentEmbedded = false
  let aoRunning = false
  let aoAbort: AbortController | null = null
  let saveInFlight = false
  let lastSaveDocumentRevision: number | null = null

  const saveQueue = new SaveQueue(() => serializeCurrent())

  function buildPanelSnapshot(): PanelSnapshot {
    const model = explorer.value
    panelRevision += 1
    return {
      editorId,
      revision: panelRevision,
      documentRevision: documentRevision.value,
      path: documentPath.value,
      phase: ui.value.phase,
      dirty: documentDirtyState.value,
      documentEditable: documentEditable.value,
      unsupportedExtensions: [...unsupportedExtensions.value],
      explorer: model
        ? {
            isEmpty: model.isEmpty,
            groups: model.groups.map((group) => ({
              id: group.id,
              label: group.label,
              count: group.count,
              ...(group.hasMissing ? { hasMissing: true } : {}),
            })),
          }
        : null,
      repairs: toPanelRepairItems(repair.value?.items ?? null),
      ao: {
        state: { ...ao.value },
        availability: { ...aoAvailability.value },
      },
      generators: generatorCatalog.value.map(toPanelGenerator),
      generator: toPanelGeneratorState(generator.value),
      pickerAvailable: editor.capabilities.filePicker,
    }
  }

  function sendPanelResponse(message: PanelResponse): void {
    void editor.publishLocal(PANEL_STATE_TOPIC, message).catch((error) => {
      if (errorCode(error) !== 'closed') {
        console.debug('EXO_GLTF_PANEL_PUBLISH_FAILED', errorCode(error), errorMessage(error))
      }
    })
  }

  function publishSnapshot(snapshot: PanelSnapshot): void {
    let message: PanelResponse = { type: 'panel-snapshot', editorId, snapshot }
    if (payloadTooLarge(message)) {
      const shortened: PanelSnapshot = {
        ...snapshot,
        generator: snapshot.generator
          ? {
              ...snapshot.generator,
              sourceText: snapshot.generator.sourceText?.slice(0, 50_000) ?? null,
              sourceTruncated: true,
            }
          : null,
      }
      message = { type: 'panel-snapshot', editorId, snapshot: shortened }
    }
    if (payloadTooLarge(message)) {
      message = {
        type: 'panel-snapshot',
        editorId,
        snapshot: {
          ...snapshot,
          generator: null,
          generators: snapshot.generators.map((generator) => ({
            ...generator,
            payload: null,
            issues: [],
          })),
        },
      }
    }
    sendPanelResponse(message)
  }

  function publishPanelSnapshot(): void {
    publishSnapshot(buildPanelSnapshot())
  }

  function panelCommandError(code: string, message: string): Error & { code: string } {
    return Object.assign(new Error(message), { code })
  }

  function sourceArrayBuffer(): ArrayBuffer {
    if (!sourceBytes) throw new Error('No document content is loaded.')
    return sourceBytes.byteOffset === 0 && sourceBytes.byteLength === sourceBytes.buffer.byteLength
      ? (sourceBytes.buffer as ArrayBuffer)
      : (sourceBytes.slice().buffer as ArrayBuffer)
  }

  function documentDir(): string {
    const index = path.lastIndexOf('/')
    return index <= 0 ? '/' : path.slice(0, index)
  }

  function currentProbes() {
    return resources ? refreshProbes(resources.probes, relinks) : []
  }

  function documentHasEmbeddedResources(json: Record<string, unknown>): boolean {
    const entries = [
      ...(Array.isArray(json.buffers) ? json.buffers : []),
      ...(Array.isArray(json.images) ? json.images : []),
    ] as Array<{ uri?: unknown }>
    return entries.some(
      (entry) => typeof entry.uri === 'string' && entry.uri.startsWith('data:'),
    )
  }

  function reportReadError(error: unknown): void {
    documentModel = null
    unsupported = []
    aoAbort?.abort()
    aoAbort = null
    aoRunning = false
    resetAo()
    setAoAvailability({ enabled: false, reason: 'The document could not be read.' })
    invalidateGenerator()
    clearGeneratorPreview(true)
    setGeneratorState(null)
    setGeneratorCatalog([])
    setDocumentCapabilities(false, [])
    setRepair(null)
    setExplorer(null)
    bumpDocumentRevision()
    if (error instanceof GlbParseError) {
      pushNotice(noticeForInvalidDocument(error.message))
    } else {
      pushNotice(noticeForReadError(path, errorCode(error)))
    }
    setPhase('error')
  }

  function ensureViewport(): Viewport {
    if (viewport) return viewport
    const host = viewportHost.value
    if (!host) throw new Error('The viewport host was not mounted.')
    viewport = createViewport(host, {
      onEmpty: () => {
        pushNotice({
          id: 'empty-document',
          level: 'warning',
          title: 'The file contains no renderable scene',
          detail: 'The glTF document parsed but defines no visible geometry.',
        })
        setPhase('error')
      },
      onLoadError: (message) => {
        pushNotice({
          id: 'load-error',
          level: 'error',
          title: 'The preview could not be rendered',
          detail: message,
        })
        setPhase('error')
      },
    })
    viewport.setTheme(initialTheme)
    return viewport
  }

  function currentAtlasSummary(): UvAtlasSummary | null {
    const result = ao.value.result
    if (!result) return null
    return {
      width: result.width,
      height: result.height,
      texelsPerUnit: result.texelsPerUnit,
      padding: result.padding,
      charts: result.charts,
      utilization: result.utilization,
      uvSet: result.uvSet,
    }
  }

  function ensureUvView(): UvView | null {
    if (uvView) return uvView
    const host = uvHost.value
    if (!host) return null
    uvView = new UvView(host)
    const theme = (document.documentElement.dataset.theme as ThemeName | undefined) ?? initialTheme
    uvView.setTheme(theme)
    return uvView
  }

  function syncUvView(force = false): void {
    const view = ensureUvView()
    if (!view) return
    if (!documentModel) {
      view.clear()
      uvDocument = null
      uvRevision = -1
      return
    }
    if (force || uvDocument !== documentModel || uvRevision !== documentRevision.value) {
      view.setDocument(documentModel)
      uvDocument = documentModel
      uvRevision = documentRevision.value
    }
    view.setAtlasSummary(currentAtlasSummary())
  }

  function setView(view: StageView): void {
    setStageView(view)
    if (view === 'uv') syncUvView()
  }

  function showAtlasView(): void {
    setStageView('uv')
    syncUvView(true)
    uvView?.selectAtlas()
  }

  function generatorApprovalKey(instance: GeneratorInstanceView): string | null {
    const sha256 = instance.payload?.generator?.sha256
    return typeof sha256 === 'string' ? `${instance.nodeIndex}:${sha256}` : null
  }

  function generatorConsent(instance: GeneratorInstanceView): GeneratorConsent | null {
    const definition = instance.payload?.generator
    if (!definition) return null
    const inline = typeof definition.source === 'string'
    let origin = 'inline'
    if (!inline) {
      try {
        origin = new URL(definition.url ?? '').origin
      } catch {
        return null
      }
    }
    const sourceSize = inline
      ? new TextEncoder().encode(definition.source ?? '').byteLength
      : undefined
    return {
      kind: inline ? 'inline' : 'url',
      origin,
      expectedSha256: definition.sha256,
      runtime: instance.runtime,
      ...(instance.licenseName ? { licenseName: instance.licenseName } : {}),
      ...(instance.payload?.provenance?.title
        ? { provenanceTitle: instance.payload.provenance.title }
        : {}),
      ...(instance.provenanceUrl ? { provenanceUrl: instance.provenanceUrl } : {}),
      ...(sourceSize !== undefined ? { sourceSize } : {}),
    }
  }

  function clearGeneratorTimer(): void {
    if (generatorTimer !== null) {
      clearTimeout(generatorTimer)
      generatorTimer = null
    }
  }

  function invalidateGenerator(): void {
    generatorRevision += 1
    clearGeneratorTimer()
    generatorQueued = false
  }

  function clearGeneratorPreview(restore: boolean): void {
    if (restore && generatorPreview && viewport) {
      viewport.restoreNodeChildren(generatorPreview.nodeIndex)
    }
    generatorPreview = null
  }

  function sourceErrorTitle(code: string): string {
    switch (code) {
      case 'source-hash-mismatch':
        return 'The generator source does not match its declared hash'
      case 'source-fetch-failed':
        return 'The generator source could not be fetched'
      case 'source-http':
        return 'The generator source returned an HTTP error'
      case 'source-too-large':
        return 'The generator source is too large'
      case 'source-not-utf8':
        return 'The generator source is not valid UTF-8'
      case 'source-url-invalid':
        return 'The generator URL is not a valid HTTPS URL'
      default:
        return 'The generator source is unavailable'
    }
  }

  function runErrorTitle(code: string): string {
    switch (code) {
      case 'timeout':
        return 'The generator did not finish in time'
      case 'runtime-unavailable':
      case 'runtime-mismatch':
        return 'The generator runtime is unavailable'
      case 'output-size':
        return 'The generated asset is too large'
      case 'abi-output':
      case 'abi-scene':
        return 'The generator returned an invalid object'
      case 'material':
        return 'The generator output uses an unsupported material'
      case 'extension':
      case 'extras':
      case 'external-uri':
        return 'The generator output contains unsupported data'
      case 'preview-unavailable':
        return 'The generated preview cannot be attached'
      default:
        return 'The generator preview failed'
    }
  }

  function applyErrorTitle(code: string): string {
    switch (code) {
      case 'invalid-values':
        return 'The preview values are not valid'
      case 'invalid-output':
      case 'root-count':
        return 'The generated mesh cannot be applied'
      case 'not-a-generator':
      case 'changed':
        return 'The generator changed before it could be applied'
      default:
        return 'The generated mesh could not be applied'
    }
  }

  function setGeneratorError(instance: GeneratorInstanceView, code: string, title: string, detail: string): void {
    updateGeneratorState({
      phase: 'error',
      consent: null,
      error: { code, title, detail },
    })
    pushNotice({
      id: `generator-error:${instance.nodeIndex}`,
      level: 'error',
      code,
      title,
      detail,
    })
  }

  function sourceDisplay(text: string): { sourceText: string; sourceTruncated: boolean } {
    const limit = 200_000
    return {
      sourceText: text.slice(0, limit),
      sourceTruncated: text.length > limit,
    }
  }

  function scheduleGeneratorPreview(delayMs = 300): void {
    clearGeneratorTimer()
    const state = generator.value
    if (!state || disposed || !state.live) return
    const payload = state.instance.payload
    if (!payload || state.instance.status !== 'valid') return
    if (validateDraft(payload, state.draft).length > 0) return
    generatorTimer = setTimeout(() => {
      generatorTimer = null
      void runGeneratorPreview()
    }, delayMs)
  }

  async function runGeneratorPreview(): Promise<void> {
    const state = generator.value
    if (disposed || !state) return
    const instance = state.instance
    const payload = instance.payload
    if (!payload || instance.status !== 'valid') return
    const draft = { ...state.draft }
    if (validateDraft(payload, draft).length > 0) return
    const approvalKey = generatorApprovalKey(instance)
    if (!approvalKey) return
    if (!generatorApproved.has(approvalKey)) {
      updateGeneratorState({
        phase: 'consent',
        consent: generatorConsent(instance),
        error: null,
      })
      return
    }
    if (generatorRunning) {
      generatorQueued = true
      return
    }

    generatorRunning = true
    const revision = generatorRevision
    const stale = (): boolean =>
      disposed || revision !== generatorRevision || generator.value?.instance !== instance

    try {
      updateGeneratorState({ phase: 'fetching', error: null, consent: null })
      const loaded = await loadTenonSource(payload)
      if (stale()) return
      if (!loaded.ok) {
        setGeneratorError(instance, loaded.code, sourceErrorTitle(loaded.code), loaded.message)
        return
      }
      const display = sourceDisplay(loaded.source.text)
      updateGeneratorState({ phase: 'running', ...display })
      const input = buildGeneratorInput(payload, draft)
      const result = await runTenonGenerator({
        source: loaded.source.text,
        entry: payload.generator.entry,
        values: input,
      })
      if (stale()) return
      if (!result.ok) {
        setGeneratorError(instance, result.code, runErrorTitle(result.code), result.message)
        return
      }
      const inspection = inspectTenonGlb(result.glb)
      if (!inspection.ok) {
        setGeneratorError(instance, inspection.code, runErrorTitle(inspection.code), inspection.message)
        return
      }
      const root = await parseTenonPreview(result.glb)
      if (stale()) {
        disposeObjectResources(root)
        return
      }
      if (!viewport || !viewport.replaceNodeChildren(instance.nodeIndex, [root])) {
        disposeObjectResources(root)
        setGeneratorError(
          instance,
          'preview-unavailable',
          runErrorTitle('preview-unavailable'),
          'The wrapper node is not available in the current viewport.',
        )
        return
      }
      generatorPreview = {
        nodeIndex: instance.nodeIndex,
        values: { ...draft },
        glb: result.glb,
      }
      clearNotice(`generator-error:${instance.nodeIndex}`)
      updateGeneratorState({
        phase: 'ready',
        previewValues: { ...draft },
        error: null,
        consent: null,
        ...display,
      })
    } catch (error) {
      if (!stale()) {
        setGeneratorError(
          instance,
          'internal',
          runErrorTitle('internal'),
          error instanceof Error ? error.message : String(error),
        )
      }
    } finally {
      generatorRunning = false
      if (generatorQueued && !disposed) {
        generatorQueued = false
        void runGeneratorPreview()
      }
    }
  }

  async function applyGeneratorPreview(): Promise<void> {
    const state = generator.value
    if (disposed || !state || generatorApplying) return
    const instance = state.instance
    const payload = instance.payload
    const preview = generatorPreview
    if (!documentModel || !payload || instance.status !== 'valid') return
    if (pending !== null || aoRunning) {
      updateGeneratorState({
        phase: 'error',
        error: {
          code: 'busy',
          title: 'Wait for the current edit to finish',
          detail: 'A read, relink or ambient-occlusion bake is still running. Apply again when it finishes.',
        },
      })
      return
    }
    if (!documentEditable.value) {
      setGeneratorError(
        instance,
        'read-only',
        applyErrorTitle('read-only'),
        'The document uses extensions that cannot be saved.',
      )
      return
    }
    if (
      !preview ||
      preview.nodeIndex !== instance.nodeIndex ||
      !sameParameterValues(preview.values, state.draft)
    ) {
      updateGeneratorState({
        phase: 'error',
        error: {
          code: 'preview-stale',
          title: 'Preview the current values first',
          detail: 'Apply uses the last successful preview. Rebuild it for the current values, then apply.',
        },
      })
      return
    }

    generatorApplying = true
    invalidateGenerator()
    updateGeneratorState({ phase: 'applying', error: null, consent: null })
    try {
      const outcome = await applyTenonOutput({
        document: documentModel,
        nodeIndex: instance.nodeIndex,
        payload,
        values: preview.values,
        glb: preview.glb.slice(0),
      })
      // Serialize the candidate before committing it, so a write failure
      // leaves the open document and its dirty state untouched.
      const content = await serializeDocument(outcome.document, {
        format: 'glb',
        unsupportedExtensions: unsupported,
      })
      if (!('bytes' in content)) throw new Error('The applied document did not serialize as a GLB.')
      if (disposed) return

      clearGeneratorPreview(false)
      documentModel = outcome.document
      documentEmbedded = true
      markDocumentEdited(revisions)

      const generators = collectGenerators(documentModel)
      const nextInstance = generators.find((entry) => entry.nodeIndex === outcome.nodeIndex) ?? null
      setGeneratorCatalog(generators)
      setRepair(buildRepairModel(documentModel, resources?.probes ?? [], relinks))
      setExplorer(buildExplorerModel(documentModel, currentProbes(), generators))
      bumpDocumentRevision()
      updateAoAvailability()
      if (stageView.value === 'uv') syncUvView(true)
      updateNotices()
      syncDirty()
      clearNotice(`generator-error:${instance.nodeIndex}`)
      pushNotice(noticeForGeneratorApplied(instance.nodeName))

      if (nextInstance) {
        const previousApproval = generatorApprovalKey(instance)
        const nextApproval = generatorApprovalKey(nextInstance)
        if (
          previousApproval &&
          nextApproval &&
          generatorApproved.delete(previousApproval)
        ) {
          generatorApproved.add(nextApproval)
        }
        setGeneratorState({
          ...state,
          instance: nextInstance,
          draft: nextInstance.payload ? draftFromPayload(nextInstance.payload) : {},
          phase: 'idle',
          previewValues: null,
          applied: true,
          error: null,
          consent: null,
        })
      } else {
        setGeneratorState(null)
      }

      try {
        await ensureViewport().load(content.bytes, new Map())
        setPhase('ready')
        clearNotice('generator-preview-failed')
      } catch (error) {
        pushNotice(noticeForGeneratorPreviewFailure(errorMessage(error)))
      }
    } catch (error) {
      if (!disposed) {
        const code = error instanceof TenonApplyError ? error.code : errorCode(error)
        setGeneratorError(instance, code, applyErrorTitle(code), errorMessage(error))
      }
    } finally {
      generatorApplying = false
      if (!disposed && generator.value?.phase === 'applying') {
        updateGeneratorState({ phase: 'idle' })
      }
    }
  }

  function generatorActions(): GeneratorActions {
    return {
      open(instance) {
        if (disposed) return
        invalidateGenerator()
        clearGeneratorPreview(true)
        setGeneratorState(initialGeneratorState(instance))
      },
      close() {
        invalidateGenerator()
        clearGeneratorPreview(true)
        setGeneratorState(null)
      },
      setValue(key, value) {
        const state = generator.value
        if (!state) return
        invalidateGenerator()
        const draft = { ...state.draft, [key]: value }
        updateGeneratorState({ draft, error: null })
        if (state.live) scheduleGeneratorPreview()
      },
      applyPreset(name) {
        const state = generator.value
        const payload = state?.instance.payload
        if (!state || !payload) return
        invalidateGenerator()
        updateGeneratorState({
          draft: applyPreset(payload, state.draft, name),
          error: null,
        })
        if (state.live) scheduleGeneratorPreview()
      },
      reset() {
        const state = generator.value
        const payload = state?.instance.payload
        if (!state || !payload) return
        invalidateGenerator()
        updateGeneratorState({ draft: resetDraft(payload), error: null })
        if (state.live) scheduleGeneratorPreview()
      },
      discard() {
        const state = generator.value
        if (!state) return
        invalidateGenerator()
        clearGeneratorPreview(true)
        updateGeneratorState({
          draft: state.instance.payload ? draftFromPayload(state.instance.payload) : {},
          phase: 'idle',
          error: null,
          previewValues: null,
          consent: null,
        })
      },
      preview() {
        void runGeneratorPreview()
      },
      apply() {
        void applyGeneratorPreview()
      },
      setLive(live) {
        const state = generator.value
        if (!state) return
        updateGeneratorState({ live })
        if (live) scheduleGeneratorPreview()
        else clearGeneratorTimer()
      },
      approveConsent() {
        const state = generator.value
        if (!state) return
        const key = generatorApprovalKey(state.instance)
        if (key) generatorApproved.add(key)
        updateGeneratorState({ consent: null, phase: 'idle', error: null })
        void runGeneratorPreview()
      },
      cancelConsent() {
        updateGeneratorState({ consent: null, phase: 'idle' })
      },
      retry() {
        void runGeneratorPreview()
      },
    }
  }

  function commandRepairItem(originalUri: string): RepairItem {
    const item = repair.value?.items.find((entry) => entry.originalUri === originalUri)
    if (!item) throw panelCommandError('not-found', 'The reference is no longer present.')
    return item
  }

  async function dispatchPanelCommand(command: PanelCommand): Promise<void> {
    switch (command.kind) {
      case 'relink':
        await runRelink(commandRepairItem(command.originalUri), command.targetPath)
        return
      case 'revert':
        await runRevert(commandRepairItem(command.originalUri))
        return
      case 'bake-ao':
        if (aoRunning) throw panelCommandError('busy', 'An ambient-occlusion bake is already running.')
        void bakeAmbientOcclusion()
        return
      case 'cancel-ao':
        aoAbort?.abort()
        return
      case 'set-ao-quality':
        updateAo({ quality: command.quality })
        return
      case 'set-ao-texels-per-unit': {
        const texelsPerUnit = normalizeAoTexelsPerUnit(command.texelsPerUnit)
        if (texelsPerUnit !== null) updateAo({ texelsPerUnit })
        return
      }
      case 'set-ao-padding': {
        const padding = normalizeAoPadding(command.padding)
        if (padding !== null) updateAo({ padding })
        return
      }
      case 'set-ao-ground-plane':
        updateAo({ groundPlane: command.groundPlane })
        return
      case 'show-atlas':
        showAtlasView()
        return
      case 'open-generator': {
        const instance = generatorCatalog.value.find(
          (entry) => entry.nodeIndex === command.nodeIndex,
        )
        if (!instance) throw panelCommandError('not-found', 'The generator is no longer present.')
        if (!generatorCommandActions) throw panelCommandError('internal', 'The generator actions are not ready.')
        generatorCommandActions.open(instance)
        return
      }
      case 'close-generator':
        generatorCommandActions?.close()
        return
      case 'generator-value':
        generatorCommandActions?.setValue(command.key, command.value)
        return
      case 'generator-preset':
        generatorCommandActions?.applyPreset(command.name)
        return
      case 'generator-reset':
        generatorCommandActions?.reset()
        return
      case 'generator-discard':
        generatorCommandActions?.discard()
        return
      case 'generator-preview':
        generatorCommandActions?.preview()
        return
      case 'generator-apply':
        generatorCommandActions?.apply()
        return
      case 'generator-live':
        generatorCommandActions?.setLive(command.live)
        return
      case 'generator-approve-consent':
        generatorCommandActions?.approveConsent()
        return
      case 'generator-cancel-consent':
        generatorCommandActions?.cancelConsent()
        return
      case 'generator-retry':
        generatorCommandActions?.retry()
        return
    }
  }

  function handlePanelRequest(message: unknown): void {
    if (!isPanelRequest(message) || message.editorId !== editorId) return
    if (message.type === 'panel-hello') {
      publishPanelSnapshot()
      return
    }
    if (message.type === 'panel-select') {
      const index = focusNodeIndex(message.entry)
      if (index !== null) viewport?.focusNode(index)
      return
    }
    if (message.type === 'panel-group-request') {
      if (message.documentRevision !== documentRevision.value) {
        sendPanelResponse({
          type: 'panel-result',
          editorId,
          requestId: message.requestId,
          ok: false,
          code: 'stale',
          message: 'The document changed before the group was requested.',
        })
        return
      }
      const group = explorer.value?.groups.find((entry) => entry.id === message.groupId)
      if (!group) {
        sendPanelResponse({
          type: 'panel-result',
          editorId,
          requestId: message.requestId,
          ok: false,
          code: 'not-found',
          message: 'The group is no longer present.',
        })
        return
      }
      try {
        const response: PanelResponse = {
          type: 'panel-group',
          editorId,
          requestId: message.requestId,
          documentRevision: documentRevision.value,
          groupId: group.id,
          entries: group.getEntries(),
        }
        if (payloadTooLarge(response)) {
          throw panelCommandError(
            'too-large',
            `The ${group.label} group is too large to show in the side panel.`,
          )
        }
        sendPanelResponse(response)
      } catch (error) {
        sendPanelResponse({
          type: 'panel-result',
          editorId,
          requestId: message.requestId,
          ok: false,
          code: 'internal',
          message: errorMessage(error),
        })
      }
      return
    }
    void dispatchPanelCommand(message.command)
      .then(() => {
        sendPanelResponse({
          type: 'panel-result',
          editorId,
          requestId: message.requestId,
          ok: true,
        })
      })
      .catch((error) => {
        sendPanelResponse({
          type: 'panel-result',
          editorId,
          requestId: message.requestId,
          ok: false,
          code: errorCode(error),
          message: errorMessage(error),
        })
      })
  }

  function revokeRelinkUrls(): void {
    for (const url of relinkUrls) URL.revokeObjectURL(url)
    relinkUrls = []
  }

  function previewUrls(): Map<string, string> {
    const urls = new Map(resources?.urls ?? [])
    if (resources) {
      for (const [originalUri, entry] of relinks) {
        const url = URL.createObjectURL(new Blob([entry.bytes]))
        urls.set(originalUri, url)
        relinkUrls.push(url)
      }
    }
    return urls
  }

  async function loadPreview(): Promise<void> {
    if (disposed || !sourceBytes || !resources) return
    revokeRelinkUrls()
    const probes = currentProbes()
    if (probes.some((probe) => !probe.ok && probe.kind === 'buffer')) {
      setPhase('error')
      return
    }
    try {
      await ensureViewport().load(sourceArrayBuffer(), previewUrls())
      setPhase('ready')
    } catch (error) {
      pushNotice({
        id: 'load-error',
        level: 'error',
        title: 'The preview could not be rendered',
        detail: errorMessage(error),
      })
      setPhase('error')
    }
  }

  function updateNotices(): void {
    clearNotice('missing-references')
    if (resources) {
      const missing = noticeForMissingReferences(currentProbes())
      if (missing) pushNotice(missing)
    }
    if (unsupported.length > 0) {
      pushNotice(noticeForUnsupportedExtensions(unsupported))
    } else {
      clearNotice('unsupported-extensions')
    }
  }

  function syncDirty(): void {
    const next =
      documentDirty(revisions) ||
      !relinkStatesEqual(relinkState(relinks), savedRelinks)
    if (next !== dirty) {
      dirty = next
      setDocumentDirty(dirty)
      if (!disposed) editor.setDirty(dirty)
    }
    if (dirty) saveQueue.markEdited()
    else saveQueue.reset()
  }

  async function serializeCurrent(): Promise<SaveContent> {
    if (!documentModel) throw new Error('The document is not available for serialization.')
    return serializeDocument(documentModel, {
      format,
      unresolved: currentProbes().filter((probe) => !probe.ok),
      unsupportedExtensions: unsupported,
      embedResources: documentEmbedded,
    })
  }

  function updateAoAvailability(): void {
    if (!documentModel) {
      setAoAvailability({ enabled: false, reason: 'The document structure is unavailable.' })
      return
    }
    if (!documentEditable.value) {
      setAoAvailability({ enabled: false, reason: 'The document is read-only.' })
      return
    }
    const missing = currentProbes().filter((probe) => !probe.ok)
    if (missing.length > 0) {
      setAoAvailability({
        enabled: false,
        reason: 'Resolve the missing external references before baking.',
      })
      return
    }
    if (!hasBakeableGeometry(documentModel)) {
      setAoAvailability({
        enabled: false,
        reason: 'The document has no triangle geometry to bake.',
      })
      return
    }
    const conflict = aoUvConflictReason(documentModel)
    if (conflict) {
      setAoAvailability({ enabled: false, reason: conflict })
      return
    }
    setAoAvailability({ enabled: true, reason: null })
  }

  function noticeForBakeFailure(error: unknown): void {
    const code = errorCode(error)
    pushNotice(noticeForAoBakeFailure(errorMessage(error), code))
    setAoError(errorMessage(error))
  }

  async function reloadBakedPreview(): Promise<void> {
    if (!documentModel) return
    try {
      const content = await serializeDocument(documentModel, {
        format: 'glb',
        unsupportedExtensions: unsupported,
      })
      if (!('bytes' in content)) return
      await ensureViewport().load(content.bytes, new Map())
      setPhase('ready')
      clearNotice('ao-preview-failed')
    } catch (error) {
      pushNotice(noticeForAoPreviewFailure(errorMessage(error)))
    }
  }

  async function bakeAmbientOcclusion(): Promise<void> {
    if (disposed || aoRunning || !documentModel) return
    if (saveInFlight || pending !== null) {
      pushNotice(noticeForAoBakeFailure('Wait for the current save or read to finish, then bake again.'))
      return
    }
    if (generatorApplying) {
      pushNotice(noticeForAoBakeFailure('Wait for the generator apply to finish, then bake again.'))
      return
    }
    if (!documentEditable.value) {
      pushNotice(noticeForAoBakeFailure('The document is read-only.'))
      return
    }
    const missing = currentProbes().filter((probe) => !probe.ok)
    if (missing.length > 0) {
      pushNotice(noticeForAoBakeFailure('Resolve the missing external references first.'))
      return
    }

    let plan: AoBakePlan
    try {
      plan = collectAoBakePlan(documentModel)
    } catch (error) {
      pushNotice(noticeForAoBakeFailure(errorMessage(error), errorCode(error)))
      setAoError(errorMessage(error))
      return
    }

    const quality = ao.value.quality
    const groundPlane = ao.value.groundPlane
    const settings: AoBakeSettings = {
      quality,
      texelsPerUnit: ao.value.texelsPerUnit,
      padding: ao.value.padding,
    }
    const model = documentModel
    const controller = new AbortController()
    aoAbort = controller
    aoRunning = true
    updateAo({ phase: 'baking', progress: 0, result: null, error: null })
    clearNotice('ao-bake-failed')
    clearNotice('ao-bake-cancelled')
    clearNotice('ao-bake-skipped')

    try {
      const result = await bakeAo(plan.inputs, {
        settings,
        occluders: groundPlane ? [plan.groundOccluder] : undefined,
        signal: controller.signal,
        onProgress: (progress) => {
          const next = Math.min(1, Math.max(0, progress.fraction))
          if (Math.abs(next - ao.value.progress) >= 0.01) updateAo({ progress: next })
        },
      })
      if (disposed || controller.signal.aborted) return

      const pixels = aoPixels(result.lightmap, result.width, result.height)
      const png = encodeGrayscalePng(pixels, result.width, result.height)
      const outcome = applyAoBakeResult(model, plan, result, png)

      markDocumentEdited(revisions)
      documentEmbedded = true
      const generators = collectGenerators(model)
      setGeneratorCatalog(generators)
      setExplorer(buildExplorerModel(model, currentProbes(), generators))
      bumpDocumentRevision()
      updateAo({
        phase: 'ready',
        progress: 1,
        result: {
          width: result.width,
          height: result.height,
          triangles: outcome.bakedTriangles,
          charts: outcome.atlas.chartCount,
          uvSet: outcome.uvSet,
          texelsPerUnit: outcome.atlas.texelsPerUnit,
          padding: outcome.atlas.padding,
          groundPlane,
          utilization: outcome.atlas.utilization,
          droppedTriangles: outcome.droppedTriangles,
          skippedPrimitives: plan.skipped.length,
          mean: result.stats.mean,
          min: result.stats.min,
          max: result.stats.max,
        },
        error: null,
      })
      if (stageView.value === 'uv') syncUvView(true)
      if (plan.skipped.length > 0) pushNotice(noticeForAoBakeSkipped(plan.skipped))
      updateAoAvailability()
      syncDirty()
      await reloadBakedPreview()
    } catch (error) {
      if (disposed) return
      if (isAbortError(error) || controller.signal.aborted) {
        resetAo()
        resetAoAvailabilityAfterBake()
        pushNotice(noticeForAoBakeCancelled())
      } else {
        noticeForBakeFailure(error)
      }
    } finally {
      aoRunning = false
      if (aoAbort === controller) aoAbort = null
    }
  }

  function resetAoAvailabilityAfterBake(): void {
    if (!documentModel) return
    updateAoAvailability()
  }

  async function reloadFromDisk(): Promise<void> {
    if (disposed) return
    setPhase('loading')
    aoAbort?.abort()
    aoAbort = null
    aoRunning = false
    resetAo()
    resetDocumentRevisions(revisions)
    documentEmbedded = false
    generatorApproved.clear()
    clearTenonSourceCache()
    invalidateGenerator()
    clearGeneratorPreview(true)
    setGeneratorState(null)
    setGeneratorCatalog([])
    const content = await editor.readFile(path, 'binary')
    sourceBytes = new Uint8Array(content.bytes)
    baselineContent = { bytes: copyArrayBuffer(content.bytes) }
    const { json } = readDocumentJson(sourceArrayBuffer())
    documentEmbedded = documentHasEmbeddedResources(json)
    const references = collectExternalReferences(json)

    revokeRelinkUrls()
    if (resources) revokeResourceUrls(resources.urls)
    resources = await prefetchReferences(
      { readFile: (target, encoding) => editor.readFile(target, encoding) },
      documentDir(),
      references,
    )
    console.debug('EXO_GLTF_PROBES', resources.probes)

    relinks = new Map()
    savedRelinks = new Map()
    const parsed = await parseDocument(sourceBytes, resources)
    documentModel = parsed.document
    unsupported = parsed.unsupportedExtensions
    setDocumentCapabilities(documentModel !== null && unsupported.length === 0, unsupported)
    updateAoAvailability()

    const generators = documentModel ? collectGenerators(documentModel) : []
    setGeneratorCatalog(generators)
    if (documentModel) {
      setRepair(buildRepairModel(documentModel, resources.probes, relinks))
      setExplorer(buildExplorerModel(documentModel, resources.probes, generators))
    } else {
      setRepair(null)
      setExplorer(null)
      pushNotice(noticeForStructureUnavailable(parsed.error))
    }
    bumpDocumentRevision()
    if (stageView.value === 'uv') syncUvView(true)

    clearNotices(
      (notice) =>
        notice.id.startsWith('relink-failed:') ||
        notice.id.startsWith('read-error:') ||
        notice.id.startsWith('generator-error:') ||
        notice.id === 'generator-applied' ||
        notice.id === 'generator-preview-failed' ||
        notice.id.startsWith('ao-bake') ||
        notice.id === 'ao-preview-failed' ||
        notice.id === 'save-failed' ||
        notice.id === 'serialization-failed' ||
        notice.id === 'external-change-dirty' ||
        notice.id === 'invalid-document' ||
        notice.id === 'load-error' ||
        notice.id === 'empty-document' ||
        notice.id === 'structure-unavailable',
    )
    updateNotices()
    syncDirty()
    await loadPreview()
  }

  function applyPlan(plan: { relinks: RelinkMap; document: Document; repair: ReturnType<typeof buildRepairModel> }): void {
    if (disposed || !resources) return
    invalidateGenerator()
    clearGeneratorPreview(true)
    generatorApproved.clear()
    setGeneratorState(null)
    resetAo()
    resetDocumentRevisions(revisions)
    documentModel = plan.document
    relinks = plan.relinks
    const generators = collectGenerators(plan.document)
    setGeneratorCatalog(generators)
    setRepair(plan.repair)
    setExplorer(buildExplorerModel(plan.document, currentProbes(), generators))
    bumpDocumentRevision()
    updateAoAvailability()
    if (stageView.value === 'uv') syncUvView(true)
    updateNotices()
    syncDirty()
    void loadPreview()
  }

  function editBlocksRelink(): boolean {
    if (!documentDirty(revisions)) return false
    pushNotice(noticeForUnsavedEditRelinkBlocked())
    return true
  }

  function planContext() {
    if (!sourceBytes || !resources) throw new Error('The document is not ready.')
    return { sourceBytes, prefetch: resources, relinks }
  }

  async function commitRelink(item: RepairItem, targetPath: string): Promise<void> {
    const plan = await planRelink({
      ...planContext(),
      item,
      documentDir: documentDir(),
      targetPath,
      readFile: (target, encoding) => editor.readFile(target, encoding),
    })
    applyPlan(plan)
  }

  function relinkFailure(item: RepairItem, error: unknown, selectedPath = ''): void {
    const code = errorCode(error)
    const readCodes = new Set(['not-found', 'too-large', 'permission-denied', 'not-a-file'])
    if (error instanceof RelinkError && readCodes.has(error.code)) {
      pushNotice(noticeForReadError(error.path ?? (selectedPath || item.path), error.code))
      return
    }
    const path = error instanceof RelinkError ? (error.path ?? selectedPath) : selectedPath
    pushNotice(noticeForRelinkFailure(item.originalUri, path, code, errorMessage(error)))
  }

  async function runRelink(item: RepairItem, targetPath: string): Promise<void> {
    if (disposed || pending !== null || !documentModel) {
      throw panelCommandError('busy', 'The document is not ready or another read is in flight.')
    }
    if (generatorApplying) {
      throw panelCommandError('busy', 'Wait for the generator apply to finish before changing references.')
    }
    if (editBlocksRelink()) {
      throw panelCommandError('busy', 'Save or reload before changing references.')
    }
    const running = (async () => {
      await commitRelink(item, targetPath)
    })()
    pending = running
    applying = running
    try {
      await running
    } catch (error) {
      relinkFailure(item, error, targetPath)
      throw error
    } finally {
      applying = null
      pending = null
    }
  }

  async function runRevert(item: RepairItem): Promise<void> {
    if (disposed || pending !== null || !documentModel) {
      throw panelCommandError('busy', 'The document is not ready or another read is in flight.')
    }
    if (generatorApplying) {
      throw panelCommandError('busy', 'Wait for the generator apply to finish before changing references.')
    }
    if (editBlocksRelink()) {
      throw panelCommandError('busy', 'Save or reload before changing references.')
    }
    const running = (async () => {
      const plan = await planRevert({
        ...planContext(),
        originalUri: item.originalUri,
      })
      applyPlan(plan)
    })()
    pending = running
    applying = running
    try {
      await running
    } catch (error) {
      relinkFailure(item, error)
      throw error
    } finally {
      applying = null
      pending = null
    }
  }

  let generatorCommandActions: GeneratorActions | null = null

  setStageActions({
    openGenerator(nodeIndex) {
      const instance = generatorCatalog.value.find((entry) => entry.nodeIndex === nodeIndex)
      if (!instance) return
      generatorCommandActions?.open(instance)
      void editor.requestPanel('structure', 'show').catch(() => undefined)
    },
    runNoticeAction(id) {
      if (id !== 'reload') return
      void reloadFromDisk().catch(reportReadError)
    },
    setView(view) {
      setView(view)
    },
  })
  generatorCommandActions = generatorActions()

  let stopPanelEffect: () => void = () => undefined
  let stopPanelRequests: () => void = () => undefined
  if (editor.capabilities.localEvents) {
    stopPanelRequests = editor.onLocalEvent(PANEL_REQUEST_TOPIC, (event) => {
      handlePanelRequest(event.payload)
    })
    stopPanelEffect = effect(() => {
      publishSnapshot(buildPanelSnapshot())
    })
    void editor.subscribeLocal(PANEL_REQUEST_TOPIC).catch((error) => {
      pushNotice({
        id: 'panel-unavailable',
        level: 'warning',
        title: 'The shell side panel is unavailable',
        detail: errorMessage(error),
      })
    })
  } else {
    pushNotice({
      id: 'panel-unavailable',
      level: 'warning',
      title: 'The shell side panel is unavailable',
      detail: 'This shell version does not expose plugin-local events.',
    })
  }

  editor.onSaveRequest(async () => {
    if (!baselineContent) throw new Error('No content has been read yet.')
    if (applying) await applying
    saveInFlight = true
    try {
      // Capture the edit state before serialization starts; if another edit
      // commits while the save is in flight, the tab must stay dirty.
      const requestRelinks = relinkState(relinks)
      const requestDocumentRevision = captureDocumentRevision(revisions)
      const started = performance.now()
      const content = await saveQueue.save(dirty, () => baselineContent!)
      console.debug('EXO_GLTF_SAVE_MS', Math.round(performance.now() - started))
      // The SDK transfers the buffer; keep an independent copy as the baseline.
      lastSaveContent = copySaveContent(content)
      lastSaveRelinks = requestRelinks
      lastSaveDocumentRevision = requestDocumentRevision
      return content
    } catch (error) {
      pushNotice(noticeForSerializationFailure(errorMessage(error)))
      throw error
    } finally {
      saveInFlight = false
    }
  })

  editor.onSaveResult((result) => {
    if (result.ok) {
      if (lastSaveContent) {
        baselineContent = lastSaveContent
        const saved = saveContentBytes(lastSaveContent)
        const copy = new Uint8Array(saved.byteLength)
        copy.set(saved)
        sourceBytes = copy
      }
      if (lastSaveRelinks) savedRelinks = lastSaveRelinks
      if (lastSaveDocumentRevision !== null) confirmDocumentSave(revisions, lastSaveDocumentRevision)
      lastSaveContent = null
      lastSaveRelinks = null
      lastSaveDocumentRevision = null
      clearNotice('save-failed')
      clearNotice('serialization-failed')
      clearNotice('external-change-dirty')
      clearNotice('generator-applied')
      syncDirty()
      return
    }
    lastSaveContent = null
    lastSaveRelinks = null
    lastSaveDocumentRevision = null
    pushNotice({
      id: 'save-failed',
      level: 'error',
      code: result.code,
      title: 'Saving the file failed',
      detail:
        result.message ??
        `The shell reported ${result.code}. Your repairs are kept and the tab stays dirty.`,
    })
  })

  editor.onFileChanged((change) => {
    if (disposed) return
    if (change.kind === 'renamed') {
      path = change.path
      format = formatForFileName(change.path)
      setDocumentPath(path)
    }
    if (change.kind === 'deleted') {
      invalidateGenerator()
      clearGeneratorPreview(true)
      setGeneratorState(null)
      setGeneratorCatalog([])
      pushNotice(noticeForDeletion(path))
      if (!dirty) setPhase('error')
      return
    }
    if (dirty) {
      pushNotice(noticeForExternalChangeWhileDirty())
      return
    }
    void reloadFromDisk().catch(reportReadError)
  })

  editor.onError((error) => {
    pushNotice({
      id: `shell-error:${error.code}`,
      level: 'error',
      code: error.code,
      title: 'The shell reported an error',
      detail: error.message ?? error.code,
    })
  })

  editor.onDispose(() => {
    disposed = true
    stopPanelEffect()
    stopPanelRequests()
    setStageActions(null)
    aoAbort?.abort()
    aoAbort = null
    aoRunning = false
    disposeAoStudio()
    resetAo()
    setAoAvailability({ enabled: false, reason: 'The editor has been closed.' })
    invalidateGenerator()
    clearGeneratorPreview(false)
    setGeneratorState(null)
    setGeneratorCatalog([])
    clearTenonSourceCache()
    saveQueue.dispose()
    viewport?.dispose()
    viewport = null
    uvView?.dispose()
    uvView = null
    uvDocument = null
    uvRevision = -1
    revokeRelinkUrls()
    if (resources) {
      revokeResourceUrls(resources.urls)
      resources = null
    }
    documentModel = null
    sourceBytes = null
    baselineContent = null
    relinks = new Map()
    setRepair(null)
    setExplorer(null)
    bumpDocumentRevision()
  })

  // Theme changes are optional; older shells simply never emit them.
  editor.subscribe('theme/changed').catch(() => undefined)
  editor.onEvent('theme/changed', (event) => {
    applyTheme(event.payload.theme)
    viewport?.setTheme(event.payload.theme)
    uvView?.setTheme(event.payload.theme)
  })

  try {
    await reloadFromDisk()
  } catch (error) {
    reportReadError(error)
  }
}

main().catch((error: unknown) => {
  // Boot failure: no app UI exists yet, so surface actionable text.
  document.body.textContent =
    error instanceof Error ? `glTF Viewer failed to start: ${error.message}` : String(error)
})
