# SteelIQ v46 — Contextual Command Properties & 2D Display Inspector

## Purpose
v46 reorganizes Building Modeler settings around the active command. Selecting a modelling command now exposes its settings in the right-side Properties panel rather than leaving command properties spread across the toolbox.

## Right-side command Properties

The contextual inspector switches sections according to the active workspace:

- **Column, Beam, Slab, Wall and Footing:** structural profile, active level, and snap/inference settings.
- **Move:** the optional **Move connected structure** control and snap settings. It remains unchecked by default; ordinary Move continues to affect only the selected element.
- **Guides:** guide count, clear command, selected-guide offset/reference/copy/lock/delete controls, and placement instructions. The Guides command remains in the Create & Edit command grid with its separate accent styling.
- **View & Display:** Construction grid & ground plane visibility.
- **2D Plan:** placement profile/level and display/layer settings, depending on the active plan command/workstation.

Controls are moved as existing DOM nodes into the right panel. They are not cloned, so each ID, event listener and state source remains singular. The command panel has its own scroll region and does not replace the standard element inspector when an element is selected in 2D Draw with the Select tool.

## 2D Display controls

The right-side **2D Display & Layers** section contains:

- CAD grid
- Structural grids master visibility
- Independent X-axis and Y-axis structural grid visibility
- Grid labels
- Element labels
- Slabs
- Footings & piles
- Grid snap
- Object snap

The CAD grid retains its zoom-adaptive major/minor spacing behaviour. The structural-grid master switch gates both axes; switching it off temporarily disables the X/Y controls without clearing their individual checked states. Re-enabling the master restores their previous axis visibility choices.

SVG drawing and DXF export both filter the structural X and Y grid arrays independently. Grid snap and object snap remain distinct settings.

## Visual consistency

The inspector uses fixed label/control columns, consistent row heights, aligned checkbox positions, 2px sharp corners, explicit section spacing, and consistent margins. The construction-grid/ground control uses the same two-column row pattern as the 2D visibility controls. Guide editor inputs and action buttons use consistent spacing and widths.

## Regression

Run:

```bash
node tests/all.js
```

The v46 package adds `tests/command-properties-inspector-tests.js`, which checks the right-side command slots, visibility conditions, alignment rules, Move default, guide controls and actual independent X/Y SVG grid rendering.

See `V46-TEST-RESULTS.txt` for the recorded package verification.
