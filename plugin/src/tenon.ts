/**
 * `TENON_generator` version 1 payload model and validation.
 *
 * The extension spec is the contract: this module parses a raw node payload
 * defensively, reports precise issue paths, and never mutates or repairs the
 * stored object. The panel uses the same helpers for effective values,
 * presets and value validation so display and execution agree.
 */

export type TenonScalar = string | number | boolean
export type TenonParameterType = 'number' | 'integer' | 'boolean' | 'string'
export type TenonControl = 'range' | 'select' | 'color' | 'toggle' | 'text'
export type TenonFieldControl = TenonControl | 'number'

export interface TenonParameterDescriptor {
  key: string
  type: TenonParameterType
  default?: TenonScalar
  title?: string
  description?: string
  enum?: TenonScalar[]
  minimum?: number
  maximum?: number
  multipleOf?: number
  format?: string
  control?: string
  unit?: string
  metadata?: Record<string, unknown>
}

export interface TenonGeneratorDefinition {
  format: string
  formatVersion: number
  entry: string
  abi: {
    input: { kind: string }
    output: { kind: string }
  }
  runtime?: { name: string; version: string }
  url?: string
  source?: string
  sha256: string
  imports?: Record<string, string>
  license?: {
    name: string
    url?: string
    notice?: string
    spdx?: string
  }
  metadata?: Record<string, unknown>
}

export interface TenonParameters {
  schema: TenonParameterDescriptor[]
  values: Record<string, TenonScalar>
  presets?: Record<string, Record<string, TenonScalar>>
}

export interface TenonProvenance {
  assetId?: string
  title?: string
  url?: string
  metadata?: Record<string, unknown>
}

export interface TenonPayload {
  version: number
  generator: TenonGeneratorDefinition
  parameters: TenonParameters
  provenance?: TenonProvenance
  metadata?: Record<string, unknown>
  [key: string]: unknown
}

export type TenonStatus = 'valid' | 'invalid' | 'unsupported'

export interface TenonIssue {
  path: string
  message: string
  /** `unsupported` disables rebuild but is not a malformed payload. */
  code?: 'unsupported'
}

export interface TenonParseResult {
  /** The raw object when it is at least an object; null for a non-object. */
  payload: TenonPayload | null
  issues: TenonIssue[]
  status: TenonStatus
}

export const TENON_RUNTIME = { name: 'three', version: '0.180.0' } as const
export const TENON_RUNTIME_REVISION = '180'
export const TENON_SUPPORTED_SOURCE_LIMIT = 2 * 1024 * 1024

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isTenonScalar(value: unknown): value is TenonScalar {
  return (
    typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))
  )
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function issue(issues: TenonIssue[], path: string, message: string): void {
  issues.push({ path, message })
}

function unsupported(issues: TenonIssue[], path: string, message: string): void {
  issues.push({ path, message, code: 'unsupported' })
}

function checkScalar(value: unknown, path: string, issues: TenonIssue[]): value is TenonScalar {
  if (isTenonScalar(value)) return true
  issue(issues, path, 'must be a string, number or boolean.')
  return false
}

function checkObject(value: unknown, path: string, issues: TenonIssue[]): value is Record<string, unknown> {
  if (isRecord(value)) return true
  issue(issues, path, 'must be an object.')
  return false
}

function checkOptionalString(
  value: unknown,
  path: string,
  issues: TenonIssue[],
): value is string | undefined {
  if (value === undefined) return true
  if (typeof value === 'string') return true
  issue(issues, path, 'must be a string.')
  return false
}

function checkHttps(value: unknown, path: string, issues: TenonIssue[]): value is string | undefined {
  if (value === undefined) return true
  if (typeof value !== 'string' || !isHttpsUrl(value)) {
    issue(issues, path, 'must be an absolute https:// URL.')
    return false
  }
  return true
}

function stepDecimals(step: number): number {
  const text = String(step)
  const dot = text.indexOf('.')
  if (dot === -1) return 0
  if (text.includes('e-')) {
    const exponent = Number(text.slice(text.indexOf('e-') + 2))
    return Math.min(12, exponent)
  }
  return Math.min(12, text.length - dot - 1)
}

export function normalizeNumber(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value
  const decimals = stepDecimals(step)
  const rounded = Math.round(value / step) * step
  return Number(rounded.toFixed(decimals))
}

