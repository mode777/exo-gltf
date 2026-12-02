# Design

## Context

The editor frame currently owns one three.js viewport (`plugin/src/viewport.ts`)
and the side panel owns the AO controls. The parsed `@gltf-transform` document
already holds positions, indices, every `TEXCOORD_n` accessor, materials and
texture bytes, so a UV view does not need the three.js scene or the shell API.
AO bakes still use `lightmap-studio`'s xatlas atlas.

The reported density problem is a padding floor, not a sizing bug. Measured on
`DamagedHelmet.glb` (843 charts):

| padding | 1 texel/unit | 16 texels/unit |
|---|---|---|
| 2 | 248×248 | 300×304 |
| 4 | 376×376 | 432×436 |
| 8 | 644×644 | 692×696 |

At padding 8, a 16× density increase changes the atlas by only ~7%. The current
code hard-codes padding 8. `lightmap-studio` accepts 0–64 integer texels and
uses it around every chart, so the control has to be explicit.

## Goals / Non-Goals

**Goals:**

- Make the density/padding relationship visible and controllable.
- Give every previewable document a UV layout + texture view without touching
  the document or save path.
- Make the baked AO atlas directly inspectable from the AO result.
- Keep the implementation small enough for the plugin bundle and testable
  without WebGL.

**Non-Goals:**

- UV editing, texture painting, chart repacking, or a second three.js renderer.
- Decoding KTX2 for the 2D view (the 3D preview already owns those transcoders).
- Per-primitive UV or texture picking beyond what is needed to inspect a set.
- Persisting the selected view/UV set in the document.

## Decisions

### D-31 AO chart padding is user-controlled

The AO section gets a **Padding** select with 0, 1, 2, 4, 8, 12, 16, 24 and 32
texels; the default stays 8 and the chosen value is passed as
`atlas.padding`. The result summary shows the effective padding and atlas
utilization. The hint states that padding is reserved per chart, that 0–2
gives the smallest atlases, and that lower padding can let AO dilation bleed.
`lightmap-studio`/xatlas define padding as whole texels, so 0 and 1 are the
tightest possible settings; fractional values are not accepted.

### D-32 UV view is a canvas 2D surface over the document model

The editor stage gets a `3D | UV` switch. The UV surface is a canvas 2D view,
not another three.js scene:

- A pure `buildUvDocumentModel(document)` walks all triangle primitives,
  reads every `TEXCOORD_n`, computes connected UV islands with an index
  union-find, and collects unique edges plus bounds/area/outside counts.
  For baked AO, xatlas duplicates vertices at chart seams, so connectivity
  matches the packed charts closely.
- The renderer draws a checkerboard, the selected texture, and chart edges
  colored per island. Boundaries are stronger than internal edges; zoom, pan
  and fit operate on the [0,1] UV square.
- Textures come from `root.listTextures()`; encoded bytes are decoded with a
  blob URL and `Image`. KTX2/other undecodable formats keep the wireframe and
  report that the preview is unavailable.
- The view is mounted lazily in a stage host and disposed with the editor. The
  three.js viewport stays alive but is covered by the opaque UV surface.

### D-33 AO result links directly to its atlas

The AO result keeps an in-memory summary (dimensions, effective density,
padding, chart count, utilization, UV set). **View atlas** switches the stage
to UV, selects the occlusion texture and its UV set, and enables chart colors.
A document opened with an existing occlusion texture can still use the general
UV switch and pick that texture manually.

## Risks / Trade-offs

- **Island approximation** → UV connectivity is exact for baked TEXCOORD_1 and
  a good approximation for authored seams. It is an inspection view, not a
  replacement for xatlas chart metadata.
- **Large meshes** → 15k triangles produce ~23k edges; drawing is static and
  only on interaction. The model is built when the view is first shown or when
  the document changes.
- **Texture memory** → decoded images are browser-owned; the view keeps one
  image per texture and releases the blob URL after decode. KTX2 is skipped.
- **Lower padding can bleed** → padding is exposed with the existing default
  and a trade-off hint; the AO image still uses the lightmapper's dilation.
- **No save impact** → the view is presentation only; it never mutates the
  document or the dirty state.
