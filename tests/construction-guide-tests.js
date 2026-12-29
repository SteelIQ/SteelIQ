/** Element-picked SketchUp-style construction guide regression tests. */
'use strict';
require('./_bootstrap.js');
require('../modules/building/placementCommands.js');
require('../modules/building/snapping.js');
require('../workspaces/building/buildingViewport.js');
require('../core/state.js');

const fs = require('fs');
const path = require('path');
const P = global.App.BuildingPlacement;
const Snap = global.App.BuildingSnap;
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}
function approx(a, b, tolerance = 1e-6) { return Math.abs(Number(a) - Number(b)) <= tolerance; }

const beam = {
  id: 'beam-guide-1', name: 'B1', type: 'beam', width: 300,
  start: { x: 0, y: 0, z: 3000 }, end: { x: 4000, y: 0, z: 3000 },
};
const beamRef = P.createGuideReference(beam, { x: 700, y: 150, z: 3000 });
check('picking a beam face resolves a real plan edge', !!beamRef && beamRef.elementId === beam.id && beamRef.segmentIndex >= 0);
check('beam edge reference preserves clicked elevation', beamRef && approx(beamRef.elevation, 3000));
check('beam edge reference returns a unit direction', beamRef && approx(Math.hypot(beamRef.direction.x, beamRef.direction.y), 1));

const beamEdgeSnap = { kind: 'Midpoint', sourceId: beam.id, point: { x: 2000, y: 0, z: 3000 } };
const snappedBeamRef = P.createGuideReference(beam, { x: 700, y: 150, z: 3000 }, beamEdgeSnap);
check('guide edge pick records the object snap kind and source element', snappedBeamRef && snappedBeamRef.snapKind === 'Midpoint' && snappedBeamRef.snapSourceId === beam.id);
check('centreline midpoint snaps are projected onto the same selected physical beam edge', snappedBeamRef && approx(snappedBeamRef.anchor.x, 2000) && approx(snappedBeamRef.anchor.y, 150));

const beamPlacement = P.placeGuideFromReference(beamRef, { x: beamRef.anchor.x, y: beamRef.anchor.y + 1250, z: 3000 });
check('guide offset is measured perpendicular to selected edge', beamPlacement && approx(Math.abs(beamPlacement.offsetMm), 1250));
check('guide origin is translated by signed normal offset', beamPlacement && approx(Math.hypot(beamPlacement.origin.x - beamRef.anchor.x, beamPlacement.origin.y - beamRef.anchor.y), 1250));
check('guide direction remains parallel to picked edge', beamPlacement && approx(Math.abs(beamPlacement.direction.x * beamRef.direction.x + beamPlacement.direction.y * beamRef.direction.y), 1));
const snappedOffset = P.placeGuideFromReference(beamRef, { x: 2000, y: 900, z: 3000 }, { kind: 'On edge', sourceId: beam.id, point: { x: 2000, y: 1300, z: 3000 } });
check('second guide pick uses a snapped object point instead of the raw cursor point', snappedOffset && approx(Math.abs(snappedOffset.offsetMm), 1150) && snappedOffset.snapKind === 'On edge');
check('guide placement retains the exact snapped target for viewport feedback', snappedOffset && snappedOffset.snapPoint && approx(snappedOffset.snapPoint.y, 1300));

const guide = P.createConstructionGuide(beamRef, { x: beamRef.anchor.x, y: beamRef.anchor.y + 900, z: 3000 }, { id: 'g-test-1', name: 'Guide 1', index: 1 });
check('persistent guide stores source element and edge reference', guide && guide.id === 'g-test-1' && guide.sourceElementId === beam.id && guide.sourceEdgeStart && guide.sourceEdgeEnd);
check('persistent guide records signed millimetre offset and elevation', guide && approx(Math.abs(guide.offsetMm), 900) && approx(guide.elevation, 3000));
check('guide rejects zero-offset placement on the same edge', (() => {
  try { P.createConstructionGuide(beamRef, { x: beamRef.anchor.x, y: beamRef.anchor.y, z: 3000 }); return false; }
  catch (error) { return /offset/.test(error.message); }
})());
check('guide reference rejects a missing picked element', P.createGuideReference(null, { x: 0, y: 0 }) === null);

