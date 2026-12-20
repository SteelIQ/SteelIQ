// Static interaction regression checks for the Building Modeler welcome card.
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const workspace = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/building.css'), 'utf8');
let pass = 0;
function check(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
  pass += 1;
}
check('welcome card has a real Start modelling button', /id="building-start-modelling"/.test(html));
check('welcome card has a building setup action', /id="building-configure-model"/.test(html));
check('Start modelling click is wired to the column placement command', /building-start-modelling[\s\S]{0,400}setTool\('column'\)/.test(workspace));
check('grid and level setup action opens the setup dialog', /building-configure-model[\s\S]{0,300}openBuildingSetup\(\)/.test(workspace));
check('welcome card can receive pointer input', /\.building-empty-state\s*\{[^}]*pointer-events:\s*auto/s.test(css));
check('welcome card stays dismissed after Start modelling', /welcomeDismissed\s*=\s*true;[\s\S]{0,180}setTool\('column'\)/.test(workspace));
console.log(`Building startup interaction tests: ${pass} passed, 0 failed`);
