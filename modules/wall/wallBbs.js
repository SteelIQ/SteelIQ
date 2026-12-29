/** WallBbs — auditable preliminary BBS for two-curtain RCC wall reinforcement. */
(function (global) {
  'use strict';
  const n=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
  const area=d=>Math.PI*d*d/4;
  const kgm=d=>d*d/162;
  const round=(v,p=0)=>Number((Number(v)||0).toFixed(p));
  function makeRow(mark,label,diameter,quantity,spacing,cutLength,shapeCode,dimensions,direction,layer,notes=''){
    const totalLength=quantity*cutLength,weight=kgm(diameter)*totalLength/1000;
    return {mark,label,diameter,quantity,spacing,actualSpacing:spacing,cutLength,totalLength,weight,shapeCode,dimensions,direction,layer,notes};
  }
  function generate(wall){
    if(!wall)throw new Error('Select an RCC wall before generating BBS.');
    global.App.WallDesign.validate(wall);
    const g=wall.geometry,m=wall.materials,r=wall.reinforcement,d=wall.detailing,L=n(g.length),H=n(g.height),t=n(g.thickness),cover=n(d.clearCover),curtains=Math.max(1,Math.min(2,Math.round(n(r.curtains,2)))),rows=[];
    const v=r.vertical,h=r.horizontal,b=r.boundary||{},tr=r.openingTrim||{};
    const verticalPositions=global.App.WallDesign.verticalGridPositions(wall),webCount=verticalPositions.length;
    const actualVSpacing=webCount>1?verticalPositions[1]-verticalPositions[0]:0;
    const starter=n(d.verticalStarterEmbedment,600),topExt=d.topAnchorage==='hook-12d'?12*n(v.diameter):0;
    let mark=1;
    rows.push(makeRow(`W${String(mark++).padStart(2,'0')}`,'Distributed vertical web bars',n(v.diameter),webCount*curtains,actualVSpacing,H-2*cover+starter+topExt,'A1-STARTER',{A:round(H-2*cover),B:round(starter),C:round(topExt)},'Vertical','Both curtains',`Actual uniform spacing ${round(actualVSpacing,1)} mm (input target ${round(n(v.spacing),1)} mm); includes starter embedment and top anchorage allowances. Verify lap / coupler / foundation details.`));
    if(b.enabled){
      const bd=n(b.diameter,16),bc=Math.max(2,Math.round(n(b.barsPerEnd,4))),btop=d.topAnchorage==='hook-12d'?12*bd:0;
      rows.push(makeRow(`W${String(mark++).padStart(2,'0')}`,'Boundary-element longitudinal bars',bd,bc*2*curtains,0,H-2*cover+starter+btop,'A1-STARTER',{A:round(H-2*cover),B:round(starter),C:round(btop)},'Vertical','Boundary zones','Configured bar count is per end zone and per curtain.'));
      const td=n(b.tieDiameter,10),ts=n(b.tieSpacing,100),confH=H;
      const tieQty=(Math.ceil(confH/ts)+1)*2;
      const tieCut=2*(Math.max(0,t-2*cover)+Math.max(0,n(b.length,2*t)-2*cover))+2*12*td;
      rows.push(makeRow(`W${String(mark++).padStart(2,'0')}`,'Boundary closed hoops / confinement ties',td,tieQty,ts,tieCut,'A2-CLOSED-TIE',{A:round(n(b.length,2*t)-2*cover),B:round(t-2*cover),C:round(12*td)},'Transverse','Boundary zones','Quantity assumes closed hoops through the full boundary-element height. Add crossties, 135°/90° seismic hooks, effective core dimensions and tie-leg arrangement from the approved confinement design.'));
    }
    const hRows=Math.max(1,Math.floor(Math.max(0,H-2*cover)/n(h.spacing,150))+1),hDia=n(h.diameter,10),hHook=12*hDia;
    rows.push(makeRow(`W${String(mark++).padStart(2,'0')}`,'Horizontal web reinforcement',hDia,hRows*curtains,n(h.spacing),L-2*cover+2*hHook,'A2-90-90',{A:round(L-2*cover),B:round(hHook),C:round(hHook)},'Horizontal','Both curtains','End anchorage allowance assumes 12d hooks; confirm embedment and hook geometry at each boundary.'));
    if(tr.enabled){
      (g.openings||[]).forEach((o,i)=>{
        const td=n(tr.diameter,12),qty=Math.max(1,Math.round(n(tr.barsEachSide,2))),ext=n(tr.extension,300);
        rows.push(makeRow(`W${String(mark++).padStart(2,'0')}`,`Opening ${i+1} jamb trim bars`,td,qty*2*curtains,0,n(o.height)+2*ext,'A1-STRAIGHT',{A:round(n(o.height)),B:round(ext)},'Vertical','Opening trim','Additional trim bars at both opening jambs; bar congestion and anchorage require local detailing review.'));
        rows.push(makeRow(`W${String(mark++).padStart(2,'0')}`,`Opening ${i+1} head / sill trim bars`,td,qty*2*curtains,0,n(o.width)+2*ext,'A1-STRAIGHT',{A:round(n(o.width)),B:round(ext)},'Horizontal','Opening trim','Additional trim bars above and below opening; not a substitute for opening force analysis.'));
      });
    }
    const totalLength=rows.reduce((s,x)=>s+x.totalLength,0),totalWeight=rows.reduce((s,x)=>s+x.weight,0);
    return {generatedAt:new Date().toISOString(),unit:'mm',rows,totalLength:round(totalLength,1),totalWeight:round(totalWeight,2),barMarks:rows.length,curtains,totalsByDiameter:Object.values(rows.reduce((acc,row)=>{const k=String(row.diameter);acc[k]=acc[k]||{diameter:row.diameter,quantity:0,totalLength:0,weight:0};acc[k].quantity+=row.quantity;acc[k].totalLength+=row.totalLength;acc[k].weight+=row.weight;return acc;},{})).map(x=>({...x,totalLength:round(x.totalLength,1),weight:round(x.weight,2)})),notes:['Cut lengths include the listed allowances, not a complete shop bending schedule.','Development length, lap locations, mechanical splices, couplers, hooks, bend deductions and foundation anchorage must be checked against project drawings and current code requirements.','Opening trim bars and boundary confinement bars require engineer-approved local detailing.']};
  }
  global.App=global.App||{};global.App.WallBbs={generate,kgm,area};
})(window);
