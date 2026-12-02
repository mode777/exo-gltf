# Proposal

## Why

Lowering the AO texel density often barely shrinks the atlas. The cause is the
fixed 8-texel chart padding: on a mesh with hundreds of charts, every chart
reserves a 16-texel-wide margin, so the padding, not the surface area, sets the
atlas size floor. The plugin also has no way to inspect the packed charts or a
document's UV layout, so the user cannot see why an atlas is large or whether a
UV set is usable.

## What Changes

- Add a **Chart padding** control to the AO section (0–32 texels, default 8),
  pass it to `lightmap-studio`, and report the padding and utilization in the
  result summary. Padding is a whole-texel count in xatlas, so 0 and 1 are the
  tightest settings; fractional values are not supported.
- Add a **UV** view to the editor stage as an alternative to the 3D view:
  - a canvas rendering of the selected `TEXCOORD_n` layout over a selected
    texture, with UV islands/chart boundaries colored, zoom/pan and fit;
  - UV-set and texture selectors, texture dimensions and UV statistics;
  - texture formats the browser cannot decode still show the wireframe and a
    clear status.
- Add **View atlas** to the AO result summary; it opens the UV view on
  `TEXCOORD_1` with the baked AO texture and the atlas statistics.
- Keep both views preview-only: no document edit, save, permission or consent
  behavior changes.

## Capabilities

### New Capabilities

- `gltf-uv-view`: an alternative 2D editor view for UV layout and textures,
  including an AO atlas entry point.

### Modified Capabilities

<!-- None. The AO padding control is folded into the active m5-ao-bake change. -->

## Impact

- New `plugin/src/uv-model.ts` (pure document extraction), `uv-view.ts`
  (canvas renderer) and their tests.
- `plugin/src/stage.tsx`, `editor.ts`, `panel-app.tsx`, `panel-protocol.ts`,
  `panel-state.ts`, `panel.ts`, `styles.css`.
- `plugin/src/ao-ui.ts`, `ao-bake.ts`, `ao-studio.ts` for the padding control.
- `e2e/tests/preview.spec.ts` gains a UV-view smoke.
- `docs/decisions.md`, `docs/roadmap.md`, `plugin/README.md` and the M5 change
  documentation.
- No new npm dependency and no manifest change.
