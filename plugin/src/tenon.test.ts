import { describe, expect, it } from 'vitest'
import {
  activePreset,
  applyPreset,
  buildGeneratorInput,
  controlFor,
  draftFromPayload,
  effectiveParameters,
  formatNumber,
  normalizeNumber,
  parseTenonPayload,
  resetDraft,
  stepFor,
  validateDraft,
  type TenonPayload,
} from './tenon'

function validPayload(): TenonPayload {
  return {
    version: 1,
    generator: {
      format: 'javascript-esm',
      formatVersion: 1,
      entry: 'createAsset',
      abi: {
        input: { kind: 'parameter-object' },
        output: { kind: 'object3d' },
      },
      runtime: { name: 'three', version: '0.180.0' },
      source: 'export function createAsset() {}',
      sha256: 'a'.repeat(64),
      license: { name: 'MIT', spdx: 'MIT' },
    },
    parameters: {
      schema: [
        {
          key: 'size',
          type: 'number',
          minimum: 0.5,
          maximum: 2,
          multipleOf: 0.05,
          control: 'range',
          default: 1,
          title: 'Size',
          unit: 'm',
        },
        {
          key: 'shape',
          type: 'string',
          enum: ['box', 'cylinder'],
          control: 'select',
          default: 'box',
        },
        { key: 'color', type: 'string', format: 'color', control: 'color', default: '#6d6660' },
        { key: 'wireframe', type: 'boolean', control: 'toggle', default: false },
        { key: 'note', type: 'string' },
      ],
      values: { size: 1.5, shape: 'cylinder', color: '#688795', wireframe: true },
      presets: { tall: { size: 1.6 }, blue: { color: '#688795' } },
    },
    provenance: { assetId: 'tenon-box', title: 'TENON Box' },
  }
}

describe('parseTenonPayload', () => {
  it('accepts a valid version 1 payload', () => {
    const result = parseTenonPayload(validPayload())
    expect(result.status).toBe('valid')
    expect(result.issues).toEqual([])
  })

  it('rejects non-objects', () => {
    expect(parseTenonPayload(null).status).toBe('invalid')
    expect(parseTenonPayload('nope').status).toBe('invalid')
    expect(parseTenonPayload([]).status).toBe('invalid')
  })

  it('marks an unknown envelope version unsupported', () => {
    const payload = validPayload() as unknown as Record<string, unknown>
    payload.version = 2
    const result = parseTenonPayload(payload)
    expect(result.status).toBe('unsupported')
    expect(result.issues[0]).toMatchObject({ path: 'version', code: 'unsupported' })
  })

  it('marks an unknown format and runtime unsupported', () => {
    const payload = validPayload()
    payload.generator.format = 'python'
    payload.generator.runtime = { name: 'three', version: '0.181.0' }
    const result = parseTenonPayload(payload)
    expect(result.status).toBe('unsupported')
    expect(result.issues.map((entry) => entry.path)).toContain('generator.format')
    expect(result.issues.map((entry) => entry.path)).toContain('generator.runtime.version')
  })

  it('rejects a bad hash, URL and missing source', () => {
    const payload = validPayload()
    payload.generator.sha256 = 'ABC'
    payload.generator.source = undefined
    payload.generator.url = 'http://example.com/generator.mjs'
    const result = parseTenonPayload(payload)
    expect(result.status).toBe('invalid')
    const paths = result.issues.map((entry) => entry.path)
    expect(paths).toContain('generator.sha256')
    expect(paths).toContain('generator.url')
  })

  it('requires source or url', () => {
    const payload = validPayload()
    delete payload.generator.source
    const result = parseTenonPayload(payload)
    expect(result.status).toBe('invalid')
    expect(result.issues.map((entry) => entry.path)).toContain('generator.source')
  })

  it('rejects duplicate keys and invalid descriptors', () => {
    const payload = validPayload()
    payload.parameters.schema.push({ key: 'size', type: 'number' })
    payload.parameters.schema.push({
      key: 'bad key',
      type: 'number',
    } as unknown as TenonPayload['parameters']['schema'][number])
    const result = parseTenonPayload(payload)
    expect(result.status).toBe('invalid')
    expect(result.issues.map((entry) => entry.path)).toContain('parameters.schema[5].key')
    expect(result.issues.map((entry) => entry.path)).toContain('parameters.schema[6].key')
  })

  it('rejects defaults and values outside their constraints', () => {
    const payload = validPayload()
    payload.parameters.schema[0].default = 9
    payload.parameters.values.size = 0.1
    payload.parameters.values.unknown = true
    payload.parameters.presets!.tall.size = 99
    const result = parseTenonPayload(payload)
    expect(result.status).toBe('invalid')
    const paths = result.issues.map((entry) => entry.path)
    expect(paths).toContain('parameters.schema[0].default')
    expect(paths).toContain('parameters.values.size')
    expect(paths).toContain('parameters.values.unknown')
    expect(paths).toContain('parameters.presets.tall.size')
  })

  it('rejects an invalid colour and accepts case-insensitive colours', () => {
    const bad = validPayload()
    bad.parameters.values.color = 'red'
    expect(parseTenonPayload(bad).status).toBe('invalid')

    const good = validPayload()
    good.parameters.values.color = '#ABCDEF'
    expect(parseTenonPayload(good).status).toBe('valid')
  })

  it('tolerates floating point steps', () => {
    const payload = validPayload()
    payload.parameters.values.size = 1.0000000000000002
    expect(parseTenonPayload(payload).status).toBe('valid')
  })

  it('ignores unknown descriptor properties', () => {
    const payload = validPayload() as unknown as Record<string, unknown>
    const parameters = payload.parameters as { schema: Array<Record<string, unknown>> }
    parameters.schema[0].future = { anything: true }
    expect(parseTenonPayload(payload).status).toBe('valid')
  })
})

