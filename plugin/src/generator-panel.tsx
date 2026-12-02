/** Full-height generator panel: schema controls, presets, consent and source. */

import { useEffect, useState } from 'preact/hooks'
import {
  generator,
  generatorActions,
  type GeneratorConsent,
  type GeneratorUiState,
} from './generator-ui'
import { panel } from './panel-state'
import {
  activePreset,
  controlFor,
  displayTitle,
  effectiveParameters,
  normalizeNumber,
  sameParameterValues,
  stepFor,
  validateDraft,
  type TenonIssue,
  type TenonParameterDescriptor,
  type TenonPayload,
  type TenonScalar,
} from './tenon'

function issueFor(issues: readonly TenonIssue[], key: string): TenonIssue | null {
  return issues.find((issue) => issue.path === `parameters.values.${key}`) ?? null
}

function statusLabel(state: GeneratorUiState, canPreview: boolean): string {
  if (state.instance.status === 'invalid') return 'Invalid payload'
  if (state.instance.status === 'unsupported') return 'Unsupported'
  if (state.phase === 'consent') return 'Consent required'
  if (state.phase === 'fetching') return 'Fetching source'
  if (state.phase === 'running') return 'Rebuilding'
  if (state.phase === 'applying') return 'Applying'
  if (state.phase === 'error') return 'Failed'
  if (state.previewValues) {
    return sameParameterValues(state.previewValues, state.draft)
      ? 'Preview updated'
      : 'Preview stale'
  }
  if (state.applied) return panel.value?.dirty ? 'Applied — unsaved' : 'Applied'
  return canPreview ? 'Baked' : 'Read-only'
}

function subtitle(state: GeneratorUiState): string {
  const parts: string[] = []
  if (state.instance.assetId) parts.push(state.instance.assetId)
  else parts.push(state.instance.nodeName)
  parts.push(state.instance.runtime)
  return parts.join(' · ')
}

