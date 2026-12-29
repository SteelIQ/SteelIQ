'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const controller = fs.readFileSync(path.join(root, 'panel/modulePanelViews.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/module-panel-views.css'), 'utf8');
const building = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass++;
  else { fail++; console.error(`FAIL: ${label}`); }
}

const modules = ['column', 'stair', 'beam', 'footing', 'slab', 'wall'];
check('all six member modules are configured for left Design/Drawing views', modules.every((id) => controller.includes(`${id}: {`)));
check('the switch exposes horizontal Design and Drawing tabs', controller.includes('data-module-view="design"') && controller.includes('data-module-view="drawing"') && css.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'));
check('Design view wraps and retains existing module search/list controls', controller.includes("node.classList.contains('search-row') || node.classList.contains('panel-body')") && controller.includes('designView.appendChild(node)'));
check('Drawing view is a dedicated left-panel tabpanel with a module-specific host', controller.includes('data-module-drawing-host') && controller.includes("setAttribute('role', 'tabpanel')"));
check('left-panel view selection is persisted independently for each module', controller.includes('modulePanelView:${moduleId}') && controller.includes('App.Storage.set'));
check('the controller retains its init API after initializing module panels', controller.includes('global.App.ModulePanelViews = {\n      init, setView'));
check('column Drawing view mounts the existing column placement dock', controller.includes("#canvas-stage > .placement-tools-dock"));
check('staircase Drawing view mounts existing plan/section/flight controls', controller.includes("#stair-view-dock"));
check('beam Drawing view mounts CAD zoom/grid/axes and export commands', controller.includes(".beam-drawing-toolbar .beam-drawing-actions"));
check('footing Drawing view mounts view tabs and CAD/export commands', controller.includes(".footing-drawing-viewtabs") && controller.includes(".footing-drawing-toolbar .footing-drawing-actions"));
check('slab Drawing view mounts view tabs and CAD/export commands', controller.includes(".slab-drawing-viewtabs") && controller.includes(".slab-drawing-toolbar .slab-drawing-actions"));
check('wall Drawing view mounts view tabs and CAD/export commands', controller.includes(".wall-drawing-viewtabs") && controller.includes(".wall-drawing-toolbar .wall-drawing-actions"));
check('existing drawing controls are moved as single nodes, not cloned', controller.includes('card.appendChild(node)') && !controller.includes('cloneNode'));
check('Drawing command cards use Engineering Toolbox-style compact sections', css.includes('.module-drawing-command') && css.includes('.module-drawing-command-heading'));
check('moved column/staircase placement docks are restyled as static left-panel controls', css.includes('position: static') && css.includes('.module-panel-view-drawing'));
check('left view panels respect the hidden attribute in every module mode', ['stair','beam','footing','slab','wall'].every((id) => css.includes(`body.mode-${id} #panel-left .module-panel-view[hidden]`)));
check('module view controls are inserted only inside the left panel', controller.includes('const panel = () => document.getElementById(\'panel-left\')') && controller.includes('left.addEventListener(\'click\''));
check('new controller initializes after module/workspace event handlers are wired', main.includes('App.ModulePanelViews.init()') && main.indexOf('App.WallWorkspace.init()') < main.indexOf('App.ModulePanelViews.init()'));
check('module panel stylesheet is loaded by the application', html.includes('css/module-panel-views.css'));
check('Building Modeler command properties remain in the right panel', html.includes('<aside id="panel-right">') && html.includes('id="building-command-properties-body"') && html.includes('data-building-command-inspector'));
check('Building Modeler command inspector is explicitly hidden outside Building mode', css.includes('body:not(.mode-building) #panel-right > #building-command-properties-body'));
check('Building Modeler command inspector visibility is gated by Building mode in code', building.includes("document.body.classList.contains('mode-building')") && building.includes('!buildingMode || !showCommandPanel'));
check('left Design/Drawing interaction does not modify or move right-side property inspectors', !controller.includes('panel-right') && !controller.includes('building-command-properties'));
check('each module keeps its existing Properties panel untouched', ['properties-body','stair-properties-body','beam-properties-body','footing-properties-body','slab-properties-body','wall-properties-body'].every((id) => html.includes(`id="${id}"`)));

console.log(`Module Design/Drawing workstation tests: ${pass} passed, ${fail} failed.`);
process.exitCode = fail ? 1 : 0;
