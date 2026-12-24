/**
 * WallDesign — transparent RCC wall member checks.
 * Implemented checks: IS 13920:2016 Cl. 10.1.7–10.1.9 minimum distributed steel,
 * curtain trigger, spacing and bar diameter; Cl. 10.2.1–10.2.3 in-plane shear;
 * IS 456:2000 Table 19 / Table 20; rectangular-section strain compatibility
 * for a screening P-M resistance calculation (IS 456 limit-state stress block).
 * Checks deliberately marked REVIEW are not represented as compliant design.
 */
(function (global) {
  'use strict';
  const num = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  const area = d => Math.PI * d * d / 4;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const steelWeight = (d, lengthMm, count) => (d * d / 162) * (lengthMm / 1000) * count;
  const tablePt = [0.15, 0.25, 0.50, 0.75, 1.00, 1.25, 1.50, 1.75, 2.00, 2.25, 2.50, 2.75, 3.00];
  const table19 = {
    15: [0.28,0.35,0.46,0.54,0.60,0.64,0.68,0.71,0.71,0.71,0.71,0.71,0.71],
    20: [0.28,0.36,0.48,0.56,0.62,0.67,0.72,0.75,0.79,0.81,0.82,0.82,0.82],
    25: [0.29,0.36,0.49,0.57,0.64,0.70,0.74,0.78,0.82,0.85,0.88,0.90,0.92],
    30: [0.29,0.37,0.50,0.59,0.66,0.71,0.76,0.80,0.84,0.88,0.91,0.94,0.96],
    35: [0.29,0.37,0.50,0.59,0.67,0.73,0.78,0.82,0.86,0.90,0.93,0.96,0.99],
    40: [0.30,0.38,0.51,0.60,0.68,0.74,0.79,0.84,0.88,0.92,0.95,0.98,1.01]
  };
  const table20 = { 15:2.5, 20:2.8, 25:3.1, 30:3.5, 35:3.7, 40:4.0 };
  const grades = [15,20,25,30,35,40];
  function interpolate(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    for (let i=1;i<xs.length;i++) if (x <= xs[i]) {
      const r=(x-xs[i-1])/(xs[i]-xs[i-1]); return ys[i-1]+r*(ys[i]-ys[i-1]);
    }
    return ys[ys.length-1];
  }
  function tableGrade(fck) {
    const g = clamp(fck, 15, 40);
    if (g <= 15) return { low:15, high:15, ratio:0 };
    for (let i=1;i<grades.length;i++) if(g<=grades[i]) return {low:grades[i-1],high:grades[i],ratio:(g-grades[i-1])/(grades[i]-grades[i-1])};
    return {low:40,high:40,ratio:0};
  }
  function tauConcrete(pt, fck) {
    const grade=tableGrade(fck), low=interpolate(tablePt,table19[grade.low],Math.max(0.15,pt)), high=interpolate(tablePt,table19[grade.high],Math.max(0.15,pt));
    return low+(high-low)*grade.ratio;
  }
  function tauConcreteMax(fck) {
    const grade=tableGrade(fck); return table20[grade.low]+(table20[grade.high]-table20[grade.low])*grade.ratio;
  }
  function validate(wall) {
    if (!wall) throw new Error('Select or create an RCC wall schedule first.');
    const g=wall.geometry||{},m=wall.materials||{},r=wall.reinforcement||{},d=wall.detailing||{};
    if (!(num(g.length)>0 && num(g.height)>0 && num(g.thickness)>0)) throw new Error('Wall length, height and thickness must all be positive.');
    if (!(num(m.fck)>=20 && num(m.fck)<=40)) throw new Error('The special RCC structural-wall workflow requires at least M20 concrete; Table 19 / 20 lookup is enabled through M40.');
    if (!(num(m.fy)>0 && num(m.fy)<=500)) throw new Error('The implemented wall design routine supports reinforcement yield strength up to 500 MPa.');
    if (!(num(r.vertical&&r.vertical.diameter)>0 && num(r.vertical&&r.vertical.spacing)>0 && num(r.horizontal&&r.horizontal.diameter)>0 && num(r.horizontal&&r.horizontal.spacing)>0)) throw new Error('Vertical and horizontal bar diameters and spacings must be positive.');
    if (!(num(d.clearCover)>=0 && num(d.clearCover)*2<num(g.thickness))) throw new Error('Clear cover must be non-negative and leave room inside the wall thickness.');
    if (r.boundary && r.boundary.enabled) {
      const b=r.boundary, length=num(b.length), bars=Math.round(num(b.barsPerEnd,4)), dia=num(b.diameter), tieDia=num(b.tieDiameter), tieSpacing=num(b.tieSpacing);
      if (!(length>=2*num(d.clearCover) && length<=num(g.length)/2)) throw new Error('Each boundary zone must fit between 2 × clear cover and half the wall length.');
      if (!(bars>=2 && dia>0 && tieDia>0 && tieSpacing>0)) throw new Error('Boundary bars, tie diameter, tie spacing and bar count must be positive (at least two longitudinal bars per end / curtain).');
      if (length-2*num(d.clearCover)<(bars-1)*dia) throw new Error('Boundary zone is too narrow for the configured longitudinal bars and clear cover.');
    }
    const openings=g.openings||[];
    openings.forEach((o,i)=>{
      if (!(num(o.width)>0&&num(o.height)>0&&num(o.x)>=0&&num(o.sill)>=0&&num(o.x)+num(o.width)<=num(g.length)&&num(o.sill)+num(o.height)<=num(g.height))) throw new Error(`Opening ${i+1} must be positive and lie completely inside the wall elevation.`);
      for(let j=0;j<i;j++){const q=openings[j];const overlap=num(o.x)<num(q.x)+num(q.width)&&num(o.x)+num(o.width)>num(q.x)&&num(o.sill)<num(q.sill)+num(q.height)&&num(o.sill)+num(o.height)>num(q.sill);if(overlap)throw new Error(`Opening ${i+1} overlaps Opening ${j+1}. Split or reposition openings before design.`);}
    });
    return true;
  }
  function verticalGridPositions(wall) {
    const g=wall.geometry||{},r=wall.reinforcement||{},d=wall.detailing||{},L=num(g.length),t=num(g.thickness),cover=num(d.clearCover,25),spacing=Math.max(1,num(r.vertical&&r.vertical.spacing,150));
    const edge=r.boundary&&r.boundary.enabled?num(r.boundary.length,2*t):0;
    const start=edge+cover,end=L-edge-cover,span=Math.max(0,end-start),count=Math.max(1,Math.floor(span/spacing)+1);
    if(count===1)return [(start+end)/2];
    const actual=span/(count-1);return Array.from({length:count},(_,i)=>start+i*actual);
  }
  function makeVerticalBars(wall) {
    const g=wall.geometry,r=wall.reinforcement,L=num(g.length),t=num(g.thickness),cover=num(wall.detailing.clearCover),dia=num(r.vertical.diameter),bars=[];
    const edge=r.boundary&&r.boundary.enabled?num(r.boundary.length,2*t):0;
    const curtains=Math.max(1,Math.min(2,Math.round(num(r.curtains,2))));
    verticalGridPositions(wall).forEach(x=>{for(let face=0;face<curtains;face++)bars.push({x,diameter:dia,face,group:'web'});});
    if(edge>0){
      const b=r.boundary,bd=num(b.diameter,16),bc=Math.max(2,Math.round(num(b.barsPerEnd,4)));
      for(let end=0;end<2;end++)for(let i=0;i<bc;i++)for(let face=0;face<curtains;face++)bars.push({x:end===0?cover+(edge-2*cover)*i/Math.max(1,bc-1):L-cover-(edge-2*cover)*i/Math.max(1,bc-1),diameter:bd,face,group:'boundary'});
    }
    return bars;
  }
  function pMResistance(wall, PuKn) {
    const g=wall.geometry,m=wall.materials,L=num(g.length),t=num(g.thickness),fck=num(m.fck),fy=num(m.fy),Es=num(m.Es,200000),bars=makeVerticalBars(wall);
    if (!bars.length) return {capacity:0, neutralAxis:null, axialMatched:false};
    const Ptarget=PuKn*1000;
    function section(xu) {
      const blockDepth=clamp(xu,0,L),Cc=0.36*fck*t*blockDepth;
      let P=Cc, M=Cc*(L/2-0.42*blockDepth);
      bars.forEach(b=>{
        const strain=0.0035*(1-b.x/xu),raw=Es*strain,stress=clamp(raw,-0.87*fy,0.87*fy);
        const netStress=stress-(strain>0?0.45*fck:0),force=area(b.diameter)*netStress;
        P+=force; M+=force*(L/2-b.x);
      });
      return {P,M};
    }
    const lo=Math.max(1,L*1e-5),hi=L*20,steps=700;let prevX=lo,prev=section(lo),roots=[];
    for(let i=1;i<=steps;i++){
      const x=lo+(hi-lo)*i/steps,cur=section(x);
      if((prev.P-Ptarget)*(cur.P-Ptarget)<=0){
        let a=prevX,b=x,fa=prev.P-Ptarget;
        for(let k=0;k<70;k++){const mid=(a+b)/2,fm=section(mid).P-Ptarget;if(Math.abs(fm)<1e-3){a=b=mid;break;}if(fa*fm<=0)b=mid;else{a=mid;fa=fm;}}
        const root=(a+b)/2,sec=section(root);roots.push({capacity:Math.abs(sec.M)/1e6,neutralAxis:root,axialMatched:true});
      }
      prevX=x;prev=cur;
    }
    if(roots.length)return roots.sort((a,b)=>b.capacity-a.capacity)[0];
    const samples=Array.from({length:steps+1},(_,i)=>{const x=lo+(hi-lo)*i/steps,s=section(x);return {x,s};});
    const nearest=samples.reduce((a,b)=>Math.abs(b.s.P-Ptarget)<Math.abs(a.s.P-Ptarget)?b:a,samples[0]);
    return {capacity:Math.abs(nearest.s.M)/1e6,neutralAxis:nearest.x,axialMatched:false,axialError:Math.abs(nearest.s.P-Ptarget)/1000};
  }
  function check(status, title, demand, capacity, unit, message, clause) {
    return { status, title, demand, capacity, unit:unit||'', message:message||'', clause:clause||'' };
  }
  function design(wall) {
    validate(wall);
    const g=wall.geometry,m=wall.materials,r=wall.reinforcement,d=wall.detailing,L=num(g.length),H=num(g.height),t=num(g.thickness),fck=num(m.fck),fy=num(m.fy),
      vDia=num(r.vertical.diameter),vSp=num(r.vertical.spacing),hDia=num(r.horizontal.diameter),hSp=num(r.horizontal.spacing),
      boundary=r.boundary||{},openings=g.openings||[],cover=num(d.clearCover),bars=makeVerticalBars(wall);
    const lambda=H/L,classification=lambda<1?'Squat':lambda<=2?'Intermediate':'Slender';
    const curtainCount=Math.max(1,Math.min(2,Math.round(num(r.curtains,2))));
    const AvPerM=curtainCount*area(vDia)*1000/vSp,AhPerM=curtainCount*area(hDia)*1000/hSp;
    const rhoV=AvPerM/(t*1000),rhoH=AhPerM/(t*1000);
    const minRhoH=0.0025,minRhoVWeb=0.0025;
    const minRhoV=classification==='Squat' ? Math.max(0.0025,0.0025+0.5*(1-lambda)*(rhoH-0.0025)) : minRhoVWeb;
    const maxSpacing=Math.min(L/5,3*t,450),maxDiameter=t/10;
    const minCurtains=t>=200;
    const endBarsPerEnd=Math.max(0,num(boundary.barsPerEnd,4)),endBarDia=num(boundary.diameter,16),endArea=endBarsPerEnd*area(endBarDia);
    const beLength=num(boundary.length,2*t);
    const beRatio=(endArea*curtainCount)/(t*beLength);
    const boundarySteelRatio=boundary.enabled?(2*endBarsPerEnd*curtainCount*area(endBarDia))/(t*L):0;
    const rhoVNetProvided=rhoV+boundarySteelRatio;
    const minRhoVNet=classification==='Squat' ? (rhoV+(t/L)*(0.02-2.5*rhoV)) : 0.0025+0.01375*(t/L);
    const baseChecks=[];
    baseChecks.push(check(rhoV+1e-9>=minRhoVWeb?'pass':'fail','Minimum vertical web reinforcement',rhoV*100,minRhoVWeb*100,'%','Distributed web vertical steel ratio calculated using the selected number of curtains. Boundary steel is assessed separately.','IS 13920:2016 Cl. 10.1.6 / Table 1'));
    baseChecks.push(check(rhoH+1e-9>=minRhoH?'pass':'fail','Minimum horizontal reinforcement',rhoH*100,minRhoH*100,'%','Distributed horizontal steel ratio calculated using the selected number of curtains.','IS 13920:2016 Cl. 10.1.6 / Table 1'));
    baseChecks.push(check(rhoVNetProvided+1e-9>=minRhoVNet?'pass':'fail','Minimum vertical net reinforcement',rhoVNetProvided*100,minRhoVNet*100,'%','Net ratio includes distributed web steel and configured boundary longitudinal steel. The required value follows the wall aspect-ratio category in Table 1.','IS 13920:2016 Table 1'));
    if(classification==='Squat'){
      baseChecks.push(check(rhoV+1e-9>=minRhoV?'pass':'fail','Squat-wall minimum vertical web ratio',rhoV*100,minRhoV*100,'%','Squat-wall vertical minimum is calculated from aspect ratio and the provided horizontal steel ratio.','IS 13920:2016 Table 1'));
      baseChecks.push(check(rhoV<rhoH?'pass':'fail','Squat-wall vertical-to-horizontal steel relationship',rhoV*100,rhoH*100,'%','Table 1 requires provided vertical distributed reinforcement to be less than provided horizontal distributed reinforcement.','IS 13920:2016 Table 1'));
    }
    if(classification==='Slender')baseChecks.push(check('review','Slender-wall horizontal steel expression',rhoH*100,'Table 1 equation','%','The published Table 1 expression for slender-wall horizontal ratio is not auto-solved in this release; an engineer must verify the category-specific equation using the controlled code copy.','IS 13920:2016 Table 1'));
    baseChecks.push(check(t>=150?'pass':'fail','Minimum special-wall thickness',t,150,'mm','Special shear-wall thickness must not be less than 150 mm; fire-resistance and building-specific minimums may govern a larger thickness.','IS 13920:2016 Cl. 10.1.2'));
    baseChecks.push(check(L/t>=4?'pass':'fail','Wall length-to-thickness ratio',L/t,4,'—','Special shear-wall horizontal length to web-thickness ratio must be at least 4.','IS 13920:2016 Cl. 10.1.3'));
    baseChecks.push(check(fck>=20?'pass':'fail','Minimum structural concrete grade',fck,20,'MPa','IS 13920 requires minimum M20 concrete for structural walls; higher grade may be required by building height and exposure.','IS 13920:2016 Cl. 5.2'));
    baseChecks.push(check('review','Seismic-zone / building-height / exposure grade confirmation',m.concreteGrade,'Project inputs','', 'Confirm the required grade for building height and seismic zone (M25 applies to buildings over 15 m in Zones III–V) and the higher grade, if any, required by IS 456 exposure provisions. This module does not collect all project-level inputs for that confirmation.','IS 13920:2016 Cl. 5.2; IS 456:2000'));
    if(boundary.enabled){
      baseChecks.push(check(beRatio<=0.06+1e-9?'pass':'fail','Boundary reinforcement maximum ratio',beRatio*100,6,'%','Boundary longitudinal reinforcement must not exceed 6 percent of the gross boundary-element section.','IS 13920:2016 Cl. 10.4.3'));
    }
    if(classification!=='Squat'){
      if(boundary.enabled){
        baseChecks.push(check(beRatio>=0.008-1e-9&&beRatio<=0.06+1e-9?'pass':'fail','Boundary element longitudinal steel ratio',beRatio*100,'0.8–6.0','%','Boundary-element steel ratio is based on each end-zone gross area and includes configured curtain bars.','IS 13920:2016 Cl. 10.4.3'));
      }else baseChecks.push(check('review','Boundary-element trigger and end bars','Not configured','Engineer decision','','Boundary elements are required by the extreme-fibre stress trigger in Cl. 10.4.1; if not provided, the concentrated end-bar arrangement in Cl. 10.3.3 must be detailed.','IS 13920:2016 Cl. 10.3.3–10.4.1'));
    }
    if(wall.profileType==='core')baseChecks.push(check('review','Core-wall multi-web analysis','Single rectangular leg','Complete core section','','This wall schedule represents one planar wall leg only. A U/L/C-shaped core with coupled webs, flange effective widths and torsional coupling is not designed as a single composite section.','IS 13920:2016 Cl. 10.1.5; global analysis required'));
    baseChecks.push(check(vSp<=maxSpacing+1e-9&&hSp<=maxSpacing+1e-9?'pass':'fail','Maximum reinforcement spacing',Math.max(vSp,hSp),maxSpacing,'mm','Both vertical and horizontal spacing must not exceed the smallest applicable limit.','IS 13920:2016 Cl. 10.1.9'));
    baseChecks.push(check(Math.max(vDia,endBarDia)<=maxDiameter+1e-9?'pass':'fail','Maximum longitudinal bar diameter',Math.max(vDia,endBarDia),maxDiameter,'mm','Largest vertical / longitudinal bar diameter compared with one-tenth of wall thickness. Horizontal bar diameter is scheduled separately.','IS 13920:2016 Cl. 10.1.8'));
    baseChecks.push(check((!minCurtains||curtainCount===2)?'pass':'fail','Reinforcement curtains',curtainCount,minCurtains?2:1,'curtains',minCurtains?'A wall thickness of 200 mm or greater triggers two reinforcement curtains.':'Two curtains are also triggered when factored shear stress exceeds 0.25√fck MPa; this is checked for each load case.','IS 13920:2016 Cl. 10.1.7'));
    if(boundary.enabled){
      baseChecks.push(check(beRatio+1e-9>=0.008?'pass':'fail','Boundary vertical reinforcement ratio',beRatio*100,0.8,'%','Boundary longitudinal steel ratio calculated over each configured boundary zone.','IS 13920:2016 Table 1'));
    } else {
      const four12=4*area(12)/(t*Math.max(1,2*t));
      baseChecks.push(check('review','Wall-end concentrated bars',four12*100,0.8,'%','No boundary cage is configured. Confirm the minimum end-bar arrangement in the governing wall provisions and whether boundary elements are required.','IS 13920:2016 Cl. 10.3.3 / Cl. 10.4'));
    }
    const combinations=(wall.loads.cases||[]).map((load,index)=>{
      const Pu=num(load.Pu),Vu=Math.abs(num(load.Vu)),Mu=Math.abs(num(load.Mu)),Mout=Math.abs(num(load.Mout)),Vout=Math.abs(num(load.Vout));
      const deff=num(g.effectiveDepthRatio,0.8)*L;
      const tauV=Vu*1000/(t*deff);
      // IS 13920 wall shear examples use one-third of total vertical reinforcement for Table 19 pt.
      const pt=Math.max(0.15,(rhoV*100)/3);
      const tauC=tauConcrete(pt,fck),tauMax=tauConcreteMax(fck);
      const shearExcess=Math.max(0,Vu*1000-tauC*t*deff);
      const sReq=shearExcess>0?(0.87*fy*curtainCount*area(hDia)*deff/shearExcess):Infinity;
      const shearRequiredSpacing=Math.min(maxSpacing,sReq);
      const shearStatus=tauV>tauMax?'fail':hSp<=shearRequiredSpacing+1e-9?'pass':'fail';
      const pm=pMResistance(wall,Pu),pmStatus=pm.axialMatched?(Mu>pm.capacity+1e-6?'fail':'review'):'review';
      const curtainsRequired=t>=200||tauV>0.25*Math.sqrt(fck);
      return {
        id:load.id||`case_${index+1}`,label:load.label||`ULS ${index+1}`,combination:load.combination||'',Pu,Vu,Mu,Mout,Vout,tauV,tauC,tauMax,sReq,shearRequiredSpacing,
        shearStatus,pmCapacity:pm.capacity,pmNeutralAxis:pm.neutralAxis,pmAxialMatched:pm.axialMatched,pmAxialError:pm.axialError,pmStatus,curtainsRequired
      };
    });
    const governingShear=combinations.reduce((best,c)=>!best||c.tauV>best.tauV?c:best,null);
    const governingMoment=combinations.reduce((best,c)=>!best||c.Mu>best.Mu?c:best,null);
    const governingOut=combinations.reduce((best,c)=>!best||c.Mout>best.Mout?c:best,null);
    if(governingShear){
      baseChecks.push(check(governingShear.tauV<=governingShear.tauMax?'pass':'fail','In-plane nominal shear stress',governingShear.tauV,governingShear.tauMax,'MPa','Nominal wall shear stress compared with the IS 456 maximum design shear stress; an exceedance requires a larger/reconfigured section.','IS 13920:2016 Cl. 10.2.1–10.2.3; IS 456:2000 Table 20'));
      baseChecks.push(check(combinations.every(c=>c.shearStatus==='pass')?'pass':'fail','Horizontal shear reinforcement spacing',hSp,Math.min(maxSpacing,governingShear.shearRequiredSpacing),'mm','Required spacing is derived from the excess factored in-plane shear using two horizontal curtains.','IS 13920:2016 Cl. 10.2.3'));
      baseChecks.push(check(combinations.every(c=>!c.curtainsRequired||curtainCount===2)?'pass':'fail','Two-curtain demand trigger',curtainCount,combinations.some(c=>c.curtainsRequired)?2:1,'curtains','A second curtain is required at t ≥ 200 mm or when factored shear stress exceeds 0.25√fck.','IS 13920:2016 Cl. 10.1.7'));
    } else {
      baseChecks.push(check('review','In-plane shear action','—','—','', 'No factored load case is present. Enter factored Pu, Vu and Mu from the global analysis before interpreting the checks.','IS 13920:2016 Cl. 10.2'));
    }
    if(governingMoment){
      const anyPMFail=combinations.some(c=>c.pmStatus==='fail');
      baseChecks.push(check(anyPMFail?'fail':'review','In-plane axial force + flexure (P–M) screening',governingMoment.Mu,governingMoment?combinations.reduce((min,c)=>Math.min(min,c.pmCapacity),Infinity):0,'kN·m','A demand exceeding the simplified section screen is flagged as FAIL. A passing screen remains REVIEW only: this is not the IS 13920 special-wall Annex A design route and does not fully design boundary elements or flanged sections.','IS 456:2000; IS 13920:2016 Cl. 10.3 and Annex A'));
    }
    if(governingOut&&governingOut.Mout>0){
      baseChecks.push(check('review','Out-of-plane flexure',governingOut.Mout,'—','kN·m/m','Out-of-plane pressure, support spans, two-way plate action and flexural reinforcement are not solved by this release.','IS 456:2000 Cl. 32.3'));
    }
    if(openings.length){
      baseChecks.push(check(r.openingTrim&&r.openingTrim.enabled?'review':'fail','Opening-edge reinforcement',r.openingTrim&&r.openingTrim.enabled?'Configured':'Not provided','Area equal to interrupted bars','', 'IS 13920 requires additional reinforcement along all four opening edges, with area based on interrupted reinforcement. This release cannot certify the required area or local load-path redistribution.','IS 13920:2016 Cl. 10.6.1–10.6.2'));
      baseChecks.push(check('review','Wall openings and interrupted load paths',openings.length,'Local analysis required','openings','Opening trim bars are scheduled and shown, but redistribution around openings, coupling-beam action, diagonal struts and local stress concentration are not analysed.','IS 13920:2016 Cl. 10.6'));
    }
    baseChecks.push(check('review','Boundary-element confinement and stability',boundary.enabled?'Configured':'Not configured','Full code detailing','', 'Boundary-element trigger, neutral-axis strain threshold, confinement core sizing, transverse-reinforcement effectiveness, local buckling, wall stability and foundation development require a full seismic/detailing review.','IS 13920:2016 Cl. 10.4–10.5'));
    baseChecks.push(check('review','Building-level seismic and load-path verification','Member actions entered','Global model required','', 'This module does not generate earthquake actions or run a building-level 3D analysis. Verify load combinations, torsion, diaphragm transfer, collector/chord actions, wall coupling and foundation continuity separately.','IS 1893 (Part 1):2025; IS 13920:2016; IS 16700:2023 where applicable'));
    baseChecks.push(check('review','Serviceability, durability and construction joints','Not assessed','Engineer review','', 'Crack-width control, cyclic degradation, drift compatibility, restraint, construction-joint shear friction and exposure-specific durability are outside this calculation scope.','IS 456:2000 and project specifications'));
    const fail=baseChecks.some(c=>c.status==='fail'),review=baseChecks.some(c=>c.status==='review');
    const status=fail?'checks-failed':review?'review-required':'checks-passed';
    return {
      status, generatedAt:new Date().toISOString(), codeBasis:['IS 456:2000','IS 13920:2016 (Amendment 2 to be verified against controlled copy)','IS 1893 (Part 1):2025 for externally supplied seismic actions','IS 16700:2023 where building height/scope applies'],
      geometry:{length:L,height:H,thickness:t,aspectRatio:lambda,classification,effectiveDepth:num(g.effectiveDepthRatio,0.8)*L},
      reinforcement:{rhoV,rhoH,rhoVNetProvided,minRhoV,minRhoVWeb,minRhoH,minRhoVNet,maxSpacing,maxDiameter,curtains:curtainCount,boundaryRatio:beRatio,boundarySteelRatio},
      governing:{shear:governingShear,moment:governingMoment,outOfPlane:governingOut},combinations,checks:baseChecks,
      summary:{pass:baseChecks.filter(c=>c.status==='pass').length,fail:baseChecks.filter(c=>c.status==='fail').length,review:baseChecks.filter(c=>c.status==='review').length},
      limitations:['No global building analysis or automatic seismic force generation.','P–M result is a rectangular-section screening calculation; not validated for flanged walls, coupled walls or wall sections with boundary elements.','No boundary-element trigger/confinement design, wall stability, drift, crack-width or foundation anchorage verification.','Opening effects and coupling-beam force transfer are not analysed.','Only IS 456 Table 19 / Table 20 concrete grades M15–M40 are enabled.','Engineer must confirm all provisions against current controlled BIS editions and amendments before construction issue.']
    };
  }
  global.App = global.App || {};
  global.App.WallDesign = { validate, design, tauConcrete, tauConcreteMax, pMResistance, makeVerticalBars, verticalGridPositions, interpolate, area };
})(window);
