# Design

## Context

The generator panel is a full-height sidebar. Long schemas scroll inside
`.generator-body`; the header and footer stay fixed. The boolean switch is a
label containing a visually hidden checkbox:

```html
<label class="generator-switch">
  <input type="checkbox" ... />
  <span class="generator-switch-track" />
  <span>On/Off</span>
</label>
```

The input is `position: absolute` but `.generator-switch` was not positioned,
so the input's containing block was `.generator-panel`. Focusing the checkbox
scrolled the iframe document instead of the panel body.

## Decision

Set `.generator-switch { position: relative; }` and pin the hidden input to
`top: 0; left: 0; margin: 0`. The input is now inside the switch's positioning
context, which sits inside `.generator-body`; focus scrolling is confined to
the body and the header/footer stay in place.

Alternatives: `appearance: none` and style the input directly (more CSS and
different native behavior), or call `focus({ preventScroll: true })` in the
handler (focus happens before the handler; brittle). The containing-block fix
is the smallest and most robust.

## Risks / Trade-offs

- The switch's focus ring still uses the adjacent track (`input:focus-visible
  + .generator-switch-track`); unchanged.
- The input remains 1px and transparent, so keyboard focus and screen-reader
  semantics are unchanged.
