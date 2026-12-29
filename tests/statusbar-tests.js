/** Status bar reports every physical family and refreshes on all selection events. */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ui', 'statusbar.js'), 'utf8');
const checks = [
  ['Building Modeler status includes columns, beams, slabs and staircases', ['b.columns', 'b.beams', 'b.slabs', 'b.stairs'].every((v) => src.includes(v))],
  ['Building Modeler status includes walls, footings, levels and grids', ['b.walls', 'b.footings', 'storeys.length', 'grids.x.length', 'grids.y.length'].every((v) => src.includes(v))],
  ['RCC Wall module has its own schedule, linked-instance and selected-element status', src.includes("state.activeModule === 'wall'") && src.includes('state.getWallSummary()') && src.includes('state.selectedWallInstanceId')],
  ['Status refreshes for selection changes in all six structural families', ['column', 'stair', 'beam', 'footing', 'slab', 'wall'].every((family) => src.includes(`'${family}:selected'`) && src.includes(`'${family}:instance-selected'`))],
  ['Building Modeler reports the selected shared physical element', src.includes('state.buildingModel.selectedElementId') && src.includes("'No building element selected'")],
];
for (const [label, ok] of checks) if (!ok) throw new Error(`FAIL: ${label}`);
console.log(`Status bar tests: ${checks.length} passed, 0 failed`);
