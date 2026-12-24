/** Regression tests for CAD-style Building Modeler point commands. */
'use strict';

global.window = global;
global.App = global.App || {};
require('../modules/building/placementCommands.js');

const P = global.App.BuildingPlacement;

const wallModel = {
  grids: { x: [{ position: 0 }, { position: 6000 }], y: [{ position: 0 }, { position: 5000 }] },
  storeys: [{ id: 'L0', elevation: 0 }, { id: 'L1', elevation: 3000 }],
  physicalElements: [],
};
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}
function approx(a, b, tolerance = 1e-6) { return Math.abs(a - b) <= tolerance; }

check('SketchUp inference guide is registered as a Create & Edit drafting command', !!P.getDraftingCommand('inferenceGuides') && P.getDraftingCommand('inferenceGuides').label.includes('SketchUp'));
check('inference guide command has a default-on G keyboard shortcut', P.getDraftingCommand('inferenceGuides').shortcut === 'G' && P.getDraftingCommand('inferenceGuides').defaultEnabled === true);
check('column command requires one insertion point', P.getCommand('column').requiredPoints === 1);
check('beam command requires start and end points', P.getCommand('beam').requiredPoints === 2);
check('slab command asks for three defining points', P.getCommand('slab').requiredPoints === 3);
check('slab third point is clearly documented as the opposite diagonal corner', P.getPrompt('slab', 2).includes('opposite') && P.getPrompt('slab', 2).includes('diagonal'));
check('shear wall command requires three defining points', P.getCommand('wall').requiredPoints === 3);
check('shear wall prompts explain reference face and thickness side', P.getPrompt('wall', 0).includes('reference-face') && P.getPrompt('wall', 2).includes('thickness'));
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


