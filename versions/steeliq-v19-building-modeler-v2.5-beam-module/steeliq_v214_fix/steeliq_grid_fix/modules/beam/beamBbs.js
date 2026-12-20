/** Preliminary beam BBS. Cutting lengths retain explicit anchorage assumptions. */
(function(global){
  'use strict';
  const area=(d)=>Math.PI*d*d/4;
  const unitWeight=(d)=>d*d/162;
  const n=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
  function build(beam,design){
    const g=beam.geometry||{},p=g.sectionParameters||{},r=beam.reinforcement||{},m=beam.materials||{},det=beam.detailing||{};
    const D=n(p.depth||g.depth,450),bw=n(p.webWidth||p.width||g.width,230),L=n(g.spanLength,6000);
    const cover=n(m.clearCover,30),links=r.stirrups||{}, rows=[]; let mark=1;
    const clearSpan=Math.max(0,L-n(g.supportWidthLeft,230)/2-n(g.supportWidthRight,230)/2);
    function add(label,dia,qty,cut,remark){dia=n(dia);qty=Math.max(0,Math.round(n(qty)));cut=Math.max(0,n(cut));if(!dia||!qty||!cut)return;const total=cut*qty/1000;rows.push({mark:`B${mark++}`,item:label,diameter:dia,quantity:qty,cutLength:cut,totalLengthM:total,unitWeight:unitWeight(dia),totalWeight:total*unitWeight(dia),remarks:remark||''});}
    const ld=(dia)=>global.App.DevLap?global.App.DevLap.developmentLength(dia,m.steelGrade||'Fe500',m.concreteGrade||'M25','tension'):40*dia;
    const stirrupDia=n(links.diameter,8), hook=global.App.DevLap?global.App.DevLap.hookExtension(stirrupDia,135,beam.designCode):Math.max(10*stirrupDia,75);
    ['bottom','top'].forEach((face)=>{
      const s=r[face]||{};const dia=n(s.diameter,16),qty=n(s.count,2);
      const endDev=ld(dia);
      let cut=clearSpan+2*endDev;
      add(face==='bottom'?'Bottom longitudinal bars':'Top longitudinal bars',dia,qty,cut,`Straight bar with ${Math.round(endDev)} mm assumed development each end; verify anchorage into actual support.`);
    });
    const supportZone=Math.min(L/2,n(links.supportZoneLength,1000));
    const s1=Math.max(50,n(links.supportSpacing,100)),s2=Math.max(50,n(links.midSpacing,150));
    const nLeft=Math.floor(supportZone/s1)+1, nRight=nLeft;
    const middle=Math.max(0,L-2*supportZone), nMid=Math.max(0,Math.floor(middle/s2)-1);
    const qty=nLeft+nRight+nMid;
    const innerWidth=Math.max(0,bw-2*cover-stirrupDia);
    const innerDepth=Math.max(0,D-2*cover-stirrupDia);
    const cut=2*(innerWidth+innerDepth)+2*hook;
    add(`Closed links (${s1}/${s2} mm zones)`,stirrupDia,qty,cut,`135° hook tails included as straight extensions; bend deductions and corner radii are not included in this preliminary schedule.`);
    if(r.sideFace&&r.sideFace.enabled){
      const dia=n(r.sideFace.diameter,10),spacing=Math.max(50,n(r.sideFace.spacing,200)),layers=Math.max(2,Math.ceil(Math.max(0,D-2*cover)/spacing)+1);
      add('Side-face longitudinal bars',dia,layers*2,Math.max(0,clearSpan+2*ld(dia)),'Distributed on both web faces; confirm spacing and anchorage against actual detailing rules.');
    }
    const totals=rows.reduce((o,x)=>({bars:o.bars+x.quantity,weight:o.weight+x.totalWeight,length:o.length+x.totalLengthM}),{bars:0,weight:0,length:0});
    return {rows,totals,assumptions:['Preliminary straight-bar and closed-link cutting lengths.','No lap splices, curtailment schedule, bend deductions, congestion checks or bar-layer optimisation are generated. Link cut length uses the nominal link centreline perimeter and assumed 135° hooks.','Stirrup count is a simplified two-end-zone plus middle-zone count; check exact end offsets and support-face locations before issue.']};
  }
  global.App.BeamBBS={build,unitWeight};
})(window);
