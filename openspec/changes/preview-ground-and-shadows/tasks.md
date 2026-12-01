# Tasks

## 1. Preview stage

- [x] 1.1 Add `createPreviewStage` to `plugin/src/viewport.ts`: theme-aware shadow-receiving ground at the asset's lowest point, asset-scaled shadow-casting directional key light aimed at the bounds center, and explicit resource disposal.
- [x] 1.2 Enable `PCFSoftShadowMap` on the renderer, opt loaded meshes and transient generator-preview meshes into casting/receiving shadows, update the ground color on theme changes, and skip the stage for empty payloads.

## 2. Tests and documentation

- [x] 2.1 Cover ground placement/rotation, theme colors, light aim and map size, full shadow-frustum coverage of the asset, mesh-only shadow flags, and stage disposal in `plugin/src/viewport.test.ts`.
- [x] 2.2 Run `typecheck`, the full unit suite and the production build; verify the ground and shadows visually in headless Chrome against the deployed shell for a GLB and a `.gltf` in dark and light themes.
- [x] 2.3 Record D-28 in `docs/decisions.md`, add the spec delta, and update `plugin/README.md`.

## Workflow follow-up

- [x] Bump the plugin to `0.4.0`, deploy it, and verify the deployed manifest and full e2e jobs (workflow 46661582127).
- Archive the change after review and sync the `gltf-preview` delta into the main spec.
