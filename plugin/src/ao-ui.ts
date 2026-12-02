/** Signals and installed callbacks for the ambient-occlusion sidebar section. */

import { signal } from '@preact/signals'

export type AoQuality = 'draft' | 'preview' | 'final'
export type AoPhase = 'idle' | 'baking' | 'ready' | 'error'

/** Default density for the density-based atlas (texels per world unit). */
export const AO_TEXELS_PER_UNIT_DEFAULT = 16
export const AO_TEXELS_PER_UNIT_MIN = 0.1
export const AO_TEXELS_PER_UNIT_MAX = 512

/** Rounds and bounds a user-supplied density; null means the value is invalid. */
export function normalizeAoTexelsPerUnit(value: number): number | null {
  if (!Number.isFinite(value)) return null
  if (value < AO_TEXELS_PER_UNIT_MIN || value > AO_TEXELS_PER_UNIT_MAX) return null
  return Math.round(value * 1000) / 1000
}

/** Compact display form for the effective density after the studio cap. */
export function formatAoTexelsPerUnit(value: number): string {
  return String(Number(value.toFixed(2)))
}

export interface AoResultSummary {
  width: number
  height: number
  triangles: number
  charts: number
  uvSet: number
  /** Effective density after the studio's max-size cap, in texels per unit. */
  texelsPerUnit: number
  droppedTriangles: number
  skippedPrimitives: number
  mean: number
  min: number
  max: number
}

export interface AoUiState {
  phase: AoPhase
  quality: AoQuality
  /** Requested atlas density in texels per world unit. */
  texelsPerUnit: number
  progress: number
  result: AoResultSummary | null
  error: string | null
}

export interface AoAvailability {
  enabled: boolean
  reason: string | null
}

export const ao = signal<AoUiState>({
  phase: 'idle',
  quality: 'preview',
  texelsPerUnit: AO_TEXELS_PER_UNIT_DEFAULT,
  progress: 0,
  result: null,
  error: null,
})

export const aoAvailability = signal<AoAvailability>({
  enabled: false,
  reason: 'The opened document is not ready.',
})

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
    texelsPerUnit: ao.value.texelsPerUnit,
    progress: 0,
    result: null,
    error: null,
  }
}

export function setAoError(error: string): void {
  updateAo({ phase: 'error', progress: 0, error })
}
