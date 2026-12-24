/**
 * FootingDrawing — full-size vector foundation details on the shared CAD viewport.
 * All design views use millimetre model coordinates and can be exported as SVG/DXF.
 */
(function (global) {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const n = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  const fmt = (v, dp = 0) => Number.isFinite(Number(v)) ? Number(v).toLocaleString('en-IN', { maximumFractionDigits: dp }) : '—';
  let cad = null, cadStage = null, showGrid = true, showAxes = false, currentView = 'plan', lastSvg = '';

  function ensureCad() {
    const stage = document.getElementById('footing-drawing-host');
    if (!stage || !global.App.CadViewport) return null;
    if (cad && cadStage !== stage) { try { cad.destroy(); } catch (_) {} cad = null; }
    if (cad) return cad;
    cadStage = stage;
    cad = global.App.CadViewport.create({
      id: 'footing-fullsize-cad', stage, mode: 'full', mmToPx: .1,
      autoSpacing: true, majorTargetPx: 110, minorTargetPx: 22,
      minScale: .025, maxScale: 30, zoomStep: 1.15, initialScale: 1,
      showAxes, showMiniAxes: true, showCursorCoord: true, showScaleBar: true,
      showCrosshair: false, enableOriginDrag: false,
      hud: { autoCreate: false, autoCreateSettings: false }
    });
    cad.init();
    const overlay = cad.getOverlayEl(), viewport = cad.getViewportEl();
    if (overlay) { overlay.style.zIndex = '0'; overlay.style.pointerEvents = 'none'; overlay.style.display = showGrid ? '' : 'none'; }
    if (viewport) viewport.style.zIndex = '1';
    return cad;
  }
  function txt(x,y,t,size=90,color='#243247',anchor='middle',weight=500) {
    return `<text x="${x}" y="${y}" fill="${color}" font-family="Inter,Arial,sans-serif" font-size="${size}" text-anchor="${anchor}" font-weight="${weight}">${esc(t)}</text>`;
  }
  function line(x1,y1,x2,y2,color='#475569',w=9,dash='') {
    return `<path d="M${x1} ${y1}L${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${w}" ${dash?`stroke-dasharray="${dash}"`:''}/>`;
  }
  function rect(x,y,w,h,fill='#cbd5e1',stroke='#334155',sw=14,rx=0) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  }
  function dimH(x1,x2,y,label,ext1,ext2) {
    return `${line(x1,ext1,x1,y+65,'#0f9488',5,'22 16')}${line(x2,ext2,x2,y+65,'#0f9488',5,'22 16')}${line(x1,y,x2,y,'#0f9488',7)}${line(x1,y-42,x1,y+42,'#0f9488',7)}${line(x2,y-42,x2,y+42,'#0f9488',7)}${txt((x1+x2)/2,y-28,label,88,'#0f766e','middle',700)}`;
  }
  function dimV(x,y1,y2,label,ext) {
    const cy=(y1+y2)/2;
    return `${line(ext,y1,x+65,y1,'#0f9488',5,'22 16')}${line(ext,y2,x+65,y2,'#0f9488',5,'22 16')}${line(x,y1,x,y2,'#0f9488',7)}${line(x-42,y1,x+42,y1,'#0f9488',7)}${line(x-42,y2,x+42,y2,'#0f9488',7)}<text x="${x-28}" y="${cy}" transform="rotate(-90 ${x-28} ${cy})" fill="#0f766e" font-size="88" font-weight="700" text-anchor="middle">${esc(label)}</text>`;
  }
  function rootSvg(w,h,title,subtitle,body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${(w*.1).toFixed(2)}" height="${(h*.1).toFixed(2)}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}"><defs>
      <pattern id="footConcrete" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M0 100L100 0" stroke="#64748b" stroke-width="5" stroke-opacity=".18"/></pattern>
      <pattern id="footSoil" width="160" height="100" patternUnits="userSpaceOnUse"><path d="M0 25L45 0M55 80L120 30M130 100L160 80" stroke="#a16207" stroke-width="5" stroke-opacity=".35"/></pattern>
      <marker id="footArrow" markerWidth="12" markerHeight="12" refX="7" refY="3" orient="auto"><path d="M0 0L7 3L0 6" fill="#d97706"/></marker>
      <marker id="footDimArrow" markerWidth="10" markerHeight="10" refX="5" refY="5" orient="auto"><path d="M0 0L10 5L0 10" fill="#0f9488"/></marker>
    </defs>${txt(150,145,title,132,'#172033','start',800)}${txt(150,270,subtitle,76,'#64748b','start',500)}${body}
    <rect x="80" y="${h-180}" width="${w-160}" height="100" fill="#f8fafc" stroke="#cbd5e1" stroke-width="5"/>${txt(120,h-115,'STEELIQ · FOUNDATION DESIGN STUDY · MODEL UNITS: mm',58,'#475569','start',700)}${txt(w-120,h-115,'GEOTECHNICAL INPUTS / SPECIAL FOUNDATION DESIGN REQUIRE ENGINEER REVIEW',48,'#b45309','end',600)}</svg>`;
  }
  function outline(f) {
    const g=f.geometry||{}, B=n(g.widthX,1800), L=n(g.widthY,2400), end=Math.max(1,Math.min(B,n(g.endWidthX,B*.6)));
    if (f.profileType==='combined-trapezoidal') return [[-B/2,-L/2],[B/2,-L/2],[end/2,L/2],[-end/2,L/2]];
    return [[-B/2,-L/2],[B/2,-L/2],[B/2,L/2],[-B/2,L/2]];
  }
  function poly(points,fill='#cbd5e1',stroke='#334155',sw=14) {
    return `<polygon points="${points.map(p=>p.join(',')).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  }
  function supportPositions(f) {
    const g=f.geometry||{}, B=n(g.widthX,1800), L=n(g.widthY,2400), type=f.profileType;
    if (type==='combined-rectangular'||type==='combined-trapezoidal') {
      const spacing=Math.min(L-n(g.columnY,450)-300,Math.max(0,n(g.supportSpacing,L*.58)));
      return [{x:0,y:-spacing/2},{x:0,y:spacing/2}];
    }
    if (type==='raft') {
      const nx=Math.max(1,Math.min(8,Math.round(n(g.raftColumnsX,3)))), ny=Math.max(1,Math.min(8,Math.round(n(g.raftColumnsY,3))));
      const edge=Math.min(B,L,Math.max(0,n(g.raftEdgeOffset,1200)));
      const spanX=Math.max(0,B-2*edge),spanY=Math.max(0,L-2*edge),out=[];
      for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)out.push({x:nx===1?0:-spanX/2+spanX*i/(nx-1),y:ny===1?0:-spanY/2+spanY*j/(ny-1)});
      return out;
    }
    if(type==='strip') return [];
    return [{x:n(g.columnOffsetX),y:n(g.columnOffsetY)}];
  }
  function pilePoints(count,B,L,d) {
    const x=Math.max(0,B/2-d/2-180), y=Math.max(0,L/2-d/2-180);
    const patterns={
      2:[[-x,0],[x,0]], 3:[[-x*.7,-y*.55],[x*.7,-y*.55],[0,y*.75]],
      4:[[-x,-y],[x,-y],[x,y],[-x,y]], 5:[[-x,-y],[x,-y],[x,y],[-x,y],[0,0]],
      6:[[-x,-y],[x,-y],[-x,0],[x,0],[-x,y],[x,y]],
      7:[[-x,-y],[x,-y],[-x,0],[x,0],[-x,y],[x,y],[0,0]],
      8:[[-x,-y],[0,-y],[x,-y],[x,0],[x,y],[0,y],[-x,y],[-x,0]],
      9:[[-x,-y],[0,-y],[x,-y],[-x,0],[0,0],[x,0],[-x,y],[0,y],[x,y]]
    };
    if(patterns[count])return patterns[count].map(([px,py])=>({x:px,y:py}));
    const rows=Math.ceil(count/2),out=[];for(let i=0;i<count;i++){const r=Math.floor(i/2),c=i%2;out.push({x:c?x:-x,y:rows===1?0:-y+2*y*r/(rows-1)});}return out;
  }
  function plan(f,res) {
    const g=f.geometry||{},B=n(g.widthX,1800),L=n(g.widthY,2400),pad=Math.max(2200,Math.max(B,L)*.6),w=B+2*pad+800,h=L+2*pad+900,ox=w/2,oy=h/2+100,pts=outline(f),mapped=pts.map(p=>[ox+p[0],oy-p[1]]);let body='';
    body+=`<g transform="rotate(${n(g.rotation)} ${ox} ${oy})">${poly(mapped,'#cbd5e1','#334155',18)}<polygon points="${mapped.map(p=>p.join(',')).join(' ')}" fill="url(#footConcrete)" stroke="none"/>`;
    const topX=n(g.topWidthX,600),topY=n(g.topWidthY,600),stepX=n(g.stepWidthX,1500),stepY=n(g.stepWidthY,1500);
    if(f.profileType==='isolated-sloped'||f.profileType==='isolated-stepped')body+=rect(ox-topX/2,oy-topY/2,topX,topY,'#94a3b8','#64748b',12,0);
    if(f.profileType==='isolated-stepped')body+=rect(ox-stepX/2,oy-stepY/2,stepX,stepY,'none','#64748b',12,0);
    if(f.profileType==='strip'){
      const wt=Math.min(B,n(g.wallThickness,250));body+=rect(ox-wt/2,oy-L/2+100,wt,L-200,'#fbbf24','#92400e',14,0);
      body+=line(ox,oy-L/2+120,ox,oy+L/2-120,'#92400e',6,'34 22');
    } else if(f.profileType==='pile-cap') {
      const count=Math.max(2,Math.min(9,Math.round(n(g.pileCount,4)))),d=n(g.pileDiameter,450),arr=pilePoints(count,B,L,d);
      arr.forEach((p,i)=>{const x=ox+p.x,y=oy-p.y;body+=`<circle cx="${x}" cy="${y}" r="${d/2}" fill="#e0f2fe" stroke="#0369a1" stroke-width="14"/>${txt(x,y+25,`P${i+1}`,64,'#075985','middle',700)}`;});
    } else {
      const cx=n(g.columnX,300),cy=n(g.columnY,450),supports=supportPositions(f);
      supports.forEach((p,i)=>{const x=ox+p.x,y=oy-p.y;body+=rect(x-cx/2,y-cy/2,cx,cy,'#fbbf24','#92400e',15,0);body+=txt(x,y+cy/2+85,f.profileType.startsWith('combined')?`C${i+1}`:f.profileType==='raft'?`C${i+1}`:'COLUMN',56,'#92400e','middle',700);});
      if(f.profileType==='raft')supports.forEach((p)=>{const x=ox+p.x,y=oy-p.y,sx=cx+2*DUMMY(),sy=cy+2*DUMMY();body+=`<rect x="${x-sx/2}" y="${y-sy/2}" width="${sx}" height="${sy}" fill="none" stroke="#0f766e" stroke-width="7" stroke-dasharray="25 16"/>`;});
    }
    body+=line(ox,oy-L/2-260,ox,oy+L/2+260,'#64748b',6,'30 20')+line(ox-B/2-260,oy,ox+B/2+260,oy,'#64748b',6,'30 20')+'</g>';
    body+=dimH(ox-B/2,ox+B/2,oy+L/2+450,`B = ${fmt(B)} mm`,oy+L/2,oy+L/2)+dimV(ox+B/2+450,oy-L/2,oy+L/2,`L = ${fmt(L)} mm`,ox+B/2);
    body+=txt(ox,oy+L/2+720,`${String(f.profileType||'').toUpperCase()} · ROTATION ${fmt(n(g.rotation))}°`,68,'#475569','middle',700);
    body+=`<path d="M${ox+pad*.25} ${oy-L/2-620}v260" stroke="#d97706" stroke-width="18" marker-end="url(#footArrow)"/>${txt(ox+pad*.25+35,oy-L/2-645,'P / Mx / My',68,'#b45309','start',700)}`;
    if(res&&res.serviceBearing){const q=res.serviceBearing.checkedCornerPressures||res.serviceBearing.cornerPressures||[];body+=txt(ox,oy-L/2-370,`SERVICE ${res.serviceBearing.grossOrNet||'gross'} PRESSURE · qmax ${fmt(res.serviceBearing.qmax,2)} · qmin ${fmt(res.serviceBearing.qmin,2)} kN/m²`,69,'#0f766e','middle',700);['SW','SE','NE','NW'].forEach((label,i)=>{const loc=[[-B/2,-L/2],[B/2,-L/2],[B/2,L/2],[-B/2,L/2]][i];body+=txt(ox+loc[0]+(i===0||i===3?-90:90),oy-loc[1]+(i<2?-100:115),`${label}: ${fmt(q[i],1)}`,60,'#0f766e',i===0||i===3?'end':'start',700);});}
    const unsupported=['combined-rectangular','combined-trapezoidal','strip','raft','pile-cap'].includes(f.profileType);
    if(unsupported)body+=txt(ox,h-300,'SPECIAL FOUNDATION · GEOMETRY DRAWING ONLY / DESIGN ANALYSIS REQUIRES SPECIALIST MODEL',60,'#b45309','middle',700);
    return rootSvg(w,h,`${f.name} · FOUNDATION PLAN`,`${global.App.StructuralTypes.label('footing',f.profileType)} · ${f.physicalName||'Schedule definition'} · ${f.materials.concreteGrade} / ${f.materials.steelGrade}`,body);
  }
  function DUMMY(){return 260;}
  function section(f,res) {
    const g=f.geometry||{},type=f.profileType||'isolated-rectangular',B=n(g.widthX,1800),L=n(g.widthY,2400),D=n(g.thickness,500),embed=n(g.embedmentDepth,1500),span=(type==='combined-rectangular'||type==='combined-trapezoidal')?L:B;
    const padX=Math.max(1800,span*.45),w=span+2*padX+900,h=900+embed+1300+900,ox=w/2,groundY=850,base=groundY+embed,top=base-D,x0=ox-span/2,x1=ox+span/2;
    let body=`<rect x="100" y="${groundY}" width="${w-200}" height="${h-groundY-240}" fill="url(#footSoil)" opacity=".78"/><path d="M100 ${groundY}H${w-100}" stroke="#a16207" stroke-width="14"/>${txt(130,groundY-65,'GROUND LEVEL / G.L.',62,'#92400e','start',700)}`;
    const sectionShape=(left,right)=>{
      if(type==='isolated-sloped'){
        const tw=Math.min(span,n(g.topWidthX,600)),edge=Math.max(50,Math.min(D,n(g.edgeThickness,250))),edgeY=base-edge;
        return `<path d="M${left} ${base}L${right} ${base}L${right} ${edgeY}L${ox+tw/2} ${top}L${ox-tw/2} ${top}L${left} ${edgeY}Z" fill="#cbd5e1" stroke="#334155" stroke-width="16"/>`;
      }
      if(type==='isolated-stepped'){
        const stepW=Math.min(span,n(g.stepWidthX,1500)),stepT=Math.min(D,n(g.stepThickness,250));return `<path d="M${left} ${base}H${right}V${top+stepT}H${ox+stepW/2}V${top}H${ox-stepW/2}V${top+stepT}H${left}Z" fill="#cbd5e1" stroke="#334155" stroke-width="16"/>`;
      }
      if(type==='combined-trapezoidal'){
        const narrow=Math.min(span,n(g.endWidthX,span*.6));return `<path d="M${ox-span/2} ${base}L${ox+span/2} ${base}L${ox+narrow/2} ${top}L${ox-narrow/2} ${top}Z" fill="#cbd5e1" stroke="#334155" stroke-width="16"/>`;
      }
      return rect(left,top,span,D,'#cbd5e1','#334155',16,0);
    };
    body+=sectionShape(x0,x1);
    if(type==='isolated-sloped')body+=txt(ox,base+205,`EDGE THICKNESS ${fmt(n(g.edgeThickness,250))} mm · TOP WIDTH ${fmt(n(g.topWidthX,600))} mm`,56,'#475569','middle',700);
    if(type==='pile-cap'){
      const count=Math.max(2,Math.min(9,Math.round(n(g.pileCount,4)))),d=n(g.pileDiameter,450),points=pilePoints(count,B,L,d);
      points.forEach((p,i)=>{const px=ox+p.x;body+=rect(px-d/2,base,d,1200,'#bfdbfe','#0369a1',12,8)+txt(px,base+1320,`P${i+1}`,56,'#075985','middle',700);});
      body+=txt(ox,base+1500,'PILE EMBEDMENT / SOCKET LENGTH TO BE SET FROM GEOTECHNICAL AND STRUCTURAL DESIGN',54,'#075985','middle',600);
    } else if(type==='strip') {
      const wt=Math.min(span,n(g.wallThickness,250));body+=rect(ox-wt/2,top-950,wt,950,'#fbbf24','#92400e',14,0)+txt(ox,top-1010,`CONTINUOUS WALL · ${fmt(wt)} mm`,60,'#92400e','middle',700);
    } else {
      const cw=(type==='combined-rectangular'||type==='combined-trapezoidal')?n(g.columnY,450):n(g.columnX,300);
      const ch=Math.max(750,n(g.pedestalHeight,300)+500);
      const centres=(type==='combined-rectangular'||type==='combined-trapezoidal')?[-n(g.supportSpacing,L*.58)/2,n(g.supportSpacing,L*.58)/2]:[0];
      centres.forEach((offset,i)=>{const cx=ox+offset;body+=rect(cx-cw/2,top-ch,cw,ch,'#fbbf24','#92400e',14,0)+txt(cx,groundY-105,centres.length>1?`COLUMN ${i+1}`:'COLUMN / PEDESTAL',58,'#92400e','middle',700);});
    }
    const cover=n(f.detailing&&f.detailing.clearCover,50),barY=base-cover;
    body+=line(x0+cover,barY,x1-cover,barY,'#dc6b3b',20)+txt(ox,barY-65,`BOTTOM BAR MAT · T${n(f.reinforcement&&f.reinforcement.bottomX&&f.reinforcement.bottomX.diameter,12)} @ ${n(f.reinforcement&&f.reinforcement.bottomX&&f.reinforcement.bottomX.spacing,150)} c/c`,62,'#9a3412','middle',700);
    if(type==='isolated-sloped')body+=dimV(x1+1060,base-n(g.edgeThickness,250),base,`Edge t = ${fmt(n(g.edgeThickness,250))} mm`,x1);

    body+=dimH(x0,x1,base+360,`${fmt(span)} mm`,base,base)+dimV(x1+430,top,base,`D = ${fmt(D)} mm`,x1)+dimV(x1+760,groundY,base,`Embedment = ${fmt(embed)} mm`,x1);
    if(res&&res.punching)body+=txt(150,groundY+255,`PUNCHING SCREEN · τv ${fmt(res.punching.tau,3)} · τc,lim ${fmt(res.punching.capacity,3)} N/mm²`,62,'#0f766e','start',700);
    return rootSvg(w,h,`${f.name} · FOUNDATION SECTION`,`${global.App.StructuralTypes.label('footing',type)} · total thickness ${fmt(D)} mm · cover ${fmt(cover)} mm`,body);
  }
  function reinforcement(f) {
    const g=f.geometry||{},B=n(g.widthX,1800),L=n(g.widthY,2400),pad=Math.max(1800,Math.max(B,L)*.48),w=B+pad*2+700,h=L+pad*2+850,ox=w/2,oy=h/2+90,cover=n(f.detailing.clearCover,50),r=f.reinforcement||{};
    let body=`<g transform="rotate(${n(g.rotation)} ${ox} ${oy})"><rect x="${ox-B/2}" y="${oy-L/2}" width="${B}" height="${L}" fill="#cbd5e1" fill-opacity=".12" stroke="#334155" stroke-width="17"/>`;
    const mat=(spec,horizontal,color,label)=>{const spacing=Math.max(25,n(spec.spacing,150)),dia=n(spec.diameter,12),span=horizontal?L-2*cover:B-2*cover,count=Math.min(160,Math.floor(span/spacing)+1);let out='';for(let i=0;i<count;i++){const d=-span/2+i*spacing;if(horizontal)out+=line(ox-B/2+cover,oy+d,ox+B/2-cover,oy+d,color,Math.max(8,dia*.8));else out+=line(ox+d,oy-L/2+cover,ox+d,oy+L/2-cover,color,Math.max(8,dia*.8));}const labelY=horizontal?oy-L/2-130:oy+L/2+140;out+=txt(ox,labelY,`${label} · T${dia} @ ${spacing} mm c/c`,64,color,'middle',700);return out;};
    body+=mat(r.bottomX||{},true,'#d97706','BOTTOM X MAT')+mat(r.bottomY||{},false,'#0d9488','BOTTOM Y MAT');
    if(r.topX&&r.topX.enabled)body+=mat(r.topX,true,'#b45309','TOP X MAT');if(r.topY&&r.topY.enabled)body+=mat(r.topY,false,'#2563eb','TOP Y MAT');
    const type=f.profileType||'';
    if(type==='pile-cap'){
      pilePoints(Math.max(2,Math.min(9,Math.round(n(g.pileCount,4)))),B,L,n(g.pileDiameter,450)).forEach((p,i)=>{body+=`<circle cx="${ox+p.x}" cy="${oy-p.y}" r="${n(g.pileDiameter,450)/2}" fill="none" stroke="#0369a1" stroke-width="14" stroke-dasharray="28 16"/>${txt(ox+p.x,oy-p.y+25,`P${i+1}`,55,'#075985','middle',700)}`;});
    } else if(type==='strip') {
      const wt=n(g.wallThickness,250);body+=rect(ox-wt/2,oy-L/2+80,wt,L-160,'#fbbf24','#92400e',12,0);
    } else {
      supportPositions(f).forEach((p)=>{body+=rect(ox+p.x-n(g.columnX,300)/2,oy-p.y-n(g.columnY,450)/2,n(g.columnX,300),n(g.columnY,450),'#fbbf24','#92400e',12,0);});
    }
    body+='</g>';
    body+=dimH(ox-B/2,ox+B/2,oy+L/2+350,`${fmt(B)} mm`,oy+L/2,oy+L/2)+dimV(ox+B/2+370,oy-L/2,oy+L/2,`${fmt(L)} mm`,ox+B/2);
    body+=txt(ox,oy+L/2+610,'ORTHOGONAL FOUNDATION MATS · VERIFY CLEAR SPACING, LAPS, DEVELOPMENT AND ANCHORAGE',56,'#475569','middle',700);
    return rootSvg(w,h,`${f.name} · REINFORCEMENT PLAN`,`Cover ${cover} mm · starter bars ${r.columnDowels&&r.columnDowels.enabled!==false?`${n(r.columnDowels.count,4)}T${n(r.columnDowels.diameter,16)}`:'not specified'}`,body);
  }
  function pressure(f,res) {
    const g=f.geometry||{},B=n(g.widthX,1800),L=n(g.widthY,2400),pad=Math.max(2000,Math.max(B,L)*.58),w=B+2*pad+650,h=L+2*pad+650,ox=w/2,oy=h/2;
    const pts=outline(f).map(p=>[ox+p[0],oy-p[1]]);let body=`<g transform="rotate(${n(g.rotation)} ${ox} ${oy})">`+poly(pts,'#bfdbfe','#1d4ed8',16);
    const q=res&&res.serviceBearing?(res.serviceBearing.checkedCornerPressures||res.serviceBearing.cornerPressures):[null,null,null,null];
    pts.forEach((p,i)=>{const [x,y]=p,sign=q&&q[i]!=null?Math.sign(q[i]):1;body+=`<path d="M${x} ${y}v${sign*260}" stroke="#d97706" stroke-width="16" marker-end="url(#footArrow)"/>${txt(x+(i===0||i===3?-100:100),y+(i<2?-310:390),`${q&&q[i]!=null?fmt(q[i],2):'—'} kN/m²`,63,'#b45309',i===0||i===3?'end':'start',700)}`;});
    body+='</g>';
    body+=dimH(ox-B/2,ox+B/2,oy+L/2+400,`${fmt(B)} mm`,oy+L/2,oy+L/2)+txt(ox,oy-L/2-300,`qmax ${fmt(res&&res.serviceBearing&&res.serviceBearing.qmax,2)} · qmin ${fmt(res&&res.serviceBearing&&res.serviceBearing.qmin,2)} · SBC ${fmt(res&&res.serviceBearing&&res.serviceBearing.allowable,2)} kN/m² (${res&&res.serviceBearing&&res.serviceBearing.grossOrNet||'—'})`,68,'#1e40af','middle',700);
    return rootSvg(w,h,`${f.name} · SOIL PRESSURE PLAN`,'Linear full-contact pressure plane · negative q indicates uplift / loss of contact',body);
  }
  function buildSvg(f,res,view) { if(!f)return ''; if(view==='sheet'&&global.App.FootingSheet&&global.App.FootingSheet.supports(f))return global.App.FootingSheet.build(f,res);if(view==='section')return section(f,res);if(view==='reinforcement')return reinforcement(f);if(view==='pressure')return pressure(f,res);return plan(f,res); }
  function render(f,res,view) {
    currentView=view||currentView;
    const host=document.getElementById('footing-drawing-host');if(!host)return;
    if(!f){if(cad){try{cad.destroy();}catch(_){}cad=null;cadStage=null;}host.innerHTML='<div class="footing-cad-empty">Add a footing schedule type or link a physical footing from Building Modeler.</div>';return;}
    const svg=buildSvg(f,res,currentView),wrap=document.createElement('div');wrap.innerHTML=svg;const node=wrap.firstElementChild;lastSvg=svg;
    const vp=ensureCad();if(vp){vp.setContent(node);if(vp.getOverlayEl())vp.getOverlayEl().style.display=showGrid?'':'none';global.requestAnimationFrame(()=>{const stage=document.getElementById('footing-drawing-stage');if(stage&&!stage.hidden)vp.fitToContent(35);});}else host.innerHTML=svg;
    const title=document.getElementById('footing-drawing-title');if(title)title.textContent=`${f.name} · ${currentView.toUpperCase()} · FULL-SIZE CAD DRAWING`;
  }
  function fit(){const vp=ensureCad();if(vp)vp.fitToContent(35);}
  function zoom(factor){const vp=ensureCad();if(vp)vp.zoomBy(factor);}
  function toggleGrid(value){showGrid=value==null?!showGrid:!!value;if(cad&&cad.getOverlayEl())cad.getOverlayEl().style.display=showGrid?'':'none';return showGrid;}
  function toggleAxes(value){showAxes=value==null?!showAxes:!!value;if(cad)cad.setToggle('showAxes',showAxes);return showAxes;}
  function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);}
  function exportSvg(f){if(!lastSvg)throw new Error('Render a footing drawing first.');const out=currentView==='sheet'&&global.App.FootingSheet.supports(f)?global.App.FootingSheet.build(f,null,{exporting:true}):lastSvg;download(`${(f&&f.name||'footing')}_${currentView}.svg`,out,'image/svg+xml');}
  function buildDxf(f,view=currentView){
    if(!f)throw new Error('Select a footing first.');const g=f.geometry||{},B=n(g.widthX,1800),L=n(g.widthY,2400),rows=[];
    const ln=(a,b,c,d,layer='FOOTING')=>rows.push(`0\nLINE\n8\n${layer}\n10\n${a}\n20\n${b}\n30\n0\n11\n${c}\n21\n${d}\n31\n0\n`);
    const txtD=(x,y,h,t,layer='ANNOTATION')=>rows.push(`0\nTEXT\n8\n${layer}\n10\n${x}\n20\n${y}\n30\n0\n40\n${h}\n1\n${String(t).replace(/[\r\n]/g,' ')}\n`);
    const circ=(x,y,r,layer='PILE')=>rows.push(`0\nCIRCLE\n8\n${layer}\n10\n${x}\n20\n${y}\n30\n0\n40\n${r}\n`);
    const pl=(pts,layer='FOOTING',closed=true)=>rows.push(`0\nLWPOLYLINE\n100\nAcDbEntity\n8\n${layer}\n100\nAcDbPolyline\n90\n${pts.length}\n70\n${closed?1:0}\n${pts.map(p=>`10\n${p[0]}\n20\n${p[1]}\n`).join('')}`);
    const family=f.profileType||'';
    const rotation=view==='section'?0:n(g.rotation)*Math.PI/180;
    const rotatePoint=p=>({x:p[0]*Math.cos(rotation)-p[1]*Math.sin(rotation),y:p[0]*Math.sin(rotation)+p[1]*Math.cos(rotation)});
    const gPts=outline(f).map(p=>{const q=rotatePoint(p);return [q.x,q.y];});
    if(view==='section'){
      const depth=n(g.thickness,500),embed=n(g.embedmentDepth,1500),span=(family==='combined-rectangular'||family==='combined-trapezoidal')?L:B,base=embed,top=base-depth;
      if(family==='isolated-sloped'){const edge=Math.max(50,Math.min(depth,n(g.edgeThickness,250))),edgeY=base-edge,topW=Math.min(span,n(g.topWidthX,600));pl([[-span/2,base],[span/2,base],[span/2,edgeY],[topW/2,top],[-topW/2,top],[-span/2,edgeY]],'FOOTING',true);}
      else if(family==='isolated-stepped'){const stepW=Math.min(span,n(g.stepWidthX,1500)),stepT=Math.min(depth,n(g.stepThickness,250));pl([[-span/2,base],[span/2,base],[span/2,top+stepT],[stepW/2,top+stepT],[stepW/2,top],[-stepW/2,top],[-stepW/2,top+stepT],[-span/2,top+stepT]],'FOOTING',true);}
      else pl([[-span/2,top],[span/2,top],[span/2,base],[-span/2,base]],'FOOTING',true);
      ln(-span,0,span,0,'SOIL');txtD(-span/2,50,70,'GROUND LEVEL');
    } else {
      pl(gPts,'FOOTING',true);
      if(family==='pile-cap')pilePoints(Math.max(2,Math.min(9,Math.round(n(g.pileCount,4)))),B,L,n(g.pileDiameter,450)).forEach(p=>{const q=rotatePoint([p.x,p.y]);circ(q.x,q.y,n(g.pileDiameter,450)/2,'PILE');});
      else if(family==='strip'){const wt=n(g.wallThickness,250);pl([[-wt/2,-L/2],[wt/2,-L/2],[wt/2,L/2],[-wt/2,L/2]].map(rotatePoint).map(p=>[p.x,p.y]),'COLUMN',true);}
      else supportPositions(f).forEach(p=>{const x=p.x,y=p.y,cx=n(g.columnX,300),cy=n(g.columnY,450);pl([[x-cx/2,y-cy/2],[x+cx/2,y-cy/2],[x+cx/2,y+cy/2],[x-cx/2,y+cy/2]].map(rotatePoint).map(q=>[q.x,q.y]),'COLUMN',true);});
      if(view==='reinforcement'){const cover=n(f.detailing.clearCover,50),sx=n(f.reinforcement.bottomX.spacing,150),sy=n(f.reinforcement.bottomY.spacing,150);const rln=(x1,y1,x2,y2,layer)=>{const a=rotatePoint([x1,y1]),b=rotatePoint([x2,y2]);ln(a.x,a.y,b.x,b.y,layer);};for(let y=-L/2+cover;y<=L/2-cover;y+=sx)rln(-B/2+cover,y,B/2-cover,y,'REBAR_X');for(let x=-B/2+cover;x<=B/2-cover;x+=sy)rln(x,-L/2+cover,x,L/2-cover,'REBAR_Y');}
      if(view==='pressure'){const q=f.lastDesign&&f.lastDesign.serviceBearing&&(f.lastDesign.serviceBearing.checkedCornerPressures||f.lastDesign.serviceBearing.cornerPressures)||[];gPts.forEach((p,i)=>txtD(p[0],p[1],65,`q${i+1}=${q[i]??'NA'}`,'SOIL_PRESSURE'));}
    }
    // Explicit millimetre dimensions are local to the footing axes, so their
    // extension and dimension lines rotate with the physical foundation.
    if(view!=='section'){
      const localLn=(x1,y1,x2,y2,layer='DIMENSION')=>{const a=rotatePoint([x1,y1]),b=rotatePoint([x2,y2]);ln(a.x,a.y,b.x,b.y,layer);};
      const localTxt=(x,y,h,t,layer='DIMENSION')=>{const p=rotatePoint([x,y]);txtD(p.x,p.y,h,t,layer);};
      const dimY=-L/2-320,dimX=B/2+340;
      localLn(-B/2,-L/2,-B/2,dimY+50);localLn(B/2,-L/2,B/2,dimY+50);localLn(-B/2,dimY,B/2,dimY);
      localTxt(0,dimY-75,75,`${B} mm`);
      localLn(B/2,-L/2,dimX,-L/2);localLn(B/2,L/2,dimX,L/2);localLn(dimX,-L/2,dimX,L/2);
      localTxt(dimX+80,0,75,`${L} mm`);
    }else{
      const depth=n(g.thickness,500),span=(family==='combined-rectangular'||family==='combined-trapezoidal')?L:B,dimY=n(g.embedmentDepth,1500)+240;
      ln(-span/2,-dimY,span/2,-dimY,'DIMENSION');txtD(0,-dimY-75,75,`${span} mm`,'DIMENSION');
      ln(span/2+240,0,span/2+240,depth,'DIMENSION');txtD(span/2+330,depth/2,75,`${depth} mm`,'DIMENSION');
    }
    txtD(0,L/2+250,100,`${f.name} ${view} ${B}x${L}mm`);
    const layers=[['FOOTING',7],['COLUMN',1],['REBAR_X',3],['REBAR_Y',4],['ANNOTATION',2],['DIMENSION',2],['SOIL_PRESSURE',6],['PILE',5],['SOIL',8]];
    const dxf=`0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n${layers.length}\n${layers.map(([name,color])=>`0\nLAYER\n2\n${name}\n70\n0\n62\n${color}\n6\nCONTINUOUS\n`).join('')}0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${rows.join('')}0\nENDSEC\n0\nEOF\n`;
    return dxf;
  }
  function exportDxf(f){const dxf=buildDxf(f,currentView==='sheet'?'plan':currentView);download(`${f.name}_${currentView}.dxf`,dxf,'application/dxf');return dxf;}
  global.App=global.App||{};
  global.App.FootingDrawing={render,buildSvg,buildDxf,fit,zoom,toggleGrid,toggleAxes,exportSvg,exportDxf,currentView:()=>currentView,setView(v){currentView=v;},pilePoints,supportPositions};
})(window);
