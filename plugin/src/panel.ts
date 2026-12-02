/** Boots the shell-owned side panel and bridges it to the active glTF editor. */

import { connectBrowserPlugin } from '@exo/plugin-sdk/browser'
import { followTheme } from '@exo/plugin-sdk/theme'
import { ao, setAoAvailability, updateAo } from './ao-ui'
import { mountPanel } from './panel-app'
import {
  setGeneratorActions,
  setGeneratorCatalog,
  setGeneratorState,
  type GeneratorActions,
} from './generator-ui'
import {
  applyGroupEntries,
  applySnapshot,
  failGroupEntries,
  panel,
  panelAvailable,
  panelError,
  resetPanelState,
  setManualEntry,
  setPanelActions,
  setPendingUri,
  type PanelActions,
} from './panel-state'
import {
  generatorStateFromPanel,
  isPanelResponse,
  PANEL_REQUEST_TOPIC,
  PANEL_STATE_TOPIC,
  type PanelCommand,
  type PanelRequest,
  type PanelResponse,
  type PanelSnapshot,
} from './panel-protocol'
import type { ExplorerCollectionId } from './explorer-model'
import type { ViewClient } from '@exo/plugin-sdk'
import './styles.css'

function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : 'internal'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function directoryOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index <= 0 ? '/' : path.slice(0, index)
}

interface PendingRequest {
  kind: 'command' | 'group'
  groupId?: ExplorerCollectionId
  uri?: string
  timer: ReturnType<typeof setTimeout>
}

interface PanelBridge {
  dispose(): void
}

