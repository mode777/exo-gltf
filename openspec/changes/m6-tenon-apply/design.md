# Design

## Context

See `proposal.md` — Why. The editor already owns a parsed
`@gltf-transform` document, a transient generator preview (validated GLB plus
values), a generic edit revision tracker used by the AO bake, and the save
queue. The side panel is a separate frame, so Apply is an intent sent to the
editor; the editor remains the only document writer.

The payload is a raw document extension (D-16). Any apply must update both the
baked subtree and `parameters.values` or the file becomes non-conformant. The
generated GLB is self-contained and has already passed `inspectTenonGlb`.

## Goals / Non-Goals

**Goals:**

- One atomic apply operation: generated subtree + values, or no change.
- Reuse the existing dirty/save/revision contract instead of a second flag.
- Keep the applied document available to AO, Save and Save As.
- Preserve the wrapper transform/name/extras and unknown payload fields.

**Non-Goals:**

- Saving automatically, auto-naming a file, or implementing Save As in the
  plugin (the shell owns paths and writes).
- Undo history or a revert-to-saved action inside the generator panel.
- Editing a generator's schema, source, presets or provenance.
- Applying to a read-only document or without a successful preview.

## Decisions

### Apply on a cloned document, then swap

`applyTenonOutput` parses the generated GLB into a temporary document, clones
the open document with `cloneDocument`, finds the wrapper by node index and
verifies its payload still equals the previewed payload, copies the generated
scene root with `copyToDocument`, replaces the wrapper children, sets the new
`parameters.values`, prunes orphaned resources and unpartitions buffers. The
editor serializes the candidate to GLB before swapping it in. Any failure
therefore leaves the live document, revision, dirty state and baseline
untouched.

Alternative: mutate the live document directly. Rejected because a late error
(serialization, unsupported extension, writer constraint) would leave a
half-applied edit with no reliable rollback.

### Apply uses the last successful preview

Apply is enabled only when the preview values equal the current draft. The
panel never silently applies stale geometry or runs a hidden rebuild; users
rebuild first when the draft changed. This keeps consent, hashing, sandbox
validation and the applied bytes tied to one preview.

### Values are written explicitly

The applied values are written to `parameters.values` rather than left as
descriptor defaults, so the stored payload exactly describes the baked mesh.
Copying and pruning preserve the rest of the raw payload, including unknown
fields.

### Apply joins the generic document revision

The existing bake revision tracker becomes a document revision tracker.
Apply and AO each increment it; a save captures the revision at request time
and confirms only that revision. This keeps a save that overlaps an apply
from clearing the dirty flag. Relink/revert are refused while the revision is
dirty because they reparse the source bytes.

### `.gltf` becomes self-contained after apply

The generated accessors are merged into the document buffer and may inherit an
external `.gltf` buffer URI. The plugin cannot write a sidecar, so apply sets
the same embed-resources mode the AO bake uses. Later `.gltf` saves use data
URIs; GLB saves keep the data in the binary chunk.

## Risks / Trade-offs

- **Clone cost on large assets** → Apply is an explicit one-shot action; the
  clone is short-lived and the alternative risks corrupting the open document.
- **Node indices change after pruning** → `applyTenonOutput` returns the
  wrapper's new index; the editor updates the open panel state from that
  instance instead of assuming the old index.
- **Generated codecs** → output inspection rejects extension names without a
  registered dependency-free handler before preview or apply, so the document
  path never writes accessors it cannot read.
- **Embedding a previously external `.gltf`** → the resulting save is larger
  and rewrites existing buffer URIs as data URIs. This is required for a
  complete file because the plugin cannot create sidecars; the panel notice
  states that the document is now unsaved/applied.
- **Unknown panel state after save** → the panel follows the shell's dirty
  signal in snapshots; after save it shows Applied rather than Applied —
  unsaved.

## Migration Plan

No migration. The manifest, permissions, consent surface and payload format
are unchanged. Existing TENON documents open as before; Apply is additive.
Rollback is a plugin version revert; saved files remain standard glTF with a
larger binary/text container.

## Open Questions

None.
