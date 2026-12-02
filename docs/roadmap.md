# exo-gltf first-iteration roadmap

Derived from [docs/decisions.md](decisions.md) (the authoritative decision
register) and the exo-editor contracts. Three shippable milestones
(D-01); each is verified against the deployed shell on its own before the
next begins. Work on a milestone is managed as an OpenSpec change under
`openspec/changes/`.

```text
M1 open + preview   ->   M2 structure explorer   ->   M3 reference tweaks
 (archived 2026-11-18)      (archived 2026-11-19)       (archived 2026-11-19)
                                                        |
                                                        v
                                      M4 TENON generator preview
                                      (delivered 2026-11-30)
                                                        |
                                                        v
                                      M5 ambient-occlusion bake
                                      (delivered 2026-12-01/02)
                                                        |
                                                        v
                                      M6 TENON apply
                                      (active change 2026-12-02)
```

## M1 — Open + 3D preview

**Status.** Delivered, verified (see
`openspec/changes/archive/2026-11-18-m1-open-preview/verification.md`) and
archived on 2026-11-18.

**Goal.** Opening any `.gltf` or `.glb` in an Exo workspace mounts the
plugin's visible frame and shows an interactive 3D preview of the asset.

Scope:

- Scaffold from `@exo/plugin-template` (npm workspaces, vendored unmodified
  `@exo/plugin-sdk`, mismatch fixture removed) — D-13.
- Manifest: id `io.github.mode777.gltf`, name "glTF Viewer", publisher
  "Alex Klingenbeck", license MIT, `engines.exo >=0.1.0`, single editor
  entry `**/*.{gltf,glb}` / `editor.html` / label "glTF" /
  `rendering: "frame"` / priority 0, permissions `workspace:write` +
  `events:subscribe` — D-02, D-03, D-14.
- Controller registers the declared glob and completes.
- Editor reads the file (binary) on request and renders it with three.js
  (WebGL2): orbit camera, auto-framing, neutral default lighting.
- External references (`.bin` buffers, textures) resolve through
  `editor.readFile()` via a loader URL-modifier shim; missing references
  fail soft per-resource (placeholder + notice), never a blank frame.
- DRACO / KTX2 / Meshopt decoders vendored in the plugin root — D-10.
- Pass-through save: the save handler returns the exact bytes originally
  read (M1 performs no edits; this satisfies the 5 s contract safely).
- Explicit `too-large` state when `editor.limits` is exceeded.
- Full disposal on `onDispose` (renderer, geometries, textures); theme
  follow via `theme/changed` (events permission already granted).
- GitHub Pages deploy (Actions, Vite `base: '/exo-gltf/'`) — D-12 — plus
  the create-exo-plugin skill's deployed-plugin verification checklist.

Exit criteria: checklist green against the deployed shell for a GLB with
embedded resources, a GLB with DRACO compression, and a `.gltf` with
external `.bin` + textures; tab close disposes the frame; a file over the
read limit shows the too-large state.

## M2 — Structure explorer

**Status.** Delivered, verified (see
`openspec/changes/archive/2026-11-19-m2-structure-explorer/verification.md`)
and archived on 2026-11-19.

**Goal.** Users orient themselves inside the file: the asset's glTF
structure is browsable next to the viewport.

Scope:

- Parse with `@gltf-transform` (D-05) and present the document graph —
  scenes, nodes, meshes, materials, textures, animations, extensions — as
  a tree in a Preact sidebar.
- Inspector panel for the selected property (counts, references, uris).
- Selection ↔ viewport sync: selecting a node highlights/isolates it
  (minimum: camera focus; highlighting as stretch).
- Reference status shown per external resource (resolves / missing),
  reusing M1's probe results — the read-only half of D-09.
- Still pass-through save; no edits yet.

Exit criteria: explorer renders for all M1 exit-sample assets; selecting
nodes navigates the viewport; missing references are visibly flagged.

## M3 — Reference tweaks

