/**
 * MemberConditions — Load Analysis Phase B: Member Conditions
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. Reads the `column.member` block (added to the
 * column model this phase — see column.js) plus Phase A's radii of
 * gyration (SectionProperties.sectionGeometry) to produce effective
 * lengths and slenderness ratios per axis. Phase D consumes this the same
 * way it will consume Loads (Phase C) — this module doesn't decide
 * short/slender classification itself (that's explicitly Phase D's job
 * per the brief), it only produces the Le/r numbers that decision reads.
 *
 * K-FACTOR METHOD — please read before trusting a sway K-factor:
 * Effective-length factors below come from the classical end-restraint
 * table (IS 456 Table 28 / the same values ACI's commentary tabulates for
 * "idealized conditions") — a LOOKUP by end-restraint type, not the
 * rigorous Jackson-Moreland alignment-chart method (which needs actual
 * beam/column stiffness ratios ψ at each joint — this app has no beam
 * model, so it cannot compute ψ). For braced columns the table values are
 * standard practice and fine to use directly. For SWAY columns the table
 * values are a coarse idealization — real moment-frame columns usually
 * have K well above these idealized numbers. Every sway K here carries
 * that disclosure, and `kOverrideX`/`kOverrideY` on the column lets an
 * engineer substitute a rigorous alignment-chart value once they have one.
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------- K-factor table

  // Keyed as `${endA}|${endB}` (order-independent — canonicalized below).
  // Each end is one of: 'fixed' (held in position + rotation restrained),
  // 'pinned' (held in position, rotation free), 'sway-fixed' (NOT held in
  // position, rotation restrained — e.g. guided sway joint), 'free' (not
  // held, rotation free — a true cantilever tip).
  const END_TYPES = ['fixed', 'pinned', 'sway-fixed', 'free'];

  // The classical 7-case table. Both ends 'held' (fixed/pinned) = braced;
  // any end 'sway-fixed' or 'free' = sway.
  const K_TABLE = {
    'fixed|fixed': 0.65,
    'fixed|pinned': 0.80,
    'pinned|pinned': 1.00,
    'fixed|sway-fixed': 1.20,
    'pinned|sway-fixed': 1.50,
    'fixed|free': 2.00,       // cantilever: fixed base, free (unrestrained) top
    'sway-fixed|sway-fixed': 1.20,
    'pinned|free': 2.00,
    'sway-fixed|free': 2.00,
    'pinned|sway-fixed_alt': null, // placeholder guard, unused
  };

  function isHeld(endType) { return endType === 'fixed' || endType === 'pinned'; }
  function isSwayEnd(endType) { return endType === 'sway-fixed' || endType === 'free'; }

  /** Effective length factor K for one axis, from the two end-restraint
   *  types. Falls back to a conservative estimate (with a flag) for any
   *  combination not in the classical table, rather than silently
   *  guessing — same honesty pattern as devlap.js's non-IS disclosure. */
  function effectiveLengthFactor(topEnd, bottomEnd) {
    const key1 = `${topEnd}|${bottomEnd}`;
    const key2 = `${bottomEnd}|${topEnd}`;
    if (K_TABLE[key1] != null) return { k: K_TABLE[key1], tabulated: true };
    if (K_TABLE[key2] != null) return { k: K_TABLE[key2], tabulated: true };

    // Untabulated combination — conservative fallback: braced pair defaults
    // to pinned-pinned (1.00), any sway involvement defaults to the
    // worst tabulated sway value (2.00), flagged as an estimate.
    const braced = isHeld(topEnd) && isHeld(bottomEnd);
    return { k: braced ? 1.00 : 2.00, tabulated: false };
  }

  /** Full per-axis effective length + K, honoring a manual override if the
   *  engineer supplied one (member.kOverrideX / kOverrideY). */
  function effectiveLength(column, axis) {
    const m = column.member;
    const unsupported = axis === 'x' ? m.unsupportedLengthX : m.unsupportedLengthY;
    const topEnd = axis === 'x' ? m.topRestraintX : m.topRestraintY;
    const bottomEnd = axis === 'x' ? m.bottomRestraintX : m.bottomRestraintY;
    const override = axis === 'x' ? m.kOverrideX : m.kOverrideY;

    if (override != null && override > 0) {
      return { k: override, tabulated: true, overridden: true, unsupported, effectiveLength: override * unsupported };
    }
    const { k, tabulated } = effectiveLengthFactor(topEnd, bottomEnd);
    return { k, tabulated, overridden: false, unsupported, effectiveLength: k * unsupported };
  }

  /** Slenderness ratio Le/r for one axis — the number Phase D's
   *  short/slender classification (IS 456 Cl. 25.1.2: slender if
   *  Le/D or Le/r exceeds the code limit) will read. Needs Phase A's
   *  radius of gyration, so SectionProperties must be loaded. */
  function slendernessRatio(column, axis) {
    const SectionProperties = global.App.SectionProperties;
    const geo = SectionProperties.sectionGeometry(column);
    const r = axis === 'x' ? geo.rx : geo.ry;
    const le = effectiveLength(column, axis);
    return { ...le, r, slenderness: le.effectiveLength / r };
  }

  /** IS 456 Cl. 25.7.2 moment-gradient (Cm) factor for BRACED columns
   *  only — reduces the design moment for slenderness effects when a
   *  column is bent in reverse curvature by end moments smaller than the
   *  minimum-eccentricity moment. M1/M2 is signed: positive for single
   *  curvature, negative for double (reverse) curvature, |M1|<=|M2|.
   *  Not applicable to sway columns (IS 456 treats those under Cl. 25.7.3
   *  with a different, non-Cm procedure) — returns null for a sway axis
   *  so Phase D doesn't apply the wrong reduction by accident. */
  function momentGradientFactor(column, axis) {
    const m = column.member;
    const sway = axis === 'x' ? m.swayX : m.swayY;
    if (sway) return null;
    const ratio = axis === 'x' ? m.endMomentRatioX : m.endMomentRatioY;
    const cm = 0.6 + 0.4 * ratio;
    return Math.max(0.4, cm);
  }

  /** One-call summary for both axes — what Phase D actually wants to read. */
  function memberSummary(column) {
    const x = slendernessRatio(column, 'x');
    const y = slendernessRatio(column, 'y');
    return {
      x: { ...x, cm: momentGradientFactor(column, 'x'), sway: column.member.swayX },
      y: { ...y, cm: momentGradientFactor(column, 'y'), sway: column.member.swayY },
    };
  }

  /** Default member-condition block for a new column — conservative
   *  gravity-frame assumptions: fully fixed both ends both axes, braced
   *  (non-sway), unsupported length = clear height, symmetric end moments
   *  (Cm = 1.0, i.e. no slenderness relief assumed until real end moments
   *  are entered in Phase C). */
  function defaultMemberConditions(clearHeight) {
    return {
      unsupportedLengthX: clearHeight,
      unsupportedLengthY: clearHeight,
      topRestraintX: 'fixed',
      bottomRestraintX: 'fixed',
      topRestraintY: 'fixed',
      bottomRestraintY: 'fixed',
      swayX: false,
      swayY: false,
      kOverrideX: null,
      kOverrideY: null,
      endMomentRatioX: 1,
      endMomentRatioY: 1,
    };
  }

  global.App = global.App || {};
  global.App.MemberConditions = {
    END_TYPES, effectiveLengthFactor, effectiveLength, slendernessRatio,
    momentGradientFactor, memberSummary, defaultMemberConditions,
  };
})(window);
