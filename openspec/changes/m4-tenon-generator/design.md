# Design

## Context

See `proposal.md` for motivation. The relevant current state:

- `@gltf-transform` models the structure document (D-05). It drops unknown node
  extensions on write, and `extensions.ts` deliberately marks any document with
  an unregistered extension read-only. A TENON file therefore cannot be
  edited or re-saved without a custom extension.
- The editor is a cross-origin Exo frame with `workspace:read`,
  `workspace:write` and `events:subscribe`. It must never execute untrusted
  code in its own realm.
- The viewport is an imperative three.js island (`viewport.ts`) over a Preact
  UI (`app.tsx`). It loads the document bytes with `GLTFLoader` and keeps
  node-index → `Object3D` associations.
- The plugin bundles three.js `0.181`. The TENON example requires `0.180.0`,
  so a sandbox cannot reuse the editor bundle as its runtime.
- The public Polyfork GLB does not carry TENON; only its export flow adds it.
  The example payload's source is 33 KB, CORS-enabled and hash-verified; it
  imports only `three` and `three/addons/utils/BufferGeometryUtils.js`.

## Goals / Non-Goals

**Goals:**

- TENON-bearing documents stay editable and round-trip their payload.
- A full-height generator panel with schema-driven controls, presets,
  provenance and licence.
- A safe, bounded, isolated preview rebuild that never touches the document.
- Live preview after one explicit consent, with a Live toggle.

**Non-Goals:**

- Writing parameter values or rebuilt geometry to the file. Apply/save is a
  follow-up change.
- Source authoring, preset creation, or editing the generator module.
- Supporting arbitrary runtimes or the full three.js addons tree.
- Khronos registration or changes to the extension contract.

## Decisions

### D1: A raw-payload custom document extension

`TENON_generator` becomes a custom `@gltf-transform` `Extension` with a
node-attached `ExtensionProperty` holding a deep clone of the raw payload.
`read()` attaches the payload from `nodes[i].extensions`; `write()` writes it
back; the library adds `extensionsUsed` automatically. The extension is always
optional: `read()` forces `setRequired(false)`, and a file that declares it
required gets a warning and is written as used-only.

This preserves unknown optional fields, malformed payloads and ordering of
known fields better than a typed property graph, and it avoids inventing a
second document representation. Alternatives: raw JSON splicing around
`@gltf-transform` (loses graph integration and prune/save behavior) or a typed
property graph (loses unknown fields).

I verified the approach locally: read + write preserves a nested payload,
`cloneDocument` preserves the extension, and `extensionsUsed` is added without
making it required.

### D2: A hand-written version 1 validator

`tenon.ts` owns the payload types, a defensive parser and a validator for the
normative v1 rules: envelope, format, ABI, runtime, hash shape, source/https
rules, unique keys and key regex, descriptor types and constraints, values,
presets, colour format and step tolerance. Unknown descriptor/payload fields
are preserved and ignored.

A hand-written validator gives precise issue paths and adds no runtime
dependency; `ajv` would be larger and stricter than the documented rules. The
parser never repairs a payload: invalid data stays inspectable and rebuild is
disabled.

### D3: An opaque-origin iframe, one per generator, with a private port

The sandbox is a static page under the plugin root,
`plugin/public/tenon-sandbox.html`, loaded in a hidden `<iframe
sandbox="allow-scripts">` without `allow-same-origin`. The host creates a
`MessageChannel`, posts one port to the iframe after `load`, and talks only over
that port. The sandbox never receives shell or SDK access; the Exo gate rejects
its `window` messages because the source is not the shell parent.

The iframe is recreated for a new generator or after an error/timeout. A run
token makes stale results ignorable. The host uses a strict CSP meta in the
sandbox page:

```
default-src 'none'; script-src 'self' 'nonce-tenon' blob:;
img-src blob: data:; connect-src 'none'; frame-src 'none';
worker-src 'none'; base-uri 'none'; form-action 'none'
```

The inline import map uses a static nonce and relative URLs so the same page
works in dev and under `/exo-gltf/`. `object-src 'none'` is added by
`default-src`.

Alternatives: a Worker (no DOM for `GLTFExporter`, same-origin storage risk)
or the editor realm (unacceptable — the editor has workspace access). The
opaque iframe is the browser mechanism the extension spec recommends.

### D4: Pin a small three.js 0.180.0 runtime

Vendor only what version 1 generators in this ecosystem need:

