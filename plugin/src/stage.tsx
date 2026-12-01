/** Preact root for the visible editor frame: viewport, notices and hints. */

import { signal } from '@preact/signals'
import { render } from 'preact'
import { generator, generatorCatalog } from './generator-ui'
import { appendNotice, removeNotice, type Notice } from './notices'

export type UiPhase = 'loading' | 'ready' | 'error'

export interface UiState {
  phase: UiPhase
  notices: Notice[]
}

export const ui = signal<UiState>({ phase: 'loading', notices: [] })

/** Set by the stage ref; the editor creates the viewport inside it. */
export const viewportHost = signal<HTMLElement | null>(null)

/** False when the document declares an extension that cannot be round-tripped. */
export const documentEditable = signal(true)

/** Declared extensions the plugin cannot serialize, for the read-only notice. */
export const unsupportedExtensions = signal<readonly string[]>([])

export function setDocumentCapabilities(
  editable: boolean,
  unsupported: readonly string[],
): void {
  documentEditable.value = editable
  unsupportedExtensions.value = unsupported
}

export interface StageActions {
  openGenerator(nodeIndex: number): void
  runNoticeAction(id: 'reload'): void
}

export const stageActions: { current: StageActions | null } = { current: null }

export function setStageActions(actions: StageActions | null): void {
  stageActions.current = actions
}

export function setPhase(phase: UiPhase): void {
  ui.value = { ...ui.value, phase }
}

export function pushNotice(notice: Notice): void {
  ui.value = { ...ui.value, notices: appendNotice(ui.value.notices, notice) }
}

export function clearNotice(id: string): void {
  ui.value = { ...ui.value, notices: removeNotice(ui.value.notices, id) }
}

export function clearNotices(predicate: (notice: Notice) => boolean): void {
  ui.value = { ...ui.value, notices: ui.value.notices.filter((notice) => !predicate(notice)) }
}

export function mountStage(root: HTMLElement): void {
  render(<Stage />, root)
}

function Stage() {
  const state = ui.value
  const generators = generatorCatalog.value
  const generatorState = generator.value
  return (
    <div class="app" data-phase={state.phase}>
      <div class="main">
        <div class="stage-wrap">
          <div
            class="stage"
            ref={(element) => {
              viewportHost.value = element as HTMLElement | null
            }}
          />
          {generators.length > 0 && generatorState === null ? (
            <button
              type="button"
              class="generator-pill"
              onClick={() => {
                const first = generators[0]
                if (first) stageActions.current?.openGenerator(first.nodeIndex)
              }}
            >
              <span class="generator-pill-dot" aria-hidden="true" />
              Parametric asset
              {generators.length > 1 ? ` · ${generators.length}` : ''}
            </button>
          ) : null}
          <div class="notices" role="status">
            {state.notices.map((notice) => (
              <article key={notice.id} class={`notice notice-${notice.level}`}>
                <strong>{notice.title}</strong>
                {notice.detail ? <p>{notice.detail}</p> : null}
                {notice.action ? (
                  <button
                    type="button"
                    class="notice-action"
                    data-notice-action={notice.action.id}
                    onClick={() => stageActions.current?.runNoticeAction(notice.action!.id)}
                  >
                    {notice.action.label}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </div>
      </div>
      <footer class="hint">Drag to orbit · Scroll to zoom · Right-drag to pan</footer>
    </div>
  )
}
