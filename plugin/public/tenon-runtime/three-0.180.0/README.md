# Vendored three.js 0.180.0 runtime

This directory is served unchanged to the TENON generator sandbox. The sandbox
must run the runtime version declared by a generator (`three` 0.180.0) rather
than the editor's own three.js build.

| File | Source | SHA-256 |
| --- | --- | --- |
| `three.module.min.js` | <https://unpkg.com/three@0.180.0/build/three.module.min.js> | `e2b5ee6bccd38fd6d8a2428546b83c5f2426d84b152ef82be8055556e3b40eb6` |
| `three.core.min.js` | <https://unpkg.com/three@0.180.0/build/three.core.min.js> | `61ba0df005b05991361d040d8ff670e1aadfd0ce7aeebd1fdb0725957a8957de` |
| `addons/exporters/GLTFExporter.js` | <https://unpkg.com/three@0.180.0/examples/jsm/exporters/GLTFExporter.js> | `e7c29444454eb321b39e4c8b3062944f4fd5299a0e7483e9cb8c0594cdec829f` |
| `addons/utils/BufferGeometryUtils.js` | <https://unpkg.com/three@0.180.0/examples/jsm/utils/BufferGeometryUtils.js> | `fda7e946b8e0b5ab39b779206589e7a1079a22eb24efb89d7223e03fdfb1f751` |
| `addons/geometries/ConvexGeometry.js` | <https://unpkg.com/three@0.180.0/examples/jsm/geometries/ConvexGeometry.js> | `f52f4c5f0cc42eaef25d7330e912693ae1d7a9b0df0a599cd35f5854e9ecb34e` |
| `addons/math/ConvexHull.js` | <https://unpkg.com/three@0.180.0/examples/jsm/math/ConvexHull.js> | `d5e2e44cf567ba9df37f21c7d2c47336d20f5984ccbe50d063ad50407b32d967` |

`three.module.min.js` imports `three.core.min.js`, so both build files are
required. `REVISION` resolves to `180` (verified by importing the module in
Node). The addons cover the v1 reference generators and the common
`BufferGeometryUtils`/`ConvexGeometry` geometry helpers. A generator that
needs another addon fails closed with a named unsupported-import error
instead of fetching a URL.

`LICENSE` is three.js's MIT licence, fetched from the same version.

## Refresh

When the supported runtime changes, download the files from the pinned
`three@<version>` URLs, update the table above, and update
`TENON_RUNTIME`/`TENON_RUNTIME_REVISION` in `plugin/src/tenon.ts`. Run the
plugin tests; `tenon-runtime.test.ts` checks the hashes and revision.
