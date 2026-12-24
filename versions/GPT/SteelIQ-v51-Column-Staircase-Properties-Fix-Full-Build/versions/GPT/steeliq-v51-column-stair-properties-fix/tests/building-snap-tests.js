/** Pure geometry tests for Building Modeler object snaps and inferences. */
'use strict';
require('./_bootstrap.js');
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
check('grid snap includes projections onto structural X grid lines', withGrid.some((c) => c.kind === 'Grid X' && c.point.x === 0 && c.point.y === 900));
check('grid snap includes projections onto structural Y grid lines', withGrid.some((c) => c.kind === 'Grid Y' && c.point.x === 900 && c.point.y === 0));
check('grid snap includes exact two-axis grid intersections', withGrid.some((c) => c.kind === 'Grid intersection' && c.point.x === 4000 && c.point.y === 4000));

const anchored = Snap.buildCandidates(model, { x: 1200, y: 900 }, 0, [{ x: 1000, y: 1000, z: 0 }], { snapNodes: true, snapGrid: false });
check('first picked point generates X/Y axis-alignment inferences', anchored.some((c) => c.kind === 'Axis alignment' && c.point.x === 1000) && anchored.some((c) => c.kind === 'Axis alignment' && c.point.y === 1000));
check('first picked point generates perpendicular projection onto a structural edge', anchored.some((c) => c.kind === 'Perpendicular' && approx(c.point.x, 1000) && approx(c.point.y, 0)));
check('axis-alignment candidate carries a red/green construction guide', anchored.some((c) => c.kind === 'Axis alignment' && ['axis-x', 'axis-y'].includes(c.guide && c.guide.type) && c.guide.start && c.guide.end));
check('perpendicular inference carries its exact construction connector', anchored.some((c) => c.kind === 'Perpendicular' && c.guide && c.guide.type === 'perpendicular' && c.guide.start && c.guide.end));

const extensionCandidates = Snap.buildCandidates(model, { x: 5000, y: 0 }, 0, [{ x: 3000, y: 1000, z: 0 }], { snapNodes: true, snapGrid: false });
check('edge endpoint extension produces a projected snap beyond the real segment', extensionCandidates.some((c) => c.kind === 'Extension' && approx(c.point.x, 5000) && approx(c.point.y, 0)));
check('edge endpoint extension includes an amber construction guide from the endpoint', extensionCandidates.some((c) => c.kind === 'Extension' && c.guide && c.guide.type === 'extension' && c.guide.start.x === 4000 && c.guide.end.x === 5000));
const parallelCandidates = Snap.buildCandidates(model, { x: 3000, y: 1010 }, 0, [{ x: 0, y: 1000, z: 0 }, { x: 1000, y: 1000, z: 0 }], { snapNodes: true, snapGrid: false });
check('two accepted points generate a parallel inference snap on the extended segment direction', parallelCandidates.some((c) => c.kind === 'Parallel' && approx(c.point.x, 3000) && approx(c.point.y, 1000)));
check('parallel inference exposes a long purple guide through the latest accepted point', parallelCandidates.some((c) => c.kind === 'Parallel' && c.guide && c.guide.type === 'parallel' && Math.abs(c.guide.end.x - c.guide.start.x) > 3000));
const inferenceDisabled = Snap.buildCandidates(model, { x: 3000, y: 1010 }, 0, [{ x: 0, y: 1000, z: 0 }, { x: 1000, y: 1000, z: 0 }], { snapNodes: true, snapGrid: false, inferenceGuides: false });
check('turning off inference guides removes construction candidates without disabling object snaps', !inferenceDisabled.some((c) => ['Axis alignment', 'Perpendicular', 'Parallel', 'Extension'].includes(c.kind)) && inferenceDisabled.some((c) => c.kind === 'Endpoint'));
const noObjectSnapAxis = Snap.buildCandidates(model, { x: 2800, y: 1008 }, 0, [{ x: 1000, y: 1000, z: 0 }], { snapNodes: false, snapGrid: false, inferenceGuides: true });
check('axis and coordinate alignment guides remain usable when Object Snap is turned off', noObjectSnapAxis.some((c) => c.kind === 'Axis alignment' && c.guide && c.guide.type === 'axis-x') && !noObjectSnapAxis.some((c) => c.kind === 'Endpoint'));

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



