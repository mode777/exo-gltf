/** Preact root for the shell-owned side panel. */

import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import {
  AO_PADDING_OPTIONS,
  AO_TEXELS_PER_UNIT_MAX,
  AO_TEXELS_PER_UNIT_MIN,
  ao,
  aoAvailability,
  formatAoTexelsPerUnit,
  normalizeAoTexelsPerUnit,
  type AoQuality,
} from './ao-ui'
import type { ExplorerEntry } from './explorer-model'
import { GeneratorPanel } from './generator-panel'
import { generator, generatorCatalog } from './generator-ui'
import { generatorForNode } from './generators'
import {
  expandedGroups,
  groupEntries,
  loadingGroups,
  manualEntryUri,
  panel,
  panelActions,
  panelAvailable,
  panelError,
  pendingUri,
  selectEntry,
  selection,
  toggleGroup,
} from './panel-state'
import type { PanelExplorerGroup, PanelRepairItem } from './panel-protocol'

export function mountPanel(root: HTMLElement): void {
  render(<PanelApp />, root)
}

function PanelApp() {
  const snapshot = panel.value
  const generatorState = generator.value
  if (!panelAvailable.value) {
    return (
      <div class="panel-app panel-empty-state">
        <p>Open a glTF or GLB file to see its structure.</p>
      </div>
    )
  }
  if (!snapshot) {
    return (
      <div class="panel-app panel-empty-state">
        <p>Waiting for the glTF editor…</p>
      </div>
    )
  }
  return (
    <div class="panel-app" data-phase={snapshot.phase}>
      {panelError.value ? (
        <p class="panel-error" role="status" data-panel-error>
          {panelError.value}
        </p>
      ) : null}
      <aside class={`sidebar${generatorState ? ' is-generator' : ''}`}>
        {generatorState ? (
          <GeneratorPanel />
        ) : (
          <>
            <Repairs />
            <AoBake />
            <Explorer />
            <Inspector />
          </>
        )}
      </aside>
    </div>
  )
}

function Repairs() {
  const snapshot = panel.value
  const model = snapshot?.repairs ?? null
  if (!snapshot?.documentEditable || model === null) return null
  const rows = model.filter((item) => item.status === 'missing' || item.relinked)
  if (rows.length === 0) return null
  return (
    <section class="repairs" aria-labelledby="repairs-heading" aria-label="Reference repairs">
      <h2 id="repairs-heading">Reference repairs</h2>
      <ul class="repair-list">
        {rows.map((item) => (
          <RepairRow key={item.id} item={item} />
        ))}
      </ul>
    </section>
  )
}

function baseName(uri: string): string {
  const index = uri.lastIndexOf('/')
  return index === -1 ? uri : uri.slice(index + 1)
}

function RepairRow({ item }: { item: PanelRepairItem }) {
  const pending = pendingUri.value !== null
  const busy = pendingUri.value === item.originalUri
  const manual = !panel.value?.pickerAvailable || manualEntryUri.value === item.originalUri
  return (
    <li
      class={`repair-row repair-row-${item.status}`}
      data-repair-uri={item.originalUri}
      data-status={item.status}
      data-relinked={item.relinked ? 'true' : 'false'}
    >
      <div class="repair-summary">
        <span class="repair-name">{baseName(item.uri)}</span>
        <span class="repair-kind">
          {item.kind}
          {item.relinked ? ' · relinked' : item.status === 'missing' ? ' · missing' : ''}
        </span>
      </div>
      <div class="repair-uri">{item.uri}</div>
      <div class="repair-actions">
        {panel.value?.pickerAvailable ? (
          <button
            type="button"
            data-action={item.relinked ? 'change' : 'relink'}
            disabled={pending}
            onClick={() => panelActions.current?.relink(item)}
          >
            {item.relinked ? 'Change…' : 'Relink…'}
          </button>
        ) : null}
        {item.relinked ? (
          <button
            type="button"
            data-action="revert"
            disabled={pending}
            onClick={() => panelActions.current?.revert(item)}
          >
            Revert
          </button>
        ) : null}
      </div>
      {manual ? <ManualEntry item={item} disabled={pending} /> : null}
      {busy ? <p class="repair-busy">Reading the replacement…</p> : null}
    </li>
  )
}