**Goal.** Resolve missing external references (the "small tweaks" of the
repo goals) and save the repaired file.

**Status.** Delivered, verified (see
`openspec/changes/archive/2026-11-19-m3-reference-tweaks/verification.md`)
and archived on 2026-11-19. The shipped UX is **picker-only**: the shell
picker uses the existing `workspace:read`, the manual path field remains
the old-shell fallback, and `workspace:list` is not requested (D-08). The
vendored SDK is now `1.3.0`. exo-editor shipped the requested API: the
shell-owned workspace picker (`plugin/request-files` /
`shell/files-selected`, SDK 1.2.0) and permissioned one-level directory
listing (`plugin/request-list` / `shell/list-result`, manifest permission
`workspace:list`, SDK 1.3.0). See
[docs/exo-editor-api-request.md](exo-editor-api-request.md) section 8 for the
shipped shape and differences. M1 is archived; M2 is unaffected.

The relink UX is the first task of the M3 OpenSpec change. The picker needs
no permission change; listing adds `workspace:list` and re-prompts every
user (C10/D-08). Either path also requires refreshing the vendored SDK from
`1.1.0` to upstream `1.3.0`.

Scope (UX finalized in the M3 OpenSpec change):

- Relink flow for missing buffer/texture uris through the shell picker
  (`editor.requestFiles()`) and/or permissioned listing
  (`editor.listDirectory()`); manual path entry remains the old-shell
  fallback.
- Refresh the vendored `@exo/plugin-sdk` to `1.3.0`, unmodified (D-13).
- Edits through the gltf-transform document; dirty lifecycle via
  `editor.setDirty()`; save re-serializes (`.gltf` as text, `.glb` as
  bytes) with debounced pre-serialization to answer within 5 s — D-06.
- Conflict (`shell/save-result ok:false`) surfaces without data loss.

Exit criteria: a broken-reference sample is repaired and saved; the saved
file reopens cleanly and previews; an external concurrent write leaves
the buffer intact and the tab dirty.

## M4 — TENON generator preview

**Goal.** Make assets carrying the draft `TENON_generator` node extension
first-class: preserve the recipe, expose its parameters, and let users try
new values in the viewport without executing untrusted source in the editor
realm or changing the opened file.

**Status.** Delivered and verified on 2026-11-30; archived as
`2026-11-30-m4-tenon-generator` and synced into the main specs. D-15 to
D-19 record the decisions. Apply/save is a separate follow-up change. Patch
`0.2.1` adds the pinned `ConvexGeometry`/`ConvexHull` addon pair so valid
Polyfork assets using convex hulls run against the local runtime. Patch
`0.2.2` fixes the boolean toggle focus scroll that could push a long
parameter panel off-screen.

Scope:

- Register a raw-payload `TENON_generator` document extension so TENON
  documents stay editable and the payload round-trips (D-16).
- Validate the v1 payload and present a full-height parameter panel with
  schema-driven controls, presets, reset/discard, provenance/licence and
  source disclosure (D-18).
- Discover generators in the structure explorer and through a stage pill.
- Fetch or read the source, verify its SHA-256, and execute it only in a
  fresh opaque-origin iframe with a pinned local three.js `0.180.0` runtime,
  a network-denying CSP, time limits and output validation (D-17).
- Live preview after one explicit consent, debounced with a Live toggle.
  The preview swaps only the wrapper's three.js children and never mutates
  the document or marks it dirty (D-19).
- No manifest permission, editor glob or consent-surface change.

Exit criteria: a synthetic TENON fixture and a real Polyfork TENON export
open, pass consent, fetch/verify the source, rebuild live and keep Save
byte-identical; the deployed shell mounts the panel and the sandbox; the
unit, build and full e2e suites pass.

## M5 — Ambient-occlusion bake

**Status.** Original scope delivered and deployed on 2026-12-01 as plugin
`0.3.0` (workflow 46650668534). The D-30 density follow-up is implemented,
unit/headless verified and released as plugin `0.6.0` (workflow 46854350058);
`openspec/changes/m5-ao-bake` remains active until archive.

