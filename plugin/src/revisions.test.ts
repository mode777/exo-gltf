import { describe, expect, it } from 'vitest'
import {
  bakeDirty,
  captureBakeRevision,
  confirmBakeSave,
  createBakeRevisions,
  markBaked,
  resetBakeRevisions,
} from './revisions'

describe('bake revisions', () => {
  it('is clean until a bake completes', () => {
    const revisions = createBakeRevisions()
    expect(bakeDirty(revisions)).toBe(false)
    markBaked(revisions)
    expect(bakeDirty(revisions)).toBe(true)
  })

  it('confirms only the revision captured at save time', () => {
    const revisions = createBakeRevisions()
    markBaked(revisions)
    const requested = captureBakeRevision(revisions)
    markBaked(revisions)

    confirmBakeSave(revisions, requested)
    expect(bakeDirty(revisions)).toBe(true)

    const next = captureBakeRevision(revisions)
    confirmBakeSave(revisions, next)
    expect(bakeDirty(revisions)).toBe(false)
  })

  it('resets to clean when a new document is loaded', () => {
    const revisions = createBakeRevisions()
    markBaked(revisions)
    resetBakeRevisions(revisions)
    expect(bakeDirty(revisions)).toBe(false)
  })
})
