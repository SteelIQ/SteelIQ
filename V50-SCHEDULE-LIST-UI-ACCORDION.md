# SteelIQ v50 — Schedule List UI & Accordion

## Changes
- Kept the 2D Plan Structural Type / Section selector in the left Draw toolbox. It no longer moves into or takes over the right Properties inspector.
- The right Properties inspector remains available during 2D Draw and continues to show selected element properties.
- Added a real expand/collapse accordion to Staircase schedules for physical model instances.
- Standardized Column, Beam, Slab, Footing, RCC Wall and Staircase schedule rows on a collision-proof CSS grid. Name, quantity and actions each have dedicated space.
- Added consistent quantity pills and fixed-size action buttons.
- Standardized selection to a slim left accent border without a filled card background.
- Changed schedule swatches to the compact 8×8 square used by Column.

## Verification
Run `node tests/all.js` for the full regression suite and `node tests/schedule-list-ui-tests.js` for the focused v50 checks.
