/** v46 contextual command inspector, 2D layer controls and panel alignment checks. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const workspace = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
const planSource = fs.readFileSync(path.join(root, 'workspaces/building/buildingPlan2D.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/building.css'), 'utf8');
let pass = 0;
function check(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
  pass += 1;
}

check('right Properties panel contains a dedicated contextual command header and body', html.includes('id="building-command-properties-header"') && html.includes('id="building-command-properties-body"'));
check('Move command options have a dedicated right-panel property slot', html.includes('data-command-property-section="move"') && html.includes('id="building-command-move-slot"'));
check('Move connected structure remains unchecked by default', /id="building-move-connected"(?![^>]*\bchecked\b)/.test(html));
check('Move connected helper text clearly communicates opt-in behaviour', html.includes('Off by default. Enable only when you intentionally want all connected members to move together.'));
check('Guide manager, guide editor and instructions have right-panel slots', ['building-command-guide-tools-slot','building-command-guide-editor-slot','building-command-guide-instructions-slot'].every((id) => html.includes(`id="${id}"`)));
check('Guide editing controls remain single-instance DOM nodes and are moved into the right panel', workspace.includes("move(document.querySelector('.building-guide-tools')") && workspace.includes("move(document.querySelector('.building-guide-editor')") && workspace.includes("move($('building-guide-instructions')"));
check('profile and workplane controls are mounted into contextual right-panel slots', ['building-command-profile-slot','building-command-workplane-slot','building-command-plan-profile-slot','building-command-plan-workplane-slot'].every((id) => html.includes(`id="${id}"`)));
check('snap and inference settings are mounted into the command Properties panel', html.includes('id="building-command-snapping-slot"') && workspace.includes("move(snapToggle && snapToggle.closest('.building-control-group')"));
check('construction grid and ground plane setting uses the shared aligned setting-row structure', html.includes('building-display-setting') && html.includes('<span>Construction grid &amp; ground plane</span>') && html.includes('id="building-command-ground-slot"'));
check('command inspector visibility is contextual to active model command, display workstation or 2D plan', workspace.includes("activeBuildingWorkstation === 'view' || activeTool !== 'select' || hasSelectedGuide") && workspace.includes('(isPlan && !planElementInspection)'));
check("selecting an element in the 2D draw workspace restores that element's Properties inspector", workspace.includes("const planElementInspection = isPlan && activeBuildingPlanWorkstation === 'draw' && activeTool === 'select' && hasSelectedElement"));
check('right inspector exposes only the relevant command section for the selected tool', ['move: isModel','guide: isModel','placement: isModel',"'plan-placement': isPlan",'snapping: isModel',"'model-display': isModel","'plan-display': isPlan"].every((fragment) => workspace.includes(fragment)));
check('command Properties body overrides legacy panel-body display and remains vertically scrollable', css.includes('body.mode-building #panel-right .panel-body.building-command-properties-body') && css.includes('overflow-y: auto'));
check('hidden command and element panels are explicitly hidden despite legacy building-only display rules', css.includes('#building-command-properties-body[hidden]') && css.includes('#building-properties-body[hidden]'));
check('2D layer controls include CAD grid, structural grids, labels, slabs, footings/piles and both snap modes', ['cadGrid','grids','gridLabels','labels','slabs','footings','snap','objectSnap'].every((flag) => html.includes(`data-plan-flag="${flag}"`)));
check('2D structural grid X and Y axes have independent controls', html.includes('data-plan-flag="gridX"') && html.includes('data-plan-flag="gridY"') && html.includes('Independent structural grid axes'));
check('2D grid controls explain zoom-adaptive major/minor CAD spacing', html.includes('CAD grid adapts major/minor spacing as you zoom'));
check('axis controls disable when the structural-grid master switch is off and re-enable when on', workspace.includes('function syncPlanGridAxisControls()') && workspace.includes('control.disabled = !enabled') && workspace.includes('syncPlanGridAxisControls();'));
check('SVG structural X and Y grid rendering are gated independently', planSource.includes('const showXGrids = viewFlags.grids !== false && viewFlags.gridX !== false') && planSource.includes('const showYGrids = viewFlags.grids !== false && viewFlags.gridY !== false'));
check('DXF export independently filters X and Y structural grid arrays', planSource.includes('gridX!==false?(model.grids.x||[]):[]') && planSource.includes('gridY!==false?(model.grids.y||[]):[]'));
check('2D layer inputs use consistent two-column label/control alignment and sharp panel styling', css.includes('.building-plan-setting {') && css.includes('grid-template-columns: minmax(0, 1fr) 16px') && css.includes('border-radius: 2px'));
check('construction-grid toggle uses the same fixed text and checkbox columns as 2D layer rows', css.includes('#building-command-ground-slot > label > span { grid-column: 1') && css.includes('#building-command-ground-slot input { grid-column: 2'));

// Runtime regression: the independent axis flags must change actual SVG output.
global.window = global;
global.App = global.App || {};
require('../workspaces/building/buildingPlan2D.js');
const P = global.App.BuildingPlan2D;
const model = {
  name: 'Grid Axis Test',
  grids: {
    x: [{ id: 'x-a', label: 'A', position: 0 }, { id: 'x-b', label: 'B', position: 3000 }],
    y: [{ id: 'y-1', label: '1', position: 0 }, { id: 'y-2', label: '2', position: 4000 }],
  },
  storeys: [{ id: 'gf', name: 'Ground Floor', shortName: 'GF', elevation: 0 }],
  physicalElements: [],
};
P.setFlags({ grids: true, gridX: false, gridY: true, gridLabels: false });
let svg = P.renderSvg(model, [], model.storeys[0]).svg;
check('SVG hides X-axis structural lines while retaining Y-axis lines', !svg.includes('plan-grid-x') && svg.includes('plan-grid-y'));
P.setFlags({ grids: true, gridX: true, gridY: false, gridLabels: false });
svg = P.renderSvg(model, [], model.storeys[0]).svg;
check('SVG hides Y-axis structural lines while retaining X-axis lines', svg.includes('plan-grid-x') && !svg.includes('plan-grid-y'));
P.setFlags({ grids: false, gridX: true, gridY: true, gridLabels: false });
svg = P.renderSvg(model, [], model.storeys[0]).svg;
check('structural-grid master switch hides both axes without changing their independent saved states', !svg.includes('plan-grid-x') && !svg.includes('plan-grid-y'));

console.log(`Command Properties Inspector checks: ${pass} passed, 0 failed`);
