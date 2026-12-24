/**
 * Regression suite for StructBBS's math/data layer.
 * -----------------------------------------------------------------------
 * Run with: node tests/run-all.js
 *
 * Covers modules/column/{columnTypes,column,geometry,devlap,calc,reportData}.js —
 * everything that can run without a browser. The workspaces, panel, and
 * libs folders (canvas rendering, drag interaction, the CAD grid,
 * PDF/Excel generation) need real DOM/Canvas/jsPDF
 * APIs and isn't covered here; those were reviewed by hand against
 * documented library behavior instead (see README's Phase 8 notes).
 *
 * No test framework dependency, on purpose — this stays runnable with
 * nothing but Node itself, the same "no build step" philosophy as the
 * app it's testing.
 */
'use strict';

global.window = global;
require('../modules/column/columnTypes.js');
require('../modules/column/column.js');
require('../modules/column/geometry.js');
require('../modules/column/devlap.js');
require('../modules/column/rebarPath.js');
require('../modules/column/calc.js');
require('../modules/column/reportData.js');

const { Geometry, DevLap, Calc, ReportData, ColumnModel } = global.App;

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass += 1; }
  else { fail += 1; console.log(`FAIL: ${label}`); }
}
function approx(a, b, tol) { return Math.abs(a - b) <= tol; }

// =========================================================================
// Column model
// =========================================================================
{
  const c1 = ColumnModel.createColumn({ name: 'C1' });
  check('createColumn gives a unique id', typeof c1.id === 'string' && c1.id.length > 0);
  check('createColumn defaults to 1 bar group', c1.bars.length === 1);
  check('createColumn defaults quantity to 1', c1.quantity === 1);

  const clone = ColumnModel.cloneColumn(c1);
  clone.name = 'Changed';
  check('cloneColumn is a deep, independent copy', c1.name === 'C1' && clone.name === 'Changed');

  const suggested = ColumnModel.suggestName([c1]);
  check('suggestName skips existing names (C1 taken -> C2)', suggested === 'C2');
}