const slab = {
  id: 'slab-guide-1', name: 'S1', type: 'slab',
  corners: [{ x: 0, y: 0, z: 3000 }, { x: 6000, y: 0, z: 3000 }, { x: 6000, y: 4000, z: 3000 }, { x: 0, y: 4000, z: 3000 }],
};
const slabRef = P.createGuideReference(slab, { x: 2400, y: 0, z: 3000 });
check('slab top-face picking selects a polygon boundary edge', slabRef && slabRef.elementId === slab.id && approx(slabRef.edgeStart.y, 0) && approx(slabRef.edgeEnd.y, 0));

const column = { id: 'column-guide-1', name: 'C1', type: 'column', x: 2000, y: 2000, width: 300, depth: 450, rotation: 0 };
const columnRef = P.createGuideReference(column, { x: 2150, y: 2050, z: 3000 });
check('column face picking resolves one of its physical section edges', columnRef && columnRef.elementId === column.id && columnRef.length > 0);

const footing = { id: 'footing-guide-1', name: 'F1', type: 'footing', x: 3000, y: 3000, widthX: 1800, widthY: 1500, rotation: 20 };
const footingRef = P.createGuideReference(footing, { x: 3900, y: 3000, z: -500 });
check('rotated footing picking uses its rotated physical plan outline', footingRef && footingRef.elementId === footing.id && footingRef.segmentIndex >= 0);

const guideSnapModel = {
  grids: { x: [], y: [] },
  storeys: [{ id: 'gf', elevation: 0 }, { id: 'l1', elevation: 3000 }],
  physicalElements: [
    { id: 'JC1', type: 'column', x: 2000, y: 2000, width: 400, depth: 400, baseStoreyId: 'gf', topStoreyId: 'l1' },
    { id: 'JB1', type: 'beam', start: { x: 2000, y: 2000, z: 3000 }, end: { x: 6000, y: 2000, z: 3000 }, width: 300, depth: 450 },
    { id: 'JS1', type: 'stair', x: 8000, y: 2000, width: 1500, depth: 3000, rotation: 15, baseStoreyId: 'gf', topStoreyId: 'l1', stairInstance: { geometry: { width: 1500, length: 3000 } } },
  ],
};
const guideCandidates = Snap.buildGuideCandidates(guideSnapModel, { x: 2000, y: 2000 }, 3000, { snapGrid: false });
check('guide snap candidates include actual physical member edges and on-edge projections', guideCandidates.some((item) => item.kind === 'On edge' && item.physicalBoundary && item.sourceId === 'JB1'));
check('guide snap candidates include structural beam/column joint nodes', guideCandidates.some((item) => item.kind === 'Joint' && item.sourceIds && item.sourceIds.includes('JC1') && item.sourceIds.includes('JB1')));
check('guide snap candidates include rotated staircase footprint corners and edges', guideCandidates.some((item) => item.sourceId === 'JS1' && item.kind === 'Corner') && guideCandidates.some((item) => item.sourceId === 'JS1' && item.kind === 'On edge'));
const mixedElementSnapModel = {
  grids: { x: [], y: [] },
  storeys: [{ id: 'gf', elevation: 0 }, { id: 'l1', elevation: 3000 }],
  physicalElements: [
    { id: 'GS1', type: 'slab', thickness: 150, corners: [{ x: 0, y: 5000, z: 3000 }, { x: 4000, y: 5000, z: 3000 }, { x: 4000, y: 8000, z: 3000 }, { x: 0, y: 8000, z: 3000 }] },
    { id: 'GW1', type: 'wall', start: { x: 5000, y: 5000, z: 0 }, end: { x: 9000, y: 5000, z: 0 }, thickness: 200, baseStoreyId: 'gf', topStoreyId: 'l1' },
    { id: 'GF1', type: 'footing', x: 11000, y: 6500, widthX: 1800, widthY: 1500, storeyId: 'gf', thickness: 500, rotation: 25 },
    { id: 'GC1', type: 'column', x: 14000, y: 6500, width: 400, depth: 450, baseStoreyId: 'gf', topStoreyId: 'l1', rotation: 35 },
  ],
};
const mixedCandidates = [
  ...Snap.buildGuideCandidates(mixedElementSnapModel, { x: 1000, y: 5000 }, 3000, { snapGrid: false }),
  ...Snap.buildGuideCandidates(mixedElementSnapModel, { x: 6000, y: 5000 }, 1500, { snapGrid: false }),
  ...Snap.buildGuideCandidates(mixedElementSnapModel, { x: 11000, y: 6500 }, 0, { snapGrid: false }),
  ...Snap.buildGuideCandidates(mixedElementSnapModel, { x: 14000, y: 6500 }, 1500, { snapGrid: false }),
];
check('guide snapping exposes actual polygon edges for slabs, walls and rotated footings', ['GS1', 'GW1', 'GF1'].every((id) => mixedCandidates.some((item) => item.sourceId === id && item.kind === 'On edge' && item.physicalBoundary)));
check('guide snapping exposes rotated column corners and physical boundary edges', mixedCandidates.some((item) => item.sourceId === 'GC1' && item.kind === 'Corner') && mixedCandidates.some((item) => item.sourceId === 'GC1' && item.kind === 'On edge' && item.physicalBoundary));
const jointSnap = Snap.resolveBest({ x: 2000, y: 2000 }, guideCandidates, (point) => ({ x: point.x, y: point.y }), 1);
check('guide snap resolver prefers an exact multi-element joint over a coincident endpoint', jointSnap && jointSnap.kind === 'Joint' && jointSnap.sourceIds.includes('JC1') && jointSnap.sourceIds.includes('JB1'));
const boundarySnap = Snap.resolveBest({ x: 4000, y: 2149 }, guideCandidates, (point) => ({ x: point.x, y: point.y }), 3);
check('guide snap resolver locks to the nearest real physical edge', boundarySnap && ['On edge', 'Midpoint', 'Corner'].includes(boundarySnap.kind) && boundarySnap.sourceId === 'JB1' && approx(boundarySnap.point.y, 2150, 1));

