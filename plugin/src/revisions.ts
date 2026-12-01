/**
 * Bake revision tracker. A save captures the revision at request time and
 * confirms only that revision, so a bake that lands while the save is in
 * flight keeps the tab dirty.
 */

export interface BakeRevisions {
  current: number
  saved: number
}

export function createBakeRevisions(): BakeRevisions {
  return { current: 0, saved: 0 }
}

export function markBaked(revisions: BakeRevisions): void {
  revisions.current += 1
}

export function bakeDirty(revisions: BakeRevisions): boolean {
  return revisions.current !== revisions.saved
}

export function captureBakeRevision(revisions: BakeRevisions): number {
  return revisions.current
}

export function confirmBakeSave(revisions: BakeRevisions, requested: number): void {
  revisions.saved = requested
}

export function resetBakeRevisions(revisions: BakeRevisions): void {
  revisions.current = 0
  revisions.saved = 0
}
