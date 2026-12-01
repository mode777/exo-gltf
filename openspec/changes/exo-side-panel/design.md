# Design

## Surface split

The manifest contributes one panel and binds it to the existing file editor:

```json
"fileEditors": [{ "glob": "**/*.{gltf,glb}", "entry": "editor.html", "companionPanels": ["structure"] }],
"panels": [{ "id": "structure", "title": "Structure", "icon": "list-tree", "location": "secondary", "entry": "panel.html" }]
```

`editor.html` mounts the stage only (`stage.tsx`): three.js viewport, stage
notices and the orbit hint. `panel.html` mounts the shell panel
(`panel-app.tsx`): Reference repairs, Ambient occlusion, Structure, Inspector
and the generator view. The shell owns the tab, activity bar, Save action,
panel chrome, width and reveal behavior; the panel is a view frame and has no
save or dirty API.

## State ownership

The editor owns the parsed `@gltf-transform` document, bytes, relinks, bake
revisions, generator preview, save baseline and dirty state. The panel owns
only presentation state: selected entry, expanded groups, cached group entries,
manual-path visibility and in-flight UI flags.

The editor derives a serialisable `PanelSnapshot` from its signals:

- path, phase, editable/unsupported flags and picker capability;
- explorer groups (id/label/count/hasMissing) but not their entries;
- repair rows without gltf-transform property targets;
- AO state and availability;
- generator instances without their gltf-transform `node` field and with an
  inline generator source removed (the source kind is already exposed);
- the current generator draft/consent/source display.

A monotonic editor `revision` orders snapshots. A separate
`documentRevision` is bumped whenever the parsed document or explorer model is
replaced; the panel clears selection, expansion and cached entries on a
change.

## Local-event protocol

Two plugin-local topics keep request and state traffic under separate shell
rate limits:

| Topic | Direction | Payload |
| --- | --- | --- |
| `local/gltf-panel` | panel → editor | hello, group request, selection, command |
| `local/gltf-panel-state` | editor → panel | snapshot, group entries, command result |

Every message names the target `editorId` (the editor `instanceId`). The
editor ignores messages for another instance. The panel ignores state frames
whose local-event `from` is not the active editor. Commands carry a correlation
id; the editor answers with `panel-result`, so the panel can clear its
in-flight state even when no snapshot follows.

A panel publishes a retrying `panel-hello` after subscribing; the editor
answers with a fresh snapshot. This covers the race where the editor published
its first state before the panel was mounted. Snapshots and group replies are
size-checked; if a snapshot exceeds the 1 MiB event limit, inline source and
then generator payloads are dropped, and an oversized group replies with a
`too-large` failure instead of silently timing out.

## Explorer laziness

The editor keeps the existing lazy `ExplorerGroup.getEntries()` model. A
snapshot carries only group metadata. Expanding a group sends its id plus the
current `documentRevision`; the editor materialises that group and replies
with entries for the same revision. The panel caches the entries for the
lifetime of that document revision, so collapse/re-expand and inspector
selection are local.

## Selection and viewport

The panel sends the selected entry to the editor. The editor computes the
focus index with the existing `focusNodeIndex()` helper and frames the node;
the panel keeps the full entry for its inspector. Selection is presentation
state: no dirty flag or save change.

## Picker focus

The shell only grants the file picker to a visible, active and focused frame
(C11). After the inspector moved out of the editor, a relink click focuses the
panel, not the editor. The panel therefore calls `view.requestFiles()` with
the reference's directory hint, then sends the selected path to the editor.
The editor performs `readFile()`, `planRelink()` and the document update. The
panel never receives file bytes and never calls the save handler.

## Generator and AO commands

Generator actions (`open`, `close`, `set value`, `preset`, `reset`, `discard`,
`preview`, `live`, consent, retry) and AO actions (`bake`, `cancel`, quality)
are command variants. The editor reuses its existing generator/AO
implementations. The panel renders `generator-panel.tsx` and the AO section
unchanged; only their action callbacks now publish commands instead of
mutating editor signals directly.

## Theme, isolation and disposal

The panel uses `followTheme()` from `@exo/plugin-sdk/theme` and the shared
`styles.css`; both frames remain cross-origin sandboxed frames on the plugin
origin. Disposal unsubscribes both local topics and `editor/active`, clears
the hello timer and pending request timers, and drops actions. Editor disposal
drops the snapshot effect and its local subscription; the shell's
`editor/active` change clears the panel.

## Compatibility and versions

- Vendored SDK `1.11.0` is copied unmodified from upstream (view client,
  panel registration, `activeEditor`, local events, theme helper).
- `engines.exo` becomes `>=0.11.0` because `companionPanels` is a 0.11
  surface and active-editor context is 0.10.
- Permissions stay `workspace:read`, `workspace:write`, `events:subscribe`.
  Panels and companions are excluded from the consent fingerprint.
- Plugin version becomes `0.5.0`.

## Alternatives rejected

- **Keep the sidebar in the editor iframe**: duplicates shell chrome, cannot
  follow the active tab and keeps stealing viewport width.
- **Make the panel read and parse the file itself**: doubles parsing, gives the
  panel bytes it cannot save, and risks diverging from the editor after edits.
- **Use `requestPanel` only without a companion binding**: the panel would not
  open with the file and would require an extra user action.
- **Use a content view**: content views are read-only tabs, not docked
  inspectors, and do not follow the active editor.

## Verification

- Unit tests for snapshot serialisation (no `node`, no inline source), state
  revision handling, group caching and panel actions.
- Typecheck, full Vitest suite and production build.
- Playwright against the deployed Exo shell on the verification server,
  split between the editor iframe (`glTF editor`) and the panel iframe
  (`Structure — glTF Viewer`): explorer/inspector, relink picker, save,
  external change, theme, disposal and generator preview/consent/hash
  mismatch.
