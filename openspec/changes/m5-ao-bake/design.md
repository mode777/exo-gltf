# Design

## Context

See `proposal.md` for motivation and `specs/gltf-ao-bake/spec.md` for the
behavior contract. The existing plugin already has three relevant layers:
`@gltf-transform` owns the editable document and serialization (D-05/D-06),
three.js owns the viewport (`viewport.ts`), and `editor.ts` owns dirty/save
orchestration. The sibling `lightmap-studio@0.1.0` package is published on npm
and its showcase already proves the glTF path: uniform white sky, one bounce,
a shared xatlas atlas, and a `occlusionTexture` on `TEXCOORD_1`.

The plugin's manifest, permissions, editor glob and hosting are unchanged.

## Goals / Non-Goals

**Goals:**

- Baker works on the parsed document, not the rendered three.js graph, so the
  saved result and the preview always come from the same model.
- Ordinary glTF output: one shared PNG occlusion image, second (or later) UV
  set, existing attributes and materials preserved.
- Self-contained `.gltf` and `.glb` saves after a bake.
- No partial document mutation on failure, cancel or unsupported input.

**Non-Goals:**

- Full-radiance lightmaps, directional lights, emissive/point-light authoring
  or any non-AO bake export. glTF has no ratified destination for those.
- UV editing beyond the generated lightmap set.
- Draco/Meshopt document editing; those documents remain read-only (D-05).
- A general material editor or an AO strength/contrast control.
- Baking animated/skinned poses; the bind-pose document geometry is baked.

## Decisions

### D-20 Use `lightmap-studio@^0.3.0` as the bake engine

The alternative was to copy the showcase's three.js extraction/rebuild/export
pipeline. That would duplicate a tested library and re-export through
`GLTFExporter`, which would replace the gltf-transform document and lose
extensions/extras. `lightmap-studio` is engine-agnostic and its `bake()` result (atlas UVs,
lightmap, xref) is exactly the input needed for a gltf-transform write-back.
The published `0.3.0` build carries the `xref`, chart padding option,
degenerate-triangle handling and texels-per-unit atlas sizing that this change
depends on, so it is installed as an ordinary npm dependency. Its wasm
dependencies stay ordinary npm packages, and Vite emits the wasm assets beside
the plugin bundle.

### D-21 Extract from the gltf-transform document, not the viewport

The parsed document already holds decoded accessors, node world matrices and
materials. The viewport's three.js graph is lossy for structure and is not a
safe source of truth for saving. Extraction therefore walks the default scene
(or the first scene when no default is set), applies each node's world matrix
to positions and its inverse-transpose to normals, and supplies local
attributes only when writing back. The viewport is reloaded from a temporary
in-memory GLB after the bake for visual feedback.

### D-22 Rebuild attributes through the unwrap xref

xatlas duplicates vertices at chart seams, so the source index buffer cannot
address the new UVs. For each baked primitive, every existing attribute and
morph target is copied from the source accessor through
`UnwrappedObject.xref`; a new `TEXCOORD_n` accessor is added from
`UnwrappedObject.uvs`, and the index accessor is replaced by
`UnwrappedObject.indices` (uint32). Raw typed arrays are copied, preserving
component type and normalization. Triangles xatlas drops are simply absent
from the new index buffer and are reported.

Instanced meshes are handled by cloning the mesh and its accessors once per
node instance before applying that instance's result; the original mesh is
disposed only when no node still references it. This keeps the common
single-instance case free of extra copies.

### D-23 Always use `TEXCOORD_1`, with an explicit collision guard

The AO atlas is stored on `TEXCOORD_1` for every baked primitive and every
baked material's `occlusionTexture.texCoord` is set to 1. This is the common
viewer/engine convention and keeps the output predictable. `TEXCOORD_0` and all
other attributes are untouched.

A model may already use `TEXCOORD_1` for a detail map, lightmap or extension
texture. Rather than silently overwriting it or silently switching sets, the
bake is refused with a named conflict when any non-occlusion texture (including
material-extension textures) samples `TEXCOORD_1`. Existing AO on
`TEXCOORD_1` is the one allowed occupant: it is being replaced. Existing
`TEXCOORD_1` attributes without a non-occlusion texture are treated as stale
AO data and replaced. All baked materials share the one atlas image. If a
material also serves an unbaked primitive, a clone is used for the baked
primitives so the unbaked ones never gain a texture they have no UVs for.
Existing AO textures that become unreferenced are disposed on re-bake.

### D-24 Encode AO as an 8-bit grayscale PNG with a dependency-free writer

