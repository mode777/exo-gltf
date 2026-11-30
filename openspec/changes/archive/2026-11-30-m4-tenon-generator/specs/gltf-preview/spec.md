# Spec Delta

## ADDED Requirements

### Requirement: Generator previews replace only the wrapper subtree

When a generator preview is available, the preview SHALL show the generated
`Object3D` as the only child of the TENON wrapper node while preserving the
wrapper's transform, name and extras, SHALL keep the previous subtree until the
new output is produced and validated, and SHALL restore the baked subtree when
the preview is discarded.

#### Scenario: Successful preview replacement

- **WHEN** a validated rebuild result is applied to the preview
- **THEN** the wrapper's baked children are replaced by the generated subtree, the wrapper transform and name are unchanged, and the camera is not reset

#### Scenario: Failed rebuild keeps the old preview

- **WHEN** a rebuild fails after a previous preview was shown
- **THEN** the previous preview stays visible and the failure is reported without a blank frame

#### Scenario: Discard restores the baked output

- **WHEN** the user discards generator changes
- **THEN** the baked subtree returns, the generated preview resources are released, and the viewport matches the document

### Requirement: Generator previews do not edit the document

A generator preview SHALL be a viewport-only state: it SHALL NOT modify the
document model, the stored parameter values or the baked subtree, SHALL NOT
mark the document dirty, and SHALL leave the save baseline unchanged.

#### Scenario: Save while a preview is shown

- **WHEN** the shell requests a save while a generator preview is displayed and no reference edit exists
- **THEN** the plugin returns the current baseline bytes and the tab is not dirty

#### Scenario: External change while a preview is shown

- **WHEN** the file changes on disk and the document has no unsaved edits
- **THEN** the plugin reloads, drops the transient preview and rebuilds the generators from the new content

### Requirement: Generator preview resources are disposed

The preview SHALL release geometries, materials and textures owned by a
replaced or discarded generator preview, and SHALL release all of them when the
editor frame is disposed.

#### Scenario: Replacing a preview

- **WHEN** a new preview replaces an earlier generated subtree
- **THEN** the earlier preview's GPU resources are released

#### Scenario: Tab closed with a preview

- **WHEN** the editor frame is disposed while a generated preview is displayed
- **THEN** the preview resources and sandbox are released and no later update reaches the UI
