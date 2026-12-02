# exo-gltf decision register

Agreed with the plugin owner on 2026-11-18 and recorded here, as AGENTS.md
requires ("Do not treat any technology, library, architecture, layout,
tooling or hosting choice as decided unless it has been agreed with the user
and recorded in this repository first").

Scope: the first iteration (open, preview, explore, small tweaks). Later
iterations open new entries here; they do not silently amend these.

## Platform constraints (forced, not decisions)

Source: exo-editor contracts,
<https://github.com/mode777/exo-editor/tree/main/docs/contracts> (read
2026-11-18; workspace-access update re-checked against `feb5461` on
2026-11-18). These shape every design below.

| # | Constraint | Consequence for exo-gltf |
|---|---|---|
| C1 | Reads are `plugin/request-file` by exact path. Discovery is limited to the shell-owned user picker (`plugin/request-files`, SDK 1.2.0+) and **one-level** directory listing behind `workspace:list` (`plugin/request-list`, SDK 1.3.0+) | Missing-reference resolution can use a picker and/or listing (D-08); recursive traversal, globbing and search remain unavailable |
| C2 | A plugin **writes only its own open document**, via the `onSaveRequest` handler (`{ text }` / `{ bytes }`) | Re-linking a reference means rewriting the `uri` inside the glTF; the plugin can never copy/move the referenced file |
| C3 | Save handler must answer within **5 s**; reads capped by `editor.limits` (default 16 MiB); message payload cap 16 MiB | Serialize ahead of the save request (debounced); mandatory explicit "too large" state |
| C4 | A visible surface requires `rendering: "frame"` in the manifest contribution | The 3D viewport is a visible handler frame; shell owns tabs/header/Save |
| C5 | Cross-origin plugin (GitHub Pages) keeps its own storage (`allow-scripts allow-same-origin`) | Viewport preferences may use `localStorage` |
| C6 | Max **20 handler frames** per plugin per workspace; each open file is one frame with its own engine instance | Lazy viewport init; full disposal on `onDispose` |
| C7 | Widening permissions, globs or switching to `rendering: "frame"` later **re-prompts every user's consent** | Choose the v1 permission set deliberately; any later addition re-prompts (D-02, C10) |
| C8 | Manifest globs **do** support brace alternation per the contract (`**/*.{gltf,glb}`) — the vendored skill's "no braces" note is outdated, and the skill itself defers to the contracts | One editor entry covers both extensions |
| C9 | Reads of `/exo.json` and `/.exo/**` are denied; bytes arrive only through `editor.readFile()`; no postMessage outside the vendored SDK | Hard rules; restated because they are security-relevant |
| C10 | `workspace:list` is a separate manifest permission that requires `workspace:read`; adding it to an already-approved plugin **re-prompts every user**. The shell picker needs only `workspace:read` | Pick only what M3 needs: the picker adds no consent prompt; listing does (D-08) |
| C11 | The shell picker requires the requesting frame to be visible, active and focused (or acting under a live command invocation); reads and local events have no focus requirement | After moving the inspector out of the editor frame, the side panel opens the picker and the active editor reads the chosen path (D-29) |

## Decisions

### D-01 Roadmap phasing — staged milestones

**Decision.** The first iteration is delivered as three shippable
milestones: M1 open + 3D preview, M2 structure explorer, M3 reference
tweaks. Each is verified against the deployed shell on its own before the
next begins.

**Rationale.** Earliest possible feedback on the riskiest integration (the
visible-frame editor in the shell); the save path (M3) lands last and is
informed by two milestones of read-path experience.

**Status.** Agreed.

### D-02 Manifest permissions — `workspace:read` + `workspace:write` + `events:subscribe`

**Decision.** v1 declares `workspace:read`, `workspace:write` and
`events:subscribe`. The shell's semantic validator requires `workspace:read`
to be listed explicitly whenever `workspace:write` is present (a write
permission does not waive the read declaration), even though the capability
itself is implied. `events:subscribe` enables theme-follow via
`theme/changed` (`config/changed` if settings are contributed later). One
stable consent surface for the whole iteration.

**Rationale.** C7: any later widening re-prompts every user, so the set is
chosen once for everything the iteration needs.

**Status.** Agreed. The 2026-11-18 upstream listing capability adds a possible
`workspace:list` grant that did not exist when this set was chosen; adding it
later re-prompts every user (C7/C10). Whether M3 needs it is tracked in D-08
and the M3 OpenSpec change; the current manifest stays `workspace:read`,
`workspace:write` and `events:subscribe`.

### D-03 Identity — `io.github.mode777.gltf`

**Decision.** Plugin id `io.github.mode777.gltf` (tied to the GitHub owner
hosting the Pages site). Display name "glTF Viewer". Publisher
"Alex Klingenbeck". Initial version `0.1.0`, `engines.exo: ">=0.1.0"`.

**Rationale.** Id must be stable forever (consent and settings key on it);
the GitHub-owner form needs no personal domain.

