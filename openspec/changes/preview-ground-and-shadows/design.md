# Design

## Context

`plugin/src/viewport.ts` owns the imperative three.js scene. It already adds
a `RoomEnvironment` IBL, a hemisphere fill and one white directional key
light after the GLTF loader resolves. The scene is rebuilt on every load and
fully disposed with the frame. The preview must remain a pure view: the
editable document is the `@gltf-transform` model (D-05), so nothing added for
presentation may enter the document, explorer or save path.

## Goals / Non-Goals

**Goals:**

- Ground the asset visually with a plane that receives its shadows.
- Keep the asset's apparent lighting close to the current preview while
  adding a readable cast shadow.
- Work for very small and very large assets without fixed world-unit
  assumptions.
- Match the three shell themes and remain cheap enough for a one-frame-per-
  interaction render loop.

**Non-Goals:**

- Grids, skyboxes, configurable lighting, shadow quality controls or any
  lighting authoring that affects the saved document.
- Screen-space or baked contact shadows; AO baking stays a separate explicit
  document edit (D-20 to D-27).
- A physically based sun/sky model or time-of-day controls.

## Decisions

### D-28 Ground plane and shadow-casting key light

A `PreviewStage` is built from the asset's `Box3` after the loader resolves
and before framing:

- The ground is a `PlaneGeometry` rotated to horizontal at `box.min.y`,
  offset down by 0.2% of the bounding-sphere radius so flat bases do not
  z-fight. Its side is 20× the largest footprint/radius term so the edge
  stays out of normal orbit views. A `MeshStandardMaterial` with roughness 1
  picks up the environment and hemisphere light; its color follows the shell
  theme.
- The key light keeps the existing `(4, 8, 6)` direction and intensity, is
  placed 4× the bounding-sphere radius from the center and targets the
  center. Its shadow uses a 2048² map, `PCFSoftShadowMap`, a small negative
  bias and a radius-scaled normal bias. The orthographic frustum is
  `±2×radius` with near/far derived from the same radius, which covers every
  box corner and the ground contact area.
- `enableMeshShadows` traverses the loaded asset and every transient
  generator preview, setting `castShadow` and `receiveShadow` on meshes only.
- The stage is added to the loaded scene after the empty-scene check, so an
  empty payload still produces the empty notice and no ground.
- Theme changes update the ground material color alongside the clear color.
  Disposal releases the ground geometry/material and the light's shadow map
  before the generic scene traversal runs.

## Risks / Trade-offs

- The 2048² shadow map costs one extra render target per scene and a shadow
  pass per rendered frame. Renders only happen on interactions, so this is
  bounded; the map size is a constant rather than a user setting.
- Transparent or double-sided glTF materials cast opaque shadows by default.
  This matches common viewers and avoids material-specific special cases.
- A plane large enough to hide its edge can intersect orbiting cameras below
  the horizon. Orbit controls already allow that; the ground is one-sided by
  default, so the underside is not drawn and the background remains visible.
- The stage is intentionally not exposed in the explorer: it is presentation,
  not document content.
