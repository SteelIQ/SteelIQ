/* Full-size CAD-grid footing BBS drawing and reconciled schedule. */
(function(global){'use strict';
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
  const fmt=(v,d=1)=>n(v).toLocaleString('en-IN',{maximumFractionDigits:d});
  let cad=null,cadStage=null,lastSvg='';
  function text(x,y,value,size=78,color='#172033',anchor='start',weight=600){return `<text x="${x}" y="${y}" font-family="Inter,Arial,sans-serif" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${esc(value)}</text>`;}
  function line(x1,y1,x2,y2,color='#64748b',sw=8,dash=''){return `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${color}" stroke-width="${sw}" fill="none" ${dash?`stroke-dasharray="${dash}"`:''}/>`;}
  function svgFor(f,bbs){
    const g=f.geometry||{},r=f.reinforcement||{},B=n(g.widthX,1800),L=n(g.widthY,2400),cover=n(f.detailing&&f.detailing.clearCover,50),rows=bbs.rows||[];
    const planW=Math.max(7200,B+3000),rightW=7600,W=planW+rightW+900,H=Math.max(9000,1900+rows.length*760+1200),ox=planW/2,oy=H/2-250,barColor='#b45309';
    const angle=n(g.rotation),profile=f.profileType||'isolated-rectangular';
    let planOutline=[[-B/2,-L/2],[B/2,-L/2],[B/2,L/2],[-B/2,L/2]];
    if(profile==='combined-trapezoidal'){const end=Math.max(1,Math.min(B,n(g.endWidthX,B*.6)));planOutline=[[-B/2,-L/2],[B/2,-L/2],[end/2,L/2],[-end/2,L/2]];}
    const mapped=planOutline.map(p=>`${ox+p[0]},${oy-p[1]}`).join(' ');
    let body=`<g transform="rotate(${angle} ${ox} ${oy})"><polygon points="${mapped}" fill="#cbd5e1" fill-opacity=".2" stroke="#334155" stroke-width="22"/>`;
    if(profile==='isolated-sloped'||profile==='isolated-stepped'){
      const sx=profile==='isolated-sloped'?n(g.topWidthX,600):n(g.stepWidthX,1500),sy=profile==='isolated-sloped'?n(g.topWidthY,600):n(g.stepWidthY,1500);
      body+=`<rect x="${ox-sx/2}" y="${oy-sy/2}" width="${sx}" height="${sy}" fill="none" stroke="#64748b" stroke-width="15" stroke-dasharray="45 24"/>`;
    }
    const drawMat=(spec,alongX,color)=>{const spacing=Math.max(25,n(spec.spacing,150)),dia=n(spec.diameter,12),distribution=alongX?L-2*cover:B-2*cover,count=Math.min(500,Math.max(1,Math.ceil(distribution/spacing)+1)),actual=count>1?distribution/(count-1):0;let out='';for(let i=0;i<count;i++){const p=-distribution/2+i*actual;if(alongX)out+=line(ox-B/2+cover,oy+p,ox+B/2-cover,oy+p,color,Math.max(8,dia*.75));else out+=line(ox+p,oy-L/2+cover,ox+p,oy+L/2-cover,color,Math.max(8,dia*.75));}return out;};
    body+=drawMat(r.bottomX||{},true,'#d97706')+drawMat(r.bottomY||{},false,'#0d9488');
    if(r.topX&&r.topX.enabled)body+=drawMat(r.topX,true,'#b45309');
    if(r.topY&&r.topY.enabled)body+=drawMat(r.topY,false,'#2563eb');
    if(profile==='pile-cap'){
      const pilePts=global.App.FootingDrawing.pilePoints(Math.max(2,Math.min(9,Math.round(n(g.pileCount,4)))),B,L,n(g.pileDiameter,450));
      pilePts.forEach((p,i)=>{body+=`<circle cx="${ox+p.x}" cy="${oy-p.y}" r="${n(g.pileDiameter,450)/2}" fill="#e0f2fe" stroke="#0369a1" stroke-width="14"/>${text(ox+p.x,oy-p.y+25,`P${i+1}`,48,'#075985','middle',700)}`;});
    } else if(profile==='strip'){
      const wt=n(g.wallThickness,250);body+=`<rect x="${ox-wt/2}" y="${oy-L/2+80}" width="${wt}" height="${L-160}" fill="#fbbf24" stroke="#92400e" stroke-width="14"/>`;
    } else {
      const supports=global.App.FootingDrawing.supportPositions(f),cx=n(g.columnX,300),cy=n(g.columnY,450);
      supports.forEach((p,i)=>{body+=`<rect x="${ox+p.x-cx/2}" y="${oy-p.y-cy/2}" width="${cx}" height="${cy}" fill="#fbbf24" fill-opacity=".45" stroke="#92400e" stroke-width="16"/>${text(ox+p.x,oy-p.y+cy/2+65,supports.length>1?`C${i+1}`:'COLUMN',46,'#92400e','middle',700)}`;});
    }
    body+='</g>';
    body+=text(ox,oy+L/2+340,'PLAN · REINFORCEMENT LAYOUT',86,'#475569','middle',800);
    body+=line(ox-B/2,oy+L/2+600,ox+B/2,oy+L/2+600,'#0f9488',8)+text(ox,oy+L/2+760,`${fmt(B,0)} mm`,68,'#0f766e','middle',700);
    body+=line(ox+B/2+430,oy-L/2,ox+B/2+430,oy+L/2,'#0f9488',8)+text(ox+B/2+560,oy,`${fmt(L,0)} mm`,68,'#0f766e','middle',700);
    const sx=planW+260,cardW=rightW-520,top=1150,cardH=rows.length?Math.min(690,Math.max(520,(H-top-1250)/rows.length)):600;
    body+=text(sx,top,'BAR MARK / SHAPE SCHEDULE',112,'#172033','start',800);
    body+=text(sx,top+150,'Dimensions in mm · quantity and cut length reconciled with the schedule table',62,'#64748b');
    rows.forEach((row,i)=>{
      const y=top+320+i*cardH,shapeX=sx+130,shapeY=y+340,shape=row.shapeCode||'A1';
      body+=`<rect x="${sx}" y="${y}" width="${cardW}" height="${cardH-32}" rx="18" fill="#f8fafc" stroke="#cbd5e1" stroke-width="6"/>`;
      body+=text(sx+70,y+100,`${row.mark} · ${row.label}`,82,'#172033','start',800);
      if(shape==='U1')body+=`<path d="M${shapeX} ${shapeY-90}V${shapeY+130}H${shapeX+360}V${shapeY-90}" stroke="${barColor}" stroke-width="28" fill="none"/>`;
      else if(row.axis==='Pile')body+=`<path d="M${shapeX} ${shapeY}H${shapeX+360}" stroke="#0369a1" stroke-width="28" fill="none"/>`;
      else if(shape==='L2')body+=`<path d="M${shapeX} ${shapeY-110}V${shapeY+100}H${shapeX+360}" stroke="${barColor}" stroke-width="28" fill="none"/>`;
      else body+=`<path d="M${shapeX} ${shapeY-90}H${shapeX+360}V${shapeY+90}H${shapeX}" stroke="${barColor}" stroke-width="28" fill="none"/>`;
      body+=text(shapeX+180,shapeY+220,`SHAPE ${shape}`,52,'#64748b','middle',700);
      const tx=sx+720;
      body+=text(tx,y+235,`${row.quantity} nos · T${row.diameter} · ${row.spacing?`@ ${fmt(row.spacing,0)} c/c`:'individual bars'}`,68,'#475569');
      body+=text(tx,y+345,`Cut ${fmt(row.cutLength,0)} mm · Total ${fmt(row.totalLength/1000,2)} m · ${fmt(row.weight,2)} kg`,64,'#475569');
      body+=text(tx,y+445,`Specified max spacing ${row.specifiedSpacing?fmt(row.specifiedSpacing,0)+' mm':'—'} · Cover ${fmt(cover,0)} mm · Axis ${row.axis||'—'}`,56,'#64748b');
    });
    const footer=H-520;body+=text(240,footer,`TOTAL STEEL ${fmt(bbs.totalWeight,2)} kg`,90,'#0f766e','start',800);body+=text(240,footer+170,`TOTAL BAR LENGTH ${fmt(bbs.totalLength/1000,2)} m · ${rows.length} MARKS`,68,'#475569');
    body+=text(W-200,H-210,'PRELIMINARY CUTTING SCHEDULE · VERIFY DEVELOPMENT, ANCHORAGE, BENDS, LAPS AND FABRICATION BEFORE ISSUE',51,'#b45309','end',600);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${(W*.1).toFixed(1)}" height="${(H*.1).toFixed(1)}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(f.name)} footing reinforcement and bar bending schedule">${body}</svg>`;
  }
  function destroyCad(){if(cad){try{cad.destroy();}catch(_){}cad=null;cadStage=null;}}
  function ensureCad(){const stage=document.getElementById('footing-bbs-drawing-host');if(!stage||!global.App.CadViewport)return null;if(cad&&cadStage!==stage)destroyCad();if(cad)return cad;cadStage=stage;cad=global.App.CadViewport.create({id:'footing-bbs-cad',stage,mode:'full',mmToPx:.1,autoSpacing:true,majorTargetPx:110,minorTargetPx:22,minScale:.025,maxScale:20,zoomStep:1.15,showMiniAxes:true,showCursorCoord:true,showScaleBar:true,showCrosshair:false,showAxes:false,hud:{autoCreate:false,autoCreateSettings:false}});cad.init();const overlay=cad.getOverlayEl(),viewport=cad.getViewportEl();if(overlay){overlay.style.zIndex='0';overlay.style.pointerEvents='none';}if(viewport)viewport.style.zIndex='1';return cad;}
  function createShell(root){root.innerHTML=`<div class="footing-bbs-toolbar"><strong>Detailed footing reinforcement / BBS drawing</strong><div><button type="button" class="btn" id="footing-bbs-fit">Fit</button><button type="button" class="btn" id="footing-bbs-out">−</button><button type="button" class="btn" id="footing-bbs-in">+</button><label><input type="checkbox" id="footing-bbs-grid" checked> CAD Grid</label><button type="button" class="btn" id="footing-bbs-svg">Export SVG</button><button type="button" class="btn" id="footing-bbs-csv">Export CSV</button></div></div><div id="footing-bbs-drawing-host" class="footing-cad-stage"></div><div id="footing-bbs-data"></div><div id="footing-bbs-warning" class="beam-disclaimer"></div>`;}
  function render(f,bbs){const root=document.getElementById('footing-bbs-content');if(!root)return;if(!f||!bbs){destroyCad();root.innerHTML='<div class="beam-disclaimer">Generate the footing BBS after entering reinforcement details.</div>';return;}if(!root.querySelector('#footing-bbs-drawing-host'))createShell(root);lastSvg=svgFor(f,bbs);const wrap=document.createElement('div');wrap.innerHTML=lastSvg;const node=wrap.firstElementChild;const vp=ensureCad();if(vp){vp.setContent(node);vp.setToggle('showAxes',false);if(vp.getOverlayEl())vp.getOverlayEl().style.display=root.querySelector('#footing-bbs-grid').checked?'':'none';global.requestAnimationFrame(()=>vp.fitToContent(30));}
    const data=root.querySelector('#footing-bbs-data');data.innerHTML=`<article class="beam-card"><h3>Reconciled bar schedule</h3><div class="footing-table-scroll"><table class="beam-table"><thead><tr><th>Mark</th><th>Description</th><th>Shape</th><th>Dia (mm)</th><th>Qty</th><th>Actual spacing (mm)</th><th>Specified max (mm)</th><th>Cut length (mm)</th><th>Total length (m)</th><th>Weight (kg)</th></tr></thead><tbody>${bbs.rows.map(x=>`<tr><td><b>${esc(x.mark)}</b></td><td>${esc(x.label)}</td><td>${esc(x.shapeCode||'—')}</td><td class="num">${fmt(x.diameter,0)}</td><td class="num">${fmt(x.quantity,0)}</td><td class="num">${x.spacing?fmt(x.spacing,1):'—'}</td><td class="num">${x.specifiedSpacing?fmt(x.specifiedSpacing,0):'—'}</td><td class="num">${fmt(x.cutLength,0)}</td><td class="num">${fmt(x.totalLength/1000,2)}</td><td class="num">${fmt(x.weight,2)}</td></tr>`).join('')}</tbody></table></div><div class="beam-summary-grid"><article class="beam-metric"><small>Total steel weight</small><strong>${fmt(bbs.totalWeight,2)} kg</strong></article><article class="beam-metric"><small>Total bar length</small><strong>${fmt(bbs.totalLength/1000,2)} m</strong></article><article class="beam-metric"><small>Bar marks</small><strong>${bbs.rows.length}</strong></article></div></article>`;
    root.querySelector('#footing-bbs-warning').innerHTML=(bbs.warnings||[]).map(x=>`• ${esc(x)}`).join('<br>');
    root.querySelector('#footing-bbs-fit').onclick=()=>cad&&cad.fitToContent(30);root.querySelector('#footing-bbs-in').onclick=()=>cad&&cad.zoomBy(1.2);root.querySelector('#footing-bbs-out').onclick=()=>cad&&cad.zoomBy(.83);root.querySelector('#footing-bbs-grid').onchange=e=>{if(cad&&cad.getOverlayEl())cad.getOverlayEl().style.display=e.target.checked?'':'none';};root.querySelector('#footing-bbs-svg').onclick=()=>exportSvg(f);root.querySelector('#footing-bbs-csv').onclick=()=>exportCsv(bbs,f);
  }
  function download(name,data,type){const u=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(u);}
  function exportSvg(f){if(!lastSvg)throw new Error('Generate the BBS drawing first.');download(`${f.name}_BBS_detail.svg`,lastSvg,'image/svg+xml');}
  function exportCsv(bbs,f){const rows=[['Project',global.App.state.project.name],['Footing',f.name],['Type',f.profileType],[],['Mark','Description','Shape','Diameter mm','Quantity','Actual spacing mm','Specified max spacing mm','Cut length mm','Total length mm','Weight kg'],...bbs.rows.map(r=>[r.mark,r.label,r.shapeCode,r.diameter,r.quantity,r.spacing||'',r.specifiedSpacing||'',r.cutLength,r.totalLength,r.weight]),[],['TOTAL','','','','','','', '',bbs.totalLength,bbs.totalWeight]];const csv=rows.map(row=>row.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\r\n');download(`${f.name}_BBS.csv`,csv,'text/csv');}
  global.App=global.App||{};global.App.FootingBbsPanel={render,svgFor,exportSvg,exportCsv,destroy:destroyCad};
})(window);
