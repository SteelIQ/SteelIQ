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
    return [{ id: 't1', role: 'main', diameter, hook: hook || 135, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, shape: 'rectangular' }];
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

    // A tie with role 'cross' (no main tie anywhere in the column) must
    // not be mistaken for the main tie — falls back to the 8mm default,
    // same as "no ties configured at all", rather than reading a
    // cross-tie's own diameter as if it were the enclosing hoop's.
    const crossOnlyTies = [{ id: 't1', role: 'cross', diameter: 25, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, anchorA: null, anchorB: null }];
    const noMainLegCol = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, ties: crossOnlyTies };
    check('a column with only cross-tie entries (no main hoop) is not read as the main tie diameter', Geometry.mainTieDiameter(noMainLegCol) === 8);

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

    // Under the flat tie model, "a config with no main leg" is no longer
    // a scenario a SINGLE tie object can even represent — every flat tie
    // has a definite role directly (main or cross), so this old test is
    // replaced by the real per-tie equivalent below: a column can have
    // zero main ties among its (flat) ties array, which is exactly what
    // runSafetyChecks()'s "No main perimeter tie defined" check already
    // covers — see the Calc section further down. resolveTieGeometry
    // itself simply never has an ambiguous "no main" case anymore.
    const crossOnlyForNoMain = { id: 't1', role: 'cross', diameter: 8, hook: 135, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, anchorA: null, anchorB: null };
    check('resolveTieGeometry: a cross-tie-role object always resolves as role:cross (never a "main" result)',
      Geometry.resolveTieGeometry({ type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 }, bars: [] }, crossOnlyForNoMain).role === 'cross');

    const crossCol = {
      type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 },
      bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner' }, { id: 'g2', diameter: 16, count: 2, placement: 'top' }],
      ties: [
        { id: 't1', role: 'main', diameter: 8, hook: 135, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, shape: 'rectangular' },
        { id: 't2', role: 'cross', diameter: 8, hook: 135, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750,
          anchorA: { groupId: 'g1', indexInGroup: 0 }, anchorB: { groupId: 'g2', indexInGroup: 0 } },
      ],
    };
    const { bars: crossBars } = Geometry.resolveBars(crossCol);
    const leg = Geometry.resolveTieGeometry(crossCol, crossCol.ties[1], crossBars); // resolveTieGeometry is called ONCE PER FLAT TIE now, not once per config
    check('resolveTieGeometry: cross-tie leg resolves both anchors', leg.resolved === true);
    check('resolveTieGeometry: cross-tie hookA angle matches its own hook angle (135)', leg.hookA.angle === 135);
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
    const geoStale = Geometry.resolveTieGeometry(staleCol, staleCol.ties[1], staleBars);
    check('resolveTieGeometry: a stale cross-tie anchor resolves to resolved:false, not a throw', geoStale.resolved === false);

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

  // ---- resolveBarLayout / validateBarRestraint: the richer heavy-column
  // schema (layout zones, placement modes, per-ring hoops) is not just
  // stored — geometry must actually consume it.
  {
    const heavyCol = {
      type: 'square',
      geometry: { side: 600, clearCover: 40 },
      bars: [
        { id: 'g1', diameter: 32, count: 4, placement: 'corner', role: 'corner', placementMode: 'corners', layoutZone: 'outer-perimeter', manualPositions: null },
        { id: 'g2', diameter: 20, count: 4, placement: 'middle', role: 'inner', placementMode: 'ring-distributed', layoutZone: 'inner-ring-1', manualPositions: null },
      ],
      ties: [
        { id: 't1', role: 'main', family: 'perimeter-hoop', diameter: 10, hookA: 135, hookB: 135, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, ringLevel: 'outer', levelPattern: 'primary-hoop', shape: 'rectangular' },
        { id: 't2', role: 'main', family: 'inner-hoop', diameter: 8, hookA: 135, hookB: 135, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, ringLevel: 'inner-1', levelPattern: 'primary-hoop', shape: 'rectangular' },
      ],
    };
    const layout = Geometry.resolveBarLayout(heavyCol);
    check('resolveBarLayout: creates an outer-perimeter zone', layout.zones.some((z) => z.id === 'outer-perimeter'));
    check('resolveBarLayout: creates an inner-ring-1 zone when a bar group targets it', layout.zones.some((z) => z.id === 'inner-ring-1'));
    check('resolveBarLayout: resolved bars retain their layoutZone metadata', layout.bars.some((b) => b.groupId === 'g2' && b.layoutZone === 'inner-ring-1'));
    const outerBar = layout.bars.find((b) => b.groupId === 'g1');
    const innerBar = layout.bars.find((b) => b.groupId === 'g2');
    check('resolveBarLayout: an inner-ring bar resolves deeper into the section than an outer-perimeter bar', innerBar && outerBar && innerBar.x > outerBar.x && innerBar.y > outerBar.y);

    const restraint = Geometry.validateBarRestraint(heavyCol, layout.bars);
    check('validateBarRestraint: every bar is restrained when outer and inner hoops both exist', restraint.unrestrained.length === 0);

    const outerOnly = JSON.parse(JSON.stringify(heavyCol));
    outerOnly.ties = outerOnly.ties.filter((t) => t.id !== 't2');
    const outerOnlyBars = Geometry.resolveBarLayout(outerOnly).bars;
    const restraintOuterOnly = Geometry.validateBarRestraint(outerOnly, outerOnlyBars);
    check('validateBarRestraint: inner-ring bars become unrestrained when their inner hoop is removed', restraintOuterOnly.unrestrained.some((r) => r.groupId === 'g2'));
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

  // ---- IS 456 Cl. 26.5.3.2(c) / IS 13920 Cl. 7.4.6 tie diameter/spacing
  // rules — verified against hand-calculated values from the actual code
  // clauses (see chat for citations), not just internal self-consistency.
  {
    const ruleCol = { type: 'rectangle', geometry: { length: 400, width: 400, clearCover: 40 },
      designCode: 'IS 456 : 2000', bars: [{ id: 'g1', diameter: 20, count: 4 }, { id: 'g2', diameter: 16, count: 4 }] };
    check('minTieDiameterMm: max(largest bar/4, 6) = max(20/4,6) = 6', Calc.minTieDiameterMm(ruleCol).value === 6);
    check('maxTiePitchMm: min(400, 16*16, 300) = 256', Calc.maxTiePitchMm(ruleCol).value === 256);

    const bigBarCol = { ...ruleCol, bars: [{ id: 'g1', diameter: 32, count: 4 }] };
    check('minTieDiameterMm: with a 32mm bar, max(32/4,6) = 8', Calc.minTieDiameterMm(bigBarCol).value === 8);

    const seismicCol = { type: 'square', geometry: { side: 500, clearCover: 40 }, designCode: 'IS 13920 : 2016', bars: [{ id: 'g1', diameter: 20, count: 4 }] };
    check('maxConfiningSpacingMm: min(500/4, 100) = 100', Calc.maxConfiningSpacingMm(seismicCol).value === 100);
    check('maxOrdinaryHoopSpacingMm: 500/2 = 250', Calc.maxOrdinaryHoopSpacingMm(seismicCol).value === 250);

    check('minTieDiameterMm/maxTiePitchMm are flagged non-applicable for a non-IS code', Calc.minTieDiameterMm({ ...ruleCol, designCode: 'ACI 318' }).applicable === false);

    check('DevLap.hookLength: 90deg hook on an 8mm tie is floored at 75mm (was 64mm)', DevLap.hookLength(8, 90) === 75);
    check('DevLap.hookLength: 135deg hook on an 8mm tie is unaffected by the floor (80mm > 75mm)', DevLap.hookLength(8, 135) === 80);
    check('DevLap.hookLength: 90deg hook on a 10mm tie is unaffected by the floor (80mm > 75mm)', DevLap.hookLength(10, 90) === 80);

    // ---- 180deg hook/bend support (added when generalizing hook angle
    // options beyond just 90/135) — extends the existing 1d/2d/3d
    // (45/90/135) bend-deduction progression to 4d, and the existing
    // 8d/10d (90/135) hook-length progression to 12d.
    check('DevLap.bendDeduction: 180deg = 4d, completing the 45/90/135/180 -> 1/2/3/4 progression', DevLap.bendDeduction(10, 180) === 40);
    check('DevLap.hookLength: 180deg = max(75, 12*dia)', DevLap.hookLength(10, 180) === 120);
    check('DevLap.hookLength: 180deg on a very thin tie still respects the 75mm floor', DevLap.hookLength(6, 180) === 75);
    const hook180Col = { type: 'rectangle', geometry: { length: 600, width: 300, clearCover: 40 },
      ties: [{ id: 't1', role: 'main', diameter: 10, hook: 180, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, shape: 'rectangular' }],
      bars: [{ id: 'g1', diameter: 20, count: 4, placement: 'corner' }] };
    const geo180 = Geometry.resolveTieGeometry(hook180Col, hook180Col.ties[0]);
    check('resolveTieGeometry: 180deg hook extension matches DevLap.hookLength', geo180.main.hook.extension === DevLap.hookLength(10, 180));
    check('resolveTieGeometry: 180deg hook has no NaN', !Number.isNaN(geo180.main.hook.tip.x) && !Number.isNaN(geo180.main.hook.tip.y));
    // A 180deg hook is a true U-turn: the kick direction (kinkPoint->tip)
    // must be parallel to, and continue in the same sense as, the edge
    // direction (base->kinkPoint) — not an arbitrary angled kick.
    {
      const { base, kinkPoint, tip } = geo180.main.hook;
      const edgeDir = { x: kinkPoint.x - base.x, y: kinkPoint.y - base.y };
      const kickDir = { x: tip.x - kinkPoint.x, y: tip.y - kinkPoint.y };
      const cross = edgeDir.x * kickDir.y - edgeDir.y * kickDir.x;
      const dot = edgeDir.x * kickDir.x + edgeDir.y * kickDir.y;
      check('resolveTieGeometry: 180deg hook kicks parallel to (cross~0) and in the same direction as (dot>0) the edge — a true U-turn', Math.abs(cross) < 1e-6 && dot > 0);
    }

    // ---- IS 13920 stricter minimum tie diameter for large bars (>32mm)
    const largeBarSeismicCol = { type: 'square', geometry: { side: 500, clearCover: 40 }, designCode: 'IS 13920 : 2016', bars: [{ id: 'g1', diameter: 36, count: 4 }] };
    check('minTieDiameterMm: seismic column with a 36mm bar is bumped to 10mm (stricter than 36/4=9)', Calc.minTieDiameterMm(largeBarSeismicCol).value === 10);
    const midBarSeismicCol = { type: 'square', geometry: { side: 500, clearCover: 40 }, designCode: 'IS 13920 : 2016', bars: [{ id: 'g1', diameter: 25, count: 4 }] };
    check('minTieDiameterMm: seismic column with a 25mm bar is NOT bumped (stays at the general 25/4=6.25 formula)', Math.abs(Calc.minTieDiameterMm(midBarSeismicCol).value - 6.25) < 1e-9);
    const largeBarNonSeismicCol = { type: 'square', geometry: { side: 500, clearCover: 40 }, designCode: 'IS 456 : 2000', bars: [{ id: 'g1', diameter: 36, count: 4 }] };
    check('minTieDiameterMm: a NON-seismic column with a 36mm bar uses the general formula only (36/4=9, not bumped to 10)', Calc.minTieDiameterMm(largeBarNonSeismicCol).value === 9);

    // Full integration: a deliberately non-compliant IS 13920 column
    // (6mm tie, 400mm middle spacing, 200mm end spacing on a 400mm
    // square) must trip all four checks with the right severity.
    const badCol = {
      name: 'Bad', type: 'square', quantity: 1, geometry: { side: 400, height: 3000, clearCover: 40 },
      designCode: 'IS 13920 : 2016', steelGrade: 'Fe500', concreteGrade: 'M25',
      bars: [{ id: 'g1', diameter: 25, count: 4, placement: 'corner', manualPositions: null }],
      ties: [{ id: 't1', diameter: 6, spacingMiddle: 400, spacingEnd: 200, endZoneLength: 750, hook: 135,
        legs: [{ id: 'l1', role: 'main', shape: 'rectangular' }] }],
    };
    const badChecks = Calc.runSafetyChecks(badCol);
    check('runSafetyChecks: flags an undersized tie diameter as danger', badChecks.some((c) => c.level === 'danger' && c.message.includes('diameter') && c.message.includes('minimum')));
    check('runSafetyChecks: flags an over-spaced middle zone as danger (general IS 456 pitch rule)', badChecks.some((c) => c.level === 'danger' && c.message.includes('middle-zone spacing') && c.message.includes('maximum pitch')));
    check('runSafetyChecks: flags an over-spaced end zone as danger (IS 13920 confinement rule)', badChecks.some((c) => c.level === 'danger' && c.message.includes('end-zone spacing') && c.message.includes('confinement')));
    check('runSafetyChecks: flags the IS 13920 ordinary-zone limit as a (secondary) warning, not danger', badChecks.some((c) => c.level === 'warning' && c.message.includes('outside the confining zone')));

    // A fully compliant column must NOT trip any of these four checks.
    // (25mm bars, not 20mm, specifically so this column also clears the
    // separate min-steel-% check on a 400x400 section — this test is
    // pinned to the 4 new TIE rules only, not steel percentage.)
    const goodCol = {
      name: 'Good', type: 'square', quantity: 1, geometry: { side: 400, height: 3000, clearCover: 40 },
      designCode: 'IS 13920 : 2016', steelGrade: 'Fe500', concreteGrade: 'M25',
      bars: [{ id: 'g1', diameter: 25, count: 4, placement: 'corner', manualPositions: null }],
      ties: [{ id: 't1', diameter: 8, spacingMiddle: 150, spacingEnd: 90, endZoneLength: 750, hook: 135,
        legs: [{ id: 'l1', role: 'main', shape: 'rectangular' }] }],
    };
    const goodChecks = Calc.runSafetyChecks(goodCol);
    check('runSafetyChecks: a compliant column trips none of the 4 new tie rules', !goodChecks.some((c) => c.message.startsWith('Tie ')));
  }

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
