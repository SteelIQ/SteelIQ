# SteelIQ v38 — SketchUp-style Inference Guides

This is the v38 development overlay for the v37 SteelIQ repository snapshot. It contains the new pure-geometry inference engine, focused regression tests, and a patch utility that clones the full v37 application into a separate v38 folder and integrates the new code. It does not overwrite v37.

## Implemented inference modes

- Red X-axis and green Y-axis alignment from the latest picked point.
- Parallel inference against existing physical members.
- Perpendicular inference against existing members and the first edge selected in a multi-point placement.
- Finite extension of member supporting lines beyond their endpoints.
- Guide metadata with a label, color and renderable line segments for the 3D viewport.

## Create a full v38 project

Extract the v37 ZIP from the repository, then run:

```bash
node steeliq-v38-sketchup-inference-guides/tools/create-v38.js \
  ./steeliq-v37-next-phase-model-qa-bulk-slab \
  ./steeliq-v38-sketchup-inference-guides-app
```

The patch utility copies every v37 file into a new v38 directory, registers `modules/building/inferenceGuides.js`, patches `workspaces/building/buildingViewport.js` to draw the guides and adds the new test suite. The source v37 folder remains unchanged.

## Tests

```bash
node tests/building-inference-guides-tests.js
```

Focused inference suite: 7 passed, 0 failed. Full application tests and live browser/WebGL validation require the full v37 project copy.

## Delivery limitation

The connected GitHub account rejected repository write operations (HTTP 403). Therefore this overlay is packaged locally and is not represented as a committed or pushed GitHub v38 folder.