**Status.** Agreed. Id, name, publisher and version as above; plugin code
is MIT-licensed. The version is `0.9.0` from the AO ground-plane change
(2026-12-02; 0.8.1 was the generator-apply patch, 0.8.0 shipped apply,
the UV/atlas view shipped `0.7.1`, the shell side panel `0.5.0`, the preview
stage `0.4.0`, M5 `0.3.0`, M4 `0.2.0` and its `0.2.1`/`0.2.2` patches); the
id, name and publisher are unchanged, and the permission set is still
`workspace:read`, `workspace:write` and `events:subscribe`.

### D-04 3D engine — three.js (WebGL2)

**Decision.** three.js with `GLTFLoader` renders the preview; WebGL2
(`WebGLRenderer`) backend. WebGPU is a later option, not v1.

**Rationale.** Reference-grade glTF loader, DRACO/KTX2/Meshopt addons,
~600 KB min+gz, largest ecosystem. WebGL2 maximizes shell-user compatibility.

**Status.** Agreed (engine). Backend is a recommended default; revisit at
M1 spike if a concrete need for WebGPU appears.

### D-05 Structure and edit model — three.js + `@gltf-transform`

**Decision.** three.js is used only to render. The structure explorer and
all edits are modeled on a `@gltf-transform` document (full property graph,
extensions included), which also reads and writes both `.gltf` and `.glb`.

**Rationale.** One document model for explore + tweak + serialize; correct
GLB packing for free; the loader's object graph is lossy for structure
display.

**Status.** Agreed. Implemented in M2 with `@gltf-transform/core`
**4.5.1**, pinned in `package-lock.json`. Measured bundle impact
(production build, M2): editor bundle 719.91 kB → 797.71 kB minified
(+77.80 kB); gzip 199.12 kB → 220.87 kB (+21.75 kB). The library models
glTF images as `Texture` properties and folds texture definitions into
`TextureInfo`, so the explorer presents one Textures group rather than
duplicate Textures/Images groups; each texture entry still carries its
image URI, MIME type and resolved/missing status.

M3 adds `@gltf-transform/extensions` **4.5.1** so re-serialization
preserves extension payloads. Only extensions without a codec
dependency are registered; a document declaring any other extension
(such as Draco or Meshopt) stays read-only instead of losing data on
save. Measured with the final M3 build: editor 911.28 kB minified /
246.44 kB gzip, a total M3 delta of +113.57 kB / +25.57 kB against M2;
the extension package alone accounts for +100.35 kB / +21.15 kB.

### D-06 Serialization policy — always re-serialize via gltf-transform

**Decision.** Saving re-serializes the whole document: `.gltf` as `{ text }`,
`.glb` as `{ bytes }`. Formatting is not preserved (a minified `.gltf` gets
pretty-printed); diffs can be large. No minimal-diff string patching.

**Rationale.** One deterministic code path for both formats. Accepted
trade-off for a repair tool.

**Status.** Agreed. M3 clarifies the save policy: a save with no unsaved
reference edit returns the baseline bytes unchanged; a save after a
relink re-serializes the document. A `.glb` save embeds resolved external
resources, so it refuses the save while any external reference is still
missing. Documents that declare an extension without a registered
handler stay read-only, because gltf-transform would otherwise drop the
extension payload.

### D-07 Editor UI stack — Preact (React API)

**Decision.** The editor surface (tree, inspector, toolbar around the
imperative three.js viewport) uses Preact with the React-compatible API.
Switching to React proper remains open if a React-only dependency (e.g.
react-three-fiber) is ever adopted; the imperative three.js integration
does not need it.

**Rationale.** Owner chose the React family; Preact is the leanest member
and fits a Pages-hosted plugin budget.

**Status.** Agreed — Preact. Owner chose the React family and delegated
the specific pick; the lightweight option fits because three.js dominates
the surface and no React-only dependency (e.g. react-three-fiber) is
planned — the three.js integration stays imperative.

### D-08 Missing-reference UX — upstream API available; UX deferred to the M3 change

**Decision.** The upstream dependency is satisfied. exo-editor shipped both
requested capabilities on 2026-11-18: the shell-owned workspace picker
(`plugin/request-files` / `shell/files-selected`, SDK 1.2.0) and permissioned
one-level directory listing (`plugin/request-list` / `shell/list-result`,
`workspace:list`, SDK 1.3.0). M3's concrete interaction is designed in its
OpenSpec change against that API; this register does not yet choose between
the picker, listing, or both.

**Rationale.** Both designs remove the blind-typing fallback, but they differ
in consent: the picker uses the existing `workspace:read`, while listing adds
the separate `workspace:list`, which re-prompts users (C10). The choice
belongs with the M3 UX, informed by the reference-repair flow.

**Status.** Resolved 2026-11-19. M3 ships **picker-only**: the shell-owned
workspace picker through `editor.requestFiles()` with the existing
`workspace:read`. `workspace:list` is not requested, so the manifest and
the consent fingerprint stay unchanged and existing users are not
re-prompted (C10). A manual workspace-path field remains the fallback on
shells without the picker; either relink applies only after a successful
read and trial reparse. The vendored SDK was refreshed unmodified from
`1.1.0` to upstream `1.3.0` for `requestFiles()`. The shipped API is
recorded in `docs/exo-editor-api-request.md` section 8.

### D-09 Validation — missing-reference checks only

