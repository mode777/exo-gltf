# Proposal

## Why

The plugin's Structure, Inspector, Reference repairs, Ambient occlusion and
TENON generator UI currently live in an `<aside>` inside the visible editor
iframe. That duplicates shell chrome, steals width from the 3D viewport, and
cannot follow the active tab when several glTF documents are open. Exo 0.11+
supports shell-owned secondary panels, companion reveal and active-editor
context, so the inspector can become a real workbench side panel.

## What Changes

- Contribute a `secondary` Exo panel (`structure`, `panel.html`) and bind it
  to the glTF file editor with `companionPanels`, so the shell reveals it with
  the active glTF tab and owns its location, width and chrome.
- Keep the editor frame responsible for the viewport, notices and the entire
  document/save path. The panel is a view frame with no save or dirty methods.
- Synchronise the two frames over plugin-local events: serialisable snapshots
  from the editor and targeted intents from the panel. The panel follows
  `activeEditor`/`editor/active`, ignores stale revisions and requests explorer
  group entries lazily.
- Open the workspace picker from the panel (the shell requires the requesting
  frame to own focus) and send the selected path to the active editor, which
  still performs the read, relink and save.
- Refresh the vendored `@exo/plugin-sdk` unmodified to `1.11.0` (view client,
  panel registration, active-editor context, local events) and raise the
  manifest engine floor to `>=0.11.0` for companion panels.
- Bump the plugin to `0.5.0`. Permissions, globs, editor rendering, save
  handling and the consent fingerprint are unchanged.

## Capabilities

### New Capabilities

- `gltf-side-panel`: a shell-owned secondary panel that follows the active
  glTF editor and carries the explorer, inspector, repairs, AO and generator
  UI without gaining write or save authority.

### Modified Capabilities

(none — the existing explorer, preview, generator and reference requirements
keep their observable behavior; only the surface that renders them moves.)

## Impact

- **Manifest**: new `contributes.panels` entry, `companionPanels`, engine
  `>=0.11.0`, version `0.5.0`.
- **Code**: new `panel.html`, `panel.ts`, `panel-app.tsx`, `panel-state.ts`
  and `panel-protocol.ts`; `stage.tsx` replaces the old combined `app.tsx`;
  `editor.ts` gains snapshot publication and command dispatch.
- **SDK**: vendored `@exo/plugin-sdk` refreshed unmodified from `1.3.0` to
  `1.11.0`.
- **Tests**: panel/stage unit tests, protocol/state tests, and e2e selectors
  split between the editor and panel iframes.
- **Compatibility**: shells older than `0.11.0` now report
  `incompatible-engine`; panels and companion bindings do not widen consent.
