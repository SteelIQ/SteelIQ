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

  /** The column's own least lateral dimension, mm — for a circle, its
   *  diameter (a circle has no "least" direction, but every IS 456/13920
   *  clause that reads "least lateral dimension" is written for
   *  rectangular sections; using the diameter is the standard reading for
   *  a circular column). Shared by every tie-spacing/diameter rule below
   *  so they all agree on the same section size. */
  function leastLateralDimensionMm(column) {
    const outline = Geometry.buildOutline(column);
    if (outline.isCircle) return outline.circle.r * 2;
    const xs = outline.vertices.map((v) => v.x), ys = outline.vertices.map((v) => v.y);
    return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  }

  /** IS 456 Cl. 26.5.3.2(c): minimum tie diameter — not less than 1/4 of
   *  the largest longitudinal bar, and in no case less than 6mm. On a
   *  seismic (IS 13920) column, this tightens further once the largest
   *  bar exceeds 32mm: minimum tie diameter becomes 10mm outright (not
   *  just dia/4), a stricter seismic-specific floor the general IS 456
   *  formula alone doesn't capture. Either way this is an IS-family rule;
   *  a non-IS code gets the number back with applicable:false so a caller
   *  can show it as a reference rather than a violation. */
  function minTieDiameterMm(column) {
    const largestBar = column.bars.length ? Math.max(...column.bars.map((g) => g.diameter)) : 0;
    const isSeismic = DevLap.isIndianCode(column.designCode) && column.designCode.includes('13920');
    const generalMin = Math.max(largestBar / 4, 6);
    const seismicLargeBar = isSeismic && largestBar > 32;
    return {
      value: seismicLargeBar ? Math.max(generalMin, 10) : generalMin,
      source: seismicLargeBar
        ? 'IS 13920 — ≥10mm once the largest longitudinal bar exceeds 32mm (stricter than IS 456\'s bar÷4 formula at this size)'
        : 'IS 456 Cl. 26.5.3.2(c) — ≥ largest longitudinal bar dia ÷ 4, and ≥ 6mm',
      applicable: DevLap.isIndianCode(column.designCode),
    };
  }

  /** IS 456 Cl. 26.5.3.2(c): maximum tie pitch — the least of the
   *  section's own least lateral dimension, 16× the smallest
   *  longitudinal bar, and 300mm. Applies everywhere on an IS-family
   *  column, seismic or not — IS 13920's extra confining-zone/ordinary-
   *  zone limits below are additional restrictions on TOP of this one,
   *  not a replacement for it. */
  function maxTiePitchMm(column) {
    const smallestBar = column.bars.length ? Math.min(...column.bars.map((g) => g.diameter)) : 0;
    return {
      value: Math.min(leastLateralDimensionMm(column), 16 * smallestBar, 300),
      source: 'IS 456 Cl. 26.5.3.2(c) — least of: least lateral dimension, 16× smallest bar dia, 300mm',
      applicable: DevLap.isIndianCode(column.designCode),
    };
  }

  /** IS 13920 Cl. 7.4.6: within the special-confinement zone (the same
   *  zone DevLap.noLapZoneLength() already flags for lap restriction),
   *  hoop spacing must not exceed 1/4 of the minimum member dimension,
   *  nor 100mm. (A 75mm practical lower bound also exists in the code,
   *  but that's a constructability floor, not a safety ceiling — not
   *  flagged as a violation here, the same way this app doesn't flag
   *  "spacing too tight" anywhere else either.) */
  function maxConfiningSpacingMm(column) {
    return {
      value: Math.min(leastLateralDimensionMm(column) / 4, 100),
      source: 'IS 13920 Cl. 7.4.6 — special confining reinforcement spacing ≤ 1/4 of min member dimension, ≤ 100mm',
    };
  }

  /** IS 13920: hoop spacing OUTSIDE the special-confinement zone — at
   *  most half the column's least lateral dimension. */
  function maxOrdinaryHoopSpacingMm(column) {
    return {
      value: leastLateralDimensionMm(column) / 2,
      source: 'IS 13920 — hoop spacing outside the confining zone ≤ half the least lateral dimension',
    };
  }

  /**
   * Tie ZONES along the column's clear height, mm elevation from the
   * base (0) to the top (column.geometry.height). Derived entirely from
   * a config's existing spacingEnd/spacingMiddle/endZoneLength fields —
   * NO new schema needed, this is a computed VIEW over data the app
   * already stores, exactly like SectionProperties reads geometry rather
   * than duplicating it. Three zones bottom-to-top: a confinement zone
   * at each end (IS 13920's closer end-zone spacing, symmetric top and
   * bottom — the same "near every beam-column joint" assumption
   * DevLap.noLapZoneLength() already makes) and one normal-spacing zone
   * between them, omitted if the two end zones already meet or overlap
   * (a short column with no distinct middle).
   */
  function tieZones(column, tie) {
    const H = Math.max(0, column.geometry.height || 0);
    const spacingEnd = Math.max(25, tie.spacingEnd || 100);
    const spacingMiddle = Math.max(25, tie.spacingMiddle || 150);
    // Clamped so two end zones can never overlap past mid-height — same
    // clamp the old inline count formula already applied.
    const endZone = Math.min(tie.endZoneLength || 750, H / 2);
    const zones = [
      { id: 'BOTTOM-CONFINEMENT', start: 0, end: endZone, spacing: spacingEnd, role: 'CONFINEMENT', tieId: tie.id },
    ];
    const middleStart = endZone, middleEnd = Math.max(endZone, H - endZone);
    if (middleEnd > middleStart) {
      zones.push({ id: 'MIDDLE', start: middleStart, end: middleEnd, spacing: spacingMiddle, role: 'NORMAL', tieId: tie.id });
    }
    zones.push({ id: 'TOP-CONFINEMENT', start: middleEnd, end: H, spacing: spacingEnd, role: 'CONFINEMENT', tieId: tie.id });
    return zones;
  }

  /**
   * Individual tie INSTANCES: real elevations, not just a count — Phase 6
   * of the tie-detailing roadmap ("the system should know exactly where
   * every tie exists"). Walks bottom to top, stepping by whichever zone
   * the current elevation falls in, and always closes with one tie
   * exactly at the top (H) even if it doesn't land on a spacing multiple
   * — the real detailing practice a bare ceil()-based count used to
   * approximate with a "+1 for the closing tie" fudge factor. This
   * REPLACES that old formula (previously inline in tieWeight() below)
   * as the one place "how many ties, and where" is answered — tieWeight's
   * `tieCount` now just reads tieInstances(...).length, so the BBS "Nos"
   * column and this function can never silently disagree.
   */
  function tieInstances(column, tie) {
    const H = Math.max(0, column.geometry.height || 0);
    const zones = tieZones(column, tie);
    const instances = [];
    const EPS = 1e-6;
    let elevation = 0, guard = 0;
    while (elevation < H - EPS && guard < 20000) {
      const zone = zones.find((z) => elevation >= z.start - EPS && elevation < z.end - EPS) || zones[zones.length - 1];
      instances.push({ elevation: Math.round(elevation), zoneId: zone.id, tieId: tie.id });
      elevation += Math.max(1, zone.spacing);
      guard += 1;
    }
    const topZoneId = zones[zones.length - 1].id;
    instances.push({ elevation: Math.round(H), zoneId: topZoneId, tieId: tie.id });
    return instances;
  }

  /** Tie/stirrup weight, now leg-aware across MULTIPLE tie configurations
   *  (main perimeter hoop + any number of cross-ties restraining internal
   *  bars — IS 456 Cl. 26.5.3.2(c)). Returns one row per leg per config,
   *  the same "rows[] + totalKg" shape longitudinalSteelWeight() already
   *  uses, so BBS/Calc panels loop over it the same way.
   *
   *  A cross-tie leg's cutting length is a straight segment between its
   *  two anchor bars plus two hooks — genuinely different from a hoop's
   *  perimeter-minus-corner-bends, and is disclosed as a straight-leg
   *  simplification (no Z-offset modeled) in the row's own note.
   *
   *  A cross-tie whose anchor bar no longer exists (group deleted, or
   *  shrunk below the referenced index — e.g. after a bar-count edit)
   *  is skipped, not thrown on; it's reported back in `warnings` so the
   *  UI can surface it as an actual check rather than a silent gap. */
  function tieWeight(column) {
    const ColumnModel = global.App.ColumnModel;
    ColumnModel.normalizeTies(column);
    const cover = column.geometry.clearCover || 40;
    const outline = Geometry.buildOutline(column);
    const { bars } = Geometry.resolveBars(column);
    const seismic135 = DevLap.isIndianCode(column.designCode) && column.designCode.includes('13920');

    const rows = [];
    const warnings = [];
    let totalKg = 0;

    column.ties.forEach((tie, tieIndex) => {
      const tieDia = tie.diameter || 8;
      const hookAngleA = seismic135 ? 135 : (tie.hookA != null ? tie.hookA : (tie.hook || 90));
      const hookAngleB = seismic135 ? 135 : (tie.hookB != null ? tie.hookB : (tie.role === 'cross' ? (hookAngleA === 135 ? 90 : hookAngleA) : hookAngleA));
      const hookLenA = DevLap.hookLength(tieDia, hookAngleA);
      const hookLenB = DevLap.hookLength(tieDia, hookAngleB);
      const unitWt = unitWeightKgPerM(tieDia);

      // Real elevation-based count (see tieInstances() above) — every tie
      // now carries its own spacing/zone fields directly (no more shared
      // "configuration"), so each tie's count reflects ITS OWN pattern.
      const tieCount = Math.max(1, tieInstances(column, tie).length);

      if (tie.role === 'main') {
        const depth = Geometry.safeDepth(outline, cover + tieDia / 2);
        let ringLengthMm, cuttingLengthMm;
          if (outline.isCircle) {
            ringLengthMm = 2 * Math.PI * Math.max(0, outline.circle.r - depth);
            cuttingLengthMm = ringLengthMm + hookLenA + hookLenB;
          } else {
            ringLengthMm = Geometry.perimeter(Geometry.offsetPolygon(outline.vertices, depth));
            const corners = outline.vertices.length;
            cuttingLengthMm = ringLengthMm - corners * DevLap.bendDeduction(tieDia, 90) + hookLenA + hookLenB;
          }
          const weightPerTieKg = unitWt * (cuttingLengthMm / 1000);
        const totalTieKg = weightPerTieKg * tieCount;
        totalKg += totalTieKg;
        rows.push({
          tieIndex, tieId: tie.id, family: tie.family, ringLevel: tie.ringLevel, kind: 'main', diameter: tieDia, hookAngleA, hookAngleB,
          tieCount, ringLengthMm: Math.round(ringLengthMm), cuttingLengthMm: Math.round(cuttingLengthMm),
          unitWeightKgPerM: unitWt, weightPerTieKg, totalKg: totalTieKg,
          note: `Main hoop (${tie.family || 'perimeter-hoop'}) — cutting length = ring perimeter − bend deduction at each corner + ${hookAngleA}°/${hookAngleB}° hooks.`,
        });
      } else if (tie.role === 'cross') {
        const a = Geometry.resolveTieAnchor(bars, tie.anchorA);
        const b = Geometry.resolveTieAnchor(bars, tie.anchorB);
        if (!a || !b) {
          warnings.push(`Cross-tie (T${tieDia}, #${tieIndex + 1}) references a bar that no longer exists — skipped. Re-pick its two anchor bars.`);
          return;
        }
        const spanMm = Geometry.dist(a, b);
        const cuttingLengthMm = spanMm + hookLenA + hookLenB;
        const weightPerTieKg = unitWt * (cuttingLengthMm / 1000);
        const totalTieKg = weightPerTieKg * tieCount;
        totalKg += totalTieKg;
        rows.push({
          tieIndex, tieId: tie.id, family: tie.family, ringLevel: tie.ringLevel, kind: 'cross', diameter: tieDia, hookAngleA, hookAngleB,
          tieCount, ringLengthMm: null, cuttingLengthMm: Math.round(cuttingLengthMm),
          unitWeightKgPerM: unitWt, weightPerTieKg, totalKg: totalTieKg,
          note: `Cross-tie — straight leg between two restrained bars (${Math.round(spanMm)}mm span) + ${hookAngleA}°/${hookAngleB}° hooks. No Z-offset modeled.`,
        });
      }
    });

    // Compatibility summary for any caller still reading the old
    // single-tie shape — the FIRST main tie's numbers, so an old chart
    // still shows something sane rather than undefined, while everything
    // that's been updated reads `rows` for the full picture.
    const firstMain = rows.find((r) => r.kind === 'main') || rows[0] || {};
    return {
      rows, totalKg, warnings,
      tieDia: firstMain.diameter, tieCount: firstMain.tieCount, hookAngle: firstMain.hookAngleA,
      ringLengthMm: firstMain.ringLengthMm, cuttingLengthMm: firstMain.cuttingLengthMm,
      weightPerTieKg: firstMain.weightPerTieKg,
      note: rows.length > 1
        ? `${rows.length} individual tie(s) (main hoop + cross-ties) — see the full breakdown table.`
        : `Cutting length = ring perimeter − bend deduction at each corner + ${firstMain.hookAngleA || 90}°/${firstMain.hookAngleB || firstMain.hookAngleA || 90}° hooks.`,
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
    const restraint = Geometry.validateBarRestraint(column);
    if (restraint.unrestrained.length) {
      checks.push({
        level: 'warning',
        message: `${restraint.unrestrained.length} longitudinal bar(s) are not explicitly restrained by the current hoop/cross-tie layout. Add cross-ties or inner hoops for heavy cages.`,
      });
    } else if (restraint.rows.length) {
      checks.push({ level: 'ok', message: 'Every resolved longitudinal bar is restrained by at least one hoop or cross-tie in the current layout.' });
    }
    const hasMainLeg = column.ties.some((t) => t.role === 'main');
    if (!hasMainLeg) {
      checks.push({ level: 'danger', message: 'No main perimeter tie defined — every column needs one closed hoop restraining all corner bars, independent of any cross-ties.' });
    }

    // Tie diameter/spacing rules (IS 456 Cl. 26.5.3.2(c), IS 13920 Cl.
    // 7.4.6) — every tie now carries its own diameter/spacing directly
    // (no shared "configuration"), so this checks each tie on its own.
    const isSeismic = DevLap.isIndianCode(column.designCode) && column.designCode.includes('13920');
    const minDia = minTieDiameterMm(column);
    const maxPitch = maxTiePitchMm(column);
    const maxConfining = isSeismic ? maxConfiningSpacingMm(column) : null;
    const maxOrdinary = isSeismic ? maxOrdinaryHoopSpacingMm(column) : null;
    const mainTies = column.ties.filter((t) => t.role === 'main' && (t.ringLevel || 'outer') === 'outer');
    mainTies.forEach((tie, i) => {
      const label = mainTies.length > 1 ? `Main tie ${i + 1}` : 'Tie';
      if (minDia.applicable && tie.diameter < minDia.value) {
        checks.push({ level: 'danger', message: `${label} diameter (${tie.diameter}mm) is below the ${minDia.value.toFixed(1)}mm minimum for this section's largest bar — ${minDia.source}.` });
      }
      if (maxPitch.applicable && tie.spacingMiddle > maxPitch.value) {
        checks.push({ level: 'danger', message: `${label} middle-zone spacing (${tie.spacingMiddle}mm) exceeds the ${Math.round(maxPitch.value)}mm maximum pitch — ${maxPitch.source}.` });
      }
      if (maxConfining && tie.spacingEnd > maxConfining.value) {
        checks.push({ level: 'danger', message: `${label} end-zone spacing (${tie.spacingEnd}mm) exceeds the ${Math.round(maxConfining.value)}mm special-confinement maximum near beam-column joints — ${maxConfining.source}.` });
      }
      if (maxOrdinary && tie.spacingMiddle > maxOrdinary.value) {
        checks.push({ level: 'warning', message: `${label} middle-zone spacing (${tie.spacingMiddle}mm) exceeds the ${Math.round(maxOrdinary.value)}mm IS 13920 limit for hoop spacing outside the confining zone — ${maxOrdinary.source}.` });
      }
    });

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
      shape: r.kind === 'main'
        ? `${r.family || 'Hoop'}, ${r.hookAngleA}°/${r.hookAngleB}° hooks`
        : `${r.family || 'Cross-tie'}, ${r.hookAngleA}°/${r.hookAngleB}° hooks`,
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
    leastLateralDimensionMm, minTieDiameterMm, maxTiePitchMm, maxConfiningSpacingMm, maxOrdinaryHoopSpacingMm,
    longitudinalSteelWeight, tieWeight, tieZones, tieInstances, concreteVolumeM3,
    runSafetyChecks, worstCheckLevel, columnSummary, projectTotals,
    devLapReference, bbsSchedule,
  };
})(window);
