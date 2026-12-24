# SteelIQ v42 — Universal SketchUp-Style Snapping

## Objective

v42 makes the element-aware snap resolver available across the Building Modeler instead of limiting physical-boundary snapping to the Place Guide command. The Guides command is also placed alongside the structural creation commands in Create & Edit.

## Create & Edit command placement

The **Guides** command appears immediately after **Footing** in the **COMMAND** group, alongside Select, Column, Beam, Slab, Wall and Footing. Its icon, border and active state use a muted bronze tint so it is identifiable without competing with the structural tools. The command retains the `T` shortcut and the existing persistent construction-guide workflow.

The separate inference display toggle remains available. Existing guide count and Clear Guides controls are retained.

## Universal snapping

The shared `App.BuildingSnap` candidate builder is now used by:

- 3D structural placement through the Building Viewport.
- Both picks of the persistent Place Guide tool.
- 2D Building Plan placement using the current active floor elevation.

### Physical geometry targets

The candidate set includes available physical footprint geometry for columns, beams, slabs, walls, footings and staircases:

- Endpoints and shared joints.
- Footprint corners and centres.
- Edge midpoints and nearest points projected onto physical edges.
- Intersections across centre-line and physical-boundary segments, including supported T-junctions.
- Face targets when the pointer is over a supported physical footprint.

The snap resolver evaluates projected screen-space distance so perspective and zoom do not rely solely on raw model-space distance. Physical nodes and boundaries take priority over inference lines and construction grids. Grid fallback remains available when enabled.

### Snap settings

The Create & Edit panel includes an **Advanced snap modes** disclosure with independent controls for endpoints, joints, intersections, corners, midpoints, centres, edges, faces, perpendicular, parallel, extensions and axis alignment. The screen-space snap tolerance can be adjusted from 6 to 30 CSS pixels; the default is 15 pixels.

The same configured modes and tolerance are passed to 3D and 2D placement. Changes refresh the active model view without modifying model geometry.

## Technical changes

- `modules/building/snapping.js`
  - Extends the shared prepared snap context with physical element footprints.
  - Adds footprint edge, corner, midpoint, on-edge, face, intersection and shared-joint candidates.
  - Exposes `buildUniversalCandidates` as the shared candidate-builder entry point.
  - Adds per-kind mode filtering to `resolveBest`.
  - Keeps physical geometry above grid fallback in the snap hierarchy.
- `workspaces/building/buildingViewport.js`
  - Uses the universal candidate builder for structural placement and guide picks.
  - Applies the configured snap modes and screen-space tolerance.
- `workspaces/building/buildingPlan2D.js`
  - Uses the same candidate builder and resolver for plan placement, with the active floor elevation.
- `workspaces/building/buildingWorkspace.js`
  - Stores snap-mode configuration and tolerance, binds the controls, and passes settings to 2D/3D workspaces.
- `index.html` and `css/building.css`
  - Place Guides after Footing in the Create & Edit command group.
  - Apply a subtle bronze treatment and provide snap-mode/tolerance controls.
- `tests/construction-guide-tests.js`, `tests/building-plan2d-tests.js`
  - Cover command placement, physical geometry candidates, snap-mode filtering and shared 2D resolution.

## Verification

Run from this folder:

```bash
node tests/all.js
```

Build verification:

- 35/35 automated test suites passed.
- 149 JavaScript files passed `node --check`.
- ZIP integrity checked after packaging.
- Live browser/WebGL pointer interaction was not run in this environment; visual snapping behaviour should still be checked in a browser with a multi-storey model containing beams, columns, slabs, walls, footings and stairs.

## Compatibility

v42 is a full copy of the v41 application with universal snapping and command-layout changes. It retains the existing guide metadata and structural model storage. v41 is retained unchanged.
