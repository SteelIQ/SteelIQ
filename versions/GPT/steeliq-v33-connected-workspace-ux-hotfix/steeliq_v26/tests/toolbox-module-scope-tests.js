/** Ensures the contextual toolbox is mounted only in Building Modeler. */
'use strict';
global.window = global;
const classes = new Set();
const toolbox = { hidden: true };
global.document = {
  body: { classList: {
    toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
    contains(name) { return classes.has(name); },
  } },
  getElementById(id) { return id === 'building-toolbox' ? toolbox : null; },
  querySelectorAll() { return []; },
};
global.requestAnimationFrame = (callback) => callback();
global.App = {
  state: { activeModule: 'column' },
  bus: { on() {} },
};
require('../ui/moduleSwitch.js');
let pass = 0, fail = 0;
function check(label, condition) { if (condition) pass += 1; else { fail += 1; console.log(`FAIL: ${label}`); } }

['column', 'stair', 'beam', 'footing', 'slab', 'wall'].forEach((moduleName) => {
  App.state.activeModule = moduleName;
  App.ModuleSwitch.apply();
  check(`toolbox remains hidden in ${moduleName} module`, toolbox.hidden === true);
});
App.state.activeModule = 'building';
App.ModuleSwitch.apply();
check('toolbox becomes visible in Building Modeler', toolbox.hidden === false && classes.has('mode-building'));
App.state.activeModule = 'stair';
App.ModuleSwitch.apply();
check('switching back to Staircase hides the toolbox immediately', toolbox.hidden === true && !classes.has('mode-building') && classes.has('mode-stair'));

console.log(`Toolbox module-scope tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
