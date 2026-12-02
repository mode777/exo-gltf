# Proposal

## Why

The AO bake integrates sky visibility from document geometry only. It has no
knowledge of the preview ground plane (D-28), so contact areas bake brighter
than the grounded preview suggests. Adding a real plane to the document is not
acceptable: it would appear in the explorer, preview and saved file, and would
consume atlas space. `lightmap-studio@0.4.0` now exposes first-class
`BakeInput.occluders`, which makes a bake-only ground plane supported API
rather than an emitter workaround.

## What Changes

- Add a **Ground plane** checkbox to the Ambient occlusion section, unchecked
  by default. When enabled, the bake passes a synthetic world-space ground quad
  as `BakeInput.occluders` so the lower hemisphere is blocked and contact
  darkening appears in the AO texture.
- Derive the quad from the bake plan's world-space bounds using the preview
  plane's placement rule: just below the lowest point, centred on the asset and
  large enough to cover the lower hemisphere. The quad is bake-only; it is
  never added to the document, explorer, 3D preview or saved output.
- Exclude the quad from the atlas, chart count, utilization, effective texel
  density, `litObjects`, baked primitive/triangle counts and the existing
  write-back contract.
- Show in the AO result summary whether the completed bake included the ground
  plane, so the displayed result is not confused with the current checkbox.
- Upgrade `lightmap-studio` to `^0.4.0` and use the published `occluders` API;
  do not retain the zero-radiance emitter workaround.
- Keep the option preview-and-bake-only: no manifest, permission, consent,
  document-extension or save-format change.

Out of scope: user-controlled ground height/tilt/size, occluder albedo or
light bounce, baking the ground into the document, per-document persistence of
the setting, and changing the preview ground plane itself.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `gltf-ao-bake`: the bake can optionally include a bake-only ground plane as
  occlusion geometry without changing the baked document, atlas or counts.

## Impact

- `plugin/package.json`, root lockfile: `lightmap-studio@^0.4.0`.
- `plugin/src/ao-bake.ts`: derive the ground occluder from plan bounds.
- `plugin/src/ao-studio.ts`: pass `occluders` to `bake()`.
- `plugin/src/ao-ui.ts`, `editor.ts`: setting, validation and result summary.
- `plugin/src/panel-app.tsx`, `panel-protocol.ts`, `panel.ts`, `styles.css`:
  checkbox and intent.
- Unit tests, the AO smoke bake and the panel e2e; `plugin/README.md`,
  `docs/decisions.md` (D-37) and `docs/roadmap.md`.
- No new runtime dependency beyond the `lightmap-studio` upgrade.
