/**
 * StructuralRegistry — project-wide element identity, derived measurements and
 * geometry-based connectivity. Physical geometry remains the source of truth;
 * registry rows are stable references, not duplicate geometry stores.
 */
(function (global) {
  'use strict';
  const EPS = 1e-3;
  const round = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
  const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const near = (a, b, tol = 2) => dist2(a, b) <= tol;
  const point = (x, y, z) => ({ x: Number(x), y: Number(y), z: Number(z) });
  const byId = (items, id) => (items || []).find((x) => x.id === id) || null;
  const clone = (value) => JSON.parse(JSON.stringify(value == null ? {} : value));

  function columnEnds(e, model) {
    const a = byId(model.storeys, e.baseStoreyId), b = byId(model.storeys, e.topStoreyId);
    return a && b ? [point(e.x, e.y, a.elevation), point(e.x, e.y, b.elevation)] : [];
  }
  function elementAxis(e, model) {
    if (e.type === 'column') return columnEnds(e, model);
    if ((e.type === 'beam' || e.type === 'wall') && e.start && e.end) return [e.start, e.end];
    return [];
  }
  function sectionDimensions(e) {
    if (e.type === 'column' || e.type === 'beam') return { width: Number(e.width) || 0, depth: Number(e.depth) || 0, typeDefinitionId: e.typeDefinitionId || null, profileType: e.profileType || null, parameters: clone(e.sectionParameters || {}) };
    if (e.type === 'footing') return { widthX: Number(e.widthX) || 0, widthY: Number(e.widthY) || 0, thickness: Number(e.thickness) || 0, typeDefinitionId: e.typeDefinitionId || null, profileType: e.profileType || null, parameters: clone(e.sectionParameters || {}) };
    if (e.type === 'wall' || e.type === 'slab') return { thickness: Number(e.thickness) || 0, typeDefinitionId: e.typeDefinitionId || null, profileType: e.profileType || null, parameters: clone(e.sectionParameters || {}) };
    if (e.type === 'stair') return { stairDefinitionId: e.designLinks && e.designLinks.stair || null, rotation: Number(e.rotation) || 0 };
    return {};
  }
  function measure(e, model) {
    const levels = model.storeys || [];
    if (e.type === 'column') {
      const [a, b] = columnEnds(e, model); const height = a && b ? Math.abs(b.z - a.z) : 0;
      const section = global.App.StructuralTypes ? global.App.StructuralTypes.sectionAreaMm2(e) : { area: (Number(e.width)||0)*(Number(e.depth)||0), approximate: true };
      return { centrelineLength: height, height, sectionArea: section.area, sectionAreaApproximate: section.approximate, planArea: section.area, volume: section.area*height/1e9, basePoint: a, topPoint: b };
    }
    if (e.type === 'beam' && e.start && e.end) {
      const c2c = dist2(e.start, e.end);
      const section = global.App.StructuralTypes ? global.App.StructuralTypes.sectionAreaMm2(e) : { area: (Number(e.width)||0)*(Number(e.depth)||0), approximate: true };
      return { centrelineLength: c2c, c2c, sectionArea: section.area, sectionAreaApproximate: section.approximate, volume: c2c*section.area/1e9, startPoint: clonePoint(e.start), endPoint: clonePoint(e.end) };
    }
    if (e.type === 'wall' && e.start && e.end) {
      const length = Math.hypot(e.end.x-e.start.x, e.end.y-e.start.y), a=byId(levels,e.baseStoreyId), b=byId(levels,e.topStoreyId), height=a&&b?Math.max(0,b.elevation-a.elevation):0;
      const thickness = Number(e.thickness)||0, stemVolume = length*height*thickness;
      const retaining = e.profileType === 'retaining';
      const baseThickness = retaining ? Math.max(150, Number(e.sectionParameters && e.sectionParameters.baseThickness) || 450) : 0;
      const baseWidth = retaining ? Math.max(900, thickness*2.5) : 0;
      const volume = stemVolume + (retaining ? length*baseWidth*baseThickness : 0);
      return { centrelineLength:length, height, planArea:length*thickness/1e6, retainingBaseWidth:baseWidth, retainingBaseThickness:baseThickness, volume:volume/1e9 };
    }
    if (e.type === 'slab' && Array.isArray(e.corners) && e.corners.length >= 3) {
      const area = slabNetArea(e);
      const grossArea = polygonArea2D(e.corners);
      return {
        area, areaM2: area / 1e6, grossArea, grossAreaM2: grossArea / 1e6,
        openingArea: Math.max(0, grossArea - area), openingCount: (e.openings || []).length,
        perimeter: e.corners.reduce((sum, a, i) => sum + Math.hypot(e.corners[(i + 1) % e.corners.length].x - a.x, e.corners[(i + 1) % e.corners.length].y - a.y), 0),
        volume: area * (Number(e.thickness) || 0) / 1e9,
      };
    }
    if (e.type === 'footing') { const metrics = global.App.StructuralTypes ? global.App.StructuralTypes.footingMetrics(e) : { planArea:(Number(e.widthX)||0)*(Number(e.widthY)||0), volume:(Number(e.widthX)||0)*(Number(e.widthY)||0)*(Number(e.thickness)||0) }; const area=metrics.planArea; return { area, areaM2:area/1e6, volume:metrics.volume/1e9, volumeApproximate:metrics.approximate }; }
    if (e.type === 'stair') {
      const definition = (model._stairDefinitions || []).find((item) => item.id === (e.designLinks || {}).stair) || (e.stairInstance && e.stairInstance.definitionSnapshot) || null;
      if (!definition || !global.App.StairGeometry) return { volume: null, volumeApproximate: true, linked: false };
      const resolved = global.App.StairModel.cloneStair(definition);
      resolved.geometry = Object.assign({}, resolved.geometry, (e.stairInstance && e.stairInstance.geometry) || {});
      const base = byId(levels, e.baseStoreyId), top = byId(levels, e.topStoreyId);
      if (base && top && Number(top.elevation) > Number(base.elevation)) resolved.geometry.floorHeight = Number(top.elevation) - Number(base.elevation);
      const geo = global.App.StairGeometry.compute(resolved);
      const volumeMm3 = geo.flights.reduce((sum, flight) => {
        const body = global.App.StairGeometry.flightBodyProfile(geo, flight);
        return sum + body.areaMm2 * flight.W;
      }, 0) + global.App.StairGeometry.landingPolygons(resolved, geo).reduce((sum, landing) => {
        return sum + global.App.StairGeometry.planPolygonArea(landing.poly) * geo.Dl;
      }, 0);
      const bounds = geo.planBounds || {};
      return {
        planArea: Math.max(0, Number(bounds.maxX) - Number(bounds.minX)) * Math.max(0, Number(bounds.maxY) - Number(bounds.minY)),
        planAreaM2: Math.max(0, Number(bounds.maxX) - Number(bounds.minX)) * Math.max(0, Number(bounds.maxY) - Number(bounds.minY)) / 1e6,
        floorHeight: Number(resolved.geometry && resolved.geometry.floorHeight) || 0,
        flightCount: geo.flights.length,
        risers: geo.N,
        volume: volumeMm3 / 1e9,
        volumeApproximate: true,
        linked: !!(e.designLinks && e.designLinks.stair),
      };
    }
    return {};
  }
  function clonePoint(p) { return { x:Number(p.x), y:Number(p.y), z:Number(p.z) }; }
  function segmentPointDistance(p, a, b) {
    const ab={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z}, ap={x:p.x-a.x,y:p.y-a.y,z:p.z-a.z};
    const den=ab.x*ab.x+ab.y*ab.y+ab.z*ab.z; const t=den?Math.max(0,Math.min(1,(ap.x*ab.x+ap.y*ab.y+ap.z*ab.z)/den)):0;
    return dist2(p,{x:a.x+t*ab.x,y:a.y+t*ab.y,z:a.z+t*ab.z});
  }
  function rectangleContains(e, p) {
    const a=(Number(e.rotation)||0)*Math.PI/180, dx=p.x-e.x,dy=p.y-e.y;
    const x=dx*Math.cos(a)+dy*Math.sin(a), y=-dx*Math.sin(a)+dy*Math.cos(a);
    return Math.abs(x)<=e.widthX/2+2 && Math.abs(y)<=e.widthY/2+2;
  }
  function stairSupportPoints(element, model) {
    const definition = (model._stairDefinitions || []).find((item) => item.id === (element.designLinks || {}).stair) || (element.stairInstance && element.stairInstance.definitionSnapshot) || null;
    if (!definition || !global.App.StairGeometry) return [];
    const resolved = global.App.StairModel.cloneStair(definition);
    resolved.geometry = Object.assign({}, resolved.geometry, (element.stairInstance && element.stairInstance.geometry) || {});
    const base = byId(model.storeys, element.baseStoreyId);
    const top = byId(model.storeys, element.topStoreyId);
    if (base && top && Number(top.elevation) > Number(base.elevation)) resolved.geometry.floorHeight = Number(top.elevation) - Number(base.elevation);
    const geo = global.App.StairGeometry.compute(resolved);
    if (!base) return [];
    const rotation = (Number(element.rotation) || 0) * Math.PI / 180;
    const c = Math.cos(rotation), s = Math.sin(rotation);
    const toWorld = (local, elevation) => ({
      x: Number(element.x) + Number(local.x) * c - Number(local.y) * s,
      y: Number(element.y) + Number(local.x) * s + Number(local.y) * c,
      z: Number(base.elevation) + Number(elevation || 0),
    });
    const first = geo.flights[0], last = geo.flights[geo.flights.length - 1];
    if (!first || !last) return [];
    const start = global.App.StairGeometry.planPoint(geo, first, 0, geo.W / 2);
    const end = global.App.StairGeometry.planPoint(geo, last, last.L, geo.W / 2);
    return [toWorld(start, first.baseZ), toWorld(end, last.baseZ + last.rise)];
  }

  function pointInPolygon(point, corners) {
    let inside = false;
    for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
      const a = corners[i], b = corners[j];
      if (((Number(a.y) > point.y) !== (Number(b.y) > point.y)) &&
        point.x < (Number(b.x) - Number(a.x)) * (point.y - Number(a.y)) / ((Number(b.y) - Number(a.y)) || 1e-12) + Number(a.x)) inside = !inside;
    }
    return inside;
  }
  function polygonArea2D(points) {
    if (!Array.isArray(points) || points.length < 3) return 0;
    let twice = 0;
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i], b = points[(i + 1) % points.length];
      twice += Number(a.x) * Number(b.y) - Number(b.x) * Number(a.y);
    }
    return Math.abs(twice) / 2;
  }
  function slabNetArea(slab) {
    const gross = polygonArea2D(slab.corners || []);
    const holes = (slab.openings || []).reduce((sum, opening) => sum + polygonArea2D(opening && (opening.corners || opening.points)), 0);
    return Math.max(0, gross - holes);
  }
  function pointInSlab(point, slab) {
    if (!pointInPolygon(point, slab.corners || [])) return false;
    return !(slab.openings || []).some((opening) => pointInPolygon(point, opening && (opening.corners || opening.points) || []));
  }

  function detectConnections(elements, model, tolerance) {
    const out=[]; const add=(a,b,type,at,confidence='geometric')=>{if(a.id===b.id)return; const key=[a.id,b.id].sort().join('|')+'|'+type; if(out.some(x=>x.key===key))return;out.push({id:`conn_${key.replace(/[^a-zA-Z0-9_-]/g,'_')}`,key,fromElementId:a.id,toElementId:b.id,type,location:at||null,source:'auto',confidence});};
    for(let i=0;i<elements.length;i++) for(let j=i+1;j<elements.length;j++){
      const a=elements[i],b=elements[j]; const aa=elementAxis(a,model),bb=elementAxis(b,model);
      if (a.type === 'stair' || b.type === 'stair') {
        const stair = a.type === 'stair' ? a : b;
        const other = a.type === 'stair' ? b : a;
        const supports = stairSupportPoints(stair, model);
        if (other.type === 'slab') {
          const corners = other.corners || [];
          const opening = (other.openings || []).find((item) => (item.stairIds || []).includes(stair.id));
          if (opening) {
            const ring = opening.corners || opening.points || [];
            if (ring.length >= 3) {
              const centre = ring.reduce((sum, point) => ({ x: sum.x + Number(point.x) / ring.length, y: sum.y + Number(point.y) / ring.length, z: sum.z + Number(point.z || 0) / ring.length }), { x: 0, y: 0, z: 0 });
              add(stair, other, 'stair-slab-opening', centre, 'explicit');
            }
          } else if (corners.length >= 3) {
            const z = Number(corners[0].z) || 0;
            const hit = supports.find((p) => Math.abs(p.z - z) <= tolerance && pointInSlab(p, other));
            if (hit) add(stair, other, 'stair-landing-slab', hit);
          }
        } else if (other.type === 'beam' && other.start && other.end) {
          const hit = supports.find((p) => Math.abs(p.z - Number(other.start.z)) <= tolerance && segmentPointDistance(p, other.start, other.end) <= tolerance);
          if (hit) add(stair, other, 'stair-landing-beam', hit);
        } else if (other.type === 'wall' && other.start && other.end) {
          const level = byId(model.storeys, other.baseStoreyId);
          const hit = supports.find((p) => level && Math.abs(p.z - Number(level.elevation)) <= tolerance && segmentPointDistance(p, {x:other.start.x,y:other.start.y,z:p.z}, {x:other.end.x,y:other.end.y,z:p.z}) <= tolerance);
          if (hit) add(stair, other, 'stair-landing-wall', hit);
        }
      } else if(a.type==='beam'&&b.type==='column'||a.type==='column'&&b.type==='beam'){
        const beam=a.type==='beam'?a:b, col=a.type==='column'?a:b, ends=elementAxis(beam,model), cends=columnEnds(col,model);
        for(const p of ends){ if(cends.length && segmentPointDistance(p,cends[0],cends[1])<=tolerance){add(beam,col,'beam-column',p);break;} }
      } else if(a.type==='column'&&b.type==='footing'||a.type==='footing'&&b.type==='column'){
        const col=a.type==='column'?a:b, foot=a.type==='footing'?a:b, base=columnEnds(col,model)[0];
        if(base && Math.abs(base.z-(byId(model.storeys,foot.storeyId)||{}).elevation)<tolerance && rectangleContains(foot,base)) add(col,foot,'column-footing',base);
      } else if(a.type==='beam'&&b.type==='beam'){
        for(const p of [a.start,a.end]) if(segmentPointDistance(p,b.start,b.end)<=tolerance){add(a,b,'beam-beam',p);break;}
      } else if(a.type==='column'&&b.type==='slab'||a.type==='slab'&&b.type==='column'){
        const col=a.type==='column'?a:b, slab=a.type==='slab'?a:b, ends=columnEnds(col,model), corners=slab.corners||[];
        if(ends.length&&corners.length>=3){const top=ends[1],z=Number(corners[0].z)||0;if(pointInSlab(top,slab)&&Math.abs(top.z-z)<=tolerance)add(col,slab,'column-slab',top);}
      } else if(a.type==='beam'&&b.type==='slab'||a.type==='slab'&&b.type==='beam'){
        const beam=a.type==='beam'?a:b, slab=a.type==='slab'?a:b, corners=slab.corners||[];
        if(corners.length>=3 && beam.start && beam.end && Math.abs(beam.start.z-corners[0].z)<=tolerance && Math.abs(beam.end.z-corners[0].z)<=tolerance){
          const inside=(p)=>pointInSlab(p,slab);
          if(inside(beam.start)||inside(beam.end)||corners.some((p)=>segmentPointDistance(p,beam.start,beam.end)<=tolerance)) add(beam,slab,'beam-slab',null);
        }
      } else if ((a.type === 'wall' && b.type === 'column') || (a.type === 'column' && b.type === 'wall')) {
        const wall = a.type === 'wall' ? a : b;
        const column = a.type === 'column' ? a : b;
        const base = byId(model.storeys, wall.baseStoreyId);
        const top = byId(model.storeys, wall.topStoreyId);
        const columnBase = byId(model.storeys, column.baseStoreyId);
        const columnTop = byId(model.storeys, column.topStoreyId);
        const sharesVerticalSpan = base && top && columnBase && columnTop
          && Math.min(Number(top.elevation), Number(columnTop.elevation)) - Math.max(Number(base.elevation), Number(columnBase.elevation)) > tolerance;
        // Template and explicitly modelled boundary-element links are exact
        // face contacts, not volumetric overlaps. Keep them as typed graph
        // edges so Explorer, analysis and load workflows can identify them.
        if (sharesVerticalSpan && (wall.boundaryColumnIds || []).includes(column.id)) {
          const endpointIndex = (wall.boundaryColumnIds || []).indexOf(column.id);
          const placement = wall.wallPlacement || null;
          const endpoint = endpointIndex === 0
            ? (placement && placement.referenceStart ? placement.referenceStart : wall.start)
            : (placement && placement.referenceEnd ? placement.referenceEnd : wall.end);
          const location = endpoint
            ? { x: Number(endpoint.x), y: Number(endpoint.y), z: Number(base.elevation) }
            : { x: Number(column.x), y: Number(column.y), z: Number(base.elevation) };
          add(wall, column, 'wall-column-boundary', location, 'explicit');
        }
      } else if(a.type==='column'&&b.type==='column'){
        const x=columnEnds(a,model),y=columnEnds(b,model); if(x.length&&y.length&&near(x[1],y[0],tolerance)) add(a,b,'column-stack',x[1]);
      } else if ((a.type === 'wall' && b.type === 'beam') || (a.type === 'beam' && b.type === 'wall')) {
        const wall = a.type === 'wall' ? a : b;
        const beam = a.type === 'beam' ? a : b;
        const placement = wall.wallPlacement || null;
        const referenceStart = placement && placement.referenceStart;
        const referenceEnd = placement && placement.referenceEnd;
        const topLevel = byId(model.storeys, wall.topStoreyId);
        const beamLevel = byId(model.storeys, beam.levelStoreyId);
        let connected = false;
        if (referenceStart && referenceEnd && placement.normal && topLevel && beamLevel
          && Math.abs(Number(topLevel.elevation) - Number(beamLevel.elevation)) <= tolerance
          && beam.start && beam.end) {
          const wx = Number(referenceEnd.x) - Number(referenceStart.x), wy = Number(referenceEnd.y) - Number(referenceStart.y);
          const wallLength = Math.hypot(wx, wy);
          const bx = Number(beam.end.x) - Number(beam.start.x), by = Number(beam.end.y) - Number(beam.start.y);
          const beamLength = Math.hypot(bx, by);
          const normalLength = Math.hypot(Number(placement.normal.x), Number(placement.normal.y));
          if (wallLength > tolerance && beamLength > tolerance && normalLength > 0) {
            const nx = Number(placement.normal.x) / normalLength, ny = Number(placement.normal.y) / normalLength;
            const parallelError = Math.abs(wx * by - wy * bx) / (wallLength * beamLength);
            const signedStart = ((Number(beam.start.x) - Number(referenceStart.x)) * nx + (Number(beam.start.y) - Number(referenceStart.y)) * ny);
            const signedEnd = ((Number(beam.end.x) - Number(referenceStart.x)) * nx + (Number(beam.end.y) - Number(referenceStart.y)) * ny);
            const halfBeamWidth = Math.max(1, Number(beam.width) || 230) / 2;
            const projection = (point) => ((Number(point.x) - Number(referenceStart.x)) * wx + (Number(point.y) - Number(referenceStart.y)) * wy) / wallLength;
            const t0 = projection(beam.start), t1 = projection(beam.end);
            const overlap = Math.min(wallLength, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
            connected = parallelError <= 0.001 && Math.abs(signedStart + halfBeamWidth) <= tolerance
              && Math.abs(signedEnd + halfBeamWidth) <= tolerance && overlap > tolerance;
          }
        }
        if (connected) {
          const location = { x: (Number(referenceStart.x) + Number(referenceEnd.x)) / 2, y: (Number(referenceStart.y) + Number(referenceEnd.y)) / 2, z: Number(topLevel.elevation) };
          add(wall, beam, 'wall-beam', location, 'explicit');
        } else {
          const wallAxis = elementAxis(wall, model), beamAxis = elementAxis(beam, model);
          if (wallAxis.length && beamAxis.length && wall.start && wall.end && beam.start && beam.end
            && (segmentPointDistance(wall.start, beam.start, beam.end) <= tolerance || segmentPointDistance(wall.end, beam.start, beam.end) <= tolerance)) {
            add(wall, beam, 'wall-beam', null);
          }
        }
      }
    }
    return out;
  }
  /**
   * Resolve a physical slab's four edge supports from the live beam-slab
   * connectivity graph. The returned values are physical beam IDs (arrays
   * are used because one slab edge may be made from multiple collinear beam
   * segments). A side is returned only when its full length is covered by
   * unambiguous supporting beam segments; partial/overlapping coverage stays
   * unassigned so the load workflow can report it rather than guess.
   */
  function slabEdgeBeamIds(model, slab, tolerance = 10) {
    const empty = { xMinus: [], xPlus: [], yMinus: [], yPlus: [] };
    if (!model || !slab || slab.type !== 'slab' || !Array.isArray(slab.corners) || slab.corners.length < 4) return empty;
    const corners = slab.corners;
    const geometry = (slab.slabInstance && slab.slabInstance.geometry) || slab.sectionParameters || {};
    const rotation = (Number(geometry.panelRotation) || 0) * Math.PI / 180;
    const ux = { x: Math.cos(rotation), y: Math.sin(rotation) };
    const uy = { x: -Math.sin(rotation), y: Math.cos(rotation) };
    const u = (p) => Number(p.x) * ux.x + Number(p.y) * ux.y;
    const v = (p) => Number(p.x) * uy.x + Number(p.y) * uy.y;
    const minU = Math.min(...corners.map(u)), maxU = Math.max(...corners.map(u));
    const minV = Math.min(...corners.map(v)), maxV = Math.max(...corners.map(v));
    const midU = (minU + maxU) / 2, midV = (minV + maxV) / 2;
    const z = Number(corners[0].z) || 0;
    const beamIds = new Set((model.elementConnections || []).filter((connection) => {
      if (connection.type !== 'beam-slab') return false;
      return connection.fromElementId === slab.id || connection.toElementId === slab.id;
    }).map((connection) => connection.fromElementId === slab.id ? connection.toElementId : connection.fromElementId));
    const beams = (model.physicalElements || []).filter((element) => element.type === 'beam' && beamIds.has(element.id) && element.start && element.end);
    const result = Object.assign({}, empty);

    for (let i = 0; i < corners.length; i += 1) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
      const du = Math.abs(dx * ux.x + dy * ux.y), dv = Math.abs(dx * uy.x + dy * uy.y);
      const edgeName = dv >= du
        ? (u({ x: (Number(a.x) + Number(b.x)) / 2, y: (Number(a.y) + Number(b.y)) / 2 }) <= midU ? 'xMinus' : 'xPlus')
        : (v({ x: (Number(a.x) + Number(b.x)) / 2, y: (Number(a.y) + Number(b.y)) / 2 }) <= midV ? 'yMinus' : 'yPlus');
      const edgeLength = Math.hypot(dx, dy);
      if (edgeLength <= tolerance) continue;
      const unit = { x: dx / edgeLength, y: dy / edgeLength };
      const crossDistance = (p) => Math.abs((Number(p.x) - Number(a.x)) * dy - (Number(p.y) - Number(a.y)) * dx) / edgeLength;
      const intervals = [];
      beams.forEach((beam) => {
        const p = beam.start, q = beam.end;
        if (Math.abs((Number(p.z) || 0) - z) > tolerance || Math.abs((Number(q.z) || 0) - z) > tolerance) return;
        if (crossDistance(p) > tolerance || crossDistance(q) > tolerance) return;
        const tp = (Number(p.x) - Number(a.x)) * unit.x + (Number(p.y) - Number(a.y)) * unit.y;
        const tq = (Number(q.x) - Number(a.x)) * unit.x + (Number(q.y) - Number(a.y)) * unit.y;
        const start = Math.max(0, Math.min(tp, tq)), end = Math.min(edgeLength, Math.max(tp, tq));
        if (end - start > tolerance) intervals.push({ id: beam.id, start, end });
      });
      if (!intervals.length) continue;
      intervals.sort((x, y) => x.start - y.start || x.end - y.end);
      let covered = 0, valid = true;
      const ids = [];
      intervals.forEach((interval) => {
        if (interval.start > covered + tolerance || interval.start < covered - tolerance) valid = false;
        if (!ids.includes(interval.id)) ids.push(interval.id);
        covered = Math.max(covered, interval.end);
      });
      if (valid && covered >= edgeLength - tolerance) result[edgeName] = ids;
    }
    return result;
  }

  function rebuild(model, options={}) {
    const tolerance=Number(options.tolerance)||10; const elements=model.physicalElements||[];
    const columnDefinitions = Array.isArray(options.columns) ? options.columns : [];
    const beamDefinitions = Array.isArray(options.beams) ? options.beams : [];
    const footingDefinitions = Array.isArray(options.footings) ? options.footings : [];
    const slabDefinitions = Array.isArray(options.slabs) ? options.slabs : [];
    const wallDefinitions = Array.isArray(options.walls) ? options.walls : [];
    const stairDefinitions = Array.isArray(options.stairs) ? options.stairs : [];
    Object.defineProperty(model, '_stairDefinitions', { value: stairDefinitions, writable: true, configurable: true, enumerable: false });
    const columnById = new Map(columnDefinitions.map((column) => [column.id, column]));
    const beamById = new Map(beamDefinitions.map((beam) => [beam.id, beam]));
    const footingById = new Map(footingDefinitions.map((footing) => [footing.id, footing]));
    const slabById = new Map(slabDefinitions.map((slab) => [slab.id, slab]));
    const wallById = new Map(wallDefinitions.map((wall) => [wall.id, wall]));
    const stairById = new Map(stairDefinitions.map((stair) => [stair.id, stair]));
    const seen=new Set();
    elements.forEach((e)=>{
      if(!e.id) throw new Error('Every physical structural element must have a stable ID.');
      if(seen.has(e.id)) throw new Error(`Duplicate structural element ID: ${e.id}`);
      seen.add(e.id); e.structuralElementId=e.id;
      e.designLinks=e.designLinks&&typeof e.designLinks==='object'?e.designLinks:{};
      if (e.type !== 'column') e.designLinks.column = null;
      else if (e.designLinks.column && !columnById.has(e.designLinks.column)) e.designLinks.column = null;
      if (e.type !== 'beam') e.designLinks.beam = null;
      else if (e.designLinks.beam && !beamById.has(e.designLinks.beam)) e.designLinks.beam = null;
      if (e.type !== 'footing') e.designLinks.footing = null;
      else if (e.designLinks.footing && !footingById.has(e.designLinks.footing)) e.designLinks.footing = null;
      if (e.type !== 'slab') e.designLinks.slab = null;
      else if (e.designLinks.slab && !slabById.has(e.designLinks.slab)) e.designLinks.slab = null;
      if (e.type !== 'wall') e.designLinks.wall = null;
      else if (e.designLinks.wall && !wallById.has(e.designLinks.wall)) e.designLinks.wall = null;
      if (e.type !== 'stair') e.designLinks.stair = null;
      else if (e.designLinks.stair && !stairById.has(e.designLinks.stair)) e.designLinks.stair = null;
      if (e.type === 'column') {
        if (!e.instanceLoads || typeof e.instanceLoads !== 'object') e.instanceLoads = { cases: [], results: null, status: 'not-calculated' };
        if (!Array.isArray(e.instanceLoads.cases)) e.instanceLoads.cases = [];
      }
      if (e.type === 'beam' && e.designLinks.beam && (!e.instanceLoads || typeof e.instanceLoads !== 'object')) {
        const def = beamById.get(e.designLinks.beam);
        e.instanceLoads = def && global.App.BeamModel ? global.App.BeamModel.instanceLoads(def) : { loads: { cases: [] }, analysis: {}, results: null, status: 'not-calculated' };
      }
      if (e.type === 'footing' && e.designLinks.footing && (!e.footingInstance || typeof e.footingInstance !== 'object')) {
        const def = footingById.get(e.designLinks.footing);
        e.footingInstance = def && global.App.FootingModel ? global.App.FootingModel.instanceData(def) : { loads: { cases: [] }, soil: {}, results: null, status: 'not-calculated' };
      }
      if (e.type === 'slab' && e.designLinks.slab && (!e.slabInstance || typeof e.slabInstance !== 'object')) {
        const def = slabById.get(e.designLinks.slab);
        e.slabInstance = def && global.App.SlabModel ? global.App.SlabModel.instanceData(def) : { loads: {}, supports: {}, reinforcement: {}, detailing: {}, results: null, status: 'not-calculated' };
      }
      if (e.type === 'slab' && e.slabInstance && Array.isArray(e.openings) && e.openings.length) {
        // Physical openings are instance-specific. Keep them off the shared
        // slab type definition so other panels of the same schedule stay solid.
        e.slabInstance.physicalOpenings = clone(e.openings);
      }
      if (e.type === 'wall' && e.designLinks.wall && (!e.wallInstance || typeof e.wallInstance !== 'object')) {
        const def = wallById.get(e.designLinks.wall);
        e.wallInstance = def && global.App.WallModel ? global.App.WallModel.instanceData(def) : { loads: { cases: [] }, reinforcement: {}, detailing: {}, results: null, status: 'not-calculated' };
      }
      if (e.type === 'stair') {
        const def = stairById.get(e.designLinks.stair);
        if (!e.stairInstance || typeof e.stairInstance !== 'object') e.stairInstance = {};
        const instance = e.stairInstance;
        if (def) ['loads', 'materials', 'reinforcement', 'detailing'].forEach((key) => {
          if (!instance[key]) instance[key] = clone(def[key] || {});
        });
        if (!instance.geometry || typeof instance.geometry !== 'object') instance.geometry = {};
        if (!Object.prototype.hasOwnProperty.call(instance, 'results')) instance.results = null;
        if (!instance.status) instance.status = 'not-calculated';
        if (!Number.isFinite(Number(instance.sourceRevision))) instance.sourceRevision = 0;
      }
    });
    model.elementRegistry=elements.map((e)=>{
      const definition = e.type === 'column' ? columnById.get(e.designLinks.column) : e.type === 'beam' ? beamById.get(e.designLinks.beam) : e.type === 'footing' ? footingById.get(e.designLinks.footing) : e.type === 'slab' ? slabById.get(e.designLinks.slab) : e.type === 'wall' ? wallById.get(e.designLinks.wall) : e.type === 'stair' ? stairById.get(e.designLinks.stair) : null;
      const position = e.type === 'column' ? gridPositionName(model, e) : e.type === 'beam' ? beamGridPositionName(model, e) : e.type === 'footing' ? footingGridPositionName(model,e) : e.type === 'slab' ? slabGridPositionName(model,e) : e.type === 'wall' ? wallGridPositionName(model,e) : e.type === 'stair' ? `${(byId(model.storeys,e.baseStoreyId)||{}).shortName||'?'} → ${(byId(model.storeys,e.topStoreyId)||{}).shortName||'?'}` : null;
      return {
        id:e.id, physicalElementId:e.id, type:e.type,
        name: definition ? (e.type === 'beam' ? beamInstanceName(model, definition.name, e) : e.type === 'footing' ? footingInstanceName(model,definition.name,e) : e.type === 'slab' ? slabInstanceName(model,definition.name,e) : e.type === 'wall' ? wallInstanceName(model,definition.name,e) : e.type === 'stair' ? `${definition.name} · ${position}` : instanceName(model, definition.name, e)) : e.name,
        sourceName:e.name, positionName:position,
        designDefinitionId:definition ? definition.id : null,
        designTypeName:definition ? definition.name : null,
        materialId:e.materialId||null, typeDefinitionId:e.typeDefinitionId||null, profileType:e.profileType||null, section:sectionDimensions(e),
        measurements:measure(e,model), sourceRevision:Number(model.revision)||0,
      };
    });
    const automatic=detectConnections(elements,model,tolerance); const manual=Array.isArray(model.manualConnections)?model.manualConnections:[];
    const validManual=manual.filter((c)=>seen.has(c.fromElementId)&&seen.has(c.toElementId)&&c.fromElementId!==c.toElementId).map((c)=>Object.assign({},c,{source:'manual'}));
    model.manualConnections=validManual.map((c)=>Object.assign({},c));
    const map=new Map(); automatic.forEach((c)=>map.set(c.key,c)); validManual.forEach((c)=>map.set(c.key||[c.fromElementId,c.toElementId].sort().join('|')+'|'+c.type,c));
    model.elementConnections=Array.from(map.values());
    model.connectivity={status:'current',sourceRevision:Number(model.revision)||0,toleranceMm:tolerance,connectionCount:model.elementConnections.length,generatedAt:new Date().toISOString()};
    return {elements:model.elementRegistry,connections:model.elementConnections};
  }
  function gridPositionName(model, element) {
    if (!element || element.type !== 'column') return '—';
    const grids = model.grids || { x: [], y: [] };
    const find = (items, id, coordinate) => {
      const exact = (items || []).find((g) => g.id === id);
      if (exact) return exact;
      if (!Number.isFinite(Number(coordinate))) return null;
      return (items || []).reduce((best, grid) => {
        const distance = Math.abs(Number(grid.position) - Number(coordinate));
        return distance <= 1 && (!best || distance < best.distance) ? { grid, distance } : best;
      }, null)?.grid || null;
    };
    const gx = find(grids.x, element.gridXId, element.x);
    const gy = find(grids.y, element.gridYId, element.y);
    if (!gx && !gy) return 'Ungrid';
    return `${gx ? gx.label : '?'}${gy ? gy.label : '?'}`;
  }
  function footingGridPositionName(model, element) {
    if (!element || element.type !== 'footing') return '—';
    return gridPositionName(model, Object.assign({}, element, { type: 'column', x: element.x, y: element.y }));
  }
  function footingInstanceName(model, designName, element) {
    return `${designName || 'Footing'} - ${footingGridPositionName(model, element)}`;
  }
  function beamGridPointName(model, point, ref) {
    const grids=model.grids||{x:[],y:[]};
    const find=(items,id,coordinate)=>{const direct=(items||[]).find(g=>g.id===id);if(direct)return direct;if(!Number.isFinite(Number(coordinate)))return null;return (items||[]).reduce((best,g)=>{const d=Math.abs(Number(g.position)-Number(coordinate));return d<=1&&(!best||d<best.d)?{g,d}:best;},null)?.g||null;};
    const gx=find(grids.x,ref&&ref.xId,point&&point.x),gy=find(grids.y,ref&&ref.yId,point&&point.y);
    return gx||gy?`${gx?gx.label:'?'}${gy?gy.label:'?'}`:'Ungrid';
  }
  function beamGridPositionName(model, element) {
    if(!element||element.type!=='beam'||!element.start||!element.end)return '—';
    const a=beamGridPointName(model,element.start,element.startGrid),b=beamGridPointName(model,element.end,element.endGrid);
    return a===b?a:`${a}–${b}`;
  }
  function slabGridPositionName(model, element) {
    if (!element || element.type !== 'slab') return '—';
    const corners=element.corners||[]; if(!corners.length)return 'Ungrid';
    const cx=corners.reduce((s,p)=>s+(Number(p.x)||0),0)/corners.length;
    const cy=corners.reduce((s,p)=>s+(Number(p.y)||0),0)/corners.length;
    const grids=model.grids||{x:[],y:[]};
    const nearest=(items,value)=> (items||[]).reduce((best,g)=>{const d=Math.abs(Number(g.position)-value);return !best||d<best.d?{g,d}:best;},null);
    const gx=nearest(grids.x,cx),gy=nearest(grids.y,cy);
    if(element.gridRefs&&Array.isArray(element.gridRefs.x)&&Array.isArray(element.gridRefs.y)&&element.gridRefs.x.length&&element.gridRefs.y.length)return `${element.gridRefs.x[0]}–${element.gridRefs.x[element.gridRefs.x.length-1]} / ${element.gridRefs.y[0]}–${element.gridRefs.y[element.gridRefs.y.length-1]}`;
    return `${gx?gx.g.label:'?'} / ${gy?gy.g.label:'?'}`;
  }
  function slabInstanceName(model, designName, element) { return `${designName || 'Slab'} - ${slabGridPositionName(model,element)}`; }
  function wallGridPositionName(model, element) {
    if (!element || element.type !== 'wall' || !element.start || !element.end) return '—';
    const a = beamGridPointName(model, element.start, element.startGrid), b = beamGridPointName(model, element.end, element.endGrid);
    return a === b ? a : `${a}–${b}`;
  }
  function wallInstanceName(model, designName, element) { return `${designName || 'Wall'} - ${wallGridPositionName(model, element)}`; }
  function instanceName(model, designName, element) {
    return `${designName || 'Column'} - ${gridPositionName(model, element)}`;
  }
  function beamInstanceName(model, designName, element) {
    return `${designName || 'Beam'} - ${beamGridPositionName(model,element)}`;
  }
  function getElement(model,id){return (model.elementRegistry||[]).find((e)=>e.id===id)||null;}
  function getConnected(model,id){return (model.elementConnections||[]).filter((c)=>c.fromElementId===id||c.toElementId===id).map((c)=>({connection:c,elementId:c.fromElementId===id?c.toElementId:c.fromElementId}));}
  global.App=global.App||{}; global.App.StructuralRegistry={rebuild,getElement,getConnected,measure,detectConnections,slabEdgeBeamIds,gridPositionName,instanceName,beamGridPositionName,beamInstanceName,footingGridPositionName,footingInstanceName,slabGridPositionName,slabInstanceName,wallGridPositionName,wallInstanceName};
})(window);