export function formatNumber(value: number, step: number): string {
  if (!Number.isFinite(value)) return String(value)
  const decimals = stepDecimals(step)
  return value.toFixed(decimals)
}

export function colorIsValid(value: string): boolean {
  return COLOR_PATTERN.test(value)
}

function matchesStep(value: number, step: number): boolean {
  if (!(step > 0)) return false
  const quotient = value / step
  const tolerance = Math.max(1e-9, Math.abs(quotient) * 1e-9)
  return Math.abs(quotient - Math.round(quotient)) <= tolerance
}

/**
 * Returns an issue message when a scalar violates a descriptor, or null when
 * it is valid. Missing values are the caller's concern.
 */
export function valueIssue(descriptor: TenonParameterDescriptor, value: TenonScalar): string | null {
  switch (descriptor.type) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 'must be a finite number.'
      }
      break
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
        return 'must be an integer.'
      }
      break
    case 'boolean':
      if (typeof value !== 'boolean') return 'must be true or false.'
      break
    case 'string':
      if (typeof value !== 'string') return 'must be a string.'
      break
    default:
      return 'has an unknown parameter type.'
  }

  if (descriptor.enum && !descriptor.enum.some((entry) => entry === value)) {
    return `must be one of: ${descriptor.enum.join(', ')}.`
  }
  if (typeof value === 'number') {
    if (descriptor.minimum !== undefined && value < descriptor.minimum) {
      return `must be at least ${descriptor.minimum}.`
    }
    if (descriptor.maximum !== undefined && value > descriptor.maximum) {
      return `must be at most ${descriptor.maximum}.`
    }
    if (descriptor.multipleOf !== undefined && !matchesStep(value, descriptor.multipleOf)) {
      return `must be a multiple of ${descriptor.multipleOf}.`
    }
  }
  if (descriptor.format === 'color' && (typeof value !== 'string' || !colorIsValid(value))) {
    return 'must be a #rrggbb colour.'
  }
  return null
}

function validateDescriptor(raw: unknown, index: number, issues: TenonIssue[]): TenonParameterDescriptor | null {
  const path = `parameters.schema[${index}]`
  if (!checkObject(raw, path, issues)) return null

  const key = raw.key
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
    issue(issues, `${path}.key`, 'must match ^[A-Za-z_][A-Za-z0-9_.-]*$.')
    return null
  }
  const type = raw.type
  if (type !== 'number' && type !== 'integer' && type !== 'boolean' && type !== 'string') {
    issue(issues, `${path}.type`, 'must be number, integer, boolean or string.')
    return null
  }

  const descriptor: TenonParameterDescriptor = { key, type }
  if (raw.default !== undefined) {
    if (!checkScalar(raw.default, `${path}.default`, issues)) return null
    descriptor.default = raw.default
  }
  if (raw.title !== undefined) {
    if (checkOptionalString(raw.title, `${path}.title`, issues)) descriptor.title = raw.title
  }
  if (raw.description !== undefined) {
    if (checkOptionalString(raw.description, `${path}.description`, issues)) {
      descriptor.description = raw.description
    }
  }
  if (raw.unit !== undefined) {
    if (checkOptionalString(raw.unit, `${path}.unit`, issues)) descriptor.unit = raw.unit
  }
  if (raw.format !== undefined) {
    if (checkOptionalString(raw.format, `${path}.format`, issues)) descriptor.format = raw.format
  }
  if (raw.control !== undefined) {
    if (checkOptionalString(raw.control, `${path}.control`, issues)) descriptor.control = raw.control
  }
  if (raw.metadata !== undefined) {
    if (checkObject(raw.metadata, `${path}.metadata`, issues)) descriptor.metadata = raw.metadata
  }

  if (raw.enum !== undefined) {
    if (!Array.isArray(raw.enum) || raw.enum.length === 0) {
      issue(issues, `${path}.enum`, 'must be a non-empty array.')
    } else {
      const entries: TenonScalar[] = []
      const seen = new Set<string>()
      for (const [entryIndex, entry] of raw.enum.entries()) {
        if (!checkScalar(entry, `${path}.enum[${entryIndex}]`, issues)) continue
        const serialized = JSON.stringify(entry)
        if (seen.has(serialized)) {
          issue(issues, `${path}.enum[${entryIndex}]`, 'must be unique.')
          continue
        }
        seen.add(serialized)
        const error = valueIssue({ ...descriptor, enum: undefined }, entry)
        if (error) issue(issues, `${path}.enum[${entryIndex}]`, error)
        entries.push(entry)
      }
      descriptor.enum = entries
    }
  }

  const numeric = type === 'number' || type === 'integer'
  for (const field of ['minimum', 'maximum', 'multipleOf'] as const) {
    const value = raw[field]
    if (value === undefined) continue
    if (!numeric) {
      issue(issues, `${path}.${field}`, 'is only allowed for numeric types.')
      continue
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      issue(issues, `${path}.${field}`, 'must be a finite number.')
      continue
    }
    if (field === 'multipleOf' && value <= 0) {
      issue(issues, `${path}.${field}`, 'must be greater than zero.')
      continue
    }
    descriptor[field] = value
  }
  if (
    descriptor.minimum !== undefined &&
    descriptor.maximum !== undefined &&
    descriptor.minimum > descriptor.maximum
  ) {
    issue(issues, `${path}.minimum`, 'must not be greater than maximum.')
  }
  if (descriptor.format === 'color' && type !== 'string') {
    issue(issues, `${path}.format`, 'color is only allowed for string parameters.')
  }

  if (descriptor.default !== undefined) {
    const error = valueIssue(descriptor, descriptor.default)
    if (error) issue(issues, `${path}.default`, error)
  }
  return descriptor
}

