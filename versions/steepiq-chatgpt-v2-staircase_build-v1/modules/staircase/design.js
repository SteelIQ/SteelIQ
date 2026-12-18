/**
 * Transparent preliminary one-way staircase waist-slab design screen.
 * Implements a singly reinforced rectangular section flexural calculation
 * and spacing/minimum-steel screens for the IS 456 profile. It deliberately
 * does not claim complete IS 456 compliance (e.g. shear table, deflection,
 * anchorage/support design, continuity, seismic/global actions).
 */
(function (global) {
  'use strict';

  const Model = global.App.StaircaseModel;
  const Geometry = global.App.StaircaseGeometry;
  const Loads = global.App.StaircaseLoads;
  const Reinforcement = global.App.StaircaseReinforcement;

  function gradeNumber(value, prefix) {
    const match = String(value || '').toUpperCase().match(new RegExp(`${prefix}\\s*(\\d+)`));
    return match ? Number(match[1]) : null;
  }
  function flexuralSteel(muKNm, fck, fy, b, d) {
    if (!(muKNm >= 0 && fck > 0 && fy > 0 && b > 0 && d > 0)) return { ast: null, capacity: null, xu: null, limiting: false };
    const xuRatio = fy >= 500 ? 0.46 : fy >= 415 ? 0.48 : fy >= 250 ? 0.53 : 0.53;
    const xuLim = xuRatio * d;
    const mLim = 0.36 * fck * b * xuLim * (d - 0.42 * xuLim) / 1e6;
    const a = 0.87 * fy;
    const coefficient = a * 0.42 * a / (0.36 * fck * b);
    const discriminant = a * a * d * d - 4 * coefficient * (muKNm * 1e6);
    if (muKNm > mLim + 1e-9 || discriminant < 0) return { ast: null, capacity: mLim, xu: xuLim, limiting: true };
    const ast = (a * d - Math.sqrt(Math.max(0, discriminant))) / (2 * coefficient);
    const xu = a * ast / (0.36 * fck * b);
    return { ast, capacity: mLim, xu, limiting: false };
  }

  function calculate(stair) {
    const s = Model.normalize(stair);
    const validation = Model.validate(s);
    const geometry = Geometry.derive(s);
    const loads = Loads.calculate(s);
    const codeProfile = global.App.DesignStandards ? global.App.DesignStandards.profileFor(s.designCode) : { support: 'not-implemented', label: s.designCode };
    const codeIs456 = String(s.designCode || '').indexOf('IS 456') === 0;
    const fck = gradeNumber(s.materials.concreteGrade, 'M');
    const fy = gradeNumber(s.materials.steelGrade, 'FE');
    const warnings = [...validation.warnings];
    const checks = [];
    const reinforcement = s.reinforcement;
    const thickness = Number(s.geometry.waistThicknessMm) || 0;
    const cover = Number(reinforcement.coverMm) || 0;
    const mainDia = Number(reinforcement.mainDiameterMm) || 0;
    const d = thickness - cover - mainDia / 2;
    const b = 1000;
    const mainProvided = Reinforcement.barAreaMm2(mainDia) * 1000 / Math.max(1, Number(reinforcement.mainSpacingMm) || 1);
    const distProvided = Reinforcement.barAreaMm2(reinforcement.distributionDiameterMm) * 1000 / Math.max(1, Number(reinforcement.distributionSpacingMm) || 1);
    // IS 456 slab minimum reinforcement ratio depends on bar type: HYSD bars
    // use 0.12%, while mild-steel bars use 0.15%.
    const minSteelRatio = fy && fy >= 415 ? 0.0012 : 0.0015;
    const minSteel = minSteelRatio * b * thickness;
    const mainSpacingLimit = Math.min(3 * d, 300);
    const distributionSpacingLimit = Math.min(5 * d, 450);
    const representative = loads.flights.reduce((max, x) => !max || x.ultimateMomentKNmPerM > max.ultimateMomentKNmPerM ? x : max, null);
    const mu = representative ? representative.ultimateMomentKNmPerM : 0;
    const vu = representative ? representative.ultimateShearKNPerM : 0;
    let flex = { ast: null, capacity: null, xu: null, limiting: false };
    let flexStatus = 'not-checked';

    if (!codeIs456 || codeProfile.support === 'not-implemented') {
      warnings.push('The selected design profile does not have an enabled staircase flexural implementation. Actions and quantities are shown, but code-based reinforcement checks are not reported.');
    } else if (!(fck && fy && d > 0)) {
      warnings.push('Concrete grade, steel grade or effective depth could not be interpreted; flexural screening is unavailable.');
    } else if (s.type === 'cantilever') {
      warnings.push('Cantilever-step type is not a waist-slab model. Individual tread/root connection capacity, anchorage and local reinforcement are not verified.');
    } else if (global.App.StaircaseTypes.isCurved(s.type) || s.type === 'winder' || s.type === 'bifurcated') {
      warnings.push('This stair arrangement requires curved/tapered/branch-specific analysis. Developed strip flexural code checks are withheld; only quantities and preliminary actions are reported.');
    } else if (s.supports.condition === 'continuous') {
      warnings.push('Continuous support moments are not analysed. Flexural screening uses the displayed simply-supported estimate and must not be used as final design.');
      flex = flexuralSteel(mu, fck, fy, b, d);
      flexStatus = 'indicative-only';
    } else {
      flex = flexuralSteel(mu, fck, fy, b, d);
      flexStatus = flex.limiting ? 'over-capacity' : 'screened';
    }

    if (codeIs456 && fck && fy && d > 0 && s.type !== 'cantilever' && !global.App.StaircaseTypes.isCurved(s.type) && s.type !== 'winder' && s.type !== 'bifurcated') {
      const astRequired = flex.ast == null ? null : Math.max(flex.ast, minSteel);
      const providedPass = astRequired != null && mainProvided >= astRequired;
      const mainStatus = s.supports.condition === 'continuous' ? 'indicative-only' : flex.limiting ? 'fail' : astRequired == null ? 'not-checked' : providedPass ? 'pass' : 'fail';
      checks.push({ id: 'main-steel', label: 'Main flexural steel area', status: mainStatus, demand: astRequired, provided: mainProvided, unit: 'mm²/m', detail: flex.limiting ? `Demand moment ${mu.toFixed(2)} kNm/m exceeds the singly reinforced limiting moment ${Number(flex.capacity).toFixed(2)} kNm/m.` : astRequired == null ? 'Required steel could not be derived from the available inputs.' : s.supports.condition === 'continuous' ? `Indicative only: provided ${mainProvided.toFixed(0)} mm²/m against estimated ${astRequired.toFixed(0)} mm²/m; continuous support moments are not resolved.` : `Provided ${mainProvided.toFixed(0)} mm²/m against required ${astRequired.toFixed(0)} mm²/m (including minimum steel screen).` });
      checks.push({ id: 'main-spacing', label: 'Main bar spacing', status: Number(reinforcement.mainSpacingMm) <= mainSpacingLimit ? 'pass' : 'fail', demand: mainSpacingLimit, provided: Number(reinforcement.mainSpacingMm), unit: 'mm', detail: `Screened against min(3d, 300 mm) = ${mainSpacingLimit.toFixed(0)} mm.` });
      checks.push({ id: 'distribution-steel', label: 'Distribution steel minimum', status: distProvided >= minSteel ? 'pass' : 'fail', demand: minSteel, provided: distProvided, unit: 'mm²/m', detail: `Provided ${distProvided.toFixed(0)} mm²/m; minimum screen ${minSteel.toFixed(0)} mm²/m.` });
      checks.push({ id: 'distribution-spacing', label: 'Distribution bar spacing', status: Number(reinforcement.distributionSpacingMm) <= distributionSpacingLimit ? 'pass' : 'fail', demand: distributionSpacingLimit, provided: Number(reinforcement.distributionSpacingMm), unit: 'mm', detail: `Screened against min(5d, 450 mm) = ${distributionSpacingLimit.toFixed(0)} mm.` });
    } else {
      checks.push({ id: 'code-profile', label: 'Code profile / applicability', status: 'not-checked', detail: `No staircase design check is enabled for ${s.designCode}.` });
    }

    const tauV = d > 0 ? vu * 1000 / (b * d) : null;
    warnings.push('This is a limited staircase waist-slab screening tool, not a complete design certificate. Check shear capacity against the applicable IS 456 Table 19 parameters, span/depth and deflection, development/anchorage, support-beam and landing actions, openings, torsion, seismic detailing and constructability independently.');
    if (geometry.family === 'curved') warnings.push('Curved staircase design requires shell/sector analysis and torsional/radial checks; the one-way strip flexural screen is not valid as the final design of a curved stair.');
    if (s.type === 'winder') warnings.push('Winder zones require local slab/step geometry and reinforcement design not represented by the developed flight check.');

    const passed = checks.filter((x) => x.status === 'pass').length;
    const failed = checks.filter((x) => x.status === 'fail').length;
    const resultStatus = failed ? 'attention' : checks.some((x) => x.status === 'pass') ? 'partial' : 'not-checked';
    return {
      code: s.designCode, codeSupport: codeProfile.support || 'not-implemented', fckMPa: fck, fyMPa: fy,
      effectiveDepthMm: d, ultimateMomentKNmPerM: mu, ultimateShearKNPerM: vu, nominalShearStressMPa: tauV,
      minimumSteelMm2PerM: minSteel, mainProvidedMm2PerM: mainProvided, distributionProvidedMm2PerM: distProvided,
      mainRequiredMm2PerM: flex.ast == null ? null : Math.max(flex.ast, minSteel), limitingMomentKNmPerM: flex.capacity,
      checks, passed, failed, status: resultStatus, flexuralStatus: flexStatus,
      basis: 'IS 456 limited singly-reinforced one-way slab strip screen. Load model is simply supported or cantilever under uniform gravity loading, not a full staircase/frame analysis.',
      warnings,
    };
  }

  global.App = global.App || {};
  global.App.StaircaseDesign = { calculate, flexuralSteel };
})(window);