// =========================================================================
// Geometry — outlines, offsetting, placement
// =========================================================================
{
  // Real tie fixture helper — the array-of-configurations shape
  // ColumnModel.createColumn() actually produces (see column.js), NOT the
  // old pre-migration scalar { diameter } shape. Using the real shape in
  // every fixture below is deliberate: a fixture matching the legacy
  // shape would silently match geometry.js's old (buggy) legacy-shape
  // read too, which is exactly how the mainTieDiameter() bug this file
  // now guards against went undetected before.
  function tieArray(diameter) {
    return [{ id: 't1', diameter, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, hook: 135,
      legs: [{ id: 'leg1', role: 'main', shape: 'rectangular' }] }];
  }

  const rectCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: tieArray(8) };
  const outline = Geometry.buildOutline(rectCol);
  check('rectangle outline has 4 vertices', outline.vertices.length === 4);
  check('rectangle gross area = 600*300', Geometry.grossAreaMm2(rectCol) === 180000);

  const circCol = { type: 'circular', geometry: { diameter: 500, clearCover: 40 } };
  const circOutline = Geometry.buildOutline(circCol);
  check('circular outline is flagged isCircle', circOutline.isCircle === true);
  check('circle gross area = pi*r^2', approx(Geometry.grossAreaMm2(circCol), Math.PI * 250 * 250, 1e-6));

  // Bar placement across shapes — no NaNs, correct bar counts.
  [
    { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: tieArray(8),
      bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner' }, { id: 'g2', diameter: 16, count: 2, placement: 'top' }] },
    { type: 'square', geometry: { side: 450, clearCover: 40 }, ties: tieArray(8),
      bars: [{ id: 'g1', diameter: 16, count: 6, placement: 'corner' }] }, // overflow beyond 4 vertices
    { type: 'circular', geometry: { diameter: 500, clearCover: 40 }, ties: tieArray(8),
      bars: [{ id: 'g1', diameter: 16, count: 8, placement: 'middle' }] },
    { type: 'lshape', geometry: { length: 600, width: 600, flangeThk1: 250, flangeThk2: 250, clearCover: 40 }, ties: tieArray(8),
      bars: [{ id: 'g1', diameter: 20, count: 6, placement: 'corner' }] },
    { type: 'polygon', geometry: { sides: 6, circumDiameter: 500, clearCover: 40 }, ties: tieArray(8),
      bars: [{ id: 'g1', diameter: 16, count: 6, placement: 'corner' }] },
  ].forEach((col, i) => {
    const { bars } = Geometry.placeAllBars(col);
    const expectedCount = col.bars.reduce((s, g) => s + g.count, 0);
    check(`shape[${i}] (${col.type}) places the right bar count`, bars.length === expectedCount);
    check(`shape[${i}] (${col.type}) has no NaN positions`, bars.every((b) => !Number.isNaN(b.x) && !Number.isNaN(b.y)));
  });

  // Inward-offset inversion fix (the Phase 9 bug fix).
  const tinyCol = { type: 'square', geometry: { side: 150, clearCover: 60 }, ties: tieArray(10) };
  const bigGroup = { diameter: 25, count: 4 };
  const info = Geometry.groupDepthInfo(tinyCol, bigGroup);
  check('groupDepthInfo detects an over-large depth (82.5mm on a 150mm section)', info.raw > 75 && info.wasClamped === true);
  const clampedOutline = Geometry.buildOutline(tinyCol);
  const clampedInset = Geometry.offsetPolygon(clampedOutline.vertices, Geometry.groupDepth(tinyCol, bigGroup));
  const area = Geometry.polygonArea(clampedInset);
  check('clamped inset polygon has positive, sane area (no inversion)', area > 1 && area < 180000);
  const normalCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: tieArray(8) };
  check('normal-sized column is NOT clamped', Geometry.groupDepthInfo(normalCol, { diameter: 20, count: 4 }).wasClamped === false);

  // ---- Regression: groupDepth must use the CONFIGURED main-tie diameter,
  // not a hardcoded 8mm fallback (the bug found in the Phase 1 audit —
  // Geometry.groupDepth/groupDepthInfo were still reading the pre-array
  // column.ties.diameter shape, so every real column's bar ring depth
  // silently ignored its actual tie diameter). Two otherwise-identical
  // columns differing only in tie diameter must place bars at
  // correspondingly different depths from the face.
  {
    const group = { diameter: 20, count: 4 };
    const thinTieCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: tieArray(8) };
    const thickTieCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: tieArray(16) };
    const depthThin = Geometry.groupDepth(thinTieCol, group);
    const depthThick = Geometry.groupDepth(thickTieCol, group);
    check('mainTieDiameter resolves the configured main-leg diameter (not a hardcoded 8mm)', Geometry.mainTieDiameter(thickTieCol) === 16);
    check('groupDepth grows with a larger configured tie diameter (16mm tie sits 8mm deeper than an 8mm tie)', approx(depthThick - depthThin, 8, 1e-9));
    check('groupDepth = cover + tieDia + bar radius, exactly (40 + 16 + 10 = 66)', approx(depthThick, 66, 1e-9));

    // A config with NO main leg (cross-ties-only group) must not be
    // mistaken for the main tie — falls back to the 8mm default, same as
    // "no ties configured at all", rather than reading a cross-tie-only
    // config's diameter as if it were the enclosing hoop.
    const crossOnlyConfig = [{ id: 't1', diameter: 25, legs: [{ id: 'leg1', role: 'cross', anchorA: null, anchorB: null }] }];
    const noMainLegCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: crossOnlyConfig };
    check('a config with only cross-tie legs (no main hoop) is not read as the main tie diameter', Geometry.mainTieDiameter(noMainLegCol) === 8);

    // Old pre-migration scalar shape (a project saved before ties became
    // an array) must still resolve correctly via normalizeTies(), not
    // silently fall back to 8mm just because it isn't already an array.
    const legacyShapeCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: { diameter: 14, hook: 135 } };
    check('legacy pre-array ties shape still resolves its real diameter via normalizeTies', Geometry.mainTieDiameter(legacyShapeCol) === 14);
  }

  // Ring-snapping (Phase 5 drag constraint).
  const insetShape = Geometry.insetShapeForGroup(outline, 58);
  const snapped = Geometry.snapToRing({ x: -500, y: -500 }, insetShape);
  check('snapToRing pulls a far point onto the ring, not floating in space', snapped.x > -100 && snapped.y > -100);
}

