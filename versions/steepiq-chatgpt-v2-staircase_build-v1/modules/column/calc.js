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
  const Standards = global.App.DesignStandards;

  // ---------------------------------------------------------------- rules

  function rulesFor(designCode) {
    return Standards.columnRulesFor(designCode);
  }

  // Backwards-compatible read-only map. The Design Standards registry is
  // the single source of truth; this export remains for older callers.
  const CODE_RULES = Object.freeze(Object.fromEntries(
    Standards.PROFILES.filter((profile) => profile.support !== 'not-implemented')
      .map((profile) => [profile.value, Standards.IS456_COLUMN_RULES])
  ));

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

  /** Minimum clear spacing under IS 456 Cl. 26.3.2(a): greater of
   *  the larger bar diameter and nominal maximum coarse aggregate + 5mm.
   *  A missing aggregate input returns null rather than silently applying
   *  the old generic 25mm floor. */
  function minClearSpacingMm(diaA, diaB, maxAggregateSizeMm) {
    return Standards.IS456_COLUMN_RULES.minClearSpacing(diaA, diaB, maxAggregateSizeMm);
  }

  /** Pairwise clear spacing from the actual bar coordinates. Checking all
   *  pairs catches close bars in different groups as well as manual drags.
   *  A plan-coordinate proximity check is conservative; detailed parallel-
   *  bar / layer checks remain a separate detailing validation. */
  function spacingChecks(column, project) {
    const resolved = Geometry.resolveBars(column);
    const bars = resolved.bars || [];
    const settings = project || (global.App.state && global.App.state.project) || {};
    const maxAggregateSizeMm = settings.maxAggregateSizeMm != null
      ? Number(settings.maxAggregateSizeMm) : 20;
    const rows = [];
    for (let i = 0; i < bars.length; i++) {
      for (let j = i + 1; j < bars.length; j++) {
        const a = bars[i], b = bars[j];
        const centerToCenter = Math.hypot(a.x - b.x, a.y - b.y);
        const clear = centerToCenter - (Number(a.diameter) + Number(b.diameter)) / 2;
        const required = minClearSpacingMm(a.diameter, b.diameter, maxAggregateSizeMm);
        rows.push({
          groupId: a.groupId, otherGroupId: b.groupId,
          markNumber: a.__markNumber || null,
          barIndexA: a.indexInGroup, barIndexB: b.indexInGroup,
          diameterA: a.diameter, diameterB: b.diameter,
          centerToCenter: Number(centerToCenter.toFixed(2)),
          clearSpacing: Number(clear.toFixed(2)), required,
          ok: required == null ? null : clear >= required,
        });
      }
    }
    return rows.sort((a, b) => a.clearSpacing - b.clearSpacing);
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
  function runSafetyChecks(column, project) {
    const checks = [];
    const rules = rulesFor(column.designCode);
    const pct = steelPercent(column);

    if (!rules.supported) {
      checks.push({ level: 'warning', message: `${column.designCode} is retained for compatibility, but SteelIQ has no validated calculation implementation for this standard. Do not use these results as a code-compliance check.` });
    } else {
      if (pct < rules.minSteelPercent) {
        checks.push({ level: 'danger', message: `Longitudinal steel ratio (${pct.toFixed(2)}%) is below ${rules.minSteelPercent}% — IS 456:2000 Cl. 26.5.3.1(a).` });
      } else if (pct > rules.maxSteelPercent) {
        checks.push({ level: 'danger', message: `Longitudinal steel ratio (${pct.toFixed(2)}%) exceeds the ${rules.maxSteelPercent}% absolute limit — IS 456:2000 Cl. 26.5.3.1(a).` });
      } else if (pct > rules.recommendedMaxSteelPercent) {
        checks.push({ level: 'warning', message: `Longitudinal steel ratio (${pct.toFixed(2)}%) is above the usual 4% detailing recommendation. Check congestion and lap zones; IS 456 permits up to 6% subject to detailing.` });
      } else {
        checks.push({ level: 'ok', message: `Longitudinal steel ratio (${pct.toFixed(2)}%) is within the IS 456:2000 Cl. 26.5.3.1(a) limits (0.8%–6%).` });
      }

      const totalBars = column.bars.reduce((sum, group) => sum + (Number(group.count) || 0), 0);
      const requiredBars = column.type === 'circular' ? rules.minLongitudinalBars.circular : rules.minLongitudinalBars.rectangular;
      if (totalBars < requiredBars) checks.push({ level: 'danger', message: `${column.type === 'circular' ? 'Circular' : 'Non-circular'} column has ${totalBars} longitudinal bars; IS 456 requires at least ${requiredBars} for this section category (Cl. 26.5.3.1).` });
      if (column.bars.some((group) => Number(group.diameter) < rules.minLongitudinalBarDiameterMm)) {
        checks.push({ level: 'danger', message: `At least one longitudinal bar is smaller than ${rules.minLongitudinalBarDiameterMm} mm; IS 456 Cl. 26.5.3.1 specifies a 12 mm minimum.` });
      }
    }

    const spacing = spacingChecks(column, project);
    const checkedSpacing = spacing.filter((row) => row.ok !== null);
    const failedSpacing = checkedSpacing.filter((row) => !row.ok);
    if (!rules.supported) {
      checks.push({ level: 'warning', message: 'Bar proximity is measured geometrically, but no code-specific spacing compliance is claimed for the selected standard.' });
    } else if (failedSpacing.length) {
      checks.push({ level: 'danger', message: `${failedSpacing.length} bar pair(s) have clear spacing below IS 456 Cl. 26.3.2(a) (larger bar diameter or aggregate size + 5 mm).` });
    } else if (checkedSpacing.length) {
      checks.push({ level: 'ok', message: 'All measured longitudinal bar pairs meet the IS 456 Cl. 26.3.2(a) screening limit using the project aggregate-size input.' });
    }

    const cover = Number(column.geometry.clearCover) || 0;
    const settings = project || (global.App.state && global.App.state.project) || {};
    const exposure = settings.exposureClass || 'moderate';
    const minCover = Standards.requiredColumnCoverMm(column, exposure);
    if (rules.supported && cover < minCover) {
      checks.push({ level: 'danger', message: `Clear cover (${cover} mm) is below the current project screening requirement (${minCover} mm) for ${exposure} exposure. Verify IS 456 Cl. 26.4 / Table 16, column cover provisions and fire requirements.` });
    } else if (rules.supported) {
      checks.push({ level: 'ok', message: `Clear cover (${cover} mm) meets the current ${exposure} exposure screening value (${minCover} mm); fire and project-specific durability checks remain separate.` });
    }

    const clampedGroups = column.bars.filter((g) => Geometry.groupDepthInfo(column, g).wasClamped);
    if (clampedGroups.length) {
      checks.push({ level: 'danger', message: `Cover + tie + bar radius for ${clampedGroups.map((g) => `T${g.diameter}`).join(', ')} leaves too little core to place bars correctly — positions were pulled inward to avoid crossing the centerline. Reduce cover/tie diameter or increase the section size.` });
    }

    const totalBars = column.bars.reduce((sum, group) => sum + (Number(group.count) || 0), 0);
    const gross = grossAreaMm2(column);
    const barDensity = totalBars / (gross / 1e6); // bars per m² of section — a rough congestion proxy
    if (barDensity > 120) {
      checks.push({ level: 'warning', message: `${totalBars} longitudinal bars in this section (${barDensity.toFixed(0)}/m²) — check for congestion at splices and beam-column joints.` });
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
  function columnSummary(column, project) {
    const effectiveProject = project || (global.App.state && global.App.state.project) || null;
    const gross = grossAreaMm2(column);
    const steelArea = steelAreaMm2(column);
    const pct = gross > 0 ? (steelArea / gross) * 100 : 0;
    const longSteel = longitudinalSteelWeight(column);
    const ties = tieWeight(column);
    const concreteVol = concreteVolumeM3(column);
    const checks = runSafetyChecks(column, effectiveProject);

    return {
      grossAreaMm2: gross,
      steelAreaMm2: steelArea,
      steelPercent: pct,
      rules: rulesFor(column.designCode),
      spacing: spacingChecks(column, effectiveProject),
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
    const steelByGrade = {};
    const concreteByGrade = {};

    columns.forEach((col) => {
      const s = columnSummary(col, project);
      const qty = Number(col.quantity) || 1;
      totalConcreteM3 += s.concreteVolumeM3 * qty;
      totalLongSteelKg += s.longitudinalSteel.totalKg * qty;
      totalTieSteelKg += s.ties.totalKg * qty;
      totalColumnInstances += qty;
      steelPercentSum += s.steelPercent;
      const steelGrade = String(col.steelGrade || 'Fe500').toUpperCase();
      const concreteGrade = String(col.concreteGrade || 'M25').toUpperCase();
      steelByGrade[steelGrade] = (steelByGrade[steelGrade] || 0) + (s.totalSteelWeightKg * qty);
      concreteByGrade[concreteGrade] = (concreteByGrade[concreteGrade] || 0) + (s.concreteVolumeM3 * qty);
    });
    totalSteelKg = totalLongSteelKg + totalTieSteelKg;

    return {
      totalColumnTypes: columns.length,
      totalColumnInstances,
      totalConcreteM3,
      totalLongSteelKg,
      totalTieSteelKg,
      totalSteelKg,
      steelByGrade,
      concreteByGrade,
      averageSteelPercent: columns.length ? steelPercentSum / columns.length : 0,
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
