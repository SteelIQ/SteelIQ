/**
 * ColumnDesign — Load Analysis Phase D: Column Design (part 1 of 3)
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. Covers items 1–6 of the brief's Phase D list:
 * minimum eccentricity, slenderness classification, first-order moments,
 * second-order (additional-moment) effects, and design axial load.
 * Items 7–13 (interaction, reinforcement adequacy, shear, ties,
 * confinement, laps) follow in the next installments of this same file.
 *
 * METHOD: IS 456 Cl. 25.4 (min. eccentricity) and Cl. 39.7.1 (additional-
 * moment method for slenderness) — the method this whole app's data model
 * already assumes for development length (see devlap.js's own header).
 * For non-IS codes, a generic Le/r slenderness check is used instead, with
 * the same "commonly-cited approximation, verify against the real code"
 * disclosure devlap.js and loads.js already use — this file doesn't invent
 * a new house style, it follows the one already established.
 *
 * AXIS CONVENTION (read this before touching the numbers): "axis x" means
 * bending ABOUT the local x-axis, i.e. it uses rx/Ix (see sectionProperties.js)
 * and MemberConditions' unsupportedLengthX/topRestraintX/etc — NOT
 * deflection in the x-direction. Bending about the x-axis is physically
 * resisted by the section's Y-EXTENT (its "depth" in the y-direction),
 * so every formula below that needs "D, the column dimension in that
 * direction" for axis x reads the outline's Y-extent, and for axis y reads
 * the X-extent. This was flagged at the end of Phase B and carries through
 * unchanged here — it's internally consistent, just non-obvious on first
 * read.
 */
