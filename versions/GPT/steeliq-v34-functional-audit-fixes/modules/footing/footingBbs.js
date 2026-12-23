/* Preliminary footing reinforcement quantity and BBS model. */
(function(global){'use strict';
  const area=d=>Math.PI*d*d/4;
  const n=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
  function build(f){if(!f)throw new Error('Select a footing first.');const g=f.geometry||{},r=f.reinforcement||{},d=f.detailing||{},B=n(g.widthX),L=n(g.widthY),D=n(g.thickness),cover=n(d.clearCover,50),rows=[];
    const add=(mark,label,spec,cut,axis)=>{const dia=n(spec.diameter,12),specifiedSpacing=Math.max(1,n(spec.spacing,150)),clear=Math.max(0,(axis==='X'?L:B)-2*cover),qty=clear>0?Math.max(2,Math.ceil(clear/specifiedSpacing)+1):1,actualSpacing=qty>1?clear/(qty-1):0,hook=d.bottomBarHook==='straight'?0:(d.bottomBarHook==='135'?10:8)*dia,length=Math.max(0,cut-2*cover+2*hook);rows.push({mark,label,diameter:dia,quantity:qty,spacing:actualSpacing,specifiedSpacing,cutLength:length,totalLength:length*qty,weight:length*qty/1000*dia*dia/162,axis,hookAllowance:hook,clearDistribution:clear,shapeCode:hook?'L2':'A1'});};
    add('F01','Bottom mat – X direction',r.bottomX||{},B,'X');add('F02','Bottom mat – Y direction',r.bottomY||{},L,'Y');
    if(r.topX&&r.topX.enabled)add('F03','Top mat – X direction',r.topX,B,'X');
    if(r.topY&&r.topY.enabled)add('F04','Top mat – Y direction',r.topY,L,'Y');
    const dowel=r.columnDowels||{};if(dowel.enabled!==false){const dia=n(dowel.diameter,16),qty=Math.max(0,n(dowel.count,4)),len=D-cover+n(dowel.developmentLength,600)+n(d.dowelProjection,600);rows.push({mark:'F05',label:'Column starter / dowels',diameter:dia,quantity:qty,spacing:null,cutLength:len,totalLength:len*qty,weight:len*qty/1000*dia*dia/162,axis:'Dowel',shapeCode:'U1',hookAllowance:0});}
    if((f.profileType||'').includes('pile-cap')){const p=r.pileTies||{},dia=n(p.diameter,20),qty=Math.max(0,n(p.countX,2)*n(p.countY,2));rows.push({mark:'F06',label:'Pile cage / tie allowance',diameter:dia,quantity:qty,spacing:null,cutLength:D,totalLength:D*qty,weight:D*qty/1000*dia*dia/162,axis:'Pile',shapeCode:'A1',hookAllowance:0});}
    return {rows,totalWeight:rows.reduce((s,x)=>s+x.weight,0),totalLength:rows.reduce((s,x)=>s+x.totalLength,0),generatedAt:new Date().toISOString(),warnings:['Cutting lengths are preliminary straight/anchored estimates. Hook geometry, bend deductions, mandrel diameter, lap/anchorage, starter-bar embedment and fabrication tolerances must be detailed and checked before construction issue.']};
  }
  global.App=global.App||{};global.App.FootingBBS={build};
})(window);
