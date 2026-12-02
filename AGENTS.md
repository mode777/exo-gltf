# AGENTS.md

## What this repository is

`exo-gltf` is a plugin for the Exo editor. Its purpose is to make glTF
(`*.gltf`) and binary glTF (`*.glb`) files first-class citizens in the Exo
shell.

## Goals for the first iteration

- **Open** glb/gltf files from an Exo workspace.
- **Preview** the contents of the asset.
- **Explore** the structure of the asset — scenes, nodes, meshes, materials
  and the other concepts glTF files are built from — so users can orient
  themselves inside the file.
- **Perform small tweaks**, such as resolving missing external references
  (e.g. buffers or textures that the file points to but cannot find where it
  expects them).

## Out of scope (for now)

More powerful editing features, such as UV editing. They are a possible
direction once the first iteration above is solid, but they are explicitly
not part of the initial scope. Do not build towards them yet.

## Skill: create-exo-plugin

This repository vendors the `create-exo-plugin` skill at
[`.agents/skills/create-exo-plugin/SKILL.md`](.agents/skills/create-exo-plugin/SKILL.md),
copied verbatim from
[mode777/exo-editor](https://github.com/mode777/exo-editor/blob/main/.agents/skills/create-exo-plugin/SKILL.md).

Use this skill whenever the plugin is scaffolded, built, tested or deployed:
it encodes the Exo plugin contracts and workflow. Keep the vendored copy
unmodified so it can be diffed and refreshed against upstream.

## Status

The first iteration's technical decisions are settled and recorded in
[`docs/decisions.md`](docs/decisions.md) — treat that register as
authoritative for stack, architecture, layout, tooling and hosting. The
milestone plan lives in [`docs/roadmap.md`](docs/roadmap.md); work is
managed as OpenSpec changes under `openspec/changes/`. M1–M4 are archived
and delivered. M4 (`2026-11-30-m4-tenon-generator`) adds
`TENON_generator` round-trip, the full-height parameter panel and a
sandboxed, hash-verified preview rebuild. D-15 to D-19 record the staged
scope, the raw-payload extension, the isolated three.js `0.180.0` runtime,
the panel UX and the preview-only boundary. Apply/save is the follow-up
change below.

M5 (`m5-ao-bake`, active 2026-12-01) adds ambient-occlusion baking with
`lightmap-studio`, fixed `TEXCOORD_1` output, xref-safe write-back and
self-contained saves. D-20 to D-27 record the engine, extraction/write-back,
UV-set policy, PNG format, save rule, revision lifecycle and UI; D-30 upgrades
the engine to `0.3.0` and replaces the fixed atlas with a **Texels/unit**
density control (default 16). The original scope was deployed as plugin
`0.3.0`; the density follow-up is deployed as plugin `0.6.0` in workflow
46854350058. Only the archive remains.

Post-M5 (`uv-atlas-view`) adds an editor `3D | UV` switch backed by a canvas
2D UV/texture view, colored chart boundaries, zoom/pan and atlas statistics,
plus an AO **View atlas** action and a user-controlled chart-padding setting
(D-31 to D-33). It is preview-only: no manifest, permission, document or save
change. Released as plugin `0.7.1` in workflow 46866699872 (0.7.0 added the
view; 0.7.1 added 0/1 texel padding); only the archive remains.

Post-M5 (`preview-ground-and-shadows`) adds a theme-aware ground plane and a
shadow-casting directional key light with asset-scaled shadow bounds (D-28).
It is preview-only, implemented, visually verified and deployed as plugin
`0.4.0`; only the archive remains.

Post-M5 (`exo-side-panel`) moves the Structure, Inspector, Reference repairs,
Ambient occlusion and TENON generator UI out of the editor iframe into a
shell-owned `secondary` Exo panel bound with `companionPanels` (D-29). The
editor remains the only document/save owner; the panel follows the active
editor over serialisable local-event snapshots and targeted intents. The
vendored SDK is refreshed unmodified to `1.11.0`, the engine floor is
`>=0.11.0`, and permissions/consent are unchanged. Unit/build and the full
e2e suite pass; deployed as plugin `0.5.0` in workflow 46749827903. Only
the archive remains.

M6 (`m6-tenon-apply`, active 2026-12-02) moves a current generator preview
into the open document. **Apply to document** clones the parsed document,
copies the generated scene root under the TENON wrapper, replaces only the
baked children, writes `parameters.values`, preserves unknown payload fields
and marks the tab dirty without saving. The applied mesh is then available to
the AO bake, Save and Save As; `.gltf` saves embed generated resources. D-34
to D-36 record the atomic apply, the current-preview rule and the generic
document revision. The plugin version is `0.8.1`; deployed in workflow
46883670044 after unit/build, local e2e and deployed-shell e2e passed (0.8.0
shipped the initial apply; 0.8.1 keeps source approval across the apply).
Only the archive remains.

Post-M6 (`ao-ground-plane`, active 2026-12-02) adds an off-by-default AO
**Ground plane** option. The bake derives a world-space quad from the plan
bounds and passes it as `lightmap-studio@0.4.0` `BakeInput.occluders`; the quad
never enters the document, atlas, counts or save. D-37 records the decision,
the result summary marks grounded bakes, and the headless smoke compares
grounded and plain means. Released as plugin `0.9.0` in workflow 46901489682
after unit/build, local e2e and deployed-shell e2e passed. Only the archive
remains.

For anything the register does not already cover, the rule stands: do not
treat any technology, library, architecture, layout, tooling or hosting
choice as decided unless it has been agreed with the user and recorded in
this repository first.
