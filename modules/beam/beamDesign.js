/**
 * BeamDesign — preliminary reinforced-concrete beam checks for IS 456:2000.
 *
 * Scope: flexure (singly reinforced rectangular/flanged section), shear,
 * minimum/maximum longitudinal steel, stirrup spacing, side-face steel trigger,
 * and a gross-section short-term deflection screen. This is not a full frame,
 * torsion, deep-beam, seismic-ductile, crack-width or long-term deflection design.
 */
(function (global) {
  'use strict';

  const A = global.App;
  const LIMITING_XU_D = { 250: 0.53, 415: 0.48, 500: 0.46, 550: 0.46, 600: 0.46 };
  const PT = [0.15,0.25,0.50,0.75,1.00,1.25,1.50,1.75,2.00,2.25,2.50,2.75,3.00];
  const TAUC = {
    15:[.28,.35,.46,.54,.60,.64,.68,.71,.71,.71,.71,.71,.71],
    20:[.28,.36,.48,.56,.62,.67,.72,.75,.79,.81,.82,.82,.82],
    25:[.29,.36,.49,.57,.64,.70,.74,.78,.82,.85,.88,.90,.92],
    30:[.29,.37,.50,.59,.66,.71,.76,.80,.84,.88,.91,.94,.96],
    35:[.29,.37,.50,.59,.67,.73,.78,.82,.86,.90,.93,.96,.99],
    40:[.30,.38,.51,.60,.68,.74,.79,.84,.88,.92,.95,.98,1.01],
  };
  const TAUC_MAX = { 15:2.5,20:2.8,25:3.1,30:3.5,35:3.7,40:4.0 };
  const BAR_DIAMETERS = [10,12,16,20,25,28,32,36,40];
  const area = (d) => Math.PI*d*d/4;
  const num = (v, fallback=0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  const grade = (s, prefix) => Math.max(1, parseFloat(String(s || '').replace(/[^0-9.]/g,'')) || (prefix === 'M' ? 25 : 500));
  const fyLim = (fy) => Math.min(415, fy); // IS 456 shear reinforcement stress cap.

  function interp(x, xs, ys) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length-1]) return ys[ys.length-1];
    for (let i=0;i<xs.length-1;i++) if (x<=xs[i+1]) {
      const t=(x-xs[i])/(xs[i+1]-xs[i]); return ys[i]+t*(ys[i+1]-ys[i]);
    }
    return ys[ys.length-1];
  }
  function tauC(pt, fck) {
    const concreteGrades=[15,20,25,30,35,40];
    const low=Math.max(15,Math.min(40,fck));
    const byGrade=concreteGrades.map((g)=>interp(pt,PT,TAUC[g]));
    return interp(low,concreteGrades,byGrade);
  }
  function tauCMax(fck) {
    return interp(Math.max(15,Math.min(40,fck)),[15,20,25,30,35,40],[2.5,2.8,3.1,3.5,3.7,4.0]);
  }
  function effectiveDepth(D, cover, stirrupDia, mainDia) {
    return D - cover - stirrupDia - mainDia/2;
  }
  function sectionForBending(beam, compressionFace) {
    const g=beam.geometry||{}, p=g.sectionParameters||{}, type=beam.profileType||beam.type||'rectangular';
    const props=A.BeamAnalysis.sectionProperties(beam);
    const bw=Math.max(1,num(p.webWidth||p.width||props.webWidth,230));
    const D=Math.max(1,num(p.depth||props.depth,450));
    const df=Math.max(0,num(p.flangeThickness));
    let bf=bw, flange=false;
    if (type==='t-beam'||type==='l-beam') flange=(compressionFace==='top');
    if (type==='inverted-t') flange=(compressionFace==='bottom');
    if (flange && df>0 && props.flangeWidth>bw) bf=props.flangeWidth;
    return { type,bw,bf,D,df,flange };
  }
  function momentAtXu(xu, d, s, fck) {
    const {bw,bf,df,flange}=s;
    if (!flange || bf<=bw || df<=0 || xu<=df) {
      const b=flange && bf>bw && xu<=df ? bf : bw;
      const C=0.36*fck*b*xu;
      return { moment:C*(d-0.42*xu), compression:C, xu, b, flangeActive:flange&&xu<=df };
    }
    // Annex G flanged section: web block plus equivalent flange overhang block.
    const Cw=0.36*fck*bw*xu;
    let yf=df;
    if (df/d>0.2) yf=Math.min(df,0.15*xu+0.65*df);
    const Cf=0.45*fck*(bf-bw)*yf;
    const moment=Cw*(d-0.42*xu)+Cf*(d-yf/2);
    return { moment, compression:Cw+Cf, xu, b:bw, flangeActive:true, flangeDepth:yf };
  }
  function flexureCapacity(section, d, fck, fy) {
    const xuRatio=LIMITING_XU_D[Math.min(600,Math.max(250,Math.round(fy/50)*50))] || (fy<=250?.53:fy<=415?.48:.46);
    const xuMax=xuRatio*d;
    const at=momentAtXu(xuMax,d,section,fck);
    return { momentNmm:at.moment, momentKnm:at.moment/1e6, xuMax, xuRatio, compression:at.compression };
  }
  function requiredSteel(muKnm, section, d, fck, fy) {
    const capacity=flexureCapacity(section,d,fck,fy);
    if (muKnm<=0) return { requiredAst:0, xu:0, capacity, adequateSection:true, leverArm:d };
    const target=muKnm*1e6;
    if (target>capacity.momentNmm*1.000001) return { requiredAst:null, xu:capacity.xuMax, capacity, adequateSection:false, excess:muKnm-capacity.momentKnm };
    let lo=0,hi=capacity.xuMax;
    for(let i=0;i<90;i++) { const mid=(lo+hi)/2; if(momentAtXu(mid,d,section,fck).moment<target) lo=mid; else hi=mid; }
    const xu=(lo+hi)/2, block=momentAtXu(xu,d,section,fck);
    return { requiredAst:block.compression/(0.87*fy), xu, capacity, adequateSection:true, leverArm:d-(block.moment?block.moment/block.compression:0) };
  }
  function providedSteel(spec) { return Math.max(0,num(spec&&spec.count))*area(Math.max(0,num(spec&&spec.diameter))); }
  function barFit(width, dia, count, cover, stirrupDia, aggregateSize) {
    const clearWidth=width-2*(cover+stirrupDia);
    const clearBetween=count>1?(clearWidth-count*dia)/(count-1):clearWidth-dia;
    const requiredClear=Math.max(dia,aggregateSize+5,20);
    return { clearWidth,clearBetween,requiredClear,fits:clearWidth>=count*dia+(count-1)*requiredClear };
  }
  function chooseBars(required, width, cover, stirrupDia, aggregateSize, maxSteel) {
    const candidates=[];
    BAR_DIAMETERS.forEach((dia)=>{ for(let count=2;count<=8;count++) {
      const As=count*area(dia), fit=barFit(width,dia,count,cover,stirrupDia,aggregateSize);
      if(As>=required && As<=maxSteel && fit.fits) candidates.push({diameter:dia,count,area:As,fit,excess:As-required});
    }});
    candidates.sort((a,b)=>a.excess-b.excess || b.diameter-a.diameter || a.count-b.count);
    return candidates[0]||null;
  }
  function flexureCheck(beam, result, face) {
    const g=beam.geometry||{}, r=beam.reinforcement||{}, material=beam.materials||{};
    const p=g.sectionParameters||{}; const props=A.BeamAnalysis.sectionProperties(beam);
    const D=num(p.depth||props.depth,450), bw=props.webWidth;
    const cover=num(material.clearCover, num(g.clearCover,30));
    const stirrupDia=num(r.stirrups&&r.stirrups.diameter,8);
    const spec=face==='bottom'?r.bottom:r.top;
    const dia=num(spec&&spec.diameter,16), count=num(spec&&spec.count,2);
    const d=effectiveDepth(D,cover,stirrupDia,dia);
    if(!(d>0)) throw new Error('Effective depth is not positive. Check overall depth, cover, stirrup diameter and main-bar diameter.');
    const fck=grade(material.concreteGrade,'M'), fy=grade(material.steelGrade,'Fe');
    const mu=face==='bottom'?Math.max(0,num(result.envelope.maxPositiveMoment.value)):Math.abs(Math.min(0,num(result.envelope.maxNegativeMoment.value)));
    const compressionFace=face==='bottom'?'top':'bottom';
    const section=sectionForBending(beam,compressionFace);
    const req=requiredSteel(mu,section,d,fck,fy);
    const minAst=0.85*bw*d/fy;
    const maxAst=0.04*props.area;
    const astReq=req.requiredAst==null?null:Math.max(minAst,req.requiredAst);
    const availableWidth=Math.min(section.bf,props.width||bw);
    const chosen=spec&&spec.auto&&astReq!=null?chooseBars(astReq, availableWidth,cover,stirrupDia,num(material.aggregateSize,20),maxAst):null;
    const provided=providedSteel(spec);
    const fit=barFit(availableWidth,dia,count,cover,stirrupDia,num(material.aggregateSize,20));
    const status=!req.adequateSection?'fail':astReq!=null&&provided+1e-6>=astReq&&provided<=maxAst&&fit.fits?'pass':'fail';
    return {
      face,muKnm:mu,d,webWidth:bw,compressionFace,section,requiredAst:astReq,providedAst:provided,minAst,maxAst,
      neutralAxisDepth:req.xu,limitingMomentKnm:req.capacity.momentKnm,adequateSection:req.adequateSection,
      recommendation:chosen,barFit:fit,status,
      checks:[
        {label:`${face==='bottom'?'Sagging':'Hogging'} flexural capacity`,status:req.adequateSection?'pass':'fail',demand:mu,capacity:req.capacity.momentKnm,unit:'kN·m'},
        {label:'Required longitudinal tension steel',status:astReq!=null&&provided+1e-6>=astReq?'pass':'fail',demand:provided,capacity:astReq==null?0:astReq,unit:'mm² provided / required'},
        {label:'Minimum longitudinal steel',status:provided>=minAst?'pass':'fail',demand:provided,capacity:minAst,unit:'mm² minimum'},
        {label:'Maximum longitudinal steel (4% gross)',status:provided<=maxAst?'pass':'fail',demand:provided,capacity:maxAst,unit:'mm² maximum'},
        {label:'Bar arrangement / clear spacing',status:fit.fits?'pass':'fail',demand:fit.clearBetween,capacity:fit.requiredClear,unit:'mm clear'},
      ],
    };
  }
  function shearCheck(beam, result) {
    const p=(beam.geometry||{}).sectionParameters||{}, r=beam.reinforcement||{}, m=beam.materials||{};
    const props=A.BeamAnalysis.sectionProperties(beam), bw=props.webWidth, D=num(p.depth||props.depth,450);
    const cover=num(m.clearCover,30), stir=r.stirrups||{}, dia=num(stir.diameter,8), legs=Math.max(2,num(stir.legs,2));
    const mainDia=num(r.bottom&&r.bottom.diameter,16), d=effectiveDepth(D,cover,dia,mainDia);
    const fck=grade(m.concreteGrade,'M'), fy=grade(m.steelGrade,'Fe');
    const vu=Math.abs(num(result.envelope.maxShear.value));
    const tensionAst=Math.min(providedSteel(r.bottom),providedSteel(r.top));
    const pt=100*tensionAst/Math.max(1,bw*d);
    const tc=tauC(pt,fck), tcmax=tauCMax(fck), tv=vu*1000/Math.max(1,bw*d);
    const Vus=Math.max(0,vu*1000-tc*bw*d);
    const Asv=legs*area(dia), fyst=fyLim(fy);
    const spacingDemand=Vus>0?(0.87*fyst*Asv*d/Vus):Infinity;
    const spacingMinimumSteel=Asv*0.87*fyst/(0.4*bw);
    const spacingCode=Math.min(0.75*d,300,spacingMinimumSteel,spacingDemand);
    const supportSpacing=num(stir.supportSpacing,100), midSpacing=num(stir.midSpacing,150);
    const maxProvide=spacingCode;
    const tooHigh=tv>tcmax+1e-9;
    const spacingValid=supportSpacing>0&&midSpacing>0;
    const status=tooHigh?'fail':spacingValid&&supportSpacing<=maxProvide+1e-6&&midSpacing<=maxProvide+1e-6?'pass':'fail';
    return {
      vuKn:vu,bw,d,pt,tauV:tv,tauC:tc,tauCMax:tcmax,VusRequiredN:Vus,Asv,fyStirrups:fyst,
      spacingDemand,spacingMinimumSteel,maximumSpacing:maxProvide,supportSpacing,midSpacing,tooHigh,
      recommendedSpacing:Math.max(1,Math.floor(maxProvide)),status,
      checks:[
        {label:'Nominal shear stress limit',status:tooHigh?'fail':'pass',demand:tv,capacity:tcmax,unit:'N/mm²'},
        {label:'Support-zone stirrup spacing',status:supportSpacing>0&&supportSpacing<=maxProvide?'pass':'fail',demand:supportSpacing,capacity:maxProvide,unit:'mm maximum'},
        {label:'Mid-span stirrup spacing',status:midSpacing>0&&midSpacing<=maxProvide?'pass':'fail',demand:midSpacing,capacity:maxProvide,unit:'mm maximum'},
      ],
    };
  }
  function deflectionCheck(beam, result) {
    const L=num(result.length||beam.geometry.spanLength), delta=Math.abs(num(result.service&&result.service.maxDeflection&&result.service.maxDeflection.value));
    const divisor=Math.max(1,num(beam.analysis&&beam.analysis.deflectionLimit,250));
    const limit=L/divisor;
    return {span:L,deflection:delta,limit,status:delta<=limit?'pass':'fail',note:'Gross-section, linear-elastic short-term screen only. It is not the full IS 456 long-term deflection calculation with cracking, creep, shrinkage and modification factors.'};
  }
  function design(beam, analysisResult) {
    if(!beam||!analysisResult) throw new Error('Select a beam and run analysis before design.');
    const code=String(beam.designCode||'');
    if(!code.startsWith('IS 456')) throw new Error(`Beam limit-state design is implemented only for IS 456:2000 (including amendments). ${code} is not currently supported for member design.`);
    const fy=grade(beam.materials&&beam.materials.steelGrade,'Fe');
    const fck=grade(beam.materials&&beam.materials.concreteGrade,'M');
    if(fy>500) throw new Error('IS 456 beam design currently supports reinforcement grades up to Fe500. Fe500D/Fe550 ductility and material design provisions need separate verification.');
    if(fck<15||fck>40) throw new Error('The implemented IS 456 shear tables are validated only for concrete grades M15 to M40. Use a supported grade or complete the higher-grade provisions before design.');
    const sectionProps=A.BeamAnalysis.sectionProperties(beam);
    if(sectionProps.invalid) throw new Error('Invalid flanged beam section proportions. Correct the flange/web dimensions before design.');
    const bottom=flexureCheck(beam,analysisResult,'bottom');
    const top=flexureCheck(beam,analysisResult,'top');
    const shear=shearCheck(beam,analysisResult);
    const deflection=deflectionCheck(beam,analysisResult);
    const props=sectionProps;
    const depth=num((beam.geometry.sectionParameters||{}).depth||beam.geometry.depth,450);
    const sideFaceRequired=depth>750;
    const sideFace=beam.reinforcement.sideFace||{};
    const sideDia=num(sideFace.diameter,10), sideSpacing=num(sideFace.spacing,200);
    const sidePitch=Math.max(1,depth-2*num(beam.materials.clearCover,30));
    const sideBarsPerFace=Math.max(0,Math.ceil(sidePitch/Math.max(1,sideSpacing))+1);
    const sideProvided=2*sideBarsPerFace*area(sideDia);
    const sideRequiredAst=0.001*props.webWidth*depth;
    const sideMaxSpacing=Math.min(300,props.webWidth);
    const sideAreaOK=sideProvided+1e-6>=sideRequiredAst;
    const sideSpacingOK=sideSpacing<=sideMaxSpacing;
    const sideFaceOK=!sideFaceRequired || (sideFace.enabled && sideDia>0 && sideSpacing>0 && sideAreaOK && sideSpacingOK);
    const sideFaceChecks=sideFaceRequired?[
      {label:'Side-face longitudinal steel area',status:sideFace.enabled&&sideAreaOK?'pass':'fail',demand:sideProvided,capacity:sideRequiredAst,unit:'mm² total'},
      {label:'Side-face bar spacing',status:sideFace.enabled&&sideSpacingOK?'pass':'fail',demand:sideSpacing,capacity:sideMaxSpacing,unit:'mm maximum'}
    ]:[{label:'Side-face reinforcement trigger',status:'pass',demand:depth,capacity:750,unit:'mm threshold'}];
    const checks=[...bottom.checks,...top.checks,...shear.checks,
      {label:'Gross-section deflection screen',status:deflection.status,demand:deflection.deflection,capacity:deflection.limit,unit:'mm'},
      ...sideFaceChecks];
    const hasFail=checks.some(c=>c.status==='fail');
    return {
      designCode:'IS 456:2000',source:'IS 456:2000, Sixth Amendment (2024) — selected RC beam checks',
      status:hasFail?'review-required':'checks-pass',checks,
      flexure:{bottom,top},shear,deflection,
      sideFace:{required:sideFaceRequired,provided:!!sideFace.enabled,spacing:sideSpacing,areaProvided:sideProvided,areaRequired:sideRequiredAst,maxSpacing:sideMaxSpacing,barsPerFace:sideBarsPerFace,status:sideFaceOK?'pass':'fail'},
      recommendations:{bottom:bottom.recommendation,top:top.recommendation,stirrups:{diameter:num(beam.reinforcement.stirrups.diameter,8),legs:num(beam.reinforcement.stirrups.legs,2),supportSpacing:shear.recommendedSpacing,midSpacing:shear.recommendedSpacing}},
      warnings:[
        'The analysis engine is a one-plane Euler–Bernoulli member solver; it does not analyse the complete building frame or transfer frame forces automatically.',
        'Torsion, axial-force interaction, biaxial bending, deep-beam strut-and-tie action, shear enhancement near supports, moment redistribution, crack width, long-term deflection and full IS 13920 seismic beam detailing are not included.',
        'Flanged-beam effective width is bounded by the input section and a simplified span-based limit; verify support spacing, slab continuity, flange location and IS 456 Clause 23.1 for the actual structure.',
        'A passing screen is not approval for construction. Verify all loads, supports, analysis assumptions, detailing and applicable amendments independently.',
      ],
    };
  }
  function applyRecommendations(beam, result) {
    if(!result||!result.recommendations) throw new Error('Run beam design first.');
    ['bottom','top'].forEach((face)=>{const r=result.recommendations[face];if(r) Object.assign(beam.reinforcement[face],{diameter:r.diameter,count:r.count,auto:false});});
    if(result.recommendations.stirrups) Object.assign(beam.reinforcement.stirrups,result.recommendations.stirrups,{auto:false});
    if(result.sideFace&&result.sideFace.required) beam.reinforcement.sideFace.enabled=true;
    return beam;
  }

  global.App.BeamDesign={design,flexureCheck,shearCheck,deflectionCheck,requiredSteel,momentAtXu,sectionForBending,tauC,tauCMax,barFit,chooseBars,applyRecommendations,barArea:area};
})(window);
