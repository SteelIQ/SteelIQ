# SteelIQ v26 — Functional Audit & Fix Report

Date: 23 December 2026  
Base: `steeliq-v26-connected-workspace-ux-hotfix.zip`

## Scope

Reviewed the existing application architecture and exercised the G+8 RCC Core Tower project through the browser-facing application. The review covered project templates, the shared structural registry, module/physical-instance selection, 2D plan selection, analytical representation generation, load take-down, staircase creation, module workstation navigation, project JSON round-tripping, and responsive panel behavior.

## Changes in this build

### 1. Corrected foundation-to-column continuity in the supplied project templates

The previous G+8 and G+4 templates started their physical column segments at Ground Floor even though footings were placed at Foundation Level. That left all 20 footings without a connected column base in the model connectivity graph.

The templates now generate the missing Foundation-to-Ground-Floor column segments. Updated physical counts are:

| Family | G+8 | G+4 |
|---|---:|---:|
| Columns | 200 | 120 |
| Beams | 279 | 155 |
| Footings | 20 | 20 |
| Slabs | 108 | 60 |
| RCC walls | 29 | 17 |
| Staircases | 17 | 9 |
| **Total physical elements** | **653** | **381** |

All 20 footings in both templates now have a physical column-footing connection and receive a positive gravity load in the current screening take-down calculation.

### 2. Connected slab edge loads to physical supporting beams

The audit found that physical slab analysis returned edge-load proposals without physical supporting beam IDs. The load take-down therefore warned `SLAB_EDGE_UNSUPPORTED` and correctly refused to transfer the loads.

The updated workflow now:

- Resolves a physical slab's four boundary edges against the live `beam-slab` connectivity graph.
- Preserves explicit user-assigned edge-beam mappings; inferred mappings only fill unassigned edges.
- Supports an edge made from multiple collinear beam segments when those segments cover the full edge without gaps or overlapping ambiguity.
- Carries the resolved physical beam IDs into the slab analysis edge-load results.
- Transfers each supported edge line load to the corresponding beam instances and records the slab source in the beam's derived-load breakdown.
- Keeps an unsupported-edge warning when the full edge cannot be mapped safely.

### 3. Other integration and usability fixes retained in this build

- Physical staircase creation remains accessible from Create & Edit and the Elements pane.
- Staircase creation opens one dialog and creates one linked physical element.
- Project JSON export/import preserves a newly created physical staircase, its registry entry and schedule link.
- Central workspace and toolbox commands use delegated event handling to avoid duplicate action execution.
- Responsive left/right panel drawers were checked at tablet and phone viewport widths.
- Existing connected selection, module-aware inspector, Visual Load revision tracking and project-explorer behavior were retained.

## Verification results

### Automated project tests

`node tests/all.js` — **31/31 suites passed** after the changes.  
The Load Take-down suite now has 18 passing checks; project lifecycle/template checks have 36 passing checks.

### Browser functional audit

Headless Chromium audit — **30/30 checks passed** with no uncaught JavaScript exceptions and no browser console errors in the exercised workflows.

The audit checked:

- G+8 template load and all 653 physical objects.
- Registry and live design-link resolution for all six structural families.
- 20 foundation connections and positive footing gravity loads.
- Project Explorer, inspector and 2D plan cross-selection.
- Analytical representation generation (nodes, members, shells and stair references).
- Physical slab edge mapping to connected beam instances.
- Slab-edge loads appearing in the derived-load source records of the four mapped beams.
- Current/stale Load Take-down revision tracking.
- Physical staircase creation and JSON export/import round-trip.
- Workstation switching across Column, Staircase, Beam, Footing, Slab and RCC Wall.
- Responsive panel behavior at 1024, 768, 390 and 320 CSS pixels.

### Module workflow smoke checks

In the isolated browser harness, the callable workflow entry points ran without throwing for:

- Column calculation checks and BBS schedule generation.
- Beam analysis, design and BBS generation.
- Footing design and BBS generation.
- Slab analysis, design and BBS generation.
- RCC Wall design and BBS generation.
- Staircase calculation summary.

A second pass exercised Beam, Footing, Slab and RCC Wall against selected physical instances and confirmed their results were stored on the selected physical instance, rather than leaking into another instance. Staircase calculations also resolved the selected physical staircase instance.

## Known limitations — not represented as passing

1. **Not a global structural solver.** The current analytical representation is model geometry, not a complete global stiffness solution. The current gravity take-down is explicitly a screening method: simply-supported beam reactions, pin-ended column stacks, factored gravity loads, and no frame continuity, moment transfer, lateral distribution, dynamic response or global second-order analysis.
2. **All physical slab instances still need analysis.** In the browser verification, one physical slab instance was analysed and its four edge loads transferred correctly. The other 107 G+8 slab instances correctly remained `SLAB_NOT_ANALYSED` until their own instance-specific analysis results are calculated. The application does not batch-analyse all physical slab instances as part of this change.
3. **Template designs are not pre-approved.** In the tested example definitions, some footing, slab and wall design checks returned `checks-failed`. For example, the tested footing's service bearing demand exceeded its entered allowable pressure; the tested slab's supplied reinforcement was below the calculated requirement; and the tested wall failed a vertical-to-horizontal steel relationship check. These outcomes were retained as warnings/failures and were not suppressed by changing the sample data.
4. **Some calculations remain deliberately scoped.** Module reports themselves identify limitations such as one-plane beam analysis, simplified slab panel/edge-load methods, footing screening checks and incomplete wall/global seismic checks. These require independent engineering validation and, where necessary, further implementation.
5. **3D WebGL and PDF/Excel export are not fully covered by this browser harness.** The isolated browser audit inlined local CSS/JavaScript and omitted external CDN scripts. The application currently loads Three.js/OrbitControls, jsPDF and SheetJS from CDNs; these features require network access and were not claimed as browser-verified here.
6. **Persistence is browser-local.** The app stores project data in browser storage. This is not cloud synchronization, a multi-user project database or a managed backup service.

## Engineering use note

The audit establishes application-level workflow behavior and data continuity for the tested cases. It is not a structural design certification, code compliance certificate or approval for construction. Independently verify all actions, geometry, load paths, code editions/amendments, analysis assumptions, reinforcement detailing and outputs before engineering issue.
