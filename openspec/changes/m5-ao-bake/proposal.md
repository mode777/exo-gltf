# Proposal

## Why

glTF 2.0 already has a standard destination for baked ambient occlusion: a
material `occlusionTexture` sampled with a second UV set. exo-gltf currently
previews and repairs such files but cannot produce that texture, so assets
without author-time AO still rely on renderer approximations. The sibling
`lightmap-studio` library already bakes AO into a shared xatlas atlas and its
showcase exports a glTF `occlusionTexture`; this change brings that capability
into the editor.

## What Changes

- Add an **Ambient occlusion** sidebar section with a quality preset and a
  **Bake AO** action; progress and the result summary stay in the panel.
- Extract baked-world-space geometry from the parsed glTF document, unwrap it
  with `lightmap-studio`, bake AO against a uniform white sky (one bounce), and
  write the result back as a normal glTF `occlusionTexture` sampled on
  `TEXCOORD_1`.
- Duplicate vertices only where the new atlas requires it: rebuild the baked
  primitive's attributes through `UnwrappedObject.xref` and preserve existing
  `TEXCOORD_0`, colours, skin data, tangents, indices and morph targets.
- Embed the generated AO image (and, for a `.gltf`, the rewritten buffers) in
  the saved document so the result is self-contained in one file.
- Mark the document dirty after baking, refresh the explorer/preview, and use
  the existing save contract. The AO remains an ordinary document edit.
- Bake settings default to the `preview` preset, a 16-texels-per-unit atlas
  density, 8-texel chart padding and one bounce; the preset, density and chart
  padding are selectable (`draft`, `preview`, `final`; 0.1–512 texels/unit;
  0–32 texels of padding).
- Refuse to bake while external references are unresolved or the document is
  read-only, refuse when another texture already occupies `TEXCOORD_1`, and
  refuse to relink (which reparses the source) while an unsaved bake would be
  lost.

## Capabilities

### New Capabilities

- `gltf-ao-bake`: bake ambient occlusion for a glTF/GLB document, attach it as
  a standard occlusion texture on a second UV set, preview it, and save it
  inside the container.

### Modified Capabilities

<!-- None. The existing preview, explorer and relink requirements keep their
     behavior; the new capability adds the bake workflow and its save rule. -->

## Impact

- `lightmap-studio@^0.3.0` (and its `xatlas-wasm` / `lightmapper-wasm`
  assets) in `plugin/`. The published `0.3.0` build carries the `xref`,
  chart-padding, degenerate-triangle and texels-per-unit density support this
  change needs; no vendoring is required.
- New pure modules for AO input extraction, result application and PNG
  encoding, plus browser/WebGL bake orchestration.
- `plugin/src/editor.ts`: bake lifecycle, dirty tracking, preview refresh,
  relink guard and studio disposal.
- `plugin/src/app.tsx` + `styles.css`: sidebar controls and progress.
- `plugin/src/serialization.ts`: optional embedding of external resources for
  the `.gltf` save produced after a bake.
- `docs/decisions.md` and `docs/roadmap.md`: record the staged capability and
  the stack choice; the register remains authoritative.
- Tests: unit coverage for extraction, application, PNG encoding and embedded
  serialization; a headless bake gate on the verification server if the
  deployed-shell e2e cannot run locally.
