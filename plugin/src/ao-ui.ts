/** Signals and installed callbacks for the ambient-occlusion sidebar section. */

import { signal } from '@preact/signals'

export type AoQuality = 'draft' | 'preview' | 'final'
export type AoPhase = 'idle' | 'baking' | 'ready' | 'error'

export interface AoResultSummary {
  width: number
  height: number
  triangles: number
  charts: number
  uvSet: number
  droppedTriangles: number
  skippedPrimitives: number
  mean: number
  min: number
  max: number
}

export interface AoUiState {
  phase: AoPhase
  quality: AoQuality
  progress: number
  result: AoResultSummary | null
  error: string | null
}

export interface AoAvailability {
  enabled: boolean
  reason: string | null
}

export interface AoActions {
  bake(): void
  cancel(): void
  setQuality(quality: AoQuality): void
}

export const ao = signal<AoUiState>({
  phase: 'idle',
  quality: 'preview',
  progress: 0,
  result: null,
  error: null,
})

export const aoAvailability = signal<AoAvailability>({
  enabled: false,
  reason: 'The opened document is not ready.',
})

export const aoActions: { current: AoActions | null } = { current: null }

export function setAoActions(actions: AoActions | null): void {
  aoActions.current = actions
}

export function setAoAvailability(availability: AoAvailability): void {
  aoAvailability.value = availability
}

export function updateAo(patch: Partial<AoUiState>): void {
  ao.value = { ...ao.value, ...patch }
}

export function resetAo(): void {
  ao.value = {
    phase: 'idle',
    quality: ao.value.quality,
    progress: 0,
    result: null,
    error: null,
  }
}

export function setAoError(error: string): void {
  updateAo({ phase: 'error', progress: 0, error })
}