**Decision.** v1 detects broken external references (buffer/texture uris)
via reads. No full Khronos glTF-Validator (WASM) in the first iteration;
loader errors are surfaced as-is otherwise.

**Status.** Agreed.

### D-10 Decoder assets — vendored in the plugin root

**Decision.** DRACO / KTX2 / Meshopt decoders ship inside the plugin root
(the directory of `runtime.entry`) and are loaded from there.

**Rationale.** Self-contained deploy; consent already covers the root; no
third-party CDN dependency.

**Status.** Agreed.

### D-11 Testing — unit + curated sample assets

**Decision.** Vitest unit tests plus a small curated set of CC0 Khronos
sample assets (at minimum: DamagedHelmet.glb, a `.gltf` with external
`.bin`/textures, a broken-reference fixture) and the create-exo-plugin
skill's local dev checklist against the deployed shell. Golden viewport
captures (verification server, llvmpipe) are a later option, not v1.

**Status.** Agreed.

### D-12 Hosting — GitHub Pages project page

**Decision.** Deploy via the skill's GitHub Actions workflow to
`https://mode777.github.io/exo-gltf/`; Vite build `base: '/exo-gltf/'`.

**Status.** Agreed (follows from the repo remote; recorded for completeness).

### D-13 Repo layout — skill scaffold

**Decision.** Follow the create-exo-plugin skill exactly: npm workspaces
with vendored `sdk/` (unmodified `@exo/plugin-sdk`) and `plugin/` (from
`@exo/plugin-template`, diagnostic mismatch fixture removed).

**Status.** Agreed (skill-mandated; restated because the vendored SDK must
stay diffable against upstream).

### D-14 Editor contribution — single glob, visible frame

**Decision.** One `contributes.fileEditors` entry: glob `**/*.{gltf,glb}`
(brace alternation is contract-supported, C8), entry `editor.html`, label
"glTF", `rendering: "frame"`, priority 0 (default; no known competing
plugin today).

**Status.** Agreed. Priority 0 is a default — revisit if another plugin
claims the same glob.

### D-15 TENON_generator support — staged, preview first

**Decision.** Support the draft `TENON_generator` node extension in two
changes. M4 delivers round-trip, discovery, the parameter panel and a
sandboxed preview rebuild; parameter edits never mutate the document. A
follow-up change adds Apply/save, which must atomically update
`parameters.values` and the baked subtree.

**Rationale.** The extension's executable-source and write-conformance
rules are the riskiest part. A preview-only slice delivers the visible
tweaking workflow without risking a non-conformant save, and the follow-up
can reuse the same last-successful-preview record.

**Status.** Agreed 2026-11-30. The follow-up Apply slice is delivered by
`m6-tenon-apply` (D-34 to D-36).

### D-16 TENON_generator round-trip — raw-payload document extension

**Decision.** Register a custom `@gltf-transform` extension whose node
property stores a deep clone of the raw v1 payload. `read()` attaches it
from `nodes[i].extensions.TENON_generator`; `write()` writes it back;
`extensionsUsed` is added by the library. The extension is always optional:
a file declaring it required is warned about and written used-only. Unknown
optional fields and malformed payloads are preserved verbatim.

**Rationale.** A typed property graph would drop unknown fields and make
malformed payloads unround-trippable. Raw storage keeps the file faithful
and lets the panel validate independently. Verified locally that
read/write and a document clone preserve a nested payload.

**Status.** Agreed 2026-11-30.

### D-17 Generator execution — isolated iframe with a pinned local runtime

**Decision.** Generator source is fetched or read by the host, limited to
2 MB, strict UTF-8, and SHA-256-verified before execution. Execution happens
only in a fresh hidden iframe with `sandbox="allow-scripts"` (opaque
origin), a strict CSP denying network, and a private `MessageChannel`. The
sandbox uses a vendored three.js `0.180.0` runtime
(`three.module.min.js`, `three.core.min.js`, `GLTFExporter`, `BufferGeometryUtils`, about
820 KB) and an import map; unsupported bare specifiers fail closed. Output
is a GLB validated for size, structure, external URIs and supported
extensions. The editor realm never executes generator source.

**Rationale.** The editor has workspace read/write; same-realm execution
would expose the workspace to a malicious GLB. The extension spec requires
an isolated profile for untrusted source. A local runtime avoids fetching
the payload's import URLs and keeps the hash/runtime trust anchors
explicit.

**Status.** Agreed 2026-11-30. Measured production build: editor 954.12 kB
minified / 259.22 kB gzip (M3: 911.28 kB / 246.44 kB; +42.84 kB /
+12.78 kB); the vendored runtime is about 895 KB and the sandbox runner
7.9 KB, both static assets. No new npm dependency in this change. A
follow-up patch (0.2.1) adds the pinned `ConvexGeometry.js` and
`ConvexHull.js` addons (35 KB) so valid Polyfork assets that use convex
hulls run against the local runtime.

### D-18 Generator panel — full-height sidebar, live after consent

**Decision.** Selecting a generator replaces the sidebar with a full-height
panel and a Back to structure action. The first preview requires explicit
consent showing source kind/origin, hash, runtime, licence and provenance.
After consent, valid parameter changes rebuild the preview with a 300 ms
debounce; a Live toggle disables automatic rebuilds. Controls are
schema-driven; presets merge partially; reset-to-default and
discard-changes are separate. A stage pill opens the panel.