function validateDescriptorMap(
  raw: unknown,
  path: string,
  descriptors: Map<string, TenonParameterDescriptor>,
  issues: TenonIssue[],
): Record<string, TenonScalar> | null {
  if (!checkObject(raw, path, issues)) return null
  const values: Record<string, TenonScalar> = {}
  for (const [key, value] of Object.entries(raw)) {
    const descriptor = descriptors.get(key)
    if (!descriptor) {
      issue(issues, `${path}.${key}`, 'is not defined by the schema.')
      continue
    }
    if (!checkScalar(value, `${path}.${key}`, issues)) continue
    const error = valueIssue(descriptor, value)
    if (error) issue(issues, `${path}.${key}`, error)
    values[key] = value
  }
  return values
}

/** Parses and validates a raw extension payload without mutating it. */
export function parseTenonPayload(raw: unknown): TenonParseResult {
  if (!isRecord(raw)) {
    return {
      payload: null,
      issues: [{ path: '', message: 'The extension payload must be an object.' }],
      status: 'invalid',
    }
  }
  const payload = raw as unknown as TenonPayload
  const issues: TenonIssue[] = []

  if (raw.version !== 1) {
    if (typeof raw.version === 'number') {
      unsupported(issues, 'version', `envelope version ${raw.version} is not supported; this plugin implements version 1.`)
    } else {
      issue(issues, 'version', 'must be the integer 1.')
    }
    return { payload, issues, status: issues.some((entry) => entry.code !== 'unsupported') ? 'invalid' : 'unsupported' }
  }

  const generatorRaw = raw.generator
  if (!checkObject(generatorRaw, 'generator', issues)) {
    return { payload, issues, status: 'invalid' }
  }
  const generatorPath = 'generator'
  if (typeof generatorRaw.format !== 'string' || generatorRaw.format.length === 0) {
    issue(issues, `${generatorPath}.format`, 'must be a non-empty string.')
  } else if (generatorRaw.format !== 'javascript-esm') {
    unsupported(issues, `${generatorPath}.format`, `format "${generatorRaw.format}" is not supported.`)
  }
  if (
    typeof generatorRaw.formatVersion !== 'number' ||
    !Number.isInteger(generatorRaw.formatVersion) ||
    generatorRaw.formatVersion < 1
  ) {
    issue(issues, `${generatorPath}.formatVersion`, 'must be a positive integer.')
  } else if (generatorRaw.formatVersion !== 1) {
    unsupported(
      issues,
      `${generatorPath}.formatVersion`,
      `format version ${generatorRaw.formatVersion} is not supported.`,
    )
  }
  if (typeof generatorRaw.entry !== 'string' || generatorRaw.entry.length === 0) {
    issue(issues, `${generatorPath}.entry`, 'must be a non-empty string.')
  }
  if (typeof generatorRaw.sha256 !== 'string' || !SHA256_PATTERN.test(generatorRaw.sha256)) {
    issue(issues, `${generatorPath}.sha256`, 'must be 64 lowercase hexadecimal characters.')
  }

  const abi = generatorRaw.abi
  if (!checkObject(abi, `${generatorPath}.abi`, issues)) {
    // Continue with the rest; rebuild stays disabled.
  } else {
    const input = abi.input
    const output = abi.output
    if (!checkObject(input, `${generatorPath}.abi.input`, issues) || typeof input.kind !== 'string') {
      issue(issues, `${generatorPath}.abi.input.kind`, 'must be a non-empty string.')
    } else if (input.kind !== 'parameter-object') {
      unsupported(issues, `${generatorPath}.abi.input.kind`, `input kind "${input.kind}" is not supported.`)
    }
    if (!checkObject(output, `${generatorPath}.abi.output`, issues) || typeof output.kind !== 'string') {
      issue(issues, `${generatorPath}.abi.output.kind`, 'must be a non-empty string.')
    } else if (output.kind !== 'object3d') {
      unsupported(issues, `${generatorPath}.abi.output.kind`, `output kind "${output.kind}" is not supported.`)
    }
  }

  const runtime = generatorRaw.runtime
  if (runtime === undefined) {
    if (generatorRaw.format === 'javascript-esm') {
      issue(issues, `${generatorPath}.runtime`, 'is required for javascript-esm.')
    }
  } else if (!checkObject(runtime, `${generatorPath}.runtime`, issues)) {
    // Reported above.
  } else {
    if (typeof runtime.name !== 'string' || runtime.name.length === 0) {
      issue(issues, `${generatorPath}.runtime.name`, 'must be a non-empty string.')
    } else if (runtime.name !== TENON_RUNTIME.name) {
      unsupported(issues, `${generatorPath}.runtime.name`, `runtime "${runtime.name}" is not supported.`)
    }
    if (typeof runtime.version !== 'string' || runtime.version.length === 0) {
      issue(issues, `${generatorPath}.runtime.version`, 'must be a non-empty string.')
    } else if (runtime.version !== TENON_RUNTIME.version) {
      unsupported(
        issues,
        `${generatorPath}.runtime.version`,
        `three.js ${runtime.version} is not available; this plugin supplies ${TENON_RUNTIME.version}.`,
      )
    }
  }

  const hasSource = generatorRaw.source !== undefined
  const hasUrl = generatorRaw.url !== undefined
  if (!hasSource && !hasUrl) {
    issue(issues, `${generatorPath}.source`, 'one of source or url is required.')
  }
  if (hasSource && (typeof generatorRaw.source !== 'string' || generatorRaw.source.length === 0)) {
    issue(issues, `${generatorPath}.source`, 'must be a non-empty string.')
  }
  if (hasUrl) {
    if (typeof generatorRaw.url !== 'string' || !isHttpsUrl(generatorRaw.url)) {
      issue(issues, `${generatorPath}.url`, 'must be an absolute https:// URL.')
    }
  }
  if (generatorRaw.imports !== undefined) {
    if (!checkObject(generatorRaw.imports, `${generatorPath}.imports`, issues)) {
      // Reported above.
    } else {
      for (const [specifier, url] of Object.entries(generatorRaw.imports)) {
        if (typeof url !== 'string' || !isHttpsUrl(url)) {
          issue(issues, `${generatorPath}.imports.${specifier}`, 'must be an absolute https:// URL.')
        }
      }
    }
  }
  if (generatorRaw.license !== undefined) {
    if (!checkObject(generatorRaw.license, `${generatorPath}.license`, issues)) {
      // Reported above.
    } else {
      if (typeof generatorRaw.license.name !== 'string' || generatorRaw.license.name.length === 0) {
        issue(issues, `${generatorPath}.license.name`, 'must be a non-empty string.')
      }
      checkHttps(generatorRaw.license.url, `${generatorPath}.license.url`, issues)
      checkOptionalString(generatorRaw.license.notice, `${generatorPath}.license.notice`, issues)
      checkOptionalString(generatorRaw.license.spdx, `${generatorPath}.license.spdx`, issues)
    }
  }
  if (generatorRaw.metadata !== undefined) {
    checkObject(generatorRaw.metadata, `${generatorPath}.metadata`, issues)
  }

  const parametersRaw = raw.parameters
  if (!checkObject(parametersRaw, 'parameters', issues)) {
    return { payload, issues, status: 'invalid' }
  }
  const schemaRaw = parametersRaw.schema
  const descriptors = new Map<string, TenonParameterDescriptor>()
  if (!Array.isArray(schemaRaw)) {
    issue(issues, 'parameters.schema', 'must be an array.')
  } else {
    for (const [index, descriptorRaw] of schemaRaw.entries()) {
      const descriptor = validateDescriptor(descriptorRaw, index, issues)
      if (!descriptor) continue
      if (descriptors.has(descriptor.key)) {
        issue(issues, `parameters.schema[${index}].key`, `duplicate key "${descriptor.key}".`)
        continue
      }
      descriptors.set(descriptor.key, descriptor)
    }
  }
  const values = validateDescriptorMap(parametersRaw.values, 'parameters.values', descriptors, issues)
  if (values === null) {
    // Already reported.
  }
  if (parametersRaw.presets !== undefined) {
    if (!checkObject(parametersRaw.presets, 'parameters.presets', issues)) {
      // Reported above.
    } else {
      for (const [name, presetRaw] of Object.entries(parametersRaw.presets)) {
        validateDescriptorMap(presetRaw, `parameters.presets.${name}`, descriptors, issues)
      }
    }
  }

  if (raw.provenance !== undefined) {
    if (checkObject(raw.provenance, 'provenance', issues)) {
      checkOptionalString(raw.provenance.assetId, 'provenance.assetId', issues)
      checkOptionalString(raw.provenance.title, 'provenance.title', issues)
      checkHttps(raw.provenance.url, 'provenance.url', issues)
      if (raw.provenance.metadata !== undefined) {
        checkObject(raw.provenance.metadata, 'provenance.metadata', issues)
      }
    }
  }
  if (raw.metadata !== undefined) {
    checkObject(raw.metadata, 'metadata', issues)
  }

  const status: TenonStatus = issues.some((entry) => entry.code !== 'unsupported')
    ? 'invalid'
    : issues.length > 0
      ? 'unsupported'
      : 'valid'
  return { payload, issues, status }
}