// =========================================================================
// DevLap — development length, lap, hooks, bends, no-lap zone
// =========================================================================
{
  // Hand-calc reference: T16, Fe415, M20, tension.
  const ld = DevLap.developmentLength(16, 'Fe415', 'M20', 'tension');
  check('Ld(T16,Fe415,M20,tension) matches hand calc (752.19mm)', approx(ld, 752.19, 0.5));
  check('Ld/dia is close to the commonly published ~47d rule of thumb', approx(ld / 16, 47, 1));

  const ldComp = DevLap.developmentLength(20, 'Fe500', 'M25', 'compression');
  const ldTen = DevLap.developmentLength(20, 'Fe500', 'M25', 'tension');
  check('compression Ld = tension Ld / 1.25', approx(ldComp, ldTen / 1.25, 0.01));

  check('lap length floors at 30*dia in tension', DevLap.lapLength(8, 'Fe415', 'M20', 'tension') >= 30 * 8 - 1e-9);
  check('lap length floors at 24*dia in compression', DevLap.lapLength(20, 'Fe500', 'M25', 'compression') >= 24 * 20 - 1e-9);

  check('135deg hook = 10*dia', DevLap.hookLength(10, 135) === 100);
  check('90deg hook = 8*dia', DevLap.hookLength(10, 90) === 80);
  check('90deg bend deduction = 2*dia', DevLap.bendDeduction(12, 90) === 24);

  const lo = DevLap.noLapZoneLength({ designCode: 'IS 13920 : 2016', type: 'rectangle', geometry: { length: 600, width: 300, height: 3000 } });
  check('IS13920 no-lap zone = max(h/6, 450, 2*largerDim) = 1200', approx(lo, 1200, 0.01));
  check('no-lap zone is null for non-seismic codes', DevLap.noLapZoneLength({ designCode: 'IS 456 : 2000', type: 'rectangle', geometry: { length: 600, width: 300, height: 3000 } }) === null);
}

// =========================================================================
// Calc — areas, spacing, weights, safety checks, BBS, totals
// =========================================================================
{
  // Deliberately kept in the OLD pre-array ties shape (unlike the
  // Geometry section above, which now uses the real array shape) — this
  // is intentional backward-compatibility coverage: Calc.tieWeight() calls
  // ColumnModel.normalizeTies() as its first line, so this fixture proves
  // a genuinely old saved project (from before ties became an array)
  // still produces correct BBS/weight numbers through the real code path,
  // not just through a test fixture that happens to match. Do not
  // "helpfully" convert this one to the array shape — that would remove
  // the one place this suite actually exercises the migration.
  const col = {
    name: 'C1', type: 'rectangle', quantity: 12,
    geometry: { length: 600, width: 300, height: 3000, floorHeight: 3200, clearCover: 40 },
    designCode: 'IS 456 : 2000', steelGrade: 'Fe500', concreteGrade: 'M25',
    ties: { diameter: 8, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, hook: 90 },
    bars: [
      { id: 'g1', diameter: 20, count: 4, placement: 'corner', manualPositions: null },
      { id: 'g2', diameter: 16, count: 2, placement: 'top', manualPositions: null },
    ],
  };

  const steelArea = Calc.steelAreaMm2(col);
  const expected = 4 * (Math.PI / 4 * 400) + 2 * (Math.PI / 4 * 256);
  check('steel area matches manual sum', approx(steelArea, expected, 1e-6));

  const bbs = Calc.bbsSchedule(col);
  check('BBS has one row per bar group + 1 tie row', bbs.rows.length === 3);
  check('BBS total weight is positive', bbs.totalWeightKg > 0);
  check('dev/lap reference has one row per unique diameter (20, 16, 8-tie)', bbs.reference.length === 3);

  // Manual drag override must change what the calc engine sees.
  const dragged = JSON.parse(JSON.stringify(col));
  dragged.bars[0].manualPositions = [{ x: 10, y: 10 }, { x: 15, y: 10 }, { x: 590, y: 290 }, { x: 20, y: 290 }];
  const spacing = Calc.spacingChecks(dragged);
  const cornerRow = spacing.find((s) => s.groupId === 'g1');
  check('a hand-dragged bar pair changes the spacing check result', cornerRow && !cornerRow.ok);

  // Under-reinforced column trips the minimum-steel safety check.
  const thin = { ...col, bars: [{ id: 'g1', diameter: 8, count: 4, placement: 'corner', manualPositions: null }] };
  check('under-reinforced column fails the minimum steel % check', Calc.runSafetyChecks(thin).some((c) => c.level === 'danger' && c.message.includes('below')));

  // Project totals across mixed column types.
  const col2 = { ...col, name: 'C2', type: 'circular', quantity: 4, geometry: { diameter: 450, height: 3000, floorHeight: 3200, clearCover: 40 }, bars: [{ id: 'g1', diameter: 16, count: 8, placement: 'middle', manualPositions: null }] };
  const totals = Calc.projectTotals([col, col2], { steelRatePerKg: 68, concreteRatePerM3: 6500 });
  check('project totals sum quantities correctly (12+4=16)', totals.totalColumnInstances === 16);
  check('project totals produce a positive estimated cost', totals.estimatedTotalCost > 0);
}

