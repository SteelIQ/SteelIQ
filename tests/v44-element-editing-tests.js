/** v44 3D editing regressions: connected-group selection and safe translation. */
'use strict';
global.window = global;
global.App = global.App || {};
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/building/buildingModel.js');
const B = global.App.BuildingModel;
let pass = 0, fail = 0;
function check(label, condition) { if (condition) pass += 1; else { fail += 1; console.log(`FAIL: ${label}`); } }
function approx(a, b, tolerance = 1e-6) { return Math.abs(Number(a) - Number(b)) <= tolerance; }

const model = B.createDefaultModel();
const gf = model.storeys[0], ff = model.storeys[1];
const column = B.createElement('column', { name: 'C1', x: 0, y: 0, baseStoreyId: gf.id, topStoreyId: ff.id, width: 300, depth: 450 });
const beam = B.createElement('beam', { name: 'B1', start: { x: 0, y: 0, z: 3000 }, end: { x: 4000, y: 0, z: 3000 }, levelStoreyId: ff.id, width: 230, depth: 450 });
const isolated = B.createElement('column', { name: 'C2', x: 8000, y: 8000, baseStoreyId: gf.id, topStoreyId: ff.id });
const footing = B.createElement('footing', { name: 'F1', x: 0, y: 0, widthX: 1800, widthY: 1800, thickness: 500, storeyId: gf.id });
model.physicalElements.push(column, beam, isolated, footing);
const group = B.getConnectedElementGroup(model, column.id);
check('connected-group finder includes a column and beam sharing a top joint', group.elementIds.includes(column.id) && group.elementIds.includes(beam.id));
check('connected-group finder excludes a remote isolated column', !group.elementIds.includes(isolated.id));
check('connected-group metadata identifies at least one shared analytical joint', group.jointCount >= 1);
check('column and footing at the same support centroid are grouped together', group.elementIds.includes(footing.id));
check('missing source element returns an empty connected group', B.getConnectedElementGroup(model, 'missing-id').elementIds.length === 0);

const translatedColumn = B.translateElementGeometry(column, { x: 1250, y: -500 });
check('translation moves column XY coordinates', approx(translatedColumn.x, 1250) && approx(translatedColumn.y, -500));
check('translation preserves vertical column storeys', translatedColumn.baseStoreyId === gf.id && translatedColumn.topStoreyId === ff.id);
check('translation preserves stable element ID', translatedColumn.id === column.id);
check('translation does not mutate the source object', approx(column.x, 0) && approx(column.y, 0));
const calculatedFooting = B.createElement('footing', { x: 0, y: 0, widthX: 1600, widthY: 1600, thickness: 450, storeyId: gf.id });
calculatedFooting.footingInstance = { results: { bearing: 'old' }, status: 'calculated', sourceRevision: 4 };
const movedCalculatedFooting = B.translateElementGeometry(calculatedFooting, { x: 100, y: 100 });
check('moving a footing invalidates its old design results', movedCalculatedFooting.footingInstance.results === null && movedCalculatedFooting.footingInstance.status === 'not-calculated');
check('moving linked instance data increments its source revision', movedCalculatedFooting.footingInstance.sourceRevision === 5);
check('pure geometry move does not mutate original calculation data', calculatedFooting.footingInstance.results.bearing === 'old' && calculatedFooting.footingInstance.status === 'calculated');

const translatedBeam = B.translateElementGeometry(beam, { x: 100, y: 250 });
check('translation moves both beam endpoints equally', approx(translatedBeam.start.x, 100) && approx(translatedBeam.end.x, 4100) && approx(translatedBeam.start.y, 250) && approx(translatedBeam.end.y, 250));
check('translation preserves beam elevations', approx(translatedBeam.start.z, 3000) && approx(translatedBeam.end.z, 3000));

const slab = B.createElement('slab', { name: 'S1', storeyId: ff.id, corners: [{x:0,y:0,z:3000},{x:4000,y:0,z:3000},{x:4000,y:4000,z:3000},{x:0,y:4000,z:3000}], openings: [{ corners: [{x:1000,y:1000,z:3000},{x:2000,y:1000,z:3000},{x:2000,y:2000,z:3000}] }] });
const translatedSlab = B.translateElementGeometry(slab, { x: 500, y: 750 });
check('translation moves every slab corner', translatedSlab.corners.every((p, i) => approx(p.x, slab.corners[i].x + 500) && approx(p.y, slab.corners[i].y + 750)));
check('translation also moves slab opening rings', approx(translatedSlab.openings[0].corners[0].x, 1500) && approx(translatedSlab.openings[0].corners[0].y, 1750));

const wall = B.createElement('wall', { name: 'W1', start: {x:0,y:0,z:0}, end: {x:4000,y:0,z:0}, baseStoreyId: gf.id, topStoreyId: ff.id, wallPlacement: { referenceStart:{x:0,y:0,z:0}, referenceEnd:{x:4000,y:0,z:0}, sidePoint:{x:2000,y:400,z:0}, normal:{x:0,y:1} } });
const translatedWall = B.translateElementGeometry(wall, { x: 300, y: 600 });
check('translation moves wall body endpoints', approx(translatedWall.start.x, 300) && approx(translatedWall.end.y, 600));
check('translation moves wall reference edge and side point', approx(translatedWall.wallPlacement.referenceStart.x, 300) && approx(translatedWall.wallPlacement.sidePoint.y, 1000));

const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const workspace = fs.readFileSync(path.join(__dirname, '../workspaces/building/buildingWorkspace.js'), 'utf8');
const viewport = fs.readFileSync(path.join(__dirname, '../workspaces/building/buildingViewport.js'), 'utf8');
check('Create & Edit exposes a Move command with M shortcut', html.includes('data-building-tool=\"move\"') && html.includes('Move <kbd>M</kbd>'));
check('connected-structure movement is unchecked by default', /id=\"building-move-connected\"(?![^>]*checked)/.test(html));
check('Workspace implements M shortcut and safe selected-element move scope', workspace.includes("event.key === 'm'") && workspace.includes('Model.getMoveElementIds'));
check('Viewport displays a translucent move preview', viewport.includes('function addMovePreview') && viewport.includes("settings.tool === 'move'"));

const gridColumn = B.createElement('column', { name: 'C-grid', x: 0, y: 0, gridXId: 'grid-x-a', gridYId: 'grid-y-1', baseStoreyId: gf.id, topStoreyId: ff.id });
const freeColumn = B.translateElementGeometry(gridColumn, { x: 10, y: 0 });
check('translation clears stale X/Y grid references', freeColumn.gridXId === null && freeColumn.gridYId === null);
let invalidDeltaRejected = false;
try { B.translateElementGeometry(column, { x: NaN, y: 0 }); } catch (_) { invalidDeltaRejected = true; }
check('translation rejects non-finite move offsets', invalidDeltaRejected);

console.log(`v44 element editing tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
