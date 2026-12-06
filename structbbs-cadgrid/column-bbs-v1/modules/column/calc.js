/**
 * Calc — Phase 6: Structural Calculation Engine
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. Reads the exact same bar positions the drawing
 * uses (via Geometry.resolveBars, which already merges Phase 5's manual
 * overrides) so a hand-dragged bar changes the numbers here too.
 *
 * Development length, lap length, hook length, and bend deduction now
 * come from models/devlap.js (Phase 7) — steel weights below use real
 * cutting lengths, not a clear-height placeholder.
 *
 * Code-standard rules below (minimum/maximum longitudinal steel % and
 * minimum clear spacing) are simplified, commonly-cited defaults per
 * code family — not a substitute for a full code check, and Eurocode's
 * real minimum depends on axial load, which this tool doesn't take as
 * input yet. Every place that matters says so in its output message.
 */
(function (global) {
  'use strict';

  const Geometry = global.App.Geometry;
  const DevLap = global.App.DevLap;

  // ---------------------------------------------------------------- rules

  const CODE_RULES = {
    'IS 456 : 2000': { minSteelPercent: 0.8, maxSteelPercent: 4, maxSteelPercentAtLap: 6, source: 'IS 456:2000 Cl. 26.5.3.1' },
    'IS 13920 : 2016': { minSteelPercent: 0.8, maxSteelPercent: 4, maxSteelPercentAtLap: 6, source: 'IS 13920:2016 (seismic detailing, same longitudinal limits as IS 456)' },
    'ACI 318': { minSteelPercent: 1.0, maxSteelPercent: 8, maxSteelPercentAtLap: 8, source: 'ACI 318 Cl. 10.6.1 (approx.)' },
    'Eurocode 2': { minSteelPercent: 0.2, maxSteelPercent: 4, maxSteelPercentAtLap: 8, source: 'EC2 Cl. 9.5.2 — indicative only; real minimum depends on axial load (0.10·NEd/fyd), not modeled here' },
    'BS 8110': { minSteelPercent: 0.4, maxSteelPercent: 6, maxSteelPercentAtLap: 10, source: 'BS 8110-1 Table 3.25 (approx.)' },
  };
  const DEFAULT_RULES = CODE_RULES['IS 456 : 2000'];

  function rulesFor(designCode) {
    return CODE_RULES[designCode] || DEFAULT_RULES;
  }

  // ------------------------------------------------------------- unit math

  /** Standard steel unit-weight formula: w = d²/162 kg per running metre
   *  (d in mm) — the figure universally used in Indian BBS practice,
   *  derived from 7850 kg/m³ density and a circular bar cross-section. */
  function unitWeightKgPerM(diaMm) {
    return (diaMm * diaMm) / 162;
  }

  function barAreaMm2(diaMm) {
    return (Math.PI / 4) * diaMm * diaMm;
  }

  // ------------------------------------------------------------ section calcs

  function grossAreaMm2(column) {
    return Geometry.grossAreaMm2(column);
  }

  function steelAreaMm2(column) {
    return column.bars.reduce((sum, g) => sum + barAreaMm2(g.diameter) * g.count, 0);
  }

  function steelPercent(column) {
    const gross = grossAreaMm2(column);
    return gross > 0 ? (steelAreaMm2(column) / gross) * 100 : 0;
  }

  // -------------------------------------------------------------- spacing

  /** Minimum clear spacing between longitudinal bars — simplified rule:
   *  the larger of the bigger bar's diameter or 25mm (commonly cited
   *  floor across IS 456 / ACI 318 for column longitudinal steel). */
  function minClearSpacingMm(diaA, diaB) {
    return Math.max(diaA, diaB, 25);
  }

  /** Per-group clear-spacing check using the bars actually drawn
   *  (Geometry.resolveBars — includes Phase 5 manual overrides). */
  function spacingChecks(column) {
    const { bars } = Geometry.resolveBars(column);
    const byGroup = {};
    bars.forEach((b) => { (byGroup[b.groupId] = byGroup[b.groupId] || []).push(b); });

    const rows = [];
    column.bars.forEach((group) => {
      const groupBars = (byGroup[group.id] || []).slice().sort((a, b) => a.indexInGroup - b.indexInGroup);
      for (let i = 0; i < groupBars.length - 1; i++) {
        const a = groupBars[i], b = groupBars[i + 1];
        if (a.spacingToNext == null) continue;
        const clear = Math.round(a.spacingToNext - (a.diameter + b.diameter) / 2);
        const required = minClearSpacingMm(a.diameter, b.diameter);
        rows.push({
          markNumber: group.__markNumber || null,
          groupId: group.id,
          diameter: group.diameter,
          barIndexA: i, barIndexB: i + 1,
          centerToCenter: a.spacingToNext,
          clearSpacing: clear,
          required,
          ok: clear >= required,
        });
      }
    });
    return rows;
  }

  // ----------------------------------------------------------- volumes/weights

  /** Longitudinal steel weight for ONE instance of the column.
   *  Cutting length is the 3D centerline: floor-to-floor shaft, a 1:6
   *  crank (two real bends) so the bar can lap beside the lift above,
   *  then one tension lap. A group set to a plain lap or a cut-off has
   *  no crank. Every bar in the group is measured from its own path,
   *  so a hand-moved bar's crank direction is the one that was stored. */
  function longitudinalSteelWeight(column) {
    const ColumnModel = global.App.ColumnModel;
    const RebarPath = global.App.RebarPath;
    ColumnModel.normalizeReinforcement(column);
    const model = RebarPath.ensure(column);
    const rows = column.bars.map((g) => {
      const lapMm = DevLap.lapLength(g.diameter, column.steelGrade, column.concreteGrade, 'tension');
      const pieces = model.pieces.filter((p) => p.kind === 'longitudinal' && p.groupId === g.id);
      const lengthMm = pieces.reduce((s, p) => s + p.lengthMm, 0) / (pieces.length || 1);
      const lengthM = lengthMm / 1000;
      const unitWt = unitWeightKgPerM(g.diameter);
      const weightPerBar = unitWt * lengthM;
      const totalWeight = pieces.length
        ? unitWt * (pieces.reduce((s, p) => s + p.lengthMm, 0) / 1000)
        : weightPerBar * g.count;
      const top = (g.ends && g.ends.top) || 'lap-crank';
      return {
        groupId: g.id, diameter: g.diameter, count: g.count, placement: g.placement,
        unitWeightKgPerM: unitWt, floorHeightM: (column.geometry.floorHeight || column.geometry.height || 0) / 1000,
        lapLengthMm: Math.round(lapMm), lengthM, endTop: top,
        weightPerBarKg: weightPerBar, totalKg: totalWeight,
      };
    });
    const totalKg = rows.reduce((s, r) => s + r.totalKg, 0);
    return {
      rows, totalKg,
      note: `Cutting length is the stored 3D centerline: floor-to-floor height, plus a 1:6 crank (two bends at the IS 2502 pin radius) and one tension lap into the lift above, unless the bar group is set to a straight lap or a cut-off. ${DevLap.disclosureFor(column.designCode)}`,
    };
  }

  /** Tie / stirrup weight from the stored 3D centerline.
   *  One row per leg. The count is the number of stations actually
   *  placed (end-zone spacing, then middle spacing) — the same list the
   *  3D view draws, not a ceil() estimate with an extra "closing" tie.
   *  Cutting length is the path: straight legs + bend arcs at the
   *  IS 2502 pin radius + hook tails. A cross-tie wraps each
   *  longitudinal bar (arc around the bar, tail into the core) instead
   *  of a straight line between centres plus a lump hook. */
  function tieWeight(column) {
    const ColumnModel = global.App.ColumnModel;
    const RebarPath = global.App.RebarPath;
    ColumnModel.normalizeReinforcement(column);
    const model = RebarPath.ensure(column);

    const rows = [];
    const warnings = model.warnings.slice();
    let totalKg = 0;

    column.ties.forEach((config, configIdx) => {
      const tieDia = config.diameter || 8;
      const hookAngle = config.hook || 135;
      const unitWt = unitWeightKgPerM(tieDia);
      (config.legs || []).forEach((leg) => {
        const pieces = model.pieces.filter((p) => p.legId === leg.id && p.configIndex === configIdx);
        if (!pieces.length) return;
        const p0 = pieces[0];
        const cuttingLengthMm = p0.lengthMm;
        const tieCount = pieces.length;
        const weightPerTieKg = unitWt * (cuttingLengthMm / 1000);
        const totalLegKg = weightPerTieKg * tieCount;
        totalKg += totalLegKg;
        const hookBits = (p0.hooks || []).map((h) => `${Math.round(h.arcMm)} mm arc + ${Math.round(h.tailMm)} mm tail`).join(', ');
        const radius = p0.bend ? Math.round(p0.bend.centerline) : null;
        rows.push({
          configIndex: configIdx, legId: leg.id, kind: leg.role === 'main' ? 'main' : 'cross',
          diameter: tieDia, hookAngle, tieCount,
          ringLengthMm: leg.role === 'main' ? Math.round(p0.straightMm + p0.arcMm - (p0.hooks || []).reduce((s, h) => s + h.arcMm + h.tailMm, 0)) : null,
          cuttingLengthMm: Math.round(cuttingLengthMm),
          straightMm: Math.round(p0.straightMm), arcMm: Math.round(p0.arcMm),
          unitWeightKgPerM: unitWt, weightPerTieKg, totalKg: totalLegKg,
          note: leg.role === 'main'
            ? `Main tie centerline ${Math.round(cuttingLengthMm)} mm (straights ${Math.round(p0.straightMm)} + arcs ${Math.round(p0.arcMm)}). Pin radius ${p0.bend.factor}φ, centerline bend r=${radius} mm. Hooks: ${hookBits}.`
            : `Cross-tie centerline ${Math.round(cuttingLengthMm)} mm. Each end wraps its bar at r=${radius} mm and turns ${hookAngle}° into the core (${hookBits}). Straight leg is between the tangent points, not centre-to-centre plus a lump hook.`,
        });
      });
    });

    const firstMain = rows.find((r) => r.kind === 'main') || rows[0] || {};
    return {
      rows, totalKg, warnings,
      tieDia: firstMain.diameter, tieCount: firstMain.tieCount, hookAngle: firstMain.hookAngle,
      ringLengthMm: firstMain.ringLengthMm, cuttingLengthMm: firstMain.cuttingLengthMm,
      weightPerTieKg: firstMain.weightPerTieKg,
      note: rows.length
        ? `Cutting length is the stored 3D path (IS 2502 bend arcs + hook tails), placed at every real tie station.`
        : 'No tie path could be built.',
    };
  }

  function concreteVolumeM3(column) {
    const heightM = (column.geometry.height || 0) / 1000;
    return (grossAreaMm2(column) / 1e6) * heightM; // mm² -> m², × m height
  }

  // ------------------------------------------------------------ safety checks

  /** Returns [{ level: 'danger'|'warning'|'ok', message }]. Level drives
   *  color in the UI; 'ok' entries are included so the panel can show a
   *  clean bill of health, not just problems. */
  function runSafetyChecks(column) {
    const checks = [];
    const rules = rulesFor(column.designCode);
    const pct = steelPercent(column);

    if (pct < rules.minSteelPercent) {
      checks.push({ level: 'danger', message: `Steel % (${pct.toFixed(2)}%) is below the ${rules.minSteelPercent}% minimum for ${column.designCode} — ${rules.source}.` });
    } else {
      checks.push({ level: 'ok', message: `Steel % (${pct.toFixed(2)}%) meets the ${rules.minSteelPercent}% minimum for ${column.designCode}.` });
    }

    if (pct > rules.maxSteelPercent) {
      checks.push({ level: 'warning', message: `Steel % (${pct.toFixed(2)}%) exceeds the ${rules.maxSteelPercent}% general maximum for ${column.designCode} (up to ${rules.maxSteelPercentAtLap}% may be allowed at lap zones only) — ${rules.source}.` });
    }

    const spacing = spacingChecks(column);
    const failedSpacing = spacing.filter((s) => !s.ok);
    if (failedSpacing.length) {
      checks.push({ level: 'danger', message: `${failedSpacing.length} bar gap(s) have clear spacing below the required minimum (see Spacing table).` });
    } else if (spacing.length) {
      checks.push({ level: 'ok', message: 'All checked bar gaps meet minimum clear spacing.' });
    }

    const cover = column.geometry.clearCover || 0;
    const minCover = 25; // simplified floor; exposure-condition-specific values are a Phase 7+ refinement
    if (cover < minCover) {
      checks.push({ level: 'danger', message: `Clear cover (${cover}mm) is below a conservative ${minCover}mm floor — verify against exposure condition.` });
    }

    const clampedGroups = column.bars.filter((g) => Geometry.groupDepthInfo(column, g).wasClamped);
    if (clampedGroups.length) {
      checks.push({ level: 'danger', message: `Cover + tie + bar radius for ${clampedGroups.map((g) => `T${g.diameter}`).join(', ')} leaves too little core to place bars correctly — positions were pulled inward to avoid crossing the centerline. Reduce cover/tie diameter or increase the section size.` });
    }

    const totalBars = column.bars.reduce((s, g) => s + g.count, 0);
    const gross = grossAreaMm2(column);
    const barDensity = totalBars / (gross / 1e6); // bars per m² of section — a rough congestion proxy
    if (barDensity > 120) {
      checks.push({ level: 'warning', message: `${totalBars} longitudinal bars in this section (${barDensity.toFixed(0)}/m²) — check for congestion at splices and beam-column joints.` });
    }

    if (totalBars < 4) {
      checks.push({ level: 'danger', message: `Only ${totalBars} longitudinal bar(s) — a column needs at least 4 for basic stability.` });
    }

    const noLapZone = DevLap.noLapZoneLength(column);
    if (noLapZone != null) {
      checks.push({ level: 'ok', message: `IS 13920 seismic detailing: keep lap splices outside the ${Math.round(noLapZone)}mm confining zone at each beam-column joint face.` });
    }

    global.App.ColumnModel.normalizeTies(column);
    const ties = tieWeight(column);
    if (ties.warnings.length) {
      ties.warnings.forEach((w) => checks.push({ level: 'warning', message: w }));
    }
    const hasMainLeg = column.ties.some((cfg) => (cfg.legs || []).some((l) => l.role === 'main'));
    if (!hasMainLeg) {
      checks.push({ level: 'danger', message: 'No main perimeter tie defined — every column needs one closed hoop restraining all corner bars, independent of any cross-ties.' });
    }

    return checks;
  }

  function worstCheckLevel(checks) {
    if (checks.some((c) => c.level === 'danger')) return 'danger';
    if (checks.some((c) => c.level === 'warning')) return 'warning';
    return 'ok';
  }

  // --------------------------------------------------------- column summary

  /** Everything for ONE column type (not multiplied by quantity). */
  function columnSummary(column) {
    const gross = grossAreaMm2(column);
    const steelArea = steelAreaMm2(column);
    const pct = gross > 0 ? (steelArea / gross) * 100 : 0;
    const longSteel = longitudinalSteelWeight(column);
    const ties = tieWeight(column);
    const concreteVol = concreteVolumeM3(column);
    const checks = runSafetyChecks(column);

    return {
      grossAreaMm2: gross,
      steelAreaMm2: steelArea,
      steelPercent: pct,
      rules: rulesFor(column.designCode),
      spacing: spacingChecks(column),
      longitudinalSteel: longSteel,
      ties,
      concreteVolumeM3: concreteVol,
      totalSteelWeightKg: longSteel.totalKg + ties.totalKg,
      checks,
      status: worstCheckLevel(checks),
    };
  }

  // --------------------------------------------------------- project totals

  function projectTotals(columns, project) {
    let totalConcreteM3 = 0;
    let totalSteelKg = 0;
    let totalLongSteelKg = 0;
    let totalTieSteelKg = 0;
    let totalColumnInstances = 0;
    let steelPercentSum = 0;

    columns.forEach((col) => {
      const s = columnSummary(col);
      const qty = Number(col.quantity) || 1;
      totalConcreteM3 += s.concreteVolumeM3 * qty;
      totalLongSteelKg += s.longitudinalSteel.totalKg * qty;
      totalTieSteelKg += s.ties.totalKg * qty;
      totalColumnInstances += qty;
      steelPercentSum += s.steelPercent;
    });
    totalSteelKg = totalLongSteelKg + totalTieSteelKg;

    const steelRate = (project && project.steelRatePerKg) || 0;
    const concreteRate = (project && project.concreteRatePerM3) || 0;
    const estimatedSteelCost = totalSteelKg * steelRate;
    const estimatedConcreteCost = totalConcreteM3 * concreteRate;

    return {
      totalColumnTypes: columns.length,
      totalColumnInstances,
      totalConcreteM3,
      totalLongSteelKg,
      totalTieSteelKg,
      totalSteelKg,
      averageSteelPercent: columns.length ? steelPercentSum / columns.length : 0,
      estimatedSteelCost,
      estimatedConcreteCost,
      estimatedTotalCost: estimatedSteelCost + estimatedConcreteCost,
    };
  }

  // ------------------------------------------------- development/lap reference

  /** One row per unique bar diameter present in the column (longitudinal
   *  + tie), showing Ld and lap length in both tension and compression —
   *  the reference table an engineer checks before detailing splices. */
  function devLapReference(column) {
    const ColumnModel = global.App.ColumnModel;
    ColumnModel.normalizeTies(column);
    const diameters = new Set(column.bars.map((g) => g.diameter));
    column.ties.forEach((config) => { if (config.diameter) diameters.add(config.diameter); });
    return Array.from(diameters).sort((a, b) => a - b).map((dia) => ({
      diameter: dia,
      ldTension: DevLap.developmentLength(dia, column.steelGrade, column.concreteGrade, 'tension'),
      ldCompression: DevLap.developmentLength(dia, column.steelGrade, column.concreteGrade, 'compression'),
      lapTension: DevLap.lapLength(dia, column.steelGrade, column.concreteGrade, 'tension'),
      lapCompression: DevLap.lapLength(dia, column.steelGrade, column.concreteGrade, 'compression'),
    }));
  }

  // ------------------------------------------------------------- BBS schedule

  /** The Bar Bending Schedule for ONE column type (not multiplied by
   *  quantity — the caller multiplies by column.quantity for a project
   *  total, same convention as everything else in this module). One row
   *  per longitudinal bar mark, plus one row for ties. */
  function bbsSchedule(column) {
    const longSteel = longitudinalSteelWeight(column);
    const ties = tieWeight(column);
    const noLapZone = DevLap.noLapZoneLength(column);

    const rows = longSteel.rows.map((r, i) => ({
      mark: i + 1,
      shape: r.endTop === 'lap-crank' ? 'Straight + 1:6 crank + lap' : (r.endTop === 'lap' ? 'Straight + lap' : 'Straight'),
      diameter: r.diameter,
      nos: r.count,
      cuttingLengthMm: Math.round(r.lengthM * 1000),
      unitWeightKgPerM: r.unitWeightKgPerM,
      weightPerBarKg: r.weightPerBarKg,
      totalKg: r.totalKg,
      detail: r.endTop === 'straight'
        ? `${Math.round(r.lengthM * 1000)} mm cut at floor level`
        : `${r.floorHeightM * 1000} mm floor height + ${r.lapLengthMm} mm lap${r.endTop === 'lap-crank' ? ' + 1:6 crank' : ''}`,
    }));

    rows.push(...ties.rows.map((r, i) => ({
      mark: longSteel.rows.length + 1 + i,
      shape: r.kind === 'main' ? `Tie, ${r.hookAngle}° hooks` : `Cross-tie, ${r.hookAngle}° hooks`,
      diameter: r.diameter,
      nos: r.tieCount,
      cuttingLengthMm: r.cuttingLengthMm,
      unitWeightKgPerM: r.unitWeightKgPerM,
      weightPerBarKg: r.weightPerTieKg,
      totalKg: r.totalKg,
      detail: r.note,
    })));

    return {
      rows,
      totalWeightKg: rows.reduce((s, r) => s + r.totalKg, 0),
      reference: devLapReference(column),
      noLapZoneMm: noLapZone != null ? Math.round(noLapZone) : null,
      longSteelNote: longSteel.note,
      tieNote: ties.note,
      tieWarnings: ties.warnings,
    };
  }

  global.App = global.App || {};
  global.App.Calc = {
    CODE_RULES, rulesFor, unitWeightKgPerM, barAreaMm2,
    grossAreaMm2, steelAreaMm2, steelPercent, minClearSpacingMm, spacingChecks,
    longitudinalSteelWeight, tieWeight, concreteVolumeM3,
    runSafetyChecks, worstCheckLevel, columnSummary, projectTotals,
    devLapReference, bbsSchedule,
  };
})(window);