**Rationale.** Fourteen or more controls with descriptions need more room
than the 330 px inspector, and the stage pill makes the feature
discoverable. Live feedback after one consent keeps the interaction fluid
without executing on file open.

**Status.** Agreed 2026-11-30. D-29 later moves this panel from the editor
iframe into the shell's secondary side panel; the panel body and parameter
layout are unchanged.

### D-19 Generator preview — viewport-only, never document state

**Decision.** Preview replacement is transient: it swaps only the wrapper
node's three.js children, keeps the baked children until the new output is
validated, and restores them on discard or reload. Parameter edits and
preview rebuilds never mark the document dirty or change the saved
baseline. The explicit Apply action (D-34/D-35) is the only way previewed
values enter the document.

**Rationale.** The extension requires the baked subtree to match
`parameters.values`; writing values without rebuilding would be
non-conformant. Keeping previews out of the document model also preserves
the existing relink/save behavior.

**Status.** Agreed 2026-11-30.

### D-20 AO bake engine — `lightmap-studio`

**Decision.** Ambient occlusion is baked with the published
`lightmap-studio@^0.2.0` package (xatlas unwrap + WebGL2 lightmapper). Its
`xatlas-wasm` / `lightmapper-wasm` assets are emitted by Vite beside the
plugin bundle. The published `0.2.0` build is required: it carries the
`xref`, chart-padding and degenerate-triangle behavior the write-back relies
on.

**Rationale.** The library already owns the mesh-to-lightmap path and returns
plain atlas UVs, the float lightmap and the source-vertex mapping. Reusing it
avoids copying the showcase's three.js extraction/rebuild/export path and
keeps the edit in the gltf-transform document.

**Status.** Agreed 2026-12-01. Measured production build: editor 1,056.33 kB
minified / 292.51 kB gzip (M4: 954.12 kB / 259.22 kB; +102.21 kB /
+33.29 kB), plus the two wasm assets (44.68 kB lightmapper, 173.40 kB
xatlas) as static files.

### D-21 AO source — parsed gltf-transform document

**Decision.** Bake inputs are extracted from the default scene of the parsed
gltf-transform document: node world matrices transform positions and normals,
missing normals are computed per vertex, and non-triangle primitives are
reported and skipped. The viewport is reloaded from a temporary in-memory GLB
after a successful bake; it is never the source of truth for saving.

**Rationale.** One document model for preview, explore, bake and save; the
three.js graph is lossy for structure and extension data.

**Status.** Agreed 2026-12-01.

### D-22 AO write-back — xref rebuild

**Decision.** Every baked primitive is rebuilt through
`UnwrappedObject.xref`: existing attributes and morph targets are copied from
the source accessors, `TEXCOORD_n` is added from the atlas, indices are
replaced with the unwrapped list, and shared meshes are cloned per node
instance before applying instance-specific AO. Materials shared with an
unbaked primitive are cloned for the baked users.

**Rationale.** xatlas duplicates vertices at chart seams, so the source index
buffer cannot address the new UVs. The mapping preserves UV0, colours, skin
data, tangents and winding without a lossy re-export.

**Status.** Agreed 2026-12-01.

### D-23 AO texture coordinates — always `TEXCOORD_1`

**Decision.** All baked primitives store the atlas on `TEXCOORD_1` and every
baked material's `occlusionTexture.texCoord` is 1. Existing AO on that set is
replaced. If a non-occlusion texture (including a material-extension texture)
already samples `TEXCOORD_1`, the bake is refused with a named conflict before
the document changes; it never silently switches sets or overwrites the other
texture.

**Rationale.** Owner chose the conventional fixed set for predictable output
and maximum viewer compatibility. The collision guard keeps that convention
from destroying an existing second UV map.

**Status.** Agreed 2026-12-01.

### D-24 AO image — 8-bit grayscale PNG

**Decision.** The float lightmap's red channel is clamped to 0..1 and encoded
as an 8-bit grayscale PNG with a small dependency-free writer (CRC32,
Adler-32, stored deflate blocks). The image is stored unflipped. The glTF
occlusion slot reads the red channel, so grayscale is sufficient.

**Rationale.** No canvas or zlib dependency, deterministic bytes for repeated
bakes, and a valid standard glTF image.

**Status.** Agreed 2026-12-01.

### D-25 Save after bake — self-contained container

**Decision.** The AO image is embedded in the document. A GLB save keeps the
image in the binary chunk; a `.gltf` save uses data URIs for the AO image and
for every rewritten buffer, so no sidecar file is needed. The `embedResources`
serialization mode is enabled for the rest of the editing session once a bake
has happened (or when the opened `.gltf` already contains data URIs); ordinary
saves before a bake keep their existing external-URI behavior.

**Rationale.** "Save it inside the container" is the requested outcome; a
`.gltf` with a new external PNG or `.bin` would be incomplete.

**Status.** Agreed 2026-12-01.

### D-26 Bake dirty/save lifecycle — revision snapshot

