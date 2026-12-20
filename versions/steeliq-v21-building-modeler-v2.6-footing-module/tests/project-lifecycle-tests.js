/** Project lifecycle and built-in structural template checks. */
'use strict';
global.window = global;
global.App = { DESIGN_CODES: ['IS 456 : 2000', 'IS 800 : 2007'] };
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
require('../modules/building/projectTemplates.js');
require('../modules/building/structuralRegistry.js');
require('../core/state.js');

const state = global.App.state;
state._scheduleSave = function () {};
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}

const empty = App.ProjectTemplates.create('empty-building', 'Fresh Project');
check('empty template has a project name', empty.project.name === 'Fresh Project');
check('empty template has the starter grids and storeys', empty.buildingModel.grids.x.length === 3 && empty.buildingModel.grids.y.length === 3 && empty.buildingModel.storeys.length === 2);
check('empty template starts without design schedules or physical elements', empty.columns.length === 0 && empty.stairs.length === 0 && empty.buildingModel.physicalElements.length === 0);

const g1 = App.ProjectTemplates.create('residential-g1', 'Residential G+1');
const g1Elements = g1.buildingModel.physicalElements;
check('G+1 template creates one shared column design type and a staircase schedule', g1.columns.length === 1 && g1.columns[0].name === 'C1' && g1.stairs.length === 1);
check('column schedule quantity matches the generated storey-segment instances', g1.columns[0].quantity === 18);
check('G+1 template creates separate stacked physical columns at each grid intersection', g1Elements.filter((e) => e.type === 'column').length === 18);
check('G+1 physical columns link back to the shared C1 design definition', g1Elements.filter((e) => e.type === 'column').every((e) => e.designLinks.column === g1.columns[0].id));
check('G+1 template creates isolated footings', g1Elements.filter((e) => e.type === 'footing').length === 9);
check('G+1 template creates beams and slab panels at both elevated floors', g1Elements.filter((e) => e.type === 'beam').length === 24 && g1Elements.filter((e) => e.type === 'slab').length === 8);
check('template IDs are unique across all physical elements', new Set(g1Elements.map((e) => e.id)).size === g1Elements.length);
check('template grid references point to actual model grids', g1Elements.filter((e) => e.gridXId).every((e) => g1.buildingModel.grids.x.some((g) => g.id === e.gridXId)) && g1Elements.filter((e) => e.gridYId).every((e) => g1.buildingModel.grids.y.some((g) => g.id === e.gridYId)));

const g3 = App.ProjectTemplates.create('residential-g3', 'Residential G+3');
check('G+3 template creates five levels', g3.buildingModel.storeys.length === 5);
check('G+3 template creates four storey segments per grid column', g3.buildingModel.physicalElements.filter((e) => e.type === 'column').length === 36);
check('G+3 template has more model elements than G+1', g3.buildingModel.physicalElements.length > g1Elements.length);
check('template builds return fresh physical element IDs', g1Elements[0].id !== App.ProjectTemplates.create('residential-g1').buildingModel.physicalElements[0].id);

state.load();
state.createNewProject({ project: { name: 'New Empty' }, buildingModel: App.BuildingModel.createDefaultModel() });
check('New Project replaces the project name and switches to Building Modeler', state.project.name === 'New Empty' && state.activeModule === 'building');
check('New Project clears all design schedules and model elements', state.columns.length === 0 && state.stairs.length === 0 && state.buildingModel.physicalElements.length === 0);
check('New Project clears schedule selections and undo history', state.selectedId === null && state.selectedStairId === null && !state.canUndo() && !state.canRedo());

state.createNewProject(g1);
check('loading a template installs all project datasets into state', state.project.name === 'Residential G+1' && state.columns.length === 1 && state.stairs.length === 1 && state.buildingModel.physicalElements.length === g1Elements.length);
check('loading a template rebuilds the structural registry', state.buildingModel.elementRegistry.length === g1Elements.length);
check('loading a template generates current connectivity references', state.buildingModel.connectivity && state.buildingModel.connectivity.sourceRevision === state.buildingModel.revision);
check('template has automatically detected beam-to-column connections', state.buildingModel.elementConnections.some((connection) => connection.type === 'beam-column'));
check('template retains a physical-to-design link for every schedule instance', state.buildingModel.physicalElements.filter((element) => element.type === 'column').every((element) => element.designLinks.column === state.columns[0].id));

// Regression: a valid saved project with an intentionally empty column array
// must remain empty after reload instead of being seeded with demonstration C1/C2.
const savedEmpty = {
  project: { name: 'Persisted Empty' }, columns: [], selectedId: null, selectedColumnInstanceId: null,
  stairs: [], selectedStairId: null, activeModule: 'building',
  buildingModel: App.BuildingModel.createDefaultModel(),
};
memoryStore.set('sbbs.project', JSON.stringify(savedEmpty));
state._scheduleSave = function () {};
state.load();
check('reloading a saved empty schedule does not re-seed sample C1/C2 columns', state.project.name === 'Persisted Empty' && state.columns.length === 0);
check('reloaded empty project retains the Building Modeler active module', state.activeModule === 'building');

console.log(`Project lifecycle tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
