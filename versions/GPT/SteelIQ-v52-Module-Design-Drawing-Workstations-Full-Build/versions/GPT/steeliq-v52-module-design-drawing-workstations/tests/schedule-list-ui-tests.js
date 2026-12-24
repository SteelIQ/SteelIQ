/** Cross-module schedule row, accordion and Properties ownership UI checks. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('index.html');
const workspace = read('workspaces/building/buildingWorkspace.js');
const css = read('css/schedule-lists.css');
const sources = {
  column: read('panel/columnList.js'),
  beam: read('panel/beamList.js'),
  slab: read('panel/slabList.js'),
  footing: read('panel/footingList.js'),
  wall: read('panel/wallList.js'),
  stair: read('panel/stairList.js'),
};
let pass = 0;
function check(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
  pass += 1;
}
check('2D Plan profile selector remains inside the left Draw controls', /data-building-plan-panel="draw"[\s\S]*?id="building-plan-profile"/.test(html));
check('2D Plan profile is not mounted in or represented by a section of the right Properties inspector', !html.includes('building-command-plan-profile-slot') && !html.includes('data-command-property-section=\"plan-placement\"') && !workspace.includes("moveParent('#building-plan-profile'"));
check('2D Draw no longer replaces the right Properties inspector with command profile settings', workspace.includes("(isPlan && activeBuildingPlanWorkstation !== 'draw')"));
check('2D profile change refreshes the active plan command preview', /else if \(activeBuildingTab === 'plan'\) renderPlanWorkspace\(false\)/.test(workspace));
check('staircase schedule has a real expand/collapse button', sources.stair.includes('data-action="toggle-instances"') && sources.stair.includes('aria-expanded="${expanded}"'));
check('staircase physical instance accordion is collapsed by default and expands per schedule', sources.stair.includes('const expandedStairs = new Set()') && sources.stair.includes("expandedStairs.has(st.id)") && sources.stair.includes('${expanded ? \'\' : \'hidden\'}'));
check('staircase accordion toggle preserves existing select, duplicate and delete actions', sources.stair.includes("btn.dataset.action === 'toggle-instances'") && sources.stair.includes("btn.dataset.action === 'duplicate'") && sources.stair.includes('data-action="delete"') && sources.stair.includes('state.deleteStair(id)'));
for (const [family, source] of Object.entries(sources)) {
  check(`${family} schedule row uses the collision-proof shared grid`, source.includes('schedule-type-row'));
  check(`${family} schedule shows quantity in its own non-overlapping field`, source.includes('schedule-qty') || (family === 'column' && source.includes('ci-qty schedule-qty')));
  check(`${family} schedule keeps copy/delete controls in a dedicated action cluster`, source.includes('schedule-actions') && source.includes('data-action="duplicate"') && source.includes('data-action="delete"') || (family !== 'column' && source.includes(`data-${family}-action="duplicate"`) && source.includes(`data-${family}-action="delete"`) && source.includes('schedule-actions')));
}
check('shared rows reserve separate columns for expander, square swatch, name, quantity and actions', css.includes('grid-template-columns: 18px 8px minmax(0, 1fr) auto auto auto'));
check('selected schedule rows use only a slim left accent border with no filled background', css.includes('border-left: 2px solid var(--accent) !important') && css.includes('background: transparent !important'));
check('all module swatches use the compact square column swatch dimensions', css.includes('width: 8px !important; height: 8px !important') && css.includes('border-radius: 2px !important'));
check('action buttons have fixed dimensions and cannot shrink into the name/quantity fields', css.includes('min-width: 23px') && css.includes('flex: none'));
console.log(`Schedule list UI checks: ${pass} passed, 0 failed`);
