# SteelIQ v52 — Module Design / Drawing Workstations

## Left-panel layout

Each member module now has two horizontal, mutually exclusive left-panel views directly below its schedule title:

- **Design** — retains the existing schedule list, search field, add button, quantities, linked-instance accordions and selection behavior.
- **Drawing** — contains the module's existing placement, drawing-view, CAD navigation, visibility and export commands in compact command-style cards.

The switch is available in Column, Staircase, Beam, Footing, Slab and RCC Wall. Each module remembers its last selected left-panel view independently; Design is the default for a first visit.

## Drawing command placement

- **Column:** existing cross-section placement tools (mirror, rotate, reset, cross-tie, outline, ortho and snap controls) are moved from the floating canvas dock into the left Drawing view.
- **Staircase:** the existing Drawing View controls (Section / Plan / Both, flight selector, dimensions and reinforcement mark visibility) are moved into the left Drawing view.
- **Beam:** CAD fit/zoom, grid/axes and SVG/DXF export controls are moved into the left Drawing view.
- **Footing, Slab and RCC Wall:** drawing view selectors plus CAD fit/zoom, grid/axes and export controls are moved into the left Drawing view.

The controls are moved as their original DOM nodes, not cloned. Their IDs, existing event listeners and state handlers remain authoritative. The central drawing canvases and the module's main workspace tabs remain unchanged.

## Properties inspector isolation

The Building Modeler contextual command-properties block supplied by the v51 markup remains in `#panel-right`. It is explicitly scoped to Building mode and is hidden outside that mode. The new Design/Drawing controller only changes descendants of `#panel-left`; it does not move, clone, show or hide member-module Properties inspectors.

## Files added

- `panel/modulePanelViews.js` — builds the six module switches, preserves each view independently, and mounts the existing drawing controls.
- `css/module-panel-views.css` — shared segmented-switch, left command-card and responsive styles.
- `tests/module-design-drawing-workstations-tests.js` — regression checks for module coverage, tool routing, persistence and inspector isolation.

## Verification

See `V52-TEST-RESULTS.txt`. Automated tests and source checks passed. Chromium headless startup timed out in this environment, so live browser layout, visual interaction and WebGL behavior are not claimed as verified.