**Decision.** A successful bake increments a document edit revision. Dirty is
`edit revision differs from saved revision || relink changes differ from the
saved relinks`. A save captures the revision at request time and confirms only
that revision, so a bake or generator apply that lands during an in-flight
save leaves the tab dirty. Save success updates the baseline and `sourceBytes`
from the saved bytes. Relink/revert is refused while an unsaved document edit
exists because those flows reparse the source; the notice asks the user to
save or reload first. D-36 extends the same revision to generator apply.

**Rationale.** Reuses the established relink/dirty contract and prevents a
background edit from being mistaken for saved state.

**Status.** Agreed 2026-12-01.

### D-27 AO UI — compact sidebar section

**Decision.** The sidebar gets a compact Ambient occlusion section with a
`draft|preview|final` quality select, a Bake AO action, a progress bar with
Cancel while running, and a result summary (atlas dimensions, triangles,
charts, UV set, dropped/skipped geometry). Defaults: `preview`, 1024²,
8-texel padding, one bounce. The action is hidden for read-only documents and
disabled with a reason for unresolved references, missing triangle geometry or
a `TEXCOORD_1` conflict. One bake at a time; the studio is lazy and disposed
with the plugin.

**Rationale.** The bake is a document edit, not a generator preview; a fixed
sidebar section keeps it discoverable without a separate panel or consent
step.

**Status.** Agreed 2026-12-01. D-29 later moves this section from the
editor iframe into the shell's secondary side panel; the compact section
itself is unchanged.

### D-28 Preview stage — ground plane and shadow-casting key light

**Decision.** The preview scene renders the asset on a theme-aware ground
plane and lights it with a shadow-casting directional key light
(`PCFSoftShadowMap`, 2048² shadow map). The plane sits just below the
asset's bounds; its size and the light's orthographic shadow frustum derive
from the asset's bounding sphere, so tiny and very large assets both get
usable contact shadows. Loaded meshes — and transient generator previews —
cast and receive shadows. The stage belongs to the viewport only: it is
never part of the document model, explorer, saved file or node
associations.

**Rationale.** Environment lighting alone leaves the asset visibly
unanchored; ground contact and a cast shadow make scale, orientation and
detail legibility immediate. Deriving the plane and shadow camera from the
asset bounds avoids fixed-size assumptions that break on millimetre- or
kilometre-scale models.

**Status.** Agreed 2026-12-01 (owner request). Implemented in the
`preview-ground-and-shadows` change and deployed as plugin `0.4.0` in
workflow 46661582127; no permission, manifest, document, save or consent
changes.

### D-29 Inspector UI — shell-owned secondary side panel

**Decision.** All inspector UI moves out of the editor iframe into one
plugin panel contributed at `location: "secondary"` (`id: "structure"`,
entry `panel.html`). The glTF file editor declares `companionPanels:
["structure"]`, so the shell reveals the panel with the active glTF tab.
The editor keeps the viewport, notices and the full save/document path; the
panel is a view frame with no file writes or dirty state.

The editor publishes serialisable snapshots on `local/gltf-panel-state`;
the panel sends targeted intents on `local/gltf-panel`. Every message names
the editor `instanceId`, snapshots carry a monotonic revision plus a
document revision, and the panel follows `activeEditor`/`editor/active` so
one panel tracks whichever glTF tab is active. Explorer groups remain
lazy: the panel requests a group's entries only when it expands. A picker
runs in the panel because the shell requires the requesting frame to own
focus (C11), then the editor reads the selected path. Generator and AO
actions are commands to the editor, which remains the only writer.

This requires the Exo view client, panel registration and active-editor
context: vendored SDK `1.11.0` and shell `>=0.11.0` (the latter also covers
`companionPanels` on a file editor). Permissions, globs, editor rendering
and the save path are unchanged. Panels and companion bindings are excluded
from the consent fingerprint, so existing users are not re-prompted; shells
older than `0.11.0` report `incompatible-engine` instead.

**Rationale.** The in-frame sidebar duplicated shell chrome, made the
viewport narrower, and could not follow the active tab when several assets
were open. A shell panel gets the workbench layout, theme, width and
persistence for free, and leaves the editor frame responsible only for the
3D surface and the document.

**Status.** Agreed 2026-12-01 (owner request). Implemented in the
`exo-side-panel` change with the vendored SDK refreshed unmodified to
`1.11.0`; unit/build gates and the full Playwright suite pass against the
deployed shell `0.13.0`. Released as plugin `0.5.0` and deployed in
workflow 46749827903; the deployed manifest reports the secondary
`structure` panel, `companionPanels`, engine `>=0.11.0` and the unchanged
permission set.

### D-30 AO atlas density — texels-per-unit control

**Decision.** The AO bake sizes its shared atlas by density instead of a
fixed resolution. `lightmap-studio` is upgraded to `^0.3.0`, whose
`atlas.texelsPerUnit` packs the smallest rectangle for the scene at that
density; the default is 16 texels per world unit (glTF linear units are
metres). The side panel adds a numeric **Texels/unit** control beside the
quality select, with a 0.1–512 range and 16 as the default. Quality stays an
independent sampling preset; changing it does not reset the density. The
studio's default 4096-pixel cap still applies, and the result summary reports
the effective density after any cap. Chart padding stays 8 texels and the AO
bake stays at one bounce.

