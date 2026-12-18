# Staircase workspace

The staircase workspace is registered as its own workspace tab and navigation-rail module. It provides Geometry, Loads & Supports, Reinforcement, Design Checks, BBS & Quantities, and Cross-section workstations. It uses `App.state.staircases` and persists with the existing project autosave / JSON import-export path.

`staircasePanel.js` is the workflow UI. `views/staircaseSectionView.js` generates the developed side-section SVG. The existing column cross-section and column BBS workspaces remain separate.
