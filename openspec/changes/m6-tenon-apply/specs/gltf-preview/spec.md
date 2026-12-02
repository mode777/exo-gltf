# Spec Delta

## MODIFIED Requirements

### Requirement: Save reflects the current document

The plugin SHALL answer every save request within the shell's
save-response timeout: with the current saved baseline — the bytes last
read, or the last successfully saved output — while no document edit is
unsaved, and otherwise with the current document re-serialized in its
original format (`.gltf` as text, `.glb` as bytes).

#### Scenario: Unmodified save

- **WHEN** the shell requests a save and no document edit is unsaved
- **THEN** the written file is byte-for-byte identical to the current baseline and the tab is not dirty

#### Scenario: Edited save

- **WHEN** the shell requests a save after a reference was relinked
- **THEN** the plugin returns the re-serialized document in its original format containing the new URI and the saved file reopens cleanly in the plugin

#### Scenario: Applied generator save

- **WHEN** the shell requests a save after a generator preview was applied
- **THEN** the plugin returns the re-serialized document with the generated subtree and applied values, and the saved file reopens cleanly

#### Scenario: Rapid successive relinks

- **WHEN** a save request follows several quick relinks
- **THEN** the plugin answers from the pre-serialized state of the latest edit without exceeding the save-response timeout

#### Scenario: Serialization fails

- **WHEN** the edited document cannot be re-serialized
- **THEN** the plugin shows a serialization-failure notice, sends no content, keeps the in-memory document intact, and leaves the tab dirty

### Requirement: External change reload

The plugin SHALL reload and re-render the preview when the shell reports
the open file changed externally and no document edit is unsaved, SHALL
keep the current content and offer an explicit reload when an edit is
unsaved, and SHALL show a notice when the file was deleted, without
silent retry loops.

#### Scenario: File changed on disk

- **WHEN** the shell delivers an external change notification for the open file and the document has no unsaved edits
- **THEN** the plugin re-reads the file and the preview reflects the new content

#### Scenario: File deleted on disk

- **WHEN** the shell reports the open file deleted
- **THEN** the plugin shows a deletion notice and keeps its last rendered state without further read attempts

#### Scenario: Unsaved edits exist when the file changes

- **WHEN** the shell delivers an external change notification while a generator apply or another document edit is unsaved
- **THEN** the plugin keeps the edited content and dirty state, shows a notice, and does not re-read the file until the user explicitly reloads
