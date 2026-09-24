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

  /** Longitudinal steel weight for ONE instance of the column. Cutting
   *  length = floor-to-floor height + one tension lap length (Phase 7),
   *  since a column bar is normally cut long enough to lap into the
   *  next lift above — this supersedes Phase 6's clear-height-only
   *  placeholder now that lap length is actually computed. */
  function longitudinalSteelWeight(column) {
    const floorHeightM = (column.geometry.floorHeight || column.geometry.height || 0) / 1000;
    const rows = column.bars.map((g) => {
      const lapMm = DevLap.lapLength(g.diameter, column.steelGrade, column.concreteGrade, 'tension');
      const lengthM = floorHeightM + lapMm / 1000;
      const unitWt = unitWeightKgPerM(g.diameter);
      const weightPerBar = unitWt * lengthM;
      const totalWeight = weightPerBar * g.count;
      return {
        groupId: g.id, diameter: g.diameter, count: g.count, placement: g.placement,
        unitWeightKgPerM: unitWt, floorHeightM, lapLengthMm: Math.round(lapMm), lengthM,
        weightPerBarKg: weightPerBar, totalKg: totalWeight,
      };
    });
    const totalKg = rows.reduce((s, r) => s + r.totalKg, 0);
    return {
      rows, totalKg,
      note: `Cutting length = floor-to-floor height + one tension lap length per bar (assumes the bar laps into the lift above). ${DevLap.disclosureFor(column.designCode)}`,
    };
  }

  /** Tie/stirrup weight — one row per standalone tie in the flat
   *  `column.ties` array (main perimeter hoop + any number of cross-ties
   *  restraining internal bars — IS 456 Cl. 26.5.3.2(c)). Returns the
   *  same "rows[] + totalKg" shape longitudinalSteelWeight() already
   *  uses, so BBS/Calc panels loop over it the same way. Each tie now
   *  carries its OWN spacing schedule and real per-end hook data (angle +
   *  explicit-or-auto length via DevLap.effectiveHookLength) — no more
   *  config-level sharing.
   *
   *  A cross-tie's cutting length is the sum of its (possibly multi-
   *  point) path's straight segments plus its two real end hooks —
   *  genuinely different from a hoop's perimeter-minus-corner-bends, and
   *  is disclosed as a straight-leg simplification (no Z-offset modeled)
   *  in the row's own note. Interior path points (a >2-anchor custom
   *  wrap) get the same 90° bend deduction a hoop corner gets.
   *
   *  A cross-tie whose path no longer resolves (a referenced bar's group
   *  was deleted, or shrunk below the referenced index) is skipped, not
   *  thrown on; it's reported back in `warnings` so the UI can surface
   *  it as an actual check rather than a silent gap. */
  function tieWeight(column) {
    const ColumnModel = global.App.ColumnModel;
    ColumnModel.normalizeTies(column);
    const cover = column.geometry.clearCover || 40;
    const heightMm = column.geometry.height || 0;
    const outline = Geometry.buildOutline(column);
    const { bars } = Geometry.resolveBars(column);
    const seismic135 = DevLap.isIndianCode(column.designCode) && column.designCode.includes('13920');

    const rows = [];
    const warnings = [];
    let totalKg = 0;

    column.ties.forEach((tie, tieIdx) => {
      const tieDia = tie.diameter || 8;
      const endZone = tie.endZoneLength || 750;
      const spacingEnd = Math.max(25, tie.spacingEnd || 100);
      const spacingMiddle = Math.max(25, tie.spacingMiddle || 150);
      const unitWt = unitWeightKgPerM(tieDia);

      const middleZone = Math.max(0, heightMm - 2 * endZone);
      const endTies = Math.ceil((Math.min(endZone, heightMm / 2) / spacingEnd)) * 2;
      const middleTies = Math.ceil(middleZone / spacingMiddle);
      const tieCount = Math.max(1, endTies + middleTies + 1); // +1 for the closing tie

      if (tie.role === 'main') {
        const hook = (tie.hooks && tie.hooks[0]) || { angle: 90 };
        const hookAngle = seismic135 ? 135 : (hook.angle || 90);
        const hookLen = DevLap.effectiveHookLength({ angle: hookAngle, length: hook.length }, tieDia);
        const depth = Geometry.safeDepth(outline, cover + tieDia / 2);
        let ringLengthMm, cuttingLengthMm;
        if (outline.isCircle) {
          ringLengthMm = 2 * Math.PI * Math.max(0, outline.circle.r - depth);
          cuttingLengthMm = ringLengthMm + 2 * hookLen;
        } else {
          ringLengthMm = Geometry.perimeter(Geometry.offsetPolygon(outline.vertices, depth));
          const corners = outline.vertices.length;
          cuttingLengthMm = ringLengthMm - corners * DevLap.bendDeduction(tieDia, 90) + 2 * hookLen;
        }
        const weightPerTieKg = unitWt * (cuttingLengthMm / 1000);
        const totalTieKg = weightPerTieKg * tieCount;
        totalKg += totalTieKg;
        rows.push({
          tieIndex: tieIdx, tieId: tie.id, kind: 'main', diameter: tieDia, hookAngle,
          tieCount, ringLengthMm: Math.round(ringLengthMm), cuttingLengthMm: Math.round(cuttingLengthMm),
          unitWeightKgPerM: unitWt, weightPerTieKg, totalKg: totalTieKg,
          note: `Main perimeter hoop — cutting length = ring perimeter − bend deduction at each corner + two ${hookAngle}° hooks.`,
        });
      } else if (tie.role === 'cross') {
        const { points, allResolved } = Geometry.resolveTiePath(bars, tie.path);
        if (!allResolved || points.length < 2) {
          warnings.push(`Cross-tie #${tieIdx + 1} references a bar that no longer exists — skipped. Re-pick its path in the Properties panel.`);
          return;
        }
        let spanMm = 0;
        for (let i = 0; i < points.length - 1; i++) spanMm += Geometry.dist(points[i], points[i + 1]);

        let cuttingLengthMm, noteText, reportAngle;
        if (tie.closed && points.length >= 3) {
          // Loops back onto its own first bar — a closed leg, weight the
          // same way a main hoop is: full loop perimeter (including the
          // closing segment back to point 0) minus a bend deduction at
          // EVERY vertex (all of them are now real bends, not just the
          // interior ones), plus a single overlap hook.
          spanMm += Geometry.dist(points[points.length - 1], points[0]);
          const hook = (tie.hooks && tie.hooks[0]) || { angle: 135 };
          const angle = seismic135 ? 135 : (hook.angle || 135);
          const hookLen = DevLap.effectiveHookLength({ angle, length: hook.length }, tieDia);
          cuttingLengthMm = spanMm - points.length * DevLap.bendDeduction(tieDia, 90) + hookLen;
          noteText = `Cross-tie, closed loop — path through ${points.length} bar(s), closes back onto its own start + one ${angle}° hook. No Z-offset modeled.`;
          reportAngle = angle;
        } else {
          const interiorBends = Math.max(0, points.length - 2);
          const hookA = (tie.hooks || []).find((h) => h.end === 'A') || { angle: 135 };
          const hookB = (tie.hooks || []).find((h) => h.end === 'B') || { angle: 90 };
          const angleA = seismic135 ? 135 : (hookA.angle || 135);
          const angleB = seismic135 ? 135 : (hookB.angle || 90);
          const hookLenA = DevLap.effectiveHookLength({ angle: angleA, length: hookA.length }, tieDia);
          const hookLenB = DevLap.effectiveHookLength({ angle: angleB, length: hookB.length }, tieDia);
          cuttingLengthMm = spanMm - interiorBends * DevLap.bendDeduction(tieDia, 90) + hookLenA + hookLenB;
          noteText = `Cross-tie — path through ${points.length} bar(s) (${Math.round(spanMm)}mm total span) + ${angleA}°/${angleB}° end hooks. No Z-offset modeled.`;
          reportAngle = angleA;
        }
        const weightPerTieKg = unitWt * (cuttingLengthMm / 1000);
        const totalTieKg = weightPerTieKg * tieCount;
        totalKg += totalTieKg;
        rows.push({
          tieIndex: tieIdx, tieId: tie.id, kind: 'cross', diameter: tieDia, hookAngle: reportAngle,
          tieCount, ringLengthMm: null, cuttingLengthMm: Math.round(cuttingLengthMm),
          unitWeightKgPerM: unitWt, weightPerTieKg, totalKg: totalTieKg,
          note: noteText,
        });
      }
    });

    // Compatibility summary for any caller still reading the old single-
    // tie shape — the FIRST main tie's numbers, so an old chart still
    // shows something sane rather than undefined, while everything
    // that's been updated reads `rows` for the full picture.
    const firstMain = rows.find((r) => r.kind === 'main') || rows[0] || {};
    return {
      rows, totalKg, warnings,
      tieDia: firstMain.diameter, tieCount: firstMain.tieCount, hookAngle: firstMain.hookAngle,
      ringLengthMm: firstMain.ringLengthMm, cuttingLengthMm: firstMain.cuttingLengthMm,
      weightPerTieKg: firstMain.weightPerTieKg,
      note: rows.length > 1
        ? `${rows.length} tie(s) (main + cross-ties) — see the full breakdown table.`
        : `Cutting length = ring perimeter − bend deduction at each corner + two ${firstMain.hookAngle || 90}° hooks.`,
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
    const hasMainTie = column.ties.some((t) => t.role === 'main');
    if (!hasMainTie) {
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
    column.ties.forEach((tie) => { if (tie.diameter) diameters.add(tie.diameter); });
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
      shape: 'Straight (+ lap)',
      diameter: r.diameter,
      nos: r.count,
      cuttingLengthMm: Math.round(r.lengthM * 1000),
      unitWeightKgPerM: r.unitWeightKgPerM,
      weightPerBarKg: r.weightPerBarKg,
      totalKg: r.totalKg,
      detail: `${column.geometry.floorHeight || column.geometry.height}mm floor height + ${r.lapLengthMm}mm lap`,
    }));

    rows.push(...ties.rows.map((r, i) => ({
      mark: longSteel.rows.length + 1 + i,
      shape: r.kind === 'main' ? `Rect./Circ. tie, ${r.hookAngle}° hooks` : `Cross-tie, ${r.hookAngle}° hooks`,
      diameter: r.diameter,
      nos: r.tieCount,
      cuttingLengthMm: r.cuttingLengthMm,
      unitWeightKgPerM: r.unitWeightKgPerM,
      weightPerBarKg: r.weightPerTieKg,
      totalKg: r.totalKg,
      detail: r.kind === 'main' ? `ring ${r.ringLengthMm}mm − bends + hooks` : r.note,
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