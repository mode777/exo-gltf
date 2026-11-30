# Verification

Date: 2026-11-30. Change: `fix-generator-toggle-scroll` (implementation-only,
`skip_specs`).

## Root cause

The boolean switch's visually hidden checkbox was `position: absolute` without
a positioned switch wrapper, so its containing block was the whole
`.generator-panel`. Focusing it on click scrolled the iframe document rather
than the panel body. With a long schema (the Electric Pallet Stacker has 11
parameters), the panel was pushed to `y = -598`, leaving a blank/white frame.

## Fix

`.generator-switch` is now `position: relative`, and the hidden checkbox is
pinned to `top: 0; left: 0; margin: 0`. Focus scrolling is confined to
`.generator-body`; the header and footer stay in place.

## Checks

| Check | Result |
| --- | --- |
| Unit suite (`npm test --workspace plugin`) | 24 files, 188 tests passed |
| Typecheck + production build | passed; editor 954.12 kB / 259.22 kB gzip |
| Synthetic toggle regression | panel `y >= 0` after the toggle; full e2e passed |
| Stacker toggle regression (local build) | passed; panel remained in view |
| Full e2e suite | 15 passed, 3 gated real-asset tests skipped |

## Deployment

- GitHub Pages workflow: success on run `46392670418` for commit `25e8796`
  (build, local e2e, deploy and deployed e2e all passed).
- Deployed manifest: `0.2.2`.
- The stacker toggle regression passed against the deployed plugin
  (27.6 s): the panel stayed at `y >= 0` after the `loadGuard` toggle.
