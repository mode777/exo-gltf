# Verification

Date: 2026-12-01
Change: `preview-ground-and-shadows`

## Automated

- `npm run typecheck --workspace plugin` — pass.
- `npx vitest run src/viewport.test.ts --root plugin` — 8 tests passed.
- `npm test --workspace plugin` — 28 files, 225 tests passed.
- `npm run build --workspace plugin` — pass. Editor bundle 1,057.50 kB
  minified / 293.00 kB gzip (M5: 1,056.33 kB / 292.51 kB; the stage adds
  ~1.2 kB minified).

## Headless visual check

Ran the targeted preview and theme specs against the deployed Exo shell with
the local production build, on Ubuntu 24.04 using chrome-headless-shell
131:

```bash
cd e2e
PLAYWRIGHT_EXECUTABLE_PATH=$HOME/browsers/chrome-headless-shell/linux-131.0.6778.264/chrome-headless-shell-linux64/chrome-headless-shell \
  npx playwright test tests/preview.spec.ts \
  -g "self-contained GLB renders|theme follows the shell" --reporter=line
```

Result: 2 passed (34.2 s).

Captured screenshots (temporary, not committed) confirmed:

- `DamagedHelmet.glb` renders above a ground plane receiving its shadow in
  the dark theme.
- `BoxTextured.gltf` shows the cast shadow in the dark theme and the
  theme-specific ground color after switching to the light theme.

## Release

- Plugin version bumped to `0.4.0` in `plugin/package.json`, the public
  manifest, the lockfile and the manifest test.
- Commit `9014a61` pushed to `main`; workflow **46661582127** completed
  successfully:
  - build: unit suite (225 tests) and production build — pass
  - e2e-local: full suite against the local build — pass
  - deploy: GitHub Pages — pass
  - e2e-deployed: full suite against the deployed build — pass
- `https://mode777.github.io/exo-gltf/exo-manifest.json` now reports
  `0.4.0`, and `plugin.html` is served with HTTP 200.

## Not covered

- Archive and main-spec sync, which remain the follow-up after review.
