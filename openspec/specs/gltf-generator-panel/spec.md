# gltf-generator-panel Specification

## Purpose

Lets users inspect and try the parametric recipe carried by a `TENON_generator`
glTF node, and rebuild its preview in a sandbox, without executing untrusted
source in the editor or changing the opened file.

## Requirements

### Requirement: TENON_generator payload is preserved through read and write

The plugin SHALL register `TENON_generator` as a supported node extension,
SHALL keep the raw v1 payload and unknown optional fields intact when the
document is re-serialized, and SHALL list the extension in `extensionsUsed`
but never in `extensionsRequired`.

#### Scenario: Generator GLB opens and saves

- **WHEN** a GLB whose wrapper node carries a valid `TENON_generator` payload is opened and saved without edits
- **THEN** the save returns the original bytes and the document is not marked read-only

#### Scenario: Generator payload survives a relink save

- **WHEN** a TENON-bearing document is relinked and saved
- **THEN** the saved file still carries the same payload, lists `TENON_generator` in `extensionsUsed`, and does not list it in `extensionsRequired`

#### Scenario: Malformed payload is not silently repaired

- **WHEN** a wrapper node carries a payload that fails validation
- **THEN** the plugin keeps the payload byte-for-byte, reports the validation problem, and disables rebuild rather than rewriting it

#### Scenario: Required declaration is corrected on write

- **WHEN** an opened document lists `TENON_generator` in `extensionsRequired`
- **THEN** the plugin warns that the extension must be optional and writes it only in `extensionsUsed` on the next save

### Requirement: Generator instances are discoverable and selectable

The plugin SHALL list every node carrying `TENON_generator` as a generator
instance with its node name, provenance title when present, and parameter
count, and SHALL let the user select an instance without editing the document.

#### Scenario: One generator in the document

- **WHEN** a document with one TENON wrapper node is opened
- **THEN** the structure explorer shows a Generators entry for it and the node itself carries a generator marker

#### Scenario: Selecting a generator

- **WHEN** the user selects a generator entry
- **THEN** the camera frames the wrapper node, the generator panel opens, and the document stays clean

#### Scenario: Multiple generators

- **WHEN** several nodes carry their own payloads
- **THEN** each is listed and selectable independently and editing one does not change another

#### Scenario: No generators

- **WHEN** a document has no TENON payloads
- **THEN** no Generators group, generator marker or generator panel entry point is shown

### Requirement: The payload is validated before it can drive a rebuild

The plugin SHALL validate the envelope, generator format and ABI, runtime,
SHA-256, source reference, parameter descriptors, current values and presets
against the version 1 contract, SHALL ignore unknown optional fields, and
SHALL keep an invalid payload inspectable while disabling execution.

#### Scenario: Valid version 1 payload

- **WHEN** a payload declares `javascript-esm` format version 1, the `parameter-object` input and `object3d` output, a supported runtime and a matching schema
- **THEN** the generator is offered for parameter editing and preview

#### Scenario: Unknown format or ABI

- **WHEN** a payload declares an unknown format, format version or ABI kind
- **THEN** its metadata and parameters stay visible but every rebuild action is disabled with an explanation

#### Scenario: Invalid value

- **WHEN** a current value, preset value or edited value violates its descriptor's type, enum, bounds, step or colour format
- **THEN** the value is marked invalid, the previous preview stays visible, and no rebuild is attempted

#### Scenario: Unknown descriptor properties

- **WHEN** a descriptor contains properties the plugin does not understand
- **THEN** the plugin ignores them and still presents the known fields in schema order

### Requirement: Parameters are edited through schema-driven controls

The plugin SHALL present parameter descriptors in their declared order with
labels, descriptions and units, choosing range, number, select, colour, toggle
or text controls from the descriptor, and SHALL distinguish changed values,
descriptor defaults and the last applied preview state.

#### Scenario: All control kinds render

- **WHEN** a schema contains numeric, integer, boolean, string, enum and colour descriptors
- **THEN** each is presented with an appropriate control and its current effective value

#### Scenario: Missing value falls back to default

- **WHEN** `parameters.values` omits a key that has a descriptor default
- **THEN** the panel displays and uses that default without replacing the stored values on load

#### Scenario: Colour normalisation

- **WHEN** a colour descriptor has an uppercase `#RRGGBB` value
- **THEN** the panel displays the colour and presents it as lowercase on rebuild without changing the stored payload

#### Scenario: Descriptions and units

- **WHEN** a descriptor provides a title, description or unit
- **THEN** the panel shows them and keeps long descriptions available without hiding the control

### Requirement: Presets and reset actions follow the parameter contract

The plugin SHALL apply a preset as a partial merge over current values, SHALL
offer reset-to-default and discard-changes as separate actions, and SHALL NOT
invent an active-preset field in the payload.

#### Scenario: Applying a preset

- **WHEN** the user activates a preset
- **THEN** only its declared keys change, all other values stay, and the panel identifies the preset as applied when its keys match

#### Scenario: Reset to defaults

- **WHEN** the user resets parameters
- **THEN** keys with descriptor defaults take those defaults, keys without defaults become unset, and the payload is still not written

#### Scenario: Discard changes

- **WHEN** the user discards edits
- **THEN** the draft returns to the values of the last applied preview or the loaded payload and the viewport returns to that state

### Requirement: Rebuilds run only after explicit consent in an isolated realm

