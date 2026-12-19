/** Pure geometry tests for Building Modeler object snaps and inferences. */
'use strict';
require('../modules/building/snapping.js');
const Snap = global.App.BuildingSnap;
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}
function approx(a, b, tolerance = 1e-6) { return Math.abs(a - b) <= tolerance; }

const model = {
  grids: {
    x: [{ id: 'xA', label: 'A', position: 0 }, { id: 'xB', label: 'B', position: 4000 }],
    y: [{ id: 'y1', label: '1', position: 0 }, { id: 'y2', label: '2', position: 4000 }],
  },
  storeys: [{ id: 'gf', elevation: 0 }, { id: 'l1', elevation: 3000 }],
  physicalElements: [
    { id: 'C1', type: 'column', x: 0, y: 0, width: 300, depth: 450, baseStoreyId: 'gf', topStoreyId: 'l1' },
    { id: 'B1', type: 'beam', start: { x: 0, y: 0, z: 0 }, end: { x: 4000, y: 0, z: 0 } },
    { id: 'B2', type: 'beam', start: { x: 2000, y: -2000, z: 0 }, end: { x: 2000, y: 2000, z: 0 } },
    { id: 'S1', type: 'slab', corners: [
      { x: 4000, y: 0, z: 0 }, { x: 8000, y: 0, z: 0 },
      { x: 8000, y: 4000, z: 0 }, { x: 4000, y: 4000, z: 0 },
    ] },
  ],
};

const candidates = Snap.buildCandidates(model, { x: 2000, y: 300 }, 0, [], { snapNodes: true, snapGrid: false });
check('existing frame endpoints are available as endpoint snaps', candidates.some((c) => c.kind === 'Endpoint' && c.point.x === 0 && c.point.y === 0));
check('column outline corners are available as corner suggestions', candidates.some((c) => c.kind === 'Corner' && c.point.x === -150 && c.point.y === -225));
check('beam midpoint is generated', candidates.some((c) => c.kind === 'Midpoint' && approx(c.point.x, 2000) && approx(c.point.y, 0)));
check('beam edge projection is generated near the cursor', candidates.some((c) => c.kind === 'On edge' && approx(c.point.x, 2000) && approx(c.point.y, 0)));
check('crossing frame members create a geometric intersection snap', candidates.some((c) => c.kind === 'Intersection' && approx(c.point.x, 2000) && approx(c.point.y, 0)));
check('slab centre is available as a centre snap', candidates.some((c) => c.kind === 'Center' && approx(c.point.x, 6000) && approx(c.point.y, 2000)));

const preparedA = Snap.prepare(model, 0, { snapNodes: true, snapGrid: true });
const preparedB = Snap.prepare(model, 0, { snapNodes: true, snapGrid: true });
check('static snap geometry is cached for repeated pointer movement on one model revision', preparedA === preparedB);
const preparedNextRevision = Snap.prepare({ ...model, revision: 1 }, 0, { snapNodes: true, snapGrid: true });
check('snap cache invalidates when the model revision changes', preparedNextRevision !== preparedA);

const withGrid = Snap.buildCandidates(model, { x: 900, y: 900 }, 0, [], { snapNodes: false, snapGrid: true });
check('grid snap includes projections onto structural X grid lines', withGrid.some((c) => c.kind === 'Grid' && c.point.x === 0 && c.point.y === 900));
check('grid snap includes projections onto structural Y grid lines', withGrid.some((c) => c.kind === 'Grid' && c.point.x === 900 && c.point.y === 0));
check('grid snap includes grid intersections', withGrid.some((c) => c.kind === 'Intersection' && c.point.x === 4000 && c.point.y === 4000));

const anchored = Snap.buildCandidates(model, { x: 1200, y: 900 }, 0, [{ x: 1000, y: 1000, z: 0 }], { snapNodes: true, snapGrid: false });
check('first picked point generates X/Y axis-alignment inferences', anchored.some((c) => c.kind === 'Axis alignment' && c.point.x === 1000) && anchored.some((c) => c.kind === 'Axis alignment' && c.point.y === 1000));
check('first picked point generates perpendicular projection onto a structural edge', anchored.some((c) => c.kind === 'Perpendicular' && approx(c.point.x, 1000) && approx(c.point.y, 0)));

const chosen = Snap.resolveBest({ x: 2000, y: 0 }, candidates, (p) => ({ x: p.x, y: p.y }), 15);
check('screen-space resolver chooses the nearest matching point', chosen && approx(chosen.distance, 0));
check('intersection inference outranks a coincident midpoint', chosen && chosen.kind === 'Intersection');
const isolatedSnap = [{ kind: 'Endpoint', point: { x: 2000, y: 0, z: 0 } }];
check('screen-space snap tolerance accepts a point within 15 pixels', !!Snap.resolveBest({ x: 2015, y: 0 }, isolatedSnap, (p) => ({ x: p.x, y: p.y }), 15));
check('screen-space snap tolerance rejects a point beyond 15 pixels', !Snap.resolveBest({ x: 2016, y: 0 }, isolatedSnap, (p) => ({ x: p.x, y: p.y }), 15));

const perspectiveEdge = Snap.resolveBest(
  { x: 300, y: 300 },
  [{ kind: 'On edge', point: { x: 500, y: 500, z: 0 }, segment: { a: { x: 0, y: 0, z: 0 }, b: { x: 1000, y: 1000, z: 0 } } }],
  (p) => ({ x: p.x / (1 + p.y / 1000), y: p.y / (1 + p.y / 1000) }),
  2
);
check('nearest-on-edge inference solves the nearest point in projected screen space under perspective', perspectiveEdge && approx(perspectiveEdge.point.x, 428.57, 1));
check('disabled object snaps do not generate geometry candidates', Snap.buildCandidates(model, { x: 0, y: 0 }, 0, [], { snapNodes: false, snapGrid: false }).length === 0);

console.log(`Building snap tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
