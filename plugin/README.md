# exo-gltf plugin

The Exo editor plugin that opens glTF (`.gltf`) and binary glTF (`.glb`)
files with a 3D preview and a shell-owned Structure side panel. Part of the
`exo-gltf` repository; decisions live in
[`../docs/decisions.md`](../docs/decisions.md) and the milestone plan in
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

## Preview stage

The viewport grounds the asset on a theme-aware plane at its lowest point and
lights it with a shadow-casting directional key light. The plane size and the
orthographic shadow frustum scale with the asset's bounds, so small and large
models both get contact shadows. Renderer shadow maps use
`PCFSoftShadowMap` at 2048². The stage is preview-only: it is not part of the
document, explorer or saved file (D-28).

## Shell side panel

The inspector UI is a shell-owned `secondary` Exo panel (`structure`,
`panel.html`) bound to the glTF editor with `companionPanels`. The editor
iframe contains only the viewport, notices and hint. The panel follows the
active glTF tab, keeps the explorer, inspector, repairs, AO and generator UI,
and exchanges serialisable snapshots and targeted intents with the editor over
plugin-local events. It has no save or dirty API; the editor remains the only
document writer. The panel opens the workspace picker (the shell requires the
requesting frame to own focus) and the editor reads the selected path.

The manifest requires shell `>=0.11.0`; the vendored SDK is unmodified
`1.11.0`. Existing permissions are unchanged and panels are excluded from the
consent fingerprint.

## TENON_generator preview

The plugin recognises the draft `TENON_generator` node extension (D-15 to
D-19). A generator-bearing file opens normally, keeps its payload on save,
and switches the Structure side panel to a parameter view filled to the panel
height. The first preview requires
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

## UV/atlas view

The editor stage has a `3D | UV` switch. The UV surface is a canvas 2D view
built from the parsed document: it lists every `TEXCOORD_n` set and texture,
draws the selected layout over the texture with per-island colors and chart
boundaries, and supports wheel zoom, drag pan and Fit/double-click. The status
line reports triangles, islands, UVs outside 0–1 and texture dimensions.
Browser-decodable images are shown; KTX2 and other formats the 2D view cannot
decode keep the wireframe with a clear notice. After an AO bake, **View atlas**
opens the occlusion texture on `TEXCOORD_1` and shows the atlas dimensions,
effective density, padding, chart count and utilization. The view is
presentation-only and never changes the document or dirty state (D-32, D-33).

## Ambient-occlusion bake

The side panel's **Ambient occlusion** section bakes AO with
`lightmap-studio@0.4.0` (xatlas unwrap + WebGL2 lightmapper). `draft`,
`preview` and `final` select the studio quality profile. The bake sizes its
shared atlas by **Texels/unit** (default 16, 0.1–512), so small props and
large scenes get proportional density instead of a fixed pixel budget; the
studio's 4096-pixel cap still applies and the result summary reports the
effective density. **Padding** (0–32 texels, default 8) is reserved around
every chart and sets a floor on the atlas size at low density, so it is
exposed separately. `lightmap-studio`/xatlas use whole-texel padding; 0 and 1
are the tightest settings and can let AO dilation bleed, while 0.5 or 0.2 are
not supported. The AO bake uses one bounce against a uniform white sky.
Progress and Cancel are shown while it runs.

**Ground plane** (off by default) adds a bake-only quad just below the asset's
lowest world-space point, matching the preview ground plane's placement. It is
passed to `lightmap-studio` as a `BakeInput.occluders` mesh, so it blocks sky
from the lower hemisphere and produces contact darkening. The quad is never
unwrapped, added to the atlas, explorer, preview or saved file, and it does not
change atlas size, chart count, utilization, density, lit-object count or
baked triangle count. Occluders are black absorbers: with one bounce the plane
only blocks light rather than reflecting it, so the baked contact term can look
stronger than the theme-colored preview floor. The plane uses the same relative
offset as the preview; vertices within the bake's `zNear` of it can lose a small
near cap, and surfaces more than the preset `zFar` (100 world units) above it
are outside the contact region. The result summary marks a bake that used the
ground plane.

A successful bake writes a standard glTF `occlusionTexture` sampled on
`TEXCOORD_1` onto every baked material, rebuilds the affected primitives
through the unwrap `xref` (preserving `TEXCOORD_0`, colours, skin data,
morph targets and winding), marks the document dirty and refreshes the
preview/explorer. Existing AO on `TEXCOORD_1` is replaced; if another texture
already samples that set, the bake is refused rather than overwriting it.
Shared meshes are baked per node instance and materials shared with unbaked
primitives are cloned.

Saving after a bake is self-contained: a GLB embeds the image in its binary
chunk, and a `.gltf` save uses data URIs for the AO image and rewritten
buffers. Relinking is refused while an unsaved bake would be lost.

The bake is covered by unit tests for extraction, write-back, PNG encoding,
embedded serialization and fixtures, plus a browser smoke under
`smoke/ao-smoke.html` (built with `vite.ao-smoke.config.ts`, run with
chrome-headless-shell on the verification server). The smoke also asserts the
density-mode atlas reports the requested 16 texels per unit.

## Deploy

Pushes to `main` run `.github/workflows/deploy.yml`, which publishes
`plugin/dist` to GitHub Pages. The manifest URL is:

```text
https://mode777.github.io/exo-gltf/exo-manifest.json
```
