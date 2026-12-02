# Spec Delta

## Purpose

Give the editor a 2D UV/texture view as an alternative to the 3D preview, and
let the AO result open its packed atlas directly so density, padding and chart
layout are inspectable.

## ADDED Requirements

### Requirement: The editor offers a UV view

The plugin SHALL offer a `3D`/`UV` view switch in the editor stage. The UV view
SHALL render the selected `TEXCOORD_n` layout from the parsed document, SHALL
draw UV island/chart boundaries, and SHALL remain available without WebGL.

#### Scenario: Switch to UV
- **WHEN** a document with at least one triangle UV set is open and the user selects UV
- **THEN** the stage shows the UV layout and a selector for the available UV sets

#### Scenario: Switch back to 3D
- **WHEN** the user selects 3D
- **THEN** the UV surface is hidden and the 3D preview is visible again

#### Scenario: No UV data
- **WHEN** the document has no triangle UV set
- **THEN** the UV view shows an empty-state message instead of a blank canvas

### Requirement: The UV view shows textures and layout statistics

The UV view SHALL list textures from the document, SHALL show the selected
texture behind the UV layout when the browser can decode it, and SHALL report
the selected UV set, triangle/island counts, texture dimensions and any UVs
outside the 0–1 range. Undecodable texture formats SHALL leave the wireframe
visible and report the limitation.

#### Scenario: Texture background
- **WHEN** the user selects a decodable texture
- **THEN** the texture is drawn under the UV edges with its pixel dimensions in the status

#### Scenario: Undecodable texture
- **WHEN** the selected texture is KTX2 or otherwise undecodable in the 2D view
- **THEN** the UV edges remain visible and the status says the preview is unavailable

#### Scenario: Zoom and pan
- **WHEN** the user scrolls or drags in the canvas
- **THEN** the UV view zooms or pans, and Fit or double-click returns to the full 0–1 square

### Requirement: The AO result opens its atlas

After a successful AO bake, the AO result SHALL offer a **View atlas** action
that opens the UV view on the occlusion texture and its UV set, with chart
coloring enabled. The view SHALL report the atlas dimensions, effective
density, padding, chart count and utilization.

#### Scenario: Baked atlas
- **WHEN** an AO bake completes and the user activates View atlas
- **THEN** the UV view selects the AO texture and TEXCOORD_1 and shows the atlas statistics

#### Scenario: Existing AO document
- **WHEN** a document with an occlusion texture is opened without a bake
- **THEN** the general UV view still lets the user select that texture and its UV set

### Requirement: The UV view is preview-only

The UV view SHALL NOT modify the document, dirty state, saved content,
permissions or consent. It SHALL be disposed with the editor.

#### Scenario: No document change
- **WHEN** the user switches views, selects a UV set or texture, or zooms
- **THEN** the document and dirty state are unchanged

#### Scenario: Editor disposal
- **WHEN** the editor is closed
- **THEN** the UV canvas, decoded textures and listeners are released
