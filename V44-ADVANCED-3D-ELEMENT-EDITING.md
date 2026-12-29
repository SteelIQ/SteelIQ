# SteelIQ v44 — Advanced 3D Element Insertion & Modification

## New editing workflow

- Select a physical element in the 3D Building Modeler.
- Choose **Move** in Create & Edit or press **M**.
- Pick a base point, then a destination point. Both picks use the universal object-snap system.
- A translucent cyan preview shows the complete move before commit.
- With **Move connected group** enabled, all physical elements joined through shared analytical nodes move by the same XY vector. Disable it to move only the selected element.
- Existing element IDs, design links, profile data, openings, wall reference-face geometry and storey elevations are preserved. Former grid references are cleared because the moved geometry is no longer guaranteed to lie on those grids.
- Structural edits use the standard model update pipeline: revision increments, the structural registry rebuilds, and the analytical model is marked stale for regeneration.

## Scope and limitations

- Move currently translates in the global XY plan. It does not change storey elevations or perform a vertical lift.
- Connected grouping is based on shared nodes in a freshly generated analytical projection plus explicitly stored manual element connections. It does not assume that two members are connected merely because their faces touch.
- When the model cannot produce a valid analytical projection, the safe fallback is to move only the selected element.
- Existing geometry property inspectors remain the dimension/profile editing workflow.
- This build does not claim live browser/WebGL validation; the automated suite covers the model geometry algorithms and existing regression checks.
