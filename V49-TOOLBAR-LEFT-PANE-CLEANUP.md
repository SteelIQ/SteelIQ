# SteelIQ v49 — Main Toolbar & Schedule Pane Cleanup

Base: SteelIQ v48 Level-Aware Structural Modelling.

## Changes

- Removed the module-specific New Column / New Beam / New Slab / New Footing / New RCC Wall / New Staircase action from the visible main toolbar.
- Preserved the existing action target and Ctrl+N behavior for compatibility; creation remains available through each module's own schedule Add control and the Building Modeler Command tools.
- Reset browser-default list margins and left indentation on Column, Staircase, Beam, Footing, Slab and RCC Wall schedule roots. This removes the unexplained left gutter caused by default `<ul>` spacing and lets schedule rows use the left pane width consistently.
- Kept duplicate/delete toolbar actions and all module-specific schedule commands intact.

## Verification

Run `node tests/all.js` from this version folder.
Run `node --check` against every JavaScript file.