// Universal snap regression: normal create/edit candidates must now use the
// same element-boundary graph previously reserved for Place Guide.
const universalBeam = Snap.buildUniversalCandidates(guideSnapModel, { x: 2000, y: 2149, z: 3000 }, 3000, [], { snapNodes: true, snapGrid: false });
check('normal modelling candidates include real beam side edges, not only beam centrelines', universalBeam.some((item) => item.sourceId === 'JB1' && item.kind === 'On edge' && item.physicalBoundary));
check('normal modelling candidates expose physical staircase corners and side edges', universalBeam.some((item) => item.sourceId === 'JS1' && item.kind === 'Corner' && item.physicalBoundary) && universalBeam.some((item) => item.sourceId === 'JS1' && item.kind === 'On edge' && item.physicalBoundary));
const universalSlab = Snap.buildUniversalCandidates(mixedElementSnapModel, { x: 1000, y: 5000, z: 3000 }, 3000, [], { snapNodes: true, snapGrid: false });
const universalWall = Snap.buildUniversalCandidates(mixedElementSnapModel, { x: 6000, y: 5000, z: 1500 }, 1500, [], { snapNodes: true, snapGrid: false });
const universalFooting = Snap.buildUniversalCandidates(mixedElementSnapModel, { x: 11000, y: 6500, z: 0 }, 0, [], { snapNodes: true, snapGrid: false });
check('universal snap graph includes slab polygon boundaries', universalSlab.some((item) => item.sourceId === 'GS1' && item.kind === 'On edge' && item.physicalBoundary));
check('universal snap graph includes shear-wall physical faces and boundaries', universalWall.some((item) => item.sourceId === 'GW1' && item.kind === 'On edge' && item.physicalBoundary));
check('universal snap graph includes rotated footing boundaries', universalFooting.some((item) => item.sourceId === 'GF1' && item.kind === 'On edge' && item.physicalBoundary));
const filteredSnap = Snap.resolveBest({ x: 2000, y: 2000 }, [
  { kind: 'Endpoint', point: { x: 2000, y: 2000, z: 0 } },
  { kind: 'Midpoint', point: { x: 2001, y: 2000, z: 0 } },
], (point) => ({ x: point.x, y: point.y }), 15, { endpoints: false, midpoints: true });
check('advanced snap-mode settings disable selected snap types without disabling other modes', filteredSnap && filteredSnap.kind === 'Midpoint');

