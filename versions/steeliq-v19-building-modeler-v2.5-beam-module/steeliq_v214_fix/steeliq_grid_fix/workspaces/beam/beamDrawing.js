/* Beam elevation and cross-section SVG drawing; drawings are schematic and dimension-aware. */
(function(global){
  'use strict';
  const esc=(v)=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
  const NS='http://www.w3.org/2000/svg';
  function sectionSvg(beam){
    const p=beam.geometry.sectionParameters||{},type=beam.profileType||'rectangular';
    const el={profileType:type,sectionParameters:p,width:n(p.flangeWidth||p.width||p.webWidth,230),depth:n(p.depth,450)};
    const outline=global.App.StructuralTypes.beamOutline(el);
    if(!outline.length)return '<div class="beam-property-note">Invalid section outline. Check flange and web dimensions.</div>';
    const maxX=Math.max(...outline.map(q=>q[0])),minX=Math.min(...outline.map(q=>q[0])),maxY=Math.max(...outline.map(q=>q[1])),minY=Math.min(...outline.map(q=>q[1]));
    const scale=Math.min(190/Math.max(1,maxX-minX),185/Math.max(1,maxY-minY));
    const midX=(minX+maxX)/2,midY=(minY+maxY)/2;
    const sx=x=>190+(x-midX)*scale,sy=z=>112-(z-midY)*scale;
    const pts=outline.map(q=>`${sx(q[0])},${sy(q[1])}`).join(' ');
    const D=n(p.depth,450),bf=n(p.flangeWidth||p.width||p.webWidth,230),bw=n(p.webWidth||p.width,230);
    const cover=n(beam.materials&&beam.materials.clearCover,30),st=beam.reinforcement&&beam.reinforcement.stirrups||{};
    const stDia=n(st.diameter,8),linkInset=cover+stDia/2;
    let webCentre=0;
    if(type==='l-beam')webCentre=-bf/2+bw/2;
    const left=webCentre-bw/2+linkInset,right=webCentre+bw/2-linkInset;
    const bottom=-D/2+linkInset,top=D/2-linkInset;
    const linkPath=`M${sx(left)} ${sy(bottom)}L${sx(right)} ${sy(bottom)}L${sx(right)} ${sy(top)}L${sx(left)} ${sy(top)}Z`;
    const b=beam.reinforcement||{},bottomSpec=b.bottom||{},topSpec=b.top||{};
    function barRow(spec,z,color){
      const count=Math.max(0,Math.min(8,Math.round(n(spec.count,2)))),dia=n(spec.diameter,16),radius=Math.max(2.8,Math.min(6,dia*scale/2));
      if(!count)return '';
      const usableL=left+linkInset*.35,usableR=right-linkInset*.35;
      const xs=count===1?[webCentre]:Array.from({length:count},(_,i)=>usableL+(usableR-usableL)*i/(count-1));
      return xs.map(x=>`<circle cx="${sx(x)}" cy="${sy(z)}" r="${radius}" fill="${color}" stroke="#7f1d1d" stroke-width=".8"/>`).join('');
    }
    const barDiaBottom=n(bottomSpec.diameter,16),barDiaTop=n(topSpec.diameter,12);
    const zBottom=-D/2+cover+stDia+barDiaBottom/2,zTop=D/2-cover-stDia-barDiaTop/2;
    const bars=barRow(bottomSpec,zBottom,'#e4774f')+barRow(topSpec,zTop,'#e4774f');
    const side=b.sideFace||{};let sideBars='';
    if(side.enabled){const spacing=Math.max(50,n(side.spacing,200)),dia=n(side.diameter,10),count=Math.max(0,Math.min(12,Math.ceil((D-2*cover)/spacing)-1));for(let i=1;i<=count;i++){const z=-D/2+cover+(D-2*cover)*i/(count+1),r=Math.max(2.4,Math.min(5,dia*scale/2));sideBars+=`<circle cx="${sx(left+linkInset*.5)}" cy="${sy(z)}" r="${r}" fill="#e5a84c" stroke="#854d0e" stroke-width=".7"/><circle cx="${sx(right-linkInset*.5)}" cy="${sy(z)}" r="${r}" fill="#e5a84c" stroke="#854d0e" stroke-width=".7"/>`;}}
    const linkDetails=`${Math.max(2,n(st.legs,2))} leg · ${stDia} mm @ ${n(st.supportSpacing,100)}/${n(st.midSpacing,150)} mm`;
    return `<svg viewBox="0 0 380 270" role="img" aria-label="Beam cross section with reinforcement"><defs><pattern id="beamConcreteHatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0" stroke="#9ca3af" stroke-opacity=".18" stroke-width=".7"/></pattern></defs><polygon points="${pts}" fill="#9ca3af" fill-opacity=".18" stroke="currentColor" stroke-width="2"/><polygon points="${pts}" fill="url(#beamConcreteHatch)" stroke="none"/><path d="${linkPath}" fill="none" stroke="#238caa" stroke-width="${Math.max(1.5,2.6*scale)}"/><g>${bars}${sideBars}</g><text x="190" y="226" text-anchor="middle" fill="currentColor" font-size="9">Bottom ${n(bottomSpec.count,2)}T${barDiaBottom} · Top ${n(topSpec.count,2)}T${barDiaTop}</text><text x="190" y="241" text-anchor="middle" fill="#238caa" font-size="8.5">Links: ${esc(linkDetails)}</text><text x="190" y="256" text-anchor="middle" fill="currentColor" font-size="9">${esc(type)} · ${D} mm deep · ${bw} mm web</text></svg>`;
  }
  function render(beam,analysis){
    const host=document.getElementById('beam-drawing-host');if(!host)return;
    if(!beam){host.innerHTML='<div class="panel-empty">Create or select a beam type to see its drawing.</div>';return;}
    const g=beam.geometry||{},p=g.sectionParameters||{},L=Math.max(1,n(g.spanLength,6000)),D=n(p.depth,450),x0=95,x1=905,y=210,scale=(x1-x0)/L,thick=Math.max(18,Math.min(58,D/14)),top=y-thick/2,bottom=y+thick/2;
    const loads=beam.loads&&beam.loads.cases||[],maxQ=Math.max(0,...loads.map(c=>Math.abs(n(c.udl))),...loads.flatMap(c=>(c.partialLoads||[]).map(x=>Math.abs(n(x.intensity)))));
    let loadSvg='';
    loads.forEach((c,idx)=>{
      const col=['#e58b44','#5aa6d8','#c27bd5','#58b98d'][idx%4];
      const parts=[{start:0,end:L,q:n(c.udl)} ,...(c.partialLoads||[]).map(a=>({start:n(a.start),end:n(a.end),q:n(a.intensity)}))].filter(a=>a.q!==0&&a.end>a.start);
      parts.forEach(part=>{const sx=x0+Math.max(0,part.start)*scale,ex=x0+Math.min(L,part.end)*scale,arrowY=top-48-Math.min(35,Math.abs(part.q)/Math.max(1,maxQ)*22);loadSvg+=`<path d="M${sx} ${arrowY}H${ex}" stroke="${col}" stroke-width="1.6"/><path d="${Array.from({length:Math.max(2,Math.floor((ex-sx)/34))},(_,i)=>{const xx=sx+(ex-sx)*(i+.5)/Math.max(2,Math.floor((ex-sx)/34));return `M${xx} ${arrowY+3}v${Math.max(10,top-arrowY-5)}m-4 -5l4 5 4 -5`;}).join(' ')}" stroke="${col}" fill="none" stroke-width="1.2"/><text x="${(sx+ex)/2}" y="${arrowY-5}" text-anchor="middle" fill="${col}" font-size="11">${esc(c.label||c.type)} · ${part.q} kN/m</text>`;});
      (c.pointLoads||[]).forEach(pt=>{const xx=x0+n(pt.position)*scale;loadSvg+=`<path d="M${xx} ${top-64}v${Math.max(12,top-(top-64)-3)}m-5 -7l5 7 5 -7" fill="none" stroke="${col}" stroke-width="1.8"/><text x="${xx+6}" y="${top-68}" fill="${col}" font-size="10">${n(pt.magnitude)} kN</text>`;});
    });
    const cover=n(beam.materials.clearCover,30),st=beam.reinforcement.stirrups||{},bar=beam.reinforcement.bottom||{},topBar=beam.reinforcement.top||{};
    let ties='';const numTies=Math.min(70,Math.max(2,Math.round(L/Math.max(75,n(st.midSpacing,150)))));for(let i=0;i<=numTies;i++){const xx=x0+cover+6+(x1-x0-2*cover-12)*i/numTies;ties+=`<path d="M${xx} ${top+6}v${thick-12}" stroke="#3c91a8" stroke-width="1" opacity=".68"/>`;}
    const longBars=`<path d="M${x0+cover} ${top+8}H${x1-cover} M${x0+cover} ${bottom-8}H${x1-cover}" stroke="#cc6a43" stroke-width="3" stroke-linecap="round"/><text x="${x0+cover}" y="${bottom+20}" fill="currentColor" font-size="10">Bottom ${n(bar.count,2)}T${n(bar.diameter,16)}</text><text x="${x1-cover}" y="${top+2}" text-anchor="end" fill="currentColor" font-size="10">Top ${n(topBar.count,2)}T${n(topBar.diameter,12)}</text>`;
    const supportLeft=beam.analysis.supportCondition==='cantilever-left'||beam.analysis.supportCondition==='propped-cantilever'?'fixed':'pin';
    function support(xx,type){return type==='fixed'?`<path d="M${xx} ${bottom+5}v32 M${xx-12} ${bottom+7}l12 12m-12 -4l12 12m-12 -4l12 12" stroke="currentColor" stroke-width="2" fill="none"/>`:`<path d="M${xx} ${bottom+4}l-17 24h34z" fill="#a1a1aa" fill-opacity=".3" stroke="currentColor" stroke-width="1.5"/><path d="M${xx-21} ${bottom+31}h42" stroke="currentColor" stroke-width="2"/>`;}
    const rightType=beam.analysis.supportCondition==='fixed-fixed'?'fixed':beam.analysis.supportCondition==='cantilever-left'?'none':'pin';
    const rightSupport=rightType==='none'?'':support(x1,rightType);
    const supports=(beam.analysis.supportPositions||[]).slice(1,-1).map(pos=>{const xx=x0+n(pos)*scale;return support(xx,'pin');}).join('');
    const reaction=analysis&&analysis.service&&analysis.service.reactions?analysis.service.reactions:[];
    const rxnText=reaction.slice(0,4).map((r,i)=>`<text x="${i===0?x0:x1}" y="${bottom+68+i*12}" text-anchor="${i===0?'start':'end'}" fill="#64748b" font-size="9">R${i+1}: ${(r.value/(r.dof%2===0?1000:1e6)).toFixed(2)} ${r.dof%2===0?'kN':'kN·m'}</text>`).join('');
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 390" role="img" aria-label="${esc(beam.name)} beam elevation"><defs><pattern id="beamGrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#94a3b8" stroke-opacity=".12" stroke-width=".7"/></pattern></defs><rect width="1000" height="390" fill="url(#beamGrid)"/><text x="40" y="30" fill="currentColor" font-size="15" font-weight="700">${esc(beam.name)} · ${esc(beam.profileType)} beam</text><text x="40" y="48" fill="#64748b" font-size="10">${esc(beam.physicalName||beam.story||'Design definition')} · ${L.toFixed(0)} mm</text>${loadSvg}<rect x="${x0}" y="${top}" width="${x1-x0}" height="${thick}" fill="#94a3b8" fill-opacity=".18" stroke="currentColor" stroke-width="1.7"/>${ties}${longBars}${support(x0,supportLeft)}${rightSupport}${supports}<path d="M${x0} ${bottom+93}v12 M${x1} ${bottom+93}v12 M${x0} ${bottom+101}H${x1}" stroke="currentColor" stroke-width="1"/><path d="M${x0+5} ${bottom+97}l-5 4 5 4 M${x1-5} ${bottom+97}l5 4 -5 4" stroke="currentColor" fill="none"/><text x="500" y="${bottom+91}" text-anchor="middle" fill="currentColor" font-size="11">${L.toFixed(0)} mm (centre-line span)</text>${rxnText}<text x="500" y="365" text-anchor="middle" fill="#64748b" font-size="10">Schematic only · verify bar anchorage, curtailment, support geometry and joint detailing separately.</text></svg>`;
    host.innerHTML=svg;
    const section=document.getElementById('beam-section-host');if(section)section.innerHTML=sectionSvg(beam);
    const meta=document.getElementById('beam-section-meta');if(meta){const sp=global.App.BeamAnalysis.sectionProperties(beam);meta.textContent=`A = ${(sp.area/100).toFixed(1)} cm² · I = ${(sp.I/1e6).toFixed(2)} ×10⁶ mm⁴ · Web ${sp.webWidth} mm · Overall depth ${sp.depth} mm`}
    const title=document.getElementById('beam-drawing-title');if(title)title.textContent=`${beam.name} · ${beam.physicalName||'Schedule type'} elevation`;
  }
  function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
  function exportSvg(){const svg=document.querySelector('#beam-drawing-host svg');if(!svg)throw new Error('Render a beam drawing first.');download(`${global.App.BeamProperties.current().name}_elevation.svg`,new XMLSerializer().serializeToString(svg),'image/svg+xml');}
  function exportDxf(beam){
    if(!beam)throw new Error('Select a beam first.');const L=n(beam.geometry.spanLength,6000),D=n(beam.geometry.sectionParameters.depth,450),rows=[];
    const line=(x1,y1,x2,y2,layer='BEAM')=>rows.push(`0\nLINE\n8\n${layer}\n10\n${x1}\n20\n${y1}\n30\n0\n11\n${x2}\n21\n${y2}\n31\n0\n`);
    const text=(x,y,h,s,layer='ANNOTATION')=>rows.push(`0\nTEXT\n8\n${layer}\n10\n${x}\n20\n${y}\n30\n0\n40\n${h}\n1\n${String(s).replace(/[\\\r\n]/g,' ')}\n`);
    line(0,0,L,0);line(0,D,L,D);line(0,0,0,D);line(L,0,L,D);
    const supports=beam.analysis.supportPositions||[0,L];supports.forEach(x=>{line(x,-90,x,-10,'SUPPORTS');line(x-70,-90,x+70,-90,'SUPPORTS');});
    (beam.loads.cases||[]).forEach(c=>{
      const drawUdl=(start,end,intensity,label)=>{
        const a=Math.max(0,Number(start)||0),b=Math.min(L,Number(end)||0),q=Number(intensity)||0;
        if(!(q!==0&&b>a))return;
        const step=Math.max(250,(b-a)/20);
        for(let x=a+Math.min(100,step/2);x<b;x+=step){line(x,150,x,25,'LOADS');line(x-22,43,x,25,'LOADS');line(x+22,43,x,25,'LOADS');}
        line(a,12,b,12,'LOADS');line(a,0,a,24,'LOADS');line(b,0,b,24,'LOADS');
        text((a+b)/2,165,35,`${label} ${q} kN/m`,'LOADS');
      };
      if(c.udl)drawUdl(0,L,c.udl,c.label||c.type);
      (c.partialLoads||[]).forEach((part,index)=>drawUdl(part.start,part.end,part.intensity,`${c.label||c.type} P${index+1}`));
      (c.pointLoads||[]).forEach(p=>{line(p.position,150,p.position,15,'LOADS');line(p.position-22,40,p.position,15,'LOADS');line(p.position+22,40,p.position,15,'LOADS');text(p.position+20,170,35,`${p.magnitude} kN`,'LOADS');});
    });
    line(0,-180,L,-180,'DIMENSIONS');line(0,-205,0,-155,'DIMENSIONS');line(L,-205,L,-155,'DIMENSIONS');text(L/2,-160,45,`${L} mm`,'DIMENSIONS');text(0,D+100,45,beam.name);
    const dxf=`0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${rows.join('')}0\nENDSEC\n0\nEOF\n`;
    download(`${beam.name}_elevation.dxf`,dxf,'application/dxf');
  }
  global.App=global.App||{};global.App.BeamDrawing={render,sectionSvg,exportSvg,exportDxf};
})(window);
