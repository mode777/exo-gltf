# Proposal

## Why

Clicking a boolean parameter toggle can make the whole generator panel
disappear and leave a blank/white area. The toggle's visually hidden checkbox
is absolutely positioned against the panel rather than the switch, so focusing
it scrolls the iframe document. On a long panel (the Electric Pallet Stacker
has 11 parameters), the panel is pushed above the viewport (`y = -598` in the
reproduction), leaving only the empty frame background visible.

## What Changes

- Make the switch label the positioning context and pin the hidden checkbox to
  it, so focus scrolling stays inside the panel body.
- Add e2e regression assertions that the panel remains at `y >= 0` after a
  toggle click, including the real stacker fixture.
- Bump the plugin patch version to `0.2.2`, update the change log, and deploy.

## Capabilities

None. This is an implementation-only UI fix; `skip_specs` is set.

## Impact

- One CSS containing-block fix in `plugin/src/styles.css`.
- E2E regression coverage in `tenon-generator.spec.ts`.
- Patch version `0.2.2`; no manifest permission or runtime change.
