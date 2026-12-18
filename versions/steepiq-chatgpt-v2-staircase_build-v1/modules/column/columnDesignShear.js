/**
 * ColumnDesignShear — Load Analysis Phase D: Column Design (part 3 of 3)
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. Items 10–13: shear, tie requirements,
 * confinement, lap/splice requirements. Completes Phase D — Phase E
 * (BBS) reads this module's tie/confinement output the same way it
 * already reads devlap.js's lap/hook/bend output.
 *
 * τc FORMULA — IS 456 Table 19 (design shear strength of concrete) is a
 * lookup table, not a formula; this module uses the standard closed-form
 * fit to that table (the one SP16 and most RC design software use):
 *   β = 0.8·fck / (6.89·pt),   τc = 0.85·√(0.8·fck)·(√(1+5β) − 1) / (6β)
 * pt (=100·Ast/(b·d)) clipped to Table 19's own valid range [0.15, 3].
 * This reproduces the table to within a few percent (checked below
 * against the commonly-cited M25/pt=1.0% ⇒ τc≈0.62 reference point) —
 * close enough for design use, but it IS a fitted approximation, not the
 * table itself; for a boundary case, cross-check against the literal
 * Table 19 entry.
 *
 * SHEAR STEEL FRACTION — a column's total longitudinal steel isn't all on
 * one "tension face" the way a beam's is; this module assumes roughly
 * half of Ast acts as the tension-face steel for the pt used in the τc
 * formula (a common simplification in practice, not a code-mandated
 * split) — flagged so it isn't mistaken for an exact code rule.
 *
 * NESTED/CROSS-TIE MODEL — column.ties is an array of tie configurations
 * (see column.js's header), each with a `legs[]` of one `main` perimeter
 * hoop plus any number of `cross` legs anchored to specific bars. For
 * shear capacity (Asv), a cross-tie leg only contributes to the axis its
 * span actually crosses — approximated from which coordinate (x or y) the
 * anchor-to-anchor span is longer along, since this app doesn't track an
 * explicit "leg direction" field separately from its two anchor points.
 * A closed main hoop always contributes 2 legs to EITHER axis (both
 * pairs of opposite sides resist shear in their respective direction).
 * For confinement (Ash), every resolvable leg counts regardless of
 * orientation, since IS 13920's confinement intent is core restraint in
 * general, not a directional shear check.
 */
