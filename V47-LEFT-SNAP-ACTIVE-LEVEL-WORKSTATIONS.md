# SteelIQ v47 — Shared Left Snap Interface & Active-Level Sub-workstations

## Purpose

v47 refines the Building Modeler workspace layout in response to the requested 2D/3D control arrangement. It does not replace the shared physical model or create a second storey system.

## Shared Snap & Align interface in the left toolbox

- The existing Snap & Align control group is moved as a single DOM subtree into `#building-snap-panel-slot` in the left Engineering Toolbox.
- The same controls remain available in both the 3D Model and 2D Plan tabs, and are hidden on unrelated Building Modeler tabs.
- Grid snap, Object snap, inference enablement, individual inference modes and screen-pixel tolerance remain authoritative settings in `BuildingWorkspace`.
- 2D Plan rendering now consumes `snapGrid` and `snapNodes` from that shared state. Changing the left-side toggles while 2D Plan is active immediately redraws the plan with those settings.
- The `G` inference shortcut also refreshes 2D Plan when it is active.
- The duplicate Grid snap and Object snap checkboxes were removed from 2D Display & Layers to avoid two conflicting interfaces. CAD grid, structural grids, independent X/Y axes, labels, slabs and footings/piles remain in 2D Display & Layers.

## Persistent Active Level selectors

- The 3D selector is hosted in `#building-model-level-slot`.
- The 2D selector is hosted in `#building-plan-level-slot`.
- Both selectors are moved outside the individual Create & Edit / View & Display and Draw & Select / Layers & Display / View & Export sub-workstation panels.
- Both are labelled **ACTIVE LEVEL** and display the same sorted storey list with elevation in millimetres.
- A single `activeWorkplaneId` remains the source of truth. Changing either selector updates the other selector, the 3D workplane and the 2D plan level.

## Right Properties inspector

The right panel continues to host contextual command settings such as structural profile, Move scope, construction-guide editing, 3D display and 2D layer visibility. Snap configuration and active-level selection are deliberately kept out of the right inspector.

## Verification

Run `node tests/all.js` from this version folder.

- 39/39 regression suites passed.
- 153 JavaScript files passed `node --check`.
- `index.html` contains 422 IDs with no duplicates.
- No live browser/WebGL session was completed in this build environment; rendering and pointer interaction should still be exercised in the user's browser.
