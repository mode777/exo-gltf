# M4 verification

Date: 2026-11-30. Change: `m4-tenon-generator`.

## Automated checks

| Check | Result |
| --- | --- |
| Unit suite (`npm test --workspace plugin`) | 24 files, 186 tests passed |
| Typecheck + production build (`npm run build --workspace plugin`) | passed |
| Editor bundle | 954.12 kB minified / 259.22 kB gzip (M3: 911.28 / 246.44; +42.84 / +12.78) |
| Vendored runtime | about 860 KB under `plugin/public/tenon-runtime/three-0.180.0/` |
| Sandbox runner | 7.9 KB static asset |

The unit suite covers the raw-payload extension round-trip (including a
relink-style re-parse), payload validation, source acquisition and hashing,
the sandbox protocol with a fake transport, output limits/validation, the
node-override lifecycle and the panel controls/actions.

## Browser verification

Run on the project verification server with chrome-headless-shell 131 against
the deployed Exo shell:

- Full e2e suite: 14 passed, 1 skipped (the gated real-asset test); the
  real-asset test passed separately with `EXO_TENON_REAL_FIXTURE` set.
  The suite includes all M1–M3 preview, explorer and relink tests plus the
  new TENON panel, hash-mismatch and sandbox tests.
- The TENON panel test opens a synthetic fixture, passes consent, previews
  live, rejects an out-of-range value, discards back to the baked state and
  confirms Save is byte-identical and the tab stays clean.
- The hash-mismatch fixture reports the failure, keeps the baked preview and
  never executes the source.
- The standalone sandbox test loads the pinned runtime through the import map
  and returns a GLB over the private `MessageChannel`.
- Visual check: the panel was captured in dark, light and high-contrast
  themes; all three are readable. The shell does not offer a high-contrast
  theme control, so the plugin's theme attribute was set directly for that
  capture.

### Real Polyfork asset

A local, uncommitted wrapper was built from the public
`https://polyfork.dev/cdn/stable-57d8b1.glb` and the upstream
`TENON_generator.example.json` payload. The e2e run fetched
`https://polyfork.dev/cdn/stable-57d8b1.mjs`, matched the declared SHA-256
`2f33e9804465711eff60bd0a4b08dee0a5bd2ebc4111e8ddafcd4f9082b5f488`,
rebuilt live after changing faction, roof pitch and platform colour, and
left the file byte-identical and not dirty.

The Polyfork GLB/source are not committed; its licence restricts
redistribution. The real-asset test is gated behind
`EXO_TENON_REAL_FIXTURE` and the fixture is generated locally.

## Security notes

- Generator source is fetched/read and SHA-256-verified by the host, never by
  the editor realm.
- Execution is a fresh hidden iframe with `sandbox="allow-scripts"`, an
  opaque origin, a CSP denying network/frames/workers and a private
  `MessageChannel`.
- The preflight scan is comment-aware; the real Polyfork header comment that
  contains an example import no longer causes a false rejection.
- Output is rejected for external URIs, TENON recursion, unsupported
  extensions, extras, animations, oversized buffers/JSON and excessive
  nodes/meshes/primitives/triangles/materials/textures/accessors.
- The preview never mutates the document, marks dirty or changes the save
  baseline; it is discarded on close, discard, reload, relink or disposal.

## Deployment

- GitHub Pages workflow: success on run `46372767044` for commit `7435e1f`
  (build, local e2e, deploy and deployed e2e all passed).
- Deployed manifest: `https://mode777.github.io/exo-gltf/exo-manifest.json`
  returns 200 with `application/json` and CORS; version `0.2.0`; permissions
  remain `workspace:read`, `workspace:write`, `events:subscribe`.
- Deployed runtime assets: `tenon-sandbox.html`,
  `tenon-runtime/three-0.180.0/three.module.min.js`,
  `three.core.min.js` and `addons/exporters/GLTFExporter.js` all return 200
  with JavaScript/HTML content types and CORS.
- Deployed e2e (`EXO_EXPECT_DEPLOYED=1` with the Pages manifest): passed in
  the same workflow run.

## Notes

- The existing e2e consent assertion was widened to accept the deployed
  shell's added "and exchange local messages with this plugin’s own frames"
  clause; the permission set itself is unchanged.
- No manifest permission, editor glob or consent surface changed.
