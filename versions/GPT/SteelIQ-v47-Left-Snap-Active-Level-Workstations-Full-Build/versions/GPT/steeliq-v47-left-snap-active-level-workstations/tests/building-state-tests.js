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
require('../modules/structural/structuralTypes.js');
require('../modules/column/column.js');
require('../modules/stair/stairTypes.js');
require('../modules/stair/stair.js');
require('../modules/stair/stairGeometry.js');
require('../modules/building/buildingModel.js');
require('../modules/building/structuralRegistry.js');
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
check('new physical element is registered by its stable ID', state.buildingModel.elementRegistry.some((e) => e.id === column.id && e.physicalElementId === column.id));
check('column geometry measurements are derived in the registry', state.buildingModel.elementRegistry.find((e) => e.id === column.id).measurements.height === 3000);

const beam = state.addBuildingElement('beam', { name: 'B-test', start: {x:0,y:0,z:3000}, end: {x:4000,y:0,z:3000}, width:230, depth:450, levelStoreyId:model.storeys[1].id });
check('beam is registered', state.buildingModel.elementRegistry.some((e) => e.id === beam.id));
check('beam-column endpoint connectivity is detected', state.buildingModel.elementConnections.some((c) => c.type === 'beam-column' && (c.fromElementId === column.id || c.toElementId === column.id)));
check('beam C2C measurement is available', state.buildingModel.elementRegistry.find((e) => e.id === beam.id).measurements.c2c === 4000);

const columnRecord = state.buildingModel.elementRegistry.find((e) => e.physicalElementId === column.id);
check('column registry derives a section area from the shared profile definition', columnRecord.measurements.sectionArea === 300 * 450);
const beamRecord = state.buildingModel.elementRegistry.find((e) => e.physicalElementId === beam.id);
check('beam registry derives volume from the shared section area', beamRecord.measurements.volume === 4000 * 230 * 450 / 1e9);

state.updateBuildingModel((m) => { m.manualConnections = [{ id: 'manual-test', key: [column.id, beam.id].sort().join('|') + '|supports', fromElementId: column.id, toElementId: beam.id, type: 'supports', source: 'manual' }]; });
check('manual connection overrides are retained by connectivity rebuild', state.buildingModel.elementConnections.some((c) => c.id === 'manual-test' && c.source === 'manual'));
check('registry refreshes after model mutation', state.buildingModel.connectivity.sourceRevision === state.buildingModel.revision);
state.generateBuildingAnalytical();
check('analytical generation sets current status', state.buildingModel.analytical.status === 'current');
check('generated node/member data is attached to project state', state.buildingModel.analytical.nodes.length >= 2 && state.buildingModel.analytical.members.length === 2);

state.updateBuildingModel((m) => { m.physicalElements.find((e) => e.id === column.id).width = 400; });
check('geometry edits update physical model', state.buildingModel.physicalElements.find((e) => e.id === column.id).width === 400);
check('geometry-only mutations synchronize the shared profile dimension snapshot', state.buildingModel.physicalElements.find((e) => e.id === column.id).sectionParameters.length === 400);
check('geometry edits invalidate generated analysis', state.buildingModel.analytical.status === 'stale');
state.undo();
check('undo restores building geometry', state.buildingModel.physicalElements.find((e) => e.id === column.id).width === 300);
check('undo restores matching analytical state', state.buildingModel.analytical.status === 'current');
state.redo();
check('redo reapplies building geometry', state.buildingModel.physicalElements.find((e) => e.id === column.id).width === 400);

const exported = JSON.parse(state.exportJSON());
check('project export schema is current (v7, includes slabs, stairs and RCC walls)', exported.schemaVersion === 7);
check('project export contains building model schema', exported.buildingModel.schemaVersion === 5);
check('project export contains physical elements', exported.buildingModel.physicalElements.length === 2);
check('project export preserves registry references', exported.buildingModel.elementRegistry.length === 2);
check('project export preserves selected building view', exported.buildingModel.viewMode === 'overlay');
state.importJSON(JSON.stringify({ project: { name: 'Building-only import' }, buildingModel: exported.buildingModel }));
check('building-only import restores building model', state.buildingModel.physicalElements.length === 2);
check('import rebuilds registry and connectivity', state.buildingModel.elementRegistry.length === 2 && state.buildingModel.connectivity.status === 'current');
check('building-only import clears unrelated column schedule', state.columns.length === 0);
check('building-only import clears unrelated staircase schedule', state.stairs.length === 0);

state.deleteBuildingElement(column.id);
check('deleting a building element removes it', state.buildingModel.physicalElements.length === 1);
check('deleting an element removes stale registry references', !state.buildingModel.elementRegistry.some((e) => e.id === column.id));

console.log(`Building Modeler state tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