export function GeneratorPanel() {
  const state = generator.value
  if (!state) return null
  const actions = generatorActions.current
  const instance = state.instance
  const payload = instance.payload
  const issues = payload ? validateDraft(payload, state.draft) : []
  const canEdit = payload !== null && instance.status !== 'invalid'
  const canPreview = instance.status === 'valid' && issues.length === 0
  const busy =
    state.phase === 'fetching' || state.phase === 'running' || state.phase === 'applying'
  const previewCurrent =
    state.previewValues !== null && sameParameterValues(state.previewValues, state.draft)
  const canApply =
    canPreview &&
    previewCurrent &&
    panel.value?.documentEditable === true &&
    !busy
  const active = payload ? activePreset(payload, state.draft) : null
  const presets = payload?.parameters.presets ?? {}
  const presetNames = Object.keys(presets)

  return (
    <section class="generator-panel" aria-labelledby="generator-heading" data-generator-node={instance.nodeIndex}>
      <header class="generator-header">
        <button
          type="button"
          class="generator-back"
          onClick={() => actions?.close()}
          aria-label="Back to structure"
        >
          ← Structure
        </button>
        <p class="generator-eyebrow">Generator</p>
        <h2 id="generator-heading" class="generator-title" title={instance.title}>
          {instance.title}
        </h2>
        <p class="generator-subtitle" title={subtitle(state)}>
          {subtitle(state)}
        </p>
        <div class="generator-badges">
          <span class={`generator-status generator-status-${state.phase}`} aria-live="polite">
            {statusLabel(state, canPreview)}
          </span>
          {state.live ? <span class="generator-badge">Live</span> : null}
          {instance.sourceKind === 'inline' ? (
            <span class="generator-badge generator-badge-warning">Inline source</span>
          ) : null}
        </div>
      </header>

      <div class="generator-body">
        {instance.status === 'invalid' ? (
          <section class="generator-blocked" role="alert">
            <h3>This payload cannot drive a rebuild</h3>
            <p>The plugin keeps it unchanged and disables execution.</p>
            <ul>
              {instance.issues.slice(0, 8).map((issue) => (
                <li key={`${issue.path}:${issue.message}`}>
                  <code>{issue.path || 'payload'}</code> {issue.message}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {instance.status === 'unsupported' ? (
          <section class="generator-blocked generator-blocked-warning" role="status">
            <h3>Parameters are readable; preview is unavailable</h3>
            <ul>
              {instance.issues.slice(0, 8).map((issue) => (
                <li key={`${issue.path}:${issue.message}`}>
                  <code>{issue.path || 'payload'}</code> {issue.message}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {state.error ? (
          <div class="generator-error" role="alert" data-generator-error={state.error.code}>
            <strong>{state.error.title}</strong>
            {state.error.detail ? <p>{state.error.detail}</p> : null}
          </div>
        ) : null}

        {payload && canEdit ? (
          <>
            {presetNames.length > 0 ? (
              <section class="generator-presets" aria-label="Parameter presets">
                <span class="generator-section-label">Preset</span>
                <div class="generator-preset-row">
                  {presetNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      class={`generator-preset${active === name ? ' is-active' : ''}`}
                      aria-pressed={active === name}
                      onClick={() => actions?.applyPreset(name)}
                    >
                      {name}
                    </button>
                  ))}
                  <span class={`generator-preset generator-preset-custom${active === null ? ' is-active' : ''}`}>
                    Custom
                  </span>
                </div>
              </section>
            ) : null}

            <div class="generator-fields">
              {effectiveParameters(payload).map(({ descriptor, value }) => (
                <GeneratorField
                  key={descriptor.key}
                  nodeIndex={instance.nodeIndex}
                  descriptor={descriptor}
                  value={state.draft[descriptor.key] ?? value}
                  modified={state.draft[descriptor.key] !== value}
                  issue={issueFor(issues, descriptor.key)}
                  disabled={busy}
                  onValue={(next) => actions?.setValue(descriptor.key, next)}
                />
              ))}
            </div>
          </>
        ) : null}

        <SourceDetails state={state} payload={payload} />
      </div>

      <footer class="generator-footer">
        <div class="generator-actions">
          <button
            type="button"
            class="generator-primary"
            disabled={!canPreview || busy}
            onClick={() => actions?.preview()}
          >
            {state.previewValues ? 'Rebuild preview' : 'Preview'}
          </button>
          <label class="generator-live">
            <input
              type="checkbox"
              checked={state.live}
              disabled={!canPreview}
              onChange={(event) => actions?.setLive(event.currentTarget.checked)}
            />
            Live
          </label>
        </div>
        <div class="generator-actions">
          <button type="button" disabled={!canEdit || busy} onClick={() => actions?.reset()}>
            Reset
          </button>
          <button type="button" disabled={!canEdit || busy} onClick={() => actions?.discard()}>
            Discard
          </button>
        </div>
        <div class="generator-actions">
          <button
            type="button"
            class="generator-primary"
            data-action="apply-generator"
            disabled={!canApply}
            title={
              previewCurrent
                ? 'Write the generated mesh and values into the open document'
                : 'Rebuild the preview for the current values first'
            }
            onClick={() => actions?.apply()}
          >
            Apply to document
          </button>
        </div>
        <p class="generator-note">
          {state.applied
            ? 'Applied to the open document. Save to write the file; until then the tab stays dirty and the applied mesh is available to the AO bake.'
            : 'Preview is temporary. Apply writes the generated mesh and values into the open document without saving; the tab then stays dirty until you save.'}
        </p>
      </footer>

      {state.consent ? (
        <ConsentDialog
          consent={state.consent}
          onCancel={() => actions?.cancelConsent()}
          onRun={() => actions?.approveConsent()}
        />
      ) : null}
    </section>
  )
}

interface GeneratorFieldProps {
  nodeIndex: number
  descriptor: TenonParameterDescriptor
  value: TenonScalar | undefined
  modified: boolean
  issue: TenonIssue | null
  disabled: boolean
  onValue(value: TenonScalar): void
}

function GeneratorField({
  nodeIndex,
  descriptor,
  value,
  modified,
  issue,
  disabled,
  onValue,
}: GeneratorFieldProps) {
  const control = controlFor(descriptor)
  const id = `tenon-${nodeIndex}-${descriptor.key}`
  const descriptionId = descriptor.description ? `${id}-description` : undefined
  const errorId = issue ? `${id}-error` : undefined
  const describedBy = [descriptionId, errorId].filter(Boolean).join(' ') || undefined
  const title = displayTitle(descriptor)
  const step = stepFor(descriptor)

  return (
    <div class={`generator-field${issue ? ' is-invalid' : ''}`} data-param-key={descriptor.key}>
      <div class="generator-field-head">
        <label class="generator-field-label" for={id}>
          {title}
        </label>
        {modified ? (
          <span class="generator-modified" title="Changed from the loaded value" aria-label="changed" />
        ) : null}
      </div>
      <FieldControl
        id={id}
        descriptor={descriptor}
        control={control}
        value={value}
        step={step}
        disabled={disabled}
        describedBy={describedBy}
        invalid={issue !== null}
        onValue={onValue}
      />
      {descriptor.description ? (
        <p id={descriptionId} class="generator-field-description" title={descriptor.description}>
          {descriptor.description}
        </p>
      ) : null}
      {issue ? (
        <p id={errorId} class="generator-field-error" role="alert">
          {issue.message}
        </p>
      ) : null}
    </div>
  )
}

interface FieldControlProps {
  id: string
  descriptor: TenonParameterDescriptor
  control: ReturnType<typeof controlFor>
  value: TenonScalar | undefined
  step: number
  disabled: boolean
  describedBy?: string
  invalid: boolean
  onValue(value: TenonScalar): void
}

function FieldControl(props: FieldControlProps) {
  const { id, descriptor, control, value, step, disabled, describedBy, invalid, onValue } = props
  const unit = descriptor.unit ? <span class="generator-unit">{descriptor.unit}</span> : null

  if (control === 'range') {
    const minimum = descriptor.minimum ?? 0
    const maximum = descriptor.maximum ?? 1
    const numeric = typeof value === 'number' ? value : minimum
    return (
      <div class="generator-range-row">
        <input
          id={id}
          type="range"
          min={minimum}
          max={maximum}
          step={step}
          value={numeric}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onInput={(event) => onValue(normalizeNumber(event.currentTarget.valueAsNumber, step))}
        />
        <input
          class="generator-number"
          type="number"
          min={minimum}
          max={maximum}
          step={step}
          value={numeric}
          disabled={disabled}
          aria-label={`${displayTitle(descriptor)} value`}
          onInput={(event) => {
            const next = event.currentTarget.valueAsNumber
            if (Number.isFinite(next)) onValue(next)
          }}
          onBlur={(event) => {
            const next = event.currentTarget.valueAsNumber
            if (Number.isFinite(next)) onValue(normalizeNumber(next, step))
          }}
        />
        {unit}
      </div>
    )
  }

  if (control === 'number') {
    return (
      <div class="generator-number-row">
        <input
          id={id}
          class="generator-number"
          type="number"
          step={step}
          value={typeof value === 'number' ? value : ''}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onInput={(event) => {
            const next = event.currentTarget.valueAsNumber
            if (Number.isFinite(next)) onValue(next)
          }}
          onBlur={(event) => {
            const next = event.currentTarget.valueAsNumber
            if (Number.isFinite(next)) onValue(normalizeNumber(next, step))
          }}
        />
        {unit}
      </div>
    )
  }

  if (control === 'select') {
    const options = descriptor.enum ?? []
    const selected = options.findIndex((option) => option === value)
    return (
      <select
        id={id}
        class="generator-select"
        value={selected === -1 ? '' : String(selected)}
        disabled={disabled}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        onChange={(event) => {
          const index = Number(event.currentTarget.value)
          const next = options[index]
          if (next !== undefined) onValue(next)
        }}
      >
        {selected === -1 ? <option value="">Select…</option> : null}
        {options.map((option, index) => (
          <option key={`${index}:${String(option)}`} value={String(index)}>
            {String(option)}
          </option>
        ))}
      </select>
    )
  }

  if (control === 'color') {
    return (
      <ColorField
        id={id}
        value={typeof value === 'string' ? value : '#000000'}
        disabled={disabled}
        describedBy={describedBy}
        invalid={invalid}
        onValue={onValue}
      />
    )
  }

  if (control === 'toggle') {
    return (
      <label class="generator-switch">
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(event) => onValue(event.currentTarget.checked)}
        />
        <span class="generator-switch-track" aria-hidden="true" />
        <span class="generator-switch-label">{value === true ? 'On' : 'Off'}</span>
      </label>
    )
  }

  return (
    <input
      id={id}
      class="generator-text"
      type="text"
      value={typeof value === 'string' ? value : ''}
      disabled={disabled}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      onInput={(event) => onValue(event.currentTarget.value)}
    />
  )
}

interface ColorFieldProps {
  id: string
  value: string
  disabled: boolean
  describedBy?: string
  invalid: boolean
  onValue(value: string): void
}

function ColorField({ id, value, disabled, describedBy, invalid, onValue }: ColorFieldProps) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const normalized = /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : '#000000'
  return (
    <div class="generator-color-row">
      <input
        id={id}
        type="color"
        value={normalized}
        disabled={disabled}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        onInput={(event) => {
          const next = event.currentTarget.value.toLowerCase()
          setText(next)
          onValue(next)
        }}
      />
      <input
        class="generator-color-code"
        type="text"
        value={text}
        disabled={disabled}
        aria-label="Colour hex value"
        spellcheck={false}
        onInput={(event) => {
          const next = event.currentTarget.value
          setText(next)
          if (/^#[0-9a-f]{6}$/i.test(next)) onValue(next.toLowerCase())
        }}
        onBlur={() => {
          if (!/^#[0-9a-f]{6}$/i.test(text)) setText(value)
          else setText(text.toLowerCase())
        }}
      />
    </div>
  )
}

function SourceDetails({ state, payload }: { state: GeneratorUiState; payload: TenonPayload | null }) {
  const generatorDefinition = payload?.generator
  const provenance = payload?.provenance
  const imports = Object.entries(generatorDefinition?.imports ?? {})
  return (
    <details class="generator-source">
      <summary>Source &amp; licence</summary>
      <dl class="generator-source-grid">
        <div>
          <dt>Format</dt>
          <dd>
            {generatorDefinition
              ? `${generatorDefinition.format} v${generatorDefinition.formatVersion}`
              : 'unknown'}
          </dd>
        </div>
        <div>
          <dt>Entry</dt>
          <dd>
            <code>{generatorDefinition?.entry ?? 'unknown'}</code>
          </dd>
        </div>
        <div>
          <dt>ABI</dt>
          <dd>
            {generatorDefinition
              ? `${generatorDefinition.abi?.input?.kind ?? '?'} → ${generatorDefinition.abi?.output?.kind ?? '?'}`
              : 'unknown'}
          </dd>
        </div>
        <div>
          <dt>Runtime</dt>
          <dd>{state.instance.runtime}</dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>{state.instance.sourceKind === 'inline' ? 'embedded in this file' : state.instance.sourceKind === 'url' ? generatorDefinition?.url ?? 'URL' : 'missing'}</dd>
        </div>
        <div>
          <dt>SHA-256</dt>
          <dd>
            <code class="generator-hash">{generatorDefinition?.sha256 ?? 'missing'}</code>
          </dd>
        </div>
        {state.instance.licenseName ? (
          <div>
            <dt>Licence</dt>
            <dd>{state.instance.licenseName}</dd>
          </div>
        ) : null}
        {provenance?.assetId ? (
          <div>
            <dt>Asset</dt>
            <dd>{provenance.assetId}</dd>
          </div>
        ) : null}
        {provenance?.url ? (
          <div>
            <dt>Provenance</dt>
            <dd class="generator-url">{provenance.url}</dd>
          </div>
        ) : null}
        {imports.length > 0 ? (
          <div class="generator-imports">
            <dt>Imports</dt>
            <dd>
              {imports.map(([specifier, url]) => (
                <span key={specifier}>
                  <code>{specifier}</code> → {url}
                </span>
              ))}
            </dd>
          </div>
        ) : null}
      </dl>
      {state.instance.sourceKind === 'inline' ? (
        <p class="generator-source-warning">
          The generator source is embedded in this file. Only run it if you trust the file and its
          licence allows it.
        </p>
      ) : null}
      {state.sourceText ? (
        <div class="generator-source-text">
          <p>{state.sourceTruncated ? 'Source (truncated for display)' : 'Source'}</p>
          <pre>{state.sourceText}</pre>
        </div>
      ) : (
        <p class="generator-source-note">
          The source is fetched and verified only when you preview. The file's import-map URLs are
          not fetched; this plugin supplies three.js {state.instance.runtime.replace('three ', '')} locally.
        </p>
      )}
    </details>
  )
}

function ConsentDialog({
  consent,
  onCancel,
  onRun,
}: {
  consent: GeneratorConsent
  onCancel(): void
  onRun(): void
}) {
  return (
    <div class="generator-consent" role="dialog" aria-modal="true" aria-labelledby="generator-consent-title">
      <div class="generator-consent-card">
        <h3 id="generator-consent-title">Run this generator?</h3>
        <p class="generator-consent-intro">
          {consent.kind === 'inline'
            ? 'The source is embedded in this file.'
            : `The source will be fetched from ${consent.origin}.`}
        </p>
        <dl class="generator-consent-grid">
          <div>
            <dt>Source</dt>
            <dd>{consent.origin}</dd>
          </div>
          <div>
            <dt>SHA-256</dt>
            <dd>
              <code class="generator-hash">{consent.expectedSha256}</code>
            </dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>{consent.runtime}</dd>
          </div>
          {consent.licenseName ? (
            <div>
              <dt>Licence</dt>
              <dd>{consent.licenseName}</dd>
            </div>
          ) : null}
          {consent.provenanceTitle ? (
            <div>
              <dt>Asset</dt>
              <dd>{consent.provenanceTitle}</dd>
            </div>
          ) : null}
          {consent.sourceSize !== undefined ? (
            <div>
              <dt>Size</dt>
              <dd>{Math.ceil(consent.sourceSize / 1024)} KB</dd>
            </div>
          ) : null}
        </dl>
        <p class="generator-consent-note">
          Generators run in a sandbox with no network access. Only run source you trust; the
          plugin verifies the hash but cannot make arbitrary code safe.
        </p>
        <div class="generator-consent-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" class="generator-primary" onClick={onRun}>
            Run generator
          </button>
        </div>
      </div>
    </div>
  )
}