**Goal.** Let users bake ambient occlusion for an opened glTF/GLB and save it
inside the same container as a standard glTF `occlusionTexture` on
`TEXCOORD_1`.

Scope:

- Sidebar section with `draft|preview|final`, a **Texels/unit** density
  control (default 16, 0.1–512), Bake AO, progress/Cancel and a result
  summary; padding 8, one bounce (D-27, D-30).
- Extract world-space triangle geometry from the parsed gltf-transform
  document and bake with `lightmap-studio@0.3.0` against a uniform white sky
  and one bounce; the atlas packs at the selected density instead of a fixed
  resolution (D-20, D-21, D-30).
- Rebuild primitives through `UnwrappedObject.xref`, preserving UV0, colours,
  normals, tangents, skin data, morph targets and winding; clone shared meshes
  per node instance and split shared materials away from unbaked primitives
  (D-22).
- Always write the atlas to `TEXCOORD_1`; refuse a bake if a non-occlusion
  texture already samples that set (D-23).
- Encode the float AO as an unflipped 8-bit grayscale PNG (D-24).
- Embed the AO image and, for `.gltf`, rewritten buffers as data URIs
  (D-25).
- Track bake revisions in the existing dirty/save contract, refresh the
  explorer and preview, and block relink while a bake is unsaved (D-26).

Exit criteria: a `.gltf` with external buffer/textures and a GLB bake, save
and reopen with `occlusionTexture` on `TEXCOORD_1`, preserved `TEXCOORD_0` and
embedded resources; the unit/build gates pass; a headless SwiftShader bake
passes and reports the requested texel density; the deployed shell shows the
section and saves the result.

## M6 — TENON apply

**Status.** Implemented and verified 2026-12-02; released as plugin `0.8.1`
(workflow 46883670044; 0.8.0 shipped apply, 0.8.1 keeps source approval across
it). Active change `m6-tenon-apply`.

**Goal.** Move a validated generator preview into the open document without
saving, so the generated mesh can be baked, saved or saved as through the
normal shell flows.

Scope:

- Add **Apply to document** to the generator panel, enabled only for a
  current successful preview of a valid payload in an editable document
  (D-35).
- Clone the document, copy the generated scene root under the TENON wrapper,
  replace only its baked children, write `parameters.values`, preserve the
  rest of the raw payload, prune orphans and unpartition buffers (D-34).
- Serialize the candidate before swapping it in; failures leave the live
  document and dirty state untouched.
- Generalize the bake revision to a document revision used by apply and AO;
  save captures/confirms a single revision and relink/revert are refused while
  applied changes are unsaved (D-36).
- Reload the viewport from the applied document, preserve the open generator
  panel across the node-index shift, and mark the tab dirty without writing
  the workspace.
- `.gltf` saves embed generated/rewritten resources; GLB saves keep them in
  the binary chunk.

Exit criteria: the targeted e2e apply → dirty → save flow passes on the
verification server, the full unit/build/e2e gates pass, and the applied mesh
is the AO bake source.

## Post-M5 — grounded preview stage

**Status.** Delivered and deployed as plugin `0.4.0` on 2026-12-01.

**Goal.** Anchor the preview visually so scale, orientation and surface
contact are readable at a glance.

Scope:

- Theme-aware ground plane beneath the asset's bounding box (D-28).
- Shadow-casting directional key light with an asset-scaled orthographic
  shadow frustum and `PCFSoftShadowMap` (D-28).
- Meshes and transient generator previews cast and receive shadows; empty
  payloads still show the empty notice without a stage.
- Preview-only: no document, explorer, save, permission or consent change.

Exit criteria: ground and contact shadows render for a GLB and a `.gltf` in
dark and light themes; the unit/build gates pass; the deployed plugin
reports version `0.4.0`.

## Post-M5 — shell side panel

