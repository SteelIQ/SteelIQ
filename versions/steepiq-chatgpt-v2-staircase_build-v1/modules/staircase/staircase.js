/** Plain-data staircase model, defaults, migration and validation. */
(function (global) {
  'use strict';

  const Types = global.App.StaircaseTypes;
  let counter = 0;
  function nextId() { counter += 1; return `stair_${Date.now().toString(36)}_${counter}`; }
  function clone(value) {
    if (value === undefined) return undefined;
    if (value === null || typeof value !== 'object') return value;
    return JSON.parse(JSON.stringify(value));
  }
  function merge(base, patch) {
    const out = clone(base);
    Object.keys(patch || {}).forEach((key) => {
      const value = patch[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && out[key] && typeof out[key] === 'object' && !Array.isArray(out[key])) out[key] = merge(out[key], value);
      else out[key] = clone(value);
    });
    return out;
  }

  function defaults(overrides = {}) {
    const type = overrides.type || 'straight';
    return {
      id: nextId(),
      schemaVersion: 1,
      name: overrides.name || 'ST1',
      type,
      quantity: 1,
      story: 'Typical floor',
      designCode: global.App && global.App.state ? global.App.state.project.designCode : 'IS 456 : 2000',
      geometry: {
        floorToFloorHeightMm: 3000,
        riserCount: 18,
        treadGoingMm: 270,
        flightWidthMm: 1200,
        waistThicknessMm: 150,
        landingThicknessMm: 150,
        landingLengthMm: 1200,
        wellWidthMm: 600,
        innerRadiusMm: 150,
        outerRadiusMm: 1350,
        sweepAngleDeg: 270,
        winderStepCount: 3,
        cantileverProjectionMm: 1100,
      },
      materials: { concreteGrade: 'M25', steelGrade: 'Fe500D', concreteUnitWeightKNm3: 25 },
      supports: {
        condition: type === 'cantilever' ? 'cantilever' : 'simply-supported',
        startSupport: 'beam / wall',
        endSupport: 'beam / landing',
        landingSupport: 'supported on beams / walls',
        anchorageStartMm: 300,
        anchorageEndMm: 300,
        supportWidthMm: 230,
      },
      loads: {
        finishLoadKNm2: 1.0,
        additionalDeadLoadKNm2: 0,
        liveLoadKNm2: 3.0,
        landingFinishLoadKNm2: 1.0,
        landingLiveLoadKNm2: 3.0,
        railingLineLoadKNm: 0.75,
        railedEdges: 1,
      },
      reinforcement: {
        coverMm: 25,
        mainDiameterMm: 12,
        mainSpacingMm: 150,
        distributionDiameterMm: 8,
        distributionSpacingMm: 200,
        topSupportEnabled: true,
        topSupportDiameterMm: 12,
        topSupportSpacingMm: 150,
        topSupportLengthMm: 900,
        landingMainDiameterMm: 10,
        landingMainSpacingMm: 150,
        landingDistributionDiameterMm: 8,
        landingDistributionSpacingMm: 200,
        mainEndHookMm: 0,
        distributionEndHookMm: 0,
        lapLengthMm: 0,
      },
      notes: '',
      status: 'draft',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  function createStaircase(overrides = {}) {
    const base = defaults(overrides);
    const result = merge(base, overrides);
    result.schemaVersion = 1;
    result.id = overrides.id || base.id;
    if (result.type === 'cantilever' && !overrides.supports) result.supports.condition = 'cantilever';
    return result;
  }

  function normalize(stair) {
    if (!stair || typeof stair !== 'object') throw new Error('Invalid staircase record.');
    const migrated = createStaircase(stair);
    migrated.id = stair.id || migrated.id;
    migrated.createdAt = stair.createdAt || migrated.createdAt;
    migrated.updatedAt = stair.updatedAt || migrated.updatedAt;
    return migrated;
  }

  function validate(stair) {
    const s = normalize(stair);
    const errors = [];
    const warnings = [];
    const positive = (path, value) => { if (!(Number(value) > 0)) errors.push(`${path} must be greater than zero.`); };
    positive('Floor-to-floor height', s.geometry.floorToFloorHeightMm);
    positive('Riser count', s.geometry.riserCount);
    positive('Tread going', s.geometry.treadGoingMm);
    positive('Flight width', s.geometry.flightWidthMm);
    positive('Waist thickness', s.geometry.waistThicknessMm);
    positive('Landing thickness', s.geometry.landingThicknessMm);
    if (!Types.get(s.type) || !Types.TYPES.some((item) => item.value === s.type)) errors.push('Select a supported staircase arrangement.');
    if (!Number.isInteger(Number(s.quantity)) || Number(s.quantity) < 1) errors.push('Staircase quantity must be a positive integer.');
    if (s.type === 'cantilever') positive('Cantilever projection', s.geometry.cantileverProjectionMm);
    if (s.type === 'winder') {
      positive('Winder step count', s.geometry.winderStepCount);
      if (!Number.isInteger(Number(s.geometry.winderStepCount))) errors.push('Winder step count must be an integer.');
      if (Number(s.geometry.winderStepCount) >= Number(s.geometry.riserCount)) errors.push('Winder step count must be less than the total riser count.');
    }
    if (Number(s.loads.railedEdges) < 0 || !Number.isInteger(Number(s.loads.railedEdges))) errors.push('Number of railed edges must be a non-negative integer.');
    ['finishLoadKNm2','additionalDeadLoadKNm2','liveLoadKNm2','landingFinishLoadKNm2','landingLiveLoadKNm2','railingLineLoadKNm'].forEach((key) => {
      if (Number(s.loads[key]) < 0) errors.push(`${key} cannot be negative.`);
    });
    ['anchorageStartMm','anchorageEndMm','supportWidthMm'].forEach((key) => {
      if (Number(s.supports[key]) < 0) errors.push(`${key} cannot be negative.`);
    });
    ['mainEndHookMm','distributionEndHookMm','lapLengthMm'].forEach((key) => {
      if (Number(s.reinforcement[key]) < 0) errors.push(`${key} cannot be negative.`);
    });
    positive('Main bar diameter', s.reinforcement.mainDiameterMm);
    positive('Main bar spacing', s.reinforcement.mainSpacingMm);
    positive('Distribution bar diameter', s.reinforcement.distributionDiameterMm);
    positive('Distribution bar spacing', s.reinforcement.distributionSpacingMm);
    if (!Number.isInteger(Number(s.geometry.riserCount)) || Number(s.geometry.riserCount) < 2) errors.push('Riser count must be an integer of at least 2.');
    if (Number(s.geometry.riserCount) < Types.flightCount(s.type) * 2) errors.push(`Riser count must provide at least two risers per flight for the selected ${Types.label(s.type).toLowerCase()} arrangement.`);
    if (Number(s.reinforcement.coverMm) < 0) errors.push('Reinforcement cover cannot be negative.');
    if (Number(s.reinforcement.coverMm) * 2 >= Number(s.geometry.flightWidthMm)) errors.push('Clear flight width is zero or negative after deducting reinforcement cover.');
    if (Number(s.reinforcement.coverMm) + Number(s.reinforcement.mainDiameterMm) / 2 >= Number(s.geometry.waistThicknessMm)) errors.push('Main bar centreline cannot fit within the waist thickness at the specified cover.');
    ['topSupportDiameterMm','landingMainDiameterMm','landingDistributionDiameterMm'].forEach((key) => positive(key, s.reinforcement[key]));
    ['topSupportSpacingMm','landingMainSpacingMm','landingDistributionSpacingMm'].forEach((key) => positive(key, s.reinforcement[key]));
    positive('Concrete unit weight', s.materials.concreteUnitWeightKNm3);
    if (Types.isCurved(s.type) && Math.abs((Number(s.geometry.outerRadiusMm) - Number(s.geometry.innerRadiusMm)) - Number(s.geometry.flightWidthMm)) > 50) warnings.push('For curved stairs, set outer radius − inner radius approximately equal to the flight width to keep the radial plan width consistent.');
    if (global.App.StaircaseTypes.isCurved(s.type)) {
      positive('Inner radius', s.geometry.innerRadiusMm);
      positive('Outer radius', s.geometry.outerRadiusMm);
      positive('Sweep angle', s.geometry.sweepAngleDeg);
      if (Number(s.geometry.outerRadiusMm) <= Number(s.geometry.innerRadiusMm)) errors.push('Outer radius must be greater than inner radius.');
      if (Number(s.geometry.sweepAngleDeg) > 360) errors.push('Sweep angle cannot exceed 360 degrees.');
      if (Number(s.geometry.sweepAngleDeg) < 45) warnings.push('Sweep angle is unusually small for a curved stair.');
    }
    if (s.type === 'cantilever' && s.supports.condition !== 'cantilever') warnings.push('Cantilever-step arrangement is modelled with a cantilever support idealisation.');
    if (s.supports.condition === 'continuous') warnings.push('Continuous-flight analysis is not implemented; current strip actions are indicative only.');
    if (s.type === 'winder') warnings.push('Winder steps are included in the developed flight quantity model, but individual tapered plan sectors, narrow-end going checks and local reinforcement are not generated.');
    if (s.type === 'bifurcated') warnings.push('The upper branch arrangement is represented by three developed flights for quantities; the simultaneous branch geometry and load split are not modelled.');
    if (s.type === 'cantilever') warnings.push('Cantilever steps require individual step/root connection design; the generic waist-slab flexure check is not applicable.');
    const riserHeight = Number(s.geometry.floorToFloorHeightMm) / Math.max(1, Number(s.geometry.riserCount));
    if (riserHeight < 150 || riserHeight > 190) warnings.push(`Derived riser height is ${riserHeight.toFixed(1)} mm. Review stair ergonomics and applicable building requirements; this is a planning alert, not a code check.`);
    if (Number(s.geometry.treadGoingMm) < 250 || Number(s.geometry.treadGoingMm) > 300) warnings.push('Tread going is outside a common planning range of 250–300 mm. Verify the applicable occupancy and building requirements.');
    return { valid: errors.length === 0, errors, warnings };
  }

  const api = { createStaircase, normalize, validate, clone, nextId, defaults };
  global.App = global.App || {};
  global.App.StaircaseModel = api;
})(window);