describe('parameter helpers', () => {
  it('uses explicit values over defaults and keeps schema order', () => {
    const entries = effectiveParameters(validPayload())
    expect(entries.map((entry) => [entry.descriptor.key, entry.value, entry.source])).toEqual([
      ['size', 1.5, 'value'],
      ['shape', 'cylinder', 'value'],
      ['color', '#688795', 'value'],
      ['wireframe', true, 'value'],
      ['note', undefined, 'unset'],
    ])
  })

  it('builds a draft from defaults and explicit values', () => {
    const payload = validPayload()
    delete payload.parameters.values.size
    const draft = draftFromPayload(payload)
    expect(draft.size).toBe(1)
    expect(draft.shape).toBe('cylinder')
    expect(draft.note).toBeUndefined()
  })

  it('builds the generator input in default-then-value order', () => {
    const payload = validPayload()
    delete payload.parameters.values.size
    const draft = draftFromPayload(payload)
    const input = buildGeneratorInput(payload, { ...draft, size: 1.2, note: 'hello' })
    expect(input).toEqual({
      size: 1.2,
      shape: 'cylinder',
      color: '#688795',
      wireframe: true,
      note: 'hello',
    })
  })

  it('validates drafts and reports unknown keys', () => {
    const payload = validPayload()
    expect(validateDraft(payload, { size: 1.5, unknown: 1 })).toMatchObject([
      { path: 'parameters.values.unknown' },
    ])
    expect(validateDraft(payload, { size: 9 })).toMatchObject([
      { path: 'parameters.values.size' },
    ])
  })

  it('merges presets partially and detects the active preset', () => {
    const payload = validPayload()
    const draft = draftFromPayload(payload)
    const tall = applyPreset(payload, draft, 'tall')
    expect(tall.size).toBe(1.6)
    expect(tall.shape).toBe('cylinder')
    expect(activePreset(payload, tall)).toBe('tall')

    const blue = applyPreset(payload, { ...draft, color: '#688795' }, 'blue')
    expect(activePreset(payload, blue)).toBe('blue')
  })

  it('resets to descriptor defaults only', () => {
    expect(resetDraft(validPayload())).toEqual({
      size: 1,
      shape: 'box',
      color: '#6d6660',
      wireframe: false,
    })
  })

  it('infers controls and falls back from an unbounded range', () => {
    const payload = validPayload()
    expect(controlFor(payload.parameters.schema[0])).toBe('range')
    expect(controlFor(payload.parameters.schema[1])).toBe('select')
    expect(controlFor(payload.parameters.schema[2])).toBe('color')
    expect(controlFor(payload.parameters.schema[3])).toBe('toggle')
    expect(controlFor(payload.parameters.schema[4])).toBe('text')
    expect(
      controlFor({ key: 'free', type: 'number', control: 'range' }),
    ).toBe('number')
    expect(
      controlFor({ key: 'choice', type: 'string', control: 'mystery', enum: ['a', 'b'] }),
    ).toBe('select')
  })

  it('normalises and formats numbers by step', () => {
    expect(normalizeNumber(0.30000000000000004, 0.05)).toBe(0.3)
    expect(formatNumber(0.3, 0.05)).toBe('0.30')
    expect(formatNumber(27, 1)).toBe('27')
    expect(stepFor({ key: 'i', type: 'integer' })).toBe(1)
  })
})
