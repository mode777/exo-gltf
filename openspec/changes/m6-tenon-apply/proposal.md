# Proposal

## Why

A TENON generator preview can rebuild the wrapper subtree, but the result is
viewport-only: users cannot move the generated mesh and parameter values into
the open document. That blocks the natural next steps — bake AO on the new
geometry or write the model through Save/Save As — and forces them back to
the exporter.

## What Changes

- Add an **Apply to document** action to the generator panel. It is available
  only when the last successful preview matches the current draft values and
  the document is editable.
- Apply writes the generated subtree under the existing TENON wrapper node and
  updates `parameters.values` in the same step. The wrapper's name, transform,
  extras and every unknown payload field stay untouched.
- Apply is a document edit, not a save: the open document becomes dirty, the
  file on disk is unchanged, and the preview is rebuilt from the edited
  document. The generated mesh is then available to the AO bake, Save and
  Save As.
- Reuse the existing edit revision and save contract so an in-flight save
  cannot confirm a later apply, and so relinking is refused while applied
  changes are unsaved.
- A `.gltf` save after apply embeds the generated buffers/images as data URIs
  (the same self-contained rule the AO bake already uses); a GLB save keeps
  them in the binary chunk.
- Apply failures (invalid values, generated scene without exactly one root,
  payload changed while previewing, serialization failure) leave the open
  document, dirty state and save baseline untouched.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `gltf-generator-panel`: adds the Apply action, its eligibility rules,
  document mutation and dirty/save lifecycle. The preview-only requirement is
  clarified to cover previews before Apply.
- `gltf-preview`: the save contract and external-change handling now say
  "document edit" instead of only "reference edit", so an applied generator is
  included.
- `gltf-reference-tweaks`: relinking is refused while an applied generator (or
  AO bake) is unsaved, because reparsing the source would discard it.

## Impact

- New `tenon-apply` module using `@gltf-transform/functions` (`cloneDocument`,
  `copyToDocument`, `prune`, `unpartition`) to copy the generated root into a
  cloned document; no change to the document extension payload format.
- Editor orchestration, generator state/protocol, side-panel UI and styles.
- New unit tests for subtree/value application, atomic failure, `.gltf`
  embedding and AO bake-plan visibility; a new e2e apply → dirty → save flow.
- No manifest, permission, consent, sandbox or hosting change.
- Previews remain sandboxed and preview-only until Apply; generator execution
  still requires the first-run consent.
