# Proposal

## Why

A valid Polyfork asset (`Electric Pallet Stacker`) imports
`three/addons/geometries/ConvexGeometry.js`. The asset's payload has a correct
CDN import map and a matching source hash, but the viewer's local sandbox
runtime only ships a curated addon subset. It rejects the asset with
`The generator imports "three/addons/geometries/ConvexGeometry.js", which this
plugin's local three.js runtime does not provide.`

This is a viewer gap, not an asset problem. The immediate fix is to ship the
two exact three.js `0.180.0` addon files the generator needs and extend the
sandbox allowlist.

## What Changes

- Vendor `three@0.180.0/examples/jsm/geometries/ConvexGeometry.js` and its
  relative dependency `math/ConvexHull.js` under the pinned TENON runtime.
- Allow `three/addons/geometries/ConvexGeometry.js` in the sandbox preflight.
- Extend the runtime hash test and add a sandbox test that imports
  `ConvexGeometry` and returns a GLB.
- Add a gated real-asset check for the Electric Pallet Stacker fixture
  (fixture not committed; Polyfork licence).
- Bump the plugin patch version to `0.2.1`, update the runtime README and the
  D-17 status, then deploy.

## Capabilities

None. This is an implementation-only runtime/addon fix; no requirement text
changes, so the change sets `skip_specs: true`.

## Impact

- Two new static runtime files (~35 KB total) under
  `plugin/public/tenon-runtime/three-0.180.0/addons/`.
- Sandbox allowlist and runtime hash test.
- One new sandbox e2e test and one gated real-asset test.
- Plugin patch version `0.2.1`; no manifest permission or consent change.
