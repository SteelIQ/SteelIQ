/** Canonical cross-module selection, link lifecycle and undo/redo consistency. */
'use strict';
global.window = global;
global.App = global.App || {};
require('./_bootstrap.js');
require('../core/state.js');

const state = global.App.state;
state._scheduleSave = function () {};
state.createNewProject(App.ProjectTemplates.create('residential-apartment-g5'));
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.error(`FAIL: ${label}`); }
}
const specs = [
  { family:'column', type:'column', add:()=>state.addColumn({name:'UX-C'}), select:(d,p)=>state.selectColumnInstance(d,p), link:(d,p)=>state.linkBuildingColumn(d,p), unlink:(d,p)=>state.unlinkBuildingColumn(d,p), del:(id)=>state.deleteColumn(id), getDefs:()=>state.columns, alias:'selectedColumnInstanceId' },
  { family:'beam', type:'beam', add:()=>state.addBeam({name:'UX-B'}), select:(d,p)=>state.selectBeamInstance(d,p), link:(d,p)=>state.linkBuildingBeam(d,p), unlink:(d,p)=>state.unlinkBuildingBeam(d,p), del:(id)=>state.deleteBeam(id), getDefs:()=>state.beams, alias:'selectedBeamInstanceId' },
  { family:'footing', type:'footing', add:()=>state.addFooting({name:'UX-F'}), select:(d,p)=>state.selectFootingInstance(d,p), link:(d,p)=>state.linkBuildingFooting(d,p), unlink:(d,p)=>state.unlinkBuildingFooting(d,p), del:(id)=>state.deleteFooting(id), getDefs:()=>state.footings, alias:'selectedFootingInstanceId' },
  { family:'slab', type:'slab', add:()=>state.addSlab({name:'UX-S'}), select:(d,p)=>state.selectSlabInstance(d,p), link:(d,p)=>state.linkBuildingSlab(d,p), unlink:(d,p)=>state.unlinkBuildingSlab(d,p), del:(id)=>state.deleteSlab(id), getDefs:()=>state.slabs, alias:'selectedSlabInstanceId' },
  { family:'wall', type:'wall', add:()=>state.addWall({name:'UX-W'}), select:(d,p)=>state.selectWallInstance(d,p), link:(d,p)=>state.linkBuildingWall(d,p), unlink:(d,p)=>state.unlinkBuildingWall(d,p), del:(id)=>state.deleteWall(id), getDefs:()=>state.walls, alias:'selectedWallInstanceId' },
  { family:'stair', type:'stair', add:()=>state.addStair({name:'UX-ST'}), select:(d,p)=>state.selectStairInstance(d,p), link:(d,p)=>state.linkBuildingStair(d,p), unlink:(d,p)=>state.unlinkBuildingStair(d,p), del:(id)=>state.deleteStair(id), getDefs:()=>state.stairs, alias:'selectedStairInstanceId' },
];

// New and duplicated definitions must enter the canonical selection system.
const createdDefinitions = {};
specs.forEach((spec) => {
  const definition = spec.add();
  createdDefinitions[spec.family] = definition;
  const selected = state.getSelection();
  check(`${spec.family} create updates canonical definition selection`, selected && selected.kind === 'definition' && selected.family === spec.family && selected.id === definition.id);
});
specs.forEach((spec) => {
  const source = createdDefinitions[spec.family];
  const duplicateMethod = `duplicate${spec.family[0].toUpperCase()}${spec.family.slice(1)}`;
  const duplicate = state[duplicateMethod] ? state[duplicateMethod](source.id) : null;
  if (duplicate) {
    const selected = state.getSelection();
    check(`${spec.family} duplicate updates canonical definition selection`, selected && selected.kind === 'definition' && selected.family === spec.family && selected.id === duplicate.id);
  } else {
    check(`${spec.family} duplicate API exists`, false);
  }
});

