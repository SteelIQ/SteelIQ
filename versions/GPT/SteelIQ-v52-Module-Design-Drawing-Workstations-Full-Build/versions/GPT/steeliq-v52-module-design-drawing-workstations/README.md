# SteelIQ v52 — Module Design / Drawing Workstations

v52 adds a horizontal **Design / Drawing** switch below the schedule title in the left panel of Column, Staircase, Beam, Footing, Slab and RCC Wall. Design retains the existing schedule/search/add experience. Drawing collects each module's existing placement or drawing controls into a compact Engineering Toolbox-style command panel. Column placement controls and Staircase drawing-view controls are moved as their original DOM nodes; Beam, Footing, Slab and RCC Wall expose their CAD view selection, zoom/grid/axis and export controls there. Each module remembers its selected left-panel view independently. The Building Modeler command Properties markup remains isolated to `#panel-right` and hidden outside Building mode. See `V52-MODULE-DESIGN-DRAWING-WORKSTATIONS.md` and `V52-TEST-RESULTS.txt`.

---

# SteelIQ v51 — Column & Staircase Properties Stabilization

v51 fixes stale Column property data and linked Staircase instance property routing. The Column inspector now refreshes after external updates and undo/redo without replacing a field while it is focused. The Staircase inspector exposes linked physical-instance context and Show in 3D / Unlink actions. Schedule-level identity fields (type, quantity, story, status) now update the schedule definition; per-instance usage and design-code overrides are restored when an instance is reselected. Property controls are shrink-safe and long design readout tables scroll inside the panel. See `V51-COLUMN-STAIR-PROPERTIES-FIX.md` and `V51-TEST-RESULTS.txt`.

# SteelIQ v50 — Schedule List UI & Staircase Accordion

v50 fixes the 2D Plan Structural Type / Section control so it stays in the left Draw toolbox and no longer takes over the right Properties inspector. During 2D Draw, the right panel remains dedicated to element Properties. Staircase schedules now have a proper expand/collapse accordion for linked physical staircase instances. Column, Beam, Slab, Footing, RCC Wall and Staircase schedule rows use a shared collision-proof grid: names, quantities and actions have separate columns; action buttons have fixed dimensions; selection is shown by a slim left accent border only; and all schedule swatches use the compact square used by Column. See `V50-SCHEDULE-LIST-UI-ACCORDION.md` and `V50-TEST-RESULTS.txt`.

# SteelIQ v49 — Toolbar & Left Schedule Pane Cleanup

# SteelIQ v48 — Level-Aware Structural Modelling & Refined Toolbox

v48 extends the shared 2D/3D Active Level workflow into the structural model. Storeys carry floor-to-floor heights; placement and snapping use the selected level; 2D Plan and 3D Model share one active level; 3D display can show all, adjacent-context, or active-level geometry; and the Storeys / Levels manager reports floor-wise element counts, area and volume. Column and wall volumes are split by storey segment to avoid double-counting multi-storey members, while stair quantity is assigned once at its base level.

The left Engineering Toolbox order is **Active Level → Command → Snap & Align** in both 2D and 3D. Snap & Align is non-sticky and remains in normal panel scroll flow. The redundant universal-inference explanatory text has been removed. The right Properties inspector remains contextual. See `V48-LEVEL-AWARE-STRUCTURAL-MODELLING.md` and `V48-TEST-RESULTS.txt`.

# SteelIQ v47 — Shared Left Snap Interface & Active-Level Sub-workstations

v47 moves the complete Snap & Align interface into a shared section of the left Engineering Toolbox, available in both 3D Model and 2D Plan. Grid snap, object snap, inference guides, snap modes and screen tolerance now control the same underlying settings in both workspaces. The 3D and 2D sub-workstations each expose a persistent **Active Level** selector above their individual sub-workstation panels; both selectors share one active storey ID and stay synchronized. The right Properties inspector remains focused on command-specific properties, element properties and display settings. See `V47-LEFT-SNAP-ACTIVE-LEVEL-WORKSTATIONS.md` and `V47-TEST-RESULTS.txt`.

# SteelIQ v46 — Contextual Command Properties & 2D Display Inspector

v46 moved active modelling-command settings into the right-side Properties inspector. v47 refines that layout by returning the shared Snap & Align interface and active-level selectors to the left Engineering Toolbox. See `V46-COMMAND-PROPERTIES-INSPECTOR.md` and `V46-TEST-RESULTS.txt`.

# SteelIQ v45 — Selected Element Move Scope Fix

v45 corrects the v44 Move command default: moving a picked element now moves **only that element**. The optional **Move connected structure** control is unchecked by default and must be deliberately enabled to move the full connected analytical component. The move scope is centralized in `BuildingModel.getMoveElementIds(...)`; the viewport preview, command prompt and completion toast reflect the chosen scope. See `V45-SELECTED-ELEMENT-MOVE-FIX.md` and `V45-TEST-RESULTS.txt`.


# SteelIQ v44 — Advanced 3D Element Insertion & Modification

This version extends v42's universal geometry-aware snapping with persistent guide selection and editing. Select a guide in the 3D viewport, edit its signed millimetre offset, switch between fixed and source-element-following reference, lock/unlock it, create spaced parallel copies, or delete it. See `V43-ADVANCED-CONSTRUCTION-GUIDE-EDITING.md` for the workflow and `V43-TEST-RESULTS.txt` for verification.

---

# SteelIQ — Structural Engineering Workspace

No-backend, browser-local engineering workspace. Pure HTML/CSS/vanilla JS.
Open `index.html` directly in a browser — no build step or application server.
Project data is stored locally in the browser. Core modelling, drawing and
calculation workflows run client-side. The 3D viewport and PDF/Excel exports
load third-party libraries from CDNs, so those features need network access
unless the browser has already cached the libraries.

## Status: Phases 1–9 complete, plus Beam, Footing, Slab, Stair and Building Modeler workstations

Run every regression suite with `node tests/all.js` (each suite also runs alone, e.g. `node tests/slab-tests.js`).

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture & folder structure | ✅ Done |
| 2 | Modern UI & layout (toolbar, rail, resizable panels, dark/light) | ✅ Done |
| 3 | Project / column management (CRUD, undo/redo, autosave, JSON I/O) | ✅ Done |
| 4 | SVG cross-section visualization engine | ✅ Done |
| 5 | Reinforcement placement system (drag/drop, mirror, snap) | ✅ Done |
| 6 | Structural calculation engine (steel %, spacing, volumes, weights) | ✅ Done |
| 7 | Development length / lap / anchorage / full BBS | ✅ Done |
| 8 | PDF & Excel export | ✅ Done |
| 9 | Final polish, testing, optimization | ✅ Done |

## v42 — Universal SketchUp-style snapping

The Building Modeler now uses one element-aware, screen-space snap resolver
for 3D Create & Edit, persistent Place Guide picks, and 2D Plan placement.
Physical footprint corners, edges, endpoints, midpoints, intersections,
shared joints and supported faces take priority over inference lines and grid
fallback. The Create & Edit COMMAND group places **Guides** immediately after
**Footing**, with a muted bronze treatment and the `T` shortcut. Advanced snap
modes and snap tolerance are configurable in the Create & Edit panel. See
`V42-UNIVERSAL-SKETCHUP-SNAPPING.md` for details and regression scope.

Run `node tests/all.js` for the full regression suite.

## v39 — SketchUp-style inference guides

The Building Modeler's **Create & Edit** workstation now has a dedicated
**Inference guides** command (default ON; press `G` to toggle). It provides
red X-axis and green Y-axis alignment, cyan perpendicular, purple parallel,
and amber edge-extension inferences. Dashed 3D guide lines and millimetre
labels remain screen-readable while zooming. Physical structural snaps keep
priority over grid fallback, and the inference guide toggle does not change
stored geometry or calculation outputs. See
`V39-SKETCHUP-INFERENCE-IMPLEMENTATION.md` for behaviour and regression scope.

## Post-launch: real CAD grid + folder restructuring (this update)

Two improvements after all 9 phases:

1. **The Cross-Section workspace's background is now a real CAD grid**
   (`libs/cadViewport.js` + `libs/cadGrid.js`), replacing the old flat
   CSS `background-image` pattern — adaptive spacing, a draggable
   origin, live coordinate readout, and its own SVG/PNG export, synced
   to `canvas.js`'s existing pan/zoom rather than replacing it. See
   **CAD Viewport integration** below for exactly how that ownership
   split works and why the column always sits in the positive
   (top-right) quadrant relative to the grid's origin.
2. **The whole codebase moved from one flat `js/` folder into feature
   folders** — `libs/`, `core/`, `modules/column/`, `panel/`,
   `workspaces/<tab>/` (with `workspaces/cross-section/views/` for
   swappable view renderers), and `ui/`. See **Architecture** below for
   the full tree and the reasoning behind each folder.

No behavior changed for anything already built in Phases 1–9 — this
was a structural and visual-background pass, verified by rerunning the column and staircase test suites after
every step, with zero failures.

The in-app **Roadmap** button (top toolbar, circle-i icon) shows this same
list live. Run `node tests/run-all.js`, `node tests/stair-tests.js`, and
`node tests/building-state-tests.js` for the dependency-free regression suites.

## Shared Properties Inspector update (v26)

All right-side property inspectors now use one shared property-group selector
for Column, Staircase, Beam, Footing, Slab, RCC Wall and Building Modeler. The
selector replaces the static panel heading and drives the same workstation
switching used by the existing property-group buttons. In Building Modeler,
Element Properties, Geometry, Materials, Connections, and Identity &
Measurements are separate groups; switching groups hides inactive sections
in place so unsaved edits are not discarded. Physical elements now retain
explicit concrete and reinforcement material references, with a default steel
assignment backfilled for older saved projects.

Verify with `node tests/all.js`; the shared inspector has its own
`tests/shared-properties-panel-tests.js` regression suite.

## Engineering Toolbox UI refinement (v26)

The Building Modeler left toolbox has a precision UI pass aligned to SteelIQ's
CAD/blueprint design tokens. Creation, plan, snapping, camera, selection and
contextual actions now use real inline SVG line icons instead of text glyphs.
The selected-element/action area is pinned below the scrollable command area,
and the selection status reflects idle, selected and placement states. Focus
indicators, keyboard-visible states, narrow-panel layouts and dark/light token
compatibility are included. Functionality continues to use the existing
`data-*` command hooks; no model or calculation behavior was changed.

