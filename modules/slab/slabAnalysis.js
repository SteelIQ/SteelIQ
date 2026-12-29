/**
 * SlabAnalysis — panel load analysis and code-coefficient strip analysis.
 * This is an orthogonal strip / IS 456 coefficient-method implementation,
 * not a general plate/shell finite-element solver. Units: mm, kN, kN/m², MPa.
 */
(function (global) {
  'use strict';
  const n = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  const round = (v, dp = 3) => Number((Number(v) || 0).toFixed(dp));
  const fck = s => Math.max(15, parseFloat(String(s || 'M25').replace(/[^0-9.]/g, '')) || 25);
  const fy = s => Math.max(250, parseFloat(String(s || 'Fe500').replace(/[^0-9.]/g, '')) || 500);
  const areaBar = d => Math.PI * d * d / 4;
  const COEFF = [
    [1.00, .062, .062], [1.10, .074, .061], [1.20, .084, .059],
    [1.30, .093, .055], [1.40, .099, .051], [1.50, .104, .046],
    [1.75, .113, .037], [2.00, .118, .029],
  ];
  function coefficient(ratio) {
    const r = Math.max(1, Math.min(2, Number(ratio) || 1));
    for (let i = 1; i < COEFF.length; i++) {
      if (r <= COEFF[i][0]) {
        const a = COEFF[i - 1], b = COEFF[i], t = (r - a[0]) / (b[0] - a[0]);
        return { alphaShort: a[1] + (b[1] - a[1]) * t, alphaLong: a[2] + (b[2] - a[2]) * t, ratio: r };
      }
    }
    return { alphaShort: .118, alphaLong: .029, ratio: r };
  }
  function validate(slab) {
    if (!slab) throw new Error('Select or create a slab schedule type first.');
    const g = slab.geometry || {}, loads = slab.loads || {}, r = slab.reinforcement || {};
    ['spanX', 'spanY', 'thickness'].forEach(k => { if (!(n(g[k]) > 0)) throw new Error(`Slab ${k} must be a positive value.`); });
    if (n(g.spanX) < n(g.supportWidthX) || n(g.spanY) < n(g.supportWidthY)) throw new Error('Slab support widths cannot exceed the corresponding centre-to-centre spans.');
    if (n(g.openingArea) < 0 || n(g.openingArea) >= n(g.spanX) * n(g.spanY)) throw new Error('Opening area must be non-negative and smaller than the panel gross area.');
    if (['one-way-ribbed', 'waffle'].includes(slab.profileType) && (!(n(g.ribDepth) > 0) || !(n(g.ribWidth) > 0) || !(n(g.ribSpacing) > n(g.ribWidth)))) throw new Error('Rib depth and width must be positive, and rib spacing must exceed rib width.');
    if (slab.profileType === 'waffle' && (!(n(g.ribSpacingX || g.ribSpacing) > n(g.ribWidth)) || !(n(g.ribSpacingY || g.ribSpacing) > n(g.ribWidth)))) throw new Error('Waffle rib spacings must exceed rib width in both directions.');
    if (slab.profileType === 'flat-slab' && (!(n(g.dropPanelThickness) > n(g.thickness)) || !(n(g.dropPanelRatio) > 0 && n(g.dropPanelRatio) <= .8))) throw new Error('Drop panel thickness must exceed slab thickness and plan ratio must be between 0 and 0.8.');
    ['floorFinish', 'ceilingServices', 'partitionLoad', 'superimposedDead', 'liveLoad', 'roofWaterproofing', 'windPressure', 'seismicPressure'].forEach(k => { if (n(loads[k]) < 0) throw new Error(`${k} cannot be negative.`); });
    ['mainX', 'mainY'].forEach(k => { if (!(n(r[k] && r[k].diameter) > 0 && n(r[k] && r[k].spacing) > 0)) throw new Error(`${k} reinforcement diameter and spacing must be positive.`); });
    if (!String(slab.designCode || '').startsWith('IS 456')) throw new Error('Slab design checks currently support the selected IS 456 basis only.');
    if (!['solid', 'solid-one-way', 'solid-two-way', 'flat-plate', 'flat-slab', 'one-way-ribbed', 'waffle'].includes(slab.profileType)) throw new Error(`Unsupported slab type: ${slab.profileType}`);
    return true;
  }
  function selfWeight(slab) {
    const g = slab.geometry || {}, gamma = n(slab.materials && slab.materials.concreteUnitWeight, 25);
    const top = n(g.thickness, 150) / 1000;
    if (slab.profileType === 'one-way-ribbed') return gamma * (top + n(g.ribWidth, 125) / n(g.ribSpacing, 600) * n(g.ribDepth, 250) / 1000);
    if (slab.profileType === 'waffle') {
      const rx = n(g.ribWidth, 125) / n(g.ribSpacingX || g.ribSpacing, 600);
      const ry = n(g.ribWidth, 125) / n(g.ribSpacingY || g.ribSpacing, 600);
      return gamma * (top + (rx + ry - rx * ry) * n(g.ribDepth, 300) / 1000);
    }
    return gamma * top;
  }
  function effectiveSpans(slab) {
    const g = slab.geometry || {}, r = slab.reinforcement || {};
    const isRib = ['one-way-ribbed', 'waffle'].includes(slab.profileType);
    const overallDepth = n(g.thickness, 150) + (isRib ? n(g.ribDepth, 0) : 0);
    const cover = n(slab.detailing && slab.detailing.clearCover, 20);
    const dX = Math.max(1, overallDepth - cover - n(r.mainX && r.mainX.diameter, 10) / 2);
    const dY = Math.max(1, overallDepth - cover - n(r.mainY && r.mainY.diameter, 10) / 2);
    const x = n(g.spanX, 4000), y = n(g.spanY, 5000);
    const clearX = Math.max(1, x - n(g.supportWidthX, 230)), clearY = Math.max(1, y - n(g.supportWidthY, 230));
    return { x: Math.min(x, clearX + dX), y: Math.min(y, clearY + dY), clearX, clearY, d: Math.min(dX, dY), dX, dY };
  }
  function actionLoads(slab) {
    const L = slab.loads || {}, sw = L.includeSelfWeight === false ? 0 : selfWeight(slab);
    const dead = sw + n(L.floorFinish) + n(L.ceilingServices) + n(L.partitionLoad) + n(L.superimposedDead) + n(L.roofWaterproofing);
    const live = n(L.liveLoad);
    const wind = n(L.windPressure), seismic = n(L.seismicPressure);
    const combinations = [
      { name: '1.5(DL + LL)', factors: { DL: 1.5, LL: 1.5 }, value: 1.5 * (dead + live) },
      { name: '1.2(DL + LL + WL)', factors: { DL: 1.2, LL: 1.2, WL: 1.2 }, value: 1.2 * (dead + live + wind) },
      { name: '1.5(DL + WL)', factors: { DL: 1.5, WL: 1.5 }, value: 1.5 * (dead + wind) },
      { name: '1.2(DL + LL + EL)', factors: { DL: 1.2, LL: 1.2, EL: 1.2 }, value: 1.2 * (dead + live + seismic) },
      { name: '0.9DL + 1.5WL', factors: { DL: .9, WL: 1.5 }, value: .9 * dead + 1.5 * wind },
      { name: '0.9DL + 1.5EL', factors: { DL: .9, EL: 1.5 }, value: .9 * dead + 1.5 * seismic },
    ].filter(x => x.value >= 0);
    const governing = combinations.reduce((a, b) => !a || b.value > a.value ? b : a, null);
    return { selfWeight: round(sw, 3), deadLoad: round(dead, 3), liveLoad: round(live, 3), windLoad: round(wind, 3), seismicLoad: round(seismic, 3), serviceLoad: round(dead + live, 3), combinations: combinations.map(c => Object.assign({}, c, { value: round(c.value, 3) })), governing: governing || { name: '1.5(DL + LL)', value: 0, factors: {} } };
  }
  function actionType(slab, ratio) {
    if (slab.profileType === 'solid-one-way' || slab.profileType === 'one-way-ribbed') return 'one-way';
    if (slab.profileType === 'solid-two-way' || slab.profileType === 'flat-plate' || slab.profileType === 'flat-slab' || slab.profileType === 'waffle') return 'two-way';
    if (slab.profileType === 'solid') return ratio > 2 ? 'one-way' : 'two-way';
    return ratio > 2 ? 'one-way' : 'two-way';
  }
  function edgeLineLoads(slab, q, mode, lx, ly) {
    const supports = slab.supports || {}, loads = [];
    const add = (edge, shape, start, end, peak, equivalent) => {
      const inactive = supports[edge] === 'free' || shape === 'none';
      const assigned = supports.edgeBeamIds && supports.edgeBeamIds[edge];
      const supportBeamIds = Array.isArray(assigned) ? assigned.filter(Boolean) : assigned ? [assigned] : [];
      loads.push({ edge, shape: inactive ? 'none' : shape, start, end, peak: inactive ? 0 : round(peak, 3), equivalentUniform: inactive ? 0 : round(equivalent, 3), supportBeamId: supportBeamIds[0] || null, supportBeamIds, note: inactive ? 'No edge reaction assigned to this boundary.' : 'Equivalent line-load proposal; confirm support continuity and tributary geometry before transfer.' });
    };
    if (mode === 'one-way') {
      const axis = (slab.analysisDirection || 'auto') === 'auto' ? (lx <= ly ? 'X' : 'Y') : slab.analysisDirection;
      const condition = supports.oneWayCondition || 'simply-supported';
      if (axis === 'X') {
        const w = q * lx / (condition === 'cantilever' ? 1000 : 2000);
        const fixed = supports.cantileverFixedEdge === 'auto' || !supports.cantileverFixedEdge ? 'xMinus' : (supports.cantileverFixedEdge === 'xPlus' ? 'xPlus' : 'xMinus');
        add('xMinus', condition === 'cantilever' ? (fixed === 'xMinus' ? 'uniform' : 'none') : 'uniform', 0, ly, w, w);
        add('xPlus', condition === 'cantilever' ? (fixed === 'xPlus' ? 'uniform' : 'none') : 'uniform', 0, ly, w, w);
        add('yMinus', 'none', 0, lx, 0, 0); add('yPlus', 'none', 0, lx, 0, 0);
      } else {
        const w = q * ly / (condition === 'cantilever' ? 1000 : 2000);
        const fixed = supports.cantileverFixedEdge === 'auto' || !supports.cantileverFixedEdge ? 'yMinus' : (supports.cantileverFixedEdge === 'yPlus' ? 'yPlus' : 'yMinus');
        add('yMinus', condition === 'cantilever' ? (fixed === 'yMinus' ? 'uniform' : 'none') : 'uniform', 0, lx, w, w);
        add('yPlus', condition === 'cantilever' ? (fixed === 'yPlus' ? 'uniform' : 'none') : 'uniform', 0, lx, w, w);
        add('xMinus', 'none', 0, ly, 0, 0); add('xPlus', 'none', 0, ly, 0, 0);
      }
    } else {
      const short = Math.min(lx, ly), long = Math.max(lx, ly), isXShort = lx <= ly;
      const longPeak = q * short / 2000;
      const longEquivalent = q * short / 2000 * (long - short / 2) / long;
      const shortEquivalent = q * short / 4000;
      if (isXShort) {
        add('xMinus', 'trapezoidal', 0, ly, longPeak, longEquivalent); add('xPlus', 'trapezoidal', 0, ly, longPeak, longEquivalent);
        add('yMinus', 'triangular', 0, lx, longPeak, shortEquivalent); add('yPlus', 'triangular', 0, lx, longPeak, shortEquivalent);
      } else {
        add('yMinus', 'trapezoidal', 0, lx, longPeak, longEquivalent); add('yPlus', 'trapezoidal', 0, lx, longPeak, longEquivalent);
        add('xMinus', 'triangular', 0, ly, longPeak, shortEquivalent); add('xPlus', 'triangular', 0, ly, longPeak, shortEquivalent);
      }
    }
    return loads;
  }
  function requiredAst(MuKnm, b, d, fckVal, fyVal) {
    const M = Math.max(0, MuKnm) * 1e6, A = .87 * fyVal, k = .42 * .87 * fyVal / (.36 * fckVal * b);
    if (!(b > 0 && d > 0 && A > 0 && k > 0)) return { ast: 0, xu: 0, limiting: false };
    const disc = d * d - 4 * k * M / A;
    if (disc < 0) return { ast: M / (A * Math.max(.1 * d, 1)), xu: d, limiting: true };
    const ast = (d - Math.sqrt(Math.max(0, disc))) / (2 * k);
    const xu = .87 * fyVal * ast / (.36 * fckVal * b);
    const xuMaxRatio = ({250: .53, 415: .48, 500: .46})[Math.round(fyVal)] || .46;
    return { ast, xu, limiting: xu / d > xuMaxRatio };
  }
  function providedAst(bar) { return areaBar(n(bar && bar.diameter, 10)) * 1000 / Math.max(1, n(bar && bar.spacing, 150)); }
  function steelCheck(label, direction, Mu, b, D, d, slab, bar, type) {
    const conc = fck(slab.materials.concreteGrade), steel = fy(slab.materials.steelGrade);
    const req = requiredAst(Mu, b, d, conc, steel), gross = b * D;
    const minRatio = Math.round(steel) >= 415 ? .0012 : .0015;
    const minAst = gross * minRatio, provided = providedAst(bar);
    const mainLimit = Math.min(3 * d, 300);
    const maxDia = D / 8;
    const spacingLimit = type === 'distribution' ? Math.min(5 * d, 450) : mainLimit;
    const checks = [
      { label: `${label} provided steel ≥ required`, status: provided + 1e-6 >= Math.max(req.ast, minAst) ? 'pass' : 'fail', demand: Math.max(req.ast, minAst), capacity: provided, unit: 'mm²/m' },
      { label: `${label} spacing limit`, status: n(bar.spacing) <= spacingLimit ? 'pass' : 'fail', demand: n(bar.spacing), capacity: spacingLimit, unit: 'mm c/c' },
      { label: `${label} bar diameter limit`, status: n(bar.diameter) <= maxDia ? 'pass' : 'fail', demand: n(bar.diameter), capacity: maxDia, unit: 'mm' },
      { label: `${label} section neutral axis`, status: req.limiting ? 'fail' : 'pass', demand: req.xu, capacity: d * (({250:.53,415:.48,500:.46})[Math.round(steel)] || .46), unit: 'mm' },
    ];
    return { label, direction, moment: round(Mu, 3), requiredAst: round(Math.max(req.ast, minAst), 2), minimumAst: round(minAst, 2), providedAst: round(provided, 2), xu: round(req.xu, 2), effectiveDepth: round(d, 2), width: b, checks, status: checks.every(x => x.status === 'pass') ? 'pass' : 'fail' };
  }
  function design(slab, analysis) {
    validate(slab);
    const g = slab.geometry || {}, supports = slab.supports || {}, r = slab.reinforcement || {};
    const span = effectiveSpans(slab), ratio = Math.max(span.x, span.y) / Math.min(span.x, span.y);
    const mode = actionType(slab, ratio), loads = actionLoads(slab), wu = n(loads.governing.value);
    const fx = fck(slab.materials.concreteGrade), steel = fy(slab.materials.steelGrade);
    const isRib = ['one-way-ribbed', 'waffle'].includes(slab.profileType);
    const D = isRib ? n(g.thickness) + n(g.ribDepth) : n(g.thickness);
    const dX = Math.max(1, D - n(slab.detailing.clearCover, 20) - n(r.mainX && r.mainX.diameter, 10) / 2);
    const dY = Math.max(1, D - n(slab.detailing.clearCover, 20) - n(r.mainY && r.mainY.diameter, 10) / 2);
    const short = Math.min(span.x, span.y), long = Math.max(span.x, span.y);
    const coeff = coefficient(ratio), warnings = [];
    let moments, sections = [], checks = [], edgeLoads;
    if (mode === 'one-way') {
      const axis = (slab.analysisDirection || 'auto') === 'auto' ? (span.x <= span.y ? 'X' : 'Y') : slab.analysisDirection;
      const Le = axis === 'X' ? span.x : span.y, de = axis === 'X' ? dX : dY;
      const support = supports.oneWayCondition || 'simply-supported';
      const isCantilever = support === 'cantilever';
      const alpha = support === 'continuous' ? .10 : isCantilever ? 0 : .125;
      const neg = support === 'continuous' ? .10 : isCantilever ? .50 : 0;
      const rib = slab.profileType === 'one-way-ribbed';
      const b = rib ? n(g.ribWidth, 125) : 1000;
      const tributary = rib ? n(g.ribSpacing, 600) / 1000 : 1;
      const q = wu * tributary;
      const Mpos = alpha * q * (Le / 1000) ** 2;
      const Mneg = neg * q * (Le / 1000) ** 2;
      const V = q * (Le / 1000) * (isCantilever ? 1 : .5);
      const mainKey = axis === 'X' ? 'mainX' : 'mainY';
      const topKey = axis === 'X' ? 'topX' : 'topY';
      const bottomFace = { diameter: r[mainKey].diameter, spacing: r[mainKey].spacing };
      const topFace = r[topKey] || { diameter: 10, spacing: 150, enabled: true };
      const mainBar = isCantilever ? topFace : bottomFace;
      const main = steelCheck(isCantilever ? `Top main cantilever ${axis} reinforcement` : `Main ${axis} bottom reinforcement`, axis, isCantilever ? Mneg : Mpos, b, D, de, slab, mainBar, 'main');
      main.layer = isCantilever ? 'top' : 'bottom';
      main.momentType = isCantilever ? 'hogging' : 'sagging';
      const distributionAxis = axis === 'X' ? 'Y' : 'X';
      const distribution = steelCheck(`Distribution ${distributionAxis} reinforcement`, distributionAxis, 0, rib ? n(g.ribWidth, 125) : 1000, D, de, slab, r.distribution || { diameter: 8, spacing: 200 }, 'distribution');
      distribution.layer = 'transverse';
      if (rib) { main.requiredAstPerRib = main.requiredAst; main.providedAstPerRib = main.providedAst; }
      const shearDemand = V * 1000 / (b * de);
      const shearCap = .62 * Math.sqrt(fx) * Math.min(1, Math.max(.35, providedAst(mainBar) / (b * de) * 100));
      checks.push(main, distribution);
      sections.push(distribution, main);
      checks.push({ label: `One-way shear ${axis}`, status: shearDemand <= shearCap ? 'pass' : 'fail', demand: round(shearDemand, 3), capacity: round(shearCap, 3), unit: 'N/mm²', note: 'Simplified slab concrete shear screen; verify IS 456 Table 19 using final percentage steel and effective depth.' });
      if (isCantilever && topFace.enabled === false) checks.push({ label: `Top main ${axis} cantilever bars enabled`, status: 'fail', demand: 0, capacity: 1, unit: 'boolean', note: 'A cantilever requires top tension reinforcement at the fixed support region.' });
      if (support === 'continuous' && Mneg > 0) {
        if (topFace.enabled === false) checks.push({ label: `Top support ${axis} bars enabled`, status: 'fail', demand: 0, capacity: 1, unit: 'boolean', note: 'Continuous strip negative moment requires top support reinforcement.' });
        else {
          const negCheck = steelCheck(`Top support ${axis} reinforcement`, axis, Mneg, b, D, de, slab, topFace, 'main');
          negCheck.layer = 'top'; negCheck.momentType = 'hogging';
          checks.push(negCheck); sections.push(negCheck);
        }
      }
      const E = 5000 * Math.sqrt(fx), I = b * de ** 3 / 12;
      const qService = loads.serviceLoad * tributary;
      const elasticDeflection = (isCantilever ? 1 / 8 : 5 / 384) * qService * Le ** 4 / Math.max(1, E * I);
      const deflectionLimit = Le / 250;
      checks.push({ label: 'Gross-section elastic deflection estimate (screen only)', status: 'review', demand: round(elasticDeflection, 2), capacity: round(deflectionLimit, 2), unit: 'mm', note: 'Service-load, uncracked gross-section elastic estimate only. It does not include cracking, creep, shrinkage, long-term load duration or IS 456 modification factors; L/250 is an indicative benchmark, not a final deflection check.' });
      const baseRatio = isCantilever ? 7 : support === 'continuous' ? 26 : 20;
      const actualRatio = Le / de;
      checks.push({ label: 'Basic span/effective-depth screen', status: actualRatio <= baseRatio ? 'pass' : 'review', demand: round(actualRatio, 2), capacity: baseRatio, unit: 'ratio', note: 'Basic IS 456 ratio only; modification factors and long-term deflection are not calculated.' });
      moments = { mode, direction: axis, Mx: axis === 'X' ? round(isCantilever ? -Mneg : Mpos, 3) : 0, My: axis === 'Y' ? round(isCantilever ? -Mneg : Mpos, 3) : 0, positive: round(Mpos, 3), negative: round(Mneg, 3), coefficient: isCantilever ? .50 : alpha, shear: round(V, 3), effectiveSpan: Le, lineLoad: round(q, 3), elasticDeflectionMm: round(elasticDeflection, 2), mainLayer: isCantilever ? 'top' : 'bottom' };
      if (isCantilever) {
        const fixedEdge = !supports.cantileverFixedEdge || supports.cantileverFixedEdge === 'auto' ? (axis === 'X' ? 'xMinus' : 'yMinus') : supports.cantileverFixedEdge;
        if ((axis === 'X' && !['xMinus','xPlus'].includes(fixedEdge)) || (axis === 'Y' && !['yMinus','yPlus'].includes(fixedEdge))) warnings.push('Cantilever fixed-edge selection does not match the selected one-way span axis; verify the load path and support orientation.');
      }
      if (support === 'simply-supported' && ((axis === 'X' && (supports.xMinus === 'free' || supports.xPlus === 'free')) || (axis === 'Y' && (supports.yMinus === 'free' || supports.yPlus === 'free')))) warnings.push('The selected one-way strip idealization is simply supported, but one span-end boundary is marked free. The support model and load path are inconsistent.');
      if (rib) warnings.push('Ribbed slab is designed as a conservative isolated rib strip with the web width used in flexure; flange compression contribution, rib torsion, transverse ribs, diaphragm action and detailed rib shear require further verification.');
      if (r.distribution && !r.temperature?.enabled) warnings.push('The distribution reinforcement input is checked for minimum steel and spacing as transverse reinforcement; confirm code-specific detailing and bar placement.');
      edgeLoads = edgeLineLoads(slab, wu, 'one-way', span.x, span.y);
    } else {
      const supported = slab.supports && slab.supports.allEdgesSupported !== false;
      const restraintFactor = supports.twoWayEdgeCondition === 'restrained' ? .70 : 1;
      const Mshort = coeff.alphaShort * restraintFactor * wu * (short / 1000) ** 2;
      const Mlong = coeff.alphaLong * restraintFactor * wu * (short / 1000) ** 2;
      const xIsShort = span.x <= span.y;
      const Mx = xIsShort ? Mshort : Mlong;
      const My = xIsShort ? Mlong : Mshort;
      const bx = isRib ? n(g.ribWidth, 125) : 1000;
      const by = isRib ? n(g.ribWidth, 125) : 1000;
      const sx = isRib ? n(g.ribSpacingX || g.ribSpacing, 600) / 1000 : 1;
      const sy = isRib ? n(g.ribSpacingY || g.ribSpacing, 600) / 1000 : 1;
      const mx = steelCheck('Main X reinforcement', 'X', Mx * sx, bx, D, dX, slab, r.mainX, 'main');
      const my = steelCheck('Main Y reinforcement', 'Y', My * sy, by, D, dY, slab, r.mainY, 'main');
      if (isRib) { mx.requiredAstPerRib = mx.requiredAst; mx.providedAstPerRib = mx.providedAst; my.requiredAstPerRib = my.requiredAst; my.providedAstPerRib = my.providedAst; }
      sections.push(mx, my); checks.push(...mx.checks, ...my.checks);
      moments = { mode, Mx: round(Mx, 3), My: round(My, 3), alphaX: round(xIsShort ? coeff.alphaShort : coeff.alphaLong, 4), alphaY: round(xIsShort ? coeff.alphaLong : coeff.alphaShort, 4), ratio: round(ratio, 3), restraintFactor, spanShort: short, spanLong: long };
      const deflectionRatio = short / Math.min(dX, dY);
      checks.push({ label: 'Basic two-way span/depth screen', status: deflectionRatio <= 32 ? 'pass' : 'review', demand: round(deflectionRatio, 2), capacity: 32, unit: 'ratio', note: 'Preliminary short-span screen only. Two-way plate deflection, cracking, creep and restraint are not explicitly solved.' });
      const freeEdges = ['xMinus','xPlus','yMinus','yPlus'].filter(edge => supports[edge] === 'free');
      if (!supported || freeEdges.length) warnings.push(`Panel has unsupported/free edges (${freeEdges.join(', ') || 'support flag'}); the two-way coefficient method used here assumes four supported edges. Use validated support conditions or a specialist plate analysis.`);
      if (ratio > 2 && ['solid-two-way','flat-plate','flat-slab','waffle'].includes(slab.profileType)) warnings.push('The selected two-way slab system has an effective aspect ratio greater than 2; verify whether one-way action or a different structural model governs.');
      if (slab.profileType === 'waffle') warnings.push('Waffle slab design uses an orthogonal rib-strip approximation with the IS 456 two-way slab coefficient basis. Full waffle grillage/shell stiffness, torsion and rib intersections are not solved.');
      if (slab.profileType === 'flat-plate' || slab.profileType === 'flat-slab') {
        const punching = punchingCheck(slab, D, Math.min(dX, dY), fx);
        checks.push(punching);
        if (punching.status === 'not-assessed') warnings.push('Punching shear was not assessed because column reaction and column dimensions are not entered for this panel.');
      }
      if (supports.twoWayEdgeCondition === 'restrained') warnings.push('Restrained-edge negative moments and positive-moment reduction are represented by a simplified coefficient factor, not a complete continuous-panel moment distribution.');
      edgeLoads = edgeLineLoads(slab, wu, 'two-way', span.x, span.y);
    }
    if (n(g.openingArea) > 0) warnings.push('Opening is represented only by a total area value and schematic square in the drawing. Opening location, shape, trimming bars, local stress concentration and reduced stiffness are not modelled.');
    const result = {
      status: checks.some(c => c.status === 'fail') ? 'checks-failed' : 'review-required',
      reviewRequired: true, designCode: 'IS 456:2000', profileType: slab.profileType,
      analysisMethod: mode === 'two-way' ? 'IS 456 Annex D coefficient / orthogonal strip method' : 'one-way simply-supported / continuous strip method',
      effectiveSpans: { x: round(span.x), y: round(span.y), clearX: round(span.clearX), clearY: round(span.clearY), dX: round(dX), dY: round(dY) },
      loads, moments, sections, checks, edgeLoads,
      punching: checks.find(c => c.label === 'Punching shear at column perimeter') || null,
      warnings: warnings.concat([
        'This is a slab panel strip/coefficient design, not a general 2D plate/shell finite-element analysis. Verify panel geometry, restraint, continuity, openings, support stiffness and load path before design adoption.',
        'The coefficient table is a discrete interpolated simply-supported Annex D-style table; restrained/continuous edge behaviour is simplified. Confirm against the governing code table and actual edge conditions.',
        'One-way shear and deflection results are screening calculations; use final code tables, modification factors, cracked-section stiffness, creep/shrinkage and long-term load duration for final checks.',
        'Punching screening is only available for entered column reactions and one interior column; unbalanced moment transfer, edge/corner columns, drop panel perimeter changes, shear reinforcement and moment transfer are not fully implemented.',
      ]),
      governingCombination: loads.governing.name,
      generatedAt: new Date().toISOString(),
    };
    result.utilization = maxUtilization(result);
    return result;
  }
  function punchingCheck(slab, overallDepth, d, fckVal) {
    const g = slab.geometry || {}, s = slab.supports || {};
    const reaction = n(s.columnReaction, n(g.columnReaction));
    const cx = n(s.columnSizeX, n(g.columnSizeX, 450)), cy = n(s.columnSizeY, n(g.columnSizeY, 450));
    if (!(reaction > 0 && cx > 0 && cy > 0)) return { label: 'Punching shear at column perimeter', status: 'not-assessed', demand: null, capacity: null, unit: 'N/mm²', note: 'Enter a governing column reaction and column dimensions.' };
    const dropDepth = slab.profileType === 'flat-slab' && s.dropPanelProvided ? Math.max(overallDepth, n(g.dropPanelThickness, overallDepth)) : overallDepth;
    const dd = Math.max(d, dropDepth - n(slab.detailing.clearCover, 20) - n(slab.reinforcement.mainX.diameter, 10) / 2);
    const perimeter = 2 * (cx + cy + 2 * dd);
    const vu = Math.max(0, reaction * 1000 - n(s.columnLoadInsidePerimeter, 0) * 1000);
    const tau = vu / (perimeter * dd);
    const capacity = .25 * Math.sqrt(fckVal);
    return { label: 'Punching shear at column perimeter', status: tau <= capacity ? 'pass' : 'fail', demand: round(tau, 3), capacity: round(capacity, 3), unit: 'N/mm²', reaction: round(reaction, 2), criticalPerimeter: round(perimeter), effectiveDepth: round(dd), note: 'Interior-column perimeter screening only; unbalanced moment and edge/corner conditions require separate checks.' };
  }
  function maxUtilization(result) {
    const ratios = (result.checks || []).filter(c => Number(c.capacity) > 0 && Number.isFinite(Number(c.demand))).map(c => Number(c.demand) / Number(c.capacity));
    return ratios.length ? round(Math.max(...ratios), 3) : 0;
  }
  function analyse(slab) {
    validate(slab);
    const span = effectiveSpans(slab), loads = actionLoads(slab), mode = actionType(slab, Math.max(span.x, span.y) / Math.min(span.x, span.y));
    const service = loads.serviceLoad, wu = loads.governing.value;
    const edgeLoads = edgeLineLoads(slab, wu, mode, span.x, span.y);
    const totalArea = span.x * span.y / 1e6;
    const totalService = service * totalArea, totalFactored = wu * totalArea;
    return {
      method: 'orthogonal strip / coefficient load take-down', mode, loads,
      panel: { spanX: round(span.x), spanY: round(span.y), aspectRatio: round(Math.max(span.x, span.y) / Math.min(span.x, span.y), 3), areaM2: round(totalArea, 3) },
      totalServiceLoad: round(totalService, 3), totalFactoredLoad: round(totalFactored, 3),
      edgeLoads, generatedAt: new Date().toISOString(),
      warnings: ['Two-way edge line loads are idealised from 45-degree tributary geometry. Validate each edge support and beam connectivity before transfer.', 'The calculated edge loads are proposals only; they are not automatically applied to Beam Design until explicitly transferred.'],
    };
  }
  global.App = global.App || {};
  global.App.SlabAnalysis = { validate, selfWeight, effectiveSpans, actionLoads, actionType, coefficient, analyse, design, requiredAst, providedAst, punchingCheck };
})(window);
