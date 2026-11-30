# Spec Delta

## ADDED Requirements

### Requirement: Generator instances are exposed in the explorer

The structure explorer SHALL list nodes carrying a `TENON_generator` payload,
SHALL mark the corresponding node entries, and SHALL let generator selection
frame the wrapper node and open the generator panel without editing the
document.

#### Scenario: Generators group

- **WHEN** a parsed document contains one or more nodes with a TENON payload
- **THEN** the explorer shows a Generators group with one entry per node, including its display name and parameter count

#### Scenario: Node marker

- **WHEN** a node with a TENON payload is expanded in the Nodes group
- **THEN** its entry identifies it as a generator and selecting it exposes the generator panel affordance

#### Scenario: Generator selection focuses the wrapper

- **WHEN** a generator entry is selected
- **THEN** the camera frames the wrapper node and the generator panel opens while the document remains clean

#### Scenario: Malformed payload remains visible

- **WHEN** a node carries a TENON payload that fails validation
- **THEN** the explorer still lists the generator and the panel explains why rebuild is unavailable

#### Scenario: Generator-bearing document reloads

- **WHEN** the document reloads and the new version changes or removes its generators
- **THEN** the explorer rebuilds the generator list from the new content and never keeps stale generator entries