The plugin SHALL NOT execute a generator merely because a file was opened,
SHALL require an explicit user action before the first run that presents the
source origin, runtime, licence and provenance, SHALL verify the declared
SHA-256 against the exact source, and SHALL run the source only in a
fresh opaque-origin sandbox with no network or host access.

#### Scenario: File opened

- **WHEN** a TENON-bearing file is opened
- **THEN** no generator source is fetched or executed until the user starts a preview

#### Scenario: First preview consent

- **WHEN** the user starts the first preview for a generator
- **THEN** the plugin shows the source kind and origin, the expected hash, the runtime and the licence before any execution

#### Scenario: Hash matches

- **WHEN** the fetched or inline source is valid UTF-8 and its SHA-256 equals the declared value
- **THEN** the source is executed only in the sandbox

#### Scenario: Hash mismatch

- **WHEN** the source does not match the declared SHA-256
- **THEN** the plugin refuses to execute it, keeps the baked preview and reports the mismatch

#### Scenario: Inline source

- **WHEN** the payload carries `generator.source`
- **THEN** the panel marks the source as embedded in the file and shows a licence/redistribution warning before execution

#### Scenario: Unsupported runtime or import

- **WHEN** the payload requires a runtime other than the pinned local three.js version or imports a specifier the local runtime cannot resolve
- **THEN** the plugin disables rebuild and names the unsupported runtime or specifier

### Requirement: Sandboxed rebuilds are bounded and validated

The plugin SHALL run one rebuild at a time in a fresh sandbox, SHALL enforce a
time limit, source size limit and output size limit, SHALL require the result
to be a three.js `Object3D` that is not a `Scene`, and SHALL reject output with
external URIs, unsupported extensions or disallowed features.

#### Scenario: Successful rebuild

- **WHEN** the generator returns a valid `Object3D` within the limits
- **THEN** the sandbox serializes it to GLB and the host accepts it for preview

#### Scenario: Generator throws or times out

- **WHEN** the generator throws, rejects or does not finish within the limit
- **THEN** the sandbox is torn down, the baked or previous preview stays, and a specific failure is reported

#### Scenario: Invalid ABI result

- **WHEN** the generator returns a value that is not a non-Scene `Object3D`
- **THEN** the result is rejected with an ABI error and the existing preview is unchanged

#### Scenario: Oversized or unsafe output

- **WHEN** the serialized output exceeds the size or structural limits, uses external URIs or requires an unsupported extension
- **THEN** the plugin rejects it and keeps the existing preview

### Requirement: Live preview after consent replaces only the wrapper subtree

After the first explicit consent the plugin SHALL rebuild the preview
automatically for parameter changes with a debounce, SHALL offer a Live toggle,
SHALL ignore stale results, and SHALL replace only the generator wrapper's
three.js children while keeping the wrapper transform, name and extras.

#### Scenario: Parameter change with Live on

- **WHEN** the user changes a valid parameter while Live is on
- **THEN** a debounced rebuild runs, the produced subtree replaces the wrapper's children, and the camera is not reset

#### Scenario: Live off

- **WHEN** Live is off and a parameter changes
- **THEN** the preview stays at the last applied result until the user activates Preview

#### Scenario: Rebuild fails

- **WHEN** a later rebuild fails after a successful preview
- **THEN** the previous successful preview stays visible and the failure is reported

#### Scenario: Discard or reload

- **WHEN** the user discards changes or the document reloads
- **THEN** the baked subtree is restored and all preview resources are released

### Requirement: Preview edits never change the document

The plugin SHALL keep a generator preview separate from the document model:
parameter edits and preview rebuilds SHALL NOT mark the document dirty, change
the saved values or alter the baked subtree, and a save request SHALL return the
current saved baseline.

#### Scenario: Save with a generator preview

- **WHEN** the shell requests a save after a preview rebuild with no reference edit
- **THEN** the written file is byte-for-byte identical to the current baseline and the tab is not dirty

#### Scenario: Relink after a preview

- **WHEN** the user relinks a reference while a generator preview is visible
- **THEN** the relink applies to the document, the payload is preserved, and the preview returns to the document's baked state

### Requirement: Generator source and provenance are visible

The plugin SHALL show the generator format, entry point, ABI, runtime, source
kind and origin, hash verification state, licence and provenance, SHALL keep
the full hash available, and SHALL display embedded source with a size limit.

#### Scenario: Reference source

- **WHEN** a payload references a generator by HTTPS URL
- **THEN** the panel shows the URL origin, runtime and licence before execution and never embeds or rewrites the source

#### Scenario: Embedded source

- **WHEN** the payload embeds source
- **THEN** the panel marks it as inline, warns about redistribution, and shows the source up to a safe display limit

#### Scenario: Provenance and licence metadata

- **WHEN** provenance or licence fields are present
- **THEN** the panel shows the title, identifier, licence name and links as selectable text

### Requirement: Generator state is fully disposed

When the editor frame is disposed, the plugin SHALL tear down the sandbox,
close its message channel, cancel timers and outstanding rebuilds, release
preview resources and revoke object URLs, and SHALL make no further UI updates.

#### Scenario: Tab closed during a rebuild

- **WHEN** the shell disposes the editor while a rebuild is in flight
- **THEN** the sandbox is removed, its result is ignored, and the frame acknowledges disposal