function ManualEntry({ item, disabled }: { item: PanelRepairItem; disabled: boolean }) {
  const [value, setValue] = useState('')
  return (
    <form
      class="repair-manual"
      onSubmit={(event) => {
        event.preventDefault()
        const path = value.trim()
        if (path.length === 0) return
        panelActions.current?.applyManual(item, path)
      }}
    >
      <input
        aria-label={`Workspace path for ${baseName(item.uri)}`}
        placeholder="path/to/file"
        value={value}
        disabled={disabled}
        onInput={(event) => setValue(event.currentTarget.value)}
      />
      <button
        type="submit"
        data-action="apply-manual"
        disabled={disabled || value.trim().length === 0}
      >
        Apply
      </button>
    </form>
  )
}

function AoTexelsPerUnitField({ value, disabled }: { value: number; disabled: boolean }) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText(String(value))
  }, [value])

  const commit = (input: HTMLInputElement) => {
    const normalized = normalizeAoTexelsPerUnit(Number(input.value))
    if (normalized === null) {
      setText(String(value))
      input.value = String(value)
      return
    }
    setText(String(normalized))
    input.value = String(normalized)
    if (normalized !== value) panelActions.current?.setAoTexelsPerUnit(normalized)
  }

  return (
    <label class="ao-density">
      <span>Texels/unit</span>
      <input
        data-ao-texels-per-unit
        type="number"
        min={AO_TEXELS_PER_UNIT_MIN}
        max={AO_TEXELS_PER_UNIT_MAX}
        step="1"
        title="Atlas density in texels per world unit (glTF meters)"
        value={text}
        disabled={disabled}
        onInput={(event) => setText(event.currentTarget.value)}
        onBlur={(event) => commit(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
    </label>
  )
}

function AoBake() {
  if (!panel.value?.documentEditable) return null
  const state = ao.value
  const availability = aoAvailability.value
  const busy = state.phase === 'baking'
  const percent = Math.round(Math.min(1, Math.max(0, state.progress)) * 100)
  return (
    <section class="ao-bake" aria-labelledby="ao-bake-heading" aria-label="Ambient occlusion">
      <h2 id="ao-bake-heading">Ambient occlusion</h2>
      <div class="ao-controls">
        <label class="ao-quality">
          <span>Quality</span>
          <select
            data-ao-quality
            value={state.quality}
            disabled={busy}
            onChange={(event) =>
              panelActions.current?.setAoQuality(event.currentTarget.value as AoQuality)
            }
          >
            <option value="draft">Draft</option>
            <option value="preview">Preview</option>
            <option value="final">Final</option>
          </select>
        </label>
        <AoTexelsPerUnitField value={state.texelsPerUnit} disabled={busy} />
        <label class="ao-padding">
          <span>Padding</span>
          <select
            data-ao-padding
            value={state.padding}
            disabled={busy}
            title="Chart padding in whole atlas texels (0–32); lower values can let dilation bleed"
            onChange={(event) =>
              panelActions.current?.setAoPadding(Number(event.currentTarget.value))
            }
          >
            {AO_PADDING_OPTIONS.map((padding) => (
              <option key={padding} value={padding}>
                {padding}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label
        class="ao-ground-plane"
        title="Bake contact darkening against a bake-only ground plane; it is never added to the document"
      >
        <input
          data-ao-ground-plane
          type="checkbox"
          checked={state.groundPlane}
          disabled={busy}
          onChange={(event) =>
            panelActions.current?.setAoGroundPlane(event.currentTarget.checked)
          }
        />
        <span>Ground plane</span>
      </label>
      <div class="ao-actions">
        <button
          type="button"
          data-action="bake-ao"
          disabled={!availability.enabled || busy}
          onClick={() => panelActions.current?.bakeAo()}
        >
          {busy ? 'Baking…' : 'Bake AO'}
        </button>
      </div>
      <p class="ao-hint">
        Padding is reserved around every chart. 0–2 gives the smallest atlases
        but can let AO dilation bleed across charts.
      </p>
      {busy ? (
        <div class="ao-progress">
          <progress data-ao-progress max={1} value={state.progress}>
            {percent}%
          </progress>
          <span>{percent}%</span>
          <button type="button" data-action="cancel-ao" onClick={() => panelActions.current?.cancelAo()}>
            Cancel
          </button>
        </div>
      ) : null}
      {!availability.enabled && !busy ? (
        <p class="ao-reason" data-ao-reason>
          {availability.reason ?? 'Ambient occlusion is unavailable for this document.'}
        </p>
      ) : null}
      {state.result ? (
        <div class="ao-result-block">
          <p class="ao-result" data-ao-result>
            {formatAoTexelsPerUnit(state.result.texelsPerUnit)} texels/unit ·{' '}
            {state.result.width}×{state.result.height} atlas · padding {state.result.padding} ·{' '}
            {Math.round(state.result.utilization * 100)}% used · {state.result.triangles}{' '}
            triangles · {state.result.charts} charts · TEXCOORD_{state.result.uvSet}
            {state.result.groundPlane ? ' · ground plane' : ''}
            {state.result.droppedTriangles > 0
              ? ` · ${state.result.droppedTriangles} dropped triangles`
              : ''}
            {state.result.skippedPrimitives > 0
              ? ` · ${state.result.skippedPrimitives} skipped primitives`
              : ''}
          </p>
          <button
            type="button"
            data-action="show-atlas"
            onClick={() => panelActions.current?.showAtlas()}
          >
            View atlas
          </button>
        </div>
      ) : null}
      {state.result && state.result.charts > 100 && state.result.padding > 1 ? (
        <p class="ao-hint" data-ao-padding-hint>
          {state.result.charts} charts with padding {state.result.padding} dominate this
          atlas; lowering padding — 0 and 1 are available — may shrink it.
        </p>
      ) : null}
      {state.error ? (
        <p class="ao-error" role="status">
          {state.error}
        </p>
      ) : null}
    </section>
  )
}

function Explorer() {
  const model = panel.value?.explorer ?? null
  return (
    <section class="explorer" aria-labelledby="explorer-heading">
      <h2 id="explorer-heading">Structure</h2>
      {model === null ? (
        <p class="explorer-empty">The document structure is unavailable.</p>
      ) : model.isEmpty ? (
        <p class="explorer-empty">
          No structure to explore. The document defines no scenes, nodes, meshes, materials,
          textures, animations, skins or extensions.
        </p>
      ) : (
        <ul class="tree" role="tree" aria-label="Document structure">
          {model.groups.map((group) => (
            <TreeGroup key={group.id} group={group} />
          ))}
        </ul>
      )}
    </section>
  )
}

function TreeGroup({ group }: { group: PanelExplorerGroup }) {
  const expanded = expandedGroups.value.has(group.id)
  const entries = groupEntries.value[group.id]
  const loading = loadingGroups.value.has(group.id)
  return (
    <li
      class="tree-group"
      role="treeitem"
      aria-expanded={expanded}
      aria-selected={false}
      data-group={group.id}
    >
      <button
        type="button"
        class="tree-row tree-group-row"
        aria-expanded={expanded}
        onClick={() => toggleGroup(group.id)}
      >
        <span class="tree-twisty" aria-hidden="true">
          {expanded ? '▾' : '▸'}
        </span>
        <span class="tree-name">{group.label}</span>
        <span class="tree-count">{group.count}</span>
        {group.hasMissing ? <span class="badge badge-missing">missing</span> : null}
      </button>
      {expanded ? (
        <ul class="tree-children" role="group">
          {loading && !entries ? <li class="explorer-empty">Loading…</li> : null}
          {entries?.map((entry) => <TreeEntry key={entry.id} entry={entry} />)}
        </ul>
      ) : null}
    </li>
  )
}

function TreeEntry({ entry }: { entry: ExplorerEntry }) {
  const selected = selection.value?.id === entry.id
  return (
    <li
      class={`tree-entry${selected ? ' is-selected' : ''}`}
      role="treeitem"
      aria-selected={selected}
      data-entry-id={entry.id}
      data-kind={entry.kind}
    >
      <button
        type="button"
        class="tree-row"
        aria-selected={selected}
        onClick={() => selectEntry(entry)}
      >
        <span class="tree-name">{entry.label}</span>
        <span class="tree-detail">{entry.detail}</span>
        {entry.generator ? <span class="badge badge-generator">generator</span> : null}
        {entry.status === 'missing' ? <span class="badge badge-missing">missing</span> : null}
      </button>
    </li>
  )
}

function repairItemFor(entry: ExplorerEntry): PanelRepairItem | null {
  if (!entry.uri) return null
  const items = panel.value?.repairs
  if (!items) return null
  return (
    items.find((item) => item.uri === entry.uri || item.originalUri === entry.uri) ?? null
  )
}

function Inspector() {
  const snapshot = panel.value
  const entry = selection.value
  const repairItem = entry === null ? null : repairItemFor(entry)
  const pending = pendingUri.value !== null
  const generatorInstance =
    entry === null
      ? null
      : generatorForNode(
          generatorCatalog.value,
          entry.kind === 'node' ? entry.index : (entry.nodeIndex ?? -1),
        )
  return (
    <section class="inspector" aria-labelledby="inspector-heading" aria-label="Inspector">
      <h2 id="inspector-heading">Inspector</h2>
      {entry === null ? (
        <p class="explorer-empty">Select an entry to see its details.</p>
      ) : (
        <div class="inspector-body" data-entry-id={entry.id}>
          <dl>
            <div class="inspector-row">
              <dt>Kind</dt>
              <dd>{entry.kind}</dd>
            </div>
            <div class="inspector-row">
              <dt>Name</dt>
              <dd>{entry.label}</dd>
            </div>
            <div class="inspector-row">
              <dt>Index</dt>
              <dd>{entry.index}</dd>
            </div>
            {entry.details.map((detail) => (
              <div key={detail.label} class="inspector-row">
                <dt>{detail.label}</dt>
                <dd>{detail.value}</dd>
              </div>
            ))}
          </dl>
          {entry.status ? (
            <p class={`status status-${entry.status}`}>
              {entry.status === 'missing' ? 'Missing' : 'Resolved'}
            </p>
          ) : null}
          {generatorInstance ? (
            <div class="inspector-actions">
              <button
                type="button"
                data-action="open-generator"
                onClick={() => panelActions.current?.openGenerator(generatorInstance.nodeIndex)}
              >
                Tweak parameters
              </button>
            </div>
          ) : null}
          {repairItem !== null && snapshot?.documentEditable ? (
            <div class="inspector-actions" data-repair-uri={repairItem.originalUri}>
              {snapshot.pickerAvailable ? (
                <button
                  type="button"
                  data-action={repairItem.relinked ? 'change' : 'relink'}
                  disabled={pending}
                  onClick={() => panelActions.current?.relink(repairItem)}
                >
                  {repairItem.relinked ? 'Change…' : 'Relink…'}
                </button>
              ) : (
                <p class="explorer-empty">Enter a workspace path in Reference repairs.</p>
              )}
              {repairItem.relinked ? (
                <button
                  type="button"
                  data-action="revert"
                  disabled={pending}
                  onClick={() => panelActions.current?.revert(repairItem)}
                >
                  Revert
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
