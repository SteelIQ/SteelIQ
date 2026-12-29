/** First-run project must be one connected, usable structural project. */
'use strict';
require('./_bootstrap.js');
require('../core/state.js');

const storageKey = 'sbbs.project';
localStorage.removeItem(storageKey);
const state = global.App.state;
state._scheduleSave = function () {};
state.load();
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.error(`FAIL: ${label}`); }
}
const model = state.buildingModel;
const physical = model.physicalElements || [];
const families = ['column', 'beam', 'footing', 'slab', 'wall', 'stair'];
const definitions = {
  column: state.columns, beam: state.beams, footing: state.footings,
  slab: state.slabs, wall: state.walls, stair: state.stairs,
};
check('first run loads the connected Residential Apartment starter project', /Residential Apartment/i.test(state.project.name));
check('first run opens in Building Modeler', state.activeModule === 'building');
check('starter project contains valid grids and storeys', model.grids && model.grids.x.length >= 2 && model.grids.y.length >= 2 && model.storeys.length >= 3);
check('all six structural design schedules are populated', families.every((family) => definitions[family].length > 0));
check('all six structural families have physical model instances', families.every((family) => physical.some((element) => element.type === family)));
families.forEach((family) => {
  const elements = physical.filter((element) => element.type === family);
  const linked = elements.filter((element) => element.designLinks && element.designLinks[family] && definitions[family].some((item) => item.id === element.designLinks[family]));
  check(`${family} physical instances link to a valid design definition`, elements.length > 0 && linked.length === elements.length);
});
check('registry has a resolvable record for every physical element', physical.length > 0 && physical.every((element) => App.StructuralRegistry.getElement(model, element.id)));
check('starter project does not begin with a stale or dangling selection', !state.getSelection() || (state.getSelection().kind === 'physical' && physical.some((element) => element.id === state.getSelection().id)));
check('starter project contains physical staircases rather than schedule-only stairs', physical.filter((element) => element.type === 'stair').length > 0 && state.stairs.reduce((sum, stair) => sum + (Number(stair.quantity) || 0), 0) === physical.filter((element) => element.type === 'stair').length);
console.log(`First-run onboarding tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
