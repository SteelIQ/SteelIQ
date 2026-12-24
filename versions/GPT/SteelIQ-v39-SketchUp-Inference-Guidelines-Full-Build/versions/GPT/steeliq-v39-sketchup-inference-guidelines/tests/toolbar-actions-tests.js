/** Shared toolbar actions follow the active module and canonical selection. */
'use strict';
const fs = require('fs');
const path = require('path');
const toolbar = fs.readFileSync(path.join(__dirname, '..', 'ui', 'toolbar.js'), 'utf8');
const modules = ['building', 'stair', 'beam', 'footing', 'slab', 'wall', 'column'];
const getters = ['buildingModel.selectedElementId', 'getSelectedStair()', 'getSelectedBeam()', 'getSelectedFooting()', 'getSelectedSlab()', 'getSelectedWall()', 'getSelected()'];
for (const getter of getters) {
  if (!toolbar.includes(getter)) throw new Error(`Toolbar selection state is missing ${getter}`);
}
if (!toolbar.includes("if (state.activeModule === 'wall') { const wall = state.getSelectedWall();") || !toolbar.includes('state.deleteWall(wall.id)')) {
  throw new Error('Top-level Delete must support RCC Wall definitions.');
}
if (!toolbar.includes("['btn-duplicate', 'btn-delete'].forEach") || !toolbar.includes('button.disabled = !selected')) {
  throw new Error('Duplicate/Delete controls must reflect active module selection.');
}
if (!modules.every((module) => toolbar.includes(`state.activeModule === '${module}'`) || module === 'column')) {
  throw new Error('Toolbar selection logic is missing an active module.');
}
if (!toolbar.includes("'wall:instance-selected'") || !toolbar.includes("'building:selected'")) {
  throw new Error('Toolbar state must refresh from both schedule and physical selection events.');
}
console.log('Toolbar actions tests: 5 passed, 0 failed');
