/**
 * Document edit revision tracker. A save captures the revision at request
 * time and confirms only that revision, so an edit (AO bake or generator
 * apply) that lands while the save is in flight keeps the tab dirty.
 */

export interface DocumentRevisions {
  current: number
  saved: number
}

export function createDocumentRevisions(): DocumentRevisions {
  return { current: 0, saved: 0 }
}

export function markDocumentEdited(revisions: DocumentRevisions): void {
  revisions.current += 1
}

export function documentDirty(revisions: DocumentRevisions): boolean {
  return revisions.current !== revisions.saved
}

export function captureDocumentRevision(revisions: DocumentRevisions): number {
  return revisions.current
}

export function confirmDocumentSave(revisions: DocumentRevisions, requested: number): void {
  revisions.saved = requested
}

export function resetDocumentRevisions(revisions: DocumentRevisions): void {
  revisions.current = 0
  revisions.saved = 0
}
