# SteelIQ v41 — Element-Aware Construction Guide Snapping

## Objective

v41 upgrades the persistent Place Guide command so both guide picks snap to nearby structural geometry. A user no longer has to land the cursor on an exact pixel/coordinate to select a member edge or define an offset.

## What now snaps

The Place Guide command uses the shared screen-space snap resolver and a guide-specific candidate set built from physical structural footprints.

- **Endpoints:** beam and boundary endpoints.
- **Corners:** column, slab, wall, footing, staircase and other supported footprint corners.
- **Midpoints:** the midpoint of physical boundary edges.
- **On edge:** the nearest projected point on a physical boundary edge.
- **Intersections:** crossings between physical member edges.
- **Joints:** coincident nodes shared by more than one structural element, such as a beam meeting a column.
- **Centres and faces:** supported member centre/face targets where the pointer is inside the physical footprint.
- **Grid fallback:** available when grid snapping is enabled, but physical geometry retains priority.

## Interaction

1. Activate **Place Guide** (`T`).
2. Hover over a structural element. A nearby eligible snap target is resolved in screen space.
3. Click to pick the edge. If an object snap is active, the preview displays its snap type and marker. The clicked face still controls which physical edge supplies the guide direction; the snapped point is projected onto that same edge so a beam endpoint snap does not arbitrarily rotate the guide onto the beam end-cap.
4. Move the cursor to define the perpendicular guide offset. The second pick uses the same object snap resolver, including endpoints, corners, midpoints, intersections, joints and physical edges.
5. Click to place. The guide stores the resolved snap point and signed offset in millimetres.

The viewport displays a zoom-aware coloured snap ring, centre marker and label such as `ENDPOINT SNAP`, `JOINT SNAP`, `INTERSECTION SNAP` or `ON EDGE SNAP`. The coordinate readout reports the active snap type, or `FREE EDGE PICK` / `FREE OFFSET` when no target is within the snap tolerance.

## Technical changes

- `modules/building/snapping.js`
  - Adds `buildGuideCandidates()` without changing the normal structural-placement candidate builder.
  - Derives physical-boundary candidates from `BuildingPlacement.guidePlanFootprint()`.
  - Adds physical-boundary edge points, corners, midpoints, on-edge projections, cross-element intersections and explicit multi-element joints.
  - Handles elevation visibility ranges for columns, beams, walls, slabs, footings and stairs.
  - Adds `Joint` to the highest geometric snap priority.
- `modules/building/placementCommands.js`
  - `createGuideReference()` accepts a resolved snap and projects its point onto the already-selected physical edge.
  - `placeGuideFromReference()` accepts the second pick's resolved snap point and stores snap metadata.
- `workspaces/building/buildingViewport.js`
  - Resolves both guide picks using the shared screen-space resolver at a 17 CSS-pixel tolerance.
  - Adds zoom-aware, labelled snap rings and markers for both guide-pick phases.
- `workspaces/building/buildingWorkspace.js`
  - Shows the snap kind in the coordinate readout.
- `tests/construction-guide-tests.js`
  - Adds coverage for endpoint, boundary, joint, midpoint, slab, wall, footing, column and rotated stair guide snaps.

## Verification

Run from this folder:

```bash
node tests/all.js
```

Build verification:

- 35/35 automated test suites passed.
- 35 dedicated construction-guide assertions passed.
- 149 JavaScript files passed `node --check`.
- ZIP integrity passed after packaging.
- Live browser/WebGL interaction was not run in this environment; visual pointer behavior should still be verified in the browser with a model containing beams, columns, slabs, walls, footings and stairs.

## Compatibility

v41 is a full copy of the v40 application with targeted guide-snapping changes. Existing guide metadata and normal structural-placement snapping remain compatible. v40 is retained unchanged.
