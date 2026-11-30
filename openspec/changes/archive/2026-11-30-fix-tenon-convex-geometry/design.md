# Design

## Context

See `proposal.md`. The M4 TENON sandbox pins three.js `0.180.0` locally and
resolves `three`/`three/addons/` through its own import map. The asset's
import map points at unpkg, but the viewer deliberately ignores it: the
extension spec prefers a host-supplied local runtime, the import map is not a
trust anchor, and the sandbox denies network (D-17).

## Goals / Non-Goals

**Goals:**

- Make the Electric Pallet Stacker and any other generator using
  `ConvexGeometry` work offline against the pinned runtime.
- Keep the existing sandbox, consent and output-validation behavior.

**Non-Goals:**

- Using the asset's CDN import map or changing the runtime trust model.
- Vendoring the full `examples/jsm` tree (13.8 MB).
- Any spec-level behavior change.

## Decisions

### Vendor the exact 0.180.0 addon pair

`ConvexGeometry.js` imports `ConvexHull` from `../math/ConvexHull.js`, so both
files are required. They are copied from `three@0.180.0/examples/jsm` and
pinned with SHA-256 in the runtime README and the runtime test. The local
import map resolves `three/addons/` to the vendored tree; the addon's relative
import resolves to `addons/math/ConvexHull.js`.

### Keep the allowlist explicit

The preflight adds only
`three/addons/geometries/ConvexGeometry.js`; `ConvexHull` is an internal
relative import of the addon, not a generator specifier. Other unknown addons
still fail closed with the existing message. This preserves the curated-runtime
policy while fixing the valid asset.

### Test without committing the Polyfork asset

Add a synthetic sandbox test whose generator imports `ConvexGeometry`, builds
a convex hull from a few points and returns the mesh; assert that a GLB comes
back. Keep a real-asset e2e test gated behind `EXO_TENON_STACKER_FIXTURE` for
local verification; the fixture is not committed because Polyfork's licence
restricts redistribution.

## Risks / Trade-offs

- **Addon code is third-party** → copy from the pinned release, record hashes,
  and keep it inside the existing local runtime boundary.
- **Future addons still need additions** → accepted for this small fix; the
  full-tree option remains a separate decision.
- **The real asset could drift** → its generator hash and URL are verified by
  the existing source loader; the gated test fetches the live source.
