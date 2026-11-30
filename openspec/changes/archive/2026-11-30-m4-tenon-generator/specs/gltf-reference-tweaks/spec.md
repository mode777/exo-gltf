# Spec Delta

## MODIFIED Requirements

### Requirement: Unsupported extensions keep the document read-only

The plugin SHALL NOT edit or re-serialize a document that declares a glTF
extension it cannot round-trip, SHALL keep the preview and explorer
available, and SHALL explain why repair actions are unavailable.
`TENON_generator` is registered for round-trip and is not treated as
unsupported.

#### Scenario: Document declares an unsupported extension

- **WHEN** an opened document declares an extension the plugin has no registered handler for
- **THEN** no relink action is offered, a notice names the extension, and a save request returns the original bytes with the tab not dirty

#### Scenario: Document uses only supported extensions

- **WHEN** an opened document declares only extensions the plugin registers
- **THEN** relink actions are available and a repaired save keeps those extensions intact

#### Scenario: TENON_generator document is editable

- **WHEN** an opened document declares `TENON_generator` on a node and no genuinely unsupported extension
- **THEN** relink actions are available, the document is not marked read-only, and a repaired save preserves the generator payload

#### Scenario: Relinking after a generator preview

- **WHEN** the user relinks a reference while a transient generator preview is shown
- **THEN** the relink applies to the document, the generator payload survives, and the preview returns to the baked state
