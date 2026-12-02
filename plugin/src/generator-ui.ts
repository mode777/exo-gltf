/** UI state shared by the editor orchestration and the generator panel. */

import { signal } from '@preact/signals'
import type { GeneratorInstanceView } from './generators'
import { draftFromPayload, type TenonScalar } from './tenon'

export type GeneratorPhase = 'idle' | 'consent' | 'fetching' | 'running' | 'applying' | 'ready' | 'error'

export interface GeneratorError {
  code: string
  title: string
  detail?: string
}

export interface GeneratorConsent {
  kind: 'inline' | 'url'
  origin: string
  expectedSha256: string
  runtime: string
  licenseName?: string
  provenanceTitle?: string
  provenanceUrl?: string
  sourceSize?: number
}

export interface GeneratorUiState {
  instance: GeneratorInstanceView
  draft: Record<string, TenonScalar>
  phase: GeneratorPhase
  error: GeneratorError | null
  live: boolean
  /** Values of the last successful preview, if any. */
  previewValues: Record<string, TenonScalar> | null
  /** True once these values and the generated mesh were written to the document. */
  applied: boolean
  consent: GeneratorConsent | null
  /** Loaded source text, capped for display; null until a source is read. */
  sourceText: string | null
  sourceTruncated: boolean
}

export interface GeneratorActions {
  open(instance: GeneratorInstanceView): void
  close(): void
  setValue(key: string, value: TenonScalar): void
  applyPreset(name: string): void
  reset(): void
  discard(): void
  preview(): void
  apply(): void
  setLive(live: boolean): void
  approveConsent(): void
  cancelConsent(): void
  retry(): void
}

export const generatorCatalog = signal<readonly GeneratorInstanceView[]>([])

/** Null when the generator view is closed. */
export const generator = signal<GeneratorUiState | null>(null)

export const generatorActions: { current: GeneratorActions | null } = { current: null }

export function initialGeneratorState(instance: GeneratorInstanceView, applied = false): GeneratorUiState {
  return {
    instance,
    draft: instance.payload ? draftFromPayload(instance.payload) : {},
    phase: 'idle',
    error: null,
    live: true,
    previewValues: null,
    applied,
    consent: null,
    sourceText: null,
    sourceTruncated: false,
  }
}

export function setGeneratorCatalog(generators: readonly GeneratorInstanceView[]): void {
  generatorCatalog.value = generators
  const current = generator.value
  if (current) {
    const next = generators.find((entry) => entry.nodeIndex === current.instance.nodeIndex)
    if (!next) generator.value = null
    else generator.value = { ...current, instance: next }
  }
}

export function setGeneratorActions(actions: GeneratorActions | null): void {
  generatorActions.current = actions
}

export function setGeneratorState(state: GeneratorUiState | null): void {
  generator.value = state
}

export function updateGeneratorState(patch: Partial<GeneratorUiState>): void {
  const current = generator.value
  if (current) generator.value = { ...current, ...patch }
}

export function clearGeneratorState(): void {
  generator.value = null
}
