/**
 * TieRules — Phase 2 of the new schema (see phase0-schema.md)
 * -----------------------------------------------------------------------
 * Pure functions, no DOM, no column-shape awareness beyond the few
 * dimensions each formula actually needs. Every formula here is cited to
 * its governing clause in the reinforcement-engineering-study.md
 * research — this file is what turns that study into runnable numbers.
 *
 * Two regimes, deliberately kept as separate function families rather
 * than one do-everything function, because they answer genuinely
 * different questions:
 *   - "ordinary" (IS 456 Cl 26.5.3.2)      — every column, everywhere
 *   - "confinement" (IS 13920 Cl 7.6, 2017 amendment) — seismic-detailed
 *     columns only, and only within the Lo zone near each joint
 */
(function (global) {
  'use strict';

  /** Minimum tie diameter, IS 456 Cl 26.5.3.2: max(largest bar dia / 4, 6mm),
   *  rounded UP to the nearest commercially available tie diameter (there's
   *  no such thing as a 6.25mm tie on a real site). */
  function ordinaryTieDiameter(largestBarDiaMm) {
    const raw = Math.max(largestBarDiaMm / 4, 6);
    const available = (global.App.TIE_DIAMETERS || [6, 8, 10, 12, 16]).slice().sort((a, b) => a - b);
    return available.find((d) => d >= raw) || available[available.length - 1];
  }

  /** Ordinary tie spacing, IS 456 Cl 26.5.3.2: least of (least lateral
   *  column dimension, 16x smallest longitudinal bar dia, 300mm). */
  function ordinaryTieSpacing(leastLateralDimMm, smallestBarDiaMm) {
    return Math.min(leastLateralDimMm, 16 * smallestBarDiaMm, 300);
  }

  /** Special confining region length Lo, IS 13920:2016 Cl 7.6.1 (2017
   *  amendment wording): max(larger column dimension, clear height/6, 450mm).
   *  Measured from EVERY joint face (both ends of the column). */
  function confinementLength(largerColumnDimMm, clearHeightMm) {
    return Math.max(largerColumnDimMm, clearHeightMm / 6, 450);
  }

  /** Special confining region hoop spacing, IS 13920:2016 Cl 7.6.2 (2017
   *  amendment — this is the clause that changed from 8x to 6x bar dia,
   *  see the reinforcement study's explicit callout): least of (1/4 least
   *  lateral dimension, 6x smallest longitudinal bar dia, 100mm). */
  function confinementTieSpacing(leastLateralDimMm, smallestBarDiaMm) {
    return Math.min(leastLateralDimMm / 4, 6 * smallestBarDiaMm, 100);
  }

  /** Whether seismic special-confinement detailing even applies at all —
   *  IS 13920:2016 Cl 7.1 (2017 amendment) sets a 300mm minimum column
   *  dimension for the whole ductile-detailing regime; a smaller column
   *  needs specialist detailing, not these standard formulas. Returns a
   *  clear reason string when it doesn't apply, rather than silently
   *  producing a wrong/misleading zone. */
  function seismicDetailingApplies(leastLateralDimMm) {
    if (leastLateralDimMm < 300) {
      return { applies: false, reason: `Least column dimension (${Math.round(leastLateralDimMm)}mm) is below the 300mm minimum IS 13920:2016 Cl 7.1 requires for standard ductile column detailing — this column needs specialist detailing, not the standard formulas.` };
    }
    return { applies: true, reason: null };
  }

  /** Hook requirement in the confinement zone — 135° ONLY, never 90°
   *  (IS 13920 Cl 7.6.2): a 90° hook can straighten once cover concrete
   *  spalls in an earthquake, defeating the entire point of confinement.
   *  10x bar dia extension into the confined core. */
  function confinementHookAngle() { return 135; }
  function confinementHookExtensionFactor() { return 10; } // x tie diameter

  global.App = global.App || {};
  global.App.TieRules = {
    ordinaryTieDiameter, ordinaryTieSpacing,
    confinementLength, confinementTieSpacing, seismicDetailingApplies,
    confinementHookAngle, confinementHookExtensionFactor,
  };
})(window);