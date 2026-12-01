# Spec Delta

## Purpose

Move the plugin's inspector UI into a shell-owned Exo side panel that follows
the active glTF editor, while keeping the document, dirty state, save flow and
all writes in the editor frame.

## ADDED Requirements

### Requirement: The inspector is a shell-owned secondary panel

The plugin SHALL contribute one panel at the `secondary` location and SHALL
declare it as a companion of the glTF file editor, so the shell owns the
panel's chrome, location and width and reveals it with the active glTF tab.
The visible editor frame SHALL contain only the 3D viewport, stage notices and
viewport hints.

#### Scenario: Opening a glTF file

- **WHEN** a glTF or GLB file is opened and its editor handler becomes active
- **THEN** the shell reveals the Structure panel in its secondary side bar

#### Scenario: Manual close

- **WHEN** the user closes the secondary side bar manually
- **THEN** the editor keeps rendering and the shell keeps ownership of re-opening the panel

#### Scenario: No glTF editor

- **WHEN** the panel is visible while no glTF editor is the active tab
- **THEN** it shows an empty state and performs no document work

### Requirement: The panel follows the active glTF editor

The panel SHALL track the active editor instance from the shell's initial
active-editor context and later `editor/active` notifications. Switching glTF
tabs SHALL show the new document's state; clearing the active editor SHALL
clear the panel's document state.

#### Scenario: Two glTF tabs

- **WHEN** two glTF tabs are open and the user switches between them
- **THEN** the panel switches to the newly active document's structure, repairs and generator state

#### Scenario: Active tab is not glTF

- **WHEN** the active tab is a plain file, another plugin's editor or a content view
- **THEN** the panel shows its empty state and ignores snapshots from inactive editors

#### Scenario: Inactive editor closes

- **WHEN** an inactive glTF tab is closed
- **THEN** the panel keeps showing the active tab and does not clear its state

### Requirement: The editor remains the sole document authority

The panel SHALL be a view frame with no save or dirty methods. It SHALL receive
serialisable snapshots from the active editor and SHALL send targeted intents
back; the editor SHALL remain the only frame that reads, edits, serialises or
saves the document.

#### Scenario: Panel action changes a reference

- **WHEN** the user relinks a reference from the panel
- **THEN** the editor reads the selected path, applies the relink through its document model and reports dirty/save exactly as before

#### Scenario: Panel action changes a generator value

- **WHEN** the user edits a generator parameter in the panel
- **THEN** the editor updates the preview state and publishes a new snapshot, and the saved document stays unchanged

#### Scenario: Panel action starts an AO bake

- **WHEN** the user starts an ambient-occlusion bake from the panel
- **THEN** the editor performs the bake, updates its document and publishes progress and results to the panel

#### Scenario: Stale snapshot

- **WHEN** a snapshot arrives with a revision older than the panel's current snapshot for the same editor
- **THEN** the panel ignores it

#### Scenario: Document replacement

- **WHEN** the editor reloads or replaces the document and bumps its document revision
- **THEN** the panel clears selection, expansion and cached group entries before showing the new structure

### Requirement: Explorer entries load lazily

The panel SHALL render group counts from the snapshot and SHALL request a
group's entries only when the user expands it. The editor SHALL materialise
the group on request and SHALL reject a request whose document revision no
longer matches.

#### Scenario: Expanding a group

- **WHEN** the user expands a collection group for the first time
- **THEN** the panel requests that group's entries and displays them when the editor replies

#### Scenario: Collapsing and re-expanding

- **WHEN** the user collapses and re-expands an unchanged group
- **THEN** the panel reuses the cached entries without another request

#### Scenario: Document changed while loading

- **WHEN** the document revision changes before the requested entries arrive
- **THEN** the panel discards the reply and does not show stale entries

### Requirement: File selection runs in the focused panel

Because the shell grants the workspace picker only to a focused frame, a
reference relink SHALL open the picker from the panel and SHALL send the
selected workspace path to the active editor. The editor SHALL perform the
trial read and relink; the panel SHALL NOT read or write files itself.

#### Scenario: Picker returns a path

- **WHEN** the user selects a replacement file in the picker opened from the panel
- **THEN** the panel sends the path to the active editor and shows the in-flight state until the editor replies

#### Scenario: Picker is cancelled

- **WHEN** the picker returns no paths
- **THEN** the panel clears its in-flight state and the document stays unchanged

#### Scenario: Shell without picker support

- **WHEN** the panel capabilities report no workspace picker
- **THEN** the panel offers the manual workspace-path field and sends the entered path to the editor

### Requirement: Panel and editor dispose without leaks

The panel SHALL unsubscribe its local and shell topics on disposal, clear
timers and pending intents, and ignore later messages. Closing a glTF editor
SHALL not leave the panel bound to a dead instance.

#### Scenario: Panel hidden or plugin stopped

- **WHEN** the shell disposes the panel frame
- **THEN** it stops listening, clears pending requests and sends no further intents

#### Scenario: Editor closed

- **WHEN** the active glTF editor is closed
- **THEN** the panel clears that document's state and the next active editor triggers a fresh snapshot

### Requirement: The panel does not widen consent

Adding the panel and companion binding SHALL NOT add a permission, change the
editor glob or rendering mode, or change the consent fingerprint. The manifest
SHALL require shell `>=0.11.0` and the vendored SDK SHALL provide the view,
panel-registration and active-editor APIs.

#### Scenario: Existing approval

- **WHEN** an already-approved user updates from the previous plugin version
- **THEN** the shell does not show a new consent prompt

#### Scenario: Older shell

- **WHEN** the shell is older than `0.11.0`
- **THEN** it rejects the manifest as `incompatible-engine` instead of loading an unsupported panel