**Rationale.** Fixed 512/1024 atlases over-allocate small props and
under-allocate large scenes. Density tracks scene scale, yields rectangular
non-power-of-two atlases, and matches the upstream lightmap-studio showcase.
Keeping quality independent lets users trade sampling quality against atlas
density rather than coupling both.

**Status.** Agreed 2026-12-02 (owner request). Implemented in the
`m5-ao-bake` change; supersedes D-20's `0.2.0` engine pin for the density API
and D-27's fixed-atlas default. Released as plugin `0.6.0` and deployed in
workflow 46854350058; the deployed manifest reports `0.6.0` and the panel
bundle exposes the **Texels/unit** control.

### D-31 AO chart padding — user-controlled, default 8

**Decision.** The AO section exposes chart padding as a select with 0, 1, 2,
4, 8, 12, 16, 24 and 32 texels; the default stays 8 and the value is passed as
`atlas.padding`. The result summary reports the padding used and the atlas
utilization. The section explains that padding is reserved around every chart
and that 0–2 trades atlas size against dilation bleed. `lightmap-studio` and
xatlas define padding as whole texels and reject fractional values, so
sub-texel settings such as 0.5 or 0.2 are not offered; 0 and 1 are the tightest
available values. At 0 the packer's bilinear safety margin remains, but AO
dilation has no explicit gap to expand into.

**Rationale.** Density reduction appeared ineffective because per-chart padding
dominated. On `DamagedHelmet.glb` (843 charts), padding 8 packs 644×644 at
1 texel/unit and 692×696 at 16; padding 2 packs 248×248 and 300×304; padding 1
packs 138×138 and 222×226; padding 0 packs 120×124 and 172×168. Exposing the
low values makes the trade-off explicit while keeping the safer default for AO
dilation.

**Status.** Agreed 2026-12-02 (owner request), together with D-32/D-33.
Implemented in `uv-atlas-view`; released as plugin `0.7.0` and deployed in
workflow 46863753414. The 0/1 options follow up in `0.7.1`, deployed in
workflow 46866699872.

### D-32 UV view — canvas 2D over the document model

**Decision.** The editor stage offers a `3D | UV` switch. The UV view is a
canvas 2D surface built from the parsed `@gltf-transform` document, not a
second three.js scene. It lists every `TEXCOORD_n` set and every texture,
draws the selected set over the selected texture with per-island colors and
stronger chart boundaries, supports wheel zoom, drag pan and Fit/double-click,
and reports triangles, islands, bounds, outside-0–1 counts and texture
dimensions. Browser-decodable images are decoded from the document bytes; KTX2
and other undecodable formats still show the wireframe with an explicit status.
The 3D viewport stays alive but is covered while the UV surface is active.

**Rationale.** The document already contains everything the inspector needs,
so the view works without WebGL, without re-parsing through the three.js
loader, and without large snapshots crossing into the shell panel. Canvas 2D
keeps the bundle and lifecycle small. Island connectivity matches xatlas's
duplicated seam vertices for the baked `TEXCOORD_1` and approximates authored
seams for other sets.

**Status.** Agreed 2026-12-02 (owner request). Implemented in `uv-atlas-view`;
preview-only, no manifest, permission, document or save change. Released as
plugin `0.7.0` and deployed in workflow 46863753414.

### D-33 AO atlas entry point — View atlas

**Decision.** A successful AO bake records its atlas summary (dimensions,
effective density, padding, chart count, utilization, UV set). The result adds
**View atlas**, which switches the stage to UV, selects the occlusion texture
and its UV set, enables chart colors and shows those atlas statistics. A
document opened with an existing occlusion texture can still reach the same
view through the general UV switch.

**Rationale.** The atlas view is most useful immediately after a bake; a direct
entry point avoids hunting for the texture and UV set by hand. Keeping it a
view action preserves the preview-only boundary.

**Status.** Agreed 2026-12-02 (owner request). Implemented in `uv-atlas-view`;
released as plugin `0.7.0` and deployed in workflow 46863753414.

### D-34 Generator apply — clone, copy, then swap

**Decision.** Applying a TENON preview parses the validated GLB into a
temporary `@gltf-transform` document, clones the open document with
`cloneDocument`, verifies the wrapper still carries the previewed payload,
copies the generated scene's single root with `copyToDocument`, replaces only
the wrapper's baked children, writes the applied draft to
`parameters.values`, prunes orphaned resources and unpartitions the buffers.
The candidate is serialized to GLB before the editor swaps it in; any failure
leaves the live document, revisions, dirty state and baseline untouched.
`@gltf-transform/functions` is added for these helpers. Output with codecs the
document model cannot decode fails closed with a named error.

**Rationale.** The extension requires the baked subtree and `parameters.values`
to change together. Mutating the live document risks a half-applied edit when
the writer or a later step fails; the clone makes the operation atomic.

**Status.** Agreed 2026-12-02 (owner request). Implemented in
`m6-tenon-apply`.

### D-35 Generator apply — only a current, successful preview

