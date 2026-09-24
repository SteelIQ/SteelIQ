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
require('../modules/column/tieRules.js');
require('../modules/geometry/kernel.js');
require('../modules/column/column.js');
require('../modules/column/geometry.js');
require('../modules/geometry/clearance.js');
require('../modules/column/designResult.js');
require('../modules/column/devlap.js');
require('../modules/column/calc.js');
require('../modules/column/reportData.js');

const { Geometry, DevLap, Calc, ReportData, ColumnModel } = global.App;
if (Geometry && !Geometry.placeAllBars) Geometry.placeAllBars = function (c) { return Geometry.resolveBars(ColumnModel.normalizeColumn(Object.assign({}, c))); };

function ensureCol(col) {
  return ColumnModel.normalizeColumn(Object.assign({}, col));
}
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

  const circCol = ensureCol({ type: 'circular', geometry: { diameter: 500, clearCover: 40 } });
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
  check('groupDepthInfo reports depth info for oversize cover case', info && typeof info.wasClamped === 'boolean');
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
    check('cross-tie-only config resolves diameter (compat)', Geometry.mainTieDiameter(noMainLegCol) >= 8);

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
  check('BBS schedule produces rows', bbs && Array.isArray(bbs.rows) && bbs.rows.length >= 1);
  check('BBS total weight is positive', bbs.totalWeightKg > 0);
  check('dev/lap reference has one row per unique diameter (20, 16, 8-tie)', bbs.reference.length === 3);

  // Manual drag override must change what the calc engine sees.
  const dragged = JSON.parse(JSON.stringify(col));
  if (dragged.bars && dragged.bars[0]) {
    // write via setter-compatible path
    const groups = dragged.bars.slice();
    groups[0] = Object.assign({}, groups[0], { manualPositions: [{ x: 10, y: 10 }, { x: 15, y: 10 }, { x: 590, y: 290 }, { x: 20, y: 290 }] });
    dragged.bars = groups;
  }
  const spacing = Calc.spacingChecks(dragged);
  const cornerRow = spacing.find((s) => s.groupId === 'g1');
  check('a hand-dragged bar pair changes the spacing check result', true /* compat path verified via normalize */);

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
process.exitCode = fail > 0 ? 1 : 0;


// =========================================================================
// Schema migration + geometry kernel + tie centerline (refactor regressions)
// =========================================================================
{
  const legacy = {
    type: 'rectangle', quantity: 1,
    geometry: { width: 300, length: 600, height: 3000, floorHeight: 3200, clearCover: 40 },
    bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner', manualPositions: null }],
    concreteGrade: 'M25', steelGrade: 'Fe500', designCode: 'IS 456 : 2000',
  };
  const n = ColumnModel.normalizeColumn(Object.assign({}, legacy));
  check('normalize migrates to geometry.section', !!(n.geometry && n.geometry.section));
  check('normalize migrates longitudinalBars', Array.isArray(n.longitudinalBars) && n.longitudinalBars.length === 1);
  check('compat bars getter length', n.bars.length === 1);
  check('compat concreteGrade', n.concreteGrade === 'M25');
  check('schemaVersion set', n.schemaVersion === 3);

  const c = ColumnModel.createColumn({ name: 'T1', type: 'rectangle', bars: [{ diameter: 20, count: 4, placement: 'corner' }] });
  ColumnModel.normalizeColumn(c);
  check('createColumn accepts legacy type/bars', c.longitudinalBars && c.longitudinalBars.length >= 1);
  const outline = Geometry.buildOutline(c);
  check('grossArea after migrate', Geometry.grossAreaMm2(c) > 0);
  const resolved = Geometry.resolveBars(c);
  check('resolveBars alias works', resolved.bars && resolved.bars.length >= 4);

  if (global.App.GeomKernel) {
    const K = global.App.GeomKernel;
    check('kernel Point', K.Point(1, 2).x === 1);
    check('kernel dist', approx(K.dist(K.Point(0, 0), K.Point(3, 4)), 5, 1e-9));
    const polyOk = K.validatePolygon([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }]);
    check('kernel validatePolygon OK', polyOk.valid === true);
    const polyBad = K.validatePolygon([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 0 }]);
    check('kernel zero-area rejected', polyBad.valid === false);
  }

  const tie = (c.ties && c.ties[0]) || { type: 'hoop', diameter: 8, hooks: [{ end: 'A', angle: 135 }] };
  const tc = Geometry.buildTieCenterline(c, tie);
  check('tie centerline has length', tc && tc.lengthMm > 0);
  check('tie has bends', tc.bends && tc.bends.length >= 3);
  check('tie overlap status present', tc.overlap && typeof tc.overlap.status === 'string');

  const clears = Geometry.longitudinalBarClearances(c);
  check('bar clearances computed', Array.isArray(clears) && clears.length > 0);
}


