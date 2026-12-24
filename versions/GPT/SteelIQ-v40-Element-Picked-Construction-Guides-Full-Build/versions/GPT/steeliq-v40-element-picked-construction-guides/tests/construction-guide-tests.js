/** Element-picked SketchUp-style construction guide regression tests. */
'use strict';
require('./_bootstrap.js');
require('../modules/building/placementCommands.js');
require('../workspaces/building/buildingViewport.js');
require('../core/state.js');

const fs = require('fs');
const path = require('path');
const P = global.App.BuildingPlacement;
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

const beamPlacement = P.placeGuideFromReference(beamRef, { x: beamRef.anchor.x, y: beamRef.anchor.y + 1250, z: 3000 });
check('guide offset is measured perpendicular to selected edge', beamPlacement && approx(Math.abs(beamPlacement.offsetMm), 1250));
check('guide origin is translated by signed normal offset', beamPlacement && approx(Math.hypot(beamPlacement.origin.x - beamRef.anchor.x, beamPlacement.origin.y - beamRef.anchor.y), 1250));
check('guide direction remains parallel to picked edge', beamPlacement && approx(Math.abs(beamPlacement.direction.x * beamRef.direction.x + beamPlacement.direction.y * beamRef.direction.y), 1));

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
check('Create & Edit and View & Display share the Place Guide command outside either panel', html.includes('data-building-guide-command="place"') && html.indexOf('data-building-guide-command="place"') < html.indexOf('data-building-workstation-panel="create"'));
check('Place Guide has a Tape Measure style T shortcut and clear-guides action', html.includes('Place Guide <kbd>T</kbd>') && html.includes('data-building-guide-command="clear"') && workspace.includes("event.key === 't'"));
check('workspace handles edge pick, persistent guide commit and clear-all action without invalidating analysis', workspace.includes('onGuidePick: (reference) => handleGuidePick(reference)') && workspace.includes('onGuidePlace: (placement) => handleGuidePlace(placement)') && workspace.includes('model.constructionGuides.push(guide)') && workspace.includes('model.constructionGuides = [];') && workspace.includes('{ metadataOnly: true }'));
check('viewport ray-picks actual visible structural geometry and previews edge/offset phases', viewport.includes('pickElementHit(makeRaycaster(event))') && viewport.includes('showGuidePickPreview(candidate)') && viewport.includes('showGuidePlacementPreview(placement)'));
check('viewport renders persistent construction guides independently of placement previews', viewport.includes('renderConstructionGuides(model)') && viewport.includes('guideGroup = new THREE.Group()'));

console.log(`Construction guide tests: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
