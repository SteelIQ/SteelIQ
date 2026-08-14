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
  function tieArray(diameter, hook) {
    return [{ id: 't1', diameter, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, hook: hook || 135,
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

  // ---- resolveTieGeometry: the single authoritative tie geometry
  // function (Phase 2 of the tie-detailing work) — main hoop ring+hook,
  // cross-tie paths+hooks, all in real mm, with hook lengths pulled from
  // DevLap.hookLength() so a drawn hook and its BBS row can never disagree.
  {
    const rectCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 },
      ties: tieArray(8, 135), bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner' }] };
    const geoRect = Geometry.resolveTieGeometry(rectCol, rectCol.ties[0]);
    check('resolveTieGeometry: main hook length uses DevLap.hookLength (not a cosmetic constant)',
      geoRect.main.hook.extension === DevLap.hookLength(8, 135));
    check('resolveTieGeometry: main hook geometry has no NaN', ['base', 'kinkPoint', 'tip'].every((k) => !Number.isNaN(geoRect.main.hook[k].x) && !Number.isNaN(geoRect.main.hook[k].y)));
    check('resolveTieGeometry: main hook sits on a real ring edge index', geoRect.main.hook.edgeIndex >= 0 && geoRect.main.hook.edgeIndex < geoRect.main.ringVertices.length);
    check('resolveTieGeometry: ring perimeter is positive and less than the outer perimeter', geoRect.main.perimeter > 0 && geoRect.main.perimeter < Geometry.perimeter(Geometry.buildOutline(rectCol).vertices));

    const circCol = { type: 'circular', geometry: { diameter: 500, clearCover: 40 },
      ties: tieArray(10, 90), bars: [{ id: 'g1', diameter: 16, count: 8, placement: 'middle' }] };
    const geoCirc = Geometry.resolveTieGeometry(circCol, circCol.ties[0]);
    check('resolveTieGeometry: circular main is flagged isCircle', geoCirc.main.isCircle === true);
    check('resolveTieGeometry: circular ring radius is smaller than the outer radius', geoCirc.main.circle.r > 0 && geoCirc.main.circle.r < 250);
    check('resolveTieGeometry: circular main hook extension uses the 90deg DevLap length', geoCirc.main.hook.extension === DevLap.hookLength(10, 90));

    const noMainCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 },
      bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner' }], ties: [{ id: 't1', diameter: 8, hook: 135, legs: [] }] };
    check('resolveTieGeometry: a config with no main leg returns main:null, not a crash', Geometry.resolveTieGeometry(noMainCol, noMainCol.ties[0]).main === null);

    const crossCol = {
      type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 },
      bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner' }, { id: 'g2', diameter: 16, count: 2, placement: 'top' }],
      ties: [{ id: 't1', diameter: 8, hook: 135, legs: [
        { id: 'leg1', role: 'main', shape: 'rectangular' },
        { id: 'leg2', role: 'cross', anchorA: { groupId: 'g1', indexInGroup: 0 }, anchorB: { groupId: 'g2', indexInGroup: 0 } },
      ] }],
    };
    const { bars: crossBars } = Geometry.resolveBars(crossCol);
    const geoCross = Geometry.resolveTieGeometry(crossCol, crossCol.ties[0], crossBars);
    const leg = geoCross.crossLegs[0];
    check('resolveTieGeometry: cross-tie leg resolves both anchors', leg.resolved === true);
    check('resolveTieGeometry: cross-tie hookA angle matches the config hook angle (135)', leg.hookA.angle === 135);
    check('resolveTieGeometry: cross-tie hookB alternates to the other standard angle (90)', leg.hookB.angle === 90);
    check('resolveTieGeometry: cross-tie hookA/B extensions use DevLap.hookLength per their own angle',
      leg.hookA.extension === DevLap.hookLength(8, 135) && leg.hookB.extension === DevLap.hookLength(8, 90));

    // A stale cross-tie anchor (its bar group was deleted) must resolve
    // gracefully to resolved:false — same "skip, don't crash" contract
    // calc.js's tieWeight() and crossSectionView.js's drawing already
    // rely on for this exact situation.
    const staleCol = JSON.parse(JSON.stringify(crossCol));
    staleCol.bars = staleCol.bars.filter((b) => b.id !== 'g2');
    const { bars: staleBars } = Geometry.resolveBars(staleCol);
    const geoStale = Geometry.resolveTieGeometry(staleCol, staleCol.ties[0], staleBars);
    check('resolveTieGeometry: a stale cross-tie anchor resolves to resolved:false, not a throw', geoStale.crossLegs[0].resolved === false);

    // Every shape resolves a sane, NaN-free main hook.
    const shapeGeoms = {
      rectangle: { length: 600, width: 300, clearCover: 40 },
      square: { side: 450, clearCover: 40 },
      circular: { diameter: 500, clearCover: 40 },
      lshape: { length: 600, width: 600, flangeThk1: 250, flangeThk2: 250, clearCover: 40 },
      tshape: { length: 600, width: 600, flangeThk: 200, webThk: 250, clearCover: 40 },
      polygon: { sides: 6, circumDiameter: 500, clearCover: 40 },
    };
    Object.keys(shapeGeoms).forEach((type) => {
      const col = { type, geometry: shapeGeoms[type], ties: tieArray(10, 135), bars: [{ id: 'g1', diameter: 20, count: 6, placement: 'corner' }] };
      const g = Geometry.resolveTieGeometry(col, col.ties[0]);
      const ok = g.main && !Number.isNaN(g.main.hook.tip.x) && !Number.isNaN(g.main.hook.tip.y);
      check(`resolveTieGeometry: ${type} main hook resolves without NaN`, !!ok);
    });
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

  // ---- Calc.tieZones / Calc.tieInstances (Phase 5-6 of the tie-detailing
  // work): real zones and elevations along the column height, replacing
  // the ceil()-based count formula that used to live only inside
  // tieWeight(). tieWeight()'s tieCount now comes from
  // tieInstances(...).length directly, so these ARE the numbers behind
  // the BBS "Nos" column, not a parallel, possibly-disagreeing estimate.
  {
    const zoneCol = { geometry: { height: 3000 } };
    const zoneConfig = { id: 'tz1', endZoneLength: 750, spacingEnd: 100, spacingMiddle: 150 };
    const zones = Calc.tieZones(zoneCol, zoneConfig);
    check('tieZones: 3 zones for a column tall enough to have a distinct middle', zones.length === 3);
    check('tieZones: zones are ordered bottom to top and contiguous (each starts where the last ended)',
      zones.every((z, i) => i === 0 || z.start === zones[i - 1].end));
    check('tieZones: first zone starts at 0, last zone ends at the full height', zones[0].start === 0 && zones[zones.length - 1].end === 3000);
    check('tieZones: end zones use spacingEnd, middle zone uses spacingMiddle', zones[0].spacing === 100 && zones[1].spacing === 150 && zones[2].spacing === 100);
    check('tieZones: end zones are flagged CONFINEMENT, middle is NORMAL', zones[0].role === 'CONFINEMENT' && zones[1].role === 'NORMAL' && zones[2].role === 'CONFINEMENT');

    // A short column where the two end zones would overlap collapses to
    // just the two confinement zones — no degenerate/negative-length
    // "middle" zone.
    const shortCol = { geometry: { height: 900 } };
    const shortZones = Calc.tieZones(shortCol, zoneConfig); // endZoneLength 750 > 900/2
    check('tieZones: end zones that would overlap collapse to 2 zones, no negative-length middle', shortZones.length === 2 && shortZones.every((z) => z.end - z.start >= 0));

    const instances = Calc.tieInstances(zoneCol, zoneConfig);
    check('tieInstances: first tie is exactly at the base (elevation 0)', instances[0].elevation === 0);
    check('tieInstances: last tie is exactly at the top (elevation = column height)', instances[instances.length - 1].elevation === 3000);
    check('tieInstances: elevations are strictly increasing (no duplicate/out-of-order ties)',
      instances.every((inst, i) => i === 0 || inst.elevation > instances[i - 1].elevation));
    check('tieInstances: every instance carries a real zoneId matching one of tieZones()\'s ids',
      instances.every((inst) => zones.some((z) => z.id === inst.zoneId)));
    check('tieInstances: ties inside the bottom confinement zone are spaced at spacingEnd (100mm apart, except the closing step into the next zone)',
      instances.slice(0, 7).every((inst, i, arr) => i === 0 || (arr[i].elevation - arr[i - 1].elevation) === 100));

    // Degenerate zero-height column: still returns at least one tie, no
    // infinite loop, no crash.
    const zeroCol = { geometry: { height: 0 } };
    const zeroInstances = Calc.tieInstances(zeroCol, zoneConfig);
    check('tieInstances: a zero-height column still returns exactly 1 tie, not an empty list or a crash', zeroInstances.length === 1 && zeroInstances[0].elevation === 0);

    // The new elevation-based count is close to (a small, explainable
    // step below) the old formula's estimate — pinned here so a future
    // change to either the zone math or tieWeight()'s wiring can't
    // silently drift the BBS "Nos" numbers without this test noticing.
    const mainRow = Calc.tieWeight({
      name: 'ZC', type: 'rectangle', geometry: { length: 600, width: 300, height: 3000, clearCover: 40 },
      designCode: 'IS 456 : 2000', steelGrade: 'Fe500', concreteGrade: 'M25',
      ties: [{ id: 'tz1', diameter: 8, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, hook: 90,
        legs: [{ id: 'l1', role: 'main', shape: 'rectangular' }] }],
      bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner', manualPositions: null }],
    }).rows.find((r) => r.kind === 'main');
    check('tieWeight: main-leg tieCount now equals tieInstances(...).length exactly (single source of truth)',
      mainRow.tieCount === instances.length);
  }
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