const model = global.App.BuildingModel.createDefaultModel();
const normalized = global.App.BuildingModel.normalizeModel({ ...model, constructionGuides: [guide] });
check('construction guides survive BuildingModel normalization', Array.isArray(normalized.constructionGuides) && normalized.constructionGuides.length === 1 && normalized.constructionGuides[0].id === guide.id);
check('legacy projects without guides normalize to an empty guide list', global.App.BuildingModel.normalizeModel(model).constructionGuides.length === 0);

const projectState = global.App.state;
projectState.buildingModel.analytical.status = 'current';
const revisionBeforeGuide = projectState.buildingModel.revision;
projectState.updateBuildingModel((draft) => { draft.constructionGuides.push(guide); }, { metadataOnly: true });
check('placing a construction guide does not change the physical model revision', projectState.buildingModel.revision === revisionBeforeGuide);
check('placing a construction guide does not invalidate analytical results', projectState.buildingModel.analytical.status === 'current');
check('guide metadata is persisted through the normal project-state update path', projectState.buildingModel.constructionGuides.length === 1 && projectState.buildingModel.constructionGuides[0].id === guide.id);

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const workspace = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
const viewport = fs.readFileSync(path.join(root, 'workspaces/building/buildingViewport.js'), 'utf8');
check('Guides command sits directly inside the Create & Edit command grid beside footing/slab tools', html.includes('data-building-guide-command="place"') && html.includes('class="building-guide-tool-command"') && html.indexOf('data-building-guide-command="place"') > html.indexOf('data-building-tool="footing"') && html.indexOf('data-building-guide-command="place"') < html.indexOf('data-building-workstation-panel="view"'));
check('Guides command has a Tape Measure style T shortcut, subtle bronze treatment and clear-guides action', html.includes('Guides <kbd>T</kbd>') && html.includes('data-building-guide-command="clear"') && workspace.includes("event.key === 't'") && fs.readFileSync(path.join(root, 'css/building.css'), 'utf8').includes('building-guide-tool-command'));
check('workspace handles edge pick, persistent guide commit and clear-all action without invalidating analysis', workspace.includes('onGuidePick: (reference) => handleGuidePick(reference)') && workspace.includes('onGuidePlace: (placement) => handleGuidePlace(placement)') && workspace.includes('model.constructionGuides.push(guide)') && workspace.includes('model.constructionGuides = [];') && workspace.includes('{ metadataOnly: true }'));
check('viewport ray-picks actual visible geometry and resolves guide snaps in screen space for both picks', viewport.includes('pickElementHit(makeRaycaster(event))') && viewport.includes('resolveGuideSnapAtPointer(hit.point, event, hit.point.z)') && viewport.includes('resolveGuideSnapAtPointer(cursor, event, elevation)') && viewport.includes('showGuidePickPreview(candidate)') && viewport.includes('showGuidePlacementPreview(placement)'));
check('guide viewport shows zoom-aware object-snap ring and labelled snap kind', viewport.includes('function addGuideSnapFeedback') && viewport.includes('new THREE.RingGeometry') && viewport.includes('SNAP`'));
check('viewport renders persistent construction guides independently of placement previews', viewport.includes('renderConstructionGuides(model)') && viewport.includes('guideGroup = new THREE.Group()'));

console.log(`Construction guide tests: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