**Decision.** The side panel offers **Apply to document** only when the last
successful preview matches the current draft values, the payload is valid, no
rebuild is running and the document is editable. Apply never triggers a hidden
rebuild; users preview first when values changed. The stored values are the
explicit applied draft (including descriptor defaults), so the payload exactly
describes the baked mesh. The wrapper keeps its name, transform, extras, node
identity and unknown payload fields.

**Rationale.** Consent, source hashing, sandbox validation and the applied
bytes stay tied to one auditable preview. Writing inferred values would leave
the payload ambiguous about the mesh that was actually generated.

**Status.** Agreed 2026-12-02 (owner request). Implemented in
`m6-tenon-apply`.

### D-36 Generator apply — ordinary unsaved document edit

**Decision.** Apply increments the generic document revision (the former bake
revision), marks the tab dirty without writing the workspace file, refreshes
the explorer/inspector/preview and exposes the applied state in the panel.
Save captures the revision at request time, so an apply during an in-flight
save keeps the tab dirty; save success establishes the applied document as the
new baseline. Relink/revert are refused while any document edit (apply or AO
bake) is unsaved. A `.gltf` save after apply becomes self-contained by
embedding generated and rewritten buffers/images as data URIs; GLB keeps them
in the binary chunk. The applied mesh is the AO bake source.

**Rationale.** One dirty/save contract covers reference repairs, AO and
generator apply. Reparsing for a relink would discard the applied subtree, and
a `.gltf` with new external sidecars cannot be written by the plugin.

**Status.** Agreed 2026-12-02 (owner request). Implemented in
`m6-tenon-apply`; released as plugin `0.8.1` (0.8.0 shipped the initial apply;
0.8.1 keeps source approval across it) and deployed in workflow 46883670044.

### D-37 AO ground plane — bake-only occluder, off by default

**Decision.** The Ambient occlusion section gets a **Ground plane** checkbox,
off by default. When enabled, the bake passes one synthetic world-space quad to
`lightmap-studio@0.4.0` as `BakeInput.occluders`. The quad follows the preview
ground plane's placement (D-28): its Y is the asset's lowest world-space point
minus `radius * 0.002`, it is centred on the asset bounds, and its 50x diameter
is derived from `max(size.x, size.z, radius)`. It is never unwrapped, never
added to the document, explorer, preview or saved output, and never affects the
atlas, chart count, utilization, density, lit-object count or baked triangle
count. The result summary marks a bake that used it. Occluders are black
absorbers drawn in every hemisphere pass; with the plugin's one bounce they
block sky without reflecting it.

**Rationale.** `lightmap-studio@0.4.0` makes occlusion geometry a supported
input, so the bake can reproduce the grounded preview's contact darkening
without polluting the asset or the atlas. Keeping the option off preserves
existing bake output. Deriving the quad from the plan's world-space positions
keeps the document model independent of the three.js viewport and consistent
with the bake transforms. The old zero-radiance emitter workaround is
undocumented and deprecated by the studio.

**Status.** Agreed 2026-12-02 (owner request). Implemented in
`ao-ground-plane` and deployed as plugin `0.9.0` in workflow 46901489682 after
unit/build, the headless grounded-vs-plain bake and the full e2e suite passed.

## Open items

- **`contributes.configuration`** (workspace settings such as lighting or
  grid defaults) — deferred; would use the already-granted `config/changed`
  channel, no new permission needed.
- **Draco/Meshopt editing** — those decoders are deliberately not bundled
  for the document model in M3; affected documents stay read-only. A
  later milestone can add the codec modules without changing the relink
  UX.

## Change log

- 2026-12-02 (5) AO ground plane: added an off-by-default **Ground plane**
  option to the AO section. The bake derives a world-space quad from the plan
  bounds and passes it as `lightmap-studio@0.4.0` `BakeInput.occluders`, so
  it occludes sky without entering the document, atlas, counts or save. The
  result summary marks grounded bakes; the headless smoke compares grounded and
  plain means. D-37 records the decision; `ao-ground-plane` carries the spec
  delta. Released as plugin `0.9.0` and deployed in workflow 46901489682.

- 2026-12-02 (4) TENON apply: added **Apply to document** to the generator
  panel. Apply copies the validated generated subtree under the TENON wrapper
  and writes the applied values into the raw payload on a cloned document,
  marks the tab dirty without saving, refreshes the preview/explorer and makes
  the mesh available to AO, Save and Save As. The bake revision became the
  generic document revision; relink/revert are refused while an applied
  generator or bake is unsaved. D-34 to D-36 record the decisions;
  `m6-tenon-apply` carries the spec deltas. Released as plugin `0.8.0` and
  deployed in workflow 46881350860. Patch `0.8.1` remaps the generator source
  approval after Apply so later live rebuilds do not ask for consent again;
  deployed in workflow 46883670044.

- 2026-12-02 (3) Tight AO padding: added 0 and 1 texel options to the chart
  padding select. `lightmap-studio`/xatlas use whole-texel padding, so
  fractional values are rejected; 0 and 1 are the tightest available settings.
  The hint and result warning now call out the dilation trade-off. D-31
  records the range; released as plugin `0.7.1` and deployed in workflow
  46866699872.

