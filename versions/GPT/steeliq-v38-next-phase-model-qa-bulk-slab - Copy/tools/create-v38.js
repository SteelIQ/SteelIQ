'use strict';

/**
 * Create a full v38 application folder from an extracted v37 folder, without
 * modifying v37. Usage:
 *   node tools/create-v38.js <path-to-v37-folder> [path-to-v38-folder]
 */
const fs = require('fs');
const path = require('path');

const overlayRoot = path.resolve(__dirname, '..');
const defaultSource = path.resolve(overlayRoot, '..', 'steeliq-v37-next-phase-model-qa-bulk-slab');
const sourceDir = path.resolve(process.argv[2] || defaultSource);
const targetDir = path.resolve(process.argv[3] || path.join(path.dirname(sourceDir), 'steeliq-v38-sketchup-inference-guides-app'));

function fail(message) { console.error('[v38] ' + message); process.exit(1); }
function replaceOnce(source, before, after, label) {
  const index = source.indexOf(before);
  if (index < 0) fail('Could not find expected v37 integration point: ' + label);
  if (source.indexOf(before, index + before.length) >= 0) fail('Integration point is ambiguous: ' + label);
  return source.slice(0, index) + after + source.slice(index + before.length);
}
function replaceAll(source, before, after) {
  return source.split(before).join(after);
}

if (!fs.existsSync(path.join(sourceDir, 'index.html')) || !fs.existsSync(path.join(sourceDir, 'modules/building/snapping.js'))) {
  fail('Source must be the extracted v37 project folder (index.html and modules/building/snapping.js are required).');
}
if (fs.existsSync(targetDir)) fail('Target already exists; refusing to overwrite: ' + targetDir);

fs.cpSync(sourceDir, targetDir, { recursive: true });

const overlayModule = path.join(overlayRoot, 'modules/building/inferenceGuides.js');
const overlayTest = path.join(overlayRoot, 'tests/building-inference-guides-tests.js');
const overlayTool = path.join(overlayRoot, 'tools/create-v38.js');
fs.mkdirSync(path.join(targetDir, 'modules/building'), { recursive: true });
fs.mkdirSync(path.join(targetDir, 'tests'), { recursive: true });
fs.copyFileSync(overlayModule, path.join(targetDir, 'modules/building/inferenceGuides.js'));
fs.copyFileSync(overlayTest, path.join(targetDir, 'tests/building-inference-guides-tests.js'));
fs.mkdirSync(path.join(targetDir, 'tools'), { recursive: true });
fs.copyFileSync(overlayTool, path.join(targetDir, 'tools/create-v38.js'));

// Load the shared inference layer immediately after the v37 snap engine.
let html = fs.readFileSync(path.join(targetDir, 'index.html'), 'utf8');
html = replaceOnce(
  html,
  '<script src="modules/building/snapping.js"></script>',
  '<script src="modules/building/snapping.js"></script>\n<script src="modules/building/inferenceGuides.js"></script>',
  'index.html script registration'
);
fs.writeFileSync(path.join(targetDir, 'index.html'), html);

let viewport = fs.readFileSync(path.join(targetDir, 'workspaces/building/buildingViewport.js'), 'utf8');
viewport = replaceOnce(viewport, "  let hoverSnap = '';", "  let hoverSnap = '';\n  let hoverGuide = null;", 'hover guide state');
viewport = replaceOnce(viewport, '    const candidates = App.BuildingSnap.buildCandidates(', '    let candidates = App.BuildingSnap.buildCandidates(', 'candidate collection');
viewport = replaceOnce(
  viewport,
  '    );\n    const rect = renderer.domElement.getBoundingClientRect();',
  '    );\n    if (App.BuildingInference) {\n      candidates = App.BuildingInference.enrichCandidates(model, point, pendingPoints, candidates, { snapNodes: settings.snapNodes !== false, snapGrid: settings.snapGrid !== false });\n    }\n    const rect = renderer.domElement.getBoundingClientRect();',
  'inference candidate enrichment'
);
viewport = replaceOnce(viewport, "    if (!best) return { point, snapKind: '' };\n    return { point: best.point, snapKind: best.kind };", "    if (!best) return { point, snapKind: '', snapGuide: null };\n    return { point: best.point, snapKind: best.kind, snapGuide: best.guide || null };", 'resolved guide return');
viewport = replaceOnce(viewport, '  function showPreview(point, pending, snapKind) {', '  function showPreview(point, pending, snapKind, snapGuide) {', 'preview signature');
viewport = replaceOnce(
  viewport,
  '    if (snapKind) addSnapFeedback(p, snapKind);\n  }\n\n  function snapColor(kind) {',
  '    if (snapKind) addSnapFeedback(p, snapKind);\n    if (snapGuide) addInferenceGuideFeedback(snapGuide, p);\n  }\n\n  function snapColor(kind) {',
  'preview guide rendering hook'
);

