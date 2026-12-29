/** Cross-workstation shared-model contract and staircase instance lifecycle tests. */
'use strict';
global.window = global;
global.App = global.App || {};
require('./_bootstrap.js');
require('../core/state.js');
require('../workspaces/building/buildingPlan2D.js');

const state = global.App.state;
state._scheduleSave = function () {};
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}

const tower = App.ProjectTemplates.create('residential-apartment-g5');
state.createNewProject(tower);
const physicalStairs = state.buildingModel.physicalElements.filter((element) => element.type === 'stair');
check('high-rise template creates real physical staircase instances', physicalStairs.length === 11);
check('every physical staircase links to a live schedule definition', physicalStairs.every((element) => element.designLinks && state.getStair(element.designLinks.stair)));
check('stair schedule quantities reconcile with physical instances', state.stairs.reduce((sum, stair) => sum + stair.quantity, 0) === physicalStairs.length);
check('staircase instances have valid storey spans and per-instance data', physicalStairs.every((element) => {
  const base = state.buildingModel.storeys.find((level) => level.id === element.baseStoreyId);
  const top = state.buildingModel.storeys.find((level) => level.id === element.topStoreyId);
  return base && top && top.elevation > base.elevation && element.stairInstance && element.stairInstance.geometry;
}));
check('structural registry indexes staircase instances with measurements', physicalStairs.every((element) => {
  const record = App.StructuralRegistry.getElement(state.buildingModel, element.id);
  return record && record.type === 'stair' && record.measurements.flightCount > 0 && record.measurements.volume > 0;
}));

const stair = physicalStairs[0];
const definitionId = stair.designLinks.stair;
const definition = state.getStair(definitionId);
state.selectBuildingElement(stair.id);
check('selecting a physical staircase sets the canonical global selection', state.getSelection() && state.getSelection().kind === 'physical' && state.getSelection().id === stair.id);
check('physical stair selection synchronizes the Staircase module alias', state.selectedStairId === definitionId && state.selectedStairInstanceId === stair.id);
const stairBaseLevel = state.buildingModel.storeys.find((level) => level.id === stair.baseStoreyId);
const stairTopLevel = state.buildingModel.storeys.find((level) => level.id === stair.topStoreyId);
const physicalStoreyHeight = Number(stairTopLevel.elevation) - Number(stairBaseLevel.elevation);
check('the resolved Staircase module data uses the physical storey height', state.getSelectedStair().geometry.floorHeight === physicalStoreyHeight);

// Selecting a different family must clear stale family-specific physical IDs.
const beam = state.buildingModel.physicalElements.find((element) => element.type === 'beam');
state.selectBuildingElement(beam.id);
check('cross-family selection clears the old staircase instance selection', state.selectedStairInstanceId === null && state.selectedBeamInstanceId === beam.id);
state.selectStair(definitionId);
check('selecting a schedule definition clears physical selection globally', state.getSelection().kind === 'definition' && state.buildingModel.selectedElementId === null && state.selectedBeamInstanceId === null);
state.selectStairInstance(definitionId, stair.id);
check('selecting an instance from the schedule restores the same physical identity', state.getSelection().id === stair.id && state.buildingModel.selectedElementId === stair.id);

// Per-instance edits must not overwrite the shared schedule definition.
const scheduledLiveLoad = Number(definition.loads.liveLoad);
state.updateSelectedStair(definitionId, { loads: { liveLoad: scheduledLiveLoad + 0.75 } });
check('physical staircase load edits are instance-specific', Number(state.getStair(definitionId).loads.liveLoad) === scheduledLiveLoad && Number(state.getStairForPhysicalInstance(stair.id).loads.liveLoad) === scheduledLiveLoad + 0.75);
const scheduleWaist = Number(definition.geometry.waistThickness);
state.updateSelectedStair(definitionId, { geometry: { waistThickness: scheduleWaist + 10, floorHeight: 9999 } });
check('instance geometry edits preserve shared schedule geometry', Number(state.getStair(definitionId).geometry.waistThickness) === scheduleWaist);
check('physical staircase floor height cannot drift from its storey span', state.getStairForPhysicalInstance(stair.id).geometry.floorHeight === physicalStoreyHeight);

// Identity values are schedule-level fields; they must not disappear into
// stairInstance, where the property inspector does not read them.
const scheduledQuantity = Number(definition.quantity);
const instanceCalculationStatus = stair.stairInstance.status;
state.updateSelectedStair(definitionId, { quantity: scheduledQuantity + 1, story: '2F', status: 'published' });
const resolvedAfterIdentityEdit = state.getStairForPhysicalInstance(stair.id);
check('quantity edited from a linked instance updates the shared staircase schedule', Number(state.getStair(definitionId).quantity) === scheduledQuantity + 1 && Number(resolvedAfterIdentityEdit.quantity) === scheduledQuantity + 1);
check('story edited from a linked instance updates the shared schedule and remains visible', state.getStair(definitionId).story === '2F' && resolvedAfterIdentityEdit.story === '2F');
check('status edited from a linked instance updates the shared schedule', state.getStair(definitionId).status === 'published' && resolvedAfterIdentityEdit.status === 'published');
check('schedule identity values do not overwrite the physical instance calculation status', !Object.prototype.hasOwnProperty.call(stair.stairInstance, 'quantity') && !Object.prototype.hasOwnProperty.call(stair.stairInstance, 'story') && stair.stairInstance.status === instanceCalculationStatus);

