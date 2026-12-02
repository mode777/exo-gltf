# Spec Delta

## ADDED Requirements

### Requirement: The AO bake can include a bake-only ground plane

The ambient-occlusion section SHALL offer a **Ground plane** option, off by
default, and SHALL pass a synthetic world-space ground quad to the bake as
occlusion geometry when the option is enabled. The quad SHALL sit just below
the asset's lowest world-space point, be centred on its bounds and be large
enough to cover the lower hemisphere. The option SHALL be disabled while a bake
is running.

#### Scenario: Ground plane enabled

- **WHEN** the user enables Ground plane and bakes an eligible document
- **THEN** the AO includes occlusion from a plane below the asset and the result summary identifies that the bake included the ground plane

#### Scenario: Ground plane disabled

- **WHEN** the user bakes with Ground plane unchecked
- **THEN** the bake matches the existing sky-visibility result and the result summary carries no ground-plane marker

#### Scenario: Fresh editor

- **WHEN** an editor creates its initial AO state
- **THEN** the Ground plane option is off and the other AO controls keep their existing defaults

#### Scenario: Re-bake keeps the choice

- **WHEN** a bake completes, fails or is cancelled
- **THEN** the selected Ground plane value is unchanged

#### Scenario: Busy bake

- **WHEN** an AO bake is running
- **THEN** the Ground plane option is disabled until the bake finishes or is cancelled

### Requirement: Ground-plane occlusion never enters the baked asset

A ground-plane bake SHALL keep the quad outside the document, explorer, 3D
preview and saved output. The quad SHALL NOT be unwrapped or receive an atlas
region, and it SHALL NOT change atlas dimensions, chart count, utilization,
padding, effective texel density, lit-object count, baked primitive count or
baked triangle count. Write-back SHALL continue to replace only the document's
baked primitives.

#### Scenario: Atlas and counts are unchanged

- **WHEN** the same document is baked with and without the ground plane
- **THEN** both bakes report the same atlas metadata, lit objects, baked primitives and baked triangles

#### Scenario: Saved file has no ground geometry

- **WHEN** a ground-plane bake is saved
- **THEN** the saved glTF/GLB contains the AO texture and updated primitives but no ground node, mesh, material or accessor

#### Scenario: Document remains editable as before

- **WHEN** a ground-plane bake completes
- **THEN** the document is marked dirty exactly as an ordinary AO bake and its explorer and preview reflect only the document's own resources

#### Scenario: Bake fails or is cancelled

- **WHEN** a ground-plane bake fails or is cancelled
- **THEN** the document, its dirty state and its save baseline remain unchanged
