# SteelIQ v45 — Selected-element Move Scope Fix

## Bug addressed
In v44, Move defaulted to the complete connected analytical component. In a connected building frame that can be most or all of the model, so dragging one picked member moved the entire building.

## v45 behaviour
- Move now affects only the picked physical element by default.
- The optional **Move connected structure** checkbox is unchecked by default and clearly warns that it may move all connected members.
- Move scope is resolved through `BuildingModel.getMoveElementIds(...)`, so the policy is centralized and covered by regression tests.
- Preview text, button title and completion toast report the actual move scope.
- v44 remains unchanged; v45 is a new folder.

## Verification
See `V45-TEST-RESULTS.txt` for the test run performed for this package. Browser/WebGL interaction is not claimed unless separately tested.
