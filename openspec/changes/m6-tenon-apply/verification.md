# Verification

## Scope

Verified on 2026-12-02 against the local workspace and the Linux
build/verification server (headless Chromium 131 / SwiftShader WebGL). The
manifest, permissions, consent surface, generator sandbox and deployment
origin are unchanged.

## Unit and build gates

| Gate | Result |
|---|---|
| `npm test --workspace plugin` | 36 files, 257 tests passed |
| `npm run typecheck --workspace plugin` | passed |
| `npm run build --workspace plugin` | passed; editor 997.57 kB minified / 276.58 kB gzip |
| `openspec validate m6-tenon-apply --strict` | passed |

New unit coverage:

- `tenon-apply.test.ts`: successful subtree/value apply on a clone, unknown
  payload fields, node-index shift after pruning, stale/invalid values,
  multi-root output, non-generator node, invalid GLB, `.gltf` data-URI
  embedding and AO bake-plan visibility.
- `generator-panel.test.tsx`: Apply enabled only for a current preview, Apply
  action dispatch, applied/unsaved status and copy.
- `revisions.test.ts` and panel protocol/state fixtures: generic document
  revisions, `applied` and `dirty` snapshot fields, Apply intents.

## End-to-end

The full Playwright suite ran on the verification server against the locally
built plugin and the deployed Exo shell:

```text
19 passed, 3 skipped (real Polyfork fixtures not provided), 3.9m
```

The targeted TENON tests cover:

1. Preview rebuilds stay preview-only: Save keeps the baseline bytes and the
   tab clean.
2. Apply → `Applied — unsaved`, dirty tab and applied notice; Ctrl+S writes a
   changed GLB and clears the dirty state; the panel reports `Applied`. A
   later live rebuild after apply reuses the source approval instead of
   showing the consent dialog again.
3. Hash mismatch keeps the baked preview and reports the failure.
4. Sandbox execution and the vendored `ConvexGeometry` addon.

The existing AO bake/atlas e2e also passes, so the generic document revision
and preview refresh did not regress the bake flow.

## Behaviour checked manually in the e2e trace

- The generator panel stays open after Apply even when pruning shifts the
  wrapper's node index.
- Apply does not write the workspace file; only the subsequent save does.
- The applied document reloads into the viewport and the explorer shows the
  new mesh/material structure.

## Deployment

Published as plugin `0.8.1` in workflow
[46883670044](https://github.com/mode777/exo-gltf/actions/runs/46883670044):
build, local e2e, Pages deploy and deployed-shell e2e all passed. `0.8.0`
shipped the initial apply; `0.8.1` keeps the source approval when the wrapper
index changes. The deployed manifest reports `0.8.1`; permissions and consent
are unchanged.

## Not run

- Real Polyfork TENON assets (requires `EXO_TENON_REAL_FIXTURE` /
  `EXO_TENON_STACKER_FIXTURE`).