// Regression: existing structural geometry must win over a nearby grid line.
const isolatedColumnModel = { grids: model.grids, storeys: model.storeys, physicalElements: [model.physicalElements[0]] };
const gridNearColumn = Snap.buildCandidates(isolatedColumnModel, { x: 0, y: 8 }, 0, [], { snapNodes: true, snapGrid: true });
const columnPreferred = Snap.resolveBest({ x: 0, y: 8 }, gridNearColumn, (p) => ({ x: p.x, y: p.y }), 15);
check('column centre snap wins over a nearer grid-line projection', columnPreferred && columnPreferred.kind === 'Center' && columnPreferred.sourceId === 'C1');

// A cursor inside the column top face can become a face snap. This lets a
// slab corner land on the actual support face instead of being dragged onto
// a nearby grid axis.
const columnFaceCandidates = Snap.buildCandidates(model, { x: 80, y: 80 }, 3000, [], { snapNodes: true, snapGrid: true });
const faceSnap = Snap.resolveBest({ x: 80, y: 80 }, columnFaceCandidates, (p) => ({ x: p.x, y: p.y }), 15);
check('column top-face region is exposed as a face snap at first-floor elevation', columnFaceCandidates.some((c) => c.kind === 'Face' && c.sourceId === 'C1'));
check('column face snap wins over grid fallback for slab placement', faceSnap && faceSnap.kind === 'Face' && faceSnap.sourceId === 'C1' && approx(faceSnap.point.x, 80) && approx(faceSnap.point.y, 80));


// Four-support slab placement: each of the three defining points should snap
// to its column centre/top support, even though every support is also on a
// structural grid intersection.
const supportModel = {
  grids: model.grids,
  storeys: model.storeys,
  physicalElements: [
    { id: 'SC1', type: 'column', x: 0, y: 0, width: 300, depth: 450, baseStoreyId: 'gf', topStoreyId: 'l1' },
    { id: 'SC2', type: 'column', x: 4000, y: 0, width: 300, depth: 450, baseStoreyId: 'gf', topStoreyId: 'l1' },
    { id: 'SC3', type: 'column', x: 4000, y: 4000, width: 300, depth: 450, baseStoreyId: 'gf', topStoreyId: 'l1' },
    { id: 'SC4', type: 'column', x: 0, y: 4000, width: 300, depth: 450, baseStoreyId: 'gf', topStoreyId: 'l1' },
  ],
};
const pickedSupportIds = [[0, 0], [4000, 0], [4000, 4000]].map(([x, y]) => {
  const pointer = { x, y };
  const prepared = Snap.buildCandidates(supportModel, pointer, 3000, [], { snapNodes: true, snapGrid: true });
  return Snap.resolveBest(pointer, prepared, (p) => ({ x: p.x, y: p.y }), 15);
});
check('slab defining points snap to all three selected column supports', pickedSupportIds.every((snap, i) => snap && snap.sourceId === `SC${i + 1}` && approx(snap.point.x, [[0,0],[4000,0],[4000,4000]][i][0]) && approx(snap.point.y, [[0,0],[4000,0],[4000,4000]][i][1])));

// At a grid crossing, exact intersection is selected rather than only one
// axis being locked. Otherwise, grid snapping can silently leave the other
// coordinate at an arbitrary floating value.
const crossingCandidates = Snap.buildCandidates(model, { x: 12, y: 12 }, 0, [], { snapNodes: false, snapGrid: true });
const crossingSnap = Snap.resolveBest({ x: 12, y: 12 }, crossingCandidates, (p) => ({ x: p.x, y: p.y }), 15);
check('two-axis grid intersection wins when pointer is close to the crossing', crossingSnap && crossingSnap.kind === 'Grid intersection' && crossingSnap.point.x === 0 && crossingSnap.point.y === 0);


