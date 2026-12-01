// @vitest-environment jsdom
import { render } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearGeneratorState, setGeneratorActions, setGeneratorCatalog } from './generator-ui'
import { mountStage, pushNotice, setStageActions, ui } from './stage'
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
  setStageActions(null)
  setGeneratorCatalog([])
  clearGeneratorState()
  setGeneratorActions(null)
  document.body.innerHTML = ''
})

describe('editor stage', () => {
  it('renders a notice action and invokes it', async () => {
    const runNoticeAction = vi.fn()
    setStageActions({ openGenerator: vi.fn(), runNoticeAction })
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
    setStageActions({ openGenerator, runNoticeAction: vi.fn() })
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
})
