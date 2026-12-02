# Design

## Context

See `proposal.md` for motivation and the delta spec for the behavior contract.
The AO pipeline is split between a pure document model and a browser bake:

- `collectAoBakePlan` walks the default scene, builds world-space
  `MeshInput`s and returns the entries used for write-back.
- `bakeAo` calls `lightmap-studio` with a uniform white sky, black ambient and
  one bounce.
- `applyAoBakeResult` requires `result.scene.litObjects.length` to equal the
  plan entry count and replaces only those primitives.

`lightmap-studio@0.4.0` adds `BakeInput.occluders?: OccluderMeshInput[]`.
Occluders are world-space triangles with positions, normals and indices; they
are drawn as opaque black depth geometry in every hemisphere pass, never
unwrapped, never given atlas space, and excluded from `litObjects`,
`emissiveObjects`, `objectCount` and `triangleCount`. They are black absorbers,
so they block direct and indirect light without reflecting. Face culling is
disabled, so a single-sided quad works regardless of winding.

The preview ground plane (D-28) sits just below the asset's lowest point,
centred on its bounds, and is sized from the asset so tiny and large scenes both
work. It is presentation-only. The AO capability currently comes from the
unarchived `m5-ao-bake` change; this change extends that capability.

## Goals / Non-Goals

**Goals:**

- Make the bake's ground plane the same conceptual plane the preview shows.
- Keep the ground out of every document, atlas and result-path computation.
- Derive the plane from the same world-space geometry the bake uses, so the
  editor's three.js viewport is not a dependency of the document model.
- Keep the change testable without WebGL at the unit level, with one headless
  bake proving the actual darkening.

**Non-Goals:**

- Configurable plane height, tilt, size, colour or albedo.
- Light bouncing off the plane after multiple bounces.
- Saving the setting in the document or persisting it across editors.
- Changing the preview ground plane, its theme colours or its shadows.
- Adding the plane to the explorer, the 3D scene or any save output.

## Decisions

### D-37 Use `BakeInput.occluders` with an opt-in checkbox

The AO section gets a **Ground plane** checkbox, default off. The bake passes
one synthetic quad through `BakeInput.occluders` and nothing else changes in
the studio call. This is the supported 0.4.0 API, keeps the quad out of the
atlas and result counts, and avoids the old zero-radiance emitter side effect.

Alternatives considered:

- **Zero-radiance emitter** — rejected: undocumented occlusion behaviour, now
  explicitly deprecated by the studio.
- **Add the plane to `meshes`** — rejected: it would be unwrapped, consume
  atlas space and density, appear in `litObjects`, and break the write-back
  cardinality check.
- **Bake a separate AO map and composite** — rejected: two atlases, a new
  compositing path and no physical meaning for the contact term.
- **Default on** — rejected: it would silently change every existing bake.
  Grounding is an explicit presentation choice.

### Ground geometry comes from the plan's world-space bounds

`collectAoBakePlan` already holds every world-space position. It derives one
quad:

- bounds over all entry positions;
- `radius = 0.5 * hypot(size.x, size.y, size.z)`;
- `planeY = minY - radius * 0.002` (the preview's offset rule);
- half-size `max(size.x, size.z, radius) * 25` (the preview's 50x diameter);
- four vertices at `planeY`, normals `[0, 1, 0]`, two triangles.

The result is a small `OccluderMeshInput` on the plan. The editor passes it to
`bakeAo` only when the checkbox is on. Deriving it in the plan keeps the same
world transforms as the bake inputs and avoids reading the three.js stage,
which can be disposed or showing a generator preview.

Alternative: reuse `createPreviewStage`'s `PlaneGeometry`. Rejected because the
pure document model must not import three.js and the stage is viewport state.

### The checkbox is editor state, not document state

`AoUiState` gains `groundPlane`, default `false`, and
`AoResultSummary` gains the value used by the completed bake. The panel sends a
`set-ao-ground-plane` intent, mirroring quality, density and padding. The
editor owns the signal, so the setting survives an AO reset and panel
reconnects within the same editor but does not persist across editor instances
or into the file.

The result line appends `· ground plane` when the completed bake used it. The
result is a snapshot, so toggling the checkbox after a bake does not relabel
old output.

### Write-back and atlas behaviour need no changes

The occluder never enters `plan.entries`, `plan.inputs`, `litObjects` or the
document. `applyAoBakeResult` continues to validate exactly the lit-object
count, and the existing accessor, material and texture write-back is untouched.
Atlas sizing runs on `meshes` only, so the quad cannot affect charts, padding,
utilization or effective density.

### Verification includes a real bake comparison

Unit tests cover the quad's bounds, offset, orientation and plan isolation.
The browser smoke builds a floating vertical surface, bakes it twice with the
same settings and asserts the ground run has a lower mean, identical atlas
metadata and identical lit-object counts. The panel test covers the default,
the intent and the busy state; the deployed-shell e2e enables the option for
one bake and checks the result marker. This distinguishes wiring from an actual
occlusion effect.

## Risks / Trade-offs

- **Near-plane clipping at the lowest band** → A vertex within `zNear` of the
  plane sees a clipped near cap. The preview offset is reused; only the
  bottom-most band of the asset is affected, and surfaces there are usually
  hidden or dominated by the surrounding floor. The headless comparison checks
  the overall effect before release.
- **The plane is a black absorber** → With multiple bounces it darkens more
  than a reflective floor would. The plugin bakes one bounce, so this change is
  unaffected; the README states the limitation and occluder albedo remains out
  of scope.
- **Very large scenes and the preset `zFar` (100 world units)** → Surfaces more
  than 100 units above the plane do not see it. Ground contact is a local
  effect, so the default depth range is sufficient; changing `zFar` would alter
  unrelated AO and is avoided.
- **Large world translations** → The bake inputs are Float32 world positions;
  the fixed relative offset can collapse at extreme coordinates. This is an
  existing precision limit of the bake, not introduced by the option.
- **A model with its own floor at the minimum Y** → The synthetic plane sits
  just below that floor and changes little. This is the expected “as if a
  ground existed” result, not a regression.
- **Theme-aware preview ground versus a black occluder** → The preview floor is
  light in the light theme and would reflect more than a black absorber; the
  baked contact term can therefore look stronger than that preview. The option
  means “the ground blocks sky”, not “simulate the theme floor's reflectance”,
  and the README states this.
- **Result label versus current checkbox** → The label describes the completed
  bake, not the current control state. The summary wording makes this explicit.

## Migration Plan

1. Upgrade `lightmap-studio` to `^0.4.0` and refresh the lockfile.
2. Add the plan quad, `BakeAoOptions.occluders`, UI state, intent, wiring and
   result marker.
3. Update unit, smoke and e2e coverage.
4. Update `plugin/README.md`, `docs/decisions.md` and `docs/roadmap.md`.
5. Deploy with the next plugin version. Existing documents and bakes are
   unchanged while the option is off; rollback is a plugin version revert, and
   no file format or permission changes are involved.

## Open Questions

None.
