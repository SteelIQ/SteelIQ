/** Reinforcement layout and cutting-length schedule for staircase flights. */
(function (global) {
  'use strict';

  const Geometry = global.App.StaircaseGeometry;
  const Model = global.App.StaircaseModel;
  const area = (d) => Math.PI * Number(d) * Number(d) / 4;
  const unitWeight = (d) => Number(d) * Number(d) / 162;
  const ceilBars = (length, spacing) => Math.max(1, Math.floor(Math.max(0, length) / Math.max(1, spacing)) + 1);

  function schedule(stair) {
    const s = Model.normalize(stair);
    const g = Geometry.derive(s);
    const r = s.reinforcement, geo = s.geometry, sup = s.supports;
    const qty = Math.max(1, Number(s.quantity) || 1);
    const cover = Math.max(0, Number(r.coverMm) || 0);
    const clearWidth = Math.max(0, Number(geo.flightWidthMm) - 2 * cover);
    const rows = [];
    let mark = 1;
    const push = (item) => {
      const d = Number(item.diameterMm) || 0;
      const nos = Math.max(0, Math.round(item.nos || 0));
      const cut = Math.max(0, Number(item.cuttingLengthMm) || 0);
      const lengthM = cut / 1000;
      const uw = unitWeight(d);
      rows.push({
        mark: `ST-${String(mark++).padStart(2, '0')}`,
        item: item.item, flight: item.flight || '—', role: item.role,
        shape: item.shape || 'Straight', diameterMm: d,
        nos, totalNos: nos * qty,
        cuttingLengthMm: Math.round(cut), lengthM,
        unitWeightKgPerM: uw,
        weightPerBarKg: lengthM * uw,
        totalWeightKg: nos * lengthM * uw,
      });
    };

    g.flights.forEach((flight) => {
      const curved = g.family === 'curved';
      const barSpacing = Math.max(1, Number(r.mainSpacingMm) || 150);
      const mainCount = curved
        ? ceilBars(Math.max(0, Number(geo.outerRadiusMm) - Number(geo.innerRadiusMm) - 2 * cover), barSpacing)
        : ceilBars(clearWidth, barSpacing);
      if (s.type === 'cantilever') {
        const projection = Number(geo.cantileverProjectionMm) || Number(geo.flightWidthMm) || 0;
        const barsAcrossTread = ceilBars(Math.max(0, Number(geo.treadGoingMm) - 2 * cover), barSpacing);
        const stepCount = flight.treadCount;
        push({ item: `Cantilever step root bars (${stepCount} steps)`, flight: flight.label || `Flight ${flight.index}`, role: 'cantilever-main', diameterMm: r.mainDiameterMm, nos: barsAcrossTread * stepCount, cuttingLengthMm: projection + Number(sup.anchorageStartMm || 0) + Number(r.mainEndHookMm || 0), shape: 'L-bar / wall anchorage' });
        const distCountPerStep = ceilBars(Math.max(0, projection - 2 * cover), Number(r.distributionSpacingMm) || 200);
        push({ item: `Cantilever step distribution bars (${stepCount} steps)`, flight: flight.label || `Flight ${flight.index}`, role: 'cantilever-distribution', diameterMm: r.distributionDiameterMm, nos: distCountPerStep * stepCount, cuttingLengthMm: Math.max(0, Number(geo.treadGoingMm) - 2 * cover), shape: 'Straight transverse bar' });
        return;
      }
      if (curved) {
        const inner = Number(geo.innerRadiusMm) + cover;
        const radialClear = Math.max(0, Number(geo.outerRadiusMm) - Number(geo.innerRadiusMm) - 2 * cover);
        const count = ceilBars(radialClear, barSpacing);
        for (let i = 0; i < count; i += 1) {
          const radius = inner + Math.min(radialClear, i * barSpacing);
          const arc = radius * (Number(geo.sweepAngleDeg) * Math.PI / 180) * (flight.riserCount / g.totalRisers);
          const cut = Math.hypot(arc, flight.riseMm) + Number(sup.anchorageStartMm || 0) + Number(sup.anchorageEndMm || 0) + Number(r.mainEndHookMm || 0) + Number(r.lapLengthMm || 0);
          push({ item: `${flight.label || `Flight ${flight.index}`} main bar · R${Math.round(radius)}`, flight: flight.label || `Flight ${flight.index}`, role: 'main', diameterMm: r.mainDiameterMm, nos: 1, cuttingLengthMm: cut, shape: 'Helical / curved bar' });
        }
      } else {
        const cut = flight.slopeLengthMm + Number(sup.anchorageStartMm || 0) + Number(sup.anchorageEndMm || 0) + Number(r.mainEndHookMm || 0) + Number(r.lapLengthMm || 0);
        push({ item: `${flight.label || `Flight ${flight.index}`} main bars`, flight: flight.label || `Flight ${flight.index}`, role: 'main', diameterMm: r.mainDiameterMm, nos: mainCount, cuttingLengthMm: cut, shape: 'Straight inclined bar with anchorage' });
      }

      const distributionCount = ceilBars(flight.slopeLengthMm, Number(r.distributionSpacingMm) || 200);
      push({ item: `${flight.label || `Flight ${flight.index}`} distribution bars`, flight: flight.label || `Flight ${flight.index}`, role: 'distribution', diameterMm: r.distributionDiameterMm, nos: distributionCount, cuttingLengthMm: clearWidth + 2 * Number(r.distributionEndHookMm || 0), shape: 'Straight transverse bar' });

      if (r.topSupportEnabled) {
        const topCount = ceilBars(clearWidth, Number(r.topSupportSpacingMm) || 150);
        // Top support reinforcement is represented at both flight ends.
        push({ item: `${flight.label || `Flight ${flight.index}`} top support bars (both ends)`, flight: flight.label || `Flight ${flight.index}`, role: 'top-support', diameterMm: r.topSupportDiameterMm, nos: topCount * 2, cuttingLengthMm: Number(r.topSupportLengthMm || 0) + Number(sup.anchorageEndMm || 0), shape: 'Straight support / negative bar' });
      }
    });

    const landingCount = g.intermediateLandingCount;
    if (landingCount > 0) {
      const landingLength = Number(geo.landingLengthMm) || 0;
      const landingMainNos = ceilBars(clearWidth, Number(r.landingMainSpacingMm) || 150) * landingCount;
      push({ item: `Intermediate landing main bars (${landingCount} landing${landingCount > 1 ? 's' : ''})`, role: 'landing-main', diameterMm: r.landingMainDiameterMm, nos: landingMainNos, cuttingLengthMm: Math.max(0, landingLength - 2 * cover) + 2 * Number(sup.anchorageEndMm || 0), shape: 'Straight landing bar' });
      const landingDistNos = ceilBars(Math.max(0, landingLength - 2 * cover), Number(r.landingDistributionSpacingMm) || 200) * landingCount;
      push({ item: `Intermediate landing distribution bars (${landingCount} landing${landingCount > 1 ? 's' : ''})`, role: 'landing-distribution', diameterMm: r.landingDistributionDiameterMm, nos: landingDistNos, cuttingLengthMm: clearWidth, shape: 'Straight transverse bar' });
    }

    const totalWeightKg = rows.reduce((sum, row) => sum + row.totalWeightKg, 0);
    const totalLengthM = rows.reduce((sum, row) => sum + row.nos * row.lengthM, 0);
    return {
      rows, totalWeightKg, totalWeightTotalKg: totalWeightKg * qty,
      totalLengthM, totalBars: rows.reduce((sum, row) => sum + row.nos, 0),
      totalBarsWithQuantity: rows.reduce((sum, row) => sum + row.totalNos, 0),
      quantity: qty,
      note: 'Cutting lengths are model-derived estimates. Confirm actual bend shapes, anchorage into supports, curtailment, laps, couplers and fabrication deductions against approved detailing before fabrication.',
      assumptions: [
        'Straight flight main bars follow the waist soffit line with user-entered end anchorage.',
        'Distribution bars are counted along the developed flight length and cut to the clear flight width.',
        'Top support bars are estimated at both ends when enabled.',
        ...(g.family === 'curved' ? ['Curved main bars are estimated as helical centreline lengths at radial bar positions. Tapered bar shapes and radial development detailing remain to be detailed.'] : []),
        ...(s.type === 'winder' ? ['Winder bars are currently represented using developed-flight quantities; individual tapered winder bars are not separately scheduled.'] : []),
        ...(s.type === 'cantilever' ? ['Cantilever tread root and transverse bars are grouped by repeated step family; verify wall embedment, anchorage, local bending and each step connection separately.'] : []),
      ],
    };
  }

  global.App = global.App || {};
  global.App.StaircaseReinforcement = { schedule, unitWeightKgPerM: unitWeight, barAreaMm2: area };
})(window);
