/**
 * StairCalc — summary, quantities, checks and Bar Bending Schedule
 * -----------------------------------------------------------------------
 * Pure functions (no DOM). One call — StairCalc.summary(stair) — runs the
 * whole pipeline for a staircase: geometry → loads/statics → design →
 * bar schedule → quantities → checks. Every workspace tab (drawing,
 * calculations, load & design, BBS, report, 3D) reads from this one
 * result, so the numbers on screen, in the PDF and in the Excel export
 * cannot disagree.
 */
(function (global) {
  'use strict';

  const A = () => global.App;

  const unitWeightKgPerM = (dia) => dia * dia / 162;
  const barCount = (W, sideCover, spacing) => Math.max(2, Math.floor((W - 2 * sideCover) / Math.max(spacing, 1)) + 1);

  function worstLevel(checks) {
    if (checks.some((c) => c.level === 'danger')) return 'danger';
    if (checks.some((c) => c.level === 'warning')) return 'warning';
    return 'ok';
  }

  // ------------------------------------------------------------------
  // Bar schedule for one flight
  // ------------------------------------------------------------------

  function flightBars(stair, geo, f, design) {
    const G = A().StairGeometry, DevLap = A().DevLap;
    const m = stair.materials, det = stair.detailing, g = stair.geometry;
    const cover = m.clearCover, sc = m.sideCover, bearing = g.bearing, W = f.W;
    const bendDed = (dia, angle) => DevLap.bendDeductionExact(DevLap.bendRadii(dia, m.steelGrade).centerlineMm, angle);
    const rows = [];

    function row(description, shape, dia, nos, cutMm, segments, extra) {
      const cut = Math.round(cutMm);
      const uw = unitWeightKgPerM(dia);
      const wPer = uw * cut / 1000;
      rows.push(Object.assign({
        member: f.label, description, shape, diameter: dia, nos, cuttingLengthMm: cut,
        unitWeightKgPerM: uw, weightPerBarKg: wPer, totalKg: wPer * nos, segments: segments || [],
      }, extra || {}));
    }

    // ---- 1. main bottom bars, following the slab (landing – incline – landing) ----
    {
      const dia = design.main.dia;
      const path = G.barPath(geo, f, 'bottom', cover + dia / 2);
      const ext = Math.max(0, bearing / 2 - cover);
      const segs = [];
      for (let i = 1; i < path.length; i++) {
        const ds = path[i].s - path[i - 1].s, dz = path[i].z - path[i - 1].z;
        const len = Math.hypot(ds, dz);
        const flat = Math.abs(dz) < 1e-6;
        segs.push({ label: flat ? 'Horizontal' : `Inclined ${geo.thetaDeg.toFixed(1)}°`, mm: len, angle: Math.atan2(dz, ds) });
      }
      segs[0].mm += ext / Math.cos(segs[0].angle);
      segs[segs.length - 1].mm += ext / Math.cos(segs[segs.length - 1].angle);
      segs[0].label += ' (incl. support embedment)';
      segs[segs.length - 1].label += ' (incl. support embedment)';
      let cut = segs.reduce((a, s) => a + s.mm, 0);
      const bends = G.bendAngles(path);
      bends.forEach((ang) => { cut -= bendDed(dia, ang); });
      if (det.endAnchorage === 'bend90') {
        const tail = DevLap.hookExtension(dia, 90, stair.designCode);
        cut += 2 * tail - 2 * bendDed(dia, 90);
        segs.push({ label: '90° end bends — 2 × tail', mm: 2 * tail });
      }
      const hasBottom = path.length >= 4 || (path[0].z === path[1].z);
      const parts = [];
      if (f.lb > 0) parts.push('landing');
      parts.push('inclined');
      if (f.lt > 0) parts.push('landing');
      row('Main bars (bottom)', `Bent along slab: ${parts.join(' + ')}`, dia, barCount(W, sc, design.main.spacing), cut, segs, { bends: bends.length, kind: 'main' });
      void hasBottom;
    }

    // ---- 2. distribution bars (transverse) ----
    {
      const dia = design.dist.dia;
      const path = G.barPath(geo, f, 'bottom', cover + design.main.dia + dia / 2);
      const dev = G.polylineLength(path);
      const nos = Math.max(2, Math.floor(dev / design.dist.spacing) + 1);
      row('Distribution bars (bottom)', 'Straight, transverse', dia, nos, W - 2 * sc, [{ label: 'Straight', mm: W - 2 * sc }], { kind: 'dist' });
    }

    // ---- 3. top bars at both supports ----
    {
      const dia = design.top.dia;
      const path = G.barPath(geo, f, 'top', cover + dia / 2);
      const extent = Math.min(design.top.extent, f.L / 2);
      const clipA = G.clipPolylineS(path, 0, extent);
      const clipB = G.clipPolylineS(path, f.L - extent, f.L);
      const dev = (G.polylineLength(clipA) + G.polylineLength(clipB)) / 2;
      const embed = Math.max(0, bearing / 2 - cover);
      const leg = Math.max(0, f.D - 2 * cover);
      let cut = dev + embed;
      const segs = [{ label: 'Along slab from support centerline', mm: dev }, { label: 'Embedment into support', mm: embed }];
      if (det.topBarEnd === 'bend90') {
        cut += leg - bendDed(dia, 90);
        segs.push({ label: '90° down-leg into support', mm: leg });
      }
      const per = barCount(W, sc, design.top.spacing);
      row('Top bars (both supports)', det.topBarEnd === 'bend90' ? 'L-shape (90° down-leg)' : 'Straight', dia, per * 2, cut, segs, { kind: 'top', extentMm: extent });

      if (det.includeTopDistribution) {
        const dd = design.dist.dia;
        const per2 = Math.max(2, Math.floor(dev / design.dist.spacing) + 1);
        row('Top distribution bars', 'Straight, transverse', dd, per2 * 2, W - 2 * sc, [{ label: 'Straight', mm: W - 2 * sc }], { kind: 'topDist' });
      }
    }
    return rows;
  }

  // ------------------------------------------------------------------
  // Summary
  // ------------------------------------------------------------------

  function geometryChecks(stair, geo) {
    const U = A().STAIR_USAGE[stair.usage] || A().STAIR_USAGE.residential;
    const g = stair.geometry;
    const out = [];
    const add = (level, message) => out.push({ level, message });
    if (geo.R > U.maxRiser) add('warning', `Riser ${geo.R.toFixed(1)} mm exceeds the ${U.maxRiser} mm typically allowed for ${U.label.toLowerCase()} use (NBC 2016, Part 4).`);
    if (geo.R < 100) add('warning', `Riser ${geo.R.toFixed(1)} mm is very low — check the floor height / riser target.`);
    if (geo.T < U.minTread) add('warning', `Tread ${geo.T} mm is below the ${U.minTread} mm typically required for ${U.label.toLowerCase()} use.`);
    if (geo.twoRplusT < 550 || geo.twoRplusT > 700) add('warning', `Comfort rule 2R + T = ${geo.twoRplusT.toFixed(0)} mm is outside the usual 550–700 mm range.`);
    if (geo.thetaDeg < 25 || geo.thetaDeg > 40) add('warning', `Flight slope ${geo.thetaDeg.toFixed(1)}° is outside the usual 25°–40°.`);
    if (g.stairWidth < U.minWidth) add('warning', `Stair width ${g.stairWidth} mm is below the ${U.minWidth} mm typically required for ${U.label.toLowerCase()} use.`);
    geo.flights.forEach((f) => {
      if (f.n > 12) add('warning', `${f.label} has ${f.n} risers — NBC limits a flight to 12 risers; add an intermediate landing.`);
      if (f.n < 3 && stair.type !== 'straight') add('warning', `${f.label} has only ${f.n} risers — adjust the riser split.`);
    });
    if (stair.type === 'dogleg' && g.midLandingLength < g.stairWidth) add('warning', `Mid-landing ${g.midLandingLength} mm is shorter than the stair width ${g.stairWidth} mm.`);
    return out;
  }

  function summary(stair) {
    A().StairModel.normalizeStair(stair);
    const G = A().StairGeometry, L = A().StairLoads, D = A().StairDesign;
    const geo = G.compute(stair);
    const g = stair.geometry;
    const flights = geo.flights.map((f) => {
      const loads = L.flightLoadResult(stair, geo, f);
      const design = D.designFlight(stair, geo, f, loads);
      const profile = G.sectionProfile(geo, f);
      const bars = flightBars(stair, geo, f, design);
      const reactions = {
        serviceA: loads.service.RA, serviceB: loads.service.RB,
        factoredA: loads.factored.RA, factoredB: loads.factored.RB,
        totalServiceKn: (loads.service.RA + loads.service.RB) * f.W / 1000,
      };
      return { f, loads, design, profile, bars, reactions };
    });

    // ---- quantities ----
    let concreteMm3 = 0, soffitMm2 = 0, sideMm2 = 0, riserMm2 = 0;
    flights.forEach(({ f }) => {
      const body = G.flightBodyProfile(geo, f);
      concreteMm3 += body.areaMm2 * f.W;
      soffitMm2 += body.soffitLengthMm * f.W;
      sideMm2 += 2 * body.areaMm2;
      riserMm2 += f.rise * f.W;
    });
    const Dl = Number(g.landingThickness) || Number(g.waistThickness) || 150;
    // Landings are discrete concrete solids. The mid landing of a dog-leg
    // includes both flight-side strips and the well gap, so it is counted once.
    const landings = G.landingPolygons(stair, geo);
    landings.forEach((landing) => {
      const area = G.planPolygonArea(landing.poly);
      concreteMm3 += area * Dl;
      soffitMm2 += area;
      sideMm2 += G.planPolygonPerimeter(landing.poly) * Dl;
    });
    const concreteM3 = concreteMm3 / 1e9;
    const formworkM2 = (soffitMm2 + sideMm2 + riserMm2) / 1e6;

    const allRows = [];
    flights.forEach((fl) => fl.bars.forEach((r) => allRows.push(r)));
    allRows.forEach((r, i) => { r.mark = i + 1; });
    const steelKg = allRows.reduce((a, r) => a + r.totalKg, 0);
    const steelByKind = { main: 0, dist: 0, top: 0, topDist: 0 };
    allRows.forEach((r) => { steelByKind[r.kind] += r.totalKg; });

    // ---- checks ----
    const checks = geometryChecks(stair, geo);
    flights.forEach(({ design }) => design.checks.forEach((c) => { if (c.level !== 'ok') checks.push(c); }));
    if (!flights.some(({ design }) => design.checks.some((c) => c.level !== 'ok'))) {
      checks.push({ level: 'ok', message: 'Flexure, shear, deflection and anchorage are satisfied for every flight.' });
    }
    const status = worstLevel(checks);

    const qty = Number(stair.quantity) || 1;
    return {
      geo, flights, bbsRows: allRows, checks, status,
      concreteM3, formworkM2, steelKg, steelByKind,
      steelPerM3: concreteM3 > 0 ? steelKg / concreteM3 : 0,
      qty, totalConcreteM3: concreteM3 * qty, totalSteelKg: steelKg * qty,
      disclosure: D.disclosureFor(stair.designCode),
      factors: flights.length ? flights[0].loads.factors : L.loadFactors(stair.designCode),
    };
  }

  /** BBS table + dev/lap reference for the diameters actually used. */
  function bbsSchedule(stair) {
    const s = summary(stair);
    const m = stair.materials;
    const DevLap = A().DevLap;
    const dias = Array.from(new Set(s.bbsRows.map((r) => r.diameter))).sort((a, b) => a - b);
    const reference = dias.map((d) => ({
      diameter: d,
      ldTension: DevLap.developmentLength(d, m.steelGrade, m.concreteGrade, 'tension'),
      ldCompression: DevLap.developmentLength(d, m.steelGrade, m.concreteGrade, 'compression'),
      lapTension: DevLap.lapLength(d, m.steelGrade, m.concreteGrade, 'tension'),
      lapCompression: DevLap.lapLength(d, m.steelGrade, m.concreteGrade, 'compression'),
    }));
    return {
      rows: s.bbsRows, totalWeightKg: s.steelKg, reference, summary: s,
      note: 'Cutting length = developed centerline length (landing + inclined + landing) + support embedment − exact bend deduction (3φ pin, IS 2502). Distribution and top-distribution bars are straight transverse bars.',
    };
  }

  function projectTotals(stairs, project) {
    const rows = stairs.map((st) => {
      const s = summary(st);
      return {
        id: st.id, name: st.name, type: A().StairTypes[st.type].label, quantity: s.qty, status: s.status,
        concreteM3: s.concreteM3, steelKg: s.steelKg, formworkM2: s.formworkM2,
        totalConcreteM3: s.totalConcreteM3, totalSteelKg: s.totalSteelKg,
        totalFormworkM2: s.formworkM2 * s.qty,
      };
    });
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    const totalConcreteM3 = sum('totalConcreteM3'), totalSteelKg = sum('totalSteelKg');
    const steelCost = totalSteelKg * (project.steelRatePerKg || 0);
    const concreteCost = totalConcreteM3 * (project.concreteRatePerM3 || 0);
    return {
      rows, totalStairTypes: stairs.length, totalStairInstances: rows.reduce((a, r) => a + r.quantity, 0),
      totalConcreteM3, totalSteelKg, totalFormworkM2: sum('totalFormworkM2'),
      steelCost, concreteCost, totalCost: steelCost + concreteCost,
    };
  }

  global.App = global.App || {};
  global.App.StairCalc = { unitWeightKgPerM, barCount, flightBars, geometryChecks, summary, bbsSchedule, projectTotals, worstLevel };
})(window);
