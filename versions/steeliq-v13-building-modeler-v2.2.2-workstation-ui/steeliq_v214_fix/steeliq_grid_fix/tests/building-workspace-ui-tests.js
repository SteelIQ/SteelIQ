/** Static checks for the Building Modeler primary and secondary workstation UI. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/building.css'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
let pass = 0;
function check(label, condition) { if (!condition) throw new Error(`FAIL: ${label}`); pass += 1; }
const tabs = ['model', 'grids', 'elements', 'connectivity', 'analysis'];
check('Building Modeler has the same primary-tab shell as the other modules', tabs.every((tab) => html.includes(`data-building-tab="${tab}"`)));
check('3D Model has Create, Snap & Align, and View sub-workstations', ['create', 'snapping', 'view'].every((tab) => html.includes(`data-building-workstation="${tab}"`)));
check('each primary tab has a matching content pane', tabs.every((tab) => html.includes(`data-building-pane="${tab}"`)));
check('create controls retain all five structural placement tools plus selection', ['select', 'column', 'beam', 'slab', 'wall', 'footing'].every((tool) => html.includes(`data-building-tool="${tool}"`)));
check('snap sub-workstation retains grid and object snap toggles', html.includes('data-building-snap-toggle="grid"') && html.includes('data-building-snap-toggle="nodes"'));
check('view sub-workstation retains physical, analytical and overlay modes', ['physical', 'analytical', 'overlay'].every((mode) => html.includes(`data-building-view="${mode}"`)));
check('grid and level manager has live rendering hosts', html.includes('id="building-grid-manager"') && html.includes('data-building-action="add-storey"'));
check('element schedule and show-in-3D actions have delegated event handlers', html.includes('id="building-elements-manager"') && js.includes('data-building-show-element') && js.includes('data-building-data-element'));
check('connectivity and analytical panes preserve existing registry and validation operations', html.includes('id="building-connections-manager"') && html.includes('id="building-generate-analytical"') && html.includes('id="building-validation-summary"'));
check('workstation controls are managed by tab state and are hidden outside Model', js.includes('function setBuildingTab(name)') && js.includes('function setBuildingWorkstation(name)') && js.includes("$('building-model-workstations').hidden = !isModel"));
check('main column tab handler no longer captures Building Modeler tabs', main.includes("document.querySelectorAll('.ws-tab[data-tab]')"));
check('Building Modeler panes and data tabs have consistent hidden-state styling', css.includes('#building-stage [hidden]') && css.includes('.building-pane[hidden]') && css.includes('.building-data-pane'));
console.log(`Building workstation UI checks: ${pass} passed, 0 failed`);
