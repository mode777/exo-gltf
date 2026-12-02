import { describe, expect, it } from 'vitest'
import {
  captureDocumentRevision,
  confirmDocumentSave,
  createDocumentRevisions,
  documentDirty,
  markDocumentEdited,
  resetDocumentRevisions,
} from './revisions'

describe('document revisions', () => {
  it('is clean until an edit completes', () => {
    const revisions = createDocumentRevisions()
    expect(documentDirty(revisions)).toBe(false)
    markDocumentEdited(revisions)
    expect(documentDirty(revisions)).toBe(true)
  })

  it('confirms only the revision captured at save time', () => {
    const revisions = createDocumentRevisions()
    markDocumentEdited(revisions)
    const requested = captureDocumentRevision(revisions)
    markDocumentEdited(revisions)

    confirmDocumentSave(revisions, requested)
    expect(documentDirty(revisions)).toBe(true)

    const next = captureDocumentRevision(revisions)
    confirmDocumentSave(revisions, next)
    expect(documentDirty(revisions)).toBe(false)
  })

  it('resets to clean when a new document is loaded', () => {
    const revisions = createDocumentRevisions()
    markDocumentEdited(revisions)
    resetDocumentRevisions(revisions)
    expect(documentDirty(revisions)).toBe(false)
  })
})
