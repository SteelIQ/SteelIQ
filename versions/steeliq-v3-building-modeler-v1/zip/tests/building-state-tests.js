/**
 * ProjectState integration checks for the Building Modeler.
 * Run with: node tests/building-state-tests.js
 */
'use strict';

global.window = global;
global.App = { DESIGN_CODES: ['IS 456 : 2000'] };
const memoryStore = new Map();
global.localStorage = { getItem: (key) => memoryStore.has(key) ? memoryStore.get(key) : null, setItem: (key, value) => memoryStore.set(key, value), removeItem: (key) => memoryStore.delete(key) };
require('../core/eventbus.js');
require('../core/storage.js');
require('../modules/column/columnTypes.js');
require('../modules/column/column.js');
require('../modules/stair/stairTypes.js');
require('../modules/stair/stair.js');
require('../modules/building/buildingModel.js');
require('../core/state.js');

const state = global.App.state;
state._scheduleSave = function () {}; // keep this deterministic and filesystem-free
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}

state.load();
state.setModule('building');
check('building module can be selected', state.activeModule === 'building');
state.setBuildingViewMode('overlay');
check('building view preference is stored in project state', state.buildingModel.viewMode === 'overlay');

const model = state.buildingModel;
const gx = model.grids.x[0], gy = model.grids.y[0];
const column = state.addBuildingElement('column', {
  name: 'C-test', x: gx.position, y: gy.position, gridXId: gx.id, gridYId: gy.id,
  baseStoreyId: model.storeys[0].id, topStoreyId: model.storeys[1].id, width: 300, depth: 450,
});
check('building element is added to state', state.buildingModel.physicalElements.some((e) => e.id === column.id));
check('adding a physical element marks analysis stale', state.buildingModel.analytical.status === 'stale');

state.generateBuildingAnalytical();
check('analytical generation sets current status', state.buildingModel.analytical.status === 'current');
check('generated node/member data is attached to project state', state.buildingModel.analytical.nodes.length === 2 && state.buildingModel.analytical.members.length === 1);

state.updateBuildingModel((m) => { m.physicalElements[0].width = 400; });
check('geometry edits update physical model', state.buildingModel.physicalElements[0].width === 400);
check('geometry edits invalidate generated analysis', state.buildingModel.analytical.status === 'stale');
state.undo();
check('undo restores building geometry', state.buildingModel.physicalElements[0].width === 300);
check('undo restores matching analytical state', state.buildingModel.analytical.status === 'current');
state.redo();
check('redo reapplies building geometry', state.buildingModel.physicalElements[0].width === 400);

const exported = JSON.parse(state.exportJSON());
check('project export contains building model schema', exported.buildingModel.schemaVersion === 1);
check('project export contains physical elements', exported.buildingModel.physicalElements.length === 1);
check('project export preserves selected building view', exported.buildingModel.viewMode === 'overlay');
state.importJSON(JSON.stringify({ project: { name: 'Building-only import' }, buildingModel: exported.buildingModel }));
check('building-only import restores building model', state.buildingModel.physicalElements.length === 1);
check('building-only import clears unrelated column schedule', state.columns.length === 0);
check('building-only import clears unrelated staircase schedule', state.stairs.length === 0);

state.deleteBuildingElement(column.id);
check('deleting a building element removes it', state.buildingModel.physicalElements.length === 0);

console.log(`Building Modeler state tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
