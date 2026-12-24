# SteelIQ v51 — Column & Staircase Properties Fix

## Column inspector
- Refreshes on column definition updates, undo/redo state changes, linked-instance changes and building updates.
- Defers DOM replacement while a field is focused, then refreshes after focus leaves the inspector.
- Keeps the right-side property group selector and center workstation buttons synchronized.

## Staircase inspector
- Shows selected physical staircase context: schedule type, storey span, floor height, physical ID and instance status.
- Adds Show in 3D and Unlink instance actions, preserving the physical model element on unlink.
- Refreshes on definition and physical-instance updates without interrupting active field entry.
- Disables the property-group selector when no staircase is selected.
- Restores per-instance usage preset and design-code overrides after switching instances.

## Data routing correction
When a physical staircase is selected, `quantity`, `story`, `status` and `type` are schedule-level fields. They now update the shared schedule definition rather than being written to `stairInstance` fields that the inspector did not resolve. Geometry, loads, materials, reinforcement, detailing, usage, design code, name and notes retain per-instance override behavior where supported.

## Layout
Column and Staircase property controls now use consistent shrink-safe sizing. Stair calculation tables scroll horizontally inside the inspector rather than pushing the panel wider.

## Verification
See `V51-TEST-RESULTS.txt` for the complete automated suite and syntax/package checks. Live browser interaction remains separately identified if unavailable.