| File | Size |
| --- | --- |
| `three.module.min.js` | ~331 KB |
| `three.core.min.js` | ~372 KB |
| `addons/exporters/GLTFExporter.js` | ~86 KB |
| `addons/utils/BufferGeometryUtils.js` | ~35 KB |

They sit in `plugin/public/tenon-runtime/three-0.180.0/` with a README listing
the source URLs, SHA-256 and MIT licence. The sandbox imports `three` and
`three/addons/...` through the import map; the host reports `THREE.REVISION`
and refuses anything other than `180`.

A preflight scan rejects relative imports, `import.meta`, dynamic `import()`
and bare specifiers outside the supported set. Unknown addons fail with a
named error instead of fetching the payload's `generator.imports` URLs. The
payload's import map is shown informationally but never fetched; the local
runtime is the trust anchor. Alternatives: fetch unpkg with consent (network
in the sandbox, integrity and CSP complexity) or reuse the editor's three
0.181 (silent minor-version mismatch).

### D5: Host-owned source acquisition and consent

The host, not the sandbox, fetches the source:

- Only absolute `https://` URLs; `credentials: 'omit'`, CORS, no source
  rewriting.
- 2 MB source cap; `Content-Length` and actual bytes checked.
- Strict UTF-8 decode; SHA-256 over the exact bytes; compare with the declared
  lowercase hex hash before execution.
- Inline source is hashed from its UTF-8 encoding and marked as embedded.
- A per-document, per-generator consent record covers the source hash. The
  first preview shows source kind/origin, expected hash, runtime, licence and
  provenance; opening a file never fetches or executes anything.
- Fetched sources are cached in memory by `url#sha256` for the session.

A URL that fails CORS, returns non-2xx, is too large, is not UTF-8, or does not
match the hash produces a specific error and keeps the baked preview.

### D6: Preview replacement lives in the viewport, parsing outside it

The editor parses the validated GLB with a plain `GLTFLoader` (no Draco/KTX2/
Meshopt decoders) and takes the single root child of the generated scene. The
viewport gains:

```ts
replaceNodeChildren(index: number, children: Object3D[]): boolean
restoreNodeChildren(index: number): void
clearNodeOverrides(): void
```

`replaceNodeChildren` stores the wrapper's baked children, removes them, adds
the generated child and requests a frame. `restoreNodeChildren` disposes the
generated child, re-adds the baked children and forgets the override.
`clearNodeOverrides` restores every override before a document load or full
disposal. The wrapper object itself, its transform, name and extras are never
touched. The camera is not reframed on every value change; the existing
selection focus can frame the wrapper on demand.

Baked children are not disposed when temporarily removed; they remain owned by
the loaded scene. Only generated preview children are disposed on replacement
or restore. On a document load, overrides are restored before the old scene is
disposed.

### D7: Full-height panel with live preview after one consent

Selecting a generator switches the sidebar to a dedicated full-height panel
with a Back to structure action. The panel shows:

- header: provenance title, asset id, runtime, source kind and a status pill
- preset chips and a Custom indicator
- schema-ordered controls: range + number + unit, select, colour swatch + hex,
  toggle or text, with 2-line descriptions and accessible labels
- footer: Preview, Reset, Discard, a Live toggle and the last-run status
- disclosures for source/imports/hash/licence/provenance and a first-run
  consent dialog

Live is off until the first explicit Preview/consent. After consent, valid
changes schedule a 300 ms debounced rebuild; stale tokens are ignored. Live
can be switched off, leaving the explicit Preview button. Values that fail
validation never schedule a run. The panel distinguishes changed values,
descriptor defaults and the last successful preview.

The stage carries a small "Parametric asset" pill that opens the panel, so a
generator is discoverable without knowing the explorer group.

### D8: Preview state is not document state

The document model, the stored `parameters.values` and the baked subtree are
untouched by preview. The editor keeps a transient preview record (node index,
draft values, generated GLB, status). It is cleared by:

- Discard, which restores the baked children and the loaded values
- Reload or relink, whose `loadPreview` call installs a new scene and clears
  viewport overrides
- Disposal

`syncDirty` keeps its current reference-edit meaning. `saveQueue.save(false,
baseline)` returns the baseline even while a preview is displayed. The panel
states "Preview only — not saved" so the behavior is explicit. Apply/save is
the follow-up change; it will consume the same last successful preview record.

### D9: Discovery in the explorer and in the stage

