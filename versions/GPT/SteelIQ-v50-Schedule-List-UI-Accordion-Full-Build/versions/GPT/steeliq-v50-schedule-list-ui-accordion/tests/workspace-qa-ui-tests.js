'use strict';
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');
const workspace = fs.readFileSync('workspaces/building/buildingWorkspace.js', 'utf8');
const takedown = fs.readFileSync('workspaces/building/loadTakedownPanel.js', 'utf8');
const css = fs.readFileSync('css/building.css', 'utf8');
const state = fs.readFileSync('core/state.js', 'utf8');
let pass = 0, fail = 0;
const check = (label, condition) => { if (condition) pass += 1; else { fail += 1; console.log(`FAIL: ${label}`); } };

const checkTab = /data-building-tab="check"/.test(html) && /data-building-pane="check"/.test(html);
check('Model QA is registered as a top-level Building Modeler tab and matching pane', checkTab);
check('Model QA pane has a refresh action and persistent render host', html.includes('data-model-check-refresh') && html.includes('id="building-model-check-root"'));
check('contextual toolbox exposes a Model QA action without adding another navigation layer', workspace.includes('MODEL INTEGRITY') && workspace.includes('run-model-check') && workspace.includes("check: 'Model QA · Integrity'"));
check('Model audit module loads after state and before the Building Modeler workspace', html.indexOf('core/state.js') < html.indexOf('modules/building/modelAudit.js') && html.indexOf('modules/building/modelAudit.js') < html.indexOf('workspaces/building/buildingWorkspace.js'));
check('Model QA renderer reports all six families and shows error/warning/readiness metrics', workspace.includes('Object.entries(report.families)') && workspace.includes('report.counts.error') && workspace.includes('report.connectivity.status') && workspace.includes('slab.current') && workspace.includes('data.resultMissing') && workspace.includes('<th>Missing</th>'));
check('Model QA issue Locate action switches to Model and selects the physical element', workspace.includes('data-model-check-select') && /setBuildingTab\('model'\);\s*selectElement\(id\)/.test(workspace));
check('Model QA refresh and state-update events recalculate the report', workspace.includes('[data-model-check-refresh]') && workspace.includes("if (activeBuildingTab === 'check') renderModelCheck();"));
check('Model QA UI includes responsive overview, family table and issue-list styles', ['.model-check-overview', '.model-check-table-wrap', '.model-check-issue', '@media (max-width: 560px)'].every((selector) => css.includes(selector)));
check('Load Take-down exposes analyze-all and missing/stale-only slab actions', takedown.includes('id="takedown-analyze-slabs"') && takedown.includes('id="takedown-analyze-stale-slabs"') && takedown.includes('data-only-stale="true"'));
check('bulk slab results invalidate the cached gravity take-down preview before rendering again', /lastResult = null;\s*lastModelRef = null;\s*lastRevision = -1;/.test(takedown));
check('bulk slab action displays per-panel failures and skipped physical slab diagnostics', takedown.includes('lastBulkReport.failures') && takedown.includes('lastBulkReport.skippedItems'));
check('bulk result state storage validates all rows before a single history write', /rows\.forEach\(\(row\) => \{[\s\S]*?if \(!unique\.size\) return[\s\S]*?if \(!opts\.skipHistory\) this\._pushHistory\(\)/.test(state));
check('bulk analysis method is described as strip/coefficient analysis, not a shell solver', fs.readFileSync('modules/building/bulkSlabAnalysis.js', 'utf8').includes('NOT a plate/shell finite-element analysis'));

console.log(`Workspace QA UI checks: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
