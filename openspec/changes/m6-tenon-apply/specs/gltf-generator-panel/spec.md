# Spec Delta

## ADDED Requirements

### Requirement: A current preview can be applied to the open document

The plugin SHALL offer an Apply action for a valid generator when the last
successful preview matches the current draft values and the document is
editable. Applying SHALL write the previewed values to `parameters.values` and
replace only the wrapper node's baked children with the generated subtree,
preserving the wrapper's name, transform, extras, payload fields and node
identity as far as the document format allows. Apply SHALL NOT save the file.

#### Scenario: Apply a current preview

- **WHEN** the user applies a preview whose values match the current draft
- **THEN** the wrapper's previous baked children are replaced by the generated subtree, `parameters.values` contains the applied values, and every unknown payload field is preserved

#### Scenario: Stale preview cannot be applied

- **WHEN** the draft values differ from the last successful preview
- **THEN** the Apply action is disabled until a new preview succeeds

#### Scenario: Invalid or read-only document

- **WHEN** the payload is invalid, the document is read-only, or a preview rebuild is running
- **THEN** Apply is unavailable and the panel explains why

#### Scenario: Apply does not save

- **WHEN** Apply completes
- **THEN** the tab is dirty, the workspace file is byte-for-byte unchanged, and a later save writes the applied document

#### Scenario: Apply failure leaves the document untouched

- **WHEN** the generated GLB is invalid, has other than exactly one scene root, or the candidate document cannot be serialized after copying
- **THEN** the open document, its dirty state and its save baseline are unchanged, and the failure is reported

#### Scenario: Generated subtree is the new AO source

- **WHEN** the user applies a generator and then bakes ambient occlusion
- **THEN** the bake uses the generated primitives from the document rather than the previous baked subtree

### Requirement: Applied generator output is an ordinary unsaved edit

A successful Apply SHALL mark the document dirty without writing the workspace
file, SHALL refresh the explorer, inspector and preview from the edited
document, and SHALL use the existing save contract. A save SHALL capture the
edit revision at request time so an Apply that lands while a save is in flight
leaves the tab dirty.

#### Scenario: Save after apply

- **WHEN** the shell saves after an Apply
- **THEN** the written file contains the generated subtree and the applied `parameters.values`, and the tab becomes clean

#### Scenario: Save as after apply

- **WHEN** the shell writes the applied document to a new path
- **THEN** the new file contains the generated mesh and values and can be reopened

#### Scenario: GLB and .gltf containers

- **WHEN** the applied document is saved as GLB or as `.gltf`
- **THEN** the GLB keeps the generated data in its binary chunk and the `.gltf` embeds generated and rewritten buffers/images as data URIs without requiring new sidecar files

#### Scenario: Apply during an in-flight save

- **WHEN** an Apply completes after a save captured the previous revision
- **THEN** that save does not clear the dirty state caused by the Apply

#### Scenario: Apply while an unsaved edit exists

- **WHEN** the document already has an unsaved AO bake or reference edit
- **THEN** Apply edits the current document and keeps all existing unsaved changes

## MODIFIED Requirements

### Requirement: Preview edits never change the document

A generator preview SHALL be viewport-only until the user applies it: parameter
edits and preview rebuilds SHALL NOT modify the document model, the stored
parameter values or the baked subtree, SHALL NOT mark the document dirty, and
SHALL leave the save baseline unchanged. Only the explicit Apply action may
move previewed values and geometry into the document.

#### Scenario: Save with a generator preview

- **WHEN** the shell requests a save after a preview rebuild without an Apply and with no other unsaved edit
- **THEN** the written file is byte-for-byte identical to the current baseline and the tab is not dirty

#### Scenario: Discard or reload

- **WHEN** the user discards changes or the document reloads before applying
- **THEN** the baked subtree is restored, applied state is cleared, and all preview resources are released

#### Scenario: Relink after a preview

- **WHEN** the user relinks a reference while a preview that has not been applied is visible
- **THEN** the relink applies to the document, the payload is preserved, and the preview returns to the document's baked state
