# Tasks

## 1. Dependency baseline

- [x] 1.1 Upgrade `lightmap-studio` to `^0.4.0` in `plugin/package.json`, refresh the root lockfile, and verify `npm ls lightmap-studio --workspace plugin` resolves 0.4.0 with `OccluderMeshInput` and `BakeInput.occluders` in its published types.
- [x] 1.2 Confirm the 0.4.0 API matches the published README: occluders are never unwrapped, stay out of `litObjects`/`emissiveObjects`/counts, and are drawn as black depth geometry. Record any mismatch before wiring the option.

## 2. Ground occluder model

- [x] 2.1 Add a pure `groundOccluder` derivation from the plan's world-space positions: AABB bounds, preview-style `minY - radius * 0.002` offset, 50x-diameter centred quad, up normals and two triangles. Return it as `OccluderMeshInput` on `AoBakePlan` without adding anything to `entries` or `inputs`.
- [x] 2.2 Add unit tests for the quad's bounds, offset, size, normals, winding-agnostic geometry and invariance under node translation/rotation/scale. Verify `plan.entries` and `plan.inputs` are unchanged by the derivation.
- [x] 2.3 Add a write-back test that applies a fake studio result to a plan carrying a ground occluder and verifies the document, meshes, materials and counts contain no ground geometry.

## 3. Bake and editor wiring

- [x] 3.1 Extend `BakeAoOptions` with optional `occluders` and pass them through to `Studio.bake()`; verify the existing sky/ambient/bounces/atlas arguments are unchanged when no occluders are supplied.
- [x] 3.2 Add `groundPlane` to `AoUiState` and `AoResultSummary`, default it to off, preserve it across AO resets, and capture the value used by the completed bake for the result summary.
- [x] 3.3 In the editor, pass `[plan.groundOccluder]` only when the option is enabled, keep the current failure/cancel/dirty behavior, and append the ground-plane marker to the result summary. Cover enabled and disabled settings with unit tests.

## 4. Panel and protocol

- [x] 4.1 Add the `set-ao-ground-plane` intent to `PanelCommand`, the panel action, the editor command dispatch and the local panel action state.
- [x] 4.2 Add a **Ground plane** checkbox to the AO section with a title explaining it is bake-only and never saved; disable it while a bake is running and verify the checked/unchecked states with panel tests.
- [x] 4.3 Update the panel fixtures and tests, including the default-off state, the intent payload and the result-marker text; verify the panel test suite and typecheck pass.
- [x] 4.4 Document the option in `plugin/README.md`: what it does, that it is a black absorber, that it is not added to the document or atlas, the one-bounce limitation and the `zNear`/`zFar` contact-region caveat.

## 5. Integration verification

- [x] 5.1 Extend `plugin/smoke/ao-smoke.ts` with a floating-surface scene baked twice with identical settings: once without occluders and once with `plan.groundOccluder`. Assert the grounded bake has a lower mean, identical atlas metadata/dimensions and identical lit-object counts, and that the saved file has no ground geometry.
- [x] 5.2 Run the smoke page in headless Chrome with WebGL2 and `EXT_color_buffer_float`; record the pass/fail JSON in the change verification notes.
- [x] 5.3 Extend the AO e2e to enable Ground plane for one bake and assert the result marker and unchanged save behavior. Run the targeted e2e and then the full suite.
- [x] 5.4 Update `docs/decisions.md` with D-37, `docs/roadmap.md` with the post-M5 entry and `AGENTS.md` status text. Keep the decision record consistent with the implemented default, placement rule and one-bounce caveat.
- [x] 5.5 Run the full gate (`npm run build`, `npm test`, e2e) and deploy through the Pages workflow; verify the deployed manifest and a grounded bake. Released as plugin `0.9.0` in workflow 46901489682; build, local e2e, deploy and deployed e2e all passed.

## Workflow follow-up

- Archive the change after review and deployment.
- Verify the archived specs include the ground-plane requirement.
