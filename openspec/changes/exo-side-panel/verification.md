# Verification

Date: 2026-12-01

## Unit and build

```text
npm run typecheck --workspace plugin      PASS
npm test --workspace plugin -- --run      PASS (31 files, 237 tests)
npm test --workspace sdk -- --run         PASS (12 files, 117 tests)
npm run build --workspace plugin          PASS
```

Production output (local):

```text
dist/panel.html                  0.59 kB
dist/assets/panel-*.js          26.5 kB / 7.9 kB gzip
dist/assets/styles-*.css        16.70 kB / 3.51 kB gzip
dist/assets/editor-*.js        936.75 kB / 257.90 kB gzip
```

The panel CSS is shared with the editor through the extracted
`styles-*.css` chunk.

## End-to-end against the deployed shell

Environment: Exo shell `0.13.0` at `https://mode777.github.io/exo-editor/`,
local production build served through the fixture router, Chromium
`chrome-headless-shell 131` on the verification server.

```text
npx playwright test --reporter=list
16 passed, 3 skipped (real Polyfork/stacker fixtures not configured)
```

Covered:

- External references, pass-through save, external change, delete and disposal.
- Texture selection, self-contained GLB, Draco and KTX2 previews.
- Missing texture and missing buffer status.
- Relink via the panel picker, save, reopen and dirty/conflict handling.
- The side panel following the active glTF tab across two open documents.
- Theme following in both the editor and panel frames.
- Oversized file state.
- TENON generator preview/consent/live updates/discard/back-to-structure.
- TENON hash mismatch with the editor notice and the panel error state.
- TENON sandbox generator and ConvexGeometry addon.

## Manual checks

- The shell reveals `Structure — glTF Viewer` in the secondary side bar with
  the active glTF tab and keeps it when the tab is switched.
- The editor iframe contains only the stage, notices and hint; the side bar
  layout is shell-owned.
- Closing the editor leaves the panel in its empty state; opening another glTF
  file attaches the panel to the new instance.
- The picker opens from the panel and the editor reads the chosen path.

## Deployment

GitHub Actions workflow
[46749827903](https://github.com/mode777/exo-gltf/actions/runs/46749827903)
passed all jobs (`build`, `e2e-local`, `deploy`, `e2e-deployed`).

Deployed artifact check:

```text
manifest version        0.5.0
manifest engines.exo    >=0.11.0
panel                   structure / secondary / panel.html
companionPanels         ["structure"]
permissions             workspace:read, workspace:write, events:subscribe

panel.html              200
editor.html             200
plugin.html             200
```

## Not verified here

- Real Polyfork and Electric Pallet Stacker fixtures (environment variables
  were not configured); the synthetic TENON paths are covered.
