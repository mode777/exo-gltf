# Proposal

## Why

`TENON_generator` is a draft glTF node extension that keeps a parametric
recipe — generator source, parameter schema, values, presets and provenance —
next to the baked mesh. Assets exported by Polyfork now carry it, but
exo-gltf treats the extension as unsupported: `@gltf-transform` drops the
payload on save and the editor marks the document read-only. Users can
neither inspect the recipe nor try new parameter values.

This change implements the consumer side of the extension: round-trip,
discovery, a parameter panel and a sandboxed preview rebuild. It deliberately
does not write parameter changes back to the file yet; that conformance-
sensitive apply/save step is a follow-up change.

## What Changes

- Register a `TENON_generator` document extension so the raw v1 payload
  round-trips through read and save and TENON-bearing documents stay
  editable.
- Parse and validate the v1 payload: generator format/ABI/runtime, SHA-256,
  source reference, parameter descriptors, values, presets, provenance and
  licence.
- Add a full-height generator panel with schema-driven controls, live
  validation, preset merging, reset/discard, provenance/licence/source
  disclosure and a first-run consent step.
- Discover generator instances in the structure explorer and through a stage
  pill, and frame the wrapper node from the explorer.
- Add an isolated preview runtime: the host fetches or reads the source,
  verifies the declared SHA-256, and runs it in a fresh opaque-origin iframe
  against a pinned local three.js `0.180.0` runtime with no network access,
  time and output limits, and a GLB transport.
- Swap only the generator wrapper's three.js children for a validated rebuild;
  keep the baked subtree until the new output is ready and restore it on
  failure or discard.
- Run the preview live after one explicit consent, debounced, with a Live
  toggle and an explicit retry; no execution on file open.
- Do not mutate the document from parameters in this change. Preview results
  do not mark the document dirty, saving returns the unchanged baseline, and
  the existing relink flow continues to work while preserving the payload.

## Capabilities

### New Capabilities

- `gltf-generator-panel`: recognises and round-trips the `TENON_generator`
  extension, discovers generator instances, validates and edits their
  parameters with presets and provenance, and rebuilds the preview in a
  sandboxed runtime.

### Modified Capabilities

- `gltf-structure-explorer`: the explorer gains a Generators group and
  generator-aware node entries, and generator selection frames the wrapper
  node.
- `gltf-preview`: the preview gains a sandboxed generator subtree replacement
  that keeps the baked output authoritative on failure and does not mark the
  document dirty.
- `gltf-reference-tweaks`: `TENON_generator` becomes a supported extension, so
  TENON documents are no longer read-only, and relinking preserves the
  generator payload.

## Impact

- New plugin modules for the extension, payload model, validation, sandbox
  host and panel; changes to the editor orchestration, explorer model, app
  layout, notices and viewport.
- New static sandbox page and vendored three.js `0.180.0` runtime
  (`three.module.min.js`, `three.core.min.js`, `GLTFExporter`, `BufferGeometryUtils`, about 820 KB)
  under `plugin/public/tenon-runtime/`.
- No new npm dependency in this change. The apply/save follow-up will need
  `@gltf-transform/functions`.
- Manifest version bump only; permissions, editor glob and consent surface
  stay unchanged.
- New synthetic test fixtures and e2e coverage; manual verification against a
  real Polyfork TENON export.
- `docs/decisions.md`, `docs/roadmap.md` and `AGENTS.md` status updated.