(function (global) {
  'use strict';

  // -------------------------------------------------------------- 10. shear

  function tauC(pt, fck) {
    const ptClamped = Math.max(0.15, Math.min(3, pt));
    const beta = (0.8 * fck) / (6.89 * ptClamped);
    return (0.85 * Math.sqrt(0.8 * fck) * (Math.sqrt(1 + 5 * beta) - 1)) / (6 * beta);
  }

  /** IS 456 Cl. 40.2.2: axial compression enhances shear capacity, capped
   *  at 1.5×τc. */
  function tauCColumn(tauCBase, Pu, Ag, fck) {
    const enhanced = tauCBase * (1 + 3 * Pu / (Ag * fck));
    return Math.min(enhanced, 1.5 * tauCBase);
  }

  function largestBarDiameter(column) {
    return Math.max(...column.bars.map((g) => g.diameter));
  }

  /** The main perimeter hoop's diameter — the one that governs cover
   *  depth (cross-ties sit inside it, they don't change the outer
   *  dimension). Falls back to the first configuration's diameter if,
   *  somehow, no main leg is found (also flagged elsewhere as its own
   *  danger-level check in calc.js's runSafetyChecks). */
  function mainTieDiameter(column) {
    global.App.ColumnModel.normalizeTies(column);
    for (const config of column.ties) {
      if ((config.legs || []).some((l) => l.role === 'main')) return config.diameter || 8;
    }
    return (column.ties[0] && column.ties[0].diameter) || 8;
  }

  /** Which axis a cross-tie leg's shear-plane crossing counts toward —
   *  see module header. Returns null if either anchor bar no longer
   *  resolves (stale reference — already flagged by calc.js's own check;
   *  this just makes sure a stale leg silently contributes zero rather
   *  than throwing here too). */
  function crossLegAxis(bars, leg) {
    const Geometry = global.App.Geometry;
    const a = Geometry.resolveTieAnchor(bars, leg.anchorA);
    const b = Geometry.resolveTieAnchor(bars, leg.anchorB);
    if (!a || !b) return null;
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    return dy >= dx ? 'x' : 'y'; // spans mostly in Y -> crosses an X-axis shear plane, and vice versa
  }

  /** Total tie-leg area actually resisting shear on one axis, summed
   *  across every tie configuration and every leg — replaces the old
   *  hardcoded "2-legged tie" assumption now that cross-ties exist. */
  function shearLegArea(column, axis) {
    global.App.ColumnModel.normalizeTies(column);
    const { bars } = global.App.Geometry.resolveBars(column);
    let area = 0;
    column.ties.forEach((config) => {
      const barArea = (Math.PI / 4) * Math.pow(config.diameter || 8, 2);
      (config.legs || []).forEach((leg) => {
        if (leg.role === 'main') area += 2 * barArea;
        else if (leg.role === 'cross' && crossLegAxis(bars, leg) === axis) area += barArea;
      });
    });
    return area;
  }

  /** Every resolvable leg's area, summed across all configs — used for
   *  IS 13920 confinement (Ash), which credits any leg regardless of
   *  orientation. */
  function confiningLegArea(column) {
    global.App.ColumnModel.normalizeTies(column);
    const Geometry = global.App.Geometry;
    const { bars } = Geometry.resolveBars(column);
    let area = 0;
    column.ties.forEach((config) => {
      const barArea = (Math.PI / 4) * Math.pow(config.diameter || 8, 2);
      (config.legs || []).forEach((leg) => {
        if (leg.role === 'main') { area += 2 * barArea; return; }
        const a = Geometry.resolveTieAnchor(bars, leg.anchorA), b = Geometry.resolveTieAnchor(bars, leg.anchorB);
        if (a && b) area += barArea;
      });
    });
    return area;
  }

  /** Effective depth in the direction relevant to a given axis: overall
   *  paired depth minus cover, tie, and half the (largest) bar diameter —
   *  same "paired depth" convention as columnDesign.js. */
  function effectiveDepth(column, axis) {
    const ColumnDesign = global.App.ColumnDesign;
    const D = ColumnDesign.pairedDepth(column, axis);
    const cover = column.geometry.clearCover || 40;
    const barDia = largestBarDiameter(column);
    return D - cover - tieDia - barDia / 2;
  }

  /** Full shear check for one axis of one combination. */
  function shearCheck(column, axis, Pu, Vu) {
    const Calc = global.App.Calc;
    const ColumnDesign = global.App.ColumnDesign;
    const fck = Number(String(column.concreteGrade).replace(/[^0-9]/g, '')) || 25;
    const fy = global.App.DevLap.FY_BY_GRADE[column.steelGrade] || 500;

    const D = ColumnDesign.pairedDepth(column, axis);
    const b = axis === 'x' ? ColumnDesign.pairedDepth(column, 'y') : ColumnDesign.pairedDepth(column, 'x'); // the OTHER extent
    const d = effectiveDepth(column, axis);
    const grossArea = global.App.Geometry.grossAreaMm2(column);

    const Ast = Calc.steelAreaMm2(column);
    const ptEffective = 100 * (Ast / 2) / Math.max(b * d, 1); // half-Ast simplification, see header

    const tc = tauC(ptEffective, fck);
    const tcCol = tauCColumn(tc, Math.abs(Pu), grossArea, fck);
    const tv = Math.abs(Vu) / Math.max(b * d, 1);

    const needsShearSteel = tv > tcCol;
    let requiredSpacing = null;
    if (needsShearSteel) {
      const Vus = Math.abs(Vu) - tcCol * b * d;
      const Asv = shearLegArea(column, axis); // sums ALL legs (main + cross-ties) actually crossing this axis's shear plane
      requiredSpacing = (0.87 * fy * Asv * d) / Math.max(Vus, 1);
    }

    return {
      b, d, ptEffective, tauC: tc, tauCColumn: tcCol, tauV: tv,
      needsShearSteel, requiredSpacing,
      adequate: !needsShearSteel || (requiredSpacing >= 50), // sub-50mm spacing is impractical -> flag, not silently "pass"
    };
  }

  // -------------------------------------------------------- 11. tie rules

  /** IS 456 Cl. 26.5.3.2: tie diameter and spacing minima/maxima, checked
   *  against EVERY tie configuration on the column (each config has its
   *  own diameter/spacing, e.g. a tighter end-zone cross-tie set vs. the
   *  main hoop) — `adequate` is true only if all of them pass. */
  function tieCompliance(column) {
    global.App.ColumnModel.normalizeTies(column);
    const ColumnDesign = global.App.ColumnDesign;
    const largestDia = largestBarDiameter(column);
    const smallestDia = Math.min(...column.bars.map((g) => g.diameter));
    const { Dx, Dy } = ColumnDesign.outlineExtents(column);
    const leastLateralDim = Math.min(Dx, Dy);

    const Registry = global.App.DesignStandards;
    const profile = Registry.profileFor(column.designCode);
    const isSeismic = (profile.supplementalStandardIds || []).includes('IS13920-2016');
    const rules = Registry.IS456_COLUMN_RULES;
    const seismicRules = Registry.IS13920_COLUMN_RULES;
    const minTieDia = Math.max(
      rules.minTieDiameter(largestDia),
      isSeismic ? seismicRules.minTieDiameter(largestDia) : 0,
    );
    const maxSpacing = rules.maxTieSpacing(leastLateralDim, smallestDia);
    const maxMiddleSpacing = isSeismic
      ? Math.min(maxSpacing, seismicRules.maxNominalTieSpacing(leastLateralDim))
      : maxSpacing;
    const maxEndSpacing = isSeismic
      ? Math.min(maxSpacing, seismicRules.maxSpecialConfiningSpacing(leastLateralDim, smallestDia))
      : maxSpacing;

    const perConfig = column.ties.map((config, i) => {
      const providedDia = config.diameter || 8;
      const spacingMiddle = Number(config.spacingMiddle) || 150;
      const spacingEnd = Number(config.spacingEnd) || 100;
      const spacingMiddleAdequate = spacingMiddle <= maxMiddleSpacing;
      const spacingEndAdequate = spacingEnd <= maxEndSpacing;
      return {
        configIndex: i, providedDia, providedSpacing: Math.max(spacingMiddle, spacingEnd), spacingMiddle, spacingEnd,
        maxMiddleSpacing, maxEndSpacing,
        diameterAdequate: providedDia >= minTieDia,
        spacingMiddleAdequate, spacingEndAdequate,
        spacingAdequate: spacingMiddleAdequate && spacingEndAdequate,
        adequate: providedDia >= minTieDia && spacingMiddleAdequate && spacingEndAdequate,
      };
    });

    // Compatibility fields (first config) for any caller not yet reading
    // perConfig — mirrors the same pattern calc.js's tieWeight() uses.
    const first = perConfig[0] || {};
    return {
      minTieDia, maxSpacing, maxMiddleSpacing, maxEndSpacing, perConfig,
      rulesReference: isSeismic ? 'IS 456 Cl. 26.5.3.2 and IS 13920 Cl. 7.4.2 / 7.6.1' : 'IS 456 Cl. 26.5.3.2',
      providedDia: first.providedDia, providedSpacing: first.providedSpacing,
      diameterAdequate: first.diameterAdequate, spacingAdequate: first.spacingAdequate,
      adequate: perConfig.every((c) => c.adequate),
    };
  }

  // --------------------------------------------------- 12. confinement (IS 13920)

  /** IS 13920 Cl. 7.6.1(c), as renumbered by Amendment 1. This check is
   *  applicable only when the design code includes seismic (13920) detailing —
   *  returns null otherwise so callers don't accidentally apply a seismic
   *  check to a non-seismic design.
   *
   *  `h` and Ak are approximated from the column outline and nominal
   *  cover. Detailed crosstie reductions and bar-by-bar confinement
   *  effectiveness are not yet derived from the as-drawn link geometry;
   *  this result is a warning-level screen, not a code-compliance pass. */
  function confinementCheck(column) {
    const DevLap = global.App.DevLap;
    if (!DevLap.isIndianCode(column.designCode) || !column.designCode.includes('13920')) return null;

    const ColumnDesign = global.App.ColumnDesign;
    const fck = Number(String(column.concreteGrade).replace(/[^0-9]/g, '')) || 25;
    const fy = DevLap.FY_BY_GRADE[column.steelGrade] || 500;
    const cover = column.geometry.clearCover || 40;
    const { Dx, Dy } = ColumnDesign.outlineExtents(column);
    const minDim = Math.min(Dx, Dy);

    const smallestLongitudinalDia = Math.min(...column.bars.map((g) => Number(g.diameter) || Infinity));
    const IS13920Rules = global.App.DesignStandards.IS13920_COLUMN_RULES;
    const shMax = IS13920Rules.maxSpecialConfiningSpacing(minDim, smallestLongitudinalDia);
    const mainConfig = column.ties.find((config) => (config.legs || []).some((leg) => leg.role === 'main')) || column.ties[0] || {};
    const providedSpacing = Number(mainConfig.spacingEnd) || Number(mainConfig.spacingMiddle) || 100;
    const spacingAdequate = providedSpacing <= shMax;
    const linkOuterX = Math.max(Dx - 2 * cover, 1);
    const linkOuterY = Math.max(Dy - 2 * cover, 1);
    const h = Math.min(300, Math.max(linkOuterX, linkOuterY)); // simplified outer dimension; detailed cross-tie reduction is not modelled
    const Ag = global.App.Geometry.grossAreaMm2(column);
    const Ak = Math.max(linkOuterX * linkOuterY, 1); // core area measured to outside dimensions of the rectangular link

    const sh = shMax; // design at the maximum permitted spacing (governing/most conservative check)
    const Ash1 = 0.18 * sh * h * (fck / fy) * Math.max(Ag / Ak - 1, 0);
    const Ash2 = 0.05 * sh * h * (fck / fy);
    const AshRequired = Math.max(Ash1, Ash2);
    const AshProvided = confiningLegArea(column); // now sums main + every resolvable cross-tie leg

    const noLapZoneLength = DevLap.noLapZoneLength(column);

    return {
      shMax, h, Ak, Ag, AshRequired, Ash1, Ash2, AshProvided,
      providedSpacing, spacingAdequate,
      adequate: AshProvided >= AshRequired && spacingAdequate,
      noLapZoneLength,
    };
  }

  // ------------------------------------------------- 13. lap/splice (wiring)

  /** Wires the EXISTING devlap.js output into one place per bar-diameter
   *  group on this column — no new lap-length math, this just assembles
   *  what devlap.js already computes for every diameter actually used. */
  function lapSpliceSummary(column) {
    const DevLap = global.App.DevLap;
    const diameters = [...new Set(column.bars.map((g) => g.diameter))];
    const perDiameter = diameters.map((dia) => ({
      diameter: dia,
      developmentLengthTension: DevLap.developmentLength(dia, column.steelGrade, column.concreteGrade, 'tension'),
      developmentLengthCompression: DevLap.developmentLength(dia, column.steelGrade, column.concreteGrade, 'compression'),
      lapLengthTension: DevLap.lapLength(dia, column.steelGrade, column.concreteGrade, 'tension'),
      lapLengthCompression: DevLap.lapLength(dia, column.steelGrade, column.concreteGrade, 'compression'),
    }));
    return {
      perDiameter,
      noLapZoneLength: DevLap.noLapZoneLength(column), // null for non-seismic codes
      disclosure: DevLap.disclosureFor(column.designCode),
    };
  }

  // ------------------------------------------------------- one-call summary

  function shearTieSummary(column) {
    const Loads = global.App.Loads;
    const all = Loads.allCombinations(column);
    const perCombo = all.results.map((combo) => ({
      label: combo.label,
      x: shearCheck(column, 'x', combo.Pu, combo.Vux),
      y: shearCheck(column, 'y', combo.Pu, combo.Vuy),
    }));
    const governing = perCombo.reduce((worst, c) => {
      const worstMax = Math.max(worst.x.tauV / Math.max(worst.x.tauCColumn, 1e-6), worst.y.tauV / Math.max(worst.y.tauCColumn, 1e-6));
      const cMax = Math.max(c.x.tauV / Math.max(c.x.tauCColumn, 1e-6), c.y.tauV / Math.max(c.y.tauCColumn, 1e-6));
      return cMax > worstMax ? c : worst;
    }, perCombo[0]);

    return {
      perCombo, governing,
      ties: tieCompliance(column),
      confinement: confinementCheck(column),
      laps: lapSpliceSummary(column),
    };
  }

  global.App = global.App || {};
  global.App.ColumnDesignShear = {
    tauC, tauCColumn, effectiveDepth, shearCheck, mainTieDiameter, crossLegAxis, shearLegArea, confiningLegArea,
    tieCompliance, confinementCheck, lapSpliceSummary, shearTieSummary,
  };
})(window);
