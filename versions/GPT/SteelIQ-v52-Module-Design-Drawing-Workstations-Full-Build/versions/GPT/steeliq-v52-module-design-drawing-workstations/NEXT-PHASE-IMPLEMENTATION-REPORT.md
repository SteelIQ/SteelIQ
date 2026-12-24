# v52 — Module Design / Drawing Workstations

The latest full application version is v52. The six member modules now expose a left-panel Design/Drawing switch. Design keeps each current schedule list and search/add workflow. Drawing hosts the module's existing placement and drawing-view controls, using the same compact command-card language as the Building Modeler Engineering Toolbox. The Building Modeler command-properties inspector remains exclusive to Building mode and cannot overlap the member-module Properties panels. See `V52-MODULE-DESIGN-DRAWING-WORKSTATIONS.md`.

---

# SteelIQ — Next Phase Implementation Report

Build base: `steeliq-v26-wall-alignment-flush-slab-fix.zip`

## Delivered

### 1. Model QA & Integrity workstation

- Added a top-level **Model QA** tab to Building Modeler.
- Reports physical element counts, linked/unlinked design references, missing definitions and missing per-instance data, invalid grid/storey references, dangling connections, connectivity currency, analytical geometry currency, current/missing/stale instance results, slab-analysis readiness and stale Load Take-down data.
- Added Locate actions that switch to the 3D Model and select the affected physical element.
- Added a contextual Engineering Toolbox entry for running the model check.
- Added a scope statement: this is a data-integrity/readiness audit, not structural adequacy, code compliance or global analysis certification.

### 2. Bulk analysis for physical slab instances

- Added `modules/building/bulkSlabAnalysis.js`.
- Every linked physical slab is resolved independently through `ProjectState.getSlabForPhysicalInstance()`.
- Each panel uses its own dimensions, instance loads, supports, reinforcement/detailing, openings and beam-support mapping.
- Added **Analyze all physical slabs** and **Analyze missing / stale** actions in Load Take-down.
- Results are stored per physical slab in one atomic history operation; export/import preserves those results and their input signatures.
- Unsupported loaded edges and panels with openings are explicitly reported.
- Panels with openings keep `openingsConsidered: false`; their edge loads remain withheld from Load Take-down because the current method does not verify opening redistribution.

### 3. Result freshness and invalidation

- Bulk slab analysis tracks an input signature based on the linked schedule, instance data, physical panel geometry/openings and support beam geometry.
- Load Take-down now stores its own input signature, including physical member geometry, connections, element-registry measurements and slab edge-load results.
- The Model QA report can therefore identify a stale saved Load Take-down even when per-instance slab results change without incrementing the physical geometry revision.
- Bulk analysis invalidates the Load Take-down panel's cached preview before rerendering so newly stored slab results are reflected.

### 4. UX and documentation

- Added responsive styling for Model QA metrics, family status (including missing-result counts), readiness indicators and review issues.
- Added issue details for failed/skipped slab instances in the Load Take-down workspace.
- Made the toolbox contextual content include a direct Model QA action.
- Family diagnostics now show current, missing and stale result counts, and flag missing per-instance input records.
- Added contextual toolbox guidance and a direct Run Model Check action for Model QA.

## Verification

- Full automated test suite: **34/34 suites passed**.
- Bulk slab analysis tests: **34 passed**.
- Model audit tests: **12 passed**.
- Workspace QA UI tests: **13 passed**.
- Workspace QA UI tests: **13 passed**.
- JavaScript syntax checked: **148 files**.
- HTML IDs: **394 unique; 0 duplicates**.
- Local HTML asset references: **123 checked; 0 missing**.
- CSS files: **11 checked; 0 brace-balance issues**.
- ZIP archive integrity: checked after packaging.

### Bulk template exercise

| Template | Physical slabs analysed | Failed calculation calls | Unsupported loaded edges | Panels with openings |
|---|---:|---:|---:|---:|
| Residential Apartment G+5 | 72 | 0 | 0 | 13 |
| Commercial Office G+10 | 120 | 0 | 0 | 21 |
| Institutional Campus G+4 | 60 | 0 | 0 | 11 |
| **Total** | **252** | **0** | **0** | **45** |

All 252 panel results were retained individually and remained current after project export/import. Design statuses were not forced to pass: the Residential model reported 71 `review-required` and 1 `checks-failed`; the Commercial and Institutional sample models reported `checks-failed` for all their tested panels. These are template design outcomes requiring engineering review, not application execution failures.

## Engineering scope and limitations

- Slab bulk analysis calls the existing **IS 456 orthogonal strip/coefficient method**. It is not a plate/shell finite-element solver.
- Slab panels with openings are flagged and withheld from gravity load transfer because the current analysis route does not certify load redistribution around openings.
- Load Take-down remains a simplified gravity screening method. It uses simplified beam support and column-stack assumptions and is not a global frame/core solver.
- Model QA checks project data integrity and analysis readiness; it does not certify structural safety, code compliance, member adequacy or global analysis convergence.
- Browser visual QA with live WebGL/3D rendering was not completed in this execution. The source-level, automated and static checks above are verified; final in-browser interaction/visual inspection remains necessary.
