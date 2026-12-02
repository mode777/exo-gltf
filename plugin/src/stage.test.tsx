// @vitest-environment jsdom
import { render } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearGeneratorState, setGeneratorActions, setGeneratorCatalog } from './generator-ui'
import { mountStage, pushNotice, setStageActions, setStageView, ui } from './stage'
import type { GeneratorInstanceView } from './generators'

let root: HTMLElement | null = null

function mount(): void {
  document.body.innerHTML = '<div id="app"></div>'
  root = document.getElementById('app')
  mountStage(root!)
}

afterEach(() => {
  if (root) render(null, root)
  root = null
  ui.value = { phase: 'loading', notices: [] }
  setStageView('3d')
  setStageActions(null)
  setGeneratorCatalog([])
  clearGeneratorState()
  setGeneratorActions(null)
  document.body.innerHTML = ''
})

describe('editor stage', () => {
  it('renders a notice action and invokes it', async () => {
    const runNoticeAction = vi.fn()
    setStageActions({ openGenerator: vi.fn(), runNoticeAction, setView: vi.fn() })
    pushNotice({
      id: 'external-change-dirty',
      level: 'warning',
      title: 'The file changed on disk',
      action: { id: 'reload', label: 'Reload from disk (discard edits)' },
    })
    mount()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const action = root!.querySelector('[data-notice-action="reload"]') as HTMLButtonElement
    expect(action).not.toBeNull()
    action.click()
    expect(runNoticeAction).toHaveBeenCalledWith('reload')
  })

  it('offers a stage pill that opens the generator panel', () => {
    const openGenerator = vi.fn()
    setStageActions({ openGenerator, runNoticeAction: vi.fn(), setView: vi.fn() })
    const instance: GeneratorInstanceView = {
      nodeIndex: 3,
      nodeName: 'Wrapper',
      title: 'Generator',
      payload: null,
      status: 'invalid',
      issues: [],
      parameterCount: 0,
      sourceKind: 'none',
      runtime: 'unknown',
    }
    setGeneratorCatalog([instance])
    mount()

    const pill = root!.querySelector('.generator-pill') as HTMLButtonElement
    expect(pill).not.toBeNull()
    pill.click()
    expect(openGenerator).toHaveBeenCalledWith(3)
  })

  it('switches between the 3D and UV views', async () => {
    const setView = vi.fn()
    setStageActions({ openGenerator: vi.fn(), runNoticeAction: vi.fn(), setView })
    mount()

    const three = root!.querySelector('[data-view="3d"]') as HTMLButtonElement
    const uv = root!.querySelector('[data-view="uv"]') as HTMLButtonElement
    expect(three.getAttribute('aria-pressed')).toBe('true')
    expect(uv.getAttribute('aria-pressed')).toBe('false')

    uv.click()
    expect(setView).toHaveBeenCalledWith('uv')

    setStageView('uv')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(root!.querySelector('.uv-view')?.hasAttribute('hidden')).toBe(false)
    expect(root!.querySelector('.hint')?.textContent).toContain('Wheel to zoom')
  })
})
