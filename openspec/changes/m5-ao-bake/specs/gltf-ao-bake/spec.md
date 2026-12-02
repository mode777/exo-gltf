# Spec Delta

## Purpose

Bake ambient occlusion for an opened glTF/GLB document and store it as a
standard glTF occlusion texture on a second UV set, so the saved container is
self-contained and readable by ordinary glTF 2.0 viewers.

## ADDED Requirements

### Requirement: The editor offers an ambient-occlusion bake action

The plugin SHALL show an ambient-occlusion section for an editable, fully
resolved document and SHALL offer a bake action together with a quality preset
choice (`draft`, `preview`, `final`) and a texels-per-unit density control. The
action SHALL be unavailable while the document is read-only, has unresolved
external references, has no bakeable triangle geometry, has a conflicting
`TEXCOORD_1` use, or a bake is already running.

#### Scenario: Eligible document

- **WHEN** an editable document with resolved resources and triangle meshes is open
- **THEN** the ambient-occlusion section shows the quality preset, density control and an enabled bake action

#### Scenario: Missing reference

- **WHEN** any external buffer or image is unresolved
- **THEN** the bake action is disabled and the section explains that references must be resolved first

#### Scenario: Read-only document

- **WHEN** the document declares an extension the plugin cannot round-trip
- **THEN** the ambient-occlusion bake action is not offered

#### Scenario: No triangle geometry

- **WHEN** the document contains no triangle primitives with positions
- **THEN** the bake action is disabled and the section explains that there is nothing to bake

#### Scenario: Existing TEXCOORD_1 use

- **WHEN** a non-occlusion texture already samples `TEXCOORD_1`
- **THEN** the bake action is disabled and the section names the conflicting UV set

### Requirement: Baking writes a standard glTF occlusion texture

A successful bake SHALL create one shared AO image, SHALL attach it to every
baked material as `occlusionTexture` with strength 1, and SHALL sample it on
`TEXCOORD_1`.

#### Scenario: Baked output structure

- **WHEN** a bake completes
- **THEN** every baked material references the generated `occlusionTexture` on a second or later UV set and the generated image is present in the document

#### Scenario: Existing base-color UVs stay intact

- **WHEN** a baked material already samples its base-color texture on `TEXCOORD_0`
- **THEN** the base-color texture still samples `TEXCOORD_0` and only the occlusion slot uses the new set

#### Scenario: TEXCOORD_1 is occupied by another texture

- **WHEN** another material texture already samples `TEXCOORD_1`
- **THEN** the bake stops before changing the document and a notice names the conflicting UV set

#### Scenario: Re-bake

- **WHEN** the user bakes again on the same document
- **THEN** the materials point at the newest AO image and the previous AO image is removed when nothing else references it

### Requirement: Baking preserves source geometry and materials

The bake SHALL replace only the geometry of baked primitives: it SHALL carry
existing attributes (positions, normals, colours, UV0, tangents, skin data and
morph targets) through the unwrap vertex mapping, SHALL preserve triangle
winding, and SHALL leave unbaked primitives and their materials untouched.

#### Scenario: UV0 and attributes survive

- **WHEN** a primitive with `TEXCOORD_0`, vertex colours and normals is baked
- **THEN** those attributes keep their original values at every output vertex and the new AO UVs are added beside them

#### Scenario: Shared material used by an unbaked primitive

- **WHEN** a material is used by both a baked and an unbaked primitive
- **THEN** the unbaked primitive keeps its original material without an AO texture and the baked primitive receives an AO-bearing material

#### Scenario: Degenerate triangles

- **WHEN** the unwrap drops zero-area or sub-texel triangles
- **THEN** the bake succeeds without those triangles and reports how many were dropped

#### Scenario: Instanced mesh

- **WHEN** the same mesh is placed by more than one node
- **THEN** each node instance receives AO for its own world-space placement without changing the other instance

### Requirement: Bake progress and failure are visible

The plugin SHALL report progress while baking, SHALL allow the running bake to
be cancelled, and SHALL leave the document unchanged when the bake fails or is
cancelled.