The lightmap is float RGBA linear radiance. The occlusion texture reads the red
channel; a grayscale PNG is smaller and valid. The encoder uses stored deflate
blocks, CRC32 and Adler-32, so it runs in the plugin and in Node tests without
canvas, zlib or a new dependency. The AO value is `clamp(lightmap.r) * 255`;
the image is stored unflipped, matching the lightmap UV orientation verified by
the lightmap-studio showcase smoke test.

### D-25 Embed on save after a bake

The generated texture gets a `data:image/png` URI, so a `.gltf` save is
self-contained for the AO image and a GLB embeds it as a buffer view. Because
baked accessors rewrite buffers, `serializeDocument` gains an opt-in
`embedResources` mode used for the rest of the session after a bake: for
`.gltf` it replaces every writer resource URI with a data URI and drops the
writer-only resource map. Non-baked saves keep the existing external-URI
behavior. The save baseline and `sourceBytes` are updated on shell save
success so a later relink reparses the saved (embedded) document.

### D-26 Bake edits use the existing revision/dirty contract

`bakeRevision` increments only after a successful apply; `savedBakeRevision`
advances only on save success, exactly like the relink snapshot. Dirty is
`relinks differ || bakeRevision !== savedBakeRevision`. A bake whose result
cannot be applied (validation or material/accessor construction failure) is
rejected before any document change. Relink/revert is refused while an
unsaved bake exists because those flows reparse `sourceBytes`; the notice
asks for save or reload. Save success copies the saved bytes back into
`sourceBytes`.

### D-27 UI: a compact sidebar section with preset, progress and cancel

The control is a `section` above the structure explorer: a `select` for
`draft|preview|final`, a numeric **Texels/unit** field (D-30), a **Bake AO**
button, a progress bar and cancel while running, and a small result summary
(atlas size, effective density, triangles, UV set). It is hidden for read-only
documents and disabled with an explanation when references are unresolved or
no triangle geometry exists. Settings are `preview`, 16 texels per unit,
padding 8, bounces 1 by default; the preset changes only the sampling profile,
not the density. The `Studio` instance is lazy and disposed with the plugin;
one bake at a time.

### D-30 Atlas density instead of a fixed resolution

The bake passes `atlas.texelsPerUnit`, so xatlas packs the smallest rectangle
that holds the scene at that density; the result may be rectangular and is not
rounded to powers of two. The panel exposes the density as a numeric control
(default 16, 0.1–512 texels per world unit). Quality stays an independent
sampling preset. `atlas.maxSize` keeps the studio default of 4096, and the
result summary reports the effective density after any cap.

A fixed 512/1024 atlas either wastes memory on small props or gives large
scenes too few texels. Density tracks scene scale, which is the behaviour the
upstream showcase already uses. The numeric field keeps arbitrary densities
available while the studio's cap protects the bake from oversized targets.

Chart padding is a separate control (D-31): xatlas reserves it around every
chart, so on a mesh with hundreds of charts it sets a floor on the atlas size.
Measured on `DamagedHelmet.glb` (843 charts), padding 8 packs 644×644 at
1 texel/unit and 692×696 at 16; padding 2 packs 248×248 and 300×304; padding 1
packs 138×138 and 222×226; padding 0 packs 120×124 and 172×168. The panel
therefore exposes padding (0–32, default 8) and reports it with utilization.
Padding is a whole-texel count in xatlas, so 0 and 1 are the tightest options;
fractional values are not possible.

## Risks / Trade-offs

- **Large atlases and PNG size** → the default is 16 texels per unit and the
  studio caps both atlas dimensions at 4096; the stored-block PNG is larger
  than a compressed PNG but remains simple and deterministic. `draft` and a
  lower density are available for large scenes.
- **Bake time vs. 5 s save contract** → the bake is asynchronous and outside
  the save handler; the save path only serializes the already-mutated document
  and remains debounced by the existing save queue.
- **Instancing cost** → only shared meshes are cloned; single-instance assets
  pay no extra copies. Unreferenced originals are disposed.
- **Preview refresh needs a temporary GLB** → documents with multiple buffers
  may not serialize to GLB; the bake/save still succeeds and a notice reports
  that the preview could not refresh.
- **Skinned bind pose** → AO does not follow animation; documented as a
  non-goal for this iteration.
- **Wasm deployment** → Vite must emit `lightmapper.wasm`; the build gate
  checks the asset and a headless verification run exercises a real bake.

## Migration Plan

No migration: existing files open and save exactly as before until the user
bakes. Rolling back the feature means removing the dependency and the sidebar
section; baked files remain ordinary glTF assets.
