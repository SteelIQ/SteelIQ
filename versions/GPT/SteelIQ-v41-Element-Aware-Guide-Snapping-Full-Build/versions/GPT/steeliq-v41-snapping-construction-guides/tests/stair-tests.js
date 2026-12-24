/**
 * Regression suite for the Staircase module's math layer.
 * Run with: node tests/stair-tests.js   (no dependencies, no browser)
 * Covers modules/stair/*.js — geometry, load statics, limit-state design,
 * quantities and BBS — against hand calculations.
 */
'use strict';
global.window = global;
['column/columnTypes', 'column/devlap', 'stair/stairTypes', 'stair/stair', 'stair/stairGeometry', 'stair/stairLoads', 'stair/stairDesign', 'stair/stairCalc']
  .forEach((f) => require(`../modules/${f}.js`));
const { StairModel, StairGeometry: G, StairLoads: L, StairDesign: D, StairCalc: C } = global.App;

let pass = 0, fail = 0;
const check = (label, cond) => { if (cond) pass += 1; else { fail += 1; console.log(`FAIL: ${label}`); } };
const approx = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- geometry -----------------------------------------------------------
{
  const st = StairModel.createStair({ type: 'dogleg' });
  const geo = G.compute(st);
  check('3000 mm / 150 mm target → 20 risers', geo.N === 20 && approx(geo.R, 150, 1e-9));
  check('slope = atan(150/250)', approx(geo.thetaDeg, Math.atan(0.6) * 180 / Math.PI, 1e-9));
  check('dog-leg splits 10 + 10 risers', geo.flights[0].n === 10 && geo.flights[1].n === 10);
  check('flight 1 span = 9×250 + 1200 landing', approx(geo.flights[0].L, 3450, 1e-9));
  check('flight 2 base level = 1500', approx(geo.flights[1].baseZ, 1500, 1e-9));
  const sec = G.sectionProfile(geo, geo.flights[0]);
  check('section area positive and plausible (0.4–1.2 m²)', sec.areaMm2 > 4e5 && sec.areaMm2 < 1.2e6);
  const q = StairModel.createStair({ type: 'quarter' });
  check('quarter landing forced square (F2 bottom strip = width)', G.compute(q).flights[1].lb === q.geometry.stairWidth);
  const r = StairModel.createStair({ type: 'dogleg', geometry: { turn: 'right' } });
  check('right turn mirrors plan to negative y', G.compute(r).planBounds.maxY <= 1e-9);
  const path = G.barPath(geo, geo.flights[0], 'bottom', 26);
  check('bar path stays inside [0, L]', path.every((p) => p.s >= -1e-9 && p.s <= geo.flights[0].L + 1e-9));
}

// ---- loads & statics -------------------------------------------------------
{
  const st = StairModel.createStair({ type: 'dogleg' });
  const geo = G.compute(st), f = geo.flights[0];
  const z = L.flightZones(st, geo, f);
  const waist = 25 * 0.2 / Math.cos(geo.theta);
  check('waist self-weight γ·D/cosθ', approx(z.waistSelf, waist, 1e-9));
  const flightZone = z.zones.find((x) => x.kind === 'flight');
  check('flight dead = waist + steps + finish', approx(flightZone.dead, waist + 25 * 0.075 + 1.0, 1e-9));
  check('factored = 1.5 (D + L)', approx(flightZone.factored, 1.5 * (flightZone.dead + 3.0), 1e-9));
  const res = L.flightLoadResult(st, geo, f);
  check('reactions sum to total load', approx(res.factored.RA + res.factored.RB, res.factored.total, 1e-9));
  // uniform-load closed form: single zone → M = wL²/8
  const uni = L.analyze([{ s0: 0, s1: 4000, length: 4000, q: 10 }].map((x) => Object.assign(x, { factored: 10 })), 4000, 'factored');
  check('UDL midspan moment = wL²/8 = 20 kN·m', approx(uni.Mmax, 20, 1e-9) && approx(uni.sAtMmax, 2000, 1e-6));
  // heavier landing shifts the peak toward it
  const skew = L.analyze([{ s0: 0, s1: 2000, length: 2000, factored: 5 }, { s0: 2000, s1: 4000, length: 2000, factored: 15 }], 4000, 'factored');
  check('unequal load: peak moves toward the heavy side', skew.sAtMmax > 2000);
  check('unequal load: RA < RB', skew.RA < skew.RB);
}

