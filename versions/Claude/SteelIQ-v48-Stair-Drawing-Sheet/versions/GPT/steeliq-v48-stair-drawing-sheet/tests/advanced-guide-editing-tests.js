/** v43 guide editing, exact offset, locking, parallel-copy and source-anchor tests. */
'use strict';
require('./_bootstrap.js');
require('../modules/building/placementCommands.js');
const fs = require('fs');
const path = require('path');
const P = global.App.BuildingPlacement;
let pass = 0, fail = 0;
function check(label, condition) { if (condition) pass += 1; else { fail += 1; console.log(`FAIL: ${label}`); } }
function near(a, b, tolerance = 1e-6) { return Math.abs(Number(a) - Number(b)) <= tolerance; }

const beam = { id: 'v43-beam', type: 'beam', name: 'B-V43', width: 300,
  start: { x: 0, y: 0, z: 3000 }, end: { x: 5000, y: 0, z: 3000 } };
const reference = P.createGuideReference(beam, { x: 1800, y: 150, z: 3000 });
const placement = P.placeGuideFromReference(reference, { x: 1800, y: 800, z: 3000 });
const guide = { id: 'v43-g1', name: 'Guide 1', type: 'parallel-edge', locked: false, anchorMode: 'free', ...placement };
check('new guide placement stores its source-edge anchor', guide.sourceEdgeAnchor && near(guide.sourceEdgeAnchor.x, 1800) && near(guide.sourceEdgeAnchor.y, 150));
check('new guide placement stores its fractional edge parameter', near(guide.sourceEdgeT, 0.36));

const adjusted = P.setConstructionGuideOffset(guide, 1250.5);
check('exact positive offset is retained without integer rounding', near(adjusted.offsetMm, 1250.5));
check('applying offset moves origin along the stored normal only', near(adjusted.origin.x, 1800) && near(adjusted.origin.y, 1400.5));
check('offset editing preserves its source edge anchor', near(adjusted.sourceEdgeAnchor.x, 1800) && near(adjusted.sourceEdgeAnchor.y, 150));
const negative = P.setConstructionGuideOffset(adjusted, -325.25);
check('negative signed offsets are supported', near(negative.offsetMm, -325.25) && near(negative.origin.y, -175.25));
check('locked guides reject offset edits', (() => { try { P.setConstructionGuideOffset({ ...guide, locked: true }, 500); return false; } catch (error) { return /unlock/i.test(error.message); } })());
check('invalid numeric offsets are rejected', (() => { try { P.setConstructionGuideOffset(guide, NaN); return false; } catch (error) { return /valid guide offset/i.test(error.message); } })());

const copies = P.duplicateConstructionGuides(guide, 600, 3, { idPrefix: 'v43-copy' });
check('parallel duplicate creates the requested number of copies', copies.length === 3);
check('parallel copies use exact cumulative spacing from source offset', copies.every((copy, index) => near(copy.offsetMm, guide.offsetMm + 600 * (index + 1))));
check('parallel copies receive unique IDs and names', new Set(copies.map((copy) => copy.id)).size === 3 && copies[0].name === 'Guide 1 copy 1');
check('parallel copies are editable even when their source was locked', P.duplicateConstructionGuides({ ...guide, locked: true }, 450, 1)[0].locked === false);
check('copy count above 20 is rejected', (() => { try { P.duplicateConstructionGuides(guide, 500, 21); return false; } catch (error) { return /1 and 20/i.test(error.message); } })());
check('zero copy spacing is rejected', (() => { try { P.duplicateConstructionGuides(guide, 0, 1); return false; } catch (error) { return /spacing/i.test(error.message); } })());

const elementLocked = { ...guide, anchorMode: 'element', sourceSegmentIndex: 0, sourceEdgeT: 0.36 };
const movedBeam = { ...beam, start: { x: 1000, y: 2000, z: 3000 }, end: { x: 6000, y: 2000, z: 3000 } };
const reanchored = P.reanchorConstructionGuide(elementLocked, movedBeam);
check('follow-element guide tracks translated source edge', near(reanchored.sourceEdgeAnchor.x, 2800) && near(reanchored.sourceEdgeAnchor.y, 2150));
check('follow-element guide preserves signed offset from moved edge', near(reanchored.origin.x, 2800) && near(reanchored.origin.y, 2800));
check('free guide is not changed by element re-anchor helper', P.reanchorConstructionGuide(guide, movedBeam) === guide);

const workspace = fs.readFileSync(path.join(__dirname, '../workspaces/building/buildingWorkspace.js'), 'utf8');
const viewport = fs.readFileSync(path.join(__dirname, '../workspaces/building/buildingViewport.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
check('workspace supports selected guide callback from 3D viewport', workspace.includes('onGuideSelect: (id) => selectConstructionGuide(id)'));
check('workspace exposes offset, duplicate, lock and delete actions', ['offset','duplicate','lock','delete'].every((action) => workspace.includes(`action === '${action}'`)));
check('workspace persists guide edits as metadata-only updates', (workspace.match(/metadataOnly: true/g) || []).length >= 5);
check('Delete key removes a selected guide in select mode', workspace.includes("event.key === 'Delete' || event.key === 'Backspace') && activeTool === 'select' && selectedGuideId"));
check('viewport renders selected guide with a distinct highlight', viewport.includes("options.selected ? '#45c4ef'"));
check('viewport ray-picks guide line IDs before physical elements', (() => { const block = viewport.slice(viewport.indexOf("if (place && settings.tool === 'select')"), viewport.indexOf('const result = intersectionFromPointer(event)')); return block.indexOf('pickConstructionGuide(raycaster)') >= 0 && block.indexOf('pickConstructionGuide(raycaster)') < block.indexOf('pickElement(raycaster)'); })());
check('element-following guide is re-anchored from live source geometry', viewport.includes('reanchorConstructionGuide(guide, sourceElement)'));
check('guide editor exposes exact offset, reference mode and copy controls', ['building-guide-offset','building-guide-anchor-mode','building-guide-copy-spacing','building-guide-copy-count'].every((id) => html.includes(`id="${id}"`)));
console.log(`${pass} passed, ${fail} failed.`);
process.exitCode = fail ? 1 : 0;