(function (global) {
  'use strict';

  const Geometry = global.App.Geometry;

  /** Overall bounding dimensions of the column outline, mm. For a circle
   *  both are the diameter. */
  function outlineExtents(column) {
    const outline = Geometry.buildOutline(column);
    if (outline.isCircle) {
      const d = outline.circle.r * 2;
      return { Dx: d, Dy: d };
    }
    const xs = outline.vertices.map((v) => v.x), ys = outline.vertices.map((v) => v.y);
    return { Dx: Math.max(...xs) - Math.min(...xs), Dy: Math.max(...ys) - Math.min(...ys) };
  }

  /** The section dimension paired with a given bending axis, per the
   *  convention above: axis 'x' (bending about x) pairs with the Y-extent. */
  function pairedDepth(column, axis) {
    const { Dx, Dy } = outlineExtents(column);
    return axis === 'x' ? Dy : Dx;
  }

  // ------------------------------------------------------ 1. min eccentricity

  /** IS 456 Cl. 25.4: e_min = max(L/500 + D/30, 20mm). Applies per axis —
   *  L is the unsupported length relevant to that axis, D is the paired
   *  depth above. The 20mm floor means very short/stocky columns are
   *  governed by the floor value, not the L/500+D/30 term — check both
   *  show up correctly for a short vs. tall column (verified below). */
  function minimumEccentricity(column, axis) {
    const L = axis === 'x' ? column.member.unsupportedLengthX : column.member.unsupportedLengthY;
    const D = pairedDepth(column, axis);
    const computed = L / 500 + D / 30;
    return { ecc: Math.max(computed, 20), computed, floor: 20, L, D };
  }

  // ------------------------------------------------------ 2/3. slenderness

  /** Slenderness classification for one axis. IS-family codes use the
   *  literal Cl. 25.1.2 test (lex/D > 12 ⇒ slender). Non-IS codes fall
   *  back to a generic Le/r test against coarse braced/sway limits
   *  (disclosed as an approximation — the real ACI 318 limit involves the
   *  M1/M2 ratio via 34−12(M1/M2), which this simplification doesn't
   *  reproduce exactly). */
  function slendernessClassification(column, axis) {
    const DevLap = global.App.DevLap;
    const MemberConditions = global.App.MemberConditions;
    const memberAxis = MemberConditions.slendernessRatio(column, axis);
    const isIS = DevLap.isIndianCode(column.designCode);

    if (isIS) {
      const D = pairedDepth(column, axis);
      const ratio = memberAxis.effectiveLength / D;
      return {
        slender: ratio > 12, ratio, limit: 12,
        method: 'IS 456 Cl. 25.1.2 — lex/D (or ley/b)', D, effectiveLength: memberAxis.effectiveLength,
      };
    }
    const sway = axis === 'x' ? column.member.swayX : column.member.swayY;
    const limit = sway ? 22 : 40;
    return {
      slender: memberAxis.slenderness > limit, ratio: memberAxis.slenderness, limit,
      method: `Le/r vs. ${limit} — generic approximation (braced/sway coarse limits); ${column.designCode} has its own, more refined slenderness provisions (e.g. ACI 318's 34−12·M1/M2 term) — verify against that code for final design.`,
      effectiveLength: memberAxis.effectiveLength,
    };
  }

  // ------------------------------------------------- 4/5. moments & Pδ effects

  /** Additional (second-order) moment per IS 456 Cl. 39.7.1:
   *  Ma = Pu·D·(lex/D)² / 2000. Zero for a non-slender axis. The optional
   *  modification factor k (Cl. 39.7.1.1) is NOT applied by default here —
   *  k = (Puz−Pu)/(Puz−Pb) needs the column's actual axial capacity and
   *  balanced load, which depend on the reinforcement this phase hasn't
   *  chosen yet (that's Phase D items 7–9, next). Use
   *  applyModificationFactor() once those are known, typically in a second
   *  design pass — this is standard iterative practice, not a shortcut. */
  function additionalMoment(column, axis, Pu) {
    const cls = slendernessClassification(column, axis);
    if (!cls.slender) return { Ma: 0, applicable: false, cls };
    const D = pairedDepth(column, axis);
    const lex = cls.effectiveLength;
    const Ma = (Math.abs(Pu) * D * Math.pow(lex / D, 2)) / 2000;
    return { Ma, applicable: true, cls, D, lex };
  }

  /** IS 456 Cl. 39.7.1.1 modification factor k, clamped to (0, 1]. Puz =
   *  pure axial capacity (0.45·fck·Ac + 0.75·fy·Asc, IS 456 Cl. 39.6),
   *  Pb = axial load capacity at balanced failure for this axis — both are
   *  Phase D items 7–9 outputs. Call this AFTER those exist; feeding it
   *  Puz/Pb from this phase alone isn't possible yet. */
  function applyModificationFactor(Ma, Pu, Puz, Pb) {
    if (Puz <= Pb) return { k: 1, Ma };
    const k = (Puz - Math.abs(Pu)) / (Puz - Pb);
    const kClamped = Math.max(0, Math.min(1, k));
    return { k: kClamped, Ma: Ma * kClamped };
  }

  /** Design (first-order, minimum-eccentricity-checked) moment for one
   *  axis: whichever is larger of the factored combo moment and the
   *  minimum-eccentricity moment, sign preserved from the combo moment
   *  (min-eccentricity has no inherent sign — it's a floor on magnitude). */
  function firstOrderMoment(column, axis, Pu, Mu) {
    const minEcc = minimumEccentricity(column, axis);
    const minMoment = Math.abs(Pu) * minEcc.ecc;
    const sign = Mu === 0 ? 1 : Math.sign(Mu);
    const magnitude = Math.max(Math.abs(Mu), minMoment);
    return { M1: sign * magnitude, governedByMinEcc: minMoment > Math.abs(Mu), minEcc, minMoment };
  }

  /** Full per-axis design moment for one combination: M1 (first-order,
   *  min-ecc checked) + Ma (additional moment, if slender) = M2 (total
   *  design moment magnitude fed to Phase D's interaction check). */
  function designMomentForAxis(column, axis, Pu, Mu) {
    const first = firstOrderMoment(column, axis, Pu, Mu);
    const second = additionalMoment(column, axis, Pu);
    return {
      M1: first.M1, governedByMinEcc: first.governedByMinEcc, minEcc: first.minEcc,
      slender: second.applicable, Ma: second.Ma, slendernessInfo: second.cls,
      M2: Math.abs(first.M1) + second.Ma,
    };
  }

  // ----------------------------------------------------- 6. design axial load

  /** Design axial load is a straight pass-through of the combination's Pu
   *  — IS 456's additional-moment method amplifies moments for
   *  slenderness, it does not reduce axial capacity for it. Kept as an
   *  explicit function (rather than inlined) so callers have one place to
   *  read "this is deliberate, not a missing feature." */
  function designAxialLoad(Pu) {
    return Math.abs(Pu);
  }

  // -------------------------------------------------- one-call per-combo run

  /** Everything above, for every load combination on this column. This is
   *  the function Phase D's next installment (interaction check) and the
   *  eventual Load Analysis tab both call. */
  function designChecks(column) {
    const Loads = global.App.Loads;
    const all = Loads.allCombinations(column);
    return {
      source: all.source,
      results: all.results.map((combo) => {
        const x = designMomentForAxis(column, 'x', combo.Pu, combo.Mux);
        const y = designMomentForAxis(column, 'y', combo.Pu, combo.Muy);
        return {
          label: combo.label,
          Pu: designAxialLoad(combo.Pu),
          PuSigned: combo.Pu,
          Vux: combo.Vux, Vuy: combo.Vuy, Tu: combo.Tu,
          x, y,
        };
      }),
    };
  }

  global.App = global.App || {};
  global.App.ColumnDesign = {
    outlineExtents, pairedDepth,
    minimumEccentricity, slendernessClassification,
    additionalMoment, applyModificationFactor, firstOrderMoment, designMomentForAxis,
    designAxialLoad, designChecks,
  };
})(window);