// ---- design formulas ---------------------------------------------------------
{
  const fx = D.flexure(24.68, 200, 20, 12, 'M25', 'Fe500');
  check('Ast for Mu = 24.68 kN·m/m (hand calc ≈ 339.5 mm²/m)', approx(fx.astCalc, 339.5, 1.5));
  check('d = D − cover − φ/2 = 174', fx.d === 174);
  check('Mu,lim for Fe500 M25 d=174 ≈ 82 kN·m/m', approx(fx.MuLimKnm, 0.36 * 25 * 1000 * 0.46 * 174 * (174 - 0.42 * 0.46 * 174) / 1e6, 1e-6));
  check('over-limit moment flags the section', D.flexure(500, 200, 20, 12, 'M25', 'Fe500').sectionOk === false);
  check('minimum steel governs tiny moment (0.12 % bD = 240)', approx(D.flexure(1, 200, 20, 12, 'M25', 'Fe500').astReq, 240, 1e-9));
  check('IS 456 Table 19: M20, pt = 0.5 % → τc ≈ 0.48', approx(D.tauC(0.005 * 1000 * 200, 200, 'M20'), 0.48, 0.01));
  check('slab factor k: 150 → 1.3, 225 → 1.15, 300 → 1.0', D.slabK(150) === 1.3 && approx(D.slabK(225), 1.15, 1e-9) && D.slabK(300) === 1);
  check('auto spacing is capped at 300 mm', D.autoSpacing(50, 12, 300, 5) === 300);
  check('auto spacing never gives less steel than required', D.astPerM(12, D.autoSpacing(700, 12, 300, 5)) >= 700);
}

// ---- summary / BBS / quantities --------------------------------------------------
{
  const st = StairModel.createStair({ type: 'dogleg' });
  const s = C.summary(st);
  check('default dog-leg passes all design checks', s.status === 'ok' || s.status === 'warning');
  check('BBS has main, dist, top, top-dist rows for each flight', s.bbsRows.length === 8);
  check('marks are sequential from 1', s.bbsRows.every((r, i) => r.mark === i + 1));
  const main = s.bbsRows[0];
  const ext = Math.max(0, st.geometry.bearing / 2 - st.materials.clearCover);
  const lo = s.geo.flights[0].L + 2 * ext, hi = (s.geo.flights[0].L + 2 * ext) / Math.cos(s.geo.theta);
  check('main-bar cutting length lies between horizontal and fully-inclined bounds', main.cuttingLengthMm > lo && main.cuttingLengthMm < hi);
  check('weights = d²/162 × length', approx(main.weightPerBarKg, main.diameter ** 2 / 162 * main.cuttingLengthMm / 1000, 1e-9));
  check('total steel = sum of rows', approx(s.steelKg, s.bbsRows.reduce((a, r) => a + r.totalKg, 0), 1e-9));
  const sq = StairModel.createStair({ type: 'quarter' });
  const quarterSummary = C.summary(sq);
  const quarterBody = quarterSummary.geo.flights.reduce((sum, flight) => sum + G.flightBodyProfile(quarterSummary.geo, flight).areaMm2 * flight.W, 0);
  const quarterLandings = G.landingPolygons(sq, quarterSummary.geo).reduce((sum, landing) => sum + G.planPolygonArea(landing.poly) * quarterSummary.geo.Dl, 0);
  check('quarter-turn concrete counts inclined flights and discrete landing solids exactly once', approx(quarterSummary.concreteM3, (quarterBody + quarterLandings) / 1e9, 1e-9));
  const bend = StairModel.createStair({ detailing: { endAnchorage: 'bend90' } });
  check('90° end bends lengthen the main bar', C.summary(bend).bbsRows[0].cuttingLengthMm > main.cuttingLengthMm);
  const thin = StairModel.createStair({ geometry: { waistThickness: 100, landingThickness: 100 } });
  check('too-thin waist slab raises a danger check', C.summary(thin).status === 'danger');
  const D2 = D.suggestWaist(thin);
  thin.geometry.waistThickness = D2; thin.geometry.landingThickness = D2;
  check('suggested thickness clears the danger checks', C.summary(thin).checks.every((c) => c.level !== 'danger'));
  const tot = C.projectTotals([st, sq], { steelRatePerKg: 68, concreteRatePerM3: 6500 });
  check('project totals sum per-stair quantities × qty', approx(tot.totalSteelKg, C.summary(st).totalSteelKg + C.summary(sq).totalSteelKg, 1e-9));
}

console.log(`${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