**Status.** Delivered and deployed as plugin `0.5.0` on 2026-12-01
(workflow 46749827903), after unit/build and full e2e verification against
the deployed shell.

**Goal.** Make the inspector a real workbench surface instead of an `<aside>`
inside the editor iframe.

Scope:

- Contribute a `secondary` panel (`structure`) and bind it to the glTF file
  editor with `companionPanels` (D-29).
- Move Structure, Inspector, Reference repairs, Ambient occlusion and the
  TENON generator UI into the panel; the editor frame keeps the viewport,
  notices and the save path.
- Follow the active editor over `activeEditor`/`editor/active`; synchronise
  serialisable snapshots and targeted intents over plugin-local topics;
  load explorer groups lazily.
- Open the workspace picker from the focused panel and let the editor read
  the selected path.
- Refresh the vendored SDK unmodified to `1.11.0`; raise `engines.exo` to
  `>=0.11.0`. Permissions and consent are unchanged.

Exit criteria: the shell reveals the panel with the active glTF tab; the
explorer/inspector/repairs/AO/generator flows pass in the panel iframe; two
glTF tabs switch correctly; the full unit/build/e2e gates pass.

## Post-M5 — UV/atlas view and AO padding

**Status.** Delivered and deployed as plugin `0.7.0` on 2026-12-02 (workflow
46863753414), after unit/build and targeted UV/atlas e2e verification against
the deployed shell. Follow-up `0.7.1` (workflow 46866699872) added 0 and 1
texel padding options.

**Goal.** Make atlas packing and UV layouts inspectable, and make the
density/padding trade-off controllable.

Scope:

- Editor `3D | UV` switch backed by a canvas 2D view over the parsed document
  (D-32).
- UV-set and texture selectors, chart/island coloring, zoom/pan/fit, and
  status for triangles, islands, outside-UV counts and texture dimensions.
- AO **View atlas** opens `TEXCOORD_1` over the baked occlusion texture with
  atlas dimensions, effective density, padding, charts and utilization (D-33).
- AO chart padding select (2–32 texels, default 8) with padding/utilization in
  the result (D-31).
- Preview-only: no document, save, permission or manifest change.

Exit criteria: the UV view renders a real GLB over its texture, switches back
to 3D, the AO atlas action selects the baked texture and UV set, the unit/build
gates pass, and the deployed shell passes the UV-view e2e check.

## Post-M5 — bake-only AO ground plane

**Status.** Delivered and deployed as plugin `0.9.0` on 2026-12-02 (workflow
46901489682), after unit/build, the headless grounded-vs-plain bake and the
full e2e suite passed. Only the archive remains.

**Goal.** Let users bake the contact darkening of the preview ground plane
without adding that plane to the asset.

Scope:

- Off-by-default **Ground plane** checkbox in the AO section.
- Derive a centred world-space quad from the bake plan's bounds, just below the
  lowest point and sized like the preview plane (D-28); pass it as
  `lightmap-studio@0.4.0` `BakeInput.occluders` (D-37).
- Keep the quad out of the document, explorer, 3D preview and save, and out of
  the atlas, chart count, utilization, density and baked counts.
- Mark the completed bake in the AO result summary.
- Prove with a headless grounded-vs-plain mean comparison and an e2e save check.

Exit criteria: grounded AO is darker than plain AO with identical atlas
metadata and counts; the saved file contains no ground geometry; the unit,
build and e2e gates pass; the change is deployed.

## Verification strategy (all milestones)

- Vitest unit tests for parsing/decision logic; curated CC0 Khronos
  sample assets including one broken-reference fixture — D-11.
- The skill's local dev checklist against the deployed shell for every
  milestone; rendering verified manually in M1/M2 (golden captures are a
  later option).

## Out of scope

Everything listed in [AGENTS.md](../AGENTS.md) (e.g. UV editing), plus
full Khronos glTF-Validator reports (D-09) and WebGPU (D-04) — all
possible later directions, not this iteration.
