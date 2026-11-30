# Verification

Date: 2026-11-30. Change: `fix-tenon-convex-geometry` (implementation-only,
`skip_specs`).

## Checks

| Check | Result |
| --- | --- |
| Unit suite (`npm test --workspace plugin`) | 24 files, 188 tests passed |
| Typecheck + production build | passed; editor 954.12 kB / 259.22 kB gzip |
| Runtime size | 904 KB including the two new addons |
| Sandbox e2e (generator + `ConvexGeometry`) | 2/2 passed on the verification server |
| Full e2e suite | 15 passed, 2 gated real-asset tests skipped |
| Real Electric Pallet Stacker | passed separately (10.1 s): source fetched and hash-verified, `ConvexGeometry` resolved locally, GLB previewed |
| Real Polyfork stable asset | passed separately in the previous verification; unaffected |

## Notes

- The asset is valid. Its import map points `three/addons/` at unpkg, but the
  viewer continues to use its pinned local runtime (D-17). The two addon files
  are copied from `three@0.180.0` and pinned by SHA-256.
- `ConvexGeometry.js` imports `ConvexHull` via `../math/ConvexHull.js`; both
  files are required.
- No spec-level behavior changed; no main spec update.
- The real stacker fixture is not committed (Polyfork licence); its e2e test is
  gated behind `EXO_TENON_STACKER_FIXTURE`.

## Deployment

- GitHub Pages workflow: success on run `46385937436` for commit `2a4a891`
  (build, local e2e, deploy and deployed e2e all passed).
- Deployed manifest: `0.2.1`; permissions unchanged.
- `tenon-runtime/three-0.180.0/addons/geometries/ConvexGeometry.js` and
  `addons/math/ConvexHull.js` return 200 with JavaScript content types and
  CORS.
- The real Electric Pallet Stacker asset passed against the deployed plugin
  (`EXO_MANIFEST_URL` + gated fixture, 28.9 s): source fetched and
  hash-verified, `ConvexGeometry` resolved from the deployed local runtime,
  GLB previewed.