export interface EffectiveParameter {
  descriptor: TenonParameterDescriptor
  value: TenonScalar | undefined
  source: 'value' | 'default' | 'unset'
}

export function descriptorMap(payload: TenonPayload): Map<string, TenonParameterDescriptor> {
  return new Map(payload.parameters.schema.map((descriptor) => [descriptor.key, descriptor]))
}

/** Schema order, with explicit values overriding descriptor defaults. */
export function effectiveParameters(payload: TenonPayload): EffectiveParameter[] {
  return payload.parameters.schema.map((descriptor) => {
    const explicit = payload.parameters.values[descriptor.key]
    if (explicit !== undefined) return { descriptor, value: explicit, source: 'value' }
    if (descriptor.default !== undefined) {
      return { descriptor, value: descriptor.default, source: 'default' }
    }
    return { descriptor, value: undefined, source: 'unset' }
  })
}

/** Draft values for the panel: defaults plus explicit values. */
export function draftFromPayload(payload: TenonPayload): Record<string, TenonScalar> {
  const draft: Record<string, TenonScalar> = {}
  for (const entry of effectiveParameters(payload)) {
    if (entry.value !== undefined) draft[entry.descriptor.key] = entry.value
  }
  return draft
}

/** Input object passed to the generator: defaults, then the current draft. */
export function buildGeneratorInput(
  payload: TenonPayload,
  draft: Readonly<Record<string, TenonScalar>>,
): Record<string, TenonScalar> {
  const descriptors = descriptorMap(payload)
  const input: Record<string, TenonScalar> = {}
  for (const descriptor of payload.parameters.schema) {
    if (descriptor.default !== undefined) input[descriptor.key] = descriptor.default
  }
  for (const [key, value] of Object.entries(draft)) {
    if (descriptors.has(key)) input[key] = value
  }
  return input
}

