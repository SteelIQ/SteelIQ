/**
 * Loads — Load Analysis Phase C: Load Cases & Combinations
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. This module does NOT do frame analysis — it has
 * no beams, no stiffness matrix, no tributary-area logic. It takes the
 * service-level actions (P, Mx, My, Vx, Vy, T) that an engineer already
 * has for THIS column, for each load case, from wherever their analysis
 * lives (ETABS/STAAD/hand calc), and combines them per the selected
 * design code's factored-combination rules. That's the same scope
 * boundary devlap.js draws around development length and calc.js draws
 * around section checks: this app designs/details a column given design
 * actions, it doesn't derive those actions from a whole-building model.
 *
 * Sign convention: Mx/My/Vx/Vy/T are signed, in the column's LOCAL axes
 * (same x/y meaning as SectionProperties/MemberConditions — bending
 * "about x" uses the x subscript). A case's moment can be negative
 * (reverses direction) — that's what lets +WL / −WL combinations produce
 * genuinely different results rather than just scaling one number.
 */
(function (global) {
  'use strict';

  const ACTION_KEYS = ['P', 'Mx', 'My', 'Vx', 'Vy', 'T'];

  const LOAD_CASE_TYPES = [
    { key: 'DL', label: 'Dead Load' },
    { key: 'LL', label: 'Live Load' },
    { key: 'WL', label: 'Wind Load' },
    { key: 'EL', label: 'Seismic (Earthquake) Load' },
  ];

  function zeroAction() { return { P: 0, Mx: 0, My: 0, Vx: 0, Vy: 0, T: 0 }; }

  function newLoadCase(type) {
    return { id: `lc_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`, type, label: (LOAD_CASE_TYPES.find((t) => t.key === type) || {}).label || type, ...zeroAction() };
  }

  /** Default loads block for a new column — one Dead and one Live case,
   *  both zeroed, ready for the engineer to fill in. */
  function defaultLoads() {
    return { cases: [newLoadCase('DL'), newLoadCase('LL')] };
  }

  // -------------------------------------------------- combination tables

  // Each combo: { label, factors: { CASE_TYPE: signedFactor, ... } }.
  // A case type not present in `factors` contributes 0 to that combo.
  // `source` / `note` follow the same disclosure pattern devlap.js and
  // calc.js already use for code-specific numbers.

  const IS456_COMBOS = {
    source: 'IS 456:2000 Cl. 18.2.3 / IS 875 Part 5, partial safety factors for limit state of collapse.',
    combos: [
      { label: '1.5(DL+LL)', factors: { DL: 1.5, LL: 1.5 } },
      { label: '1.2(DL+LL+WL)', factors: { DL: 1.2, LL: 1.2, WL: 1.2 } },
      { label: '1.2(DL+LL−WL)', factors: { DL: 1.2, LL: 1.2, WL: -1.2 } },
      { label: '1.5(DL+WL)', factors: { DL: 1.5, WL: 1.5 } },
      { label: '1.5(DL−WL)', factors: { DL: 1.5, WL: -1.5 } },
      { label: '0.9DL+1.5WL', factors: { DL: 0.9, WL: 1.5 } },
      { label: '0.9DL−1.5WL', factors: { DL: 0.9, WL: -1.5 } },
      { label: '1.2(DL+LL+EL)', factors: { DL: 1.2, LL: 1.2, EL: 1.2 } },
      { label: '1.2(DL+LL−EL)', factors: { DL: 1.2, LL: 1.2, EL: -1.2 } },
      { label: '1.5(DL+EL)', factors: { DL: 1.5, EL: 1.5 } },
      { label: '1.5(DL−EL)', factors: { DL: 1.5, EL: -1.5 } },
      { label: '0.9DL+1.5EL', factors: { DL: 0.9, EL: 1.5 } },
      { label: '0.9DL−1.5EL', factors: { DL: 0.9, EL: -1.5 } },
    ],
  };

  const ACI318_COMBOS = {
    source: 'ACI 318 / ASCE 7 basic LRFD combinations (approx. — ASCE 7\'s seismic combos additionally include a 0.2·SDS·D term this app does not model; verify against the project\'s actual SDS before final use).',
    combos: [
      { label: '1.4DL', factors: { DL: 1.4 } },
      { label: '1.2DL+1.6LL', factors: { DL: 1.2, LL: 1.6 } },
      { label: '1.2DL+1.0LL+1.0WL', factors: { DL: 1.2, LL: 1.0, WL: 1.0 } },
      { label: '1.2DL+1.0LL−1.0WL', factors: { DL: 1.2, LL: 1.0, WL: -1.0 } },
      { label: '0.9DL+1.0WL', factors: { DL: 0.9, WL: 1.0 } },
      { label: '0.9DL−1.0WL', factors: { DL: 0.9, WL: -1.0 } },
      { label: '1.2DL+1.0LL+1.0EL', factors: { DL: 1.2, LL: 1.0, EL: 1.0 } },
      { label: '1.2DL+1.0LL−1.0EL', factors: { DL: 1.2, LL: 1.0, EL: -1.0 } },
      { label: '0.9DL+1.0EL', factors: { DL: 0.9, EL: 1.0 } },
      { label: '0.9DL−1.0EL', factors: { DL: 0.9, EL: -1.0 } },
    ],
  };

  const EC2_COMBOS = {
    source: 'Eurocode EN 1990 Eq. 6.10, simplified single-equation form with γG=1.35, γQ=1.5 (the 6.10a/6.10b twin-equation refinement is not modeled — 6.10 alone is conservative and code-permitted as a simplification).',
    combos: [
      { label: '1.35DL+1.5LL', factors: { DL: 1.35, LL: 1.5 } },
      { label: '1.35DL+1.5LL+0.9WL', factors: { DL: 1.35, LL: 1.5, WL: 0.9 } },
      { label: '1.35DL+1.5LL−0.9WL', factors: { DL: 1.35, LL: 1.5, WL: -0.9 } },
      { label: '1.0DL+1.5WL', factors: { DL: 1.0, WL: 1.5 } },
      { label: '1.0DL−1.5WL', factors: { DL: 1.0, WL: -1.5 } },
      { label: '1.0DL+1.0EL', factors: { DL: 1.0, EL: 1.0 } },
      { label: '1.0DL−1.0EL', factors: { DL: 1.0, EL: -1.0 } },
    ],
  };

  const BS8110_COMBOS = {
    source: 'BS 8110-1 Table 2.1 partial load factors.',
    combos: [
      { label: '1.4DL+1.6LL', factors: { DL: 1.4, LL: 1.6 } },
      { label: '1.2DL+1.2LL+1.2WL', factors: { DL: 1.2, LL: 1.2, WL: 1.2 } },
      { label: '1.2DL+1.2LL−1.2WL', factors: { DL: 1.2, LL: 1.2, WL: -1.2 } },
      { label: '1.0DL+1.4WL', factors: { DL: 1.0, WL: 1.4 } },
      { label: '1.0DL−1.4WL', factors: { DL: 1.0, WL: -1.4 } },
      { label: '0.9DL+1.4WL', factors: { DL: 0.9, WL: 1.4 } },
      { label: '0.9DL−1.4WL', factors: { DL: 0.9, WL: -1.4 } },
    ],
  };

  const COMBO_TABLES = {
    'IS 456 : 2000': IS456_COMBOS,
    'IS 456 : 2000 + IS 13920 : 2016': IS456_COMBOS,
    'IS 13920 : 2016': IS456_COMBOS, // seismic detailing code; load factors are IS 456's — 13920 governs detailing, not load factors
    'ACI 318': ACI318_COMBOS,
    'Eurocode 2': EC2_COMBOS,
    'BS 8110': BS8110_COMBOS,
  };

  function combosFor(designCode) {
    return COMBO_TABLES[designCode] || IS456_COMBOS;
  }

  // ----------------------------------------------------------- combining

  /** Sum all load cases of the same type into one action set per type —
   *  lets an engineer enter e.g. two LL patterns (floor + roof) and have
   *  them combine correctly under a single "LL" factor. */
  function sumCasesByType(cases) {
    const sums = {};
    (cases || []).forEach((c) => {
      const s = sums[c.type] || (sums[c.type] = zeroAction());
      ACTION_KEYS.forEach((k) => { s[k] += Number(c[k]) || 0; });
    });
    return sums;
  }

  /** Apply one combo's factors to the type-summed actions, producing the
   *  factored design actions Pu, Mux, Muy, Vux, Vuy, Tu for that combo. */
  function applyCombination(sumsByType, combo) {
    const out = { label: combo.label, Pu: 0, Mux: 0, Muy: 0, Vux: 0, Vuy: 0, Tu: 0 };
    const keyMap = { P: 'Pu', Mx: 'Mux', My: 'Muy', Vx: 'Vux', Vy: 'Vuy', T: 'Tu' };
    Object.keys(combo.factors).forEach((caseType) => {
      const factor = combo.factors[caseType];
      const s = sumsByType[caseType];
      if (!s) return; // that case type wasn't entered for this column — contributes 0, not an error
      ACTION_KEYS.forEach((k) => { out[keyMap[k]] += factor * s[k]; });
    });
    return out;
  }

  /** Every factored combination for this column, per its own design code.
   *  Returns the full list — Phase D should check ALL of these against
   *  the interaction surface, not just one "governing" case, since
   *  different combos govern different failure modes (max axial vs. max
   *  moment vs. max shear rarely coincide in the same combo). */
  function allCombinations(column) {
    const table = combosFor(column.designCode);
    const Registry = global.App.DesignStandards;
    const profile = Registry ? Registry.profileFor(column.designCode) : null;
    const supported = !profile || profile.support !== 'not-implemented';
    const sums = sumCasesByType(column.loads && column.loads.cases);
    return {
      source: table.source,
      profile,
      supported,
      warning: supported ? null : `The ${column.designCode} combination set is retained for compatibility/reference only. SteelIQ has no validated design implementation for this profile; do not use these results as final design actions.`,
      results: table.combos.map((combo) => applyCombination(sums, combo)),
    };
  }

  /** Convenience shortlist — the combos extreme in each individual action.
   *  A quick "what's driving what" read; NOT a substitute for checking the
   *  full list against the interaction surface in Phase D, since a combo
   *  that isn't extreme in any single action can still be the one that
   *  governs a combined P-M-M check. */
  function criticalCombinations(allCombosResult) {
    const r = allCombosResult.results;
    if (!r.length) return null;
    const pick = (fn) => r.reduce((best, c) => (fn(c) > fn(best) ? c : best), r[0]);
    return {
      maxCompression: pick((c) => c.Pu),
      maxTensionOrMinCompression: r.reduce((worst, c) => (c.Pu < worst.Pu ? c : worst), r[0]),
      maxMux: pick((c) => Math.abs(c.Mux)),
      maxMuy: pick((c) => Math.abs(c.Muy)),
      maxBiaxialMoment: pick((c) => Math.hypot(c.Mux, c.Muy)),
      maxVux: pick((c) => Math.abs(c.Vux)),
      maxVuy: pick((c) => Math.abs(c.Vuy)),
      maxTu: pick((c) => Math.abs(c.Tu)),
    };
  }

  global.App = global.App || {};
  global.App.Loads = {
    ACTION_KEYS, LOAD_CASE_TYPES, zeroAction, newLoadCase, defaultLoads,
    combosFor, sumCasesByType, applyCombination, allCombinations, criticalCombinations,
  };
})(window);
