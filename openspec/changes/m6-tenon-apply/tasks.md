# Tasks

## 1. Apply engine

- [x] 1.1 Add `@gltf-transform/functions` and a `tenon-apply` module that parses the previewed GLB, clones the document, verifies the wrapper payload, copies the generated root, replaces the baked children, updates `parameters.values`, prunes orphans and unpartitions buffers.
- [x] 1.2 Return the wrapper's post-apply node index and fail closed for invalid values, non-generator nodes, changed payloads, missing scenes and multi-root output.
- [x] 1.3 Cover successful apply, unknown-field preservation, stale values, multi-root output, non-generator nodes, invalid GLB, node-index shifts, `.gltf` embedding and AO bake-plan visibility with unit tests.

## 2. Editor lifecycle

- [x] 2.1 Generalize the bake revision tracker to document revisions and update AO, save capture/confirm and dirty sync.
- [x] 2.2 Apply the generated output on a cloned document, serialize the candidate, and only then swap it into the editor; reload the viewport from the applied document.
- [x] 2.3 Mark the tab dirty, refresh explorer/repair/catalog/AO availability/UV view, preserve an open generator panel across the node-index change, and expose applied state.
- [x] 2.4 Add the applied notice, provisional-preview failure notice and generic unsaved-edit relink refusal.
- [x] 2.5 Keep apply blocked for read-only documents, stale previews and running rebuilds; report apply failures in the panel and as notices.

## 3. Panel and protocol

- [x] 3.1 Add the Apply intent, applied state and dirty flag to the panel protocol and snapshot bridge.
- [x] 3.2 Add the Apply to document button, current-preview eligibility and applied/unsaved status copy.
- [x] 3.3 Update panel/unit fixtures for the new protocol fields and actions.

## 4. Verification

- [x] 4.1 Unit suite, typecheck and production build pass.
- [x] 4.2 Targeted TENON e2e passes on the verification server: preview-only save stays byte-identical; Apply marks the tab dirty, then Ctrl+S writes a changed, reopenable file.
- [x] 4.3 Full e2e suite passes (19 passed, 3 skipped real-fixture tests) on the verification server.
- [x] 4.4 Update `docs/decisions.md`, `docs/roadmap.md`, `AGENTS.md` and the change verification notes.
- [x] 4.5 Deploy through the Pages workflow and verify the deployed manifest and Apply flow. Released as plugin `0.8.1` (0.8.0 shipped apply, 0.8.1 keeps source approval across it) in workflow 46883670044.
