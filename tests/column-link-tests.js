/**
 * Column schedule <-> physical Building Modeler linkage tests.
 * Run with: node tests/column-link-tests.js
 */
'use strict';

global.window = global;
global.App = { DESIGN_CODES: ['IS 456 : 2000'] };
const memoryStore = new Map();
global.localStorage = {
  getItem: (key) => memoryStore.has(key) ? memoryStore.get(key) : null,
  setItem: (key, value) => memoryStore.set(key, value),
  removeItem: (key) => memoryStore.delete(key),
};
require('../core/eventbus.js');
require('../core/storage.js');
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/column/column.js');
require('../modules/stair/stairTypes.js');
require('../modules/stair/stair.js');
require('../modules/building/buildingModel.js');
require('../modules/building/structuralRegistry.js');
require('../core/state.js');

const state = global.App.state;
state._scheduleSave = function () {};
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}

state.load();
const definition = state.columns[0];
const model = state.buildingModel;
const gxA = model.grids.x[0], gxB = model.grids.x[1], gy1 = model.grids.y[0];
const gf = model.storeys[0], ff = model.storeys[1];
const physicalA1 = state.addBuildingElement('column', {
  name: 'COL-01', x: gxA.position, y: gy1.position,
  gridXId: gxA.id, gridYId: gy1.id,
  baseStoreyId: gf.id, topStoreyId: ff.id, width: 200, depth: 200,
});
const physicalB1 = state.addBuildingElement('column', {
  name: 'COL-02', x: gxB.position, y: gy1.position,
  gridXId: gxB.id, gridYId: gy1.id,
  baseStoreyId: gf.id, topStoreyId: ff.id, width: 250, depth: 250,
});

check('new physical column gets a per-instance load container', Array.isArray(physicalA1.instanceLoads.cases));
state.linkBuildingColumn(definition.id, physicalA1.id);
check('first physical column links to the selected schedule definition', physicalA1.designLinks.column === definition.id);
check('schedule definition can list its linked physical instance', state.getColumnInstances(definition.id).some((item) => item.id === physicalA1.id));
check('grid position name resolves X/Y grid labels as A1', App.StructuralRegistry.gridPositionName(model, physicalA1) === 'A1');
check('instance display name combines definition and grid position', App.StructuralRegistry.instanceName(model, definition.name, physicalA1) === 'C1 - A1');
check('registry exposes linked schedule ID and type name', (() => {
  const row = App.StructuralRegistry.getElement(model, physicalA1.id);
  return row && row.designDefinitionId === definition.id && row.designTypeName === 'C1' && row.positionName === 'A1';
})());
check('linking synchronizes physical section envelope from schedule type', physicalA1.width === 600 && physicalA1.depth === 300);

state.linkBuildingColumn(definition.id, physicalB1.id);
check('one schedule definition can link multiple physical instances', state.getColumnInstances(definition.id).length === 2);
check('second instance receives its own independent load container', physicalA1.instanceLoads !== physicalB1.instanceLoads && physicalB1.instanceLoads.cases.length === 0);
physicalA1.instanceLoads.cases.push({ name: 'DL', P: 450 });
check('instance load cases remain individual and do not leak to sibling columns', physicalB1.instanceLoads.cases.length === 0);

check('individual instance can be selected under its schedule definition', state.selectColumnInstance(definition.id, physicalA1.id) && state.selectedColumnInstanceId === physicalA1.id);
state.updateColumn(definition.id, { geometry: { width: 350, length: 650 } });
check('design section changes synchronize to all linked physical columns', physicalA1.width === 650 && physicalA1.depth === 350 && physicalB1.width === 650 && physicalB1.depth === 350);
check('section sync invalidates generated analytical results', state.buildingModel.analytical.status === 'stale');

check('a physical instance cannot silently be linked to a different schedule type', (() => {
  const other = state.addColumn({ name: 'C3', type: 'square' });
  try { state.linkBuildingColumn(other.id, physicalA1.id); return false; }
  catch (error) { return /already linked/i.test(error.message); }
})());

check('unlink removes only the schedule relationship', state.unlinkBuildingColumn(definition.id, physicalB1.id) && !physicalB1.designLinks.column && state.buildingModel.physicalElements.includes(physicalB1));
check('unlinked physical column appears in unlinked candidate list', state.getUnlinkedBuildingColumns().some((item) => item.id === physicalB1.id));
state.linkBuildingColumn(definition.id, physicalB1.id);
state.undo();
check('undo restores the previous unlinked instance state', !state.buildingModel.physicalElements.find((item) => item.id === physicalB1.id).designLinks.column && state.getColumnInstances(definition.id).length === 1);

const exported = JSON.parse(state.exportJSON());
check('export retains physical schedule links', exported.buildingModel.physicalElements.filter((item) => item.designLinks && item.designLinks.column === definition.id).length === 1);
check('export retains separate per-instance load cases', exported.buildingModel.physicalElements.find((item) => item.id === physicalA1.id).instanceLoads.cases[0].P === 450);

console.log(`Column link tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
