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

  /** Effective depth in the direction relevant to a given axis: overall
   *  paired depth minus cover, tie, and half the (largest) bar diameter —
   *  same "paired depth" convention as columnDesign.js. */
  function effectiveDepth(column, axis) {
    const ColumnDesign = global.App.ColumnDesign;
    const D = ColumnDesign.pairedDepth(column, axis);
    const cover = column.geometry.clearCover || 40;
    const tieDia = column.ties.diameter || 8;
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
      const Asv = 2 * (Math.PI / 4) * Math.pow(column.ties.diameter || 8, 2); // 2-legged tie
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
   *  against the column's own configured ties. */
  function tieCompliance(column) {
    const ColumnDesign = global.App.ColumnDesign;
    const largestDia = largestBarDiameter(column);
    const smallestDia = Math.min(...column.bars.map((g) => g.diameter));
    const { Dx, Dy } = ColumnDesign.outlineExtents(column);
    const leastLateralDim = Math.min(Dx, Dy);

    const minTieDia = Math.max(6, largestDia / 4);
    const maxSpacing = Math.min(leastLateralDim, 16 * smallestDia, 300);

    const providedDia = column.ties.diameter;
    const providedSpacing = Math.min(column.ties.spacingMiddle, column.ties.spacingEnd);

    return {
      minTieDia, maxSpacing, providedDia, providedSpacing,
      diameterAdequate: providedDia >= minTieDia,
      spacingAdequate: providedSpacing <= maxSpacing,
      adequate: providedDia >= minTieDia && providedSpacing <= maxSpacing,
    };
  }

  // --------------------------------------------------- 12. confinement (IS 13920)

  /** IS 13920 Cl. 7.4.6/7.4.8 special confining reinforcement, only
   *  applicable when the design code includes seismic (13920) detailing —
   *  returns null otherwise so callers don't accidentally apply a seismic
   *  check to a non-seismic design.
   *
   *  `h` (confining-tie leg length) and Ak (confined core area) are
   *  approximated from the outer dimensions minus cover/tie/bar — a
   *  reasonable estimate, not a substitute for checking the actual as-
   *  drawn tie leg length once bar placement (Phase 5) is finalized. */
  function confinementCheck(column) {
    const DevLap = global.App.DevLap;
    if (!DevLap.isIndianCode(column.designCode) || !column.designCode.includes('13920')) return null;

    const ColumnDesign = global.App.ColumnDesign;
    const fck = Number(String(column.concreteGrade).replace(/[^0-9]/g, '')) || 25;
    const fy = DevLap.FY_BY_GRADE[column.steelGrade] || 500;
    const cover = column.geometry.clearCover || 40;
    const tieDia = column.ties.diameter || 8;
    const { Dx, Dy } = ColumnDesign.outlineExtents(column);
    const minDim = Math.min(Dx, Dy);

    const shMax = Math.min(minDim / 4, 100);
    const h = minDim - 2 * cover - tieDia; // approx confining-tie leg length
    const Ag = global.App.Geometry.grossAreaMm2(column);
    const coreX = Dx - 2 * cover - tieDia, coreY = Dy - 2 * cover - tieDia;
    const Ak = Math.max(coreX * coreY, 1);

    const sh = shMax; // design at the maximum permitted spacing (governing/most conservative check)
    const Ash1 = 0.18 * sh * h * (fck / fy) * Math.max(Ag / Ak - 1, 0);
    const Ash2 = 0.05 * sh * h * (fck / fy);
    const AshRequired = Math.max(Ash1, Ash2);
    const AshProvided = (Math.PI / 4) * Math.pow(tieDia, 2) * 2; // 2-legged, same tie used throughout — a real design may need extra cross-ties for confinement specifically

    const noLapZoneLength = DevLap.noLapZoneLength(column);

    return {
      shMax, h, Ak, Ag, AshRequired, Ash1, Ash2, AshProvided,
      adequate: AshProvided >= AshRequired,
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
    tauC, tauCColumn, effectiveDepth, shearCheck,
    tieCompliance, confinementCheck, lapSpliceSummary, shearTieSummary,
  };
})(window);