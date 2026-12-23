/** Project lifecycle and data-rich structural template checks. */
'use strict';
global.window = global;
global.App = { DESIGN_CODES: ['IS 456 : 2000', 'IS 800 : 2007'] };
const memoryStore = new Map();
global.localStorage = {
  getItem: (key) => memoryStore.has(key) ? memoryStore.get(key) : null,
  setItem: (key, value) => memoryStore.set(key, value),
  removeItem: (key) => memoryStore.delete(key),
};
require('./_bootstrap.js');
require('../core/state.js');
require('../modules/building/loadTakedown.js');

const state = global.App.state;
state._scheduleSave = function () {};
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}

const catalogue = App.ProjectTemplates.list();
const ids = catalogue.map((item) => item.id);
check('template catalogue contains the updated high-rise and institutional models', ids.includes('rcc-core-tower-g8') && ids.includes('institutional-block-g4'));
check('legacy empty and small residential templates have been removed', !['empty-building', 'residential-g1', 'residential-g3'].some((id) => ids.includes(id)));

function verifyTemplate(id, expected) {
  const data = App.ProjectTemplates.create(id);
  const model = data.buildingModel;
  const physical = model.physicalElements;
  const count = (type) => physical.filter((element) => element.type === type).length;
  const quantities = (items) => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const typeIds = {
    column: new Set(data.columns.map((item) => item.id)),
    beam: new Set(data.beams.map((item) => item.id)),
    footing: new Set(data.footings.map((item) => item.id)),
    slab: new Set(data.slabs.map((item) => item.id)),
    wall: new Set(data.walls.map((item) => item.id)),
    stair: new Set(data.stairs.map((item) => item.id)),
  };
  check(`${id}: all six module schedules are populated`, data.columns.length > 0 && data.stairs.length > 0 && data.beams.length > 0 && data.footings.length > 0 && data.slabs.length > 0 && data.walls.length > 0);
  check(`${id}: structural grid and level count match the model definition`, model.grids.x.length === 5 && model.grids.y.length === 4 && model.storeys.length === expected.levels && data.templateSummary.bays === '4 × 3');
  check(`${id}: physical element counts match expected complex model`, count('column') === expected.columns && count('beam') === expected.beams && count('footing') === expected.footings && count('slab') === expected.slabs && count('wall') === expected.walls && count('stair') === expected.stairs && physical.length === expected.total);
  check(`${id}: schedule quantities exactly match physical model instances`, quantities(data.columns) === count('column') && quantities(data.beams) === count('beam') && quantities(data.footings) === count('footing') && quantities(data.slabs) === count('slab') && quantities(data.walls) === count('wall') && quantities(data.stairs) === count('stair'));
  check(`${id}: every physical design element links to a live module schedule`, ['column', 'beam', 'footing', 'slab', 'wall', 'stair'].every((type) => physical.filter((element) => element.type === type).every((element) => element.designLinks && typeIds[type].has(element.designLinks[type]))));
  check(`${id}: template IDs are unique across physical elements`, new Set(physical.map((element) => element.id)).size === physical.length);
  check(`${id}: physical grid references point to actual grids`, physical.filter((element) => element.gridXId).every((element) => model.grids.x.some((grid) => grid.id === element.gridXId)) && physical.filter((element) => element.gridYId).every((element) => model.grids.y.some((grid) => grid.id === element.gridYId)));
  check(`${id}: physical materials resolve to the model material catalogue`, physical.every((element) => !element.materialId || model.materials.concrete.some((material) => material.id === element.materialId)) && physical.every((element) => !element.reinforcementMaterialId || model.materials.reinforcement.some((material) => material.id === element.reinforcementMaterialId)));
  check(`${id}: staircase schedules include dog-leg and quarter-turn configurations`, data.stairs.some((stair) => stair.type === 'dogleg') && data.stairs.some((stair) => stair.type === 'quarter'));
  check(`${id}: design code and template metadata are recorded`, data.project.designCode === 'IS 456 : 2000' && data.templateSummary.physicalElements === physical.length && data.templateSummary.modules.length === 6);
  return data;
}

const tower = verifyTemplate('rcc-core-tower-g8', { levels: 11, columns: 200, beams: 279, footings: 20, slabs: 108, walls: 29, stairs: 17, total: 653 });
const institutional = verifyTemplate('institutional-block-g4', { levels: 7, columns: 120, beams: 155, footings: 20, slabs: 60, walls: 17, stairs: 9, total: 381 });
check('template creation returns fresh physical IDs on every call', tower.buildingModel.physicalElements[0].id !== App.ProjectTemplates.create('rcc-core-tower-g8').buildingModel.physicalElements[0].id);