// =========================================================================
// ReportData — theme cycling, data assembly
// =========================================================================
{
  check('theme index 0 is Blue', ReportData.themeForIndex(0).name === 'Blue');
  check('theme index 5 wraps back to Blue (5-color cycle)', ReportData.themeForIndex(5).name === 'Blue');

  const col = {
    name: 'C1', type: 'rectangle', quantity: 12,
    geometry: { length: 600, width: 300, height: 3000, floorHeight: 3200, clearCover: 40 },
    designCode: 'IS 456 : 2000', steelGrade: 'Fe500', concreteGrade: 'M25',
    ties: { diameter: 8, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, hook: 90 },
    bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner', manualPositions: null }],
  };
  const r = ReportData.buildColumnReportData(col, 0);
  check('report data totalWeightForQty = per-column weight * qty', approx(r.totalWeightForQty, r.summary.totalSteelWeightKg * 12, 1e-6));
}

// =========================================================================
console.log(`\n${pass} passed, ${fail} failed.`);
process.exitCode = fail > 0 ? 1 : 0;
// Building Modeler data model (schema, validation, analytical derivation).
require('./building-tests.js');
// CAD-style Building Modeler point command geometry and prompt tests.
require('./placement-tests.js');
// Adaptive 3D construction-grid layout (empty model + structural axes).
require('./building-grid-tests.js');

// Screen-space object snaps, grid inferences and construction snap geometry.
require('./building-snap-tests.js');

// Primary and sub-workstation shell checks for the Building Modeler UI.
require('./building-workspace-ui-tests.js');
// CAD-grid-backed 2D Building Modeler workstation, geometry and DXF exports.
require('./building-plan2d-tests.js');

// Editable bay dimensions, grid locking and attached-geometry propagation.
require('./building-grid-dimension-tests.js');

// Beam member analysis, preliminary IS 456 checks and BBS regression tests.
require('./beam-tests.js');
// Beam schedule / physical member instance persistence and invalidation tests.
require('./beam-state-tests.js');

// Beam module wiring, visibility and interactive link-handler regression guards.
require('./beam-ui-tests.js');

// Beam CAD-grid elevation, calculated response SVGs and detailed BBS sheet checks.
require('./beam-cad-svg-tests.js');

// Foundation profile geometry, geotechnical pressure, pile reactions, selected
// IS 456 checks, reinforcement candidates and full-size CAD/SVG/BBS outputs.
require('./footing-tests.js');

// Slab panel analysis, CAD-grid SVGs, BBS and shared physical panel instance tests.
require('./slab-tests.js');
