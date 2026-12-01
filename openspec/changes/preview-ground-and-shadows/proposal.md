# Proposal

## Why

The preview lights the asset with an environment map, a hemisphere light and
one directional light, but the directional light casts no shadows and there
is no ground beneath the asset. Assets therefore appear to float, and scale,
orientation and surface contact are harder to read than they need to be.

## What Changes

- Add a theme-aware ground plane just below the asset's bounding box.
- Enable renderer shadow maps (`PCFSoftShadowMap`) and make the existing key
  directional light cast shadows, with an orthographic frustum sized from
  the asset bounds.
- Opt loaded meshes and transient generator-preview meshes into casting and
  receiving shadows.
- Keep the stage preview-only: no document, explorer, save, permission or
  consent behavior changes.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

- `gltf-preview`: the interactive preview gains a grounded stage with
  contact shadows and a theme-aware ground color.

## Impact

- `plugin/src/viewport.ts` and `plugin/src/viewport.test.ts`.
- `docs/decisions.md` (D-28) and `plugin/README.md`.
- No new dependency, manifest permission, editor entry or save behavior.
