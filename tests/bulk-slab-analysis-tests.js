'use strict';
require('./_bootstrap.js');
require('../modules/slab/slabAnalysis.js');
require('../core/state.js');
require('../modules/building/bulkSlabAnalysis.js');
require('../modules/building/modelAudit.js');
require('../modules/building/loadTakedown.js');

const state = global.App.state;
state._scheduleSave = function () {};
let pass = 0, fail = 0;
const check = (label, condition) => { if (condition) pass += 1; else { fail += 1; console.log('FAIL: ' + label); } };

const template = App.ProjectTemplates.create('residential-apartment-g5');
state.createNewProject(template);
const physicalSlabs = state.buildingModel.physicalElements.filter((element) => element.type === 'slab');
check('template includes multiple linked physical slab panels', physicalSlabs.length > 10 && physicalSlabs.every((element) => element.designLinks && state.getSlab(element.designLinks.slab)));

const beforeHistory = state._undoStack.length;
const report = App.BulkSlabAnalysis.run(state);
check('bulk analysis processes every linked slab panel', report.analyzed === physicalSlabs.length);
check('bulk result storage creates one undo step for the entire batch', state._undoStack.length === beforeHistory + 1);
check('every physical slab retains its own result and source signature', physicalSlabs.every((element) => element.slabInstance && element.slabInstance.results && element.slabInstance.results.analysis && element.slabInstance.results.design && element.slabInstance.results.sourceSignature));
check('each slab result stores its source instance revision', physicalSlabs.every((element) => element.slabInstance.resultSourceRevision === element.slabInstance.sourceRevision));
check('bulk results are current against actual instance geometry and supports', physicalSlabs.every((element) => App.BulkSlabAnalysis.isCurrent(state, element)));

const summary = App.BulkSlabAnalysis.summary(state);
check('summary reconciles all slabs as current after bulk run', summary.current === physicalSlabs.length && summary.missing === 0 && summary.stale === 0);

const first = physicalSlabs[0];
const firstDefinition = state.getSlab(first.designLinks.slab);
const signatureBefore = first.slabInstance.results.sourceSignature;
state.updateSlabInstance(firstDefinition.id, first.id, { loads: { liveLoad: Number(first.slabInstance.loads.liveLoad || 0) + 0.5 } });
check('editing a physical slab instance invalidates the stored analysis', first.slabInstance.results === null);
check('stale signature is not reported current after an instance edit', !App.BulkSlabAnalysis.isCurrent(state, first));

const rerun = App.BulkSlabAnalysis.run(state, { onlyStale: true });
check('only-stale bulk mode recalculates only the edited instance', rerun.analyzed === 1 && rerun.alreadyCurrent === physicalSlabs.length - 1);
check('recalculation generates a new source signature', first.slabInstance.results.sourceSignature !== signatureBefore);

// Unlinked elements are skipped and reported, not assigned an arbitrary design.
const unlinked = state.addBuildingElement('slab', {
  name: 'S-UNLINKED', corners: [{x:0,y:0,z:3000},{x:4000,y:0,z:3000},{x:4000,y:4000,z:3000},{x:0,y:4000,z:3000}],
  thickness: 170, storeyId: state.buildingModel.storeys[1].id,
});
const afterUnlink = App.BulkSlabAnalysis.run(state);
check('unlinked physical slabs are skipped with an explicit diagnostic', afterUnlink.skippedItems.some((item) => item.physicalId === unlinked.id && item.code === 'UNLINKED_SLAB'));

// A batch is atomic: stale/missing definition references are rejected before a partial write.
const badRows = [
  { definitionId: 'missing-definition', physicalId: first.id, result: { analysis: {}, design: {}, sourceSignature: 'bad' } },
];
let threw = false;
try { state.storeSlabInstanceResultsBatch(badRows); } catch (_) { threw = true; }
check('batch storage rejects broken references before modifying the project', threw && state.getSlab(firstDefinition.id) === firstDefinition);


// Run the batch workflow against every current starter template, not just the
// residential fixture. Failed design checks are expected to remain explicit;
// the batch feature is successful when it calculates/stores each linked panel
// without misrepresenting those engineering outcomes as passes.
[
  ['residential-apartment-g5', 'Residential G+5'],
  ['commercial-office-g10', 'Commercial G+10'],
  ['institutional-campus-g4', 'Institutional G+4'],
].forEach(([templateId, label]) => {
  state.createNewProject(App.ProjectTemplates.create(templateId));
  const panels = state.buildingModel.physicalElements.filter((element) => element.type === 'slab');
  const result = App.BulkSlabAnalysis.run(state);
  const current = App.BulkSlabAnalysis.summary(state);
  check(`${label}: all linked physical slabs are processed`, panels.length > 0 && result.analyzed === panels.length && result.failed === 0);
  check(`${label}: each panel retains an individual current result`, current.current === panels.length && panels.every((element) => App.BulkSlabAnalysis.isCurrent(state, element)));
  check(`${label}: every positively loaded edge has a mapped support beam`, result.unsupportedEdges === 0);
  check(`${label}: panels with openings remain explicitly flagged for review`, result.openingPanels > 0 && panels.filter((element) => (element.openings || []).length).every((element) => element.slabInstance.results.analysis.openingsConsidered === false));
  const loadResult = App.LoadTakedown.compute(state.buildingModel);
  const loadSources = Object.values(loadResult.byElement).flatMap((row) => row.sources || []);
  check(`${label}: analysed panels feed supported slab-edge loads into physical beams`, loadSources.some((source) => source.kind === 'slab-edge'));
  check(`${label}: slab openings are withheld with explicit load-transfer warnings`, loadResult.warnings.filter((warning) => warning.code === 'SLAB_OPENING_ANALYSIS_REQUIRED').length === result.openingPanels);
  const exported = state.exportJSON();
  state.importJSON(exported);
  const restoredSlabs = state.buildingModel.physicalElements.filter((element) => element.type === 'slab');
  const restoredSummary = App.BulkSlabAnalysis.summary(state);
  check(`${label}: bulk results and source signatures survive project export/import`, restoredSummary.current === restoredSlabs.length && restoredSlabs.every((element) => App.BulkSlabAnalysis.isCurrent(state, element)));
});

console.log(`Bulk slab analysis tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
