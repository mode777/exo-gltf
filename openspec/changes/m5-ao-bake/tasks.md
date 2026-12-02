# Tasks

## 1. Dependency and build assets

- [x] 1.1 Install `lightmap-studio@^0.3.0` in `plugin/package.json`, refresh the root lockfile, and verify `npm ls lightmap-studio` resolves 0.3.0 with `xref`, padding, degenerate-triangle and texels-per-unit density support in its published types
- [x] 1.2 Run `npm run build --workspace plugin` and verify the emitted `dist/assets/` contains both `xatlas` and `lightmapper` wasm assets referenced by the bundle

## 2. Pure bake document model

- [x] 2.1 Implement `collectAoBakePlan` in `plugin/src/ao-bake.ts` covering scene traversal, world transforms, normals fallback, triangle filtering, `TEXCOORD_0`/attributes, instancing metadata, fixed `TEXCOORD_1` selection, the `TEXCOORD_1` collision guard and skipped-geometry reporting; verify with synthetic gltf-transform documents in `ao-bake.test.ts`
- [x] 2.2 Implement dependency-free grayscale PNG encoding and AO float→byte conversion in `plugin/src/ao-png.ts`; verify signature, IHDR, CRC, zlib stream and pixel rows with Node `zlib.inflateSync`
- [x] 2.3 Implement `applyAoBakeResult` with xref attribute copy, indices, morph targets, per-instance mesh cloning, material cloning for shared unbaked users, occlusion texture/info and stale-AO disposal; verify with synthetic documents and a round-trip through `serializeDocument`

## 3. Serialization and save contract

- [x] 3.1 Add opt-in `embedResources` to `serializeDocument` that turns writer buffer/image resources into data URIs for `.gltf` while leaving default saves untouched; verify with the box-textured fixture and a synthetic embedded save
- [x] 3.2 Update the save/relink flow in `editor.ts` for bake revisions, embedded-session saves, saved-baseline/source refresh, relink refusal while a bake is unsaved, and studio disposal; verify with unit tests for the revision helper and a manual/headless save check

## 4. Editor integration and UI

- [x] 4.1 Add the AO UI state/actions and sidebar section (quality select, texels-per-unit control, bake/cancel, progress, result and disabled reasons) in `app.tsx`/`styles.css`; verify with jsdom component tests for eligible, read-only, unresolved and running states
- [x] 4.2 Implement browser bake orchestration in `editor.ts`: eligibility, plan/apply, AbortController, progress throttling, notices, dirty/explorer refresh and preview reload; verify typecheck plus a headless bake smoke on the verification server

## 5. Verification and documentation

- [x] 5.1 Add fixtures/tests for a `.gltf` with external buffer and a GLB: bake, save, reopen and assert `occlusionTexture`, a second UV set, preserved `TEXCOORD_0` and embedded resources
- [x] 5.2 Run the full plugin gate (`npm run typecheck`, `npm test`, `npm run build`) and a headless bake/export verification; record evidence in the change
- [x] 5.3 Record D-20..D-27 in `docs/decisions.md`, add M5 to `docs/roadmap.md`, update `plugin/README.md` and the root `AGENTS.md` status, and verify the documented commands/settings match the code

## 6. Texel-density atlas (follow-up)

- [x] 6.1 Upgrade `lightmap-studio` to `^0.3.0` and switch `bakeAo` from `atlas.size` to `atlas.texelsPerUnit`, keeping 8-texel padding and one bounce
- [x] 6.2 Add the shell-panel **Texels/unit** control (default 16, 0.1–512), the `set-ao-texels-per-unit` intent, editor validation, and the effective density in the result summary; verify with jsdom and state tests
- [x] 6.3 Run typecheck, the full unit suite, the production build and the headless AO smoke; confirm the density-mode atlas reports the requested 16 texels/unit
- [x] 6.4 Add the **Padding** control (0–32 texels, default 8), pass it to `lightmap-studio`, and report padding and utilization in the result; document that per-chart padding sets a low-density size floor and that xatlas accepts whole texels only
- [x] 6.5 Add **View atlas** to the AO result and open the UV view on `TEXCOORD_1` with the occlusion texture (D-33 in `uv-atlas-view`)

## Workflow follow-up

- Archive the change after review and sync the new capability into main specs.
- Verify the GitHub Pages deployment emits the wasm assets and the deployed shell can bake and save.