#### Scenario: Progress

- **WHEN** a bake is running
- **THEN** the panel shows a progress indicator and a cancel action

#### Scenario: Cancelled bake

- **WHEN** the user cancels a running bake
- **THEN** the bake stops, the document and dirty state stay unchanged, and a notice says the bake was cancelled

#### Scenario: Bake failure

- **WHEN** WebGL2, float render targets, the wasm assets or the bake itself fail
- **THEN** the document and dirty state stay unchanged and a notice names the failure

### Requirement: The baked AO is saved inside the container

A save after baking SHALL embed the generated AO image in the document. A GLB
save SHALL keep it in the binary buffer; a `.gltf` save SHALL embed the AO image
and every rewritten buffer as data URIs so the saved `.gltf` remains
self-contained.

#### Scenario: Saved GLB

- **WHEN** a baked GLB is saved
- **THEN** the saved bytes contain the AO image and the AO texture-coordinate accessors without external files

#### Scenario: Saved .gltf

- **WHEN** a baked `.gltf` is saved
- **THEN** its images and buffers are data URIs, no external `.bin` or image path is required, and reopening the saved file reproduces the AO

#### Scenario: Save before baking

- **WHEN** the document has no bake edit
- **THEN** saving keeps the existing behavior, including external `.gltf` references

### Requirement: A bake is an ordinary unsaved edit

A successful bake SHALL mark the document dirty, SHALL refresh the structure
explorer and preview so the new texture and UV set are visible, and SHALL use
the existing save contract and conflict handling.

#### Scenario: Dirty after bake

- **WHEN** a bake completes
- **THEN** the tab is dirty and the explorer lists the new texture and the baked materials' AO reference

#### Scenario: Preview after bake

- **WHEN** a bake completes and the document can be serialized
- **THEN** the preview is reloaded from the baked document and renders with the AO texture

#### Scenario: Save result

- **WHEN** the shell confirms the save
- **THEN** the baked document becomes the saved baseline and the tab is no longer dirty because of the bake

#### Scenario: Relink while an unsaved bake exists

- **WHEN** the user starts a relink that would reparse the source while an unsaved bake exists
- **THEN** the relink is refused with a notice asking the user to save or reload before relinking

### Requirement: Bake settings are bounded and deterministic

The plugin SHALL size the shared atlas by the selected texel density, SHALL
offer a numeric density control defaulting to 16 texels per world unit, and
SHALL offer a chart-padding control defaulting to 8 texels and including 0. It
SHALL use one bounce by default, SHALL apply the same settings to repeated
bakes, and SHALL produce identical AO bytes for the same document and settings.
Padding is a whole-texel count; fractional values are not valid.

#### Scenario: Default settings

- **WHEN** the user bakes without changing the controls
- **THEN** the bake uses the `preview` preset, 16 texels per unit, 8-texel padding and one bounce

#### Scenario: Density control

- **WHEN** the user sets the density to 32 texels per unit and bakes
- **THEN** the atlas is packed at that density

#### Scenario: Padding control

- **WHEN** the user reduces chart padding and bakes with the same density
- **THEN** the packed atlas can shrink because each chart reserves less margin

#### Scenario: Zero padding

- **WHEN** the user selects 0 texels of padding
- **THEN** the bake uses the tightest pack the studio supports and reports padding 0, leaving the bilinear safety margin and AO dilation trade-off to the user

#### Scenario: Repeated bake

- **WHEN** the same document is baked twice with the same settings and no other change
- **THEN** both AO images are byte-identical

#### Scenario: Draft preset

- **WHEN** the user selects `draft`
- **THEN** the sampling profile changes while the chosen density, padding and single-bounce AO rule stay in effect

### Requirement: The bake result reports effective atlas settings

The result summary SHALL report the effective density, chart padding and
utilization after the studio's maximum-atlas-size cap.

#### Scenario: Maximum atlas size

- **WHEN** the requested density would produce an atlas larger than the studio cap
- **THEN** the bake reduces the density deterministically and the result reports the effective value
