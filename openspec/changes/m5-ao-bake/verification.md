# M5 verification

Date: 2026-12-01.

## Dependency and build

- Plugin version bumped to `0.3.0` in `plugin/package.json` and
  `plugin/public/exo-manifest.json`; `plugin.test.ts` pins it.
- `npm ls lightmap-studio --workspace plugin` → `lightmap-studio@0.2.0`.
- Published `0.2.0` types inspected: `UnwrappedObject.xref`,
  `degenerateTriangleCount`, `AtlasMetadata.padding`, and the
  `atlas.padding` bake input are present.
- `npm run build --workspace plugin` → success.
- Emitted assets include `assets/lightmapper-*.wasm` (44.68 kB) and
  `assets/xatlas-*.wasm` (173.40 kB); both are referenced by the bundle.

## Unit and type gates

- `npm run typecheck --workspace plugin` → success.
- `npm test --workspace plugin` → 28 files, 220 tests passed (2026-12-01).
- New coverage:
  - `ao-bake.test.ts`: world extraction, normal fallback, triangle filtering,
    `TEXCOORD_1` policy, core and extension texture conflicts, bakeability.
  - `ao-png.test.ts`: AO float conversion, stored-deflate round trip, PNG
    chunks/CRC/IHDR and row pixels.
  - `ao-apply.test.ts`: xref attribute copy, morph targets, material
    splitting, per-instance mesh cloning, stale AO disposal, `.gltf` fixture
    embedding and GLB round trip.
  - `revisions.test.ts`: bake/save revision snapshots.
  - `app.test.tsx`: eligible, read-only, unresolved, running/cancel and result
    states for the AO section.
  - `serialization.test.ts`: embedded `.gltf` save and unresolved-refusal.

## Headless bake/export smoke

Built `plugin/vite.ao-smoke.config.ts` into a static bundle and ran it in
`chrome-headless-shell` 131 with ANGLE SwiftShader on the verification
server. The page builds an L-shaped room document, runs the real
extract → `lightmap-studio.bake()` → apply → serialize path, and asserts the
output structure.

Result:

```json
{"ok":true,"atlas":"580x388","triangles":4,"dropped":0,"charts":2,"uvSet":1,"glbBytes":229500,"gltfBytes":307127,"images":2}
```

Assertions covered: `occlusionTexture.texCoord === 1`, `TEXCOORD_0` and
`TEXCOORD_1` present on every baked primitive, at least two embedded images
in the GLB, a successful reopen of the saved GLB with AO still on
`TEXCOORD_1`, and data URIs for every buffer/image in the embedded `.gltf`
save.

## Deployment

- Commit `e9e6a5f` pushed to `main`; workflow
  [46650668534](https://github.com/mode777/exo-gltf/actions/runs/46650668534)
  completed successfully (build, local e2e, deploy, deployed e2e).
- `https://mode777.github.io/exo-gltf/exo-manifest.json` now reports `0.3.0`.
- The deployed editor bundle references both wasm assets and both return
  HTTP 200:
  - `/exo-gltf/assets/lightmapper-D9OG6KBx.wasm`
  - `/exo-gltf/assets/xatlas-Ck2pTTeT.wasm`

## 2026-12-02 follow-up — texel-density atlas

- `npm ls lightmap-studio --workspace plugin` → `lightmap-studio@0.3.0`.
- Published `0.3.0` types inspected: `BakeInput.atlas.texelsPerUnit`,
  `UnwrapOptions.texelsPerUnit`, `AtlasMetadata.texelsPerUnit`, `maxSize` and
  the preset densities are present; `size` and `texelsPerUnit` are mutually
  exclusive.
- `npm run typecheck --workspace plugin` → success.
- `npm test --workspace plugin` → 32 files, 240 tests passed (2026-12-02).
  New coverage: `ao-ui.test.ts` (density normalization, default and reset
  preservation) and `panel-app.test.tsx` (density input dispatches the
  intent, result summary shows the effective density).
- `npm run build --workspace plugin` → success. Editor bundle 938.17 kB
  minified / 258.34 kB gzip; both wasm assets still emitted
  (`lightmapper-D9OG6KBx.wasm` 44.68 kB, `xatlas-Ck2pTTeT.wasm` 173.40 kB).
- Headless bake/export smoke on the verification server (chrome-headless-shell
  131, ANGLE SwiftShader), built with `vite.ao-smoke.config.ts`:

  ```json
  {"ok":true,"atlas":"120x68","texelsPerUnit":16,"triangles":4,"dropped":0,"charts":2,"uvSet":1,"glbBytes":12280,"gltfBytes":17507,"images":2}
  ```

  The atlas is now rectangular and density-derived rather than a fixed
  512/1024 square; the smoke reaches `scene.atlas.texelsPerUnit === 16`, and
  the `occlusionTexture`/`TEXCOORD_1`/embedded-resource assertions still pass.

- `https://mode777.github.io/exo-gltf/exo-manifest.json` reports `0.6.0`;
  `panel.html` is served with HTTP 200, its panel bundle contains the
  **Texels/unit** control, and both wasm assets return HTTP 200.

### Release

- Plugin version bumped to `0.6.0` in `plugin/package.json`, the public
  manifest, the lockfile and `plugin.test.ts`.
- Commit `9066509` pushed to `main`; workflow
  [46854350058](https://github.com/mode777/exo-gltf/actions/runs/46854350058)
  completed successfully:
  - build: 32 files / 240 tests and production build — pass
  - e2e-local: full suite against the local build — pass
  - deploy: GitHub Pages — pass
  - e2e-deployed: full suite against the deployed build — pass
- `https://mode777.github.io/exo-gltf/exo-manifest.json` reports `0.6.0`;
  `panel.html` is served with HTTP 200, its panel bundle contains the
  **Texels/unit** control, and both wasm assets return HTTP 200.

### Padding follow-up (released with `uv-atlas-view`)

The fixed 8-texel chart padding dominated low-density bakes. Measured on
`DamagedHelmet.glb` (843 charts):

| padding | 4 texels/unit | 16 texels/unit |
|---|---|---|
| 0 | 120×124 | 172×168 |
| 1 | 138×138 | 222×226 |
| 2 | 248×252 | 300×304 |
| 4 | 380×384 | 432×436 |
| 8 | 644×644 | 692×696 |

The AO section now exposes **Padding** (0–32, default 8) and reports
padding/utilization in the result. `atlas-density.test.ts` verifies that lower
padding or density shrinks a many-chart atlas, including padding 0; the panel
tests cover the control and summary. xatlas defines padding as whole texels, so
0 and 1 are the tightest options. Released as plugin `0.7.0`; the 0/1 additions
follow in `0.7.1`, deployed in workflow 46866699872.

## Not yet verified

- Manual AO interaction in the deployed Exo shell on a real workspace asset
  (the deployed e2e suite covers preview, explorer, relink and TENON flows but
  has no AO-specific browser test).
- Browser performance on large assets; the smoke uses a four-triangle scene.
- Instance/skin behavior in a real viewer beyond the synthetic unit coverage.
