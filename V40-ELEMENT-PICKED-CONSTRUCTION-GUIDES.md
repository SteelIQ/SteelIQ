# SteelIQ v40 — Element-Picked Construction Guides

## What changed

v40 adds a persistent, SketchUp-style guide-placement command to the Building Modeler. It is available in the model workspace toolbar across both **Create & Edit** and **View & Display** workstations.

The earlier v39 **Inference Guides** switch remains a separate feature. It controls transient snap/alignment overlays while drawing. v40 **Place Guide** creates a persistent construction line in the project model.

## How to place a guide

1. Open **Building Modeler** and go to the **3D Model** workspace.
2. Click **Place Guide** in the Construction Guide tools row, or press **T**.
3. Move over an existing physical element and click its edge or face. The viewport highlights the nearest plan edge of the picked member.
4. Move the cursor perpendicular to that edge. A dashed guide preview and signed offset in millimetres follow the cursor.
5. Click again to place the guide. It remains visible when switching placement tools and is saved with the project.
6. Pick another element edge to place another guide. Press **Esc** to leave the command.

The tool can derive plan edges from columns, beams, slabs, walls, footings and stair footprints. Beam/wall picks use the physical plan boundary; slabs use their stored polygon; columns and footings use their rotated section/footprint outlines.

## Guide management

- The count beside **Place Guide** reports the saved guide count.
- **Clear guides** removes all saved construction guides.
- Construction guide metadata is stored as `buildingModel.constructionGuides`.
- Each guide stores its source element ID/name/type, picked edge, direction, origin, elevation, signed offset (mm), and creation timestamp.
- Guide-only edits use the `metadataOnly` state-update path. They do not increment the physical geometry revision or invalidate a previously generated analytical model.
- Existing projects without a `constructionGuides` array normalize to an empty guide list.

## Interaction details

- First click: ray-pick a visible model element and resolve the closest plan boundary edge to the hit point.
- Second click: intersect the pointer ray with the horizontal plane at the picked elevation and compute signed perpendicular offset from the selected edge.
- The resulting guide is parallel to the selected edge and rendered as a dashed 3D construction line with a zoom-aware label.
- Guide lines are displayed in the viewport independently of the transient placement preview group.
- `G` remains the v39 toggle for transient SketchUp inference overlays. `T` activates the persistent Place Guide command.

## Files changed in v40

- `modules/building/placementCommands.js` — guide reference, edge resolution, offset computation and persistent-guide data creation.
- `modules/building/buildingModel.js` — normalized `constructionGuides` model collection.
- `core/state.js` — `metadataOnly` update mode for non-geometric guide metadata.
- `workspaces/building/buildingViewport.js` — element ray-picking, picked-edge preview, offset preview and persistent dashed guide rendering.
- `workspaces/building/buildingWorkspace.js` — Place Guide command lifecycle, pick/commit callbacks, keyboard shortcut and Clear Guides action.
- `index.html`, `css/building.css` — toolbar controls and instructions.
- `tests/construction-guide-tests.js` — geometry, persistence, schema and UI integration tests.

## Verification

Run from this folder:

```bash
node tests/all.js
```

The v40 build was checked with all 35 automated test suites passing and all 149 JavaScript files passing `node --check` syntax validation. The actual browser/WebGL interaction was not run in a live browser session for this package build.
