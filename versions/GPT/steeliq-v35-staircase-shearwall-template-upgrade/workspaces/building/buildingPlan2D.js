/**
 * BuildingPlan2D — CAD-grid-backed 2D plan workstation for the unified
 * physical building model. The SVG is a projection of the same source
 * elements used by the 3D viewport; it does not maintain a second model.
 */
(function (global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const fmt = (value) => num(value).toLocaleString('en-IN', { maximumFractionDigits: 1 });
  const mmpx = 0.1;
  const padding = 700;

  let config = {};
  let viewport = null;
  let stage = null;
  let initialized = false;
  let activeTool = 'select';
  let activeLevelId = null;
  let pendingPoints = [];
  let geometryCache = [];
  let viewFlags = { cadGrid: true, grids: true, gridLabels: true, labels: true, slabs: true, footings: true, snap: true, objectSnap: true };
  let lastBoundsSignature = '';
  let lastLevelId = null;
  let lastPlanBounds = null;
  let selectedDimensionKey = null;

  function point(x, y) { return { x: num(x), y: num(y) }; }
  function dimensionKey(axis, startGridId, endGridId) { return `${axis}:${startGridId}:${endGridId}`; }
  function getGridDimensionPairs(model, axis) {
    if (global.App && global.App.BuildingModel && global.App.BuildingModel.getGridDimensionPairs) return global.App.BuildingModel.getGridDimensionPairs(model, axis);
    const grids = (model && model.grids && model.grids[axis] || []).slice().sort((a,b)=>num(a.position)-num(b.position));
    return grids.slice(0,-1).map((g,i)=>({axis,startGridId:g.id,endGridId:grids[i+1].id,startLabel:g.label,endLabel:grids[i+1].label,distance:num(grids[i+1].position)-num(g.position)}));
  }
  function rotatePoint(p, center, degrees) {
    const a = num(degrees) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const x = p.x - center.x, y = p.y - center.y;
    return { x: center.x + x * c - y * s, y: center.y + x * s + y * c };
  }
  function rectPolygon(center, width, height, rotation) {
    const hw = Math.max(1, num(width)) / 2, hh = Math.max(1, num(height)) / 2;
    return [[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]].map(([x,y]) => rotatePoint({x:center.x+x,y:center.y+y}, center, rotation));
  }
  function segmentPolygon(a, b, width) {
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length < 1e-6) return [];
    const nx = -dy / length * num(width) / 2, ny = dx / length * num(width) / 2;
    return [{x:a.x+nx,y:a.y+ny},{x:b.x+nx,y:b.y+ny},{x:b.x-nx,y:b.y-ny},{x:a.x-nx,y:a.y-ny}];
  }
  function rotatePoints(points, center, rotation) { return points.map((p) => rotatePoint(p, center, rotation)); }

  function elementVisibleAtLevel(element, model, level) {
    if (!level) return false;
    const levelZ = num(level.elevation);
    const getLevel = (id) => (model.storeys || []).find((s) => s.id === id);
    if (element.type === 'column' || element.type === 'wall') {
      const base = getLevel(element.baseStoreyId), top = getLevel(element.topStoreyId);
      return !!base && !!top && levelZ >= num(base.elevation) - 0.5 && levelZ < num(top.elevation) - 0.5;
    }
    if (element.type === 'beam') {
      const z = element.levelStoreyId ? num((getLevel(element.levelStoreyId) || {}).elevation, NaN) : num(element.start && element.start.z, NaN);
      return Number.isFinite(z) && Math.abs(z - levelZ) <= 1;
    }
    if (element.type === 'slab') {
      if (element.storeyId) return element.storeyId === level.id;
      const z = (element.corners || []).length ? element.corners.reduce((sum,p) => sum + num(p.z), 0) / element.corners.length : NaN;
      return Number.isFinite(z) && Math.abs(z - levelZ) <= 1;
    }
    if (element.type === 'stair') {
      const base = getLevel(element.baseStoreyId), top = getLevel(element.topStoreyId);
      return !!base && !!top && levelZ >= num(base.elevation) - 0.5 && levelZ <= num(top.elevation) + 0.5;
    }
    if (element.type === 'footing') {
      if (element.storeyId) return element.storeyId === level.id;
      const lowest = (model.storeys || []).slice().sort((a,b) => num(a.elevation)-num(b.elevation))[0];
      return !!lowest && lowest.id === level.id;
    }
    return false;
  }

  function geometryForElement(element, model) {
    const p = element.sectionParameters || {};
    const items = [];
    const pushPoly = (points, layer, closed = true, meta = {}) => {
      if (Array.isArray(points) && points.length >= (closed ? 3 : 2)) items.push(Object.assign({ kind: 'polyline', points: points.map((pt) => point(pt.x,pt.y)), closed, layer }, meta));
    };
    const pushCircle = (center, radius, layer, meta = {}) => {
      if (radius > 0) items.push(Object.assign({ kind: 'circle', center: point(center.x,center.y), radius: num(radius), layer }, meta));
    };
    const pushText = (position, text, layer = 'TEXT', meta = {}) => items.push(Object.assign({ kind: 'text', position: point(position.x,position.y), text: String(text || ''), height: 180, layer }, meta));
    const center = { x: num(element.x), y: num(element.y) };
    const rotation = num(element.rotation);

    if (element.type === 'column') {
      const outline = global.App.StructuralTypes ? global.App.StructuralTypes.columnOutline(element) : [];
      if (element.profileType === 'circular') {
        pushCircle(center, num(p.diameter, element.width) / 2, 'COLUMNS', { elementId: element.id, family: 'column', name: element.name });
      } else if (outline && outline.length >= 3) {
        const vertices = outline.map(([x,y]) => rotatePoint({x:center.x+x,y:center.y+y}, center, rotation));
        pushPoly(vertices, 'COLUMNS', true, { elementId: element.id, family: 'column', name: element.name, profileType: element.profileType });
      }
      pushText(center, element.name, 'TEXT', { elementId: element.id, family: 'column' });
    } else if (element.type === 'beam') {
      const a = point(element.start && element.start.x, element.start && element.start.y);
      const b = point(element.end && element.end.x, element.end && element.end.y);
      const poly = segmentPolygon(a,b,num(element.width,230));
      pushPoly(poly, 'BEAMS', true, { elementId: element.id, family: 'beam', name: element.name, profileType: element.profileType });
      pushText({x:(a.x+b.x)/2,y:(a.y+b.y)/2}, element.name, 'TEXT', { elementId: element.id, family: 'beam' });
    } else if (element.type === 'slab') {
      const corners = (element.corners || []).map((p0) => point(p0.x,p0.y));
      pushPoly(corners, 'SLABS', true, { elementId: element.id, family: 'slab', name: element.name, profileType: element.profileType });
      (element.openings || []).forEach((opening) => {
        const ring = opening && (opening.corners || opening.points);
        if (Array.isArray(ring) && ring.length >= 3) {
          pushPoly(ring.map((p0) => point(p0.x,p0.y)), 'SLAB_OPENINGS', true, {
            elementId: element.id, family: 'slab-opening', name: opening.name || 'Slab opening', openingId: opening.id || null,
          });
        }
      });
      if (corners.length >= 4 && ['one-way-ribbed','waffle'].includes(element.profileType)) {
        const spacing=Math.max(100,num(p.ribSpacing,600));
        const alongA={x:corners[1].x-corners[0].x,y:corners[1].y-corners[0].y};
        const acrossB={x:corners[3].x-corners[0].x,y:corners[3].y-corners[0].y};
        const acrossLength=Math.hypot(acrossB.x,acrossB.y);
        for(let d=spacing;d<acrossLength;d+=spacing){
          const t=d/acrossLength,offset={x:acrossB.x*t,y:acrossB.y*t};
          pushPoly([{x:corners[0].x+offset.x,y:corners[0].y+offset.y},{x:corners[1].x+offset.x,y:corners[1].y+offset.y}],'SLAB_RIBS',false,{elementId:element.id,family:'slab'});
        }
        if(element.profileType==='waffle'){
          const alongB={x:corners[3].x-corners[0].x,y:corners[3].y-corners[0].y};
          const alongLength=Math.hypot(alongA.x,alongA.y);
          for(let d=spacing;d<alongLength;d+=spacing){
            const t=d/alongLength,offset={x:alongA.x*t,y:alongA.y*t};
            pushPoly([{x:corners[0].x+offset.x,y:corners[0].y+offset.y},{x:corners[3].x+offset.x,y:corners[3].y+offset.y}],'SLAB_RIBS',false,{elementId:element.id,family:'slab'});
          }
        }
      }
      if (corners.length) {
        const c = corners.reduce((sum,p0) => ({x:sum.x+p0.x/corners.length,y:sum.y+p0.y/corners.length}),{x:0,y:0});
        pushText(c, element.name, 'TEXT', { elementId: element.id, family: 'slab' });
      }
    } else if (element.type === 'wall') {
      const a = point(element.start && element.start.x, element.start && element.start.y);
      const b = point(element.end && element.end.x, element.end && element.end.y);
      const t = num(element.thickness,200);
      pushPoly(segmentPolygon(a,b,t), 'WALLS', true, { elementId: element.id, family: 'wall', name: element.name, profileType: element.profileType });
      if (element.profileType === 'core') {
        const length = Math.max(t*2,num(p.returnLength,1500));
        const dx=b.x-a.x, dy=b.y-a.y, len=Math.max(1,Math.hypot(dx,dy));
        const n={x:-dy/len,y:dx/len};
        const returnA={x:a.x+n.x*length,y:a.y+n.y*length};
        const returnB={x:b.x+n.x*length,y:b.y+n.y*length};
        pushPoly(segmentPolygon(a,returnA,t),'WALLS',true,{elementId:element.id,family:'wall',name:element.name,profileType:'core'});
        pushPoly(segmentPolygon(b,returnB,t),'WALLS',true,{elementId:element.id,family:'wall',name:element.name,profileType:'core'});
      }
      pushText({x:(a.x+b.x)/2,y:(a.y+b.y)/2}, element.name, 'TEXT', { elementId: element.id, family: 'wall' });
    } else if (element.type === 'stair') {
      const definitions = model && model._stairDefinitions || [];
      const linkId = element.designLinks && element.designLinks.stair;
      const definition = definitions.find((item) => item.id === linkId) || (global.App.state && global.App.state.getStair ? global.App.state.getStair(linkId) : null) || (element.stairInstance && element.stairInstance.definitionSnapshot) || null;
      const base = model && (model.storeys || []).find((level) => level.id === element.baseStoreyId);
      const top = model && (model.storeys || []).find((level) => level.id === element.topStoreyId);
      if (definition && base && top && num(top.elevation) > num(base.elevation) && global.App.StairModel && global.App.StairGeometry) {
        const stair = global.App.StairModel.cloneStair(definition);
        stair.geometry = Object.assign({}, stair.geometry || {}, (element.stairInstance && element.stairInstance.geometry) || {}, { floorHeight: num(top.elevation) - num(base.elevation) });
        const geo = global.App.StairGeometry.compute(stair);
        const a = num(element.rotation) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
        const worldPoint = (p) => ({ x: num(element.x) + p.x * c - p.y * sn, y: num(element.y) + p.x * sn + p.y * c });
        const flightCentres = [];
        geo.flights.forEach((flight) => {
          const outline = global.App.StairGeometry.flightPlanRect(geo, flight, 0, flight.L).map(worldPoint);
          pushPoly(outline, 'STAIRS', true, { elementId: element.id, family: 'stair', name: element.name, detail: 'flight-outline' });
          for (let index = 0; index < flight.n; index++) {
            const s = Math.min(flight.L, flight.lb + index * geo.T);
            const start = worldPoint(global.App.StairGeometry.planPoint(geo, flight, s, 0));
            const end = worldPoint(global.App.StairGeometry.planPoint(geo, flight, s, flight.W));
            pushPoly([start, end], 'STAIR_TREADS', false, { elementId: element.id, family: 'stair', name: element.name, detail: 'riser-line' });
          }
          const centreLocal = global.App.StairGeometry.planPoint(geo, flight, Math.max(0, flight.lb + flight.run / 2), geo.W / 2);
          flightCentres.push(worldPoint(centreLocal));
        });
        global.App.StairGeometry.landingPolygons(stair, geo).forEach((landing) => {
          const polygon = landing.poly.map(worldPoint);
          pushPoly(polygon, 'STAIR_LANDINGS', true, { elementId: element.id, family: 'stair', name: element.name, detail: `${landing.kind}-landing` });
        });
        const centre = flightCentres.length ? flightCentres[Math.floor(flightCentres.length / 2)] : worldPoint({ x: geo.planBounds.minX, y: geo.planBounds.minY });
        pushText(centre, `${element.name} · ${geo.N}R`, 'TEXT', { elementId: element.id, family: 'stair' });
        // A plan-direction arrow communicates the intended upward travel without suggesting an analytical load path.
        const first = geo.flights[0];
        const arrowA = worldPoint(global.App.StairGeometry.planPoint(geo, first, first.lb + first.run * 0.25, geo.W / 2));
        const arrowB = worldPoint(global.App.StairGeometry.planPoint(geo, first, first.lb + first.run * 0.72, geo.W / 2));
        pushPoly([arrowA, arrowB], 'STAIR_DIRECTION', false, { elementId: element.id, family: 'stair', name: element.name, detail: 'up-direction' });
      } else {
        pushText(center, `${element.name} · UNLINKED`, 'TEXT', { elementId: element.id, family: 'stair' });
      }
    } else if (element.type === 'footing') {
      const w = num(element.widthX,1800), h = num(element.widthY,1800);
      let poly;
      if (element.profileType === 'combined-trapezoidal') {
        const far = Math.min(w, Math.max(1,num(p.endWidthX,w*0.55)));
        poly = [[-w/2,-h/2],[w/2,-h/2],[far/2,h/2],[-far/2,h/2]].map(([x,y])=>rotatePoint({x:center.x+x,y:center.y+y},center,rotation));
      } else poly = rectPolygon(center,w,h,rotation);
      pushPoly(poly,'FOUNDATIONS',true,{elementId:element.id,family:'footing',name:element.name,profileType:element.profileType});
      if (element.profileType === 'pile-cap') {
        const count=Math.max(1,Math.min(9,Math.round(num(p.pileCount,4)))), cols=Math.ceil(Math.sqrt(count)), rows=Math.ceil(count/cols);
        const diameter=Math.max(1,num(p.pileDiameter,450));
        for(let i=0;i<count;i++){
          const col=i%cols,row=Math.floor(i/cols);
          const lx=cols===1?0:((col-(cols-1)/2)*(w-diameter*1.8)/(cols-1));
          const ly=rows===1?0:((row-(rows-1)/2)*(h-diameter*1.8)/(rows-1));
          const c=rotatePoint({x:center.x+lx,y:center.y+ly},center,rotation);
          pushCircle(c,diameter/2,'PILES',{elementId:element.id,family:'footing',name:element.name});
        }
      }
      pushText(center,element.name,'TEXT',{elementId:element.id,family:'footing'});
    }
    return items;
  }

  function getLevelGeometry(model, level) {
    return (model.physicalElements || []).filter((el) => elementVisibleAtLevel(el,model,level)).flatMap((element) => geometryForElement(element, model));
  }

  function boundsFor(model, geometry) {
    const xs=[],ys=[];
    (model.grids && model.grids.x || []).forEach((g)=>xs.push(num(g.position)));
    (model.grids && model.grids.y || []).forEach((g)=>ys.push(num(g.position)));
    geometry.forEach((item)=>{
      if(item.kind==='polyline') item.points.forEach((p)=>{xs.push(p.x);ys.push(p.y);});
      else if(item.kind==='circle'){xs.push(item.center.x-item.radius,item.center.x+item.radius);ys.push(item.center.y-item.radius,item.center.y+item.radius);}
      else if(item.kind==='text'){xs.push(item.position.x);ys.push(item.position.y);}
    });
    if(xs.length<2){xs.push(0,8000);} if(ys.length<2){ys.push(0,8000);}
    const minX=Math.min(...xs)-2000,maxX=Math.max(...xs)+2000,minY=Math.min(...ys)-2000,maxY=Math.max(...ys)+2000;
    return {minX,maxX,minY,maxY};
  }

  function dxfPair(code,value){return `${code}\n${value}\n`;}
  function dxfFromGeometry(items, grids, bounds, options) {
    const opts=options||{};
    const layerNames=['0','GRIDS','GRID_DIMS','COLUMNS','BEAMS','SLABS','SLAB_OPENINGS','SLAB_RIBS','WALLS','STAIRS','STAIR_TREADS','STAIR_LANDINGS','STAIR_DIRECTION','FOUNDATIONS','PILES','TEXT'];
    const colors={0:7,GRIDS:8,GRID_DIMS:8,COLUMNS:1,BEAMS:4,SLABS:3,SLAB_OPENINGS:1,SLAB_RIBS:3,WALLS:6,STAIRS:30,STAIR_TREADS:30,STAIR_LANDINGS:30,STAIR_DIRECTION:1,FOUNDATIONS:2,PILES:5,TEXT:7};
    // AutoCAD 2000 DXF (AC1015) supports an explicit INSUNITS declaration.
    // The project model is millimetre-based, so set $INSUNITS=4 and metric measurement.
    let out=dxfPair(0,'SECTION')+dxfPair(2,'HEADER')
      +dxfPair(9,'$ACADVER')+dxfPair(1,'AC1015')
      +dxfPair(9,'$INSUNITS')+dxfPair(70,4)
      +dxfPair(9,'$MEASUREMENT')+dxfPair(70,1)
      +dxfPair(9,'$LUNITS')+dxfPair(70,2)
      +dxfPair(9,'$LUPREC')+dxfPair(70,0)
      +dxfPair(0,'ENDSEC');
    out+=dxfPair(0,'SECTION')+dxfPair(2,'TABLES')+dxfPair(0,'TABLE')+dxfPair(2,'LAYER')+dxfPair(70,layerNames.length);
    layerNames.forEach((name)=>{out+=dxfPair(0,'LAYER')+dxfPair(2,name)+dxfPair(70,0)+dxfPair(62,colors[name]||7)+dxfPair(6,'CONTINUOUS');});
    out+=dxfPair(0,'ENDTAB')+dxfPair(0,'ENDSEC')+dxfPair(0,'SECTION')+dxfPair(2,'ENTITIES');
    const line=(a,b,layer)=>{out+=dxfPair(0,'LINE')+dxfPair(8,layer)+dxfPair(10,a.x)+dxfPair(20,a.y)+dxfPair(30,0)+dxfPair(11,b.x)+dxfPair(21,b.y)+dxfPair(31,0);};
    const text=(position,value,height,layer='TEXT')=>{
      const clean=String(value||'').replace(/[<>\\]/g,' ').slice(0,80);
      if(!clean)return;
      out+=dxfPair(0,'TEXT')+dxfPair(8,layer)+dxfPair(10,position.x)+dxfPair(20,position.y)+dxfPair(30,0)+dxfPair(40,height)+dxfPair(1,clean);
    };
    (grids.x||[]).forEach((g)=>{
      const x=num(g.position);
      line({x,y:bounds.minY},{x,y:bounds.maxY},'GRIDS');
      text({x:x+60,y:bounds.maxY-220},g.label,180,'TEXT');
    });
    (grids.y||[]).forEach((g)=>{
      const y=num(g.position);
      line({x:bounds.minX,y},{x:bounds.maxX,y},'GRIDS');
      text({x:bounds.minX+60,y:y+60},g.label,180,'TEXT');
    });
    if(opts.dimensions!==false){
      const sortedX=(grids.x||[]).slice().sort((a,b)=>num(a.position)-num(b.position));
      const sortedY=(grids.y||[]).slice().sort((a,b)=>num(a.position)-num(b.position));
      const dimY=bounds.maxY+5600, dimX=bounds.minX-5600;
      for(let i=0;i<sortedX.length-1;i++){
        const a=sortedX[i],b=sortedX[i+1],x1=num(a.position),x2=num(b.position),mid=(x1+x2)/2;
        line({x:x1,y:dimY},{x:x2,y:dimY},'GRID_DIMS');
        line({x:x1,y:dimY-900},{x:x1,y:dimY+150},'GRID_DIMS');
        line({x:x2,y:dimY-900},{x:x2,y:dimY+150},'GRID_DIMS');
        text({x:mid-(fmt(x2-x1).length*34+150),y:dimY+220},`${fmt(x2-x1)} mm`,120,'GRID_DIMS');
      }
      for(let i=0;i<sortedY.length-1;i++){
        const a=sortedY[i],b=sortedY[i+1],y1=num(a.position),y2=num(b.position),mid=(y1+y2)/2;
        line({x:dimX,y:y1},{x:dimX,y:y2},'GRID_DIMS');
        line({x:dimX-150,y:y1},{x:dimX+900,y:y1},'GRID_DIMS');
        line({x:dimX-150,y:y2},{x:dimX+900,y:y2},'GRID_DIMS');
        text({x:dimX-420,y:mid},`${fmt(y2-y1)} mm`,120,'GRID_DIMS');
      }
    }
    items.forEach((item)=>{
      if(item.kind==='polyline'){
        if(item.points.length<2)return;
        out+=dxfPair(0,'POLYLINE')+dxfPair(8,item.layer)+dxfPair(66,1)+dxfPair(70,item.closed?1:0)+dxfPair(10,0)+dxfPair(20,0)+dxfPair(30,0);
        item.points.forEach((p)=>{out+=dxfPair(0,'VERTEX')+dxfPair(8,item.layer)+dxfPair(10,p.x)+dxfPair(20,p.y)+dxfPair(30,0);});
        out+=dxfPair(0,'SEQEND')+dxfPair(8,item.layer);
      } else if(item.kind==='circle'){
        out+=dxfPair(0,'CIRCLE')+dxfPair(8,item.layer)+dxfPair(10,item.center.x)+dxfPair(20,item.center.y)+dxfPair(30,0)+dxfPair(40,item.radius);
      } else if(item.kind==='text'){
        text(item.position,item.text,item.height,item.layer);
      }
    });
    out+=dxfPair(0,'ENDSEC')+dxfPair(0,'EOF');
    return out;
  }

  function toSvg(model, geometry, level) {
    const bounds=boundsFor(model,geometry);
    const w=(bounds.maxX-bounds.minX)*mmpx+padding*2, h=(bounds.maxY-bounds.minY)*mmpx+padding*2;
    const ox=padding-bounds.minX*mmpx, oy=padding+bounds.maxY*mmpx;
    const map=(p)=>({x:p.x*mmpx+ox,y:oy-p.y*mmpx});
    const parts=[];
    const gridStroke=13*mmpx, gridDash=`${95*mmpx} ${65*mmpx}`;
    const bubbleRadius=140*mmpx, bubbleStroke=12*mmpx, gridFont=180*mmpx;
    const selected = (axis, a, b) => selectedDimensionKey === dimensionKey(axis,a,b);
    const pillMarkup=(cx,cy,label,isSelected)=>{
      const font=140*mmpx, height=250*mmpx, width=Math.max(760*mmpx, (String(label).length*68+220)*mmpx);
      const x=cx-width/2,y=cy-height/2;
      return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${height/2}" fill="${isSelected?'#fff4e5':'#f7f9fb'}" stroke="${isSelected?'#e68a27':'#83939f'}" stroke-width="${(isSelected?22:14)*mmpx}"/><text x="${cx}" y="${cy+font*.34}" fill="${isSelected?'#9a5316':'#405261'}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${font}" font-weight="700">${esc(label)}</text>`;
    };
    if(viewFlags.grids){
      (model.grids.x||[]).forEach((g)=>{
        const x=map({x:num(g.position),y:0}).x;
        parts.push(`<line class="plan-grid" x1="${x}" y1="${padding/2}" x2="${x}" y2="${h-padding/2}" stroke="#8d9aa4" stroke-width="${gridStroke}" stroke-dasharray="${gridDash}" opacity=".34" fill="none"/>`);
        if(viewFlags.gridLabels) parts.push(`<g class="plan-grid-bubble"><circle cx="${x}" cy="${padding/2-80*mmpx}" r="${bubbleRadius}" fill="#f7f9fb" stroke="#8796a0" stroke-width="${bubbleStroke}"/><text x="${x}" y="${padding/2-45*mmpx}" fill="#405261" text-anchor="middle" font-family="Arial,sans-serif" font-size="${gridFont}" font-weight="600">${esc(g.label)}</text></g>`);
      });
      (model.grids.y||[]).forEach((g)=>{
        const y=map({x:0,y:num(g.position)}).y;
        parts.push(`<line class="plan-grid" x1="${padding/2}" y1="${y}" x2="${w-padding/2}" y2="${y}" stroke="#8d9aa4" stroke-width="${gridStroke}" stroke-dasharray="${gridDash}" opacity=".34" fill="none"/>`);
        if(viewFlags.gridLabels) parts.push(`<g class="plan-grid-bubble"><circle cx="${padding/2-80*mmpx}" cy="${y}" r="${bubbleRadius}" fill="#f7f9fb" stroke="#8796a0" stroke-width="${bubbleStroke}"/><text x="${padding/2-80*mmpx}" y="${y+35*mmpx}" fill="#405261" text-anchor="middle" font-family="Arial,sans-serif" font-size="${gridFont}" font-weight="600">${esc(g.label)}</text></g>`);
      });
      // HTML-like dimension pills sit between adjacent grid bubbles. They are
      // model-space annotations, so the whole chain scales with CAD zoom.
      if(viewFlags.gridLabels){
        const dimY=padding/2-420*mmpx;
        getGridDimensionPairs(model,'x').forEach((pair)=>{
          const x1=map({x:num((model.grids.x||[]).find(g=>g.id===pair.startGridId).position),y:0}).x;
          const x2=map({x:num((model.grids.x||[]).find(g=>g.id===pair.endGridId).position),y:0}).x;
          const key=dimensionKey('x',pair.startGridId,pair.endGridId), active=selected('x',pair.startGridId,pair.endGridId), label=`${fmt(pair.distance)} mm`, mid=(x1+x2)/2;
          parts.push(`<g class="plan-grid-dimension ${active?'is-selected':''}" data-grid-dimension="1" data-grid-axis="x" data-grid-start-id="${esc(pair.startGridId)}" data-grid-end-id="${esc(pair.endGridId)}" data-dimension-key="${esc(key)}">`+
            `<line x1="${x1}" y1="${dimY}" x2="${x2}" y2="${dimY}" stroke="${active?'#e68a27':'#657887'}" stroke-width="${16*mmpx}"/>`+
            `<line x1="${x1}" y1="${dimY-45*mmpx}" x2="${x1}" y2="${dimY+70*mmpx}" stroke="#657887" stroke-width="${16*mmpx}"/><line x1="${x2}" y1="${dimY-45*mmpx}" x2="${x2}" y2="${dimY+70*mmpx}" stroke="#657887" stroke-width="${16*mmpx}"/>`+
            `<line class="dimension-hit-area" x1="${x1}" y1="${dimY}" x2="${x2}" y2="${dimY}" stroke="transparent" stroke-width="${320*mmpx}"/>`+
            pillMarkup(mid,dimY,label,active)+`</g>`);
        });
        const dimX=padding/2-420*mmpx;
        getGridDimensionPairs(model,'y').forEach((pair)=>{
          const y1=map({x:0,y:num((model.grids.y||[]).find(g=>g.id===pair.startGridId).position)}).y;
          const y2=map({x:0,y:num((model.grids.y||[]).find(g=>g.id===pair.endGridId).position)}).y;
          const key=dimensionKey('y',pair.startGridId,pair.endGridId), active=selected('y',pair.startGridId,pair.endGridId), label=`${fmt(pair.distance)} mm`, mid=(y1+y2)/2;
          parts.push(`<g class="plan-grid-dimension ${active?'is-selected':''}" data-grid-dimension="1" data-grid-axis="y" data-grid-start-id="${esc(pair.startGridId)}" data-grid-end-id="${esc(pair.endGridId)}" data-dimension-key="${esc(key)}">`+
            `<line x1="${dimX}" y1="${y1}" x2="${dimX}" y2="${y2}" stroke="${active?'#e68a27':'#657887'}" stroke-width="${16*mmpx}"/>`+
            `<line x1="${dimX-45*mmpx}" y1="${y1}" x2="${dimX+70*mmpx}" y2="${y1}" stroke="#657887" stroke-width="${16*mmpx}"/><line x1="${dimX-45*mmpx}" y1="${y2}" x2="${dimX+70*mmpx}" y2="${y2}" stroke="#657887" stroke-width="${16*mmpx}"/>`+
            `<line class="dimension-hit-area" x1="${dimX}" y1="${y1}" x2="${dimX}" y2="${y2}" stroke="transparent" stroke-width="${320*mmpx}"/>`+
            pillMarkup(dimX,mid,label,active)+`</g>`);
        });
      }
    }
    const layerVisible=(layer)=>layer==='SLABS'||layer==='SLAB_RIBS'||layer==='SLAB_OPENINGS'?viewFlags.slabs:layer==='FOUNDATIONS'||layer==='PILES'?viewFlags.footings:true;
    geometry.forEach((item)=>{
      if(!layerVisible(item.layer))return;
      const isSelected=item.elementId && item.elementId===model.selectedElementId;
      const color=isSelected?'#e68a27':({COLUMNS:'#334e68',BEAMS:'#287a9b',SLABS:'#6d9b87',SLAB_OPENINGS:'#b64d4d',WALLS:'#916d83',STAIRS:'#9a7445',STAIR_TREADS:'#b28a56',STAIR_LANDINGS:'#c0a47a',STAIR_DIRECTION:'#c36b30',FOUNDATIONS:'#9b8253',PILES:'#8b6b43',TEXT:'#394957'}[item.layer]||'#455a64');
      const attr=`data-element-id="${esc(item.elementId||'')}"`;
      if(item.kind==='polyline'){
        const pts=item.points.map((p)=>{const q=map(p);return `${q.x},${q.y}`;}).join(' ');
        if(item.layer==='SLAB_OPENINGS') parts.push(`<polyline ${attr} points="${pts}" fill="none" stroke="#b64d4d" stroke-width="${30*mmpx}" stroke-dasharray="${110*mmpx} ${65*mmpx}"/>`);
        else if(item.layer==='SLAB_RIBS') parts.push(`<polyline ${attr} points="${pts}" fill="none" stroke="#6d9b87" stroke-width="${20*mmpx}" stroke-dasharray="${70*mmpx} ${45*mmpx}"/>`);
        else if(item.layer==='STAIR_TREADS' || item.layer==='STAIR_DIRECTION') parts.push(`<polyline ${attr} points="${pts}" fill="none" stroke="${color}" stroke-width="${(item.layer==='STAIR_DIRECTION'?34:22)*mmpx}" stroke-linecap="round" ${item.layer==='STAIR_DIRECTION'?'marker-end="url(#stair-arrow)"':''}/>`);
        else {
          const fill=item.layer==='SLABS'?'#8bb7a2':item.layer==='FOUNDATIONS'?'#d4b77d':'#ffffff';
          const opacity=item.layer==='SLABS'?.16:item.layer==='FOUNDATIONS'?.13:.04;
          const tag=item.closed?'polygon':'polyline';
          parts.push(`<${tag} ${attr} points="${pts}" fill="${item.closed?fill:'none'}" fill-opacity="${opacity}" stroke="${color}" stroke-width="${(isSelected?32:22)*mmpx}" stroke-linejoin="round"/>`);
        }
      } else if(item.kind==='circle'){
        const c=map(item.center),r=item.radius*mmpx;
        parts.push(`<circle ${attr} cx="${c.x}" cy="${c.y}" r="${r}" fill="${item.layer==='PILES'?'#b99b6d':'#d6e0e7'}" fill-opacity=".2" stroke="${color}" stroke-width="${22*mmpx}"/>`);
      } else if(item.kind==='text'&&viewFlags.labels){
        const p=map(item.position);
        parts.push(`<text ${attr} x="${p.x+95*mmpx}" y="${p.y-75*mmpx}" fill="#314454" font-family="Arial,sans-serif" font-size="${item.height*mmpx}" font-weight="600">${esc(item.text)}</text>`);
      }
    });
    if(pendingPoints.length){
      const pts=pendingPoints.map(map);
      pts.forEach((p)=>parts.push(`<circle cx="${p.x}" cy="${p.y}" r="${70*mmpx}" fill="#e68a27" stroke="#fff" stroke-width="${18*mmpx}"/>`));
      if(pts.length>1) parts.push(`<polyline points="${pts.map(p=>`${p.x},${p.y}`).join(' ')}" fill="none" stroke="#e68a27" stroke-width="${24*mmpx}" stroke-dasharray="${90*mmpx} ${60*mmpx}"/>`);
    }
    return {svg:`<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(level ? level.name : 'Building plan')}"><defs><marker id="stair-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6 Z" fill="#c36b30"/></marker></defs><g class="building-plan-drawing">${parts.join('')}</g></svg>`,bounds,origin:{x:ox,y:oy},width:w,height:h};
  }

  function init(options) {
    config=Object.assign({},config,options||{});
    stage=typeof config.stage==='string'?document.getElementById(config.stage):config.stage;
    if(!stage||!global.App||!global.App.CadViewport)return false;
    if(initialized)return true;
    viewport=global.App.CadViewport.create({
      id:'building-plan-cad',stage,mode:'full',mmToPx:mmpx,autoSpacing:true,
      initialScale:1,initialPanX:0,initialPanY:0,showAxes:true,showMiniAxes:true,
      showCursorCoord:true,showScaleBar:true,showCrosshair:false,enableOriginDrag:false,
      hud:{autoCreate:false,autoCreateSettings:false},
      onPointerWorld:(world)=>{if(typeof config.onPointer==='function')config.onPointer(world);}
    });
    if(!viewport)return false;
    viewport.init();
    const onClick=(event)=>{
      if(event.button!==0)return;
      const dimensionHit=event.target.closest&&event.target.closest('[data-grid-dimension]');
      const hit=event.target.closest&&event.target.closest('[data-element-id]');
      if(activeTool==='select'){
        if(dimensionHit){
          if(typeof config.onGridDimensionSelect==='function')config.onGridDimensionSelect({axis:dimensionHit.getAttribute('data-grid-axis'),startGridId:dimensionHit.getAttribute('data-grid-start-id'),endGridId:dimensionHit.getAttribute('data-grid-end-id')});
          return;
        }
        if(typeof config.onSelect==='function')config.onSelect(hit&&hit.getAttribute('data-element-id')||null);
        return;
      }
      const rect=stage.getBoundingClientRect();
      let world=viewport.screenToWorld(event.clientX-rect.left,event.clientY-rect.top);
      if(viewFlags.snap||viewFlags.objectSnap)world=snapToStructuralGrid(world,config.modelProvider&&config.modelProvider());
      if(typeof config.onPlace==='function')config.onPlace(world);
    };
    stage.addEventListener('click',onClick);
    stage.addEventListener('contextmenu',(e)=>e.preventDefault());
    stage._buildingPlanClick=onClick;
    initialized=true;
    return true;
  }

  function snapToStructuralGrid(world,model){
    if(!model||!model.grids)return world;
    const view=viewport?viewport.getView():{scale:1};
    const pxPerMm=mmpx*Math.max(0.1,view.scale||1), tolerance=12/pxPerMm;
    let x=world.x,y=world.y;
    if(viewFlags.objectSnap){
      const candidates=[];
      const level=(model.storeys||[]).find((item)=>item.id===activeLevelId)||null;
      (model.physicalElements||[]).filter((element)=>elementVisibleAtLevel(element,model,level)).forEach((element)=>{
        if(element.type==='column'||element.type==='footing') candidates.push({x:num(element.x),y:num(element.y)});
        if(element.type==='beam'||element.type==='wall'){
          if(element.start)candidates.push(point(element.start.x,element.start.y));
          if(element.end)candidates.push(point(element.end.x,element.end.y));
        }
        if(element.type==='slab')(element.corners||[]).forEach((p)=>candidates.push(point(p.x,p.y)));
      });
      const best=candidates.map((p)=>({p,d:Math.hypot((p.x-x)*pxPerMm,(p.y-y)*pxPerMm)})).sort((a,b)=>a.d-b.d)[0];
      if(best&&best.d<=12)return {x:best.p.x,y:best.p.y};
    }
    if(!viewFlags.snap)return {x,y};
    const nearest=(items,value)=>items.reduce((best,g)=>Math.abs(num(g.position)-value)<Math.abs((best?num(best.position):Infinity)-value)?g:best,null);
    const gx=nearest(model.grids.x||[],x),gy=nearest(model.grids.y||[],y);
    if(gx&&Math.abs(num(gx.position)-x)*pxPerMm<=12)x=num(gx.position);
    if(gy&&Math.abs(num(gy.position)-y)*pxPerMm<=12)y=num(gy.position);
    // Also snap to the adaptive minor CAD-grid increment when the pointer is
    // close enough to a visible line; structural axes above retain priority.
    const nice=[1,2,2.5,5,10,20,25,50,100,200,250,500,1000,2000,2500,5000,10000];
    const target=22/pxPerMm;
    const step=nice.reduce((best,value)=>Math.abs(value-target)<Math.abs(best-target)?value:best,nice[0]);
    const sx=Math.round(x/step)*step,sy=Math.round(y/step)*step;
    if(Math.abs(sx-x)*pxPerMm<=8)x=sx;
    if(Math.abs(sy-y)*pxPerMm<=8)y=sy;
    return {x,y};
  }

  function render(model, options) {
    if(!model)return;
    config=Object.assign({},config,options||{});
    activeLevelId=config.levelId||activeLevelId||(model.storeys[0]&&model.storeys[0].id);
    const level=(model.storeys||[]).find((s)=>s.id===activeLevelId)||(model.storeys||[])[0]||null;
    const geometry=getLevelGeometry(model,level);
    geometryCache=geometry;
    const built=toSvg(model,geometry,level);
    if(!initialized&&stage) init(config);
    if(!viewport)return;
    const oldOrigin=viewport.getOrigin(),oldView=viewport.getView();
    const signature=[built.bounds.minX,built.bounds.maxX,built.bounds.minY,built.bounds.maxY].join('|');
    const first=!lastBoundsSignature;
    const changed=signature!==lastBoundsSignature;
    viewport.setContent(new DOMParser().parseFromString(built.svg,'image/svg+xml').documentElement);
    viewport.setOrigin(built.origin.x,built.origin.y);
    if(first || lastLevelId!==activeLevelId){
      global.requestAnimationFrame(()=>viewport&&viewport.fitToContent(56));
    } else if(changed){
      // Keep existing world coordinates anchored at the same screen position
      // as model extents grow or shrink around the drawing.
      const dx=(oldOrigin.x-built.origin.x)*oldView.scale,dy=(oldOrigin.y-built.origin.y)*oldView.scale;
      viewport.sync(oldView.scale,oldView.panX+dx,oldView.panY+dy,built.origin.x,built.origin.y);
    }
    lastBoundsSignature=signature;lastLevelId=activeLevelId;lastPlanBounds=built.bounds;
  }

  function setTool(tool){activeTool=['select','column','beam','slab','wall','footing'].includes(tool)?tool:'select';if(stage)stage.dataset.activeTool=activeTool;}
  function setSelectedGridDimension(selection){selectedDimensionKey=selection&&selection.axis?dimensionKey(selection.axis,selection.startGridId,selection.endGridId):null;}
  function setLevel(id){if(activeLevelId!==id){activeLevelId=id;lastLevelId=null;}}
  function setPending(points){pendingPoints=Array.isArray(points)?points.map((p)=>point(p.x,p.y)):[];}
  function setFlags(next){
    viewFlags=Object.assign({},viewFlags,next||{});
    if(viewport&&viewport.getOverlayEl()) viewport.getOverlayEl().style.visibility=viewFlags.cadGrid?'visible':'hidden';
    if(config.modelProvider&&config.modelProvider())render(config.modelProvider(),config);
  }
  function fit(){if(viewport)viewport.fitToContent(56);}
  function zoom(factor){if(viewport)viewport.zoomBy(factor);}
  function exportSVG(){if(viewport)viewport.exportSVG();}
  function exportDXF(model){
    if(!model)return;
    const level=(model.storeys||[]).find((s)=>s.id===activeLevelId)||(model.storeys||[])[0]||null;
    const all=getLevelGeometry(model,level);
    const geo=all.filter((item)=>{
      if((item.layer==='SLABS'||item.layer==='SLAB_RIBS'||item.layer==='SLAB_OPENINGS')&&!viewFlags.slabs)return false;
      if((item.layer==='FOUNDATIONS'||item.layer==='PILES')&&!viewFlags.footings)return false;
      if(item.kind==='text'&&!viewFlags.labels)return false;
      return true;
    });
    const bounds=boundsFor(model,geo);
    const exportGrids=viewFlags.grids?model.grids:{x:[],y:[]};
    const dxfGrids=viewFlags.gridLabels?exportGrids:{
      x:(exportGrids.x||[]).map((item)=>Object.assign({},item,{label:''})),
      y:(exportGrids.y||[]).map((item)=>Object.assign({},item,{label:''})),
    };
    const dxf=dxfFromGeometry(geo,dxfGrids,bounds,{dimensions:viewFlags.gridLabels});
    const blob=new Blob([dxf],{type:'application/dxf'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=`${(model.name||'steeliq-building').replace(/[^a-z0-9_-]/gi,'_')}_${(level&&level.shortName||'plan')}.dxf`;
    document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
  }

  global.App=global.App||{};
  global.App.BuildingPlan2D={init,render,setTool,setLevel,setPending,setFlags,setSelectedGridDimension,getGridDimensionPairs,fit,zoom,exportSVG,exportDXF,geometryForElement,getLevelGeometry,dxfFromGeometry,renderSvg:toSvg,elementVisibleAtLevel};
})(window);
