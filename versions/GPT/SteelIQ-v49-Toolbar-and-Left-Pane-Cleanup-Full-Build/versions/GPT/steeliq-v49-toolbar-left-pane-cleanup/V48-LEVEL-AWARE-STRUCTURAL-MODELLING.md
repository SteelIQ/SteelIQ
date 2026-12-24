# SteelIQ v48 — Level-Aware Structural Modelling

## UI layout

The Building Modeler left Engineering Toolbox now follows the requested order in both workspaces:

1. **Active Level** selector.
2. **Command** controls for the selected modelling workstation.
3. **Snap & Align** controls.

Snap & Align is a normal scroll-flow panel, not a sticky/fixed top region. The same event-bound control group is moved between the 3D Create & Edit and 2D Draw & Select slots, so there is one authoritative set of snap settings. The redundant “Universal SketchUp inference” explanatory copy and the old guide snap explanatory note have been removed from the interface. The Guides command and its right-side properties remain available. The right Properties inspector continues to host contextual command and element settings.

## Level model

- Storeys now carry a positive `floorToFloorHeight` value in millimetres. Existing models are normalized and sorted by elevation; intermediate heights are derived from adjacent level elevations.
- Add Storey creates a new storey above the current highest level using its floor-to-floor height and selects it as the active level.
- Edit Storey validates its name, short label, elevation and floor-to-floor height. Changing a storey's elevation moves that level and all higher levels; changing its floor-to-floor height shifts higher levels while preserving their relative spacing.
- Beams and slabs attached by storey reference, including legacy geometry matched by its old Z datum, follow the edited level. Vertical columns, walls and staircases retain base/top storey references and derive their vertical extent from those levels.
- Deleting the last storey is blocked. Deleting any storey that is referenced by or occupied by a structural element is also blocked until those references/elements are resolved.

## Active level in 2D and 3D

- 2D Plan and 3D Model selectors use the same `activeWorkplaneId`; changing either selector updates the other workspace.
- Placement resolves its working elevation from the selected level and writes level references onto created columns, beams, slabs, walls and footings. Columns and walls use base/top storey references; beams use `levelStoreyId`; slabs and footings use `storeyId`.
- Object snapping is resolved on the active workplane. Horizontal member endpoints on other elevations are not eligible, while the top/bottom footprints of vertically continuous columns remain available at a shared storey datum.
- 2D Plan filters physical geometry to the active level. The 3D View & Display control offers All levels, Active + adjacent, and Active level only.
- Column and wall element properties expose editable Base level and Top level fields; staircase properties expose the corresponding base/top levels.

## Level-wise quantities

The Storeys / Levels manager shows counts by element type, floor elevation, floor-to-floor height, plan area and volume for each level, plus project totals. Multi-storey column and wall volumes are allocated by their actual vertical segment on each floor, rather than repeating the full member volume on every occupied level. Retaining-wall base volume is allocated once at the base level. A staircase is scheduled once at its base level. This keeps summed per-level volume aligned with unique physical-element volume.

## Analysis and integrity

Editing a level marks a current analytical model stale. Level deletion is guarded against dangling physical references and legacy members located at that level's elevation. The physical model remains the geometry source of truth; level IDs are references used for placement, visibility, quantities and analysis.

## Verification

Run `node tests/all.js` from this version folder. The v48 validation record is in `V48-TEST-RESULTS.txt`.