// In an oblique view the projected X/Y grid lines can meet at a very acute
// angle. A pointer can be within 15px of both axes while the crossing itself
// is much farther than 15px. Both axis hits must still resolve to that exact
// crossing rather than locking only one coordinate.
const theta = 20 * Math.PI / 180;
const pointerDistance = 80;
const pointerAngle = theta / 2;
const obliquePointer = { x: pointerDistance * Math.cos(pointerAngle), y: pointerDistance * Math.sin(pointerAngle) };
const projection = (p) => ({ x: Number(p.x) + Number(p.y) * Math.cos(theta), y: Number(p.y) * Math.sin(theta) });
const obliqueCandidates = [
  { kind: 'Grid X', gridId: 'xA', point: { x: 0, y: pointerDistance * Math.cos(pointerAngle - theta), z: 0 } },
  { kind: 'Grid Y', gridId: 'y1', point: { x: pointerDistance * Math.cos(pointerAngle), y: 0, z: 0 } },
  { kind: 'Grid intersection', gridXId: 'xA', gridYId: 'y1', point: { x: 0, y: 0, z: 0 } },
];
const obliqueGridSnap = Snap.resolveBest(obliquePointer, obliqueCandidates, projection, 15);
check('acute-angle projected axes lock to their common two-axis intersection', obliqueGridSnap && obliqueGridSnap.kind === 'Grid intersection' && obliqueGridSnap.point.x === 0 && obliqueGridSnap.point.y === 0);

// The rotated-footprint hit test must work for a rotated column as well.
const rotatedModel = {
  grids: { x: [], y: [] },
  storeys: [{ id: 'gf', elevation: 0 }, { id: 'l1', elevation: 3000 }],
  physicalElements: [{ id: 'CR', type: 'column', x: 1000, y: 1000, width: 300, depth: 500, rotation: 90, baseStoreyId: 'gf', topStoreyId: 'l1' }],
};
const rotatedFace = Snap.buildCandidates(rotatedModel, { x: 1200, y: 1100 }, 3000, [], { snapNodes: true, snapGrid: false });
check('column face inference respects rotated section orientation', rotatedFace.some((c) => c.kind === 'Face' && c.sourceId === 'CR'));

// Active-level snapping must ignore horizontal members on other storeys while
// still allowing the top/bottom footprint of vertically continuous columns.
const levelSnapModel = {
  grids: { x: [], y: [] },
  storeys: [{ id: 'gf', elevation: 0 }, { id: 'ff', elevation: 3000 }, { id: 'tf', elevation: 6000 }],
  physicalElements: [
    { id: 'B-GF', type: 'beam', start: { x: 0, y: 0, z: 0 }, end: { x: 3000, y: 0, z: 0 } },
    { id: 'B-FF', type: 'beam', start: { x: 0, y: 1000, z: 3000 }, end: { x: 3000, y: 1000, z: 3000 } },
    { id: 'C-LOW', type: 'column', x: 1000, y: 2000, width: 300, depth: 300, baseStoreyId: 'gf', topStoreyId: 'ff' },
    { id: 'C-HIGH', type: 'column', x: 1000, y: 2000, width: 300, depth: 300, baseStoreyId: 'ff', topStoreyId: 'tf' },
  ],
};
const ffSnapCandidates = Snap.buildCandidates(levelSnapModel, { x: 1000, y: 2000 }, 3000, [], { snapNodes: true, snapGrid: false });
check('active-level snap excludes beam endpoints from other storeys', !ffSnapCandidates.some((c) => c.sourceId === 'B-GF') && ffSnapCandidates.some((c) => c.sourceId === 'B-FF'));
check('vertical column stack remains snap-aligned across the shared level datum', ['C-LOW', 'C-HIGH'].every((id) => ffSnapCandidates.some((c) => c.sourceId === id && c.kind === 'Corner')));

console.log(`Building snap tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
