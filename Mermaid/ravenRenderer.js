/* RAVEN Renderer — deterministic SVG layout and shape rendering. */
(function (global) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs || {}).forEach(([k,v]) => n.setAttribute(k, String(v)));
    if (text != null) n.textContent = text;
    return n;
  };
  function layout(model, options={}) {
    const gapX = options.gapX || 85, gapY = options.gapY || 70, pad = options.padding || 50;
    const byId = new Map(model.shapes.map(s => [s.id,s]));
    const edges = model.connections.filter(c => byId.has(c.from) && byId.has(c.to));
    const outgoing = new Map(model.shapes.map(s => [s.id,[]]));
    const incoming = new Map(model.shapes.map(s => [s.id,[]]));
    edges.forEach(c => { outgoing.get(c.from).push(c.to); incoming.get(c.to).push(c.from); });

    // Assign stable ranks with breadth-first traversal. Unlike a topological sort,
    // this remains usable for cyclic graphs such as retry loops.
    const rank = new Map();
    const roots = model.shapes.filter(s => incoming.get(s.id).length === 0);
    const queue = (roots.length ? roots : model.shapes.slice(0,1)).map(s => s.id);
    queue.forEach(id => rank.set(id,0));
    for (let qi=0; qi<queue.length; qi++) {
      const id=queue[qi];
      outgoing.get(id).forEach(to => {
        if (!rank.has(to)) {
          rank.set(to,rank.get(id)+1);
          queue.push(to);
        }
      });
    }
    // Disconnected components receive their own ranks without disturbing known nodes.
    let nextRank = Math.max(0,...rank.values())+1;
    model.shapes.forEach(s => {
      if (!rank.has(s.id)) {
        rank.set(s.id,nextRank++);
        queue.push(s.id);
      }
    });

    // Keep branch outcomes at the same rank, then use incoming branch order for stable placement.
    const buckets = new Map();
    model.shapes.forEach(s => {
      const r=rank.get(s.id);
      if (!buckets.has(r)) buckets.set(r,[]);
      buckets.get(r).push(s);
    });

    // Prefer explicit branch outcomes side-by-side. A node with a shared rank
    // is placed in a horizontal row; ranks are vertical layers.
    const sortedRanks=[...buckets.keys()].sort((a,b)=>a-b);
    let y=pad, maxW=600;
    sortedRanks.forEach(r => {
      const row=buckets.get(r);
      const rowW=row.reduce((sum,s)=>sum+s.width,0)+gapX*Math.max(0,row.length-1);
      maxW=Math.max(maxW,rowW+pad*2);
      const xStart=Math.max(pad,(maxW-rowW)/2);
      const rowH=Math.max(...row.map(s=>s.height));
      let x=xStart;
      row.forEach(s=>{s.x=x;s.y=y+(rowH-s.height)/2;x+=s.width+gapX;});
      y+=rowH+gapY;
    });

    // Classify backward/cycle edges. These must route around the outside, not through nodes.
    const edgeRoutes = new Map();
    const maxX=Math.max(...model.shapes.map(s=>s.x+s.width),pad);
    const minX=Math.min(...model.shapes.map(s=>s.x),pad);
    const maxY=Math.max(...model.shapes.map(s=>s.y+s.height),pad);
    const minY=Math.min(...model.shapes.map(s=>s.y),pad);
    let loopIndex=0;
    edges.forEach((c,i) => {
      const a=byId.get(c.from), b=byId.get(c.to);
      const backward=rank.get(b.id)<=rank.get(a.id);
      if (backward) {
        const side=(loopIndex++ % 2===0)?'left':'right';
        const offset=28+Math.floor(loopIndex/2)*24;
        edgeRoutes.set(c,{kind:'loop',side,x:side==='left'?minX-offset:maxX+offset});
      } else {
        edgeRoutes.set(c,{kind:'forward'});
      }
    });
    return {width:Math.max(700,maxW+pad),height:Math.max(420,y+pad),byId,rank,edgeRoutes,minX,maxX,minY,maxY};
  }
  function render(model, options={}) {
    const geo=layout(model,options), svg=el('svg',{xmlns:NS,viewBox:`0 0 ${geo.width} ${geo.height}`,width:geo.width,height:geo.height,role:'img','aria-label':model.title||'RAVEN diagram'});
    const defs=el('defs');
    const marker=el('marker',{id:'raven-arrow',markerWidth:10,markerHeight:10,refX:8,refY:5,orient:'auto',markerUnits:'strokeWidth'});
    marker.appendChild(el('path',{d:'M0,0 L10,5 L0,10 z',fill:options.lineColor||'#22d3c5'})); defs.appendChild(marker); svg.appendChild(defs);
    const edges=el('g',{'class':'raven-edges','fill':'none','stroke':options.lineColor||'#22d3c5','stroke-width':2});
    model.connections.forEach(c=>{
      const a=geo.byId.get(c.from), b=geo.byId.get(c.to); if(!a||!b) return;
      const route=geo.edgeRoutes.get(c)||{kind:'forward'};
      let sx,sy,ex,ey,d,lx,ly;
      if(route.kind==='loop') {
        // Route cyclic/backward edges outside the node field using orthogonal segments.
        if(route.side==='left') {
          sx=a.x; sy=a.y+a.height/2; ex=b.x; ey=b.y+b.height/2;
          d=`M ${sx} ${sy} H ${route.x} V ${ey} H ${ex}`;
          lx=route.x-8; ly=(sy+ey)/2;
        } else {
          sx=a.x+a.width; sy=a.y+a.height/2; ex=b.x+b.width; ey=b.y+b.height/2;
          d=`M ${sx} ${sy} H ${route.x} V ${ey} H ${ex}`;
          lx=route.x+8; ly=(sy+ey)/2;
        }
      } else if (b.y >= a.y+a.height-2) {
        sx=a.x+a.width/2; sy=a.y+a.height; ex=b.x+b.width/2; ey=b.y;
        const mid=(sy+ey)/2; d=`M ${sx} ${sy} V ${mid} H ${ex} V ${ey}`;
        lx=(sx+ex)/2+10; ly=mid-7;
      } else {
        sx=a.x+a.width; sy=a.y+a.height/2; ex=b.x; ey=b.y+b.height/2;
        const mid=(sx+ex)/2; d=`M ${sx} ${sy} H ${mid} V ${ey} H ${ex}`;
        lx=mid; ly=ey-9;
      }
      edges.appendChild(el('path',{d,'marker-end':'url(#raven-arrow)'}));
      if(c.operator==='<->') edges.appendChild(el('path',{d,'marker-start':'url(#raven-arrow)'}));
      if(c.label) {
        const label=el('text',{x:lx,y:ly,fill:options.textColor||'#e5e7eb',stroke:'none','font-size':13,'text-anchor':'middle','paint-order':'stroke','stroke-width':4,'stroke-linejoin':'round'},c.label);
        label.setAttribute('stroke',options.labelBackground||'#101317');
        edges.appendChild(label);
      }
    });
    svg.appendChild(edges);
    const nodes=el('g',{'class':'raven-nodes'});
    model.shapes.forEach(s=>{
      const g=el('g',{ 'data-node-id':s.id, 'data-node-type':s.type, cursor:'pointer' });
      const x=s.x,y=s.y,w=s.width,h=s.height, fill=s.style.fill||options.fill||'#172033', stroke=s.style.stroke||options.stroke||'#64748b';
      if(s.type==='circle') g.appendChild(el('circle',{cx:x+w/2,cy:y+h/2,r:Math.min(w,h)/2,fill,stroke,'stroke-width':2}));
      else if(s.type==='oval') g.appendChild(el('ellipse',{cx:x+w/2,cy:y+h/2,rx:w/2,ry:h/2,fill,stroke,'stroke-width':2}));
      else if(s.type==='diamond') g.appendChild(el('polygon',{points:`${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}`,fill,stroke,'stroke-width':2}));
      else if(s.type==='triangle') g.appendChild(el('polygon',{points:`${x+w/2},${y} ${x+w},${y+h} ${x},${y+h}`,fill,stroke,'stroke-width':2}));
      else if(s.type==='hexagon') g.appendChild(el('polygon',{points:`${x+w*.22},${y} ${x+w*.78},${y} ${x+w},${y+h/2} ${x+w*.78},${y+h} ${x+w*.22},${y+h} ${x},${y+h/2}`,fill,stroke,'stroke-width':2}));
      else if(s.type==='parallelogram') g.appendChild(el('polygon',{points:`${x+18},${y} ${x+w},${y} ${x+w-18},${y+h} ${x},${y+h}`,fill,stroke,'stroke-width':2}));
      else g.appendChild(el('rect',{x,y,width:w,height:h,rx:s.type==='text'?7:4,fill,stroke,'stroke-width':2}));
      const lines=String(s.label||s.id).split('\n');
      const text=el('text',{x:x+w/2,y:y+h/2-(lines.length-1)*8,fill:options.textColor||'#e5e7eb','font-size':14,'font-family':'Inter,system-ui,sans-serif','text-anchor':'middle','dominant-baseline':'middle','pointer-events':'none'});
      lines.forEach((line,i)=>text.appendChild(el('tspan',{x:x+w/2,dy:i===0?0:17},line)));
      g.appendChild(text); nodes.appendChild(g);
    });
    svg.appendChild(nodes);
    return {svg, geometry:geo};
  }
  global.Raven=global.Raven||{};
  global.Raven.Renderer={render,layout,version:'0.1.0'};
})(window);
