# Staircase module

The staircase module is a separate structural-member model integrated with the existing project state, autosave, undo/redo and project JSON import/export. The module is model-only under `modules/staircase/`; workspace rendering and event wiring are under `workspaces/staircase/`.

## Supported arrangements

- Straight flight
- Quarter-turn / L-shaped
- Dog-legged / half-turn
- Open-well / half-turn
- Three-flight
- Bifurcated
- Winder
- Spiral
- Helical
- Circular / curved
- Cantilever steps

The type catalogue drives arrangement metadata and default flight counts. All arrangements expose geometry inputs, quantity take-off, a developed side-section SVG and BBS rows. Winder turns replace the intermediate landing in the take-off and retain a configurable winder-step count, but arrangement-specific plan geometry is not fully modelled for every type: winder tapers, open-well plan geometry, bifurcated branch geometry and turning plans are labelled as plan-level limitations. Curved main bar lengths use a walkline helix estimate. Cantilever stairs use individual tread-block quantity and grouped step-family root-bar BBS estimates.

## Model data

Persisted geometry is in integer-style millimetre inputs (`geometry.*Mm`). The model stores:

- `type`, `quantity`, `story`, `designCode`
- `geometry`: floor rise, riser count, going, flight width, waist/landing thickness and length, well width, curved radii/sweep, winder count, cantilever projection
- `materials`: concrete grade, reinforcement grade, concrete unit weight
- `supports`: end-condition idealisation, support types, anchorage lengths and support width
- `loads`: finishes, additional dead load, imposed load, railing line load and railed edges
- `reinforcement`: cover, diameters, spacing, support bars, landing bars, hook allowance and explicit lap allowance

## Implemented calculations

`geometry.js` derives riser height, flight riser/tread splits, developed runs, slope lengths/angles and RCC concrete quantities for waist slab, step concrete and intermediate landings. Cantilever steps are measured as individual tread blocks without a continuous waist slab.

`loads.js` derives flight gravity loading from waist self-weight, step concrete, finishes, additional dead load, railing line load and imposed load. It reports a factored `1.5(D + L)` strip action using a simply-supported or cantilever idealisation. This is a preliminary one-way flight calculation; it does not analyse the supporting beams/walls, landing load sharing or the global building frame.

`design.js` contains a limited singly-reinforced one-way waist-slab flexural screen and reinforcement-spacing/minimum-steel screens for supported straight / quarter-turn / dog-legged / open-well / three-flight arrangements under the IS 456 profile. The implementation does not constitute full IS 456 compliance. It explicitly withholds code pass/fail results for spiral/helical/circular, winder, bifurcated and cantilever-step arrangements, as well as unsupported code profiles. Continuous support results are indicative only.

`reinforcement.js` creates mark-based BBS rows for flight main bars, distribution bars, top support bars and intermediate landing bars; curved and cantilever arrangements have their own estimated main-bar rows. Unit mass uses `d²/162 kg/m`. Cutting length includes explicit user-entered anchorage, hook and lap allowances only; it does not silently invent development length, bend-radius deductions, curtailment or splice details.

`workspaces/staircase/views/staircaseSectionView.js` renders a responsive developed longitudinal side section as SVG with a hatched concrete fill, step outline, waist/landing concrete, main-bar line, distribution-bar section markers, supports, overall run/rise dimensions and SVG export. For turning plans it shows a developed flight sequence, not the actual plan turn; curved arrangements are shown developed along the walkline.

## Workstations

1. Geometry
2. Loads & supports
3. Reinforcement
4. Design checks
5. BBS & quantities
6. Cross-section

The staircase BBS is displayed in its own workspace. Existing column BBS behaviour is unchanged.

## Engineering limitations

This module is an engineering calculator/workflow, not an independently validated analysis package or design certificate. Before using outputs for construction, a qualified structural engineer must verify the adopted code edition and amendments, imposed loads, load combinations, flight and landing support model, shear and deflection, flexural capacity, anchorage/development, support-beam/wall reactions, torsion, seismic detailing, openings, congestion and actual bar shapes. Curved, winder and branching stair geometries require a dedicated plan and structural analysis model before their design checks can be enabled.
