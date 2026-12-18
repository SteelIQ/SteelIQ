/** Preliminary one-metre strip load derivation for staircase flights. */
(function (global) {
  'use strict';

  const Geometry = global.App.StaircaseGeometry;
  const Model = global.App.StaircaseModel;
  const toM = Geometry.mmToM;

  function calculate(stair) {
    const s = Model.normalize(stair);
    const geo = Geometry.derive(s);
    const g = s.geometry, l = s.loads, m = s.materials, support = s.supports;
    const gamma = Number(m.concreteUnitWeightKNm3) || 25;
    const widthM = toM(g.flightWidthMm);
    const waistM = toM(g.waistThicknessMm);
    const riserM = toM(geo.riserHeightMm);
    const finish = Number(l.finishLoadKNm2) || 0;
    const extraDead = Number(l.additionalDeadLoadKNm2) || 0;
    const live = Number(l.liveLoadKNm2) || 0;
    const railingLine = Math.max(0, Number(l.railingLineLoadKNm) || 0) * Math.max(0, Number(l.railedEdges) || 0);
    const railingArea = widthM > 0 ? railingLine / widthM : 0;
    const flights = geo.flights.map((flight) => {
      const theta = flight.angleDeg * Math.PI / 180;
      const cantileverSteps = s.type === 'cantilever';
      const waistSelfWeight = cantileverSteps ? gamma * waistM : gamma * waistM / Math.max(0.0001, Math.cos(theta));
      const stepLoad = cantileverSteps ? 0 : gamma * riserM * 0.5;
      const dead = waistSelfWeight + stepLoad + finish + extraDead + railingArea;
      const totalService = dead + live;
      const factored = 1.5 * totalService;
      const spanM = s.type === 'cantilever' ? toM(g.cantileverProjectionMm) : toM(flight.runMm);
      let moment, shear, method;
      if (support.condition === 'cantilever' || s.type === 'cantilever') {
        moment = factored * spanM * spanM / 2;
        shear = factored * spanM;
        method = s.type === 'cantilever' ? 'Individual tread cantilever (uniform area load, fixed wall-root idealisation)' : 'Cantilever strip (uniform load, fixed-root idealisation)';
      } else {
        moment = factored * spanM * spanM / 8;
        shear = factored * spanM / 2;
        method = 'Simply-supported strip (uniform load)';
      }
      return {
        flight: flight.label || `Flight ${flight.index}`,
        flightIndex: flight.index,
        slopeAngleDeg: flight.angleDeg,
        spanM,
        waistSelfWeightKNm2: waistSelfWeight,
        stepLoadKNm2: stepLoad,
        finishLoadKNm2: finish,
        additionalDeadLoadKNm2: extraDead + railingArea,
        deadLoadKNm2: dead,
        liveLoadKNm2: live,
        serviceLoadKNm2: totalService,
        factoredLoadKNm2: factored,
        ultimateMomentKNmPerM: moment,
        ultimateShearKNPerM: shear,
        totalUltimateReactionKN: shear * (s.type === 'cantilever' ? toM(g.treadGoingMm) : widthM) * (s.type === 'cantilever' ? flight.treadCount : 1),
        method,
      };
    });
    const landingDeadKNm2 = gamma * toM(g.landingThicknessMm) + (Number(l.landingFinishLoadKNm2) || 0);
    return {
      flights,
      landing: {
        intermediateLandings: geo.intermediateLandingCount,
        selfWeightKNm2: gamma * toM(g.landingThicknessMm),
        finishLoadKNm2: Number(l.landingFinishLoadKNm2) || 0,
        liveLoadKNm2: Number(l.landingLiveLoadKNm2) || 0,
        serviceLoadKNm2: landingDeadKNm2 + (Number(l.landingLiveLoadKNm2) || 0),
      },
      method: s.type === 'cantilever' ? 'Individual tread cantilever screening using the cantilever projection and uniform area loading.' : support.condition === 'continuous' ? 'Continuous support selected; actions below are simply-supported estimates and are not a continuous analysis.' : 'One-way, one-metre-wide flight strip using horizontal projected span and uniform area loading.',
      warnings: [
        'Preliminary gravity-load strip analysis only. It is not a 3D frame analysis and does not calculate reactions in supporting beams, walls or landings.',
        ...(support.condition === 'continuous' ? ['Continuous-flight negative moments, redistribution and continuity effects are not implemented.'] : []),
        ...(s.type === 'cantilever' ? ['Cantilever-step type requires individual tread/root connection design; generic slab strip actions are indicative only.'] : []),
        ...(global.App.StaircaseTypes.isCurved(s.type) ? ['Curved stair global torsion, radial bending, support-ring actions and local shell effects are not analysed.'] : []),
      ],
    };
  }

  global.App = global.App || {};
  global.App.StaircaseLoads = { calculate };
})(window);
