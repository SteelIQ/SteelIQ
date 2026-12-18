/** Staircase geometry derivation. All persisted dimensions are millimetres. */
(function (global) {
  'use strict';

  const Types = global.App.StaircaseTypes;
  const Model = global.App.StaircaseModel;
  const mmToM = (x) => Number(x) / 1000;
  const safe = (x) => Number.isFinite(Number(x)) ? Number(x) : 0;

  function distribute(total, count) {
    const base = Math.floor(total / count);
    const extra = total % count;
    return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
  }

  function flightDefinitions(stair, risers, flightCount) {
    if (stair.type === 'bifurcated') {
      // One common lower flight rises to the branching landing. Two physical
      // upper branches then rise from that same level to the upper floor.
      // The branches are duplicated for quantity/BBS; the side view displays
      // one branch because the second is parallel in plan.
      const lower = Math.ceil(risers / 2);
      const upper = risers - lower;
      return [
        { index: 1, riserCount: lower, startRiser: 0, endRiser: lower, label: 'Lower common flight', role: 'common' },
        { index: 2, riserCount: upper, startRiser: lower, endRiser: risers, label: 'Upper branch A', role: 'branch-a' },
        { index: 3, riserCount: upper, startRiser: lower, endRiser: risers, label: 'Upper branch B', role: 'branch-b' },
      ];
    }

    const counts = distribute(risers, flightCount);
    let accumulated = 0;
    return counts.map((count, index) => {
      const start = accumulated;
      accumulated += count;
      return {
        index: index + 1, riserCount: count, startRiser: start, endRiser: accumulated,
        label: `Flight ${index + 1}`, role: 'flight',
      };
    });
  }

  function derive(stair) {
    const s = Model.normalize(stair);
    const g = s.geometry;
    const flightsN = Types.flightCount(s.type);
    const risers = Math.max(2, Math.round(safe(g.riserCount)));
    const riserHeight = safe(g.floorToFloorHeightMm) / risers;
    const cover = safe(s.reinforcement.coverMm);
    const width = safe(g.flightWidthMm);
    const curved = Types.isCurved(s.type);
    const radii = curved ? {
      inner: safe(g.innerRadiusMm), outer: safe(g.outerRadiusMm),
      walkline: (safe(g.innerRadiusMm) + safe(g.outerRadiusMm)) / 2,
      angleRad: safe(g.sweepAngleDeg) * Math.PI / 180,
    } : null;

    const definitions = flightDefinitions(s, risers, flightsN);
    const flights = definitions.map((definition) => {
      const flightRisers = definition.riserCount;
      const treads = Math.max(0, flightRisers - 1);
      const riseMm = flightRisers * riserHeight;
      const runMm = curved
        ? radii.walkline * radii.angleRad * (flightRisers / risers)
        : treads * safe(g.treadGoingMm);
      const slopeMm = Math.hypot(runMm, riseMm);
      const angleDeg = Math.atan2(riseMm, runMm);
      const localAngle = curved ? radii.angleRad * (flightRisers / risers) : null;
      return {
        ...definition,
        treadCount: treads,
        riseMm,
        runMm,
        slopeLengthMm: curved ? Math.hypot(radii.walkline * localAngle, riseMm) : slopeMm,
        angleDeg: angleDeg * 180 / Math.PI,
        localSweepDeg: curved ? localAngle * 180 / Math.PI : null,
        arcLengthMm: curved ? radii.walkline * localAngle : null,
        startElevationMm: definition.startRiser * riserHeight,
        endElevationMm: definition.endRiser * riserHeight,
      };
    });

    // A winder turn replaces the intermediate landing. The turning treads
    // are included in the overall developed flight quantity model, while the
    // individual tapered plan sectors are explicitly not modelled.
    const intermediateLandingCount = s.type === 'winder' || s.type === 'cantilever'
      ? 0
      : s.type === 'bifurcated' ? 1 : Math.max(0, flightsN - 1);
    const totalTreads = flights.reduce((sum, f) => sum + f.treadCount, 0);
    const totalRunMm = flights.reduce((sum, f) => sum + f.runMm, 0);
    const totalSlopeLengthMm = flights.reduce((sum, f) => sum + f.slopeLengthMm, 0);
    const cantileverSteps = s.type === 'cantilever';
    const waistAreaM2 = cantileverSteps ? 0 : flights.reduce((sum, f) => sum + mmToM(f.slopeLengthMm) * mmToM(width), 0);
    const waistVolumeM3 = cantileverSteps ? 0 : waistAreaM2 * mmToM(g.waistThicknessMm);
    const stepsVolumeM3 = cantileverSteps
      ? flights.reduce((sum, f) => sum + (mmToM(Number(g.cantileverProjectionMm) || width) * mmToM(g.treadGoingMm) * mmToM(g.waistThicknessMm) * f.treadCount), 0)
      : flights.reduce((sum, f) => sum + (mmToM(width) * 0.5 * mmToM(riserHeight) * mmToM(g.treadGoingMm) * f.treadCount), 0);
    const landingVolumeM3 = intermediateLandingCount * mmToM(width) * mmToM(g.landingLengthMm) * mmToM(g.landingThicknessMm);
    const concreteVolumeM3 = waistVolumeM3 + stepsVolumeM3 + landingVolumeM3;
    const clearWidthMm = Math.max(0, width - 2 * cover);

    return {
      type: s.type,
      typeLabel: Types.label(s.type),
      family: Types.get(s.type).family,
      flightCount: flightsN,
      totalRisers: risers,
      physicalRiserCount: flights.reduce((sum, f) => sum + f.riserCount, 0),
      totalTreads,
      winderStepCount: s.type === 'winder' ? Math.min(Math.max(0, Math.round(safe(g.winderStepCount))), totalTreads) : 0,
      riserHeightMm: riserHeight,
      treadGoingMm: safe(g.treadGoingMm),
      flightWidthMm: width,
      clearWidthMm,
      waistThicknessMm: safe(g.waistThicknessMm),
      flights,
      drawingFlights: s.type === 'bifurcated' ? flights.slice(0, 2) : flights,
      intermediateLandingCount,
      totalRunMm,
      totalSlopeLengthMm,
      slopeAngleDeg: flights.length ? flights.reduce((sum, f) => sum + f.angleDeg, 0) / flights.length : 0,
      walklineRadiusMm: radii ? radii.walkline : null,
      sweepAngleDeg: curved ? safe(g.sweepAngleDeg) : null,
      innerRadiusMm: radii ? radii.inner : null,
      outerRadiusMm: radii ? radii.outer : null,
      waistVolumeM3,
      stepsVolumeM3,
      landingVolumeM3,
      concreteVolumeM3,
      concreteVolumeTotalM3: concreteVolumeM3 * Math.max(1, safe(s.quantity)),
      grossPlanAreaM2: flights.reduce((sum, f) => sum + mmToM(f.runMm) * mmToM(width), 0) + intermediateLandingCount * mmToM(g.landingLengthMm) * mmToM(width),
      coverMm: cover,
      notes: curved
        ? 'Curved/spiral lengths use the specified walkline radius and sweep angle. The side drawing is a developed elevation, not a plan view.'
        : s.type === 'winder'
          ? 'Winder turns replace the intermediate landing in the volume take-off. Individual tapered plan sectors and narrow-end geometry are not modelled.'
          : s.type === 'bifurcated'
            ? 'One lower common flight and two upper branches are included in quantities. The side view shows one upper branch; the second branch is parallel in plan.'
            : s.type === 'cantilever'
              ? 'Cantilever-step concrete is estimated as individual tread blocks; no continuous waist slab is included.'
              : '',
    };
  }

  function formatDimension(mm) { return `${Math.round(mm).toLocaleString('en-IN')} mm`; }

  global.App = global.App || {};
  global.App.StaircaseGeometry = { derive, distribute, mmToM, formatDimension };
})(window);
