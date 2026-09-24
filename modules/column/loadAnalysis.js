/**
 * LoadAnalysis — Load Analysis Phase E: connect to the existing BBS
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. This is deliberately the smallest module in the
 * whole build: Phases A–D already produce every number; this phase's only
 * job is plugging them into the two places the app already displays
 * check results and generates a schedule — calc.js's `{level, message}`
 * check list (Cl. worstCheckLevel/runSafetyChecks pattern) and
 * `bbsSchedule()` — rather than inventing a parallel display path.
 *
 * IMPORTANT SCOPE NOTE: this module CHECKS and REPORTS against the
 * column's current bars/ties; it does not silently rewrite them. If
 * reinforcement is inadequate, `suggestedRevision()` surfaces
 * Interaction.requiredSteelScaleFactor()'s number as data for a person (or
 * a future "apply suggested increase" UI action) to act on — the engineer
 * accepting a change and it showing up in the BBS is just column.bars
 * being edited normally; bbsSchedule() already reads live off that data,
 * so there's nothing extra to wire for that part.
 */
(function (global) {
  'use strict';

  /** Load-Analysis-derived checks, in the exact {level, message} shape
   *  Calc.runSafetyChecks() already uses — meant to be concatenated with
   *  that list, not replace it. `level` is 'ok' | 'warning' | 'danger'. */
  function loadAnalysisChecks(column) {
    const checks = [];
    const hasLoads = column.loads && column.loads.cases && column.loads.cases.some((c) => c.P || c.Mx || c.My || c.Vx || c.Vy || c.T);
    if (!hasLoads) {
      checks.push({ level: 'warning', message: 'No load cases entered yet — reinforcement/shear/confinement adequacy below reflects the assumption of zero applied load, not a real check.' });
      return checks;
    }

    const Interaction = global.App.Interaction;
    const CDS = global.App.ColumnDesignShear;

    const adequacy = Interaction.reinforcementAdequacy(column);
    if (adequacy.adequate) {
      checks.push({ level: 'ok', message: `Reinforcement adequate for all load combinations (governing: ${adequacy.governing.label}, utilization ${(adequacy.governing.utilizationRatio * 100).toFixed(0)}%).` });
    } else {
      checks.push({ level: 'danger', message: `Reinforcement NOT adequate under ${adequacy.governing.label} — biaxial interaction utilization ${(adequacy.governing.utilizationRatio * 100).toFixed(0)}% (limit 100%).` });
    }

    const shearTie = CDS.shearTieSummary(column);
    const g = shearTie.governing;
    [['x', g.x], ['y', g.y]].forEach(([axisLabel, s]) => {
      if (s.needsShearSteel) {
        checks.push({
          level: s.adequate ? 'warning' : 'danger',
          message: s.adequate
            ? `${axisLabel}-axis shear needs stirrups tighter than the current spacing under the governing combination (required ≈${Math.round(s.requiredSpacing)}mm) — confirm ties satisfy this, not just the longitudinal-steel spacing rule.`
            : `${axisLabel}-axis shear demand requires stirrup spacing under ${Math.round(s.requiredSpacing)}mm — impractically tight; increase section size, concrete grade, or tie diameter rather than tightening spacing further.`,
        });
      }
    });

    if (!shearTie.ties.adequate) {
      const parts = shearTie.ties.perConfig.filter((c) => !c.adequate).map((c) => {
        const bits = [];
        if (!c.diameterAdequate) bits.push(`diameter ${c.providedDia}mm < required ${shearTie.ties.minTieDia}mm`);
        if (!c.spacingAdequate) bits.push(`spacing ${c.providedSpacing}mm > allowed ${shearTie.ties.maxSpacing}mm`);
        return `config ${c.configIndex + 1}: ${bits.join(', ')}`;
      });
      checks.push({ level: 'danger', message: `Tie detailing fails Cl. 26.5.3.2 — ${parts.join('; ')}.` });
    }

    if (shearTie.confinement) {
      if (!shearTie.confinement.adequate) {
        checks.push({
          level: 'danger',
          message: `IS 13920 special confinement inadequate within the ${Math.round(shearTie.confinement.h)}mm confining region: provided tie area ${shearTie.confinement.AshProvided.toFixed(0)}mm² < required ${shearTie.confinement.AshRequired.toFixed(0)}mm² at ${shearTie.confinement.shMax}mm spacing — tighten end-zone tie spacing or use a larger tie diameter within the confining length.`,
        });
      } else {
        checks.push({ level: 'ok', message: `IS 13920 special confinement adequate within the confining region.` });
      }
    }

    return checks;
  }

  /** Merges Load Analysis checks with calc.js's own existing checks into
   *  one list + one worst-level status, using calc.js's own
   *  worstCheckLevel() so the combined status uses the identical rule. */
  function combinedChecks(column) {
    const Calc = global.App.Calc;
    const existing = Calc.runSafetyChecks(column);
    const loadChecks = loadAnalysisChecks(column);
    const all = existing.concat(loadChecks);
    return { checks: all, status: Calc.worstCheckLevel(all) };
  }

  /** If reinforcement is inadequate, surface Interaction's steel-scale
   *  suggestion as plain data — see module header for why this doesn't
   *  auto-apply anything. */
  function suggestedRevision(column) {
    const Interaction = global.App.Interaction;
    const adequacy = Interaction.reinforcementAdequacy(column);
    if (adequacy.adequate) return null;
    const req = Interaction.requiredSteelScaleFactor(column);
    if (!req.feasible) {
      return { kind: 'resize-section', message: req.message };
    }
    return {
      kind: 'increase-steel',
      scaleFactor: req.scaleFactor,
      message: `Increasing longitudinal bar area by ~${((req.scaleFactor - 1) * 100).toFixed(0)}% (e.g. scale each bar diameter by ×${Math.sqrt(req.scaleFactor).toFixed(2)}) would bring the governing utilization ratio to ~1.0.`,
    };
  }

  /** The existing bbsSchedule(), annotated with the Load Analysis result —
   *  additive only; every field bbsSchedule() already returns is passed
   *  through unchanged. */
  function bbsWithLoadAnalysis(column) {
    const Calc = global.App.Calc;
    const base = Calc.bbsSchedule(column);
    const combined = combinedChecks(column);
    const CDS = global.App.ColumnDesignShear;
    const shearTie = CDS.shearTieSummary(column);

    return {
      ...base,
      loadAnalysis: {
        status: combined.status,
        checks: combined.checks,
        confinement: shearTie.confinement, // null if not a seismic design code
        suggestedRevision: suggestedRevision(column),
      },
    };
  }

  global.App = global.App || {};
  global.App.LoadAnalysis = {
    loadAnalysisChecks, combinedChecks, suggestedRevision, bbsWithLoadAnalysis,
  };
})(window);
