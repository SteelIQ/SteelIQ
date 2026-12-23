/** Regression tests for CAD-style Building Modeler point commands. */
'use strict';

global.window = global;
global.App = global.App || {};
require('../modules/building/placementCommands.js');

const P = global.App.BuildingPlacement;
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}
function approx(a, b, tolerance = 1e-6) { return Math.abs(a - b) <= tolerance; }

check('column command requires one insertion point', P.getCommand('column').requiredPoints === 1);
check('beam command requires start and end points', P.getCommand('beam').requiredPoints === 2);
check('slab command asks for three defining points', P.getCommand('slab').requiredPoints === 3);
check('slab third point is clearly documented as the opposite diagonal corner', P.getPrompt('slab', 2).includes('opposite') && P.getPrompt('slab', 2).includes('diagonal'));
check('wall command requires two axis points', P.getCommand('wall').requiredPoints === 2);
check('footing command requires opposite footprint corners', P.getCommand('footing').requiredPoints === 2);
check('beam prompt advances to end point after first pick', P.getPrompt('beam', 1) === 'Specify beam end point');
check('slab command is not complete after two points', !P.isComplete('slab', [{ x: 0, y: 0 }, { x: 4000, y: 0 }]));
check('slab command completes after third point', P.isComplete('slab', [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }]));

const corners = P.createSlabCorners([
  { x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 5000, y: 3000 },
], 3200);
check('three slab points produce four parallelogram corners', corners.length === 4);
check('derived slab corner closes the parallelogram correctly', approx(corners[3].x, 1000) && approx(corners[3].y, 3000));
check('slab corner elevations use active storey elevation', corners.every((p) => p.z === 3200));
let rejectedCollinear = false;
try { P.createSlabCorners([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 2000, y: 0 }], 0); }
catch (_) { rejectedCollinear = true; }
check('slab rejects a third point collinear with its first edge', rejectedCollinear);

const footing = P.createFootingFromCorners({ x: 0, y: 0 }, { x: 2000, y: 1500 });
check('footing centre is derived from opposite corners', approx(footing.x, 1000) && approx(footing.y, 750));
check('footing plan dimensions derive from picked corners', approx(footing.widthX, 2000) && approx(footing.widthY, 1500));
let rejectedSmallFooting = false;
try { P.createFootingFromCorners({ x: 0, y: 0 }, { x: 50, y: 1000 }); }
catch (_) { rejectedSmallFooting = true; }
check('footing rejects impractically small picked dimensions', rejectedSmallFooting);

console.log(`Building placement tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
