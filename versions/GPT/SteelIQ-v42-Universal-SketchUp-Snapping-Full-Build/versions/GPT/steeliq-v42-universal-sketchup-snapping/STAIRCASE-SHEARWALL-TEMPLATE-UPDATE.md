# SteelIQ — Staircase, Shear-Wall Placement and Template Update

## Scope

This update addresses the staircase appearance/geometry, shear-wall placement accuracy, and project starter templates in the connected-workspace build.

## Staircase updates

- 3D flight concrete is generated from the inclined/stepped flight-body profile only.
- Bottom, intermediate and top landings are separate solids, avoiding duplicate concrete at flight/landing junctions.
- Stair concrete quantity and formwork calculations account for the flight body and discrete landing polygons separately.
- Physical Building Modeler stairs use the same flight/landing geometry source as the Staircase module.
- Default 3D concrete opacity is increased from 35% to 52% to make the concrete shape easier to read while keeping reinforcement visible.

## Shear-wall placement

Manual shear-wall placement uses three points:

1. **P1** — start of the wall reference face.
2. **P2** — end of the wall reference face.
3. **P3** — indicates the side on which the wall thickness is placed.

The physical wall centreline is offset from the reference face by half the selected thickness. The original reference face and thickness-side normal are retained so that a linked schedule thickness change can rebuild the physical position consistently.

Before placement, the complete wall footprint is checked against:

- the building grid envelope;
- the selected base/top storey range;
- columns over the shared vertical interval;
- beams crossing the wall between storeys;
- other physical wall panels.

Invalid preview geometry is shown in red and the final placement is rejected with a reason. The preview is not a substitute for engineering coordination or a full 3D clash engine.

## Starter templates

The template catalogue now contains exactly three connected structural projects; the previous starter template IDs are removed:

| Template | Physical elements | Structural families |
|---|---:|---|
| Residential Apartment · G+5 | 449 | Columns, beams, footings, slabs, RCC walls and staircases |
| Commercial Office · G+10 | 721 | Columns, beams, footings, slabs, RCC walls and staircases |
| Institutional Campus · G+4 | 381 | Columns, beams, footings, slabs, RCC walls and staircases |

All three include linked schedules, physical structural elements, foundations, core/shear-wall layouts, and staircase shaft openings in slab geometry. Schedule quantities are checked against physical model instances.

## Verification

- Automated regression: **31/31 suites passed**.
- Full JavaScript parse check: passed for all project `.js` files.
- HTML IDs: **392 unique, no duplicates**.
- Local HTML asset references: **121 checked, 0 unresolved**.
- Template lifecycle tests check physical counts, live design links, grid references, material references, foundation-column continuity, wall envelope/collision rules, stairwell openings, and stair plan-envelope fit.
- Placement tests check the three-point wall prompts, thickness-side selection, out-of-envelope rejection, and column/beam overlap rejection.

## Known verification limitation

A Chromium visual run could not be completed in this execution environment because browser navigation to the local application was blocked by the environment. Automated tests and static/source validation passed, but live visual QA of the rendered stair and wall previews remains outstanding.

## Engineering qualification

Template actions and design inputs are illustrative starting data. The wall placement collision check is a geometric placement guard, not a full clash-detection/coordination engine. Staircase and wall drawings/calculations must be reviewed by the responsible engineer before construction use. Slab load transfer around openings remains conditional on an analysis result that explicitly accounts for openings.