async function createBridge(view: ViewClient): Promise<PanelBridge> {
  let activeEditorId = view.activeEditor?.instanceId ?? null
  let disposed = false
  let sequence = 0
  let helloTimer: ReturnType<typeof setTimeout> | null = null
  let helloAttempts = 0
  const pending = new Map<string, PendingRequest>()

  const publish = (message: PanelRequest): Promise<void> =>
    view.publishLocal(PANEL_REQUEST_TOPIC, message).then(() => undefined)

  function nextRequestId(): string {
    sequence += 1
    return `panel-${sequence}`
  }

  function clearTimer(request: PendingRequest): void {
    clearTimeout(request.timer)
  }

  function finish(requestId: string): PendingRequest | null {
    const request = pending.get(requestId)
    if (!request) return null
    pending.delete(requestId)
    clearTimer(request)
    return request
  }

  function sendCommand(command: PanelCommand, uri?: string): Promise<void> {
    if (!activeEditorId || disposed) return Promise.resolve()
    const requestId = nextRequestId()
    const timer = setTimeout(() => {
      const request = finish(requestId)
      if (request?.uri) setPendingUri(null)
      panelError.value = 'The glTF editor did not answer in time.'
    }, 15_000)
    pending.set(requestId, {
      kind: 'command',
      timer,
      ...(uri === undefined ? {} : { uri }),
    })
    if (uri !== undefined) setPendingUri(uri)
    return publish({
      type: 'panel-command',
      editorId: activeEditorId,
      requestId,
      command,
    }).catch((error) => {
      const request = finish(requestId)
      if (request?.uri) setPendingUri(null)
      panelError.value = `The command could not be delivered: ${errorMessage(error)}`
    })
  }

  function requestGroup(groupId: ExplorerCollectionId): void {
    const snapshot = panel.value
    if (!activeEditorId || !snapshot || disposed) {
      failGroupEntries(groupId, 'The document is not ready.')
      return
    }
    const requestId = nextRequestId()
    const timer = setTimeout(() => {
      finish(requestId)
      failGroupEntries(groupId, 'The document structure did not load in time.')
    }, 10_000)
    pending.set(requestId, { kind: 'group', groupId, timer })
    void publish({
      type: 'panel-group-request',
      editorId: activeEditorId,
      requestId,
      groupId,
      documentRevision: snapshot.documentRevision,
    }).catch((error) => {
      finish(requestId)
      failGroupEntries(groupId, `The group could not be requested: ${errorMessage(error)}`)
    })
  }

  async function relink(item: { originalUri: string; path: string }): Promise<void> {
    if (!view.capabilities.filePicker) {
      setManualEntry(item.originalUri)
      return
    }
    setPendingUri(item.originalUri)
    const base = item.path.startsWith('/') ? item.path : (panel.value?.path ?? item.path)
    try {
      const paths = await view.requestFiles({
        multiple: false,
        directory: directoryOf(base),
      })
      if (paths.length === 0) {
        setPendingUri(null)
        return
      }
      setManualEntry(null)
      await sendCommand(
        { kind: 'relink', originalUri: item.originalUri, targetPath: paths[0] },
        item.originalUri,
      )
    } catch (error) {
      setPendingUri(null)
      if (errorCode(error) === 'unsupported-message') {
        setManualEntry(item.originalUri)
        return
      }
      panelError.value = `The replacement could not be selected: ${errorMessage(error)}`
    }
  }

  const actions: PanelActions = {
    select(entry) {
      if (!activeEditorId) return
      void publish({ type: 'panel-select', editorId: activeEditorId, entry }).catch((error) => {
        panelError.value = `Selection could not be sent: ${errorMessage(error)}`
      })
    },
    openGenerator(nodeIndex) {
      void sendCommand({ kind: 'open-generator', nodeIndex })
    },
    closeGenerator() {
      void sendCommand({ kind: 'close-generator' })
    },
    setGeneratorValue(key, value) {
      void sendCommand({ kind: 'generator-value', key, value })
    },
    applyGeneratorPreset(name) {
      void sendCommand({ kind: 'generator-preset', name })
    },
    resetGenerator() {
      void sendCommand({ kind: 'generator-reset' })
    },
    discardGenerator() {
      void sendCommand({ kind: 'generator-discard' })
    },
    previewGenerator() {
      void sendCommand({ kind: 'generator-preview' })
    },
    applyGenerator() {
      void sendCommand({ kind: 'generator-apply' })
    },
    setGeneratorLive(live) {
      void sendCommand({ kind: 'generator-live', live })
    },
    approveGeneratorConsent() {
      void sendCommand({ kind: 'generator-approve-consent' })
    },
    cancelGeneratorConsent() {
      void sendCommand({ kind: 'generator-cancel-consent' })
    },
    retryGenerator() {
      void sendCommand({ kind: 'generator-retry' })
    },
    relink,
    revert(item) {
      void sendCommand(
        { kind: 'revert', originalUri: item.originalUri },
        item.originalUri,
      )
    },
    applyManual(item, path) {
      const targetPath = path.trim()
      if (targetPath.length === 0) return
      setManualEntry(null)
      void sendCommand(
        { kind: 'relink', originalUri: item.originalUri, targetPath },
        item.originalUri,
      )
    },
    setAoQuality(quality) {
      updateAo({ quality })
      void sendCommand({ kind: 'set-ao-quality', quality })
    },
    setAoTexelsPerUnit(texelsPerUnit) {
      updateAo({ texelsPerUnit })
      void sendCommand({ kind: 'set-ao-texels-per-unit', texelsPerUnit })
    },
    setAoPadding(padding) {
      updateAo({ padding })
      void sendCommand({ kind: 'set-ao-padding', padding })
    },
    setAoGroundPlane(groundPlane) {
      updateAo({ groundPlane })
      void sendCommand({ kind: 'set-ao-ground-plane', groundPlane })
    },
    showAtlas() {
      void sendCommand({ kind: 'show-atlas' })
    },
    bakeAo() {
      void sendCommand({ kind: 'bake-ao' })
    },
    cancelAo() {
      void sendCommand({ kind: 'cancel-ao' })
    },
    requestGroup,
  }

  const generatorActions: GeneratorActions = {
    open(instance) {
      void sendCommand({ kind: 'open-generator', nodeIndex: instance.nodeIndex })
    },
    close() {
      void sendCommand({ kind: 'close-generator' })
    },
    setValue(key, value) {
      void sendCommand({ kind: 'generator-value', key, value })
    },
    applyPreset(name) {
      void sendCommand({ kind: 'generator-preset', name })
    },
    reset() {
      void sendCommand({ kind: 'generator-reset' })
    },
    discard() {
      void sendCommand({ kind: 'generator-discard' })
    },
    preview() {
      void sendCommand({ kind: 'generator-preview' })
    },
    apply() {
      void sendCommand({ kind: 'generator-apply' })
    },
    setLive(live) {
      void sendCommand({ kind: 'generator-live', live })
    },
    approveConsent() {
      void sendCommand({ kind: 'generator-approve-consent' })
    },
    cancelConsent() {
      void sendCommand({ kind: 'generator-cancel-consent' })
    },
    retry() {
      void sendCommand({ kind: 'generator-retry' })
    },
  }

  function applyIncomingSnapshot(snapshot: PanelSnapshot): void {
    applySnapshot(snapshot)
    ao.value = snapshot.ao.state
    setAoAvailability(snapshot.ao.availability)
    setGeneratorCatalog(snapshot.generators)
    setGeneratorState(generatorStateFromPanel(snapshot.generator, snapshot.generators))
  }

  function clearHelloTimer(): void {
    if (helloTimer !== null) {
      clearTimeout(helloTimer)
      helloTimer = null
    }
  }

  function sendHello(): void {
    if (!activeEditorId || disposed) return
    void publish({ type: 'panel-hello', editorId: activeEditorId }).catch((error) => {
      panelError.value = `The editor could not be reached: ${errorMessage(error)}`
    })
  }

  function scheduleHello(): void {
    clearHelloTimer()
    helloAttempts = 0
    const attempt = (): void => {
      if (disposed || !activeEditorId) return
      if (panel.value?.editorId === activeEditorId) return
      sendHello()
      helloAttempts += 1
      if (helloAttempts < 6) {
        helloTimer = setTimeout(attempt, 1_000)
      }
    }
    attempt()
  }

  function setActiveEditor(instanceId: string | null): void {
    if (instanceId === activeEditorId) return
    activeEditorId = instanceId
    resetPanelState()
    panelAvailable.value = instanceId !== null
    if (instanceId !== null) {
      scheduleHello()
    } else {
      clearHelloTimer()
    }
  }

  function handleResponse(message: PanelResponse): void {
    if (!activeEditorId || message.editorId !== activeEditorId) return
    if (message.type === 'panel-snapshot') {
      clearHelloTimer()
      applyIncomingSnapshot(message.snapshot)
      return
    }
    if (message.type === 'panel-group') {
      const request = finish(message.requestId)
      if (!request || request.kind !== 'group' || request.groupId !== message.groupId) return
      const snapshot = panel.value
      if (!snapshot || snapshot.documentRevision !== message.documentRevision) {
        // The panel already cleared expansion/caches for the new document.
        return
      }
      applyGroupEntries(message.groupId, message.entries)
      return
    }
    const request = finish(message.requestId)
    if (!request) return
    if (request.uri) setPendingUri(null)
    if (!message.ok) {
      const text =
        message.message ??
        `The glTF editor rejected the command (${message.code ?? 'internal'}).`
      if (request.kind === 'group' && request.groupId) {
        failGroupEntries(request.groupId, text)
      } else {
        panelError.value = text
      }
    }
  }

  setPanelActions(actions)
  setGeneratorActions(generatorActions)
  panelAvailable.value = activeEditorId !== null

  const stopLocal = view.onLocalEvent(PANEL_STATE_TOPIC, (event) => {
    if (!activeEditorId || event.from !== activeEditorId) return
    if (!isPanelResponse(event.payload)) return
    handleResponse(event.payload)
  })

  let stopTheme: (() => void) | null = null
  const themeReady = followTheme(view)
    .then((stop) => {
      if (disposed) stop()
      else stopTheme = stop
    })
    .catch((error) => {
      panelError.value = `The shell theme could not be followed: ${errorMessage(error)}`
    })

  const stopActive = view.onEvent('editor/active', (event) => {
    setActiveEditor(event.payload.active ? event.payload.instanceId : null)
  })

  await view.subscribeLocal(PANEL_STATE_TOPIC)
  await view.subscribe('editor/active')
  void themeReady
  scheduleHello()

  function dispose(): void {
    if (disposed) return
    disposed = true
    clearHelloTimer()
    for (const request of pending.values()) clearTimer(request)
    pending.clear()
    stopLocal()
    stopActive()
    stopTheme?.()
    setPanelActions(null)
    setGeneratorActions(null)
    resetPanelState()
  }

  return { dispose }
}

async function main(): Promise<void> {
  const connection = await connectBrowserPlugin()
  if (connection.mode !== 'view') {
    throw new Error('The panel entry must be mounted in view mode.')
  }
  const view = connection.view
  if (view.view.kind !== 'panel') {
    throw new Error('The panel entry must be mounted as a panel.')
  }
  const root = document.getElementById('panel')
  if (!root) throw new Error('Missing #panel root element.')
  mountPanel(root)
  const bridge = await createBridge(view)
  view.onDispose(() => bridge.dispose())
  view.onError((error) => {
    panelError.value = `The shell reported an error: ${error.message ?? error.code}`
  })
}

void main().catch((error: unknown) => {
  document.body.textContent =
    error instanceof Error ? `glTF side panel failed to start: ${error.message}` : String(error)
})