state.updateSelectedStair(definitionId, { usage: 'custom', designCode: 'IS 13920 : 2016' });
const resolvedDesignOverrides = state.getStairForPhysicalInstance(stair.id);
check('per-instance occupancy/load preset is restored by the physical staircase resolver', resolvedDesignOverrides.usage === 'custom');
check('per-instance design code is restored by the physical staircase resolver', resolvedDesignOverrides.designCode === 'IS 13920 : 2016');

// A physical position edit invalidates the linked design result and global analytical snapshot.
stair.stairInstance.results = { stale: true };
stair.stairInstance.status = 'current';
const revisionBeforeMove = Number(stair.stairInstance.sourceRevision) || 0;
state.updateBuildingModel((model) => { model.physicalElements.find((element) => element.id === stair.id).x += 125; });
const movedStair = state.buildingModel.physicalElements.find((element) => element.id === stair.id);
check('moving a physical staircase invalidates its design result', movedStair.stairInstance.results === null && movedStair.stairInstance.status === 'not-calculated');
check('moving a physical staircase increments its instance revision', movedStair.stairInstance.sourceRevision > revisionBeforeMove);
check('moving a physical staircase marks analytical data stale', state.buildingModel.analytical.status === 'stale');

// CAD plan geometry must be generated from the same physical element and linked definition.
const planItems = App.BuildingPlan2D.geometryForElement(movedStair, state.buildingModel);
check('2D plan renders a linked staircase footprint', planItems.some((item) => item.layer === 'STAIRS' && item.elementId === stair.id));
check('2D plan renders staircase riser lines and direction', planItems.some((item) => item.layer === 'STAIR_TREADS') && planItems.some((item) => item.layer === 'STAIR_DIRECTION'));
check('staircase 2D geometry exports to dedicated DXF layers', ['STAIRS', 'STAIR_TREADS', 'STAIR_LANDINGS'].every((layer) => App.BuildingPlan2D.dxfFromGeometry(planItems, {x:[],y:[]}, {minX:0,minY:0,maxX:10000,maxY:10000}).includes(layer)));

// The analytical view retains reference geometry but explicitly does not claim stair stiffness.
state.generateBuildingAnalytical();
check('analytical representation retains staircase support references', state.buildingModel.analytical.stairs.length === 11 && state.buildingModel.analytical.stairs.every((item) => item.participation === 'reference-only'));
check('stair support nodes retain their physical element association', state.buildingModel.analytical.stairs.every((item) => item.supportNodes.every((nodeId) => state.buildingModel.analytical.nodes.find((node) => node.id === nodeId)?.physicalElementIds.includes(item.physicalElementId))));

// Unlinking/deleting a schedule must preserve the physical object and its drawable layout snapshot.
const detached = state.addBuildingElement('stair', {
  name: 'ST-DETACHED', x: 12000, y: 12000,
  baseStoreyId: state.buildingModel.storeys[1].id,
  topStoreyId: state.buildingModel.storeys[2].id,
});
state.linkBuildingStair(definitionId, detached.id);
check('an unlinked physical stair can be linked to a schedule', detached.designLinks.stair === definitionId && state.getStairInstances(definitionId).some((item) => item.id === detached.id));
state.unlinkBuildingStair(definitionId, detached.id);
check('unlinking preserves a layout snapshot on the physical staircase', !detached.designLinks.stair && detached.stairInstance.definitionSnapshot && state.getUnlinkedBuildingStairs().some((item) => item.id === detached.id));
const detachedPlan = App.BuildingPlan2D.geometryForElement(detached, state.buildingModel);
check('an unlinked physical staircase remains visible in 2D from its snapshot', detachedPlan.some((item) => item.layer === 'STAIRS' && item.elementId === detached.id));
const beforeDelete = state.buildingModel.physicalElements.length;
state.deleteStair(definitionId);
check('deleting a schedule does not delete its physical stair instances', state.buildingModel.physicalElements.length === beforeDelete && state.getUnlinkedBuildingStairs().some((item) => item.id === stair.id));
check('deleting a selected stair schedule restores a valid global selection', !state.getSelection() || state.getSelection().kind === 'definition' || state.buildingModel.physicalElements.some((item) => item.id === state.getSelection().id));

// Export/import must preserve physical identity, stair links and layout snapshots.
const exported = state.exportJSON();
state.importJSON(exported);
check('export/import preserves stair physical objects and linked definitions', state.buildingModel.physicalElements.filter((element) => element.type === 'stair').length === physicalStairs.length + 1);
check('export/import preserves detached staircase layout snapshots', state.getUnlinkedBuildingStairs().some((element) => element.id === detached.id && element.stairInstance.definitionSnapshot));

console.log(`Shared structural model connectivity tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