// Every physical family selection remains the same entity across link and unlink.
specs.forEach((spec) => {
  const definition = createdDefinitions[spec.family];
  const physical = state.buildingModel.physicalElements.find((item) => item.type === spec.type);
  if (!definition || !physical) { check(`${spec.family} test fixture exists`, false); return; }
  const previousDefinitionId = physical.designLinks && physical.designLinks[spec.family];
  if (previousDefinitionId) spec.unlink(previousDefinitionId, physical.id);
  spec.link(definition.id, physical.id);
  const linked = state.getSelection();
  check(`${spec.family} link selects the same physical element globally`, linked && linked.kind === 'physical' && linked.family === spec.family && linked.id === physical.id && linked.definitionId === definition.id);
  check(`${spec.family} link synchronizes the family instance alias`, state[spec.alias] === physical.id);
  let modelerSelectionEvent = false;
  const offModelerSelection = App.bus.on('building:selected', (selectedId) => { if (selectedId === physical.id) modelerSelectionEvent = true; });
  spec.select(definition.id, physical.id);
  offModelerSelection();
  check(`${spec.family} schedule selection cross-highlights its same physical model element`, modelerSelectionEvent && state.getSelection().id === physical.id);
  spec.unlink(definition.id, physical.id);
  const unlinked = state.getSelection();
  check(`${spec.family} unlink preserves physical selection identity`, unlinked && unlinked.kind === 'physical' && unlinked.family === spec.family && unlinked.id === physical.id && unlinked.definitionId === null);
  check(`${spec.family} unlink clears stale family instance alias`, state[spec.alias] === null && state.buildingModel.selectedElementId === physical.id);
  check(`${spec.family} unlink preserves detached design data`, physical.detachedDesignSnapshot && physical.detachedDesignSnapshot.family === spec.family);
});

// Undo/redo must restore links and selection atomically.
const undoBeamDefinition = state.addBeam({name:'UNDO-B'});
const undoBeamElement = state.buildingModel.physicalElements.find((item) => item.type === 'beam' && !(item.designLinks && item.designLinks.beam));
const priorBeamLink = undoBeamElement.designLinks && undoBeamElement.designLinks.beam;
if (priorBeamLink) state.unlinkBuildingBeam(priorBeamLink, undoBeamElement.id);
state.linkBuildingBeam(undoBeamDefinition.id, undoBeamElement.id);
state.deleteBeam(undoBeamDefinition.id);
check('deleting a selected linked beam schedule keeps physical identity selected', state.getSelection().kind === 'physical' && state.getSelection().id === undoBeamElement.id && state.getSelection().definitionId === null);
state.undo();
let currentUndoBeam = state.buildingModel.physicalElements.find((item) => item.id === undoBeamElement.id);
check('undo restores beam schedule link and physical selection', currentUndoBeam.designLinks.beam === undoBeamDefinition.id && state.getSelection().kind === 'physical' && state.getSelection().id === undoBeamElement.id && state.getSelection().definitionId === undoBeamDefinition.id);
state.redo();
currentUndoBeam = state.buildingModel.physicalElements.find((item) => item.id === undoBeamElement.id);
check('redo restores detached physical beam and global selection', currentUndoBeam.designLinks.beam === null && state.getSelection().kind === 'physical' && state.getSelection().id === undoBeamElement.id && state.getSelection().definitionId === null);

// Deleting a Staircase definition must snapshot the deleted definition itself.
const stairDefinition = state.addStair({name:'DELETE-ST'});
const stairPhysical = state.buildingModel.physicalElements.find((item) => item.type === 'stair');
const previousStairLink = stairPhysical.designLinks && stairPhysical.designLinks.stair;
if (previousStairLink) state.unlinkBuildingStair(previousStairLink, stairPhysical.id);
state.linkBuildingStair(stairDefinition.id, stairPhysical.id);
state.deleteStair(stairDefinition.id);
const detachedStair = state.buildingModel.physicalElements.find((item) => item.id === stairPhysical.id);
check('deleting a Staircase definition snapshots the exact deleted definition', detachedStair.stairInstance.definitionSnapshot && detachedStair.stairInstance.definitionSnapshot.id === stairDefinition.id);
check('deleting a selected Staircase definition preserves physical selection identity', state.getSelection().kind === 'physical' && state.getSelection().id === stairPhysical.id && state.getSelection().definitionId === null);

// Invalid selection references are cleared on import and legacy selection is restored safely.
const exported = JSON.parse(state.exportJSON());
exported.selection = { kind:'physical', family:'beam', id:'does-not-exist' };
state.importJSON(JSON.stringify(exported));
check('import rejects a stale physical selection reference', state.getSelection() === null && state.buildingModel.selectedElementId === null);