state.createNewProject(tower);
check('loading the complex tower populates every design schedule in project state', state.project.name === tower.project.name && state.columns.length === 3 && state.stairs.length === 3 && state.beams.length === 2 && state.footings.length === 2 && state.slabs.length === 2 && state.walls.length === 3);
check('loading the complex tower rebuilds the physical registry for every modeled element', state.buildingModel.elementRegistry.length === 653);
check('loading the complex tower generates current structural connectivity', state.buildingModel.connectivity && state.buildingModel.connectivity.status === 'current' && state.buildingModel.connectivity.sourceRevision === state.buildingModel.revision);
const firstPhysicalSlab = state.buildingModel.physicalElements.find((element) => element.type === 'slab');
const resolvedPhysicalSlab = firstPhysicalSlab && state.getSlabForPhysicalInstance(firstPhysicalSlab.id);
const edgeBeamIds = resolvedPhysicalSlab && resolvedPhysicalSlab.supports && resolvedPhysicalSlab.supports.edgeBeamIds;
check('physical slab resolves all four edge supports to connected physical beams', !!edgeBeamIds && ['xMinus', 'xPlus', 'yMinus', 'yPlus'].every((edge) => Array.isArray(edgeBeamIds[edge]) && edgeBeamIds[edge].length > 0 && edgeBeamIds[edge].every((id) => state.buildingModel.physicalElements.some((element) => element.id === id && element.type === 'beam'))));
check('column, beam, footing, slab and wall instance data are initialised from schedules', state.buildingModel.physicalElements.filter((item) => item.type === 'column').every((item) => item.instanceLoads && Array.isArray(item.instanceLoads.cases)) && state.buildingModel.physicalElements.filter((item) => item.type === 'beam').every((item) => item.instanceLoads) && state.buildingModel.physicalElements.filter((item) => item.type === 'footing').every((item) => item.footingInstance) && state.buildingModel.physicalElements.filter((item) => item.type === 'slab').every((item) => item.slabInstance) && state.buildingModel.physicalElements.filter((item) => item.type === 'wall').every((item) => item.wallInstance));
const baseColumns = state.buildingModel.physicalElements.filter((item) => item.type === 'column' && state.buildingModel.storeys.find((level) => level.id === item.baseStoreyId)?.shortName === 'FL');
const foundationLinks = state.buildingModel.elementConnections.filter((connection) => connection.type === 'column-footing');
check('each footing has a physical foundation-to-ground-floor column segment', baseColumns.length === 20 && foundationLinks.length === 20);
const foundationLoadResult = App.LoadTakedown.compute(state.buildingModel);
const foundationElements = state.buildingModel.physicalElements.filter((item) => item.type === 'footing');
check('gravity take-down delivers positive column-stack loads to every footing', foundationElements.every((footing) => foundationLoadResult.byElement[footing.id] && foundationLoadResult.byElement[footing.id].factoredKN > 0));
check('the complex template does not report disconnected foundation supports', !foundationLoadResult.warnings.some((warning) => warning.code === 'FOOTING_NO_COLUMN'));

const exported = state.exportJSON();
state.importJSON(exported);
check('project export/import preserves all six module schedules and complex physical geometry', state.columns.length === 3 && state.stairs.length === 3 && state.beams.length === 2 && state.footings.length === 2 && state.slabs.length === 2 && state.walls.length === 3 && state.buildingModel.physicalElements.length === 653);
check('project export/import rebuilds all physical element registry records', state.buildingModel.elementRegistry.length === 653);

state.createNewProject(institutional);
check('institutional template can replace the tower without stale data', state.project.name === institutional.project.name && state.buildingModel.physicalElements.length === 381 && state.beams.length === 2 && state.stairs.length === 3);
state.createNewProject({ project: { name: 'New Empty' }, buildingModel: App.BuildingModel.createDefaultModel() });
check('blank New Project still clears module schedules and physical elements', state.project.name === 'New Empty' && state.columns.length === 0 && state.stairs.length === 0 && state.beams.length === 0 && state.footings.length === 0 && state.slabs.length === 0 && state.walls.length === 0 && state.buildingModel.physicalElements.length === 0);
check('New Project clears selections and undo history', state.selectedId === null && state.selectedStairId === null && !state.canUndo() && !state.canRedo());

console.log(`Project lifecycle and template tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