const wallPlacement = P.createWallFromThreePoints([
  { x: 0, y: 0, z: 0 }, { x: 4000, y: 0, z: 0 }, { x: 2000, y: 1000, z: 0 },
], 250);
check('three wall points offset the physical centreline to the selected side', approx(wallPlacement.start.x, 0) && approx(wallPlacement.start.y, 125) && approx(wallPlacement.end.y, 125));
check('wall placement preserves its reference face for future thickness changes', wallPlacement.wallPlacement.referenceStart.x === 0 && wallPlacement.wallPlacement.referenceEnd.x === 4000 && wallPlacement.wallPlacement.normal.y === 1);
const wallFace = P.wallElementFootprint(Object.assign({ type: 'wall', profileType: 'shear' }, wallPlacement));
check('three-point wall footprint keeps the picked first face exactly on P1-P2', wallFace.length === 4 && approx(wallFace[0].x, 0) && approx(wallFace[0].y, 0) && approx(wallFace[1].x, 4000) && approx(wallFace[1].y, 0));
check('three-point wall thickness extends only to the selected P3 side', wallFace.length === 4 && wallFace.every((point) => point.y >= -1e-6 && point.y <= 250 + 1e-6) && approx(Math.max(...wallFace.map((point) => point.y)), 250));
const oppositeWall = P.createWallFromThreePoints([
  { x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 2000, y: -1000 },
], 200);
check('third point can choose either side of the reference face', approx(oppositeWall.start.y, -100));
const oppositeFace = P.wallElementFootprint(Object.assign({ type: 'wall', profileType: 'shear' }, oppositeWall));
check('opposite three-point thickness side remains exactly on the picked face', oppositeFace.length === 4 && approx(Math.min(...oppositeFace.map((point) => point.y)), -200) && approx(Math.max(...oppositeFace.map((point) => point.y)), 0));
const coreWall = { type: 'wall', profileType: 'core', start: { x: 1000, y: 1000 }, end: { x: 5000, y: 1000 }, thickness: 250, sectionParameters: { returnLength: 2000 } };
const coreFootprint = P.wallElementFootprint(coreWall);
check('core wall footprint is one exact concave U-shaped polygon', coreFootprint.length === 8 && approx(Math.max(...coreFootprint.map((point) => point.y)), 3250));
const coreOutside = Object.assign({}, coreWall, { sectionParameters: { returnLength: 4500 } });
const coreEnvelopeCheck = P.validateWallPlacement(wallModel, coreOutside, 'L0', 'L1');
check('core return walls are included in building-envelope validation', !coreEnvelopeCheck.valid);
const coreVoidColumnModel = Object.assign({}, wallModel, { physicalElements: [{ id: 'C-VOID', name: 'C-VOID', type: 'column', x: 3000, y: 2500, width: 300, depth: 300, rotation: 0, baseStoreyId: 'L0', topStoreyId: 'L1' }] });
const coreVoidCheck = P.validateWallPlacement(coreVoidColumnModel, Object.assign({}, coreWall, { baseStoreyId: 'L0', topStoreyId: 'L1' }), 'L0', 'L1');
check('core U-wall clear opening does not falsely collide with a column inside the cavity', coreVoidCheck.valid);
const coreReturnColumnModel = Object.assign({}, wallModel, { physicalElements: [{ id: 'C-RETURN', name: 'C-RETURN', type: 'column', x: 1125, y: 2500, width: 300, depth: 300, rotation: 0, baseStoreyId: 'L0', topStoreyId: 'L1' }] });
const coreReturnCheck = P.validateWallPlacement(coreReturnColumnModel, Object.assign({}, coreWall, { baseStoreyId: 'L0', topStoreyId: 'L1' }), 'L0', 'L1');
check('core U-wall return rejects a real collision with a column', !coreReturnCheck.valid);
const slabRange = P.slabVerticalRange({ type: 'slab', thickness: 150, corners: [{x:0,y:0,z:3200},{x:4000,y:0,z:3200},{x:4000,y:3000,z:3200},{x:0,y:3000,z:3200}] });
check('slab top-of-floor datum is preserved and its thickness extends downward', !!slabRange && approx(slabRange.bottom, 3050) && approx(slabRange.top, 3200));
const beamEnvelope = P.beamVerticalRange({ type: 'beam', start: { x: 0, y: 0, z: 3200 }, depth: 600 });
check('beam top and slab top share one datum with beam extending below slab soffit', !!slabRange && beamEnvelope && approx(beamEnvelope[1], slabRange.top) && beamEnvelope[0] < slabRange.bottom);
check('beam vertical envelope extends down from its top-of-slab datum', beamEnvelope && approx(beamEnvelope[0], 2600) && approx(beamEnvelope[1], 3200));
let rejectedCollinearWall = false;
try { P.createWallFromThreePoints([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 2000, y: 5 }], 250); } catch (_) { rejectedCollinearWall = true; }
check('wall placement rejects an ambiguous third point on the reference face', rejectedCollinearWall);
let rejectedShortWall = false;
try { P.createWallFromThreePoints([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 1000 }], 250); } catch (_) { rejectedShortWall = true; }
check('wall placement rejects a too-short reference face', rejectedShortWall);


const safeWall = P.createWallFromThreePoints([{ x: 1000, y: 1000 }, { x: 5000, y: 1000 }, { x: 3000, y: 2000 }], 250);
const safeCheck = P.validateWallPlacement(wallModel, safeWall, 'L0', 'L1');
check('wall footprint validation accepts an in-bounds unobstructed three-point wall', safeCheck.valid);
const outsideWall = P.createWallFromThreePoints([{ x: 1000, y: 100 }, { x: 4000, y: 100 }, { x: 2500, y: -1000 }], 300);
check('wall footprint validation rejects thickness extending outside building envelope', !P.validateWallPlacement(wallModel, outsideWall, 'L0', 'L1').valid);
const columnConflictModel = Object.assign({}, wallModel, { physicalElements: [{ id: 'C1', name: 'C1', type: 'column', x: 3000, y: 1000, width: 500, depth: 500, rotation: 0, baseStoreyId: 'L0', topStoreyId: 'L1' }] });
check('wall footprint validation rejects overlap with a column over a common storey interval', !P.validateWallPlacement(columnConflictModel, safeWall, 'L0', 'L1').valid);
const beamConflictModel = Object.assign({}, wallModel, { physicalElements: [{ id: 'B1', name: 'B1', type: 'beam', start: { x: 3000, y: 0, z: 1500 }, end: { x: 3000, y: 3000, z: 1500 }, width: 300, depth: 500 }] });
check('wall footprint validation rejects an interior beam crossing at intermediate elevation', !P.validateWallPlacement(beamConflictModel, safeWall, 'L0', 'L1').valid);

console.log(`Building placement tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
