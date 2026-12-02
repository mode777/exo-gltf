# Verification

Date: 2026-12-02
Change: `uv-atlas-view`

## Padding investigation

Measured with `lightmap-studio@0.3.0` and `xatlas-wasm@0.2.0` on
`DamagedHelmet.glb` (15,452 triangles, 843 charts):

| padding | 1 texel/unit | 4 texels/unit | 16 texels/unit |
|---|---|---|---|
| 0 | — | 120×124 | 172×168 |
| 1 | — | 138×138 | 222×226 |
| 2 | 248×248 | 248×252 | 300×304 |
| 4 | 376×376 | 380×384 | 432×436 |
| 8 | 644×644 | 644×644 | 692×696 |

The fixed 8-texel padding, not the density, dominated the atlas size. The
control now exposes padding (including 0 and 1) and the UV view shows the chart
gaps directly. xatlas/`lightmap-studio` accept whole texels only, so
fractional values such as 0.5 or 0.2 are rejected; 0 and 1 are the tightest
settings. A synthetic 8-quad regression test asserts that lowering padding
(including to 0) or density shrinks the atlas.

## Automated

- `npm run typecheck --workspace plugin` — pass.
- `npm test --workspace plugin` — 35 files, 248 tests passed.
- `npm run build --workspace plugin` — pass. The production editor bundle is
  956.54 kB minified / 264.40 kB gzip; the CSS grows to 19.11 kB / 3.89 kB
  gzip, the panel bundle is 28.42 kB / 8.47 kB gzip, and both wasm assets are
  still emitted.
- New coverage:
  - `uv-model.test.ts`: multiple UV sets, island/edge counts, bounds/area,
    texture slots and AO UV-set discovery, documents without UVs.
  - `uv-view.test.ts`: UV-set/texture controls, AO selection, atlas status,
    empty state and disposal.
  - `stage.test.tsx`: 3D/UV switch and hidden/visible surfaces.
  - `panel-app.test.tsx`: padding control, result padding/utilization and the
    View atlas intent.
  - `atlas-density.test.ts`: density and padding both shrink a many-chart
    atlas.

## Browser verification

The UV-view e2e test runs against the deployed Exo shell with the local
production build (`e2e/tests/preview.spec.ts`, `UV view shows the texture
layout and switches back to 3D`). It opens `DamagedHelmet.glb`, switches to UV,
asserts the UV-set selector, UV statistics and canvas, then switches back to 3D.

First run on the verification server (chrome-headless-shell 131 + SwiftShader):

```text
Running 1 test using 1 worker
[1/1] tests/preview.spec.ts:390:1 › UV view shows the texture layout and switches back to 3D
  1 passed (14.0s)
```

A second run with a captured screenshot confirmed the repeated 2048² texture
tiles (the asset uses V 1–2 with REPEAT wrapping), the colored chart overlay,
the updated status line and the corrected empty-state/toolbar placement.

The AO flow test (`AO bake opens the atlas in the UV view`) opens
`BoxTextured.gltf`, sets 4 texels/unit and padding 0, bakes, activates **View
atlas** and asserts UV1 plus the atlas status:

```text
Running 1 test using 1 worker
[1/1] tests/preview.spec.ts:408:1 › AO bake opens the atlas in the UV view
  1 passed (19.6s)
```

The captured atlas view showed six colored chart islands in a 24×16 atlas,
`padding 0`, `100% used`, and the panel showing `4 texels/unit · 24×16 atlas ·
padding 0 · 100% used · 12 triangles · 6 charts · TEXCOORD_1`.

Final combined run with the committed test file:

```text
Running 2 tests using 1 worker
[1/2] tests/preview.spec.ts:390:1 › UV view shows the texture layout and switches back to 3D
[2/2] tests/preview.spec.ts:408:1 › AO bake opens the atlas in the UV view
  2 passed (31.4s)
```

## Release

- Plugin version bumped to `0.7.0` in `plugin/package.json`, the public
  manifest, the lockfile and `plugin.test.ts`.
- Commit `16320a4` pushed to `main`; workflow
  [46863753414](https://github.com/mode777/exo-gltf/actions/runs/46863753414)
  completed successfully:
  - build: 35 files / 248 tests and production build — pass
  - e2e-local: full suite against the local build — pass, including the two
    new UV/atlas tests
  - deploy: GitHub Pages — pass
  - e2e-deployed: full suite against the deployed build — pass
- `https://mode777.github.io/exo-gltf/exo-manifest.json` reports `0.7.0`;
  the deployed panel bundle contains **Padding** and **View atlas**, the
  editor bundle contains `uv-view-panel`, and both pages return HTTP 200.

### 0.7.1 padding follow-up

- Added 0 and 1 texel options. `lightmap-studio` rejects fractional padding
  with `atlas padding 0.5 must be an integer in [0, 64]`; xatlas padding is a
  whole-texel count.
- The AO e2e test now selects padding 0 and asserts `padding 0` in both the
  result and the atlas status. The captured view showed a 24×16 atlas for
  `BoxTextured.gltf` at 4 texels/unit, down from 32×20 at padding 2.
- Commit `597ddb9` pushed to `main`; workflow
  [46866699872](https://github.com/mode777/exo-gltf/actions/runs/46866699872)
  passed build, local e2e, deploy and deployed e2e.
- The deployed manifest reports `0.7.1` and the deployed panel bundle still
  exposes **Padding** and **View atlas**.

## Not yet verified

- Archive and main-spec sync, which remain the follow-up after review.
