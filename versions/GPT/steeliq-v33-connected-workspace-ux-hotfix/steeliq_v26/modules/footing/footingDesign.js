/**
 * FootingDesign — transparent preliminary RC foundation checks.
 *
 * Implemented scope: isolated pad bearing pressure with biaxial eccentricity,
 * ULS cantilever flexure, one-way shear, punching shear, reinforcement limits,
 * bearing at column/pedestal interface, sliding screen and pile reaction
 * distribution for symmetric pile groups. Combined/strip foundations receive
 * simplified strip checks; raft and pile-cap structural design are flagged for
 * specialist analysis (plate/soil springs or strut-and-tie) rather than being
 * represented as fully designed.
 *
 * Design basis: IS 456:2000 (Sixth Amendment, 2024) selected checks only.
 */
(function (global) {
  'use strict';
  const areaBar = d => Math.PI * Number(d) * Number(d) / 4;
  const num = (v, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const grade = (v, prefix, fallback) => Math.max(1, parseFloat(String(v || '').replace(/[^0-9.]/g, '')) || fallback || (prefix === 'M' ? 25 : 500));
  const status = (ok) => ok ? 'pass' : 'fail';
  const round = (v, dp=3) => Number.isFinite(v) ? Number(v.toFixed(dp)) : null;

  function actionTotals(footing, factorMap) {
    const cases = footing.loads && footing.loads.cases || [];
    const factors = factorMap || {};
    return cases.reduce((a, c) => {
      const f = factorMap == null ? 1 : (factors[c.type] == null ? 0 : Number(factors[c.type]));
      const cols = Array.isArray(c.columns) ? c.columns : [];
      const hasColumnActions = cols.some(x => ['axial','mx','my'].some(k => Math.abs(num(x[k])) > 1e-9));
      if (hasColumnActions) {
        cols.forEach(col => {
          const p = num(col.axial);
          const g = footing.geometry || {};
          const y = col.positionIndex == null ? num(col.y) : (Number(col.positionIndex)===0 ? -1 : 1) * num(g.supportSpacing,2600) / 2;
          a.P += p * f;
          // Local column moments plus the moment from the column's plan eccentricity.
          a.Mx += (num(col.mx) + p * y / 1000) * f;
          a.My += (num(col.my) + p * num(col.x) / 1000) * f;
        });
      } else {
        const p = num(c.axial), g = footing.geometry || {};
        // For an isolated pad, vertical column action at an offset pedestal
        // generates base moments about the orthogonal global axes.
        const offsetX = num(g.columnOffsetX), offsetY = num(g.columnOffsetY);
        a.P += p * f;
        a.Mx += (num(c.mx) + (p * offsetY / 1000)) * f;
        a.My += (num(c.my) + (p * offsetX / 1000)) * f;
      }
      a.Hx += num(c.hx) * f; a.Hy += num(c.hy) * f;
      return a;
    }, {P:0,Mx:0,My:0,Hx:0,Hy:0});
  }

  function geometry(footing) {
    const g = footing.geometry || {};
    const B = num(g.widthX), L = num(g.widthY), D = num(g.thickness);
    if (!(B > 0 && L > 0 && D > 0)) throw new Error('Footing plan dimensions and thickness must be positive.');
    const pX = num(g.columnX, 300), pY = num(g.columnY, 450), family = footing.profileType || 'isolated-rectangular';
    const needsPedestal = ['isolated-square','isolated-rectangular','isolated-sloped','isolated-stepped','pile-cap'].includes(family);
    if (needsPedestal && !(pX > 0 && pY > 0 && pX < B && pY < L)) throw new Error('Column/pedestal dimensions must be positive and smaller than the footing plan dimensions.');
    if (needsPedestal && (Math.abs(num(g.columnOffsetX)) + pX/2 > B/2 || Math.abs(num(g.columnOffsetY)) + pY/2 > L/2)) throw new Error('Column/pedestal falls outside the footing footprint.');
    if (family.startsWith('combined-')) {
      const spacing = num(g.supportSpacing, 2600);
      if (spacing <= 0 || spacing + pY > L) throw new Error('Combined footing support spacing and column width must fit within the overall length.');
    }
    if (family === 'isolated-sloped') {
      const tx=num(g.topWidthX,600),ty=num(g.topWidthY,600),edge=num(g.edgeThickness,250);
      if (!(tx>0&&ty>0&&tx<B&&ty<L&&edge>0&&edge<D)) throw new Error('Sloped footing top dimensions must be smaller than the base, and edge thickness must be positive and less than total depth.');
    }
    if (family === 'isolated-stepped') {
      const sx=num(g.stepWidthX,1500),sy=num(g.stepWidthY,1500),sh=num(g.stepThickness,250);
      if (!(sx>0&&sy>0&&sx<B&&sy<L&&sh>0&&sh<D)) throw new Error('Stepped footing upper step dimensions and thickness must be positive and smaller than the base dimensions and total depth.');
    }
    if (family === 'pile-cap') {
      const count=Math.round(num(g.pileCount,4)),dia=num(g.pileDiameter,450);
      if (count<2||count>9||!(dia>0)) throw new Error('Pile-cap reaction screening supports 2–9 piles with a positive pile diameter.');
      if (dia>=Math.min(B,L)) throw new Error('Pile diameter must be smaller than both pile-cap plan dimensions.');
    }
    if (family === 'strip' && !(num(g.wallThickness,250)>0&&num(g.wallThickness,250)<B)) throw new Error('Strip footing wall width must be positive and less than the strip width.');
    let metrics = { planArea:B*L, volume:B*L*D, approximate:false };
    if (global.App.StructuralTypes && global.App.StructuralTypes.footingMetrics) metrics = global.App.StructuralTypes.footingMetrics({
      type:'footing', profileType:family, widthX:B, widthY:L, thickness:D, sectionParameters:g
    });
    const planArea = num(metrics.planArea, B*L), volume = num(metrics.volume, planArea*D);
    if (!(planArea > 0 && volume > 0)) throw new Error('Footing profile produces invalid contact area or concrete volume.');
    return {B,L,D,pX,pY,cx:num(g.columnOffsetX),cy:num(g.columnOffsetY),area:planArea/1e6,planArea,volume:volume/1e9,volumeMm3:volume,approximate:!!metrics.approximate||['combined-trapezoidal','combined-rectangular','strip','raft','pile-cap'].includes(family),family};
  }

  function selfWeight(footing, geo) {
    if (!(footing.loads && footing.loads.includeSelfWeight)) return 0;
    const unit = num(footing.materials && footing.materials.unitWeight,25);
    // kN = m³ × kN/m³. Additional soil overburden is handled separately below.
    return geo.volume * unit;
  }

  function soilOverburden(footing, geo) {
    const soil = footing.soil || {};
    const depth = Math.max(0,num(soil.embedmentDepth,1.5));
    const gw = Math.max(0,num(soil.groundwaterDepth,10));
    const gamma = Math.max(0,num(soil.soilUnitWeight,18));
    // Layered effective overburden: unsaturated portion above the water table
    // uses the entered bulk unit weight; the submerged portion uses gamma'.
    const unsaturatedDepth = Math.min(depth, gw);
    const saturatedDepth = Math.max(0, depth - gw);
    const submergedGamma = Math.max(0, gamma - 9.81);
    const surcharge = Math.max(0,num(soil.surcharge));
    return Math.max(0, (gamma * unsaturatedDepth + submergedGamma * saturatedDepth + surcharge) * geo.area);
  }

  function bearing(footing, geo, a, service=true) {
    const soil = footing.soil || {};
    const P = a.P + selfWeight(footing,geo) + soilOverburden(footing,geo);
    const Mx = a.Mx + a.Hy * num(soil.embedmentDepth,1.5);
    const My = a.My + a.Hx * num(soil.embedmentDepth,1.5);
    const q0 = P / geo.area;
    // Rectangular contact-plane gradients; trapezoidal footprints are flagged approximate.
    // For rectangular axes: My varies pressure over B (X), Mx varies it over L (Y).
    const qx = 6 * My / ((geo.L/1000) * Math.pow(geo.B/1000,2));
    const qy = 6 * Mx / ((geo.B/1000) * Math.pow(geo.L/1000,2));
    // A(-X,-Y), B(+X,-Y), C(+X,+Y), D(-X,+Y) — same order as plan outline.
    const q = [q0-qx-qy,q0+qx-qy,q0+qx+qy,q0-qx+qy];
    const allowable = num(soil.allowableBearingPressure,200);
    const grossOrNet = soil.bearingBasis === 'net' ? 'net' : 'gross';
    const overburdenPressure = geo.area > 0 ? soilOverburden(footing,geo) / geo.area : 0;
    const checked = grossOrNet === 'net' ? q.map(v => v - overburdenPressure) : q;
    const qmax = Math.max(...checked), qmin = Math.min(...checked);
    const eccentricityX = P ? My/P : Infinity;
    const eccentricityY = P ? Mx/P : Infinity;
    const kernX = geo.B/6, kernY = geo.L/6;
    return {P,Mx,My,q0,qx,qy,approximate:!!geo.approximate,cornerPressures:q.map(v=>round(v,3)),checkedCornerPressures:checked.map(v=>round(v,3)),overburdenPressure:round(overburdenPressure,3),qmax:round(qmax,3),qmin:round(qmin,3),allowable,utilization:allowable>0?qmax/allowable:Infinity,grossOrNet,eccentricityX:round(eccentricityX*1000,2),eccentricityY:round(eccentricityY*1000,2),fullContact:qmin>=-1e-8,withinSbc:qmax<=allowable,withinKern:Math.abs(eccentricityX)<=kernX&&Math.abs(eccentricityY)<=kernY};
  }

  function combinations(footing) {
    const types = new Set((footing.loads && footing.loads.cases || []).map(c=>c.type));
    const out = [];
    const add = (name, map) => { if (Object.keys(map).some(k=>types.has(k))) out.push({name,actions:actionTotals(footing,map),factors:Object.assign({},map)}); };
    const addPlusMinus = (baseName, base, variable) => {
      if (!types.has(variable)) return;
      const positive=Object.assign({},base,{[variable]:1.5});
      const negative=Object.assign({},base,{[variable]:-1.5});
      add(`${baseName} + 1.5${variable}`,positive);
      add(`${baseName} − 1.5${variable}`,negative);
    };
    add('1.5(DL + LL)',{DL:1.5,LL:1.5});
    addPlusMinus('1.2(DL + LL)',{DL:1.2,LL:1.2},'WL');
    addPlusMinus('1.2(DL + LL)',{DL:1.2,LL:1.2},'EL');
    addPlusMinus('1.2(DL + LL)',{DL:1.2,LL:1.2},'EQ');
    addPlusMinus('1.5DL', {DL:1.5}, 'WL');
    addPlusMinus('1.5DL', {DL:1.5}, 'EL');
    addPlusMinus('1.5DL', {DL:1.5}, 'EQ');
    addPlusMinus('0.9DL', {DL:.9}, 'WL');
    addPlusMinus('0.9DL', {DL:.9}, 'EL');
    addPlusMinus('0.9DL', {DL:.9}, 'EQ');
    if (!out.length) out.push({name:'1.5(DL + LL)',actions:actionTotals(footing,{DL:1.5,LL:1.5}),factors:{DL:1.5,LL:1.5}});
    return out;
  }

  function solveAst(momentKnmPerM, d, fck, fy) {
    if (!(momentKnmPerM > 0)) return {Ast:0,xu:0,capacity:0,adequate:true};
    const b=1000, Mu=momentKnmPerM*1e6, xuMax=.46*d;
    const capacity=.36*fck*b*xuMax*(d-.42*xuMax)/1e6;
    if (momentKnmPerM > capacity) return {Ast:null,xu:xuMax,capacity,adequate:false};
    let lo=0,hi=xuMax;
    for(let i=0;i<80;i++){const x=(lo+hi)/2;const m=.36*fck*b*x*(d-.42*x);if(m<Mu)lo=x;else hi=x;}
    const xu=(lo+hi)/2, Ast=.36*fck*b*xu/(.87*fy);
    return {Ast,xu,capacity,adequate:true};
  }
  function minAst(b, d, fy) { return (fy >= 415 ? .12 : .15) * b * d / 100; }


  function suggestBarLayout(requiredAst, effectiveDepth, aggregateSize=20) {
    const required=Math.max(0,num(requiredAst));
    if (!(required>0&&effectiveDepth>0)) return null;
    const maxSpacing=Math.floor(Math.min(3*effectiveDepth,300));
    const bars=[10,12,16,20,25,28,32], candidates=[];
    bars.forEach(dia=>{
      const minClear=Math.max(dia,(Number(aggregateSize)||20)+5,20);
      const minSpacing=Math.ceil((dia+minClear)/5)*5;
      for(let spacing=minSpacing;spacing<=maxSpacing;spacing+=5){
        const provided=areaBar(dia)*1000/spacing;
        if(provided+1e-8>=required){
          const kgPerM=dia*dia/162*1000/spacing;
          candidates.push({diameter:dia,spacing,providedAst:provided,maxSpacing,kgPerM,utilization:required/provided});
          break;
        }
      }
    });
    candidates.sort((a,b)=>a.kgPerM-b.kgPerM||a.diameter-b.diameter||b.spacing-a.spacing);
    return candidates[0]||null;
  }

  function designIsolated(footing, geo, factored, service, deadLoadFactor = 1.5) {
    const mat=footing.materials||{}, soil=footing.soil||{}, re=footing.reinforcement||{}, det=footing.detailing||{};
    const fck=grade(mat.concreteGrade,'M',25),fy=grade(mat.steelGrade,'Fe',500);
    if (fck<15||fck>40) throw new Error('The implemented punching/one-way shear screening supports M15–M40 only.');
    if (fy>500) throw new Error('The implemented footing reinforcement calculations support Fe250/Fe415/Fe500 only.');
    const cover=num(det.clearCover,50), botX=re.bottomX||{},botY=re.bottomY||{};
    const diaX=num(botX.diameter,12),diaY=num(botY.diameter,12);
    const dX=geo.D-cover-diaX/2,dY=geo.D-cover-diaY/2,d=Math.min(dX,dY);
    if (!(d>0)) throw new Error('Effective footing depth is not positive. Check thickness, cover and bar diameters.');
    const bX=geo.B/1000,bY=geo.L/1000;
    // The longer cantilever projection governs for an eccentric pedestal.
    const aX=Math.max(0,(geo.B-geo.pX)/2+Math.abs(geo.cx))/1000;
    const aY=Math.max(0,(geo.L-geo.pY)/2+Math.abs(geo.cy))/1000;
    const permanentFactor=Math.max(0,num(deadLoadFactor,1.5));
    const P=factored.P+selfWeight(footing,geo)*permanentFactor+soilOverburden(footing,geo)*permanentFactor;
    const mx=factored.Mx+factored.Hy*num(soil.embedmentDepth,1.5), my=factored.My+factored.Hx*num(soil.embedmentDepth,1.5);
    const q0=P/(bX*bY), qMy=6*my/(bY*bX*bX), qMx=6*mx/(bX*bY*bY);
    const qCorner=[q0-qMy-qMx,q0+qMy-qMx,q0+qMy+qMx,q0-qMy+qMx];
    const qu=Math.max(0,...qCorner);
    const muX=qu*aX*aX/2, muY=qu*aY*aY/2;
    const sx=solveAst(muX,dX,fck,fy),sy=solveAst(muY,dY,fck,fy);
    const minX=minAst(1000,geo.D,fy),minY=minAst(1000,geo.D,fy);
    const providedX=areaBar(diaX)*1000/Math.max(1,num(botX.spacing,150));
    const providedY=areaBar(diaY)*1000/Math.max(1,num(botY.spacing,150));
    const spacingX=num(botX.spacing,150), spacingY=num(botY.spacing,150);
    const maxBarSpacing=Math.min(3*d,300);
    const minClearX=Math.max(diaX,num(mat.aggregateSize,20)+5,20), minClearY=Math.max(diaY,num(mat.aggregateSize,20)+5,20);
    const maxAst=.04*1000*geo.D;
    const oneWay=(q,projection,breadth,eff,steelArea)=>{
      const shearDepth=Math.max(0,projection-eff/1000);
      const V=q*shearDepth*breadth;
      const stress=V*1000/(breadth*1000*eff);
      const pt=100*steelArea/(1000*eff);
      const tc=global.App.BeamDesign?global.App.BeamDesign.tauC(clamp(pt,.15,3),fck):.45;
      const tmax=global.App.BeamDesign?global.App.BeamDesign.tauCMax(fck):3.1;
      return {Vkn:V,tauV:stress,tauC:tc,tauMax:tmax,status:status(stress<=tc+1e-8),criticalDepth:eff};
    };
    const vx=oneWay(qu,aX,bY,dX,providedX),vy=oneWay(qu,aY,bX,dY,providedY);
    const bo=2*((geo.pX+d)+(geo.pY+d));
    const enclosed=(geo.pX+d)*(geo.pY+d)/1e6;
    const punchingVu=Math.max(0,P-qu*enclosed);
    const punchingStress=punchingVu*1000/Math.max(1,bo*d);
    const punchingCapacity=.25*Math.sqrt(fck);
    const columnArea=geo.pX*geo.pY, footingContact=geo.planArea||geo.B*geo.L;
    const bearingStress=Math.max(0,factored.P)*1000/Math.max(1,columnArea);
    const localBearing=.45*fck*Math.sqrt(Math.max(1,footingContact/columnArea));
    const localBearingCap=Math.min(.9*fck,localBearing);
    const H=Math.hypot(factored.Hx,factored.Hy), slidingCapacity=Math.max(0,P)*num(soil.frictionCoefficient,.45);
    const checks=[
      {label:'Service soil bearing pressure',status:status(service.withinSbc),demand:service.qmax,capacity:service.allowable,unit:'kN/m²'},
      {label:'Full-contact / no uplift',status:status(service.fullContact),demand:service.qmin,capacity:0,unit:'kN/m² minimum'},
      {label:'X-direction flexure',status:status(sx.adequate&&providedX>=Math.max(minX,sx.Ast||0)&&providedX<=maxAst),demand:providedX,capacity:Math.max(minX,sx.Ast||0),unit:'mm²/m provided / required'},
      {label:'Y-direction flexure',status:status(sy.adequate&&providedY>=Math.max(minY,sy.Ast||0)&&providedY<=maxAst),demand:providedY,capacity:Math.max(minY,sy.Ast||0),unit:'mm²/m provided / required'},
      {label:'Maximum bar spacing X',status:status(spacingX<=maxBarSpacing),demand:spacingX,capacity:maxBarSpacing,unit:'mm c/c'},
      {label:'Maximum bar spacing Y',status:status(spacingY<=maxBarSpacing),demand:spacingY,capacity:maxBarSpacing,unit:'mm c/c'},
      {label:'Minimum clear spacing X',status:status(spacingX-diaX>=minClearX),demand:spacingX-diaX,capacity:minClearX,unit:'mm'},
      {label:'Minimum clear spacing Y',status:status(spacingY-diaY>=minClearY),demand:spacingY-diaY,capacity:minClearY,unit:'mm'},
      {label:'One-way shear X',status:vx.status,demand:vx.tauV,capacity:vx.tauC,unit:'N/mm²'},
      {label:'One-way shear Y',status:vy.status,demand:vy.tauV,capacity:vy.tauC,unit:'N/mm²'},
      {label:'Maximum shear stress X',status:status(vx.tauV<=vx.tauMax),demand:vx.tauV,capacity:vx.tauMax,unit:'N/mm²'},
      {label:'Maximum shear stress Y',status:status(vy.tauV<=vy.tauMax),demand:vy.tauV,capacity:vy.tauMax,unit:'N/mm²'},
      {label:'Punching shear',status:status(punchingStress<=punchingCapacity),demand:punchingStress,capacity:punchingCapacity,unit:'N/mm²'},
      {label:'Column/pedestal bearing',status:status(bearingStress<=localBearingCap),demand:bearingStress,capacity:localBearingCap,unit:'N/mm²'},
      {label:'Sliding screening',status:status(H<=slidingCapacity),demand:H,capacity:slidingCapacity,unit:'kN'},
    ];
    const allPass=checks.every(c=>c.status==='pass');
    const result={status:allPass?'review-required':'checks-failed',screeningStatus:allPass?'all-selected-checks-pass':'one-or-more-selected-checks-fail',reviewRequired:true,designCode:'IS 456:2000',source:'IS 456:2000 selected limit-state checks; Sixth Amendment (2024) basis',geometry:geo,serviceBearing:service,ultimate:{P:round(P),Mx:round(mx),My:round(my),qCorner:qCorner.map(v=>round(v)),qmax:round(qu)},flexure:{x:{projection:aX,moment:round(muX),requiredAst:sx.Ast,providedAst:round(providedX),minimumAst:round(minX),effectiveDepth:dX,capacity:sx.capacity,adequateSection:sx.adequate,suggested:sx.adequate?suggestBarLayout(Math.max(minX,sx.Ast||0),dX,mat.aggregateSize):null},y:{projection:aY,moment:round(muY),requiredAst:sy.Ast,providedAst:round(providedY),minimumAst:round(minY),effectiveDepth:dY,capacity:sy.capacity,adequateSection:sy.adequate,suggested:sy.adequate?suggestBarLayout(Math.max(minY,sy.Ast||0),dY,mat.aggregateSize):null}},oneWayShear:{x:vx,y:vy},punching:{criticalPerimeter:bo,criticalDepth:d,V:round(punchingVu),tau:round(punchingStress),capacity:round(punchingCapacity),status:status(punchingStress<=punchingCapacity)},localBearing:{stress:bearingStress,capacity:localBearingCap,status:status(bearingStress<=localBearingCap)},sliding:{horizontal:H,capacity:slidingCapacity,status:status(H<=slidingCapacity)},checks,maximumBarSpacing:round(maxBarSpacing,1),warnings:[
      'Bearing pressure is calculated using a linear full-contact soil-pressure plane. If qmin is negative, partial-contact nonlinear soil behaviour is not solved; the footing is flagged for redesign/analysis.',
      'One-way shear and punching checks are preliminary critical-section screens. Verify exact IS 456 Clause 31/34 provisions, column/pedestal geometry, openings, moment transfer, edge conditions and shear perimeter truncation.',
      'Flexure is based on cantilever projection from the entered pedestal/column face using peak factored pressure; trapezoidal/non-uniform pressure is conservatively simplified to peak pressure.',
      'Sliding resistance uses base friction only. Passive resistance, uplift, seismic geotechnical provisions, settlement, liquefaction and groundwater uplift are not calculated.',
      'Combined/strip foundations use simplified pressure/strip checks; raft plate-on-soil analysis and pile-cap strut-and-tie design are not implemented.',
      'Development length, dowel anchorage, bar curtailment, punching reinforcement, pedestal design and construction joints require separate checks.',
      'Results are preliminary engineering calculations and are not construction approval. Independent geotechnical and structural verification is mandatory.'
    ]};
    return result;
  }

  function pileLayout(count, B, L, diameter=450, edgeDistance=180) {
    const x=Math.max(0,(B/2)-Math.max(1,diameter)/2-edgeDistance), y=Math.max(0,(L/2)-Math.max(1,diameter)/2-edgeDistance);
    const patterns={
      2:[[-x,0],[x,0]],
      3:[[-x*.7,-y*.55],[x*.7,-y*.55],[0,y*.75]],
      4:[[-x,-y],[x,-y],[x,y],[-x,y]],
      5:[[-x,-y],[x,-y],[x,y],[-x,y],[0,0]],
      6:[[-x,-y],[x,-y],[-x,0],[x,0],[-x,y],[x,y]],
      7:[[-x,-y],[x,-y],[-x,0],[x,0],[-x,y],[x,y],[0,0]],
      8:[[-x,-y],[0,-y],[x,-y],[x,0],[x,y],[0,y],[-x,y],[-x,0]],
      9:[[-x,-y],[0,-y],[x,-y],[-x,0],[0,0],[x,0],[-x,y],[0,y],[x,y]]
    };
    if (patterns[count]) return patterns[count].map(([px,py])=>({x:px,y:py}));
    const points=[];const rows=Math.ceil(count/2);
    for(let i=0;i<count;i++){const r=Math.floor(i/2),c=i%2;points.push({x:c?x:-x,y:rows===1?0:-y+2*y*r/(rows-1)});}
    return points;
  }
  function pileReactions(footing, geo, actions) {
    const g=footing.geometry||{}, count=clamp(Math.round(num(g.pileCount,4)),2,9);
    const pts=pileLayout(count,geo.B,geo.L,num(g.pileDiameter,450),num(g.edgeDistance,180));
    const cx=pts.reduce((s,p)=>s+p.x,0)/pts.length, cy=pts.reduce((s,p)=>s+p.y,0)/pts.length;
    const centred=pts.map(p=>({x:p.x-cx,y:p.y-cy}));
    const sxx=centred.reduce((s,p)=>s+p.x*p.x,0), syy=centred.reduce((s,p)=>s+p.y*p.y,0), sxy=centred.reduce((s,p)=>s+p.x*p.y,0);
    const det=sxx*syy-sxy*sxy;
    const mxNmm=num(actions.Mx)*1000, myNmm=num(actions.My)*1000;
    let ax=0,ay=0;
    if(Math.abs(det)>1e-9){ax=(myNmm*syy-mxNmm*sxy)/det;ay=(mxNmm*sxx-myNmm*sxy)/det;}
    else if(sxx>1e-9&&syy<=1e-9){
      if(Math.abs(mxNmm)>1e-6)throw new Error('The selected two-pile layout cannot resist moment Mx. Rotate or change the pile arrangement.');
      ax=myNmm/sxx;
    } else if(syy>1e-9&&sxx<=1e-9){
      if(Math.abs(myNmm)>1e-6)throw new Error('The selected two-pile layout cannot resist moment My. Rotate or change the pile arrangement.');
      ay=mxNmm/syy;
    } else {
      throw new Error('Pile coordinates are collinear or coincident and cannot provide biaxial moment resistance.');
    }
    const base=num(actions.P)/count;
    const reactions=pts.map((p,i)=>({pile:i+1,x:p.x,y:p.y,reaction:base+ax*centred[i].x+ay*centred[i].y}));
    return reactions;
  }
  function utilization(result){
    const values=[];
    const add=(d,c)=>{const dd=Number(d),cc=Number(c);if(Number.isFinite(dd)&&Number.isFinite(cc)&&cc>0)values.push(dd/cc);};
    if(result.flexure){add(result.flexure.x.requiredAst||0,result.flexure.x.providedAst||0);add(result.flexure.y.requiredAst||0,result.flexure.y.providedAst||0);}
    if(result.oneWayShear){add(result.oneWayShear.x.tauV,result.oneWayShear.x.tauC);add(result.oneWayShear.y.tauV,result.oneWayShear.y.tauC);add(result.oneWayShear.x.tauV,result.oneWayShear.x.tauMax);add(result.oneWayShear.y.tauV,result.oneWayShear.y.tauMax);}
    if(result.punching)add(result.punching.tau,result.punching.capacity);
    if(result.localBearing)add(result.localBearing.stress,result.localBearing.capacity);
    if(result.sliding)add(result.sliding.horizontal,result.sliding.capacity);
    return values.length?Math.max(...values):0;
  }



  function design(footing) {
    if(!footing)throw new Error('Select a footing schedule type first.');
    const code=String(footing.designCode||'');
    if(!code.startsWith('IS 456'))throw new Error(`Footing RC design is implemented for selected IS 456 checks only. ${code} is not supported yet.`);
    const geo=geometry(footing), serviceActions=actionTotals(footing), family=footing.profileType||'isolated-rectangular';
    const service=family==='pile-cap'?{notApplicable:true,reason:'Pile-supported cap; direct soil bearing beneath the cap is not the support mechanism.',qmax:null,qmin:null,allowable:null,utilization:null,approximate:false}:bearing(footing,geo,serviceActions,true);
    const combos=combinations(footing);
    let result;
    if(family==='pile-cap'){
      const all=combos.map(c=>{const deadFactor=Math.max(0,num(c.factors&&c.factors.DL,1.5));return {name:c.name,reactions:pileReactions(footing,geo,{P:c.actions.P+selfWeight(footing,geo)*deadFactor+soilOverburden(footing,geo)*deadFactor,Mx:c.actions.Mx+c.actions.Hy*num(footing.soil&&footing.soil.embedmentDepth,1.5),My:c.actions.My+c.actions.Hx*num(footing.soil&&footing.soil.embedmentDepth,1.5)})};});
      const capC=num(footing.soil&&footing.soil.allowablePileCompression,600),capT=num(footing.soil&&footing.soil.allowablePileTension,0),count=Math.max(2,Math.min(9,Math.round(num(footing.geometry.pileCount,4))));
      const reactions=Array.from({length:count},(_,i)=>{const vals=all.map(c=>c.reactions[i]&&c.reactions[i].reaction||0);return {pile:i+1,x:all[0].reactions[i].x,y:all[0].reactions[i].y,maxCompression:Math.max(...vals),maxTension:Math.max(0,-Math.min(...vals))};});
      const checks=reactions.flatMap(r=>[{label:`Pile ${r.pile} maximum compression`,status:status(r.maxCompression<=capC),demand:r.maxCompression,capacity:capC,unit:'kN'},{label:`Pile ${r.pile} maximum tension`,status:status(r.maxTension<=capT),demand:r.maxTension,capacity:capT,unit:'kN'}]);
      result={status:checks.every(c=>c.status==='pass')?'review-required':'checks-failed',screeningStatus:checks.every(c=>c.status==='pass')?'all-pile-capacity-screens-pass':'one-or-more-pile-capacity-screens-fail',reviewRequired:true,designCode:'IS 456:2000',family,geometry:geo,serviceBearing:service,pileReactions:reactions,combinationPileReactions:all,checks,maximumBarSpacing:null,warnings:['Pile reactions use rigid-cap elastic distribution with the generated symmetric pile coordinates and include biaxial moments through a centroidal inertia solution. Confirm the actual pile layout, group effects, pile stiffness, lateral loads, tension capacity, settlement and geotechnical resistance.','Pile-cap strut-and-tie design, nodal-zone checks, anchorage, deep-beam shear and full flexure/shear design are not implemented. Do not treat the pile-cap schedule as designed.']};
    } else if (['raft','combined-rectangular','combined-trapezoidal','strip'].includes(family)) {
      const familyNotes = {
        'raft':['Raft foundation is screened using the entered total actions and a linear contact-pressure plane only. A plate/shell mesh on soil springs, column-strip moments, punching at each support, settlement and differential settlement are not calculated.'],
        'combined-rectangular':['Combined footing service pressure is screened using the entered column actions and plan contact area. Longitudinal footing-beam analysis, variable-width pressure redistribution, transverse flexure/shear strips and support-specific anchorage are not calculated.'],
        'combined-trapezoidal':['Trapezoidal contact area is used for self-weight and average pressure, but biaxial corner pressure gradients use an equivalent rectangular reference. A centroid/pressure-plane solution and full longitudinal/transverse design are required.'],
        'strip':['Strip footing is screened for contact pressure only. Continuous wall/column line loads, longitudinal soil reaction, transverse cantilever flexure, one-way shear and settlement must be modelled explicitly before design.']
      };
      const checks=[{label:'Service soil bearing pressure (screen)',status:status(service.withinSbc),demand:service.qmax,capacity:service.allowable,unit:'kN/m²'},{label:'Full-contact / no uplift (screen)',status:status(service.fullContact),demand:service.qmin,capacity:0,unit:'kN/m² minimum'}];
      result={status:checks.every(c=>c.status==='pass')?'review-required':'checks-failed',screeningStatus:checks.every(c=>c.status==='pass')?'all-selected-pressure-screens-pass':'one-or-more-pressure-screens-fail',reviewRequired:true,designCode:'IS 456:2000',family,geometry:geo,serviceBearing:service,checks,warnings:familyNotes[family]};
      if(family==='combined-rectangular'||family==='combined-trapezoidal')result.supportActions=(footing.loads.cases||[]).map(c=>({case:c.label,columns:(c.columns||[]).map(x=>({label:x.label,x:x.x,y:x.y,axial:x.axial,mx:x.mx,my:x.my}))}));
      if(family==='raft')result.warnings.push('Raft mesh generation, soil spring iteration and nonlinear contact analysis are future solver work.');
    } else {
      const screens=combos.map(c=>({name:c.name,actions:c.actions,screen:designIsolated(footing,geo,c.actions,service,num(c.factors&&c.factors.DL,1.5))}));
      screens.forEach(x=>{x.utilization=utilization(x.screen);});
      const governing=screens.reduce((a,b)=>!a||b.utilization>a.utilization?b:a,null);
      result=governing?governing.screen:designIsolated(footing,geo,serviceActions,service);
      result.governingCombination=governing?governing.name:'No combination';
      result.governingUtilization=governing?round(governing.utilization,3):null;
      result.combinationEnvelope=screens.map(x=>({name:x.name,utilization:round(x.utilization,3),status:x.screen.status,P:round(x.actions.P),Mx:round(x.actions.Mx),My:round(x.actions.My)}));
      if (family==='isolated-sloped'||family==='isolated-stepped') {
        result.status = result.checks.every(c=>c.status==='pass') ? 'review-required' : 'checks-failed';
        result.warnings.push('Sloped/stepped profile volume is computed from its actual profile, but section-dependent effective depth, transition-region flexure, local shear and bar anchorage are not fully integrated. Treat these checks as preliminary only.');
      }
    }
    result.family=family;result.governingCombination=result.governingCombination||combos[0]?.name||'No combination';result.combinations=combos.map(c=>({name:c.name,P:round(c.actions.P),Mx:round(c.actions.Mx),My:round(c.actions.My),Hx:round(c.actions.Hx),Hy:round(c.actions.Hy)}));
    result.generatedAt=new Date().toISOString();return result;
  }

  global.App=global.App||{};
  global.App.FootingDesign={design,geometry,actionTotals,combinations,bearing,soilOverburden,pileReactions,pileLayout,solveAst,barArea:areaBar,minAst,suggestBarLayout};
})(window);