const guideRenderer = `  function addInferenceGuideFeedback(snapGuide, modelPoint) {
    if (!snapGuide || !Array.isArray(snapGuide.lines) || !snapGuide.lines.length) return;
    const worldPerPixel = worldUnitsPerPixelAt(modelPoint);
    const fallbackColor = Number(snapGuide.color) || 0x55d2ff;
    snapGuide.lines.forEach((segment) => {
      if (!segment || !segment.start || !segment.end) return;
      const start = v3(segment.start), end = v3(segment.end);
      if (start.distanceTo(end) <= 1) return;
      const primary = segment.role !== 'reference';
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([start, end]),
        new THREE.LineDashedMaterial({
          color: primary ? fallbackColor : 0x718096,
          dashSize: Math.max(90, worldPerPixel * 8),
          gapSize: Math.max(55, worldPerPixel * 5),
          transparent: true,
          opacity: primary ? 0.98 : 0.48,
          depthTest: false,
        })
      );
      line.computeLineDistances();
      line.renderOrder = 97;
      line.frustumCulled = false;
      previewGroup.add(line);
      if (primary && snapGuide.label) {
        const midpoint = start.clone().add(end).multiplyScalar(0.5);
        midpoint.y += worldPerPixel * 13;
        const label = makeLabel(snapGuide.label, midpoint, '#ffffff', 22);
        if (label) { label.renderOrder = 98; previewGroup.add(label); }
      }
    });
  }

`;
viewport = replaceOnce(viewport, '  function makeRaycaster(event) {', guideRenderer + '  function makeRaycaster(event) {', 'guide renderer helper');
viewport = replaceOnce(viewport, "    hoverSnap = result.snapKind || '';", "    hoverSnap = result.snapKind || '';\n    hoverGuide = result.snapGuide || null;", 'hover guide update');
viewport = replaceAll(viewport, 'showPreview(result.point, pendingPoints, result.snapKind);', 'showPreview(result.point, pendingPoints, result.snapKind, result.snapGuide);');
viewport = replaceAll(viewport, 'showPreview(hoverPoint, pendingPoints, hoverSnap);', 'showPreview(hoverPoint, pendingPoints, hoverSnap, hoverGuide);');
viewport = replaceOnce(viewport, '  function clearPending() { pendingPoints = []; clearPreview(); }', '  function clearPending() { pendingPoints = []; hoverGuide = null; clearPreview(); }', 'clear pending guide state');
fs.writeFileSync(path.join(targetDir, 'workspaces/building/buildingViewport.js'), viewport);

// The existing test runner auto-discovers every *-tests.js file.
const readme = `# SteelIQ v38 — SketchUp-style Inference Guides

This folder is a full copy of v37 plus the v38 placement-inference layer. v37 is not modified.

## Added in v38

- Red X-axis and green Y-axis construction guides after the first picked point.
- Parallel inference against existing members and the first edge of a multi-point placement.
- Perpendicular inference, including perpendicular third-point placement against the selected baseline.
- Finite edge-extension candidates beyond existing member endpoints.
- Dashed, screen-sized visual guides and labels in the 3D viewport. Guide rendering shares the existing preview lifecycle, so stale guide objects are cleared on every pointer update.
- Regression tests for the pure inference engine; the existing tests/all.js runner discovers the new suite automatically.

## Build v38 from the v37 source snapshot

From the extracted repository's versions/GPT directory, run:

\`\`\`bash
node steeliq-v38-sketchup-inference-guides/tools/create-v38.js \\
  ./steeliq-v37-next-phase-model-qa-bulk-slab \\
  ./steeliq-v38-sketchup-inference-guides-app
\`\`\`

The script clones the complete v37 source folder to the v38 target, adds the inference module/test, registers the module in index.html, and patches the 3D viewport integration. It refuses to overwrite an existing target.

## Verification

Run \`node tests/building-inference-guides-tests.js\` for the v38 inference suite, then \`node tests/all.js\` in the generated full v38 folder for the full regression set.

The v38 overlay's focused test suite was executed in this delivery: **7 passed, 0 failed**. The full v37 application regression suite and live WebGL interaction have not been executed in this environment.

## Engineering scope

These are geometric placement aids only. They do not modify member analysis, design checks, structural connectivity or load transfer. They are not a structural adequacy or code-compliance check.
`;
fs.writeFileSync(path.join(targetDir, 'README.md'), readme);

console.log('[v38] Created: ' + targetDir);
console.log('[v38] v37 source preserved; inference module and viewport integration applied.');
