# exo-gltf plugin

The Exo editor plugin that opens glTF (`.gltf`) and binary glTF (`.glb`)
files with a 3D preview. Part of the `exo-gltf` repository; decisions live
in [`../docs/decisions.md`](../docs/decisions.md) and the milestone plan in
[`../docs/roadmap.md`](../docs/roadmap.md).

Built only with the vendored `@exo/plugin-sdk`; every protocol concern
(handshake, envelopes, origin checks) belongs to the SDK.

## Develop against the deployed shell

Do not run the shell yourself; the deployed shell is the test surface.

```bash
npm run dev --workspace plugin   # serves http://localhost:5175/ with CORS
```

1. Open <https://mode777.github.io/exo-editor/> in Chrome or Edge and open a
   local folder as the workspace.
2. Add the plugin with manifest `http://localhost:5175/exo-manifest.json`
   (through the Plugins settings surface or an `exo.json` entry).
3. Approve consent and open a `.gltf`/`.glb` file from the workspace.

Sample assets for each manual pass live in `test-assets/` (see its README).

## Build and test

```bash
npm test --workspace plugin
npm run build --workspace plugin   # tsc --noEmit + vite build -> dist/
```

The production build targets the GitHub Pages project path `/exo-gltf/`
(override with `EXO_PLUGIN_BASE_PATH` if the site moves).

## TENON_generator preview

The plugin recognises the draft `TENON_generator` node extension (D-15 to
D-19). A generator-bearing file opens normally, keeps its payload on save,
and exposes a full-height parameter panel. The first preview requires
explicit consent; the host then fetches or reads the source, verifies the
declared SHA-256 and runs it only in a fresh opaque-origin iframe. The
sandbox uses the vendored three.js `0.180.0` runtime under
`public/tenon-runtime/` (including `BufferGeometryUtils` and the
`ConvexGeometry`/`ConvexHull` pair), has a network-denying CSP and returns a
validated GLB. The viewport swaps only the wrapper's children; the document
and its saved values are unchanged. Apply/save is a follow-up change.

The sandbox and runtime are static assets under `public/`; no manifest
permission or consent surface changes. `npm test --workspace plugin` covers
the payload, source, sandbox protocol and output validation; the e2e suite
covers the deployed-shell panel flow and a real Polyfork source when
`EXO_TENON_REAL_FIXTURE` is set.

## Deploy

Pushes to `main` run `.github/workflows/deploy.yml`, which publishes
`plugin/dist` to GitHub Pages. The manifest URL is:

```text
https://mode777.github.io/exo-gltf/exo-manifest.json
```