/** Validates the draft against the schema; returns one issue per bad key. */
export function validateDraft(
  payload: TenonPayload,
  draft: Readonly<Record<string, TenonScalar>>,
): TenonIssue[] {
  const descriptors = descriptorMap(payload)
  const issues: TenonIssue[] = []
  for (const [key, value] of Object.entries(draft)) {
    const descriptor = descriptors.get(key)
    if (!descriptor) {
      issue(issues, `parameters.values.${key}`, 'is not defined by the schema.')
      continue
    }
    const error = valueIssue(descriptor, value)
    if (error) issue(issues, `parameters.values.${key}`, error)
  }
  for (const descriptor of payload.parameters.schema) {
    if (draft[descriptor.key] !== undefined) continue
    if (descriptor.default !== undefined) {
      const error = valueIssue(descriptor, descriptor.default)
      if (error) issue(issues, `parameters.schema.${descriptor.key}.default`, error)
    }
  }
  return issues
}

export function applyPreset(
  payload: TenonPayload,
  draft: Readonly<Record<string, TenonScalar>>,
  name: string,
): Record<string, TenonScalar> {
  const preset = payload.parameters.presets?.[name]
  if (!preset) return { ...draft }
  const next: Record<string, TenonScalar> = { ...draft }
  const descriptors = descriptorMap(payload)
  for (const [key, value] of Object.entries(preset)) {
    if (descriptors.has(key)) next[key] = value
  }
  return next
}

