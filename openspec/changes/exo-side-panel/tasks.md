# Tasks

## 1. SDK and manifest

- [x] 1.1 Refresh the vendored `@exo/plugin-sdk` unmodified from `1.3.0` to `1.11.0`; update the workspace dependency and lockfile.
- [x] 1.2 Bump the manifest/plugin to `0.5.0`, set `engines.exo` to `>=0.11.0`, add the `structure` secondary panel and bind it with `companionPanels`.

## 2. Editor and panel split

- [x] 2.1 Split the old combined root into `stage.tsx` (viewport/notices/hints) and `panel-app.tsx` (repairs, AO, explorer, inspector, generator).
- [x] 2.2 Add `panel.html` and the Vite entry; give the panel the shared stylesheet and theme following.
- [x] 2.3 Add `panel-protocol.ts`, `panel-state.ts` and the panel bridge: snapshots, targeted intents, hello retry, active-editor tracking, stale filtering and lazy group requests.
- [x] 2.4 Publish editor snapshots from a signal effect; strip gltf-transform nodes and inline generator source; size-check snapshots and group replies.
- [x] 2.5 Route selection, relink/revert, picker selection, AO and generator actions through editor commands; keep reads, edits, dirty and saves in the editor.
- [x] 2.6 Clear panel state on document revision changes and disposal; unsubscribe topics and timers.

## 3. Tests and documentation

- [x] 3.1 Replace the old app tests with panel/stage tests; add protocol and panel-state coverage.
- [x] 3.2 Update Playwright coverage for the split iframes: explorer/inspector, relink picker, save, external change, theme, disposal, generator preview, consent and hash mismatch.
- [x] 3.3 Record D-29 and the change log in `docs/decisions.md`; update the roadmap, AGENTS status and plugin README.

## 4. Verification and release

- [x] 4.1 Run the plugin typecheck, full Vitest suite and production build.
- [x] 4.2 Run the full Playwright suite against the deployed Exo shell on the verification server (16 passed, 3 environment-dependent skips).
- [x] 4.3 Deploy `0.5.0`, verify the deployed manifest/panel and update the verification record (workflow 46749827903).

## Archive

- [ ] Archive the change and sync the `gltf-side-panel` delta into the main specs.