// The generic inspector link selector must replace a design type atomically,
// preserve one undo step, and copy the schedule's actual beam geometry.
const relinkBeam = state.buildingModel.physicalElements.find((item) => item.type === 'beam' && item.designLinks && item.designLinks.beam);
const previousBeamDefinitionId = relinkBeam && relinkBeam.designLinks && relinkBeam.designLinks.beam || null;
const replacementBeamDefinition = state.addBeam({
  name: 'UX-BEAM-RELINK', profileType: 't-beam',
  geometry: { sectionParameters: { width: 1100, flangeWidth: 1100, webWidth: 320, depth: 720, flangeThickness: 165 } },
});
state.selectBuildingElement(relinkBeam.id);
const historyBeforeAtomicRelink = state._undoStack.length;
state.setBuildingElementDesignLink('beam', relinkBeam.id, replacementBeamDefinition.id);
const relinkedBeam = state.buildingModel.physicalElements.find((item) => item.id === relinkBeam.id);
check('replacing a physical design link is recorded as exactly one undoable operation', state._undoStack.length === historyBeforeAtomicRelink + 1);
check('replacement beam link copies schedule profile and exact section dimensions', relinkedBeam.designLinks.beam === replacementBeamDefinition.id && relinkedBeam.profileType === 't-beam' && relinkedBeam.width === 1100 && relinkedBeam.depth === 720 && relinkedBeam.sectionParameters.webWidth === 320 && relinkedBeam.sectionParameters.flangeThickness === 165);
check('atomic replacement retains the same global physical selection', state.getSelection().kind === 'physical' && state.getSelection().family === 'beam' && state.getSelection().id === relinkBeam.id && state.getSelection().definitionId === replacementBeamDefinition.id);
state.undo();
const undoneRelinkBeam = state.buildingModel.physicalElements.find((item) => item.id === relinkBeam.id);
check('one undo restores the previous beam design link and its geometry', (undoneRelinkBeam.designLinks.beam || null) === previousBeamDefinitionId && state.getSelection().kind === 'physical' && state.getSelection().id === relinkBeam.id);
state.redo();
const redoneRelinkBeam = state.buildingModel.physicalElements.find((item) => item.id === relinkBeam.id);
check('one redo restores the replacement beam design link and schedule geometry', redoneRelinkBeam.designLinks.beam === replacementBeamDefinition.id && redoneRelinkBeam.width === 1100 && redoneRelinkBeam.depth === 720 && state.getSelection().id === relinkBeam.id);


// The shared inspector's atomic link switch works for every remaining family,
// not only Beam. Selection identity must survive undo and redo.
specs.filter((spec) => spec.family !== 'beam').forEach((spec) => {
  const nextDefinition = createdDefinitions[spec.family];
  const physical = state.buildingModel.physicalElements.find((item) => item.type === spec.type && item.designLinks && item.designLinks[spec.family] && item.designLinks[spec.family] !== nextDefinition.id);
  if (!physical) { check(`${spec.family} atomic-link fixture exists`, false); return; }
  const previousDefinition = physical.designLinks[spec.family];
  state.selectBuildingElement(physical.id);
  state.setBuildingElementDesignLink(spec.family, physical.id, nextDefinition.id);
  const afterLink = state.buildingModel.physicalElements.find((item) => item.id === physical.id);
  check(`${spec.family} inspector can replace its linked schedule definition`, afterLink.designLinks[spec.family] === nextDefinition.id && state.getSelection().kind === 'physical' && state.getSelection().id === physical.id);
  state.undo();
  const afterUndo = state.buildingModel.physicalElements.find((item) => item.id === physical.id);
  check(`${spec.family} link replacement undo restores the original link and selected instance`, afterUndo.designLinks[spec.family] === previousDefinition && state.getSelection().kind === 'physical' && state.getSelection().id === physical.id);
  state.redo();
  const afterRedo = state.buildingModel.physicalElements.find((item) => item.id === physical.id);
  check(`${spec.family} link replacement redo restores the new link and selected instance`, afterRedo.designLinks[spec.family] === nextDefinition.id && state.getSelection().kind === 'physical' && state.getSelection().id === physical.id);
});

console.log(`Shared selection consistency tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