The editor builds a generator catalog from the document's TENON properties
before building the explorer model. The explorer model gains a Generators group
with one entry per node (display name, provenance title, parameter count or
"invalid payload"). Node entries gain a `generator` detail and marker.
`focusNodeIndex` handles generator entries through their `nodeIndex`.

Selecting a generator entry focuses the wrapper, opens the panel and leaves the
document clean. The panel can be closed back to the tree; the tree selection
stays.

### D10: Failure is specific, local and non-destructive

Every failure path maps to a stable code and a short message: unsupported
runtime/format/import, hash mismatch, source fetch/CORS/size/UTF-8, consent
declined, sandbox load, timeout, generator throw, non-Object3D result,
serialization failure, output size, external URI, unsupported extension,
forbidden feature. The baked or previous preview stays visible; the panel shows
the error and a retry. No failure produces a blank frame or a document edit.

Output limits (initial values):

| Limit | Value |
| --- | --- |
| Source bytes | 2 MB |
| Values / descriptors | 256 / 256 |
| GLB bytes | 8 MB |
| JSON chunk | 2 MB |
| Nodes | 20,000 |
| Meshes / primitives | 2,000 / 10,000 |
| Triangles | 2,000,000 |
| Materials / textures | 1,000 / 64 |
| Image bytes | 8 MB total |
| Run timeout | 12 s |
| Sandbox load timeout | 5 s |

The output JSON is checked before parsing: core 2.0, no external URIs, no
TENON, extensions within the plugin's supported set, counts within limits.
`userData` is cleared before export and `extras` are stripped from the preview
scene. Generated textures are allowed in preview; `.gltf` apply will need
data-URI embedding in the follow-up.

### D11: Resource ownership and disposal

The sandbox is removed on success, error, timeout and disposal; its port is
closed and timers are cleared. Generated preview geometries/materials/textures
are disposed on replace/restore/dispose. Object URLs created by the preview
loader are revoked. Pending run tokens are invalidated so late results cannot
touch the UI. The viewport's existing `disposeScene` is extended to include
override cleanup.

### D12: Deployment and compatibility

All new assets are static files under `plugin/public/`, inside the plugin
root, so GitHub Pages serves them with the existing workflow. No manifest
permission, editor glob or consent surface changes. The manifest/package
version bumps to `0.2.0`. The main editor bundle grows only by the panel,
extension and host orchestration; the 820 KB runtime is served as static
assets on demand.

## Risks / Trade-offs

- **CSP `'self'` in an opaque origin may not match the sandbox's module URLs**
  → spike early; if it fails, add the exact deployed/local origins to the CSP
  or serve the sandbox from a separate static origin. This does not change the
  spec or approach.
- **The shell might not permit nested iframes** → spike early; fallback is a
  separate static origin or a worker with a small DOM-free exporter, which
  would be a design change and must be surfaced before implementation.
- **Import maps / dynamic Blob imports differ across browsers** → verify in
  Chrome/Edge, the shell's supported surface; fail closed elsewhere.
- **Source URL drift breaks an old payload** → hash mismatch is explicit and
  non-destructive; inline source remains available for pinned assets.
- **`GLTFExporter` cannot represent some materials** → reject `ShaderMaterial`
  and unsupported types before export; report and keep the baked mesh.
- **Large or malicious output** → byte/structure caps, no external URIs, no
  compression decoders, timeout and fresh realm.
- **CSP does not stop every exotic exfiltration channel** → best-effort browser
  isolation; the editor and workspace are never reachable from the sandbox.
- **Preview/dirty confusion** → the panel says preview-only, Save returns the
  baseline, and Apply is clearly deferred to the follow-up.
- **Relink after a preview clears the preview** → expected; the document
  reparse installs the baked state and the panel keeps the draft for a retry.
- **Licence constraints on Polyfork source** → reference mode by default,
  inline source only from the file with a warning; no source is committed.

## Migration Plan

1. Land the extension round-trip and validator first; TENON files become
   editable but the panel is inert.
2. Add discovery and the read-only panel.
3. Add the sandbox and preview; keep the document unmodified.
4. Verify against the deployed shell and a real Polyfork TENON export.
5. Follow-up change adds Apply/save (`@gltf-transform/functions`, data-URI
   embedding for `.gltf`, dirty/save integration).

Rollback is a normal revert: the extension registration can be removed and
TENON documents return to read-only; no stored format changes.

## Open Questions

None that change the specs or approach. The sandbox CSP/nested-iframe spikes
are implementation checks with a stated fallback.
