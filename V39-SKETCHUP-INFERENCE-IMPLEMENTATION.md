# SteelIQ v39 — SketchUp-style inference guides

## Versioning

- Source baseline: the user-provided SteelIQ v38 ZIP.
- Build: v39, kept as a complete standalone application folder.
- v38 source archive remains unchanged.

## Create & Edit command

The Create & Edit workstation now includes **Inference guides** (default ON) and a `G` keyboard shortcut. The control has an accessible pressed state and an ON/OFF indicator. It toggles only drafting inferences; it does not alter stored model geometry or structural calculation results.

## Inference behaviour

- **Red X alignment** — constrains the live point to the X direction from the most recently accepted point.
- **Green Y alignment** — constrains the live point to the Y direction from the most recently accepted point.
- **Cyan perpendicular** — projects the most recently accepted point orthogonally onto an existing structural edge.
- **Amber edge extension** — extends a real beam/wall/slab/column-footprint segment beyond an endpoint and creates a snap target on that extension.
- **Purple parallel** — projects the live cursor onto a line through the latest accepted point, parallel to the last accepted segment.

Each active inference returns both a world-coordinate candidate and guide metadata. The viewport renders guide metadata as dashed 3D lines with zoom-aware labels and millimetre offsets. Labels and line lengths are recalculated from the active pointer and current view; no drafting guides are persisted in the physical model.

## Snap hierarchy and compatibility

- Physical endpoints, intersections, corners, midpoints, centres and column-face hits continue to outrank construction-grid fallback.
- The existing screen-space tolerance remains 15 px in the 3D viewport.
- Grid X/Y and exact grid intersections remain available.
- Axis/parallel inference remains available when Object Snap is disabled; object-dependent perpendicular and endpoint-extension candidates follow the Object Snap toggle.
- Turning inference guides off suppresses the new construction candidates while retaining ordinary physical and grid snaps.
- Placement commands, point count, create/commit payloads, element IDs, physical geometry, QA, bulk slab analysis and calculation modules are not rewritten by the guide renderer.

## Verification

Run from the application root:

```bash
node tests/all.js
```

The v39 regression suite adds direct checks for guide metadata, extension and parallel projections, Object Snap independence, drafting-command registration, keyboard toggle wiring and dashed viewport rendering.

## Scope note

The included automated tests validate pure geometry, command registration, workspace UI wiring and viewport integration code. A live browser/WebGL interactive session was not run as part of this package build.