The Building Modeler UI checks additionally verify SVG command controls and
the footer layout. Run `node tests/all.js` for the full regression suite.

## What works right now

- Create unlimited columns, each with a name, quantity-in-building, shape
  type (square / rectangle / circular / polygon / L / T / custom),
  geometry, concrete/steel grade, story, longitudinal bar groups (any
  mix of diameters + placement tag), tie/stirrup parameters, and notes.
- Full CRUD: add, rename (double-click name in the list), duplicate,
  delete, search/filter by name/type/story.
- Undo/redo (`Ctrl+Z` / `Ctrl+Y`), autosave to `localStorage` (debounced),
  reloads exactly where you left off.
- Import/export the whole project as JSON.
- Dark/light theme toggle, resizable left/right panels (widths persist).
- A **basic live geometry preview** on the canvas: shape outline, cover
  line, centroid mark, a couple of dimension lines, and a bar-group
  legend, with working pan (drag) and zoom (scroll wheel or +/− /
  reset buttons). This is intentionally *not* the final detailing
  drawing — see Phase 4 below.

## Phase 4 additions (this update)

- `modules/column/geometry.js` — a pure-math module (mm units, no DOM) that:
  - builds the true-vertex outline for every shape (circles are also
    approximated as a 48-gon internally so *one* placement algorithm
    handles rectilinear and curved shapes alike; the true circle is
    still what gets drawn),
  - offsets any polygon inward by an arbitrary distance — including
    concave L/T shapes — via per-edge inward normals + line
    intersection (winding-order independent: inward is resolved by
    checking which offset direction moves toward the centroid),
  - classifies which edge is "top/bottom/left-face/right-face" by
    position, so those placement tags do something real on any shape,
  - places every individual bar: `corner` bars sit exactly on the
    shape's true vertices, face-tagged bars space evenly along the
    matching edge, `middle`/`custom` bars space evenly around the
    whole perimeter (arc-length weighted, so L/T shapes with unequal
    edge lengths still look even), and each bar group gets its **own**
    inward offset (cover + tie dia + that group's own bar radius) —
    different diameter groups genuinely sit at different depths from
    the face, which is how real detailing works.
  - Verified with a standalone Node harness (rectangle, square with a
    corner-count overflow, circular, L-shape, hexagon) confirming no
    NaNs/crashes across shapes before wiring it into the UI.
- `workspaces/cross-section/canvas.js` rewritten to consume that geometry: every bar is a
  real, color-coded, correctly-scaled circle (not a legend chip);
  bar-mark leader lines + numbered badges point outward from one
  representative bar per group; spacing (mm, center-to-center) is
  annotated at the first gap in each group; hover shows a tooltip
  (mark, diameter, placement, position-in-group, spacing); clicking a
  bar selects it (dashed accent ring), clicking empty canvas clears
  selection; a docked mark-legend table (Mark / Dia / Nos / Placement)
  sits in the top-right of the canvas; **Export SVG** and **Export
  PNG** buttons in the canvas HUD serialize the live drawing with all
  CSS variables resolved to literal colors first, so the exported file
  looks correct even outside the app (PNG rasterized at 2x for print
  quality).

## Phase 5 additions (this update)

- **Data model**: every bar group now has `manualPositions: null | [{x,y}]`.
  `null` means "still on Phase 4's automatic layout"; a baked array means
  "hand-placed, use these exact mm coordinates instead." Changing a
  group's count, diameter, or placement tag from the properties panel
  clears the override (a stale array with the wrong length or depth is
  worse than falling back to auto), and each overridden group shows a
  "hand-placed" badge with a one-click reset in the properties panel.
- **Drag-and-drop**: grab any bar on the drawing and move it. Live
  feedback during the drag directly repositions just the affected
  `<circle>` elements (no full re-render per pixel); the final position
  is what commits to `App.state` on release — one undo step per drag,
  not one per pixel moved.
- **Snap to rebar ring** (on by default): a dragged bar is constrained
  to its own group's inset ring — `cover + tie diameter + that group's
  bar radius` from the face, via `Geometry.snapToRing` — because a real
  cage doesn't let a bar float inside the section. Turn it off in the
  Placement Tools dock for free placement.
- **Snap to 5mm grid** (optional): rounds the committed position to a
  clean 5mm increment.
- **Symmetric drag** (optional): moving bar *i* also moves its
  index-mirrored partner (`count-1-i`) in the same group, reflected
  across the vertical centerline — keeps a symmetric layout symmetric
  without dragging both sides by hand.
- **Mirror ↔ / Mirror ↕ / Rotate 90°**: bakes the column's *current*
  effective layout (a mix of auto and hand-placed groups is fine) through
  a reflection or rotation about the section's centroid, and stores the
  result as a manual override on every group. Rotating a non-square
  rectangular/L/T column shows a one-time note that only the bar layout
  rotates, not the concrete outline itself.
- **Reset to Auto Layout**: clears every group's override in one click.
- All of the above math (`groupDepth`, `insetShapeForGroup`,
  `nearestPointOnPolygon`/`nearestPointOnCircle`, `snapToRing`,
  `placeGroupBars`, `recomputeSpacing`) was added to `modules/column/geometry.js`
  rather than `canvas.js`, and verified with a second standalone Node
  test (ring-snapping from far outside the section, circle vs polygon
  insets, mirror/rotate distance-preservation) before being wired into
  drag/mirror/rotate — same verify-before-wire approach as Phase 4.

## Phase 6 additions (this update)

- **`modules/column/geometry.js` gained a shared "effective bars" resolver**
  (`Geometry.groupPositions` / `Geometry.resolveBars`) that both the
  drawing (`workspaces/cross-section/canvas.js`) and the new calc engine call — previously
  this merge-in-manual-overrides logic lived only in `canvas.js`, which
  meant the calc engine could have silently disagreed with what the
  drawing showed after a Phase 5 drag. Now there's exactly one place
  that decides where a bar actually is. `canvas.js` was refactored to
  call the shared version instead of its own copy (behavior unchanged,
  duplication removed). Also added exact polygon area (shoelace formula)
  and true-circle area for gross cross-sectional area.
- **`modules/column/calc.js`** — the calculation engine, pure functions, no
  DOM:
  - gross area, steel area, steel % (exact geometry, not the 48-gon
    circle approximation used for bar placement),
  - a small per-code-family rules table (min/max longitudinal steel %)
    for IS 456, IS 13920, ACI 318, Eurocode 2, BS 8110 — explicitly
    labeled as simplified/commonly-cited defaults, not a substitute for
    a full code check (Eurocode's real minimum depends on axial load,
    which isn't modeled),
  - clear spacing between consecutive bars in each group (reading the
    *actual* drawn positions, so a hand-dragged bar changes the
    numbers — verified in the test harness below),
  - concrete volume, longitudinal steel weight (`d²/162 kg/m` standard
    formula) and an approximate tie count + weight from spacing/end-zone
    inputs and the tie ring's true perimeter,
  - safety checks (steel % too high/low, insufficient clear spacing,
    insufficient cover, too few bars, a rough congestion proxy) returned
    as `{level, message}` so the UI can color-code them,
  - project totals across every column type × quantity: total concrete,
    total steel (split longitudinal/ties), average steel %, and an
    estimated cost from the project's steel/concrete unit rates.
  - Explicitly **not** here (Phase 7): development length, lap length,
    anchorage, hook length, bend deduction, exact BBS cutting length —
    longitudinal bar length uses clear height only and says so in its
    own output; tie length is ring perimeter only, same disclosure.
  - Verified with a standalone Node test (gross/steel area against hand
    calculations, unit weight formula, an intentionally under-reinforced
    column tripping the minimum-steel check, a circular column's exact
    area, project totals across mixed column types, and — the important
    one — a manually-dragged bar pair producing a spacing violation the
    calc engine actually catches) before wiring it into the UI.
- **New "Calculations" workspace tab** (`workspaces/calculations/calcPanel.js`): per-column
  stat cards (gross/steel area, steel %, concrete volume, steel weight),
  a color-coded safety-checks list, longitudinal steel and tie weight
  tables, a bar-spacing table with pass/fail badges, and a project
  summary card aggregating every column type by quantity. Switching tabs
  now actually swaps content (previously only Cross-Section had a real
  pane; BBS/Report tabs stay locked-with-a-toast until Phases 7–8).

## Phase 7 additions (this update)

- **`modules/column/devlap.js`** — development length, lap length, hooks,
  bend deduction, and the IS 13920 no-lap zone, as pure functions:
  - `Ld = φ·σs/(4·τbd)` — IS 456 Cl. 26.2.1's bond-stress method
    (σs = 0.87·fy; τbd = base bond stress from IS 456's table, ×1.6 for
    deformed bars, ×1.25 more in compression per the same clause). This
    is the method the app's whole data model (Fe415/500/500D/550,
    M20–M50) is built around; for non-IS codes (ACI 318, Eurocode 2,
    BS 8110) the same formula is used as a generic approximation, with
    an explicit disclosure returned alongside every number rather than
    presenting it as code-authoritative for those codes.
  - Lap length = `max(Ld, 30φ)` in tension / `max(Ld, 24φ)` in
    compression — the commonly-taught floor on top of Ld.
  - Hook length (135°/90°) and bend-deduction-per-bend (45°/90°/135°),
    using widely-used BBS practice values.
  - IS 13920's seismic no-lap zone `Lo = max(clear height/6, 450mm,
    2×larger column dimension)` near beam-column joints — returns
    `null` for non-seismic codes.
  - **Verified against hand calculations before touching any UI**: a
    T16/Fe415/M20 tension Ld came out to 752mm (47.0×dia — matches the
    commonly published ~47d rule of thumb for that combination exactly);
    compression Ld = tension Ld ÷ 1.25 as the formula requires; lap
    floors, hook/bend tables, and the no-lap zone were all checked
    against independently hand-computed expected values.
- **`modules/column/calc.js` upgraded** (not just extended): Phase 6's
  longitudinal steel weight used clear height only and said so as a
  known gap. It now uses `floor-to-floor height + one tension lap
  length` per bar — a real cutting length, not a placeholder — and tie
  weight now uses actual cutting length (ring perimeter − bend deduction
  at each corner + two hooks) instead of bare ring perimeter. Added
  `devLapReference()` (a per-diameter Ld/lap table) and `bbsSchedule()`
  (the full BBS rows: mark, shape, dia, nos, cutting length, weight).
  Safety checks gained an informational IS 13920 no-lap-zone note.
- **New "BBS Schedule" workspace tab** (`workspaces/bbs/bbsPanel.js`, unlocked —
  no longer a locked stub): the real Bar Bending Schedule table for the
  selected column, the dev/lap reference table, and the no-lap-zone
  note when the design code is IS 13920.
- Verified the full BBS assembly (`bbsSchedule`) end-to-end in a second
  Node test: row count, a hand-calculated cutting length for a T20
  corner bar, correct hook-angle switching between IS 456 (90°) and
  IS 13920 (135°), and the no-lap zone populating only for the seismic
  code — all before wiring into `bbsPanel.js`.

## Phase 8 additions (this update)

- **External runtime libraries are disclosed**: jsPDF, jspdf-autotable,
  SheetJS and Three.js load from CDNs. The core application and project
  storage are browser-local, while the 3D viewport and PDF/Excel export
  need network access unless the browser has cached those libraries. If
  export libraries fail to load, the Report tab shows a clear notice
  instead of a silent failure, and export buttons check readiness.
- **`workspaces/cross-section/canvas.js` refactored** (not just extended): the interactive
  `render()` function's drawing logic was extracted into `buildColumnSvg(col,
  {interactive})`, so the exact same drawing code now produces both the
  live editable canvas AND a static image of *any* column — not just
  the one currently selected — for the PDF. New `Canvas.getColumnPngDataUrl(col)`
  rasterizes an arbitrary column to a PNG without touching the user's
  current selection, view, or drag state. The existing SVG-var-resolution
  and rasterization helpers were generalized (`serializeSvgElement`,
  `svgElementToPngDataUrl`) so both the Phase 4 HUD export buttons and
  the new PDF pipeline share one implementation instead of two.
- **`modules/column/reportData.js`** — pure data assembly (no jsPDF, no
  DOM): combines a column's properties with `Calc.columnSummary()` and
  `Calc.bbsSchedule()` into one report-ready shape, plus a 5-color theme
  cycle (Blue/Green/Orange/Purple/Gray) assigned by column index. Kept
  deliberately separate from the rendering code so the assembly logic
  itself is unit-testable without a browser — verified in a dedicated
  Node test (theme cycling wraps correctly at 5, per-column and project
  totals match hand-multiplied expectations) before any PDF/Excel code
  was written on top of it.
- **`workspaces/report/reportPanel.js`** — the "PDF Report" tab (now unlocked):
  - **PDF**: one themed page per column (colored header band in that
    column's cycle color, its cross-section drawing, a section-properties
    table, the full Bar Bending Schedule, the development/lap reference
    table, color-coded safety checks, and engineer's notes if present),
    followed by a project summary page (every column plus totals). Ends
    with a save-to-disk and an inline `<iframe>` preview via a blob URL.
  - **Excel**: one sheet per column (header block + full BBS table +
    per-column and ×quantity totals) plus a "Project Summary" sheet —
    via SheetJS, sheet names sanitized and de-duplicated to fit Excel's
    31-character/no-special-character limit.
- No `html2canvas` dependency — column drawings are rasterized from the
  real SVG (same technique as the Phase 4 export buttons) rather than
  screenshotting DOM, which stays crisp at any output size.

## Phase 9 additions (this update) — polish, testing, optimization

Rather than cosmetic filler, this pass started with an audit of the
existing code for real problems, since the app was already functionally
complete after Phase 8.

- **Real bug found and fixed**: offsetting a column's outline inward by
  `cover + tie diameter + bar radius` is how every bar ring, the cover
  line, and the tie line get their position. If that depth exceeds half
  the section's *smaller* dimension (a large cover on a small column, or
  a big bar on a thin section), the inward-offset polygon math **inverts**
  — winding reverses, and the "ring" ends up mirrored/degenerate instead
  of failing loudly. This was reproduced directly (a 150mm square column
  with 60mm cover + 10mm ties + a T25 bar: raw depth 82.5mm against a
  75mm half-width) before being fixed, not just discovered and patched
  blind:
  - `Geometry.maxSafeDepth(outline)` — the largest inward offset that
    still leaves a real, non-inverted core (half the smallest bounding
    dimension, minus a 2mm margin).
  - `Geometry.groupDepth()` and every direct cover/tie-ring offset
    (in `canvas.js`'s drawing and `calc.js`'s tie weight) now clamp
    through this, so bar positions, the cover line, and the tie ring
    can never invert.
  - `Geometry.groupDepthInfo()` reports *whether* clamping engaged, and
    `Calc.runSafetyChecks()` surfaces that as an explicit danger-level
    check ("leaves too little core... reduce cover/tie diameter or
    increase the section size") — the fix doesn't just silently reshape
    the geometry, it tells the engineer their input needs attention.
  - Verified: the exact inversion scenario now produces a small,
    correctly-centered, non-inverted core; a normal-sized column is
    completely unaffected by the clamp (confirmed byte-for-byte
    identical to the unclamped calculation).
- **Input validation that was missing**: numeric fields rendered an
  HTML `min` attribute, but nothing stopped someone from typing `0` or
  a negative value directly — which would then flow straight into
  area/steel-% calculations (negative side lengths, zero-area
  sections). `propertiesPanel.js` now clamps every numeric field to its
  declared minimum before it reaches `state.updateColumn()`, and bar
  count is floored at 1 on the data side, not just the input's
  attribute.
- **In-repo regression suite**: `tests/run-all.js` runs the dependency-free
  column, Building Modeler data and CAD placement command tests (49 + 28 + 15
  assertions). The independent staircase suite has 36 assertions, and the
  Building Modeler state integration suite checks 18 state / persistence
  assertions. Run the scripts with Node; no framework or package install is
  required.
- **Accessibility**: 16 icon-only buttons (toolbar actions, nav rail,
  canvas zoom HUD, modal close) had a `title` tooltip but no
  `aria-label` — screen readers don't reliably fall back to `title`.
  Buttons with visible text (New Column, Import, Mirror ↔, etc.) were
  left alone since their text already provides an accessible name.
- **Minor optimization**: the column search box now debounces at
  120ms instead of re-filtering and re-rendering the entire list on
  every keystroke — imperceptible for a handful of columns, but avoids
  wasted renders as a project's column schedule grows.

## SteelIQ Building Modeler (3D foundation)

**Viewport grid visibility fix:** the renderer was initialized while the Building stage was hidden, which gave the canvas an inline 1×1 CSS size. The resize path previously updated the WebGL drawing buffer without updating that inline CSS size. The visible-stage activation now updates both the drawing buffer and canvas CSS dimensions, then refits the camera. The construction plane also uses a native `GridHelper` with stronger major lines and labelled structural axes.


The Building Modeler is a separate workspace alongside the existing Column
and Staircase modules. It uses a versioned unified building model and a real
Three.js perspective viewport. The Column and Staircase workspaces remain
separate and existing project data is migrated when the building schema is
normalized.

**Empty-model startup:** when a building has no physical elements, the
viewport shows an interactive welcome card rather than a passive overlay.
`Start modelling` dismisses the card and activates the Column placement
command, ready for the first insertion-point click. `Configure grids & levels`
opens a setup dialog for X/Y grid counts and spacing, total levels and typical
floor height; applying the setup activates Column placement automatically.
The welcome card is hidden after modelling starts and does not cover the
viewport during point picking.

**Visible 3D construction grid:** the active storey work plane uses a native
Three.js `GridHelper`, with a shaded drafting surface, stronger major grid
lines, labelled structural X/Y axes, global axes and an origin marker. The grid
is independent of Grid Snap. The viewport observes both its canvas host and
flex parent, and explicitly resizes/refits after the Building workspace is
shown; this matters because the workspace is initialized while hidden during
app startup. The grid lines are rendered as a separate high-visibility pass so
the transparent work plane cannot obscure them.

**Viewport navigation and picking:**

- Left click: select an element or specify a placement point. Left-drag is
  deliberately reserved from camera navigation so point picking behaves like
  a CAD command.
- Middle-drag: pan the camera.
- Right-drag: orbit the model.
- Mouse wheel: zoom.
- Fit / Top / Front / Iso: camera shortcuts.
- Select tool: click physical or analytical geometry to select the linked
  physical element.

**CAD-style point commands:** choose a placement tool and the active storey
work plane. The command prompt states exactly which point is required and
tracks the number of accepted points. `Backspace` removes the last picked
point; `Escape` cancels the active command. The command remains active after
an element is created so repeated elements can be placed without reselecting
its tool. The placement preview follows the snapped cursor.

- Column: one insertion point; base and top storeys define its height.
- Beam: start point, then end point.
- Slab: first corner, second point along one edge, then third corner. The
  fourth corner is derived to create a parallelogram footprint.
- Shear wall: start point, then end point; base and top storeys define height.
- Isolated footing: first footprint corner, then opposite footprint corner;
  plan dimensions and centre are derived from the two picks.

**Snapping:**

- Grid snap projects placement coordinates onto the nearest X and Y grid
  lines, within a view-scaled tolerance.
- Node snap projects to existing physical connection points on the active
  work plane. It takes priority over grid snap.
- The coordinate readout shows global X, Y and Z in millimetres and reports
  which snap type was acquired.

**Currently modelled physical elements:**

- Columns: rectangular concrete section, base and top storeys, rotation.
- Beams: rectangular section between two picked plan points on the active
  work plane.
- Slabs: rectangular panels defined by opposite picked corners.
- Shear walls: plan segment, thickness and base / top storeys.
- Isolated footings: plan dimensions, thickness, rotation and supporting level.

The Explorer and Properties panel remain available for element selection,
property edits, duplication and deletion. Grid and storey editing remain
available through the Building Explorer. Physical, Analytical and Overlay
view modes are synchronized with shared physical element IDs.

**Data architecture (`modules/building/buildingModel.js`):**

- `buildingModel.schemaVersion` versions the building model; the current
  version is 2 and normalizes older building data forward.
- `grids`, `storeys`, `materials` and `sections` hold project-level references.
- `physicalElements[]` is the editable source geometry for columns, beams,
  slabs, walls and footings.
- `analytical` is generated from physical geometry and contains `nodes[]`,
  frame `members[]`, `shells[]` and foundation reference geometry. Generated
  entities carry `physicalElementId` links for synchronized selection.
- Geometry edits increment the model revision and mark the analytical model
  stale. Regenerate it after model changes.

**Current engineering boundary:** the analytical generator is a geometry
and connectivity layer, not a finite-element solver. Support restraints,
rigid offsets, releases, load cases, load combinations, force transfer and
analysis result recovery are not implemented yet. A footing currently creates
analytical reference geometry, not a meshed footing element or soil-support
model. Connectivity validation is basic and does not certify a model as ready
for engineering analysis. IFC / ETABS import, reinforcement modelling and
full BIM-grade solids remain future phases.

Tests: `node tests/run-all.js` (49 column + 28 Building Modeler data + 15
placement-command + 15 construction-grid / viewport-lifecycle assertions), `node
tests/stair-tests.js` (36 staircase assertions), and `node
tests/building-state-tests.js` (18 state / persistence assertions).

## Staircase module (new)

A second structural module, sitting next to Column in the nav rail (stair icon).
Switching modules swaps the left schedule, the workspace tabs, the workstation
bar and the properties panel; the toolbar (New / Duplicate / Delete / Undo / Redo /
Import / Export), autosave and the status bar follow whichever module is active.
Project JSON now carries both `columns` and `stairs` (old files without `stairs` still import).

**Layouts:** straight flight, dog-legged (half-turn, with well gap), quarter-turn (L, square landing); left/right turn.

**Workspace tabs** (mirroring the column module):

| Tab | What it does |
|---|---|
| Drawing | SVG section of any flight (concrete, steps, supports, bent main bars, top bars, distribution bars as cut circles, dimensions, bar marks) and a plan view (flights, landings, step lines, main-bar layout); pan/zoom, SVG + PNG export |
| Calculations | stat cards, safety checks, per-flight design summary, steel take-off by mark, support reactions, project totals with cost |
| Load & Design | load take-down per zone, loading / shear / bending-moment diagrams, flexure, shear, deflection, anchorage and top/distribution steel records |
| BBS Schedule | bent-bar schedule with cut-length build-up, weight by diameter, development/lap reference |
| PDF Report | themed PDF per staircase + project summary, Excel workbook |
| 3D View | extruded concrete, tube main/top bars, cylinder distribution bars, per-layer toggles, opacity |

**Workstations** (Drawing tab; all seven are wired to real fields and live read-outs):
Geometry · Materials · Loads · Main Steel · Dist. & Top · Detailing · Identity.
"Auto-size thickness" finds the smallest waist thickness that clears flexure, shear and deflection.

**Engineering basis** (`modules/stair/`, pure functions, no DOM):

- `stairGeometry.js` — riser/tread/slope, flight layout in plan and elevation, the closed concrete section, bar centerlines.
- `stairLoads.js` — waist `γc·D/cosθ` + steps `γc·R/2` + landing strips + finish + live; the 1 m strip is analysed **exactly** as a piecewise-uniform simple beam (peak moment at the zero-shear point, not a blanket wL²/8). Load factors per code family.
- `stairDesign.js` — IS 456 limit-state design: Annex G flexure, Table 19 shear (closed form) with the slab factor k, Cl 23.2.1 span/depth with a closed-form fit of Fig. 4, Cl 26.2.3.3 anchorage, minimum / maximum steel and spacing limits. For ACI / Eurocode / BS the same strength model runs with that code's load factors and an on-screen disclosure.
- `stairCalc.js` — one `summary()` call feeds every tab: quantities (concrete, formwork, steel), checks, and the BBS (cutting length = developed centerline + support embedment − exact bend deduction).

Assumptions to know about: flights span along their length with the landing strip monolithic (the textbook dog-leg case); "continuous" supports use 0.8 × the simple-span moment (≈ wL²/10); quarter-turn landings are reinforced by both flights' bars; the dog-leg well gap is plain slab. The deflection modification factor is a closed-form approximation of the IS chart.

Tests: `node tests/stair-tests.js` (36 hand-calc assertions) alongside `node tests/run-all.js` (column module, unchanged).

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` or `Ctrl/Cmd + Y` | Redo |
| `Ctrl/Cmd + D` | Duplicate the selected column |
| Scroll wheel (on the drawing) | Zoom in/out |
| Drag (on empty canvas) | Pan the drawing |
| Drag (on a bar) | Reposition that bar (Phase 5 placement editor) |
| Double-click a column name (left panel) | Rename inline |

## Beyond this brief's scope, on purpose

All 9 phases of the brief itself are done. The nav rail's locked module
icons (Beam / Footing / Slab / Shear Wall Reinforcement) are intentionally
still locked — the brief names these as *future* modules for a "Complete
BBS Suite" beyond column reinforcement, not gaps in what was asked for
here. The architecture (shared `EventBus`, `ProjectState` CRUD/undo/
autosave, the `Geometry` engine's shape-registry pattern) was built with
exactly those future modules in mind, so adding one means writing a new
model + registry entry, not re-architecting.

## Architecture

Restructured into feature folders — each top-level folder answers one
question ("where do reusable engines live", "where does column-specific
logic live", "where does one workspace tab's code live") instead of
everything sitting under a single generic `js/`:

```
index.html
css/
  variables.css     design tokens (dark + light)
  base.css          reset, typography, focus states
  layout.css        app shell grid, panels, resizers, canvas chrome
  components.css    lists, forms, buttons, modal, toast, badges

libs/               Reusable engines with zero app-specific knowledge —
                    nothing in here imports from modules/ or workspaces/.
  cadViewport.js    Generic multi-instance CAD grid + camera engine
                    (App.CadViewport). Owns the grid, HUD, origin
                    marker, and pan/zoom/export machinery any view can
                    plug into. Never edited per-project.
  cadGrid.js        Thin, project-specific shim: wires ONE grid-only
                    App.CadViewport instance to the existing plan view's
                    #canvas-stage, so canvas.js's own pan/zoom keeps full
                    ownership and just calls .updateView()/.setCursor().

core/               App-wide plumbing with no domain knowledge.
  eventbus.js       tiny pub/sub — decouples state from UI
  storage.js        localStorage wrapper, namespaced keys
  state.js          ProjectState: CRUD, undo/redo, autosave, import/export

modules/            Domain models and pure engineering / geometry logic.
  column/           Column model, geometry, design, calculations and BBS
  stair/            Staircase model, geometry, loads, design and BBS
  building/         Versioned unified building model and analytical derivation
  column/
    columnTypes.js  shape → geometry-field schema registry (extensible)
    column.js       Column factory, cloning, id generation
    geometry.js     outline building, polygon offsetting, bar placement +
                    ring-snapping math, shared effective-bars resolver
    devlap.js       development length, lap length, hooks, bend
                    deduction, IS 13920 no-lap zone (pure formulas)
    calc.js         steel %, spacing checks, volumes, weights, safety
                    checks, project totals, BBS schedule (pure functions)
    reportData.js   assembles column/project data for the PDF/Excel report

panel/              The persistent left (column schedule) and right
                    (properties) side panels — visible no matter which
                    workspace tab is active.
  panels.js         drag-to-resize the left/right panel dividers
  columnList.js      searchable column list: add/rename/duplicate/delete
  propertiesPanel.js dynamic form for the selected column's properties

workspaces/         Workspace renderers and UI orchestration; modules remain
                    UI-independent and communicate through App.state/App.bus.
  building/         Building Modeler physical / analytical SVG viewport
  stair/            Staircase drawing, calculation, design, BBS and 3D views
  cross-section/
    canvas.js        orchestrator: pan/zoom, drag interaction, Placement
                     Tools, export, CAD-grid sync — no drawing code itself
    views/
      crossSectionView.js  pure SVG drawing (concrete outline, bars,
                     dimensions, leaders) with zero interaction/pan/zoom
                     of its own — a future elevation or rebar-detail view
                     is a sibling file here, reusable by the same canvas.js
  calculations/
    calcPanel.js     the Calculations tab
  bbs/
    bbsPanel.js      the BBS Schedule tab
  report/
    reportPanel.js   the PDF Report tab (PDF + Excel generation)

ui/                 App-wide chrome not tied to one workspace or panel.
  theme.js, toast.js, toolbar.js, statusbar.js

main.js             boot sequence
tests/
  run-all.js        column + building data-layer regression tests
  stair-tests.js    staircase engineering regression tests
  building-state-tests.js project state / undo / redo / import-export tests
```

Why the split, concretely:

- **`libs/` vs `modules/` vs `workspaces/`** is a dependency direction,
  not just a filing convenience: `libs/` knows nothing about columns or
  workspaces; `modules/column/` knows about columns but nothing about
  any specific UI; `workspaces/*/` know about both and are the only
  layer allowed to touch the DOM for their own tab. `panel/` and `ui/`
  sit alongside workspaces at the same "knows about the DOM" level, but
  aren't scoped to one tab.
- **`workspaces/cross-section/views/`** exists because the drawing logic
  (what a cross-section looks like) and the interaction/orchestration
  logic (pan, zoom, drag, HUD, export) are genuinely different concerns
  that were tangled into one file before this pass. `canvas.js` now
  calls `App.Views.CrossSection.build(col, opts)` and wires interaction
  onto whatever it returns; a future elevation view or a rebar-detail
  zoom would be `views/elevationView.js` exposing its own
  `App.Views.Elevation.build(...)`, reusable by the same orchestrator
  without touching its pan/zoom/HUD code at all.
- Nothing is hardcoded per-shape outside `modules/column/columnTypes.js`.
  Adding a shape is one registry entry; the properties panel and the
  cross-section view both read it generically.
- `ProjectState` and `EventBus` (in `core/`) are generic enough that a
  future `modules/beam/` can reuse the same CRUD, undo/redo, and
  autosave plumbing rather than duplicating it.
- All modules communicate only through `App.bus` events — no module
  reaches into another's internals.

## CAD Viewport integration

The Cross-Section workspace's background used to be a flat, fixed 24px
CSS `background-image` grid — decorative only, no coordinates, no
adaptive spacing. It's now a real grid, rendered by `libs/cadViewport.js`
(a generic, multi-instance CAD grid/camera engine — unmodified, per the
brief) through `libs/cadGrid.js` (a small shim that wires exactly one
`grid-only` instance to the existing `#canvas-stage`).

**Who owns what stayed the same on purpose.** `canvas.js` already owned
pan/zoom of `#canvas-viewport` before this change, and still does —
integrating the grid didn't move that ownership. In `grid-only` mode,
`App.CadViewport` draws only the grid/HUD-gear/origin-marker overlay; it
never touches `#canvas-viewport`'s own transform. `canvas.js` just
reports its camera to the grid via `App.CadGrid.updateView(scale, panX,
panY, originX, originY)` every time it changes (pan, zoom, or a new
column selected — different columns have different heights, so the
origin recomputes each render). The settings-gear menu the grid adds to
the existing HUD doesn't duplicate any zoom/export logic either — its
own "Zoom In"/"Export SVG"/etc. buttons just proxy-click the app's real
HUD buttons (`resolveEl(id).click()` inside `cadViewport.js`), so there
is exactly one implementation of each action, not two competing ones.

**Positive quadrant, top-right.** `cadViewport.js`'s own coordinate math
already treats "up" as positive Y (`cadY = originY - svgY` in its
`screenToWorld`) — that part needed no change. What `canvas.js` decides
is *where* the origin sits: at the bottom-left corner of whatever
column is currently drawn, rather than at a fixed point. Since the
column extends up and to the right from there in world terms, it always
sits in the positive-X/positive-Y quadrant — visually top-right of the
grid's origin marker and axis lines — regardless of which column is
selected or how it's panned/zoomed.

Also wired: live pointer world-coordinates (`App.CadGrid.setCursor()`/
`.clearCursor()` on the stage's own pointermove/leave), so the grid's
optional coordinate readout reflects real mm positions on the drawing,
not just raw screen pixels.

## One deviation from the original spec, on purpose

The brief asked for Lucide Icons via CDN. SteelIQ uses small inline SVG
icons instead, avoiding an external icon-font dependency. Google Fonts
(Inter / JetBrains Mono) load from CDN but fall back to system fonts when
unavailable (see `css/variables.css`). Three.js is loaded from CDN for
3D rendering. jsPDF, jspdf-autotable and SheetJS are loaded from CDN for
PDF/Excel export. The core application remains browser-local, but these
features require network access unless their libraries are cached.

## Known Limitations — a single reference

Every one of these is disclosed inline where it's relevant (in the
calc engine's own `note` fields, in safety-check messages, or in this
README's per-phase sections above) — collected here in one place for
a quick trust-check before relying on a number for real detailing:

- **Non-IS design codes are approximations.** IS 456 / IS 13920 formulas
  are implemented from the actual code clauses. ACI 318, Eurocode 2, and
  BS 8110 reuse the IS 456 bond-stress method and a simplified min/max
  steel-% table as *generic* stand-ins — Eurocode 2's real minimum
  steel-% depends on axial load, which this tool doesn't take as input.
  Every dev/lap number for a non-IS code says so next to the value.
- **Longitudinal bar length assumes one lap per floor.** Cutting length
  = floor-to-floor height + one tension lap length, i.e. "this bar laps
  into the lift above." It doesn't model multi-story continuous runs,
  foundation dowel/footing anchorage detail, or roof-level termination
  differently from a typical floor.
- **Hook length, bend deduction, and tie cutting length use commonly
  taught BBS practice values** (e.g. 10d/8d hooks, 2d per 90° bend),
  not a full IS 2502 bend-radius derivation.
- **The 25mm/30φ/24φ/450mm-style floor values throughout** (minimum
  clear spacing, lap-length floors, minimum cover, the no-lap-zone
  formula) are the commonly-cited teaching figures for each, not a
  substitute for checking the full code clause on a real project.
- **Congestion and cover checks are simplified proxies** (a bars-per-m²
  density threshold; a flat cover floor), not exposure-condition- or
  fire-rating-specific values.
- **L/T/custom shapes' "top/bottom/left-face/right-face" placement**
  picks the single longest edge in that direction — a shape with two
  edges at the same extreme (an unusual L configuration) only gets bars
  on one of them.
- **The estimated cost figures** are a linear `weight × rate` /
  `volume × rate` calculation from the project's own unit rates — no
  wastage factor, formwork, labor, or overheads.

None of these are bugs — they're the deliberate scope line between "a
genuinely useful engineering tool" and "a certified design office
deliverable." The one thing that *was* a real bug (the inset-geometry
inversion on undersized sections) was found and fixed in Phase 9, see
above — that's a different category from the simplifications listed
here, which are intentional and disclosed rather than discovered.

## Design intent

Minimal, CAD/blueprint-inspired UI — no glassmorphism, no gradients as
decoration. Flat panels, hairline borders, one accent color (rebar
orange) reserved for actions/selection, a separate teal ("annotate")
reserved for dimension and leader lines the way drafting software keeps
ink roles distinct. Data readouts use a monospace face; UI chrome uses
Inter.


## Building Modeler v2.1.4 — SketchUp-style viewport and object inference

- **Navigation:** middle-drag orbits, right-drag pans, and mouse-wheel zooms
  toward the pointer's actual model hit (falling back to the active work plane).
  Double-click a visible member or work-plane point to move the orbit pivot there.
- **Viewport appearance:** light neutral scene background, a matte ground plane
  that receives shadows, shaded concrete members, crisp profile edges, and
  depth-tested construction grid lines.
- **Object snaps:** endpoint, column corner, intersection, midpoint, centre, perpendicular,
  nearest-on-edge, and axis-alignment inferences. Structural grid lines and
  grid intersections are separate snap candidates.
- **Stable snap tolerance:** candidates are compared in projected screen pixels
  (15 px), not fixed model millimetres, so the snap feel stays consistent
  while zooming and orbiting. A coloured marker and label identify the active
  inference.
- **Testing:** `tests/building-snap-tests.js` covers candidate generation,
  structural grid projection, intersections, perpendicular and axis inference,
  priority, and screen-space tolerance.

## Building Modeler v2.1.5 — structural snap priority and fixed-size labels

- **Structural geometry outranks grid fallback.** Endpoint, intersection,
  column-corner, midpoint and centre snaps are resolved before face/edge
  inferences and before construction-grid snaps. A nearby grid line can no
  longer pull a point away from an existing structural element.
- **Column support-face inference.** At the active storey elevation, a cursor
  inside a column's rotated plan footprint is recognized as a face hit. This
  lets slab corners be placed on the actual column support footprint even
  when a grid line passes nearby. Column top-face edges and edge midpoints
  are also available as snap targets.
- **True two-axis grid intersection.** Exact X/Y grid crossings are treated
  separately from one-axis projections and receive a slightly wider
  screen-space capture radius. When the cursor is near a crossing, both X and
  Y coordinates lock together instead of snapping only one axis.
- **Axis-specific feedback.** One-axis snaps identify `GRID X` or `GRID Y`;
  two-axis crossings identify `GRID INTERSECTION`.
- **Slab point instructions.** The CAD command now explicitly asks for the
  first corner, adjacent corner, and opposite diagonal corner; the fourth
  parallelogram corner is calculated automatically.
- **Constant-pixel annotation labels.** Grid labels and snap badges are
  rescaled from each sprite's actual camera-space depth every render frame.
  Their CSS-pixel height remains stable while zooming and changing the orbit
  target, rather than scaling with arbitrary world-space distances.
- **Regression tests:** covers object-snap priority over grid, column-face
  placement, rotated column footprints, three-point slab support picks across
  grid intersections, and two-axis grid locking in screen space.

## Unified Structural Registry (v2.2 milestone)

The Building Modeler now maintains a project-level structural element registry derived from the physical model. Every physical element retains its stable element ID as `structuralElementId`; `elementRegistry` stores references, material/section references and geometry-derived measurements without duplicating editable geometry. `elementConnections` is rebuilt after model edits and contains detected geometric relationships (beam-column, beam-beam, beam-slab, column-stack, column-footing and wall-beam). `manualConnections` are persisted and survive automatic rebuilds; they can be added or removed from the Element Inspector.

The registry currently provides geometry measurements such as member centreline/C2C length, column height, slab/footing area and concrete volume. These are geometric take-offs, not code design results. Connectivity is a geometric candidate graph, not a structural solver: it does not yet calculate stiffness, releases, load paths, tributary distribution, reactions or member forces. A manual relationship also does not automatically impose solver boundary conditions.

Run the focused checks with:

- `node tests/building-state-tests.js`
- `node tests/building-tests.js`
- `node tests/placement-tests.js`
- `node tests/stair-tests.js`
- `node tests/run-all.js`

The grid and snap test files rely on their shared bootstrap when run individually; use the existing combined test harness or preload the BuildingModel/BuildingSnap globals.

## Column schedule ↔ Building Modeler instances (v2.2.1)

Column Schedule entries are shared design definitions (for example `C1`). A
physical column in the Building Modeler is an individual instance. Multiple
physical columns can link to one schedule definition, and each instance keeps
its own stable physical element ID, grid position and `instanceLoads` container.

- Expand a schedule type in the left Column Schedule to see linked instances,
  displayed as `C1 - A1`, `C1 - B1`, etc. The position is derived from the
  physical column's X/Y grid references.
- Use **Link 3D** on a schedule type to select an unlinked physical column from
  the 3D Building Modeler. The link is stored on the physical element as
  `designLinks.column = <schedule-definition-id>`.
- Linking synchronizes the physical column's plan envelope from the schedule
  section dimensions, mapping section `length` to model X and section `width`
  to model Y/depth. Later schedule section geometry edits update all linked
  physical instances and invalidate the generated analytical model.
- Selecting an instance shows its schedule type, grid position, storey span,
  physical element ID and per-instance load-data status in the right Properties
  panel. **Show in 3D** selects the same physical element in Building Modeler.
- Unlinking or deleting a schedule definition keeps physical model geometry;
  the element becomes unassigned. Instance load cases/results are held on the
  physical element, not shared through the schedule definition.

This is an explicit design-instance relationship. It does not yet mean that
per-instance loads are automatically derived from the structural frame or fed
into the existing Column Load Analysis calculation. Load take-down and
position-specific design result integration remain a later analysis milestone.

Focused checks:

- `node tests/column-link-tests.js`
- `node tests/column-link-ui-tests.js`
- `node tests/building-state-tests.js`
- `node tests/building-startup-tests.js`
- `node tests/stair-tests.js`
- `node tests/run-all.js`


## Building Modeler workstation interface (v2.2.2)

The Building Modeler now uses the same primary-tab and sub-workstation hierarchy as the Column and Staircase modules. The primary workstations are **3D Model**, **Grids & Levels**, **Elements**, **Connectivity**, and **Analytical Model**.

Within 3D Model, the secondary workstations are:

- **Create & Edit** — select/place structural members and choose the active placement level.
- **Snap & Align** — independently toggle construction-grid and object snapping, with an explanation of inference priority.
- **View & Display** — switch Physical / Analytical / Overlay representations and set camera presets.

The Grids & Levels tab provides editable X/Y grid schedules and storey elevations. Elements provides a type-grouped project schedule with select/inspect and Show in 3D actions. Connectivity lists automatic geometric candidates and manual relationships, while explicitly distinguishing connectivity from load analysis. Analytical Model centralizes geometry validation, model status, node/member/shell counts and analytical generation. The compact Project Explorer and Element Properties inspector remain at the sides across the Building Modeler workstations.

UI regression checks: `node tests/building-workspace-ui-tests.js` (also included in `node tests/run-all.js`).

## Shared structural type library (v2.3)

`modules/structural/structuralTypes.js` provides a shared profile/type catalogue for the Building Modeler and design workspaces. Each physical model instance stores a stable `typeDefinitionId` (for example, `column.rectangle` or `beam.t-beam`), its short profile key and a `sectionParameters` snapshot. The top-level dimensions used by placement, viewport geometry and quantity measurements are derived from that profile snapshot and are kept synchronized when the model is edited.

Available profile families:

- **Columns:** square, rectangular, circular, polygonal, L-shaped, T-shaped and custom polygon profiles. The definitions reuse the existing Column Design shape schema; Column Design's type selector now reads through `App.StructuralTypes`.
- **Beams:** rectangular, T-beam, L-beam and inverted T-beam sections.
- **Slabs:** generic solid, one-way/two-way solid, flat plate, flat slab with drop panels, one-way ribbed and two-way waffle slabs.
- **Walls:** shear wall, core wall, retaining wall and basement wall.
- **Footings:** isolated square/rectangular/sloped/stepped, combined rectangular/trapezoidal, strip, raft and pile cap.

In the Building Modeler, choose a profile before placement in **Create & Edit**. Existing elements can change type in the Element Inspector; the inspector exposes the profile's specific parameters (for example, column side/diameter, beam web and flange sizes, footing step dimensions, slab ribs and drop panels). The Elements schedule, Explorer, Inspector, registry and generated analytical references retain the same type ID. Column Schedule definitions remain shared across their linked physical instances, while loads and results remain instance-specific.

The catalogue is consumed by the active Column, Beam, Slab, Wall and Footing workspaces through `App.StructuralTypes.list/get/getFor/applyToElement`; the RCC Wall workstation is documented below.

The model schema is upgraded to version 4. Older physical dimensions are mapped into the new profile parameters during normalization so existing projects retain their geometry. Profile edits also invalidate generated analytical results. The current profile catalogue describes section families and parameters; code design, load transfer and FEM analysis remain separate future capabilities. Custom column outlines can be defined as a validated list of plan vertices in the Building Modeler inspector; the Column Design canvas's interactive outline editor is still separate.

Focused checks:

- `node tests/structural-types-tests.js`
- `node tests/building-workspace-ui-tests.js`
- `node tests/column-link-tests.js`
- `node tests/column-link-ui-tests.js`
- `node tests/building-tests.js`
- `node tests/building-state-tests.js`


## Shape-accurate structural profile geometry (v2.3.1)

The shared profile parameters now drive the actual physical meshes, not only labels and bounding dimensions. Column square/rectangular, circular (64-segment approximation), polygonal, L, T and custom polygon sections are extruded through the storey height. Beam rectangular, T, L and inverted-T profiles use their actual section outlines along the beam axis. Placement previews call the same physical-element mesh builder used by committed model elements, so profile previews match placed geometry.

Slab rendering distinguishes flat slabs with drop panels, one-way ribbed slabs and two-way waffle slabs; ribs follow the slab's local plan axes, including rotated and skewed parallelogram slabs. Solid one-way/two-way and flat-plate types intentionally retain a solid slab mesh: their distinction is spanning/design behaviour rather than a different concrete outline. Core walls render as U-shaped returns, retaining walls include a base, and shear/basement walls remain planar wall geometry. Footings render sloped and stepped profiles, trapezoidal combined footprints, and pile-cap pile groups (2–9 piles); square, rectangular, strip and raft foundations use their specified plan dimensions.

Invalid custom outlines and invalid L/T section proportions no longer silently fall back to a rectangular mesh. Model validation reports invalid non-rectangular beam, slab, wall and footing proportions. Columns are anchored at the base-storey elevation because their section extrusion already spans upward from its local origin. Square footing placement constrains the footprint to the shorter picked dimension, keeping its plan truly square.

Verification: `node tests/run-all.js` and `node tests/structural-types-tests.js`. These include source-level viewport checks and catalogue/validation tests; a live browser/WebGL rendering smoke test is not included in this build.

## Building Modeler 2D Plan workstation (v2.4)

The Building Modeler now includes a dedicated **2D Plan** primary workstation alongside the 3D Model. It is a plan projection of the same `physicalElements` records; it does not create a second model or fork IDs, dimensions, storey assignments, profile definitions or selection state. The view uses the reusable `App.CadViewport` engine in `libs/cadViewport.js` (the same adaptive CAD-grid/camera engine that backs the existing `cadGrid.js` shim), with pan, zoom-to-cursor, fit-to-content, an adaptive minor/major CAD grid, coordinate readout and scale bar.

The 2D workstation has three sub-workstations:

- **Draw & Select** — select existing physical members or use the shared Column, Beam, Slab, Wall and Footing placement commands. Placement calls the same `placeFromViewport` controller as 3D and uses the same profile catalogue, active storey, IDs, connections, undo/state persistence and properties inspector.
- **Layers & Display** — independently toggle the CAD background grid, structural grid axes/labels, element labels, slab/rib graphics, foundation/pile graphics, structural grid snapping and visible-object snapping. Object snapping is limited to elements visible on the active plan storey.
- **View & Export** — fit, zoom, export an SVG plan diagram or export an editable DXF plan in millimetres. DXF output uses AutoCAD 2000 (`AC1015`) with `$INSUNITS=4`, named layers (`GRIDS`, `COLUMNS`, `BEAMS`, `SLABS`, `SLAB_RIBS`, `WALLS`, `FOUNDATIONS`, `PILES`, `TEXT`) and native LINE, POLYLINE, CIRCLE and TEXT entities. Structural grid axes and their labels are included according to the selected display flags; the adaptive screen-only background grid is intentionally not exported as geometry.

The plan renderer projects shape-aware physical geometry: circular and polygonal/L/T/custom column outlines, beam footprints between their endpoints, slab boundaries and rib patterns, core-wall returns, footing outlines and pile locations. Columns and walls are shown on storeys between their base and top levels; beams/slabs/footings are filtered by their assigned plan level. This is a 2D plan projection; elevations, sections, general annotation editing and a full CAD drafting command set (trim/extend/offset, blocks, hatches and arbitrary dimension entities) are not included in this milestone. Grid-bay spacing dimensions are added in v2.4.1 below.

Focused checks: `node tests/building-plan2d-tests.js` (also included in `node tests/run-all.js`). DXF export was additionally parsed with `ezdxf` 1.4.4: the generated AC1015 file opened successfully, reported `$INSUNITS=4`, and contained the expected structural layers and native entities. JavaScript syntax checks pass. A live in-browser interaction/WebGL test was not completed in this environment.


## Building Modeler 2D Plan grid annotations and editable bay spacing (v2.4.1)

The plan drawing's annotation geometry is now in model-space units: grid bubbles, grid labels, centre-line strokes, element outlines, element marks and pending-placement markers all scale with the CAD viewport zoom. This removes the previous oversized fixed screen strokes and the 120px grid-label CSS override. The drawing remains a true mm-based plan projection, rather than using non-scaling overlays for structural geometry.

Adjacent X and Y grid axes now have HTML-style rounded dimension pills placed between their centre-line labels. Each pill displays the centre-to-centre bay spacing and can be clicked to open **Grid dimension properties** in the right-hand Properties panel. The spacing input is editable in millimetres. The **Lock grids beyond** option controls what happens after the moved grid: checked keeps downstream grid coordinates fixed so the next bay absorbs the spacing change; unchecked translates all later grid lines by the same offset, preserving downstream bay dimensions.

Grid-spacing edits update physical members attached to grid references: column/footing locations, beam and wall endpoints, and slab corners generated from grid references. The analytical model is marked stale through the normal building-model update path. Invalid, zero, overlapping or non-adjacent bay edits are rejected. SVG output contains the dimension chains, and DXF uses a dedicated `GRID_DIMS` layer with editable line and text entities.

Focused tests: `node tests/building-grid-dimension-tests.js` (also included in `node tests/run-all.js`) covers X/Y spacing, downstream lock behaviour, geometry propagation and invalid edits. The DXF dimension layer was parsed with `ezdxf`; a live browser interaction test remains unavailable in this runtime.

## Project creation and structural building templates (v2.4.2)

The global toolbar now places **New Project** and **Load Template** immediately before JSON Import and Export. New Project replaces the current browser project with an empty project (default grids and storeys, empty column/stair schedules and no physical elements). The modal requires a project name and allows the design code to be selected. The replacement warning is explicit so the user can export the current project before proceeding.

Load Template provides three editable starting projects: **Empty Building**, **Residential G+1** and **Residential G+3**. The residential templates create actual grid and storey records, one shared C1 column design definition, per-storey physical column instances linked back to that definition, isolated footings at the grid intersections, beam members along each grid bay and slab panels on upper floors. The G+1/G+3 schedules include a starter dog-legged staircase definition. These are geometric starter models, not checked engineering designs; dimensions, loads, materials and design assumptions must be reviewed for each real project.

Both actions replace the currently active project in the browser. The normal project state pipeline clears selections and undo/redo history, rebuilds the structural registry/connectivity, switches to Building Modeler and autosaves the new project. A persistence regression was also fixed: an intentionally empty column schedule is now restored as empty after reload instead of being mistaken for an uninitialized installation and repopulated with sample columns.

Focused checks: `node tests/project-lifecycle-tests.js`, `node tests/building-state-tests.js`, and `node tests/run-all.js`. The project-modal source checks are included in the Building Modeler workstation UI suite.


## Beam Design & Detailing workstation (v2.5)

The Beam module is now an active design workstation connected to the shared structural-type library and Building Modeler registry. A **beam schedule type** is a shared section/material/design definition; each linked physical beam remains an independent instance with its own actual centre-line span, grid/storey identity, load cases, support settings, reinforcement and calculated results. Use **Link 3D beam** in the Beam Schedule to associate a placed Building Modeler member with a schedule type. Instance results are stored against the physical element, not copied to every member of the shared type. Editing the shared section/material/design definition invalidates all dependent instance results; changing one physical member's endpoints invalidates that member's results and updates its stored span. A default two-end support layout follows a changed physical span; deliberately entered internal support locations are not silently moved.

Beam workstations:

- **Drawing** — schematic elevation with support positions, full/partial UDL and point loads, reinforcement bars/links and section outline. The section view draws the actual selected rectangular/T/L/inverted-T concrete profile, longitudinal bar positions, closed-link loop and optional side-face bars. SVG and DXF elevation export are available; DXF includes full-span and partial UDL ranges, point loads, supports and dimensions. The drawing is a design/detailing visualisation, not a construction-ready CAD detail.
- **Analysis** — linear-elastic Euler–Bernoulli finite-element model for a prismatic beam in one vertical bending plane. It supports simply-supported, fixed-fixed, left cantilever, propped-cantilever and continuous multi-support idealisations; full-span UDL, partial UDL and point loads; concrete self-weight in DL; nodal support reactions; service-load SFD/BMD/deflection samples; and separate factored combination envelopes. The current model uses gross-section uncracked stiffness and idealised restraints. It is **not** a global 3D building-frame solver and does not automatically import slab/column load transfer into the member load cases.
- **Design Checks** — selected IS 456:2000 (including implemented amendment basis) RC member checks: singly reinforced flexure of rectangular and supported flanged sections, Table 19 concrete shear contribution, maximum shear-stress limit, link spacing and minimum/maximum longitudinal reinforcement, side-face reinforcement trigger and a gross-section short-term deflection screen. The module rejects design codes and concrete/reinforcement grades outside its implemented set instead of silently substituting values. Flanged effective width remains an engineer input requiring independent Clause 23.1 verification.
- **BBS Schedule** — preliminary bottom/top longitudinal bars, closed links and optional side-face bars, cut-length/weight calculations and CSV export. Development length is an assumption/input-derived estimate. The BBS does not yet optimise laps, curtailment, support-specific top-bar anchorage, bend deductions, congestion or full continuous-beam bar arrangements.
- **Design Report** — input summary, model assumptions, factored actions, selected design checks, warnings and preliminary BBS; browser print can be used to save a PDF.

The model uses mm, N/mm², kN, kN/m and kN·m internally with explicit conversion at solver and drawing boundaries. Beam section profiles use the shared **rectangular, T, L and inverted-T** geometry definitions. Schedule instances retain their own load, reinforcement and result state. Analysis/design inputs are validated for member span, load ranges, section proportions, support restraints and supported code/grade ranges. Editing any relevant geometry, load, material, support or reinforcement input invalidates downstream results.

**Engineering scope limitations:** this is a first integrated beam-analysis/design workspace, not an independently certified structural design package. It currently does not provide full frame force transfer, torsion, axial-flexural or biaxial interaction, moment redistribution, shear enhancement at supports, deep-beam strut-and-tie design, crack-width control, full long-term deflection with cracking/creep/shrinkage, full IS 13920 ductile beam/joint detailing, or construction-ready lap/curtailment detailing. The deflection check is only a gross-section short-term screen. The analysis solver is linear elastic, prismatic and one-plane; support springs, settlement, geometric nonlinearity/P-Delta, staged construction and pattern loading are outside this release. Every result requires review by a qualified structural engineer against the complete applicable standard, project loading, actual restraint conditions and detailing requirements before it is used for construction.

Load-case inputs support editable full-span UDL, partial UDL start/end/intensity and point-load position/magnitude after insertion. Minimum longitudinal steel is evaluated using the effective depth `d`, and its calculation is covered by a direct regression assertion.


### Beam CAD drawing & detailed BBS update (v2.5.1)

The Beam **Drawing** workstation now uses the shared `App.CadViewport` / `cadViewport.js` engine, matching the CAD-grid interaction model used elsewhere in SteelIQ. The elevation drawing is authored in millimetres and supports adaptive grid display, pan, zoom-to-cursor, fit-to-content, axes toggle and SVG/DXF export. The side elevation draws distinct load lanes for full and partial UDLs and point loads, displays the selected support symbols and calculated vertical reactions, and embeds analysed service-response **SFD**, **BMD** and deflection diagrams with axes, extrema and peak-station annotations. Load/support/dimension annotation bands are separated to avoid collisions for multiple entered load items. The screen-only CAD grid is a viewport aid and is not inserted into the exported clean SVG geometry.

The **BBS Schedule** now generates a larger vector detailing sheet containing the general reinforcement elevation, colour-coded support/confinement and midspan link regions, support/midspan spacing dimension strings, one SVG shape card per bar mark, dimensional cutting breakdowns, bend schedules and a detailed schedule table. Closed links are split into separate BBS marks for support-zone links and midspan links whenever their specified spacings differ; their quantities reconcile to all generated link stations. The interactive HTML BBS table and CSV export carry the same mark separation and dimensional/bend data. SVG output remains a preliminary detailing drawing: anchorage/joint verification, lap locations, curtailment, bend deductions, mandrel radii, congestion and complete ductile detailing are still engineer-review items.

Focused visual/data regressions: `node tests/beam-cad-svg-tests.js`; it is also included in `node tests/run-all.js`. The generated elevation and BBS SVG fixtures were parsed as XML and raster-rendered for visual inspection. A live browser/WebGL screenshot could not be completed in this runtime, so grid interaction should still be checked in the user's browser after installation.

Focused tests: `node tests/beam-tests.js`, `node tests/beam-state-tests.js`, `node tests/beam-ui-tests.js` (all are included in `node tests/run-all.js`). The release smoke-tested module activation, schedule creation, property edits, analysis combinations, design checks, recommendation application/recheck, BBS generation, report rendering and a shape-specific T-beam section in headless Chromium. The Building Modeler-to-Beam UI link flow and per-instance result persistence are also browser-smoke-tested.

## Footing Design & Detailing workstation (v2.6)

The Footing module adds a foundation schedule and a physical-instance design workflow backed by the shared structural-type catalogue and the Building Modeler registry. Schedule definitions are shared profile/material defaults; every linked physical footing has independent column associations, actions, soil inputs, reinforcement/detailing inputs and cached results. Shared geometry updates propagate to linked physical elements and invalidate dependent instance results. Per-instance reinforcement and results are not read from the schedule definition's cached calculation.

The Footing workstation provides Geometry, Soil, Loads, Materials, Reinforcement, Detailing and Identity & Link property groups, plus Drawings, Soil & Reactions, Design Checks, Reinforcement, Detailed BBS and Design Report workstations. Plan, section, reinforcement and pressure drawings are full-size SVGs in millimetres presented through the common `App.CadViewport` with adaptive CAD grid, pan, zoom, fit, coordinate readout and scale bar. The separate detailed BBS drawing uses the same full-size CAD viewport. SVG export preserves the full metric drawing; DXF export uses AutoCAD 2000 (`AC1015`), `$INSUNITS=4`, named foundation/rebar/dimension layers and native LINE, LWPOLYLINE, CIRCLE and TEXT entities.

The model covers isolated square/rectangular, sloped and stepped pads; combined rectangular/trapezoidal foundations; strip footings; raft foundations; and pile caps. The selected IS 456 isolated-footing checks include service bearing pressure/contact and eccentricity screens, flexure in both directions, reinforcement limits and spacing, one-way shear, punching shear, local bearing and preliminary stability screens. The calculation report deliberately identifies simplified assumptions and review requirements. Combined/strip/raft foundations currently receive pressure/distribution screening rather than complete structural design; pile-cap pile reactions use a rigid-cap elastic distribution screen and do not replace a complete pile-cap strut-and-tie / shear / flexure design. Settlement, differential settlement, soil-structure interaction, partial-contact nonlinear pressure, liquefaction/uplift and complete geotechnical verification are not implemented. Results remain `review-required` where specialist checks are not complete; passing selected checks is not construction approval.

The BBS separates orthogonal reinforcement mats and foundation-specific marks, reports actual quantity/spacing and reconciled lengths/weights, and gives preliminary shape/detail cards. Bend deductions, fabrication mandrel rules, full development/anchorage, curtailment, couplers, lap optimisation and construction-issue detailing require further development and independent engineering review.

The global Beam drawing hint strips have been removed. The Building Modeler context HUDs are hidden while preserving their controller nodes for safe compatibility, and the Footing workstation adds no context hint/status bar. The transient command controls and normal CAD coordinate/status readouts remain functional.

Focused regression suite: `node tests/footing-tests.js` (included in `node tests/run-all.js`). DXF output is additionally parsed with `ezdxf`; SVG outputs are parsed and raster-checked. Live browser interaction/WebGL validation depends on the deployment browser environment and should be repeated before production use.

## Slab Design & Detailing workstation (v2.7)

The Slab module is integrated with the shared structural-type catalogue and the Building Modeler registry. A **slab schedule type** is a shared section/material/design definition; every linked physical panel retains its own actual spans/area, storey and grid identity, support conditions, loads, reinforcement/detailing inputs and calculation results. Use **Link 3D panel** from the Slab Schedule to associate a physical Building Modeler panel with a schedule definition. Editing shared profile/material parameters updates dependent physical panels and invalidates their cached calculations; instance-specific actions and results are not copied between panels. Schedule create/duplicate/delete/search, autosave, project import/export and undo/redo are supported.

The workstation has six areas:

- **Drawings** — full-size millimetre plan, section, reinforcement plan and panel load-transfer views. Each drawing is shown in the shared `App.CadViewport` with adaptive CAD grid, pan/zoom, fit-to-content, coordinate readout, scale bar and axes/grid controls. The section preserves true geometric proportions and uses a horizontal thickness callout for thin slab depths. SVG and DXF export are available.
- **Analysis & Load Take-down** — self-weight, floor finish, ceiling/service load, partition load, superimposed dead load, live load and optional roof waterproofing inputs; simplified factored combinations; one-/two-way classification; panel moments and equivalent edge line-load proposals. Proposed edge loads are not automatically applied to beams or columns.
- **Design Checks** — selected IS 456-basis flexure/reinforcement, one-way shear and preliminary span/effective-depth checks; flat-slab interior punching screen when a column reaction and column dimensions are supplied; material/detailing limits and explicit warnings. A design result is never labelled construction-approved.
- **Reinforcement** — separate bottom X/Y mats, top support X/Y mats, distribution/temperature reinforcement and optional additional strip reinforcement. Candidate bars are suggestions and require an explicit user action before they are applied; checks are rerun after application.
- **Detailed BBS** — individual bar marks, bar direction/layer, diameter, quantity, specified/actual spacing, band width, clear length, hook allowance, bend deduction assumption, cut length, total length, weight and preliminary bar-shape diagram. CSV and full-size SVG schedule export are available.
- **Design Report** — input and material summary, geometry, load build-up/combinations, governing action, design checks, BBS summary, warnings and limitations; browser print is available.

Supported profile families are generic solid, one-way/two-way solid, flat plate, flat slab with drop panel, one-way ribbed and two-way waffle. Ribbed/waffle self-weight accounts for rib volume; the design strip representation remains an approximation. Drop-panel depth is considered in the interior punching screen only when the user indicates that the drop is provided. Openings are currently represented by area plus a schematic opening in the drawing; exact polygon openings and rebar trimming are not implemented.

**Analysis method and engineering boundaries:** the current engine uses orthogonal one-way strip analysis and a discrete interpolated IS 456 Annex-D-style coefficient table for selected two-way panel conditions. It is not a general 2D plate/shell finite-element solver, does not model plate stiffness compatibility with supporting beams/columns, and does not calculate a complete diaphragm or global 3D load path. Two-way edge-load distributions are proposals only. The selected checks are a preliminary implementation: final support/restraint coefficients, continuity, load patterns, effective spans, shear capacity, deflection modification factors, cracking, creep/shrinkage, long-term deflection and project load combinations require independent verification against the applicable editions/amendments and actual detailing. Wind/seismic pressure inputs do not replace a building lateral-system or diaphragm analysis. Punching is currently an interior-column screen; edge/corner columns, unbalanced moment transfer and punching reinforcement are not fully designed. Ribbed/waffle members do not yet receive complete T-beam/rib shear, torsion, transverse rib and grillage/shell analysis. Combined openings, irregular/skew polygon clipping and non-rectangular bar scheduling require further detailing. The BBS is preliminary and does not yet provide a complete fabrication solution for development length, lap/curtailment optimisation, support anchorage, bar staggering, bend radii, construction joints and fabrication tolerances.

The module accepts the implemented IS 456 design basis only and rejects other design-code selections rather than silently substituting design provisions. Load-combination presets are simplified inputs and must be checked against the project's applicable gravity, wind and earthquake standards. A result of `review-required` or `checks-failed` is a workflow status, not approval. All calculations and detailing must be independently checked by a qualified structural engineer before use in a real structure.

Focused checks: `node tests/slab-tests.js` (included in `node tests/run-all.js`). The suite covers profile normalisation, load build-up, one-/two-way classification, selected design checks and limitations, cantilever top reinforcement and fixed-edge reaction proposals, separate X/Y effective depths, reinforcement suggestions, BBS bar direction/quantity, schedule/physical-instance linking, invalidation, full-size SVG and BBS SVG generation, and AC1015 DXF output in millimetres. The release SVG fixtures were parsed and rasterised with CairoSVG, and the plan DXF was parsed with `ezdxf`; these checks validate document structure and export data, not live CAD viewport interaction. A live browser/WebGL interaction test was not completed in this runtime.


## Load take-down (slab -> beam -> column -> footing)

`modules/building/loadTakedown.js` (`App.LoadTakedown.compute(model)` / `.apply(model)`) walks the
building connectivity graph and derives loads for beams, columns and footings:

1. Slab edge line loads (from the slab analysis, `edgeLoads`) go to the beam assigned to that edge.
2. Each beam adds its self-weight, takes loads from beams framing into it, and passes end reactions to
   the column or supporting beam at each end.
3. Columns add their own weight and the column above, top storey down; the base column loads the footing.

Results are written to `element.derivedLoads` — a separate **read-only** case; hand-entered loads are
never overwritten. All values are factored (x1.5); service = factored / 1.5.
**Screening only:** simply-supported beams, pin-ended columns, no continuity, moment transfer or
lateral load. Warnings are returned for unanalysed slabs, slab edges with no supporting beam, beam ends
with no support, columns with no load path, and footings with no column.
UI: Building Modeler > **Load take-down** tab (button *Recalculate from building*, table of loads and sources, warnings). It is not recalculated automatically; press the button after model or slab-design changes.
Test: `node tests/loadtakedown-tests.js`.

**Apply to designs.** The take-down tab's *Apply to column & footing designs* button adds a labelled
"From building" DL case (`source: 'building-takedown'`) to each column type and each single-column footing,
then clears the footings' cached results so they must be re-run. A column type is shared by all its instances,
so it receives the **governing (most loaded) instance**. Combined footings are skipped (assign column loads
manually). Re-applying replaces only that case; hand-entered cases are untouched. The case is DL with the service
load, so the IS 456 gravity combination 1.5(DL+LL) reproduces the factored take-down value; the DL/LL split is not kept.

## RCC Structural Wall Design & Detailing workstation (v2.8)

The **RCC Wall** module is integrated into the existing SteelIQ project state and Building Modeler. It is scoped to **planar RCC structural / special shear-wall legs**; it is not a masonry-wall, retaining-wall, tank-wall or complete multi-web core-design module. Wall schedule geometry/material defaults are shared, while each linked physical Building Modeler wall retains separate factored actions, reinforcement/detailing data and cached results. Physical wall endpoints and storey elevations control linked member length and height. Schedule edits invalidate dependent wall-instance results; project JSON export/import preserves schedules, links and instance-specific data.

The module provides seven workstations:

- **2D Drawings** — full-scale SVG front elevation, reinforcement elevation, wall-thickness section, boundary-element detail and detailed BBS sheet. The drawings use millimetre model coordinates in the shared CAD viewport with grid, pan, zoom, fit, coordinate readout and scale bar. SVG and AutoCAD 2000 DXF (`AC1015`, `$INSUNITS=4`) exports are available. Reinforcement elevation and DXF interrupt distributed bars at openings and show the configured opening trim bars.
- **Actions & Analysis** — editable factored axial load, in-plane shear, in-plane moment and out-of-plane action cases. Loads must be supplied from a separately verified global structural analysis; this module does not generate seismic combinations or calculate building-level actions.
- **Design Checks** — aspect-ratio classification; selected IS 13920:2016 Table 1 distributed steel provisions; minimum special-wall thickness and length/thickness ratio; two-curtain triggers; maximum spacing and longitudinal bar diameter; IS 456 Table 19 / 20 in-plane shear screens; configured boundary steel ratio screens; and a conservative status register. The P–M section algorithm is a screening calculation only, and a passing P–M result is always marked REVIEW.
- **Reinforcement** — editable vertical/horizontal web curtains, boundary longitudinal bars and confinement-tie inputs, opening-edge trim inputs and cover/anchorage assumptions.
- **Detailed BBS** — bar marks, directions/layers, quantities, actual web-bar spacing, cut-length allowances and theoretical d²/162 mass, with CSV and full-size SVG schedule export.
- **3D Assembly** — orbit/pan/zoom Three.js model of segmented concrete around openings, web reinforcement, boundary longitudinal bars, boundary hoops and opening-trim reinforcement. Concrete and steel visibility, concrete transparency and auto-rotation are controllable. A non-WebGL fallback leaves the 2D and calculation workstations usable.
- **Design Report** — input/action summary, material and geometry data, check register, BBS summary and explicit engineering limitations; browser print is available.

**Code basis and use restrictions:** implemented provisions are referenced to IS 456:2000 and IS 13920:2016; externally supplied seismic actions are identified against IS 1893 (Part 1):2025, with IS 16700:2023 included where its building-height/scope provisions apply. The software does not replace controlled BIS copies or check every applicable amendment. IS 13920:2016 requires M20 minimum structural concrete, with M25 in specified taller buildings in Seismic Zones III–V; fire-resistance and IS 456 exposure requirements may demand more. The current module does not collect enough project-wide seismic-zone/building-height/exposure inputs to certify that material-grade condition, so it remains an engineer-review item.

**Known engineering boundaries — not construction approval:** this release does not determine the IS 13920 boundary-element compression-stress trigger or fully design boundary axial capacity/confinement; it does not solve a full Annex A / nonlinear P–M route for flanged or boundary-element sections; it does not model the global 3D lateral system, earthquake combinations, torsion, diaphragm collectors, wall coupling, foundation continuity, drift, wall stability, out-of-plane plate action, construction-joint shear friction, crack-width/serviceability, durability, complete anchorage/development/lap/coupler design, or opening/coupling-beam load redistribution. Core-wall profiles are represented as one planar leg only. Opening trim bars, boundary hoops and all BBS cut lengths are preliminary configured quantities, not a fabrication-approved shop schedule. Every result requires independent checking by a qualified structural engineer against the project model, governing loads, controlled standards/amendments and construction drawings.

Focused verification: `node tests/wall-module-tests.js` (calculation, opening geometry, drawings/DXF, aspect-ratio boundary, BBS and module presence) and `node tests/wall-state-tests.js` (schedule/physical linking, instance isolation, result persistence, export/import and unlinking). Full project regression: `node tests/all.js`.


## Building Modeler — Contextual Engineering Toolbox

The Building Modeler left pane is now a contextual Engineering Toolbox. It hosts the existing live 3D Create & Edit, Snap & Align, View & Display and Load Take-down controls, plus the 2D Draw & Select, Layers & Display and View & Export controls. The central workspace retains the primary workstation tabs and Project Explorer. Selection actions (Duplicate / Delete), placement-point Undo / Cancel, quick structural tool access, grid/storey setup, geometry validation and analytical-model generation are exposed contextually. The 3D construction plane can be hidden independently from physical / analytical / overlay representation. Other module schedule panes remain unchanged.

