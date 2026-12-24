'use strict';
require('./_bootstrap.js');
require('../modules/slab/slabAnalysis.js');
require('../core/state.js');
require('../modules/building/bulkSlabAnalysis.js');
require('../modules/building/loadTakedown.js');
require('../modules/building/modelAudit.js');

const state = global.App.state;
state._scheduleSave = function () {};
let pass = 0, fail = 0;
const check = (label, condition) => { if (condition) pass += 1; else { fail += 1; console.log('FAIL: ' + label); } };

state.createNewProject(App.ProjectTemplates.create('residential-apartment-g5'));
let report = App.ModelAudit.audit(state);
check('audit reports physical element totals for all six families', Object.keys(report.families).length === 6 && report.totalElements > 100);
check('audit returns severity counters and a scope limitation', Number.isInteger(report.counts.error) && Number.isInteger(report.counts.warning) && report.scope.includes('does not certify structural safety'));
check('audit recognises analytical geometry as not yet generated/current', ['not-generated', 'stale'].includes(report.analytical.status));

const physical = state.buildingModel.physicalElements;
const target = physical.find((element) => element.type === 'beam');
state.buildingModel.physicalElements.find((element) => element.id === target.id).designLinks.beam = 'missing-beam-definition';
report = App.ModelAudit.audit(state);
check('missing design definition is reported against its physical element', report.issues.some((issue) => issue.code === 'MISSING_DESIGN_DEFINITION' && issue.elementId === target.id && issue.severity === 'error'));

const slab = physical.find((element) => element.type === 'slab');
const definitionId = slab.designLinks.slab;
state.buildingModel.physicalElements.find((element) => element.id === slab.id).designLinks.slab = null;
report = App.ModelAudit.audit(state);
check('unlinked physical slab is reported as a warning', report.issues.some((issue) => issue.code === 'UNLINKED_PHYSICAL_ELEMENT' && issue.elementId === slab.id));
check('family roll-up counts unlinked slabs', report.families.slab.unlinked >= 1);
const wallPhysical = physical.find((element) => element.type === 'wall');
state.buildingModel.physicalElements.find((element) => element.id === wallPhysical.id).wallInstance = null;
report = App.ModelAudit.audit(state);
check('missing physical instance input data is reported as a repairable integrity warning', report.issues.some((issue) => issue.code === 'INSTANCE_DATA_MISSING' && issue.elementId === wallPhysical.id) && report.families.wall.resultMissing >= 1);

// Restore the state through project import to avoid leaking intentionally broken data.
state.createNewProject(App.ProjectTemplates.create('institutional-campus-g4'));
report = App.ModelAudit.audit(state);
check('audit remains stable for a different connected template', report.totalElements > 100 && Object.values(report.families).every((family) => family.total >= 0));

// The saved gravity-load result must become stale when slab analysis results
// change, even though storing those per-instance results does not increment the
// physical geometry revision.
state.createNewProject(App.ProjectTemplates.create('residential-apartment-g5'));
App.LoadTakedown.apply(state.buildingModel);
let loadAudit = App.ModelAudit.audit(state);
check('fresh load take-down signature is not reported stale', !loadAudit.issues.some((issue) => issue.code === 'LOAD_TAKEDOWN_STALE'));
App.BulkSlabAnalysis.run(state);
loadAudit = App.ModelAudit.audit(state);
check('load take-down becomes stale when slab results change without a geometry revision', loadAudit.issues.some((issue) => issue.code === 'LOAD_TAKEDOWN_STALE'));
App.LoadTakedown.apply(state.buildingModel);
loadAudit = App.ModelAudit.audit(state);
check('recalculated load take-down clears the stale-result warning', !loadAudit.issues.some((issue) => issue.code === 'LOAD_TAKEDOWN_STALE'));
check('column and beam result tracking reads their per-instance result stores', loadAudit.families.column.resultMissing > 0 && loadAudit.families.beam.resultMissing > 0);

console.log(`Model audit tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
