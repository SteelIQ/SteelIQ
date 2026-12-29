/** Static UI wiring checks for column schedule instances. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const list = fs.readFileSync(path.join(root, 'panel/columnList.js'), 'utf8');
const properties = fs.readFileSync(path.join(root, 'panel/propertiesPanel.js'), 'utf8');
const building = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/components.css'), 'utf8');
let pass = 0;
function check(label, condition) { if (!condition) throw new Error(`FAIL: ${label}`); pass += 1; }
check('schedule renders an accordion control for each type', /data-action="toggle-instances"/.test(list));
check('schedule renders the linked 3D instance list beneath a type', /ci-instance-list/.test(list));
check('schedule provides a picker to link an unassigned 3D physical column', /data-link-select/.test(list) && /confirm-link/.test(list));
check('each instance can be selected, located in 3D, or unlinked', /select-instance/.test(list) && /show-in-model/.test(list) && /unlink-instance/.test(list));
check('instance label includes schedule mark and grid position', /instanceName\(definition, element\)/.test(list));
check('properties display schedule type and grid position', /Grid position/.test(properties) && /Selected model instance/.test(properties));
check('properties can focus the same linked element in Building Modeler', /column-instance-show-model/.test(properties));
check('Building Explorer displays linked type-position names', /const displayName = record && record.name/.test(building) && /StructuralRegistry\.getElement\(m, element\.id\)/.test(building));
check('schedule and instance styles include accordion and selected-state treatment', /ci-instance-panel/.test(css) && /column-instance-context/.test(css));
console.log(`Column link UI checks: ${pass} passed, 0 failed`);
