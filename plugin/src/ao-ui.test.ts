import { afterEach, describe, expect, it } from 'vitest'
import {
  AO_GROUND_PLANE_DEFAULT,
  AO_PADDING_DEFAULT,
  AO_TEXELS_PER_UNIT_DEFAULT,
  ao,
  formatAoTexelsPerUnit,
  normalizeAoPadding,
  normalizeAoTexelsPerUnit,
  resetAo,
  updateAo,
} from './ao-ui'

afterEach(() => {
  updateAo({ groundPlane: false })
  resetAo()
})

describe('AO texel density', () => {
  it('normalizes valid densities and rejects unrepresentable ones', () => {
    expect(normalizeAoTexelsPerUnit(16)).toBe(16)
    expect(normalizeAoTexelsPerUnit(12.34567)).toBe(12.346)
    expect(normalizeAoTexelsPerUnit(0)).toBeNull()
    expect(normalizeAoTexelsPerUnit(Number.NaN)).toBeNull()
    expect(normalizeAoTexelsPerUnit(Number.POSITIVE_INFINITY)).toBeNull()
    expect(formatAoTexelsPerUnit(16)).toBe('16')
    expect(formatAoTexelsPerUnit(37.625)).toBe('37.63')
  })

  it('defaults to 16 texels per unit', () => {
    expect(ao.value.texelsPerUnit).toBe(AO_TEXELS_PER_UNIT_DEFAULT)
    expect(ao.value.padding).toBe(AO_PADDING_DEFAULT)
  })

  it('validates chart padding and keeps it across a reset', () => {
    expect(normalizeAoPadding(0)).toBe(0)
    expect(normalizeAoPadding(1)).toBe(1)
    expect(normalizeAoPadding(8)).toBe(8)
    expect(normalizeAoPadding(2.5)).toBeNull()
    expect(normalizeAoPadding(-1)).toBeNull()
    expect(normalizeAoPadding(65)).toBeNull()
    updateAo({ padding: 4 })
    resetAo()
    expect(ao.value.padding).toBe(4)
    expect(ao.value.phase).toBe('idle')
  })

  it('keeps the chosen density across a reset', () => {
    updateAo({ phase: 'ready', texelsPerUnit: 32 })
    resetAo()
    expect(ao.value.texelsPerUnit).toBe(32)
    expect(ao.value.phase).toBe('idle')
  })
})

describe('AO ground plane', () => {
  it('defaults to off', () => {
    expect(AO_GROUND_PLANE_DEFAULT).toBe(false)
    expect(ao.value.groundPlane).toBe(false)
  })

  it('keeps the choice across a reset', () => {
    updateAo({ phase: 'ready', progress: 1, groundPlane: true })
    resetAo()

    expect(ao.value.groundPlane).toBe(true)
    expect(ao.value.phase).toBe('idle')
    expect(ao.value.progress).toBe(0)
    expect(ao.value.result).toBeNull()
  })
})
