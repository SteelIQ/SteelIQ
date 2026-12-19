/**
 * StairDesign — limit-state design of the waist-slab strip (pure functions)
 * -----------------------------------------------------------------------
 * IS 456 : 2000 limit-state method on a 1000 mm wide strip:
 *   flexure   Annex G stress block (xu,max/d by steel grade), Cl 26.5.2.1 min steel
 *   shear     Table 19 τc (closed form), slab factor k (Cl 40.2.1.1), Table 20 τc,max
 *   deflect.  Cl 23.2.1 span/effective-depth with the Fig. 4 modification factor
 *   anchorage Cl 26.2.3.3  Ld ≤ 1.3·M1/V + Lo at simple supports
 * For ACI 318 / Eurocode 2 / BS 8110 the same strength model is used with
 * that code's load factors (see StairLoads.loadFactors) and a disclosure
 * (disclosureFor) — the same approach DevLap takes for development length.
 */
(function (global) {
  'use strict';

  const XU_MAX_RATIO = { Fe415: 0.48, Fe500: 0.46, Fe500D: 0.46, Fe550: 0.44 };
  const TAU_C_MAX = { 20: 2.8, 25: 3.1, 30: 3.5, 35: 3.7, 40: 4.0, 45: 4.0, 50: 4.0 };
  const FY = { Fe415: 415, Fe500: 500, Fe500D: 500, Fe550: 550 };

  const fckOf = (grade) => Number(String(grade).replace(/[^0-9]/g, '')) || 25;
  const fyOf = (grade) => FY[grade] || 500;
  const barArea = (dia) => Math.PI * dia * dia / 4;

  function isIndian(code) { return String(code || '').trim().startsWith('IS '); }

  function disclosureFor(code) {
    return isIndian(code)
      ? 'IS 456 : 2000 limit-state design of a 1 m strip (Annex G flexure, Cl 40 shear, Cl 23.2 deflection, Cl 26 detailing).'
      : `Strength model follows IS 456 limit-state formulas with ${code}'s load factors — ${code} has its own resistance factors, shear and serviceability provisions; verify against that code for final design.`;
  }

  function effectiveDepth(D, cover, dia) { return D - cover - dia / 2; }

  /** Min steel (Cl 26.5.2.1) as a fraction of b·D: 0.15 % mild, 0.12 % HYSD. */
  function minSteelRatio() { return 0.0012; }

  /** Flexure for a 1 m strip. Mu in kN·m per metre width. */
  function flexure(MuKnm, D, cover, dia, concreteGrade, steelGrade) {
    const b = 1000, fck = fckOf(concreteGrade), fy = fyOf(steelGrade);
    const d = effectiveDepth(D, cover, dia);
    const xuMax = (XU_MAX_RATIO[steelGrade] || 0.46) * d;
    const MuLim = 0.36 * fck * b * xuMax * (d - 0.42 * xuMax) / 1e6;     // kN·m
    const astMin = minSteelRatio() * b * D;
    const astMax = 0.04 * b * D;
    const Mu = Math.max(0, MuKnm);
    let ast = 0, ok = true;
    if (Mu > 0) {
      const MuN = Math.min(Mu, MuLim) * 1e6;
      const k = 4.6 * MuN / (fck * b * d * d);
      ast = (0.5 * fck / fy) * (1 - Math.sqrt(Math.max(0, 1 - k))) * b * d;
      if (Mu > MuLim + 1e-9) ok = false;
    }
    return {
      d, MuKnm: Mu, MuLimKnm: MuLim, xuMaxRatio: XU_MAX_RATIO[steelGrade] || 0.46,
      astCalc: ast, astMin, astMax, astReq: Math.max(ast, astMin), sectionOk: ok,
    };
  }

  /** Pick a bar spacing (mm c/c) for a required area per metre. */
  function autoSpacing(astReq, dia, maxSpacing, step) {
    const st = step || 5;
    const raw = 1000 * barArea(dia) / Math.max(astReq, 1e-6);
    let s = Math.floor(raw / st) * st;
    s = Math.min(s, maxSpacing);
    return Math.max(s, 50);
  }

  const astPerM = (dia, spacing) => 1000 * barArea(dia) / spacing;

  /** IS 456 Table 19 shear strength of concrete τc (N/mm²), closed form. */
  function tauC(astProv, d, concreteGrade) {
    const fck = fckOf(concreteGrade);
    const pt = Math.max(0.15, Math.min(3.0, 100 * astProv / (1000 * d)));
    const beta = Math.max(1, 0.8 * fck / (6.89 * pt));
    return 0.85 * Math.sqrt(0.8 * fck) * (Math.sqrt(1 + 5 * beta) - 1) / (6 * beta);
  }

  /** Cl 40.2.1.1 slab depth factor k. */
  function slabK(D) {
    if (D >= 300) return 1.0;
    if (D <= 150) return 1.3;
    return 1.3 - (D - 150) * (0.3 / 150);
  }

  function shear(VuKn, d, D, astProv, concreteGrade) {
    const tv = VuKn * 1000 / (1000 * d);
    const k = slabK(D);
    const tc = tauC(astProv, d, concreteGrade);
    const tcMax = TAU_C_MAX[fckOf(concreteGrade)] || 3.1;
    return { tauV: tv, tauC: tc, k, kTauC: k * tc, tauCmax: tcMax, ok: tv <= k * tc, okMax: tv <= tcMax };
  }

  /** Cl 23.2.1 deflection control. L in mm (effective span), d in mm. */
  function deflection(Leff, d, astReq, astProv, steelGrade, spanCondition) {
    const cond = global.App.STAIR_SPAN_CONDITIONS[spanCondition] || global.App.STAIR_SPAN_CONDITIONS.simply;
    const fy = fyOf(steelGrade);
    const fs = 0.58 * fy * (astReq / Math.max(astProv, 1e-6));
    const pt = Math.max(0.1, 100 * astProv / (1000 * d));
    // Closed-form fit of IS 456 Fig. 4 (valid roughly for fs 120–500, pt 0.1–3 %)
    const kt = Math.min(2.0, Math.max(0.5, 1 / (0.225 + 0.00322 * fs + 0.625 * Math.log10(pt))));
    const allowed = cond.basicLd * kt;
    const actual = Leff / d;
    return { fs, pt, kt, basic: cond.basicLd, allowed, actual, ok: actual <= allowed };
  }

  /** Bar-development length (IS 456 Cl 26.2.1, deformed bars, tension). */
  function developmentLength(dia, steelGrade, concreteGrade) {
    return global.App.DevLap.developmentLength(dia, steelGrade, concreteGrade, 'tension');
  }

  /** Cl 26.2.3.3: at a simple support  Ld ≤ 1.3·M1/V + Lo. */
  function anchorage(stair, astProv, d, VuKn, dia, bearing) {
    const m = stair.materials;
    const fck = fckOf(m.concreteGrade), fy = fyOf(m.steelGrade);
    const M1 = 0.87 * fy * astProv * d * (1 - astProv * fy / (1000 * d * fck)) / 1e6; // kN·m / m
    const ld = developmentLength(dia, m.steelGrade, m.concreteGrade);
    const bend = stair.detailing.endAnchorage === 'bend90' ? 8 * dia : 0;
    const loRaw = Math.max(0, bearing / 2 - m.clearCover) + bend;
    const loCap = Math.max(d, 12 * dia);
    const lo = Math.min(loRaw, loCap);
    const available = VuKn > 0 ? 1.3 * M1 * 1e6 / (VuKn * 1000) + lo : Infinity; // mm (M1 N·mm, V N)
    return { M1Knm: M1, Ld: ld, Lo: lo, available, ok: available >= ld };
  }

  /** Cl 22.2 effective span: lesser of c/c and clear + d. */
  function effectiveSpan(L, bearing, d) {
    const clear = L - bearing;
    return Math.min(L, clear + d);
  }

  /** Complete design of one flight. `loadRes` is StairLoads.flightLoadResult. */
  function designFlight(stair, geo, f, loadRes) {
    const m = stair.materials, r = stair.reinforcement, cond = global.App.STAIR_SPAN_CONDITIONS[m.spanCondition] || global.App.STAIR_SPAN_CONDITIONS.simply;
    const cover = m.clearCover;
    const D = f.D;
    const bearing = stair.geometry.bearing;

    const mainFx = flexure(loadRes.factored.Mmax * cond.momentFactor, D, cover, r.mainDia, m.concreteGrade, m.steelGrade);
    const d = mainFx.d;
    const maxMain = Math.min(3 * d, 300);
    const mainSpacing = r.mainAuto ? autoSpacing(mainFx.astReq, r.mainDia, maxMain, 5) : Math.max(50, r.mainSpacing);
    const mainProv = astPerM(r.mainDia, mainSpacing);

    const hogMu = loadRes.factored.Mmax * cond.hogFactor;
    const hogFx = flexure(hogMu, D, cover, r.topDia, m.concreteGrade, m.steelGrade);
    const topReq = cond.hogFactor > 0 ? hogFx.astReq : hogFx.astMin;
    const dTop = hogFx.d;
    const maxTop = Math.min(3 * dTop, 300);
    const topSpacing = r.topAuto ? autoSpacing(topReq, r.topDia, maxTop, 5) : Math.max(50, r.topSpacing);
    const topProv = astPerM(r.topDia, topSpacing);

    const distReq = minSteelRatio() * 1000 * D;
    const maxDist = Math.min(5 * d, 450);
    const distSpacing = r.distAuto ? autoSpacing(distReq, r.distDia, maxDist, 5) : Math.max(50, r.distSpacing);
    const distProv = astPerM(r.distDia, distSpacing);

    const Leff = effectiveSpan(f.L, bearing, d);
    const critDist = bearing / 2 + d;
    const vA = Math.abs(loadRes.factored.shearAt(critDist));
    const vB = Math.abs(loadRes.factored.shearAt(f.L - critDist));
    const Vu = Math.max(vA, vB);

    const sh = shear(Vu, d, D, mainProv, m.concreteGrade);
    const defl = deflection(Leff, d, mainFx.astReq, mainProv, m.steelGrade, m.spanCondition);
    const anchA = anchorage(stair, mainProv, d, Math.abs(loadRes.factored.RA), r.mainDia, bearing);
    const anchB = anchorage(stair, mainProv, d, Math.abs(loadRes.factored.RB), r.mainDia, bearing);

    const extentFactor = r.topExtentAuto ? cond.topExtent : r.topExtentFactor;
    const topExtent = extentFactor * Leff;

    const checks = [];
    const add = (level, message) => checks.push({ level, message, flight: f.label });
    if (!mainFx.sectionOk) add('danger', `${f.label}: Mu = ${mainFx.MuKnm.toFixed(2)} kN·m/m exceeds the limiting moment ${mainFx.MuLimKnm.toFixed(2)} kN·m/m — increase the waist thickness (singly reinforced strip assumed).`);
    if (mainProv + 1e-6 < mainFx.astReq) add('danger', `${f.label}: provided main steel ${mainProv.toFixed(0)} mm²/m is below the required ${mainFx.astReq.toFixed(0)} mm²/m — reduce the bar spacing.`);
    if (mainProv > mainFx.astMax) add('danger', `${f.label}: main steel exceeds 4 % of b·D (Cl 26.5.2.1).`);
    if (mainSpacing > maxMain + 1e-6) add('warning', `${f.label}: main-bar spacing ${mainSpacing} mm exceeds ${maxMain.toFixed(0)} mm (3d or 300 mm, Cl 26.3.3).`);
    if (!sh.okMax) add('danger', `${f.label}: τv = ${sh.tauV.toFixed(2)} N/mm² exceeds τc,max = ${sh.tauCmax} N/mm² — section too thin.`);
    else if (!sh.ok) add('danger', `${f.label}: τv = ${sh.tauV.toFixed(2)} N/mm² exceeds k·τc = ${sh.kTauC.toFixed(2)} N/mm² — slabs carry no shear steel; increase the thickness.`);
    if (!defl.ok) add('danger', `${f.label}: span/depth ${defl.actual.toFixed(1)} exceeds the allowable ${defl.allowed.toFixed(1)} (Cl 23.2.1) — increase the waist thickness.`);
    if (stair.materials.spanCondition === 'simply') {
      if (!anchA.ok || !anchB.ok) add('warning', `${f.label}: bar anchorage at the simple support is short (Ld ${Math.round(anchA.Ld)} mm vs ${Math.round(Math.min(anchA.available, anchB.available))} mm available, Cl 26.2.3.3) — use a 90° bend into the support or increase the bearing.`);
    }
    if (cond.hogFactor > 0 && !hogFx.sectionOk) add('danger', `${f.label}: support (hogging) moment exceeds the limiting moment — increase thickness.`);
    if (!checks.length) add('ok', `${f.label}: flexure, shear, deflection and anchorage all satisfied.`);

    return {
      flight: f.index, label: f.label, Leff, d, Vu, critDist,
      Mu_sag: mainFx.MuKnm, Mu_hog: hogMu,
      flexure: mainFx, hogFlexure: hogFx,
      main: { dia: r.mainDia, spacing: mainSpacing, astReq: mainFx.astReq, astProv: mainProv, maxSpacing: maxMain },
      top: { dia: r.topDia, spacing: topSpacing, astReq: topReq, astProv: topProv, maxSpacing: maxTop, extentFactor, extent: topExtent },
      dist: { dia: r.distDia, spacing: distSpacing, astReq: distReq, astProv: distProv, maxSpacing: maxDist },
      shear: sh, deflection: defl, anchorageA: anchA, anchorageB: anchB, checks,
    };
  }

  /** Smallest waist thickness (5 mm steps) that clears flexure, shear and
   *  deflection for every flight with the stair's current bar sizes. */
  function suggestWaist(stair) {
    const probe = JSON.parse(JSON.stringify(stair));
    const L = global.App.StairLoads, G = global.App.StairGeometry;
    for (let D = 100; D <= 500; D += 5) {
      probe.geometry.waistThickness = D;
      probe.geometry.landingThickness = D;
      probe.reinforcement.mainAuto = true; probe.reinforcement.topAuto = true; probe.reinforcement.distAuto = true;
      const geo = G.compute(probe);
      let allOk = true;
      for (const f of geo.flights) {
        const lr = L.flightLoadResult(probe, geo, f);
        const ds = designFlight(probe, geo, f, lr);
        if (!ds.flexure.sectionOk || !ds.shear.ok || !ds.shear.okMax || !ds.deflection.ok || ds.main.astProv + 1e-6 < ds.main.astReq) { allOk = false; break; }
      }
      if (allOk) return D;
    }
    return null;
  }

  global.App = global.App || {};
  global.App.StairDesign = {
    XU_MAX_RATIO, TAU_C_MAX, fckOf, fyOf, barArea, astPerM, disclosureFor, isIndian,
    effectiveDepth, minSteelRatio, flexure, autoSpacing, tauC, slabK, shear, deflection,
    developmentLength, anchorage, effectiveSpan, designFlight, suggestWaist,
  };
})(window);
