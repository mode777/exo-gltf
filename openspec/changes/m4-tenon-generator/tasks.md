# Tasks

## 1. Decisions and extension round-trip

- [x] 1.1 Record the agreed M4 decisions (staged TENON support, raw-payload extension, isolated runtime, panel UX, preview-only scope) as D-15 onwards in `docs/decisions.md`; verify the register renders and the change log is updated.
- [x] 1.2 Add a custom `TENON_generator` document extension that stores the raw node payload, forces the extension optional, and register it in `extensions.ts`; verify an existing TENON fixture opens editable and a read/write round-trip preserves the payload and `extensionsUsed` without `extensionsRequired`.
- [x] 1.3 Add synthetic TENON test assets (a small GLB wrapper with an inline generator and a malformed variant) and round-trip/extension tests, including malformed-payload and required-declaration handling; verify the new tests pass. Relink-save preservation is covered by the integration task.

## 2. Payload model, validation and source policy

- [x] 2.1 Implement the version 1 payload types, defensive parser and validator for envelope, format, ABI, runtime, hash, source, descriptors, values and presets; verify unit tests cover every documented rule and issue path.
- [x] 2.2 Implement parameter effective values, control inference, value validation, preset merge, reset and discard helpers; verify unit tests cover all control kinds, colour normalisation, step tolerance, defaults and missing values.
- [x] 2.3 Implement host source acquisition: HTTPS validation, inline source handling, size caps, strict UTF-8, SHA-256 and mismatch reporting, with an in-session cache; verify unit tests cover known hashes, inline vs URL, mismatches, oversized input and non-UTF-8 bytes.

## 3. Discovery and the generator panel

- [x] 3.1 Build the generator catalog from the document and add the Generators explorer group, node markers, parameter counts and generator-aware focus; verify explorer-model and app tests cover one, several, malformed and absent generators.
- [x] 3.2 Add the full-height generator panel with schema-ordered controls, presets, reset/discard, status, provenance/licence/source disclosure and the first-run consent dialog; verify jsdom tests cover rendering, editing, preset merging, invalid values and disclosure.
- [x] 3.3 Add the stage pill and panel/back navigation, including selecting a generator from the tree and returning to it; verify app tests cover opening, closing and restoring the tree.
- [ ] 3.4 Extend the theme styles for the panel, controls, statuses and high-contrast/light themes; verify the panel is readable in all three themes and no layout regression occurs in the existing sidebar.

## 4. Sandbox, runtime and output validation

- [x] 4.1 Vendor the pinned three.js `0.180.0` runtime files (`three.module.min.js`, `GLTFExporter`, `BufferGeometryUtils`) with a README, source URLs, hashes and MIT licence; verify a test checks the file hashes and `THREE.REVISION === '180'`.
- [x] 4.2 Add the static sandbox page and runner with a strict CSP, relative import map and nonce, plus the private `MessageChannel` handshake; verify a focused headless-browser spike loads the page, imports `three`, runs a trivial Blob module and posts a GLB back.
- [x] 4.3 Implement the host sandbox client: iframe lifecycle, port handshake, run tokens, source/entry/values message, timeout, stale-result rejection and teardown; verify unit tests with a fake sandbox transport and a manual timeout/error case.
- [x] 4.4 Implement output validation and preview parsing: GLB/JSON limits, no external URIs, no TENON or unsupported extensions, no Draco/KTX2/Meshopt, one non-Scene root and forbidden material features; verify tests cover each rejection and a valid generated GLB.

## 5. Preview orchestration and lifecycle

- [x] 5.1 Add the viewport node-children override API and resource ownership: replace/restore/clear, generated-resource disposal, baked-child preservation and camera stability; verify unit tests for pure override state and an e2e/preview check that the wrapper transform is unchanged.
- [x] 5.2 Wire the editor flow: consent, fetch/hash, run, parse, swap, live debounce, stale runs, retry, discard, and clearing on reload/relink/dispose; verify tests cover success, hash mismatch, invalid value, sandbox failure, discard and relink.
- [x] 5.3 Add specific notices and preview-only copy for all failure paths and the deferred Apply; verify no failure produces a blank frame and Save still returns the unchanged baseline.
- [x] 5.4 Ensure the sandbox, preview resources, object URLs, timers and pending results are released on disposal; verify a disposal test observes no later UI update or socket.

## 6. Integration and verification

- [x] 6.1 Run the full unit suite, typecheck and production build; verify all pass and the main bundle/runtime asset sizes are recorded.
- [x] 6.2 Add and run the synthetic e2e fixture: open a TENON GLB, open the panel, change a value with Live on, confirm the preview status, try an invalid value and a hash mismatch, and confirm Save returns the baseline; verify the Playwright test passes.
- [x] 6.3 Manually verify against a locally wrapped real Polyfork TENON GLB (not committed): consent, fetch/hash, change faction/roof pitch/colour, preview updates, no document dirty, relink survives; verify no generator source was added to the repo.
- [x] 6.4 Update `docs/roadmap.md`, `AGENTS.md`, the manifest/package version to `0.2.0` and any README notes; verify docs describe the preview-only scope and the follow-up Apply change.
- [ ] 6.5 Run the deployed-shell checklist: manifest and runtime assets return 200 with CORS, the plugin mounts, consent is unchanged, and the sandbox works against the deployed shell; verify the e2e suite passes with `EXO_EXPECT_DEPLOYED=1`.

## 7. Deploy

- [ ] 7.1 Commit the change with concise imperative messages and push to `main`; verify the GitHub Pages workflow completes successfully.
- [ ] 7.2 Verify the deployed manifest and runtime assets are served with the expected content types and CORS, and run the deployed e2e coverage once propagation completes.

## Workflow follow-up

- Archive `m4-tenon-generator` after the deployed verification and project review are complete.
- Open the follow-up Apply/save change (`@gltf-transform/functions`, `.gltf` data-URI embedding, dirty/save integration).