export function presetMatches(
  draft: Readonly<Record<string, TenonScalar>>,
  preset: Readonly<Record<string, TenonScalar>>,
): boolean {
  return Object.entries(preset).every(([key, value]) => draft[key] === value)
}

/** True when both drafts carry exactly the same keys and values. */
export function sameParameterValues(
  left: Readonly<Record<string, TenonScalar>>,
  right: Readonly<Record<string, TenonScalar>>,
): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) if (left[key] !== right[key]) return false
  return true
}

/** First preset whose keys all match, or null for Custom. */
export function activePreset(
  payload: TenonPayload,
  draft: Readonly<Record<string, TenonScalar>>,
): string | null {
  for (const [name, preset] of Object.entries(payload.parameters.presets ?? {})) {
    if (presetMatches(draft, preset)) return name
  }
  return null
}

/** Reset target: descriptor defaults only; keys without defaults are removed. */
export function resetDraft(payload: TenonPayload): Record<string, TenonScalar> {
  const next: Record<string, TenonScalar> = {}
  for (const descriptor of payload.parameters.schema) {
    if (descriptor.default !== undefined) next[descriptor.key] = descriptor.default
  }
  return next
}

export function stepFor(descriptor: TenonParameterDescriptor): number {
  if (descriptor.multipleOf !== undefined && descriptor.multipleOf > 0) return descriptor.multipleOf
  return descriptor.type === 'integer' ? 1 : 0.01
}

/**
 * Chooses a UI control from the descriptor. Unknown hints are ignored; a
 * range without both bounds falls back to a numeric field.
 */
export function controlFor(descriptor: TenonParameterDescriptor): TenonFieldControl {
  const declared = descriptor.control
  if (
    declared === 'range' &&
    (descriptor.type === 'number' || descriptor.type === 'integer') &&
    descriptor.minimum !== undefined &&
    descriptor.maximum !== undefined
  ) {
    return 'range'
  }
  if (declared === 'select' && descriptor.enum && descriptor.enum.length > 0) return 'select'
  if (declared === 'color' && descriptor.type === 'string') return 'color'
  if (declared === 'toggle' && descriptor.type === 'boolean') return 'toggle'
  if (declared === 'text') return 'text'
  if (descriptor.format === 'color' && descriptor.type === 'string') return 'color'
  if (descriptor.enum && descriptor.enum.length > 0) return 'select'
  if (descriptor.type === 'boolean') return 'toggle'
  if (
    (descriptor.type === 'number' || descriptor.type === 'integer') &&
    descriptor.minimum !== undefined &&
    descriptor.maximum !== undefined
  ) {
    return 'range'
  }
  if (descriptor.type === 'number' || descriptor.type === 'integer') return 'number'
  return 'text'
}

export function displayTitle(descriptor: TenonParameterDescriptor): string {
  const title = descriptor.title?.trim()
  return title && title.length > 0 ? title : descriptor.key
}

export function formatValue(descriptor: TenonParameterDescriptor, value: TenonScalar | undefined): string {
  if (value === undefined) return 'unset'
  if (typeof value === 'number') return formatNumber(value, stepFor(descriptor))
  if (typeof value === 'boolean') return value ? 'On' : 'Off'
  return value
}
