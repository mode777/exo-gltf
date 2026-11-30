# Tasks

## 1. Runtime and sandbox

- [x] 1.1 Vendor `ConvexGeometry.js` and `ConvexHull.js` from `three@0.180.0`, update the runtime README with source URLs/hashes, and verify the runtime hash test covers both files.
- [x] 1.2 Add `three/addons/geometries/ConvexGeometry.js` to the sandbox allowlist; verify the existing unknown-addon error remains for other specifiers.
- [x] 1.3 Add a sandbox e2e test that imports `ConvexGeometry`, builds a hull and returns a GLB; verify it passes on the verification server.
- [x] 1.4 Add the gated `EXO_TENON_STACKER_FIXTURE` real-asset test; verify it passes against the Electric Pallet Stacker GLB (fixture not committed).

## 2. Release

- [x] 2.1 Bump the plugin to `0.2.1`, update D-17 and the runtime/plugin docs; verify `npm test --workspace plugin`, typecheck and build pass.
- [ ] 2.2 Run the full e2e suite on the verification server, commit and push; verify the Pages workflow succeeds.
- [ ] 2.3 Verify the deployed manifest is `0.2.1` and the two addon assets return 200 with CORS; verify the deployed e2e job passes.
- [ ] 2.4 Archive the change after deployment.

## Workflow follow-up

- Keep the full local addons tree or a CDN import-map fallback as separate future decisions.
