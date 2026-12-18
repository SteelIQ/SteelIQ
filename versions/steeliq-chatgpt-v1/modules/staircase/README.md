# Staircase module — planned

This folder reserves the structural-member module location for a future staircase design workflow. It intentionally contains no executable calculation code yet. The current application does not design or certify stairs.

## Planned scope

- Stair configuration: straight flight, dog-legged, open-well, and landing arrangements.
- Geometry: floor-to-floor height, number of risers, riser height, tread/going, flight width, waist thickness, landing dimensions, and support geometry.
- Structural idealisation: supported edges, span direction, continuity, end conditions, and the load path into beams/walls/landings.
- Actions: self-weight, finishes, imposed load, handrail/parapet and other project-specific actions.
- Design: flexure, shear, serviceability, anchorage and detailing under the selected verified code profile.
- Reinforcement: main flight steel, distribution steel, landing reinforcement, top support steel, curtailment and bar shapes.
- Outputs: quantity take-off, BBS, drawings, clash/cover/spacing checks, and calculation report.

## Planned module layout

```text
modules/staircase/
  staircaseTypes.js       configuration / geometry schemas
  staircase.js            model factory and validation
  geometry.js             flight, waist and landing geometry
  loads.js                load derivation and combinations
  design.js               code-based structural checks
  reinforcement.js        bar layout and cutting lengths
  quantity.js             concrete and reinforcement quantities

workspaces/staircase/
  staircasePanel.js       UI and workflow orchestration
  views/                  2D / 3D staircase views
```

The module should reuse the shared project, units, geometry, Design Standards, Price Library, BBS, and report interfaces instead of duplicating them. The analytical idealisation must remain distinct from the visible 3D geometry.

## Entry criteria before implementation

1. Agree the stair types and support conditions to be supported first.
2. Select the governing IS standards and editions, including applicable load and seismic provisions.
3. Implement independently verified worked examples and regression tests before enabling design outputs.
4. Keep unsupported configurations explicitly marked as unsupported; do not substitute a generic simply-supported formula.
