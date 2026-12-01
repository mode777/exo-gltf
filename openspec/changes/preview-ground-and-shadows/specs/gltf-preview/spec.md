# Spec Delta

## ADDED Requirements

### Requirement: Grounded preview stage with contact shadows

The viewport SHALL render a non-empty asset above a ground plane that
receives the asset's cast shadows, lit by a directional key light whose
shadow frustum covers the asset, and SHALL keep the ground and lights out of
the document model, explorer and saved file.

#### Scenario: Asset opens on the stage

- **WHEN** a non-empty asset is opened
- **THEN** a ground plane sits beneath the asset's bounding box and the directional key light casts the asset's shadow onto it

#### Scenario: Theme changes

- **WHEN** the shell theme changes while the preview is open
- **THEN** the ground plane adopts that theme's ground color

#### Scenario: Empty scene

- **WHEN** the payload parses but contains no renderable scene
- **THEN** no preview stage is shown and the empty-or-invalid notice appears instead

#### Scenario: Document and save are unchanged

- **WHEN** the preview stage is displayed and the file is saved without an edit
- **THEN** the saved bytes and the document structure are identical to the opened file and the stage does not appear in the explorer
