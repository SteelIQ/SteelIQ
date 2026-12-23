/**
 * Building Modeler construction-grid layout tests.
 * Run as part of node tests/run-all.js.
 * These tests exercise the grid layout without requiring WebGL or a DOM.
 */
'use strict';
require('./_bootstrap.js');

const B = global.App.BuildingModel;
require('../workspaces/building/buildingViewport.js');
const Viewport = global.App.BuildingViewport;
const fs = require('fs');
const path = require('path');
const viewportSource = fs.readFileSync(path.join(__dirname, '../workspaces/building/buildingViewport.js'), 'utf8');
const moduleSwitchSource = fs.readFileSync(path.join(__dirname, '../ui/moduleSwitch.js'), 'utf8');
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}

{
  const empty = { grids: { x: [], y: [] }, storeys: [], physicalElements: [] };
  const layout = Viewport.getGridLayout(empty);
  check('blank model receives adaptive X drafting grid lines', layout.minorX.length >= 5);
  check('blank model receives adaptive Y drafting grid lines', layout.minorY.length >= 5);
  check('blank model grid spacing is a positive engineering increment', layout.minorStep > 0);
  check('blank model has valid extents around the origin', layout.minX < 0 && layout.maxX > 0 && layout.minY < 0 && layout.maxY > 0);
}

{
  const model = B.createDefaultModel();
  const layout = Viewport.getGridLayout(model);
  check('structural X axes are retained in the visible grid layout', layout.structuralX.length === 3);
  check('structural Y axes are retained in the visible grid layout', layout.structuralY.length === 3);
  check('regular drafting grid is independent of structural axes', layout.minorX.length > layout.structuralX.length && layout.minorY.length > layout.structuralY.length);
}

{
  const custom = {
    grids: { x: [{ id: 'x1', label: 'A', position: -2500 }, { id: 'x2', label: 'B', position: 12500 }], y: [{ id: 'y1', label: '1', position: 2500 }] },
    storeys: [{ id: 'gf', shortName: 'GF', elevation: 0 }],
    physicalElements: [],
  };
  const layout = Viewport.getGridLayout(custom);
  check('custom negative and positive structural coordinates are retained', layout.structuralX[0].position === -2500 && layout.structuralX[1].position === 12500);
  check('adaptive grid caps the number of lines for large extents', layout.minorX.length <= 160 && layout.minorY.length <= 160);
}

// Rendering/lifecycle regression checks: geometry must reach the live scene,
// and the hidden-at-boot workspace must resize/refit when first activated.
check('viewport renders a native Three.js GridHelper', /new THREE\.GridHelper\(/.test(viewportSource));
check('grid helper depth-tests against solid geometry for a SketchUp-like shaded view', /mat\.depthTest = true/.test(viewportSource));
check('viewport uses a lit ground plane that can receive model shadows', /new THREE\.MeshStandardMaterial\(\{[\s\S]*?roughness: 1/.test(viewportSource) && /plane\.receiveShadow = true/.test(viewportSource));
check('middle mouse orbits and right mouse pans', /MIDDLE: THREE\.MOUSE\.ROTATE, RIGHT: THREE\.MOUSE\.PAN/.test(viewportSource));
check('wheel zoom is handled by the cursor-centred navigation handler', /function onCursorWheel\(event\)/.test(viewportSource) && /controls\.enableZoom = false/.test(viewportSource));
check('double-click sets the orbit focus point', /function onDoubleClick\(event\)/.test(viewportSource));
check('snap feedback is shown using a marker and object-snap label', /function addSnapFeedback\(point, kind\)/.test(viewportSource));
check('viewport observes both its host and flex parent for resize', /resizeObserver\.observe\(host\)/.test(viewportSource) && /resizeObserver\.observe\(observedContainer\)/.test(viewportSource));
check('building module activation explicitly resizes and refits the viewport', /BuildingViewport\.activate\(\)/.test(moduleSwitchSource));
check('viewport exposes an activation lifecycle for visible workspace layout', /function activate\(\)/.test(viewportSource));
check('viewport resize updates the canvas inline CSS dimensions after hidden startup', /renderer\.setSize\(width, height, true\)/.test(viewportSource));

console.log(`Building Modeler grid tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
