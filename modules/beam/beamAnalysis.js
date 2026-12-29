/**
 * BeamAnalysis — 2D Euler-Bernoulli beam finite-element analysis.
 *
 * Local model: prismatic beam in vertical bending, DOFs [v, rotation].
 * Units: geometry mm, E N/mm², force kN, line load kN/m (numerically N/mm),
 * moment kN·m. Includes point loads, full/partial UDLs and multiple vertical
 * supports. This is a linear-elastic 1D member solver, not a 3D frame solver.
 */
(function (global) {
  'use strict';

  const round = (v, n = 3) => Math.round(Number(v) * (10 ** n)) / (10 ** n);
  const unique = (values) => Array.from(new Set(values.map((v) => round(v, 6)))).sort((a, b) => a - b);

  function fckOf(grade) { return Math.max(15, parseFloat(String(grade || 'M25').replace(/[^0-9.]/g, '')) || 25); }
  function fyOf(grade) { return Math.max(250, parseFloat(String(grade || 'Fe500').replace(/[^0-9.]/g, '')) || 500); }
  function elasticModulus(concreteGrade) { return 5000 * Math.sqrt(fckOf(concreteGrade)); }
  function barArea(dia) { return Math.PI * dia * dia / 4; }

  function validateSection(beam) {
    const g=beam.geometry||{},p=g.sectionParameters||beam.sectionParameters||{};
    const type=beam.profileType||beam.type||'rectangular';
    const depth=Number(p.depth||g.depth);
    if(!(Number.isFinite(depth)&&depth>0)) throw new Error('Beam overall depth must be a positive finite value.');
    if(type==='rectangular'){
      const width=Number(p.width||p.webWidth||g.width);
      if(!(Number.isFinite(width)&&width>0)) throw new Error('Rectangular beam width must be a positive finite value.');
    } else if(['t-beam','l-beam','inverted-t'].includes(type)){
      const web=Number(p.webWidth),flange=Number(p.flangeWidth||g.effectiveFlangeWidth),tf=Number(p.flangeThickness);
      if(!(Number.isFinite(web)&&web>0)) throw new Error('Flanged beam web width must be a positive finite value.');
      if(!(Number.isFinite(flange)&&flange>web)) throw new Error('Flange width must be greater than the web width.');
      if(!(Number.isFinite(tf)&&tf>0&&tf<depth)) throw new Error('Flange thickness must be positive and less than overall beam depth.');
    } else throw new Error(`Unsupported beam profile: ${type}.`);
    return true;
  }

  function sectionProperties(beam) {
    const g = beam.geometry || {}, p = g.sectionParameters || beam.sectionParameters || {};
    const type = beam.profileType || beam.type || 'rectangular';
    const bw = Math.max(1, Number(p.webWidth || p.width || g.width || 230));
    const D = Math.max(1, Number(p.depth || g.depth || 450));
    const bwRect = type === 'rectangular' ? Math.max(1, Number(p.width || p.webWidth || 230)) : bw;
    if (type === 'rectangular') {
      const A = bwRect * D;
      return { area: A, centroidFromBottom: D / 2, I: bwRect * D ** 3 / 12, width: bwRect, webWidth: bwRect, depth: D, flangeWidth: bwRect, flangeThickness: 0, type };
    }
    const rawBf = Math.max(bw, Number(p.flangeWidth || g.effectiveFlangeWidth) || 900);
    const tf = Math.max(1, Number(p.flangeThickness) || 125);
    const L = Math.max(1, Number(g.spanLength) || 6000);
    let beff = Math.max(bw, Math.min(rawBf, Number(g.effectiveFlangeWidth) || rawBf));
    if (type === 't-beam') beff = Math.max(bw, Math.min(beff, bw + L / 6 + 6 * tf));
    if (type === 'l-beam') beff = Math.max(bw, Math.min(beff, bw + L / 12 + 3 * tf));
    beff = Math.min(rawBf, beff);
    const webHeight = D - tf;
    if (!(tf < D && beff > bw && webHeight > 0)) {
      return { area: bwRect * D, centroidFromBottom: D / 2, I: bwRect * D ** 3 / 12, width: bwRect, webWidth: bwRect, depth: D, flangeWidth: bwRect, flangeThickness: 0, type, invalid: true };
    }
    const Aweb = bw * webHeight, Aflange = beff * tf;
    let yWeb, yFlange;
    if (type === 'inverted-t') { yFlange = tf / 2; yWeb = tf + webHeight / 2; }
    else { yWeb = webHeight / 2; yFlange = webHeight + tf / 2; }
    const A = Aweb + Aflange;
    const ybar = (Aweb * yWeb + Aflange * yFlange) / A;
    const Iweb = bw * webHeight ** 3 / 12 + Aweb * (yWeb - ybar) ** 2;
    const Iflange = beff * tf ** 3 / 12 + Aflange * (yFlange - ybar) ** 2;
    return { area: A, centroidFromBottom: ybar, I: Iweb + Iflange, width: bw, webWidth: bw, depth: D, flangeWidth: beff, actualFlangeWidth: rawBf, flangeThickness: tf, type };
  }

  function solveLinear(A, b) {
    const n = b.length;
    const m = A.map((row, i) => row.slice().concat([b[i]]));
    for (let k = 0; k < n; k++) {
      let pivot = k;
      for (let r = k + 1; r < n; r++) if (Math.abs(m[r][k]) > Math.abs(m[pivot][k])) pivot = r;
      if (Math.abs(m[pivot][k]) < 1e-12) throw new Error('Beam stiffness matrix is singular. Check the support restraints.');
      if (pivot !== k) [m[pivot], m[k]] = [m[k], m[pivot]];
      const d = m[k][k];
      for (let c = k; c <= n; c++) m[k][c] /= d;
      for (let r = 0; r < n; r++) {
        if (r === k) continue;
        const factor = m[r][k];
        if (!factor) continue;
        for (let c = k; c <= n; c++) m[r][c] -= factor * m[k][c];
      }
    }
    return m.map((row) => row[n]);
  }

  function elementStiffness(EI, length) {
    const L = length, f = EI / (L ** 3);
    return [
      [12*f, 6*L*f, -12*f, 6*L*f],
      [6*L*f, 4*L*L*f, -6*L*f, 2*L*L*f],
      [-12*f, -6*L*f, 12*f, -6*L*f],
      [6*L*f, 2*L*L*f, -6*L*f, 4*L*L*f],
    ];
  }

  function makeMesh(length, supportPositions, loadCases, segmentsPerSpan) {
    const count = Math.max(8, Math.min(120, Number(segmentsPerSpan) || 16));
    const positions = [0, length].concat(supportPositions || []);
    (loadCases || []).forEach((c) => {
      (c.pointLoads || []).forEach((p) => positions.push(Number(p.position)));
      (c.partialLoads || []).forEach((p) => positions.push(Number(p.start), Number(p.end)));
    });
    const breaks=unique([0,length].concat(supportPositions||[]).map(Number).filter(v=>Number.isFinite(v)&&v>=0&&v<=length));
    const baseSegments=[];
    for(let span=0;span<breaks.length-1;span++){
      const a=breaks[span],b=breaks[span+1];
      for(let i=0;i<=count;i++)baseSegments.push(a+(b-a)*i/count);
    }
    return unique(positions.concat(baseSegments).filter((p) => Number.isFinite(p) && p >= -1e-6 && p <= length + 1e-6).map((p) => Math.max(0, Math.min(length, p))));
  }

  function totalUdlAt(loadCases, x) {
    return (loadCases || []).reduce((sum, c) => {
      let q = Number(c.udl) || 0;
      (c.partialLoads || []).forEach((p) => { if (x >= Number(p.start) - 1e-6 && x <= Number(p.end) + 1e-6) q += Number(p.intensity) || 0; });
      return sum + q;
    }, 0);
  }

  function assembleAndSolve(length, properties, E, loadCases, analysis) {
    if (!(length > 0)) throw new Error('Beam span length must be greater than zero.');
    const condition = analysis.supportCondition || 'simply-supported';
    const supports = unique((analysis.supportPositions || [0, length]).concat([0, length]).map(Number).filter((x) => Number.isFinite(x) && x >= 0 && x <= length));
    const xNodes = makeMesh(length, supports, loadCases, analysis.meshSegmentsPerSpan);
    if (xNodes.length < 2) throw new Error('Beam mesh could not be generated.');
    const n = xNodes.length, ndof = 2 * n, EI = E * properties.I;
    const K = Array.from({ length: ndof }, () => Array(ndof).fill(0));
    const F = Array(ndof).fill(0);
    const elementData = [];
    const pointAt = (x) => xNodes.findIndex((p) => Math.abs(p - x) < 1e-5);

    for (let i = 0; i < n - 1; i++) {
      const x1 = xNodes[i], x2 = xNodes[i + 1], Le = x2 - x1, km = elementStiffness(EI, Le);
      const qDown = totalUdlAt(loadCases, (x1 + x2) / 2); // kN/m == N/mm
      const qUp = -qDown;
      const fe = [qUp * Le / 2, qUp * Le * Le / 12, qUp * Le / 2, -qUp * Le * Le / 12];
      const dofs = [2*i, 2*i+1, 2*(i+1), 2*(i+1)+1];
      for (let r = 0; r < 4; r++) {
        F[dofs[r]] += fe[r];
        for (let c = 0; c < 4; c++) K[dofs[r]][dofs[c]] += km[r][c];
      }
      elementData.push({ i, x1, x2, length: Le, k: km, f: fe, qDown, dofs });
    }

    (loadCases || []).forEach((c) => (c.pointLoads || []).forEach((load) => {
      const x = Math.max(0, Math.min(length, Number(load.position) || 0));
      const idx = pointAt(x);
      if (idx >= 0) F[2 * idx] -= (Number(load.magnitude) || 0) * 1000;
    }));

    const fixed = new Set();
    const restrainVertical = (x) => { const idx = pointAt(x); if (idx >= 0) fixed.add(2 * idx); };
    const restrainRotation = (x) => { const idx = pointAt(x); if (idx >= 0) fixed.add(2 * idx + 1); };
    if (condition === 'cantilever-left') {
      restrainVertical(0); restrainRotation(0);
    } else if (condition === 'propped-cantilever') {
      restrainVertical(0); restrainRotation(0); restrainVertical(length);
    } else {
      supports.forEach(restrainVertical);
      if (condition === 'fixed-fixed') { restrainRotation(0); restrainRotation(length); }
    }

    const free = Array.from({ length: ndof }, (_, i) => i).filter((i) => !fixed.has(i));
    const Kff = free.map((r) => free.map((c) => K[r][c]));
    const Ff = free.map((r) => F[r]);
    const uf = solveLinear(Kff, Ff);
    const u = Array(ndof).fill(0);
    free.forEach((dof, i) => { u[dof] = uf[i]; });
    const Ku = K.map((row) => row.reduce((sum, value, col) => sum + value * u[col], 0));
    const reactions = Array.from(fixed).map((dof) => ({ dof, value: Ku[dof] - F[dof] }));

    const samples = [];
    let maxDeflection = { value: 0, x: 0 };
    for (const el of elementData) {
      // Hermite interpolation is required here. Linear interpolation of the
      // nodal deflections and recovering M from the element end actions both
      // produced discontinuous / sign-reversed diagrams for a loaded element.
      // Curvature of the cubic Euler-Bernoulli displacement field gives a
      // continuous bending-moment field within and between elements.
      const vi = u[2 * el.i], thi = u[2 * el.i + 1];
      const vj = u[2 * (el.i + 1)], thj = u[2 * (el.i + 1) + 1];
      const L = el.length;
      const dMdxNPerMm = EI / (L ** 3) * (12 * vi + 6 * L * thi - 12 * vj + 6 * L * thj);
      const shearAverageN = dMdxNPerMm;
      const steps = 8;
      for (let j = 0; j <= steps; j++) {
        if (j === 0 && el.i > 0) continue;
        const localX = L * j / steps;
        const xi = localX / L;
        const secondDerivative = ((-6 + 12 * xi) * vi
          + (-4 + 6 * xi) * L * thi
          + (6 - 12 * xi) * vj
          + (-2 + 6 * xi) * L * thj) / (L ** 2);
        const momentNmm = EI * secondDerivative;
        // The FE curvature field gives the element-average shear. Correct it
        // linearly for the element's constant distributed load, which is
        // piecewise constant because all partial-load boundaries are mesh nodes.
        const shearN = shearAverageN + el.qDown * (L / 2 - localX);
        const N1 = 1 - 3 * xi * xi + 2 * xi * xi * xi;
        const N2 = xi - 2 * xi * xi + xi * xi * xi;
        const N3 = 3 * xi * xi - 2 * xi * xi * xi;
        const N4 = -xi * xi + xi * xi * xi;
        const dispMm = N1 * vi + N2 * L * thi + N3 * vj + N4 * L * thj;
        const globalX = el.x1 + localX;
        samples.push({ x: globalX, shear: shearN / 1000, moment: momentNmm / 1e6, deflection: -dispMm });
        if (Math.abs(dispMm) > Math.abs(maxDeflection.value)) maxDeflection = { value: -dispMm, x: globalX };
      }
    }
    const peak = (key, cmp) => samples.reduce((best, s) => cmp(s[key], best[key]) ? s : best, samples[0] || { [key]: 0, x: 0 });
    const positiveMoment = peak('moment', (a, b) => a > b);
    const negativeMoment = peak('moment', (a, b) => a < b);
    const maxShearPos = peak('shear', (a, b) => Math.abs(a) > Math.abs(b));
    const maxAbsShear = samples.reduce((best, s) => Math.abs(s.shear) > Math.abs(best.shear) ? s : best, { shear: 0, x: 0 });
    return {
      condition, length, supports, nodes: xNodes, displacements: u,
      reactions, samples, positiveMoment, negativeMoment, maxShear: maxAbsShear,
      maxDeflection, EI, elementCount: elementData.length,
    };
  }

  function normalizedLoads(beam, sourceLoads, properties, analysisOverrides) {
    const loads = JSON.parse(JSON.stringify(sourceLoads || beam.loads || {}));
    const analysis = Object.assign({}, beam.analysis || {}, analysisOverrides || {});
    loads.cases = Array.isArray(loads.cases) ? loads.cases : [];
    if (loads.includeSelfWeight !== false && analysis.includeSelfWeight !== false) {
      let dead = loads.cases.find((c) => c.type === 'DL');
      if (!dead) { dead = { id: 'auto-DL', type: 'DL', label: 'Dead Load', udl: 0, partialLoads: [], pointLoads: [] }; loads.cases.push(dead); }
      const gamma = Number(beam.materials && beam.materials.unitWeight) || 25;
      dead.udl = (Number(dead.udl) || 0) + properties.area / 1e6 * gamma;
    }
    return loads.cases;
  }

  function scaledCases(cases, factors) {
    const out = [];
    (cases || []).forEach((c) => {
      const factor = Number(factors[c.type]) || 0;
      if (!factor) return;
      out.push({
        type: c.type, udl: (Number(c.udl) || 0) * factor,
        partialLoads: (c.partialLoads || []).map((p) => ({ start: p.start, end: p.end, intensity: p.intensity * factor })),
        pointLoads: (c.pointLoads || []).map((p) => ({ position: p.position, magnitude: p.magnitude * factor })),
      });
    });
    return out;
  }

  function analyze(beam, options = {}) {
    const length = Number(options.length || beam.geometry.spanLength) || 0;
    validateSection(beam);
    const properties = sectionProperties(beam);
    if (properties.invalid || !(properties.I > 0 && properties.area > 0)) throw new Error('Invalid beam section properties. Correct the profile dimensions before analysis.');
    const E = Number(options.elasticModulus) > 0 ? Number(options.elasticModulus) : elasticModulus(beam.materials.concreteGrade);
    const analysis = Object.assign({}, beam.analysis || {}, options.analysis || {});
    const loads = normalizedLoads(beam, options.loads || beam.loads, properties, analysis);
    const supportPositions=(analysis.supportPositions||[0,length]).map(Number);
    if(supportPositions.length<2 || supportPositions.some(x=>!Number.isFinite(x)||x<0||x>length)) throw new Error('At least two valid support positions between 0 and the beam length are required.');
    if(analysis.supportCondition==='continuous'&&!supportPositions.some(x=>x>1e-6&&x<length-1e-6)) throw new Error('A continuous beam requires at least one internal support between its end supports.');
    if(!['simply-supported','fixed-fixed','cantilever-left','propped-cantilever','continuous'].includes(analysis.supportCondition)) throw new Error('Unsupported beam support condition.');
    (loads||[]).forEach(c=>{if(!['DL','LL','WL','EL'].includes(c.type))throw new Error(`Unsupported load case type: ${c.type}. Use DL, LL, WL or EL.`);});
    (loads||[]).forEach(c=>{
      (c.pointLoads||[]).forEach(p=>{if(!(Number(p.position)>=0&&Number(p.position)<=length))throw new Error(`Point load position must be within 0–${length} mm.`);});
      (c.partialLoads||[]).forEach(p=>{if(!(Number(p.start)>=0&&Number(p.end)<=length&&Number(p.end)>Number(p.start)))throw new Error(`Partial UDL must lie within 0–${length} mm and have end > start.`);});
    });
    const comboTable = global.App.Loads ? global.App.Loads.combosFor(beam.designCode) : {
      combos: [{ label: '1.5(DL+LL)', factors: { DL: 1.5, LL: 1.5 } }], source: 'Default gravity combination.'
    };
    const combinations = comboTable.combos.map((combo) => {
      const result = assembleAndSolve(length, properties, E, scaledCases(loads, combo.factors), analysis);
      return { label: combo.label, factors: combo.factors, result };
    });
    const serviceCases = scaledCases(loads, { DL: 1, LL: 1, WL: 1, EL: 1 });
    const service = assembleAndSolve(length, properties, E, serviceCases, analysis);
    const envelope = {
      maxPositiveMoment: combinations.reduce((best, c) => c.result.positiveMoment.moment > best.value ? { value: c.result.positiveMoment.moment, x: c.result.positiveMoment.x, combo: c.label } : best, { value: 0, x: 0, combo: '' }),
      maxNegativeMoment: combinations.reduce((best, c) => c.result.negativeMoment.moment < best.value ? { value: c.result.negativeMoment.moment, x: c.result.negativeMoment.x, combo: c.label } : best, { value: 0, x: 0, combo: '' }),
      maxShear: combinations.reduce((best, c) => Math.abs(c.result.maxShear.shear) > Math.abs(best.value) ? { value: c.result.maxShear.shear, x: c.result.maxShear.x, combo: c.label } : best, { value: 0, x: 0, combo: '' }),
    };
    return {
      length, section: properties, modulus: E, combinations, service, envelope,
      selfWeight: loads.includeSelfWeight !== false && analysis.includeSelfWeight !== false
        ? properties.area / 1e6 * (Number(beam.materials && beam.materials.unitWeight) || 25) : 0,
      combinationSource: comboTable.source || '',
      assumptions: [
        'Linear elastic Euler-Bernoulli beam element model with prismatic, uncracked gross-section stiffness.',
        'Loads act in one vertical plane; axial force, torsion, lateral frame sway, biaxial bending and P-Delta effects are not included.',
        'Support springs, support settlement, imposed strains, pattern loading and cracked/long-term stiffness are not included.',
        'Load-case line loads use kN/m; point loads use kN; positions use mm from the beam start.',
      ],
    };
  }

  global.App = global.App || {};
  global.App.BeamAnalysis = {
    fckOf, fyOf, elasticModulus, barArea, validateSection, sectionProperties, solveLinear,
    elementStiffness, assembleAndSolve, normalizedLoads, scaledCases, analyze,
  };
})(window);
