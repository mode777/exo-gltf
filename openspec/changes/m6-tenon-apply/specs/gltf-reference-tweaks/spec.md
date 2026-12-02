# Spec Delta

## ADDED Requirements

### Requirement: Unsaved document edits block relinking

Relinking and reverting reparse the file from its source bytes. The plugin
SHALL refuse both actions while an applied generator or AO bake is unsaved,
SHALL keep the edited document and dirty state intact, and SHALL explain that
the user must save or reload first.

#### Scenario: Relink after apply

- **WHEN** the user attempts to relink a reference while an applied generator is unsaved
- **THEN** the relink is refused with a notice asking the user to save or reload first, and the generated subtree and values stay in the document

#### Scenario: Revert after apply

- **WHEN** the user attempts to revert a relinked reference while an applied generator is unsaved
- **THEN** the revert is refused and the dirty document is unchanged

#### Scenario: Relink after saving the applied document

- **WHEN** the applied document was saved successfully and the user relinks a reference
- **THEN** the relink proceeds on the saved source and the generated subtree and values survive the reparse
