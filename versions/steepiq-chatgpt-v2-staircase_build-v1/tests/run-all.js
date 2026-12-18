/**
 * Regression suite for StructBBS's math/data layer.
 * -----------------------------------------------------------------------
 * Run with: node tests/run-all.js
 *
 * Covers the column, standards, pricing and staircase calculation modules,
 * plus the pure staircase SVG renderer — everything that can run without a browser.
 * The DOM-driven workspaces, panel, and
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
require('../modules/standards/standardsRegistry.js');
require('../modules/column/columnTypes.js');
require('../modules/column/column.js');
require('../modules/column/geometry.js');
require('../modules/column/devlap.js');
require('../modules/column/rebarPath.js');
require('../modules/column/calc.js');
require('../modules/pricing/priceLibrary.js');
require('../modules/column/reportData.js');
require('../modules/staircase/staircaseTypes.js');
require('../modules/staircase/staircase.js');
require('../modules/staircase/geometry.js');
require('../modules/staircase/loads.js');
require('../modules/staircase/reinforcement.js');
require('../modules/staircase/design.js');
require('../modules/staircase/quantity.js');
require('../workspaces/staircase/views/staircaseSectionView.js');

const { Geometry, DevLap, Calc, ReportData, ColumnModel, DesignStandards, PriceLibrary, StaircaseTypes, StaircaseModel, StaircaseGeometry, StaircaseLoads, StaircaseReinforcement, StaircaseDesign, StaircaseQuantity, StaircaseSectionView } = global.App;

// In-memory Storage adapter keeps the offline price-library module testable
// without browser localStorage.
const testStore = new Map();
global.App.Storage = {
  get(key, fallback) { return testStore.has(key) ? JSON.parse(JSON.stringify(testStore.get(key))) : fallback; },
  set(key, value) { testStore.set(key, JSON.parse(JSON.stringify(value))); return true; },
};
global.App.bus = { emit() {} };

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
  check('structural project totals return quantities by reinforcement and concrete grade', totals.steelByGrade.FE500 > 0 && totals.concreteByGrade.M25 > 0);
  const priceModule = global.App.PriceLibrary;
  global.App.PriceLibrary = null;
  const totalsWithoutPriceLibrary = Calc.projectTotals([col2], {});
  global.App.PriceLibrary = priceModule;
  check('structural project totals do not depend on the Price Library module', totalsWithoutPriceLibrary.totalSteelKg > 0);
}

// =========================================================================
// Design Standards & Price Library — rule registry and dated cost data
// =========================================================================
{
  const is456 = DesignStandards.columnRulesFor('IS 456 : 2000');
  check('IS 456 profile is marked as partial, not complete', is456.supported === true && is456.profile.support === 'partial');
  check('IS 456 clear spacing uses aggregate size + 5 mm', Calc.minClearSpacingMm(16, 20, 20) === 25);
  check('IS 456 clear spacing never falls below the larger bar diameter', Calc.minClearSpacingMm(32, 25, 20) === 32);
  check('unknown design profile is not silently treated as IS 456', DesignStandards.columnRulesFor('IS 9999 : 2099').supported === false);
  check('combined IS 456 + IS 13920 profile exists', DesignStandards.profileFor('IS 456 : 2000 + IS 13920 : 2016').supplementalStandardIds.includes('IS13920-2016'));
  check('IS 13920 Amendment 1 special-confinement spacing uses 6 times the smallest longitudinal bar', DesignStandards.IS13920_COLUMN_RULES.maxSpecialConfiningSpacing(300, 20) === 120);
  check('IS 13920 nominal link spacing is limited to half the least column dimension', DesignStandards.IS13920_COLUMN_RULES.maxNominalTieSpacing(400) === 200);
  check('IS 13920 minimum tie diameter is 8 mm up to 32 mm longitudinal bars', DesignStandards.IS13920_COLUMN_RULES.minTieDiameter(32) === 8);
  check('IS 13920 minimum tie diameter is 10 mm above 32 mm longitudinal bars', DesignStandards.IS13920_COLUMN_RULES.minTieDiameter(36) === 10);
  check('IS 13920 Amd 1 135-degree seismic hook extension uses 8d with 75 mm minimum', DevLap.hookExtension(8, 135, 'IS 456 : 2000 + IS 13920 : 2016') === 75 && DevLap.hookExtension(12, 135, 'IS 456 : 2000 + IS 13920 : 2016') === 96);
  check('non-seismic 135-degree hook extension retains its prior detailing assumption', DevLap.hookExtension(12, 135, 'IS 456 : 2000') === 120);
  check('IS 875 Part 1 2026 is in the catalogue', !!DesignStandards.getStandard('IS875-P1-2026'));

  const steel = PriceLibrary.getItem('REBAR_FE500');
  const concrete = PriceLibrary.getItem('RMC_M25');
  check('Price Library seeds material templates without invented prices', !!steel && PriceLibrary.currentRate(steel) === null);
  const steelRate = PriceLibrary.addRate(steel.id, { amount: '72.35', effectiveFrom: '2026-01-01', source: 'Test quotation', location: 'Test market', taxPercent: '0', taxTreatment: 'exclusive' });
  const concreteRate = PriceLibrary.addRate(concrete.id, { amount: '6400', effectiveFrom: '2026-01-01', source: 'Test supplier', location: 'Test market' });
  check('Price Library stores money in integer paise', steelRate.amountMinorUnits === 7235);
  check('Price Library returns latest effective dated rate', PriceLibrary.currentRate(steel).id === steelRate.id);
  check('Price Library rejects an impossible calendar date', (() => { try { PriceLibrary.addRate(steel.id, { amount: 1, effectiveFrom: '2026-02-31' }); return false; } catch (_) { return true; } })());

  const costingColumn = ColumnModel.createColumn({ name: 'Rate test', quantity: 2, steelGrade: 'Fe500', concreteGrade: 'M25' });
  const estimate = PriceLibrary.estimateProject([costingColumn], { name: 'Test project', maxAggregateSizeMm: 20, exposureClass: 'moderate' }, '2026-12-18');
  check('Price Library estimates current steel and concrete line items', estimate.lines.length === 2 && estimate.totalCost > 0);
  const costingTotals = Calc.projectTotals([costingColumn], { maxAggregateSizeMm: 20, exposureClass: 'moderate' });
  const quantityEstimate = PriceLibrary.estimateQuantities(costingTotals.steelByGrade, costingTotals.concreteByGrade, { name: 'Test project' }, '2026-12-18');
  check('quantity-based pricing matches the column-based estimate without coupling Calc to prices', approx(quantityEstimate.totalCost, estimate.totalCost, 0.01));
  check('Price Library marks estimate complete only when required rates exist', estimate.isComplete === true && estimate.missingRates.length === 0);
  const projectState = { project: { name: 'Test project', priceSnapshots: [] }, columns: [costingColumn], _scheduleSave() {} };
  const snapshot = PriceLibrary.saveProjectSnapshot([costingColumn], projectState);
  check('project rate snapshot stores used rates and computed totals', snapshot.usedRates.length === 2 && snapshot.totalCost === estimate.totalCost);
  PriceLibrary.setArchived(steel.id, true);
  check('archived items are excluded from the active current-rate lookup', PriceLibrary.currentRate(steel) === null);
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
// Staircase module — geometry, actions, reinforcement, BBS and SVG section
// =========================================================================
{
  const straight = StaircaseModel.createStaircase({ name: 'ST-TEST' });
  const straightResult = StaircaseQuantity.calculate(straight);
  check('staircase defaults create a valid straight-flight model', straightResult.validation.valid === true && straight.type === 'straight');
  check('straight flight derives the floor-to-floor riser height', approx(straightResult.geometry.riserHeightMm, 3000 / 18, 1e-8));
  check('straight flight uses riser count minus one as tread count', straightResult.geometry.totalTreads === 17);
  check('straight stair concrete quantity includes waist and step volumes', straightResult.quantities.concreteVolumePerStairM3 > straightResult.geometry.waistVolumeM3 && straightResult.quantities.concreteVolumePerStairM3 > 0);
  check('staircase load module calculates dead/live and factored actions', straightResult.loads.flights[0].deadLoadKNm2 > 0 && straightResult.loads.flights[0].liveLoadKNm2 === 3 && straightResult.loads.flights[0].factoredLoadKNm2 > straightResult.loads.flights[0].serviceLoadKNm2);
  check('staircase BBS includes main, distribution and top support bar marks', ['main','distribution','top-support'].every((role) => straightResult.bbs.rows.some((row) => row.role === role)));
  check('staircase BBS has positive cut lengths and weights', straightResult.bbs.rows.every((row) => row.cuttingLengthMm > 0 && row.totalWeightKg > 0));
  check('staircase BBS total weight scales with staircase quantity', approx(StaircaseModel.createStaircase({ quantity: 3 }).id !== straight.id, true, 0) && approx(StaircaseQuantity.calculate(StaircaseModel.createStaircase({ quantity: 3 })).bbs.totalWeightTotalKg, straightResult.bbs.totalWeightKg * 3, 1e-8));

  const dogleg = StaircaseModel.createStaircase({ type: 'dog-legged' });
  const doglegGeo = StaircaseGeometry.derive(dogleg);
  check('dog-legged staircase splits risers across two flights', doglegGeo.flightCount === 2 && doglegGeo.flights.reduce((sum, f) => sum + f.riserCount, 0) === 18);
  check('dog-legged staircase includes one intermediate landing quantity', doglegGeo.intermediateLandingCount === 1 && doglegGeo.landingVolumeM3 > 0);

  const spiral = StaircaseModel.createStaircase({ type: 'spiral' });
  const spiralResult = StaircaseQuantity.calculate(spiral);
  check('spiral staircase calculates walkline arc and helical bar quantities', spiralResult.geometry.walklineRadiusMm > 0 && spiralResult.geometry.totalSlopeLengthMm > 0 && spiralResult.bbs.rows.some((x) => x.shape === 'Helical / curved bar'));
  check('spiral staircase is withheld from straight-waist flexural pass/fail checks', spiralResult.design.checks.every((x) => x.status === 'not-checked'));

  const cantilever = StaircaseModel.createStaircase({ type: 'cantilever' });
  const cantileverResult = StaircaseQuantity.calculate(cantilever);
  check('cantilever stair has individual tread concrete and no continuous waist volume', cantileverResult.geometry.waistVolumeM3 === 0 && cantileverResult.geometry.stepsVolumeM3 > 0);
  check('cantilever stair BBS identifies wall-root bars separately', cantileverResult.bbs.rows.some((x) => x.role === 'cantilever-main' && x.shape.includes('wall')));
  check('cantilever stair is not reported as a completed waist-slab design', cantileverResult.design.checks.every((x) => x.status === 'not-checked'));

  const allTypes = StaircaseTypes.TYPES.map((x) => x.value);
  check('all listed staircase arrangements have model, quantities and BBS output', allTypes.every((type) => {
    const item = StaircaseModel.createStaircase({ type });
    const result = StaircaseQuantity.calculate(item);
    return result.geometry.flightCount > 0 && result.bbs.rows.length > 0 && result.quantities.concreteVolumePerStairM3 > 0;
  }));
  check('cross-section SVG renderer emits an SVG with no NaN geometry', (() => {
    const svg = StaircaseSectionView.render(straight, straightResult.geometry);
    return svg.includes('<svg') && svg.includes('stair-concrete') && !svg.includes('NaN');
  })());
  check('all supported staircase types render valid-looking SVG geometry without NaN', allTypes.every((type) => {
    const item = StaircaseModel.createStaircase({ type });
    const result = StaircaseQuantity.calculate(item);
    const svg = StaircaseSectionView.render(item, result.geometry);
    return svg.includes('<svg') && !svg.includes('NaN') && (svg.match(/xmlns=/g) || []).length === 1;
  }));
  check('winder turn replaces an intermediate landing and records its winder-step count', (() => {
    const item = StaircaseModel.createStaircase({ type: 'winder', geometry: { winderStepCount: 4 } });
    const geo = StaircaseGeometry.derive(item);
    return geo.intermediateLandingCount === 0 && geo.winderStepCount === 4;
  })());
  check('bifurcated BBS quantities include both upper branches', (() => {
    const item = StaircaseModel.createStaircase({ type: 'bifurcated' });
    const result = StaircaseQuantity.calculate(item);
    return result.geometry.flights.length === 3 && result.bbs.rows.some((row) => row.flight === 'Upper branch A') && result.bbs.rows.some((row) => row.flight === 'Upper branch B');
  })());
  check('bifurcated side SVG identifies both branches while noting one-branch projection', (() => {
    const item = StaircaseModel.createStaircase({ type: 'bifurcated' });
    const svg = StaircaseSectionView.render(item, StaircaseGeometry.derive(item));
    return svg.includes('UPPER BRANCH B') && svg.includes('NOT SHOWN IN THIS PROJECTION');
  })());
  check('winder SVG keeps plan-only turn information in the flight schedule', (() => {
    const item = StaircaseModel.createStaircase({ type: 'winder' });
    const svg = StaircaseSectionView.render(item, StaircaseGeometry.derive(item));
    return svg.includes('TAPERED SECTORS REQUIRE PLAN DETAIL') && !svg.includes('WINDER TURN ·');
  })());
  check('staircase clone can regenerate an ID for duplicate operation', (() => {
    const copy = StaircaseModel.clone(straight);
    copy.id = undefined;
    return StaircaseModel.createStaircase(copy).id !== straight.id;
  })());
  check('riser planning warning appears outside the common height range', StaircaseModel.validate(StaircaseModel.createStaircase({ geometry: { floorToFloorHeightMm: 3000, riserCount: 12 } })).warnings.some((x) => x.includes('riser height')));
  check('unknown code profile does not silently return staircase design checks', (() => {
    const item = StaircaseModel.createStaircase({ designCode: 'ACI 318' });
    return StaircaseDesign.calculate(item).checks.every((x) => x.status === 'not-checked');
  })());
  check('over-capacity singly reinforced strip is reported as a failing screen', (() => {
    const item = StaircaseModel.createStaircase({ geometry: { waistThicknessMm: 80 }, loads: { liveLoadKNm2: 50 } });
    const result = StaircaseDesign.calculate(item);
    return result.status === 'attention' && result.checks.some((x) => x.id === 'main-steel' && x.status === 'fail');
  })());
  check('invalid staircase geometry is flagged before design use', StaircaseModel.validate(StaircaseModel.createStaircase({ geometry: { riserCount: 0 } })).valid === false);
  check('stair flight count cannot exceed a plausible riser distribution', StaircaseModel.validate(StaircaseModel.createStaircase({ type: 'three-flight', geometry: { riserCount: 4 } })).valid === false);
  check('reinforcement cover and bar geometry cannot exceed waist section boundaries', StaircaseModel.validate(StaircaseModel.createStaircase({ geometry: { waistThicknessMm: 50 }, reinforcement: { coverMm: 44 } })).valid === false);
}

// =========================================================================
// Staircase state persistence / project JSON integration
// =========================================================================
{
  global.App.bus = { emit() {} };
  require('../core/state.js');
  const projectState = global.App.state;
  projectState.staircases = [];
  projectState.selectedStaircaseId = null;
  const stair = projectState.addStaircase({ name: 'Persist ST1' });
  check('project state can add and select staircase members', projectState.getSelectedStaircase().id === stair.id);
  projectState.updateStaircase(stair.id, { geometry: { flightWidthMm: 1350 } });
  check('project state updates nested staircase geometry', projectState.getStaircase(stair.id).geometry.flightWidthMm === 1350);
  const exported = JSON.parse(projectState.exportJSON());
  check('project JSON export contains staircase models and selection', exported.staircases.length === 1 && exported.selectedStaircaseId === stair.id);
  projectState.importJSON(JSON.stringify({ project: exported.project, columns: exported.columns, staircases: exported.staircases }));
  check('project JSON import restores staircase data', projectState.staircases.length === 1 && projectState.staircases[0].geometry.flightWidthMm === 1350);
  projectState.deleteStaircase(projectState.staircases[0].id);
  check('project state can delete staircase members', projectState.staircases.length === 0);
}

// =========================================================================
console.log(`\n${pass} passed, ${fail} failed.`);
process.exitCode = fail > 0 ? 1 : 0;