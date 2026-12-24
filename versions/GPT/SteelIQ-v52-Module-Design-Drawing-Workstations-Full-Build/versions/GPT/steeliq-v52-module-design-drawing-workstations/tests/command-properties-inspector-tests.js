/** v47 left snap toolbox, shared active levels and right command inspector checks. */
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
check('3D structural profile remains contextual while the 2D Plan profile stays in the left Draw toolbox', html.includes('id="building-command-profile-slot"') && html.includes('id="building-plan-profile"') && !html.includes('building-command-plan-profile-slot') && !workspace.includes("moveParent('#building-plan-profile'") && workspace.includes("moveParent('#building-workplane', 'building-model-level-slot')") && workspace.includes("moveParent('#building-plan-workplane', 'building-plan-level-slot')"));
check('shared snap and inference settings are mounted in the left toolbox for both 2D and 3D', html.includes('id="building-model-snap-slot"') && html.includes('id="building-plan-snap-slot"') && workspace.includes('function mountSnapPanelForActiveWorkspace()') && workspace.includes("if (activeBuildingTab === 'plan') renderPlanWorkspace(false)"));
check('construction grid and ground plane setting uses the shared aligned setting-row structure', html.includes('building-display-setting') && html.includes('<span>Construction grid</span>') && html.includes('id="building-command-ground-slot"'));
check('2D Draw keeps the right Properties inspector independent of the left-side profile selector', workspace.includes("(isPlan && activeBuildingPlanWorkstation !== 'draw')") && !workspace.includes('planElementInspection'));
check("2D Draw keeps the element Properties inspector visible while selection and command tools are active", workspace.includes("(isPlan && activeBuildingPlanWorkstation !== 'draw')") && workspace.includes('elementHeader.hidden = !buildingMode || showCommandPanel') && workspace.includes('elementBody.hidden = !buildingMode || showCommandPanel'));
check('right inspector exposes only the relevant command section while snapping remains left-side', ['move: isModel','guide: isModel','placement: isModel',"'model-display': isModel","'plan-display': isPlan"].every((fragment) => workspace.includes(fragment)) && !workspace.includes('snapping: isModel'));
check('command Properties body overrides legacy panel-body display and remains vertically scrollable', css.includes('body.mode-building #panel-right .panel-body.building-command-properties-body') && css.includes('overflow-y: auto'));
check('hidden command and element panels are explicitly hidden despite legacy building-only display rules', css.includes('#building-command-properties-body[hidden]') && css.includes('#building-properties-body[hidden]'));
check('2D layer controls include CAD grid, structural grids, labels, slabs and footings/piles while shared snap modes stay in the left toolbox', ['cadGrid','grids','gridLabels','labels','slabs','footings'].every((flag) => html.includes(`data-plan-flag="${flag}"`)) && !html.includes('data-plan-flag="snap"') && !html.includes('data-plan-flag="objectSnap"'));
check('2D structural grid X and Y axes have independent controls', html.includes('data-plan-flag="gridX"') && html.includes('data-plan-flag="gridY"') && html.includes('Independent structural grid axes'));
check('2D grid controls explain zoom-adaptive major/minor CAD spacing', html.includes('CAD grid adapts major/minor spacing as you zoom'));
check('both active-level selectors are labelled ACTIVE LEVEL and share one authoritative storey ID', (html.match(/<span class="building-control-label">ACTIVE LEVEL<\/span>/g) || []).length >= 2 && workspace.includes("['building-workplane', 'building-plan-workplane'].forEach"));
check('active-level selectors are moved outside their sub-workstation panels so they remain available in every 2D/3D sub-workstation', html.includes('id="building-model-level-slot"') && html.includes('id="building-plan-level-slot"') && workspace.includes('function renderActiveLevelSelects()'));
check('the 2D plan consumes the same grid/object snap state supplied by the left toolbox', planSource.includes("if (typeof config.snapGrid === 'boolean') viewFlags.snap = config.snapGrid") && planSource.includes("if (typeof config.snapNodes === 'boolean') viewFlags.objectSnap = config.snapNodes"));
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