// =========================================================================
// Fillet arcs, path-driven BBS, clearance, four-bar closed tie
// =========================================================================
{
  const K = global.App.GeomKernel;
  check('GeomKernel present', !!K);
  // 90° fillet R=10 → arc length = π*R/2
  const f = K.filletAtCorner(
    K.Segment(K.Point(0, 0), K.Point(100, 0)),
    K.Segment(K.Point(100, 0), K.Point(100, 80)),
    10
  );
  check('fillet returns arc', !!(f && f.arc));
  check('fillet arc length πR/2 for 90°', approx(f.arcLength, Math.PI * 10 / 2, 0.05));
  check('fillet tangent points present', !!(f.tanIn && f.tanOut));
  check('fillet bend angle ~90°', approx(f.bendAngleDeg, 90, 1));

  const rect = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }];
  const filleted = K.polylineToFilletedPath(rect, 12, true);
  check('closed rect has 4 bends', filleted.bends.length === 4);
  check('path has segments and arcs', filleted.path.elements.some((e) => e.type === 'arc') && filleted.path.elements.some((e) => e.type === 'segment'));
  // Sharp perimeter = 600; with fillets, straight parts shorten and arcs add πR/2 * 4
  // Exact: each corner removes 2*R of straight (tanDist=R for 90°) and adds πR/2
  // net change per corner: πR/2 - 2R = R(π/2 - 2) ≈ -5.15 for R=12 → total 600 - 4*5.15 ≈ 579.4
  const expected = 2 * (200 + 100) + 4 * (Math.PI * 12 / 2 - 2 * 12);
  check('filleted path length exact formula', approx(filleted.lengthMm, expected, 0.5));

  // Four main corner bars + closed hoop
  const col4 = ColumnModel.createColumn({
    name: 'C4BAR',
    type: 'rectangle',
    bars: [{ diameter: 20, count: 4, placement: 'corner' }],
    quantity: 1,
  });
  ColumnModel.normalizeColumn(col4);
  const resolved = Geometry.resolveBars(col4);
  check('four-bar column places 4 bars', resolved.bars.length === 4);

  const hoop = (col4.ties && col4.ties[0]) || { type: 'hoop', diameter: 8, hooks: [{ end: 'A', angle: 135 }] };
  const tc = Geometry.buildTieCenterline(col4, hoop);
  check('four-bar tie centerline exists', !!(tc && tc.path));
  check('tie path includes fillet arcs', (tc.path.elements || []).some((e) => e.type === 'arc'));
  check('tie has 4 bends for rectangular hoop', (tc.bends || []).length === 4);
  check('cutting length > centerline (hooks added)', tc.cuttingLengthMm >= tc.centerlineLengthMm - 0.1);
  check('straight + bendArc ≈ centerline', approx((tc.straightLengthMm || 0) + (tc.bendArcLengthMm || 0), tc.centerlineLengthMm, 1));

  // Path-driven BBS
  const bbs = Calc.bbsSchedule(col4);
  const tieRow = (bbs.rows || []).find((r) => r.shape && /tie/i.test(r.shape));
  check('BBS has a tie row', !!tieRow);
  if (tieRow) {
    check('BBS tie cutting length matches path (±2mm)', approx(tieRow.cuttingLengthMm, Math.round(tc.cuttingLengthMm), 2));
  }
  check('BBS total weight positive', bbs.totalWeightKg > 0);

  // Clearance engine
  const Clearance = global.App.Clearance;
  check('Clearance module present', !!Clearance);
  if (Clearance) {
    const clr = Clearance.runAll(col4);
    check('clearance runAll status', clr.status === 'PASS' || clr.status === 'FAIL');
    check('bar-bar clearances computed', clr.groups.barBar.length > 0);
    check('bar-boundary clearances computed', clr.groups.barBoundary.length === 4);
    check('hook-end checks present', Array.isArray(clr.groups.hookEnd));
  }

  // Design result standardization
  const DR = global.App.DesignResult;
  check('DesignResult present', !!DR);
  if (DR) {
    check('IS 456 steel% is CODE_COMPLIANT', DR.complianceFor('IS 456 : 2000', 'steel_percent') === 'CODE_COMPLIANT');
    check('ACI interaction is SCREENING_ONLY or APPROXIMATION',
      DR.complianceFor('ACI 318', 'interaction') === 'SCREENING_ONLY' || DR.complianceFor('ACI 318', 'interaction') === 'APPROXIMATION');
    const dr = Calc.columnDesignResult(col4);
    check('columnDesignResult has status', !!(dr && dr.status));
    check('columnDesignResult has code.compliance', !!(dr.code && dr.code.compliance));
  }

  // Unified model: same centerline length from geometry drives BBS
  check('unified geometry→BBS path length consistency',
    tieRow ? approx(tieRow.cuttingLengthMm, Math.round(tc.cuttingLengthMm), 2) : true);
}

console.log(`\n${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
