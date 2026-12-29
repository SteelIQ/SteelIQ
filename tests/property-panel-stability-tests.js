/** Column and Staircase property panel stabilization regressions. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const columnPanel = fs.readFileSync(path.join(root, 'panel/propertiesPanel.js'), 'utf8');
const stairPanel = fs.readFileSync(path.join(root, 'panel/stairProperties.js'), 'utf8');
const state = fs.readFileSync(path.join(root, 'core/state.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/extrastyles.css'), 'utf8');
let pass = 0;
function check(label, condition) { if (!condition) throw new Error(`FAIL: ${label}`); pass += 1; }
check('Column properties subscribe to direct schedule updates', columnPanel.includes("'column:updated'"));
check('Column properties refresh on undo/redo state changes', columnPanel.includes("'state:changed'"));
check('Column properties defer refresh while an input is focused', columnPanel.includes('function panelHasFocusedField') && columnPanel.includes('function flushPendingPanelRefresh'));
check('Column property group buttons stay synchronized when panel rerenders', columnPanel.includes("setActiveButtons('.cs-ws-btn[data-ws]'"));
check('Staircase properties subscribe to linked instance updates', stairPanel.includes("'stair:instance-updated'"));
check('Staircase properties subscribe to shared definition updates', stairPanel.includes("'stair:updated'"));
check('Staircase panel has a physical-instance context block', stairPanel.includes('function renderInstanceContext') && stairPanel.includes('Selected model instance'));
check('Staircase panel provides Show in 3D and Unlink actions', stairPanel.includes('stair-instance-show-model') && stairPanel.includes('stair-instance-unlink'));
check('Staircase property group selector is disabled when no stair is selected', stairPanel.includes('disabled: !st'));
check('Staircase identity fields are separated from per-instance design data', state.includes("['type', 'quantity', 'story', 'status']"));
check('Stair instance resolver restores usage preset override', state.includes('if (instance.usage !== undefined) resolved.usage = instance.usage;'));
check('Stair instance resolver restores design code override', state.includes('if (instance.designCode !== undefined) resolved.designCode = instance.designCode;'));
check('Column and Stair fields use shrink-safe full-width control sizing', css.includes('#properties-body .field input:not([type="checkbox"])') && css.includes('#stair-properties-body .field select'));
check('Stair design readout tables scroll instead of overflowing the inspector', css.includes('.stair-readout { max-width: 100%; overflow-x: auto;'));
console.log(`Property panel stability checks: ${pass} passed, 0 failed`);
