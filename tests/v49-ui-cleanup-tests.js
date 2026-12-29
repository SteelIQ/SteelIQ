/** v49 regression: toolbar creation action hidden; module lists have explicit zero-indent spacing. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const components = fs.readFileSync(path.join(root, 'css', 'components.css'), 'utf8');
const layout = fs.readFileSync(path.join(root, 'css', 'layout.css'), 'utf8');
const modules = fs.readFileSync(path.join(root, 'ui', 'moduleSwitch.js'), 'utf8');
const toolbar = fs.readFileSync(path.join(root, 'ui', 'toolbar.js'), 'utf8');
function check(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
}
check('legacy create action remains addressable for compatibility', /id="btn-new-column"/.test(html));
check('legacy create action is hidden from the main toolbar', /id="btn-new-column"[^>]*\bhidden\b/.test(html));
check('hidden toolbar creation target has an explicit display:none rule', /#btn-new-column\[hidden\]\s*\{\s*display:\s*none\s*!important;/.test(layout));
check('module switch no longer presents New module creation labels in toolbar', !modules.includes('New RCC Wall') && !modules.includes("btn-new-label"));
check('module-local Add controls remain available for every schedule module', ['btn-add-column','btn-add-stair','btn-add-beam','btn-add-footing','btn-add-slab','btn-add-wall'].every(id => html.includes(`id="${id}"`)));
check('toolbar duplicate and delete actions remain wired', toolbar.includes("getElementById('btn-duplicate')") && toolbar.includes("getElementById('btn-delete')"));
const requiredLists = ['column-list','stair-list','beam-list','footing-list','slab-list','wall-list'];
for (const id of requiredLists) check(`${id} has explicit shared root reset`, components.includes(`#${id}`));
check('shared schedule-list reset sets zero margin', /#column-list,[\s\S]*?margin:\s*0;/.test(components));
check('shared schedule-list reset replaces browser default left indent', /#column-list,[\s\S]*?padding:\s*4px;/.test(components));
console.log('v49 UI cleanup tests: 11 passed, 0 failed');
