# Verification

## Scope

`ao-ground-plane` adds an off-by-default bake-only ground plane to the AO
pipeline. The quad is derived from the plan's world-space bounds and passed as
`lightmap-studio@0.4.0` `BakeInput.occluders`; it must not enter the document,
atlas, counts or saved output.

## API baseline

- `npm ls lightmap-studio --workspace plugin` → `lightmap-studio@0.4.0`.
- Published types include `OccluderMeshInput` and `BakeInput.occluders`.
- The 0.4.0 README confirms occluders are never unwrapped, stay out of
  `litObjects`/`emissiveObjects`/`objectCount`/`triangleCount`, and are drawn as
  opaque black depth geometry with culling disabled. No mismatch found.

## Unit and build

- `npm test --workspace plugin` → 37 files, 266 tests passed.
- `npm run build --workspace plugin` → typecheck and Vite production build
  passed.

## Headless smoke

Built with:

```sh
cd plugin
AO_SMOKE_OUT=/tmp/opencode/ao-smoke-dist npx vite build --config vite.ao-smoke.config.ts
```

Served over loopback and run with `chrome-headless-shell` 131 plus ANGLE
SwiftShader on the verification server. The page builds a floating vertical
wall, bakes it once plain and once with `plan.groundOccluder`, then applies and
saves the grounded bake.

Result:

```json
{
  "ok": true,
  "atlas": "120x68",
  "texelsPerUnit": 16,
  "triangles": 4,
  "dropped": 0,
  "charts": 2,
  "uvSet": 1,
  "glbBytes": 12280,
  "gltfBytes": 17507,
  "images": 2,
  "ground": {
    "meanWithout": 1,
    "meanWith": 0.5091579184166075,
    "meanDrop": 0.4908420815833925,
    "sameAtlas": true,
    "sameLitObjects": true,
    "savedNodes": 1,
    "savedMeshes": 1
  }
}
```

The grounded bake is darker, the atlas metadata and lit-object/triangle counts
are identical, and the saved GLB contains no ground node, mesh or name.

## End-to-end

Against the deployed Exo shell at `https://mode777.github.io/exo-editor/`, with
the local production build served through Playwright request interception:

- Targeted: `npx playwright test tests/preview.spec.ts -g "AO bake with the ground plane"`
  → 1 passed (20.2 s).
- Full suite: `npx playwright test --reporter=list` → 19 passed, 3 skipped
  (real Polyfork/stacker fixtures), 3.9 min.

The AO test enables Ground plane, asserts the result marker, opens the atlas,
saves with `Ctrl+S`, and verifies the saved file still has 2 nodes / 1 mesh and
no `AO ground plane` entry.

## Deployment

Published as plugin `0.9.0` in workflow
[46901489682](https://github.com/mode777/exo-gltf/actions/runs/46901489682).
All four jobs passed: `build`, `e2e-local`, `deploy` and `e2e-deployed`. The
deployed manifest at
`https://mode777.github.io/exo-gltf/exo-manifest.json` reports `0.9.0`, and
the deployed-shell e2e exercised the ground-plane bake and save checks.