- 2026-12-02 (2) UV/atlas view and AO padding: added a canvas 2D `3D | UV`
  editor switch with UV-set/texture selection, colored chart boundaries,
  zoom/pan and statistics; added AO **View atlas**; exposed AO chart padding
  (2–32, default 8) and atlas utilization. D-31 to D-33 record the decisions;
  `uv-atlas-view` carries the new capability and the M5 change carries the
  padding requirement. Preview-only; no manifest or save change. Released as
  plugin `0.7.0` and deployed in workflow 46863753414.

- 2026-12-02 AO atlas density: upgraded `lightmap-studio` to `0.3.0` and
  replaced the fixed 512/1024 atlas with `atlas.texelsPerUnit`, exposed as a
  numeric **Texels/unit** control (default 16, 0.1–512) in the shell side
  panel. The result summary shows the effective density after the studio's
  4096 cap. D-30 records the decision; the `m5-ao-bake` change carries the
  spec delta. Released as plugin `0.6.0` and deployed in workflow
  46854350058.

- 2026-12-01 (3) Shell side panel: moved the Structure, Inspector, Reference
  repairs, Ambient occlusion and TENON generator UI out of the editor iframe
  into a `secondary` Exo panel auto-revealed with the active glTF editor.
  Added the SDK `1.11.0` view client, editor/panel local-event snapshots and
  intents, active-editor following and lazy group loading. D-29 records the
  decision; the `exo-side-panel` change carries the spec delta. Permissions
  and save/consent behavior are unchanged; the engine floor rises to
  `>=0.11.0`. Released as plugin `0.5.0` and deployed in workflow
  46749827903.

- 2026-12-01 (2) Preview stage: added a theme-aware ground plane and a
  shadow-casting directional key light with asset-scaled shadow bounds,
  unit coverage and headless visual verification. D-28 records the
  decision; the `preview-ground-and-shadows` change carries the spec delta.
  Preview-only; no document, save, permission or consent change. Released
  as plugin `0.4.0` and deployed in workflow 46661582127.

- 2026-12-01 M5 ambient-occlusion bake: added the `lightmap-studio` bake
  pipeline, fixed `TEXCOORD_1` output with a collision guard, xref write-back,
  grayscale PNG encoding, self-contained `.gltf`/GLB saves, bake revisions and
  the sidebar section. D-20 to D-27 record the decisions; m5-ao-bake is the
  active OpenSpec change. Deployed as plugin `0.3.0` in workflow 46650668534.

- 2026-11-30 (3) Generator toggle scroll fix (0.2.2): made the boolean
  switch the hidden checkbox's positioning context so focusing it scrolls
  the panel body, not the whole iframe document. The long stacker panel no
  longer jumps off-screen on a toggle click. No spec-level behavior change.

- 2026-11-30 (2) TENON addon patch (0.2.1): vendored the pinned
  `ConvexGeometry.js` and `ConvexHull.js` from three.js 0.180.0, extended
  the sandbox allowlist, added runtime/sandbox coverage and fixed a valid
  Polyfork asset that imports `ConvexGeometry`. No spec-level behavior
  changed; the local-runtime policy (D-17) is unchanged.
- 2026-11-30 M4 TENON_generator preview support: raw-payload document
  extension, discovery and full-height parameter panel, isolated iframe with
  a pinned three.js 0.180.0 runtime, hash-verified source acquisition, and
  transient preview rebuilds. D-15 to D-19 record the staged scope, the
  round-trip extension, the sandbox/runtime policy, the panel UX and the
  preview-only boundary. Apply/save remains a follow-up. Archived as
  `2026-11-30-m4-tenon-generator`; specs synced.
- 2026-11-19 (2) First iteration complete: M2 structure explorer and M3
  reference tweaks archived on 2026-11-19. Main specs now cover
  `gltf-preview`, `gltf-structure-explorer` and `gltf-reference-tweaks`.
- 2026-11-19 (1) M3 reference tweaks implemented: picker-only relink with
  a manual fallback (no `workspace:list`, manifest unchanged), vendored
  SDK refreshed unmodified to `1.3.0`, `@gltf-transform/extensions`
  4.5.1 added for extension-preserving saves, dirty/pre-serialized save
  with conflict protection, and a relink/conflict e2e suite. D-05 and
  D-06 record the measured bundle and save clarifications; D-08 records
  the picker-only choice.
- 2026-11-18 (4) M2 structure explorer implemented: `@gltf-transform/core`
  4.5.1 added, workspace-backed document IO, lazy explorer model and
  sidebar/inspector, node focus, reference status, reload/disposal
  coverage. D-05 records the measured bundle delta.
- 2026-11-18 (3) exo-editor shipped the requested workspace picker and
  permissioned directory listing, both additively (SDK 1.3.0). M3 is
  unblocked; D-08 records the shipped API, and the M3 UX/permission choice
  remains open.
- 2026-11-18 (2) Owner closed the open defaults: license is MIT; UI stack
  is Preact (lightweight pick delegated). M3 blocker accepted as-is.
- 2026-11-18 (1) Initial register created from the first-iteration
  discovery session (OpenSpec explore mode); OpenSpec initialized the same
  day.
