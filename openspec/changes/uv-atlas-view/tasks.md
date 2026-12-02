# Tasks

## 1. UV document model

- [x] 1.1 Implement `buildUvDocumentModel` in `plugin/src/uv-model.ts`: enumerate triangle primitives, all `TEXCOORD_n` sets, UV islands via index connectivity, unique boundary/internal edges, bounds/area/outside counts, textures and their material slots/UV sets.
- [x] 1.2 Cover multiple UV sets, multiple islands, missing UVs, missing textures and AO slot discovery in `uv-model.test.ts`.

## 2. UV view surface

- [x] 2.1 Implement `UvView` in `plugin/src/uv-view.ts`: canvas 2D checkerboard, texture decode, colored chart boundaries and internal edges, zoom/pan/fit, UV-set and texture selectors, status and empty state.
- [x] 2.2 Add the `3D | UV` stage switch, UV host, view hint and CSS; keep the 3D viewport alive underneath.
- [x] 2.3 Wire the editor: lazy view creation, document/revision refresh, theme updates, disposal and `show-atlas` handling.
- [x] 2.4 Add jsdom coverage for controls, AO selection, atlas stats and disposal; add a stage toggle test.

## 3. AO padding and atlas entry point

- [x] 3.1 Add the AO padding state/control (2–32 texels, default 8), pass it to `lightmap-studio`, and report padding/utilization in the result.
- [x] 3.2 Add the **View atlas** action and `show-atlas` panel intent; open the UV view on the occlusion texture and its UV set.
- [x] 3.3 Update AO component/state tests for padding and the atlas action.

## 4. Verification and documentation

- [x] 4.1 Run typecheck, the full unit suite and the production build.
- [x] 4.2 Add and run a deployed-shell e2e check that switches a real GLB to the UV view, asserts UV stats and switches back.
- [x] 4.3 Record D-31/D-32/D-33, update the M5 padding requirement/design/tasks, `plugin/README.md`, `docs/roadmap.md` and `AGENTS.md`.
- [ ] 4.4 Release the change, verify the deployed panel/editor assets and record the workflow.

## Workflow follow-up

- Archive after review and sync the new capability into main specs.
