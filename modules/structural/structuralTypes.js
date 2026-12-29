/**
 * StructuralTypes — shared structural element/profile catalogue.
 *
 * This catalogue is the common vocabulary used by the physical Building
 * Modeler and the member design workspaces. Column profiles deliberately
 * reuse App.ColumnTypes (the Column Design module's existing source of
 * truth); the other families are available to the modeler and future design
 * workspaces through the same API.
 */
(function (global) {
  'use strict';

  const mm = 'mm';
  const field = (key, label, value, min = 1, step = 5, unit = mm) => ({ key, label, unit, default: value, min, step });
  const common = {};

  const columnTypes = global.App && global.App.ColumnTypes ? global.App.ColumnTypes : {};
  const column = Object.keys(columnTypes).map((key) => ({
    id: `column.${key}`, family: 'column', key, code: 'C',
    label: columnTypes[key].label,
    // The modeler needs an editable local outline for custom sections. Keep
    // this field in the shared catalogue rather than ColumnTypes so the
    // existing Column Design form continues to receive its original schema.
    fields: key === 'custom'
      ? columnTypes[key].fields.concat([{ key: 'outlineVerticesText', label: 'Custom outline (x,z pairs separated by ;)', unit: 'points', default: '0,0; 600,0; 600,250; 250,250; 250,600; 0,600' }])
      : columnTypes[key].fields,
    note: columnTypes[key].note || '',
    source: 'column-design',
  }));

  const families = {
    column,
    beam: [
      { id: 'beam.rectangular', family: 'beam', key: 'rectangular', code: 'B', label: 'Rectangular beam', fields: [field('width', 'Web / section width', 230, 100), field('depth', 'Overall depth', 450, 150)], defaults: { width: 230, depth: 450 } },
      { id: 'beam.t-beam', family: 'beam', key: 't-beam', code: 'TB', label: 'T-beam', fields: [field('flangeWidth', 'Flange width', 900, 150), field('depth', 'Overall depth', 600, 150), field('webWidth', 'Web width', 300, 100), field('flangeThickness', 'Flange thickness', 125, 50)], defaults: { width: 900, flangeWidth: 900, depth: 600, webWidth: 300, flangeThickness: 125 } },
      { id: 'beam.l-beam', family: 'beam', key: 'l-beam', code: 'LB', label: 'L-beam', fields: [field('flangeWidth', 'Flange width', 600, 150), field('depth', 'Overall depth', 600, 150), field('webWidth', 'Web width', 300, 100), field('flangeThickness', 'Flange thickness', 125, 50)], defaults: { width: 600, flangeWidth: 600, depth: 600, webWidth: 300, flangeThickness: 125 } },
      { id: 'beam.inverted-t', family: 'beam', key: 'inverted-t', code: 'ITB', label: 'Inverted T-beam', fields: [field('flangeWidth', 'Flange width', 900, 150), field('depth', 'Overall depth', 600, 150), field('webWidth', 'Web width', 300, 100), field('flangeThickness', 'Flange thickness', 125, 50)], defaults: { width: 900, flangeWidth: 900, depth: 600, webWidth: 300, flangeThickness: 125 } },
    ],
    slab: [
      { id: 'slab.solid', family: 'slab', key: 'solid', code: 'SL', label: 'Solid slab (generic)', fields: [field('thickness', 'Slab thickness', 150, 75)], defaults: { thickness: 150 } },
      { id: 'slab.solid-one-way', family: 'slab', key: 'solid-one-way', code: 'SL-1W', label: 'One-way solid slab', fields: [field('thickness', 'Slab thickness', 150, 75)], defaults: { thickness: 150 } },
      { id: 'slab.solid-two-way', family: 'slab', key: 'solid-two-way', code: 'SL-2W', label: 'Two-way solid slab', fields: [field('thickness', 'Slab thickness', 150, 75)], defaults: { thickness: 150 } },
      { id: 'slab.flat-plate', family: 'slab', key: 'flat-plate', code: 'FP', label: 'Flat plate', fields: [field('thickness', 'Slab thickness', 180, 100)], defaults: { thickness: 180 } },
      { id: 'slab.flat-slab', family: 'slab', key: 'flat-slab', code: 'FS', label: 'Flat slab with drops', fields: [field('thickness', 'Slab thickness', 200, 100), field('dropPanelThickness', 'Drop panel total depth', 450, 150), field('dropPanelRatio', 'Drop panel plan ratio', 0.35, 0.1, 0.05, 'ratio')], defaults: { thickness: 200, dropPanelThickness: 450, dropPanelRatio: 0.35 } },
      { id: 'slab.one-way-ribbed', family: 'slab', key: 'one-way-ribbed', code: 'R1', label: 'One-way ribbed slab', fields: [field('thickness', 'Top slab thickness', 75, 50), field('ribDepth', 'Rib depth below slab', 250, 100), field('ribWidth', 'Rib width', 125, 75), field('ribSpacing', 'Rib spacing', 600, 200)], defaults: { thickness: 75, ribDepth: 250, ribWidth: 125, ribSpacing: 600 } },
      { id: 'slab.waffle', family: 'slab', key: 'waffle', code: 'WF', label: 'Two-way waffle slab', fields: [field('thickness', 'Top slab thickness', 75, 50), field('ribDepth', 'Rib depth below slab', 300, 100), field('ribWidth', 'Rib width', 125, 75), field('ribSpacing', 'Rib spacing', 600, 200)], defaults: { thickness: 75, ribDepth: 300, ribWidth: 125, ribSpacing: 600 } },
    ],
    wall: [
      { id: 'wall.shear', family: 'wall', key: 'shear', code: 'SW', label: 'Shear wall', fields: [field('thickness', 'Wall thickness', 200, 100)], defaults: { thickness: 200 } },
      { id: 'wall.core', family: 'wall', key: 'core', code: 'CW', label: 'U-shaped core wall', fields: [field('thickness', 'Wall thickness', 250, 150), field('returnLength', 'Core return length', 1500, 300)], defaults: { thickness: 250, returnLength: 1500 } },
      { id: 'wall.retaining', family: 'wall', key: 'retaining', code: 'RW', label: 'Retaining wall with base', fields: [field('thickness', 'Stem thickness', 300, 150), field('baseThickness', 'Base thickness', 450, 150), field('baseWidth', 'Base width (toe + heel)', 1800, 600)], defaults: { thickness: 300, baseThickness: 450, baseWidth: 1800 } },
      { id: 'wall.basement', family: 'wall', key: 'basement', code: 'BW', label: 'Basement wall', fields: [field('thickness', 'Wall thickness', 250, 150)], defaults: { thickness: 250 } },
    ],
    footing: [
      { id: 'footing.isolated-square', family: 'footing', key: 'isolated-square', code: 'IF-SQ', label: 'Isolated square footing', fields: [field('widthX', 'X width', 1800, 300), field('widthY', 'Y width', 1800, 300), field('thickness', 'Thickness', 500, 150)], defaults: { widthX: 1800, widthY: 1800, thickness: 500 } },
      { id: 'footing.isolated-rectangular', family: 'footing', key: 'isolated-rectangular', code: 'IF-RE', label: 'Isolated rectangular footing', fields: [field('widthX', 'X width', 1800, 300), field('widthY', 'Y width', 2400, 300), field('thickness', 'Thickness', 500, 150)], defaults: { widthX: 1800, widthY: 2400, thickness: 500 } },
      { id: 'footing.isolated-sloped', family: 'footing', key: 'isolated-sloped', code: 'IF-SL', label: 'Isolated sloped footing', fields: [field('widthX', 'Base X width', 2000, 300), field('widthY', 'Base Y width', 2000, 300), field('topWidthX', 'Top X width', 600, 150), field('topWidthY', 'Top Y width', 600, 150), field('edgeThickness', 'Edge thickness', 250, 100), field('thickness', 'Total thickness', 550, 150)], defaults: { widthX: 2000, widthY: 2000, topWidthX: 600, topWidthY: 600, thickness: 550 } },
      { id: 'footing.isolated-stepped', family: 'footing', key: 'isolated-stepped', code: 'IF-ST', label: 'Isolated stepped footing', fields: [field('widthX', 'Base X width', 2200, 300), field('widthY', 'Base Y width', 2200, 300), field('stepWidthX', 'Upper step X width', 1500, 300), field('stepWidthY', 'Upper step Y width', 1500, 300), field('thickness', 'Total thickness', 650, 200), field('stepThickness', 'Upper step thickness', 250, 100)], defaults: { widthX: 2200, widthY: 2200, stepWidthX: 1500, stepWidthY: 1500, thickness: 650, stepThickness: 250 } },
      { id: 'footing.combined-rectangular', family: 'footing', key: 'combined-rectangular', code: 'CF-RE', label: 'Combined rectangular footing', fields: [field('widthX', 'X width', 1800, 300), field('widthY', 'Overall Y length', 4200, 500), field('thickness', 'Thickness', 600, 200)], defaults: { widthX: 1800, widthY: 4200, thickness: 600 } },
      { id: 'footing.combined-trapezoidal', family: 'footing', key: 'combined-trapezoidal', code: 'CF-TR', label: 'Combined trapezoidal footing', fields: [field('widthX', 'Maximum X width', 2200, 300), field('widthY', 'Overall Y length', 4200, 500), field('endWidthX', 'Far-end X width', 1200, 300), field('thickness', 'Thickness', 600, 200)], defaults: { widthX: 2200, widthY: 4200, endWidthX: 1200, thickness: 600 } },
      { id: 'footing.strip', family: 'footing', key: 'strip', code: 'SF', label: 'Strip / continuous footing', fields: [field('widthX', 'Strip width', 1200, 300), field('widthY', 'Strip length', 5000, 500), field('thickness', 'Thickness', 450, 150)], defaults: { widthX: 1200, widthY: 5000, thickness: 450 } },
      { id: 'footing.raft', family: 'footing', key: 'raft', code: 'RF', label: 'Raft / mat foundation', fields: [field('widthX', 'X width', 10000, 1000), field('widthY', 'Y length', 12000, 1000), field('thickness', 'Raft thickness', 600, 200)], defaults: { widthX: 10000, widthY: 12000, thickness: 600 } },
      { id: 'footing.pile-cap', family: 'footing', key: 'pile-cap', code: 'PC', label: 'Pile cap', fields: [field('widthX', 'X width', 2500, 500), field('widthY', 'Y width', 2500, 500), field('thickness', 'Depth', 900, 300), field('pileCount', 'Pile count', 4, 1, 1, 'nos'), field('pileDiameter', 'Pile diameter', 450, 150)], defaults: { widthX: 2500, widthY: 2500, thickness: 900, pileCount: 4, pileDiameter: 450 } },
    ],
  };

  const defaultKeys = { column: 'rectangle', beam: 'rectangular', slab: 'solid', wall: 'shear', footing: 'isolated-rectangular' };
  const index = new Map();
  Object.keys(families).forEach((family) => families[family].forEach((definition) => index.set(definition.id, definition)));

  function list(family) { return (families[family] || []).slice(); }
  function get(idOrFamily, key) {
    if (key) return index.get(`${idOrFamily}.${key}`) || null;
    return index.get(String(idOrFamily || '')) || null;
  }
  function getFor(family, key) {
    const resolved = key || defaultKeys[family];
    return get(family, resolved);
  }
  function defaultTypeId(family) {
    const definition = getFor(family);
    return definition ? definition.id : null;
  }
  function defaults(definitionOrId) {
    const definition = typeof definitionOrId === 'string' ? get(definitionOrId) : definitionOrId;
    if (!definition) return {};
    if (definition.defaults) return Object.assign({}, definition.defaults);
    const out = {};
    (definition.fields || []).forEach((item) => { out[item.key] = item.default; });
    return out;
  }
  function label(family, keyOrId) {
    const definition = keyOrId ? get(keyOrId.includes('.') ? keyOrId : family, keyOrId.includes('.') ? undefined : keyOrId) : getFor(family);
    return definition ? definition.label : String(keyOrId || family || 'Unknown');
  }

  function parseOutlineText(value) {
    if (Array.isArray(value)) return value.map((point) => Array.isArray(point) ? [Number(point[0]), Number(point[1])] : [Number(point.x), Number(point.y)]);
    return String(value || '').split(';').map((pair) => pair.trim()).filter(Boolean).map((pair) => {
      const parts = pair.split(/[ ,]+/).filter(Boolean);
      // Preserve malformed pairs as NaN coordinates so validation can report
      // the bad vertex instead of silently dropping it and changing the shape.
      return [Number(parts[0]), Number(parts[1])];
    });
  }

  function polygonArea(points) {
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(area) / 2;
  }

  function validateOutline(points) {
    if (!Array.isArray(points) || points.length < 3) return { valid: false, reason: 'At least three outline points are required.' };
    if (points.some((point) => !Array.isArray(point) || point.length < 2 || !point.slice(0, 2).every(Number.isFinite))) return { valid: false, reason: 'Every point must contain finite x,z coordinates.' };
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) return { valid: false, reason: 'Two consecutive outline points are identical.' };
    }
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const onSegment = (a, b, p) => Math.min(a[0], b[0]) - 1e-8 <= p[0] && p[0] <= Math.max(a[0], b[0]) + 1e-8 && Math.min(a[1], b[1]) - 1e-8 <= p[1] && p[1] <= Math.max(a[1], b[1]) + 1e-8;
    const intersects = (a, b, c, d) => {
      const c1 = cross(a, b, c), c2 = cross(a, b, d), c3 = cross(c, d, a), c4 = cross(c, d, b);
      if (((c1 > 0 && c2 < 0) || (c1 < 0 && c2 > 0)) && ((c3 > 0 && c4 < 0) || (c3 < 0 && c4 > 0))) return true;
      return (Math.abs(c1) < 1e-8 && onSegment(a, b, c)) || (Math.abs(c2) < 1e-8 && onSegment(a, b, d)) || (Math.abs(c3) < 1e-8 && onSegment(c, d, a)) || (Math.abs(c4) < 1e-8 && onSegment(c, d, b));
    };
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (j === i + 1 || (i === 0 && j === n - 1)) continue;
        if (intersects(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return { valid: false, reason: 'Outline edges cross or overlap. Draw a simple, non-self-intersecting polygon.' };
      }
    }
    if (polygonArea(points) < 1) return { valid: false, reason: 'The outline has zero or negligible area.' };
    return { valid: true, reason: '', points };
  }

  function normalizeOutline(points) {
    if (!validateOutline(points).valid) return [];
    const minX = Math.min(...points.map((point) => point[0]));
    const maxX = Math.max(...points.map((point) => point[0]));
    const minY = Math.min(...points.map((point) => point[1]));
    const maxY = Math.max(...points.map((point) => point[1]));
    if (!(maxX > minX && maxY > minY)) return [];
    return points.map(([x, y]) => [x - (minX + maxX) / 2, y - (minY + maxY) / 2]);
  }

  function columnOutline(element) {
    const p = element && element.sectionParameters || {};
    const key = element && element.profileType || 'rectangle';
    const width = Math.max(1, Number(element && element.width) || 300);
    const depth = Math.max(1, Number(element && element.depth) || 450);
    if (key === 'circular' || key === 'polygon') {
      const diameter = key === 'circular' ? Number(p.diameter) || width : Number(p.circumDiameter) || width;
      const sides = key === 'circular' ? 64 : Math.floor(Number(p.sides) || 6);
      if (!(diameter > 0) || (key === 'polygon' && (sides < 3 || sides > 32))) return [];
      const radius = diameter / 2;
      return Array.from({ length: sides }, (_, i) => {
        const angle = Math.PI * 2 * i / sides - Math.PI / 2;
        return [Math.cos(angle) * radius, Math.sin(angle) * radius];
      });
    }
    if (key === 'lshape') {
      const w = Number(p.length) || width, d = Number(p.width) || depth;
      const tX = Number(p.flangeThk1) || Math.min(w, d) * 0.38;
      const tZ = Number(p.flangeThk2) || tX;
      if (!(w > 0 && d > 0 && tX > 0 && tX < w && tZ > 0 && tZ < d)) return [];
      return normalizeOutline([[-w/2,-d/2],[w/2,-d/2],[w/2,-d/2+tZ],[-w/2+tX,-d/2+tZ],[-w/2+tX,d/2],[-w/2,d/2]]);
    }
    if (key === 'tshape') {
      const w = Number(p.length) || width, d = Number(p.width) || depth;
      const flange = Number(p.flangeThk) || d * 0.32;
      const web = Number(p.webThk) || Math.min(w, d) * 0.38;
      if (!(w > 0 && d > 0 && flange > 0 && flange < d && web > 0 && web < w)) return [];
      return normalizeOutline([[-w/2,-d/2],[w/2,-d/2],[w/2,-d/2+flange],[web/2,-d/2+flange],[web/2,d/2],[-web/2,d/2],[-web/2,-d/2+flange],[-w/2,-d/2+flange]]);
    }
    if (key === 'custom') {
      const source = normalizeOutline(parseOutlineText(p.outlineVerticesText || p.vertices));
      return source.length >= 3 ? source : [];
    }
    const w = key === 'square' ? Number(p.side) || width : key === 'custom' ? Number(p.boundingLength) || width : key === 'rectangle' ? Number(p.length) || width : width;
    const d = key === 'square' ? w : key === 'custom' ? Number(p.boundingWidth) || depth : key === 'rectangle' ? Number(p.width) || depth : depth;
    return [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]];
  }

  function beamOutline(element) {
    const p = element && element.sectionParameters || {};
    const key = element && element.profileType || 'rectangular';
    const width = Math.max(1, Number(element && element.width) || 230);
    const depth = Math.max(1, Number(element && element.depth) || 450);
    if (key === 'rectangular') return [[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]];
    const flangeWidth = Number(p.flangeWidth) || width;
    const webWidth = Number(p.webWidth) || Math.min(flangeWidth, 300);
    const flange = Number(p.flangeThickness) || Math.min(125, depth * 0.25);
    if (!(flangeWidth > 0 && webWidth > 0 && webWidth < flangeWidth && depth > 0 && flange > 0 && flange < depth)) return [];
    const hw = flangeWidth/2, hd = depth/2, hweb = webWidth/2;
    if (key === 't-beam') return [[-hw,hd-flange],[-hweb,hd-flange],[-hweb,-hd],[hweb,-hd],[hweb,hd-flange],[hw,hd-flange],[hw,hd],[-hw,hd]];
    if (key === 'inverted-t') return [[-hw,-hd],[hw,-hd],[hw,-hd+flange],[hweb,-hd+flange],[hweb,hd],[-hweb,hd],[-hweb,-hd+flange],[-hw,-hd+flange]];
    if (key === 'l-beam') return [[-hw,-hd],[-hw,hd],[hw,hd],[hw,hd-flange],[-hw+webWidth,hd-flange],[-hw+webWidth,-hd]];
    return [[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]];
  }
  function applyToElement(element, family, keyOrId, keepExisting) {
    const definition = keyOrId ? get(String(keyOrId).includes('.') ? keyOrId : family, String(keyOrId).includes('.') ? undefined : keyOrId) : getFor(family);
    if (!definition) throw new Error(`Unknown ${family} structural type: ${keyOrId}`);
    // The profile-parameter snapshot is canonical for section dimensions.
    // The top-level width/depth/thickness values are geometry envelopes used
    // by the viewport and legacy calculations, so always derive them from it.
    const values = Object.assign({}, defaults(definition), keepExisting && element.sectionParameters || {});
    element.typeDefinitionId = definition.id;
    element.profileType = definition.key;
    element.sectionParameters = values;
    if (family === 'column') {
      let x = 300, y = 450;
      if (definition.key === 'square') x = y = Number(values.side) || 450;
      else if (definition.key === 'rectangle' || definition.key === 'lshape' || definition.key === 'tshape') {
        x = Number(values.length) || 600; y = Number(values.width) || 300;
      } else if (definition.key === 'circular') x = y = Number(values.diameter) || 450;
      else if (definition.key === 'polygon') x = y = Number(values.circumDiameter) || 500;
      else if (definition.key === 'custom') {
        values.vertices = normalizeOutline(parseOutlineText(values.outlineVerticesText || values.vertices));
        if (values.vertices.length >= 3) {
          x = Math.max(...values.vertices.map((point) => point[0])) - Math.min(...values.vertices.map((point) => point[0]));
          y = Math.max(...values.vertices.map((point) => point[1])) - Math.min(...values.vertices.map((point) => point[1]));
        } else { x = Number(values.boundingLength) || 600; y = Number(values.boundingWidth) || 600; }
      }
      element.width = x;
      element.depth = y;
    } else if (family === 'beam') {
      element.width = Number(values.flangeWidth || values.width) || 230;
      element.depth = Number(values.depth) || 450;
    } else if (family === 'slab') {
      element.thickness = Number(values.thickness) || 150;
    } else if (family === 'wall') {
      element.thickness = Number(values.thickness) || 200;
    } else if (family === 'footing') {
      element.widthX = Number(values.widthX) || 1800;
      element.widthY = Number(values.widthY) || 1800;
      element.thickness = Number(values.thickness) || 500;
    }
    return element;
  }

  function sectionAreaMm2(element) {
    if (!element || !['column', 'beam'].includes(element.type)) return { area: 0, approximate: true };
    const p = element.sectionParameters || {};
    if (element.type === 'column') {
      const key = element.profileType || 'rectangle';
      const w = Number(element.width) || 300, d = Number(element.depth) || 450;
      if (key === 'square') return { area: (Number(p.side) || w) ** 2, approximate: false };
      if (key === 'rectangle') return { area: (Number(p.length) || w) * (Number(p.width) || d), approximate: false };
      if (key === 'circular') return { area: Math.PI * (Number(p.diameter) || w) ** 2 / 4, approximate: false };
      if (key === 'polygon') {
        const sides = Math.max(3, Math.floor(Number(p.sides) || 6));
        const diameter = Number(p.circumDiameter) || w;
        return { area: sides * diameter ** 2 * Math.sin(2 * Math.PI / sides) / 8, approximate: false };
      }
      if (key === 'lshape') {
        const t1 = Number(p.flangeThk1) || Math.min(w, d) * 0.38;
        const t2 = Number(p.flangeThk2) || t1;
        return { area: w * t2 + d * t1 - t1 * t2, approximate: false };
      }
      if (key === 'tshape') {
        const flange = Number(p.flangeThk) || d * 0.32;
        const web = Number(p.webThk) || Math.min(w, d) * 0.38;
        return { area: w * flange + web * Math.max(0, d - flange), approximate: false };
      }
      if (key === 'custom') {
        const outline = normalizeOutline(parseOutlineText(p.outlineVerticesText || p.vertices));
        if (outline.length >= 3) return { area: polygonArea(outline), approximate: false };
        return { area: 0, approximate: true };
      }
      if (['lshape', 'tshape'].includes(key)) {
        const outline = columnOutline(element);
        if (outline.length < 3) return { area: 0, approximate: true };
        return { area: polygonArea(outline), approximate: false };
      }
      return { area: w * d, approximate: true };
    }
    const key = element.profileType || 'rectangular';
    const width = Number(element.width) || 230, depth = Number(element.depth) || 450;
    if (key === 'rectangular') return { area: width * depth, approximate: false };
    const flangeWidth = Number(p.flangeWidth) || width;
    const webWidth = Math.min(flangeWidth, Number(p.webWidth) || Math.min(flangeWidth, 300));
    const flangeThickness = Math.min(depth, Number(p.flangeThickness) || Math.min(125, depth * 0.25));
    if (['t-beam', 'inverted-t', 'l-beam'].includes(key)) {
      return { area: flangeWidth * flangeThickness + webWidth * Math.max(0, depth - flangeThickness), approximate: false };
    }
    return { area: width * depth, approximate: true };
  }

  function footingMetrics(element) {
    const p = element && element.sectionParameters || {};
    const x = Math.max(0, Number(element && element.widthX) || Number(p.widthX) || 0);
    const y = Math.max(0, Number(element && element.widthY) || Number(p.widthY) || 0);
    const h = Math.max(0, Number(element && element.thickness) || Number(p.thickness) || 0);
    const key = element && element.profileType || 'isolated-rectangular';
    let planArea = x * y, volume = planArea * h, approximate = false;
    if (key === 'combined-trapezoidal') {
      const endX = Math.max(0, Math.min(x, Number(p.endWidthX) || x * 0.6));
      planArea = (x + endX) * y / 2;
      volume = planArea * h;
      approximate = true;
    } else if (key === 'isolated-sloped') {
      const topX = Math.max(0, Math.min(x, Number(p.topWidthX) || 600));
      const topY = Math.max(0, Math.min(y, Number(p.topWidthY) || 600));
      const topArea = topX * topY;
      const edge = Math.max(0, Math.min(h, Number(p.edgeThickness) || 250));
      const taperHeight = Math.max(0, h - edge);
      volume = planArea * edge + taperHeight * (planArea + topArea + Math.sqrt(planArea * topArea)) / 3;
    } else if (key === 'isolated-stepped') {
      const stepH = Math.max(0, Math.min(h, Number(p.stepThickness) || 250));
      const stepX = Math.max(0, Math.min(x, Number(p.stepWidthX) || x * 0.7));
      const stepY = Math.max(0, Math.min(y, Number(p.stepWidthY) || y * 0.7));
      volume = planArea * (h - stepH) + stepX * stepY * stepH;
    }
    return { planArea, volume, approximate };
  }

  function parametersFromLegacyGeometry(element, definition) {
    const p = Object.assign({}, element.sectionParameters || {});
    const key = definition.key;
    if (element.type === 'column') {
      if (key === 'square' && p.side == null) p.side = Number(element.width || element.depth) || 450;
      else if (key === 'rectangle' && (p.length == null || p.width == null)) {
        if (p.length == null) p.length = Number(element.width) || 600;
        if (p.width == null) p.width = Number(element.depth) || 300;
      } else if (key === 'circular' && p.diameter == null) p.diameter = Number(element.width || element.depth) || 450;
      else if (key === 'polygon' && p.circumDiameter == null) p.circumDiameter = Number(element.width || element.depth) || 500;
      else if (key === 'lshape' || key === 'tshape') {
        if (p.length == null) p.length = Number(element.width) || 600;
        if (p.width == null) p.width = Number(element.depth) || 600;
      } else if (key === 'custom') {
        if (p.boundingLength == null) p.boundingLength = Number(element.width) || 600;
        if (p.boundingWidth == null) p.boundingWidth = Number(element.depth) || 600;
      }
    } else if (element.type === 'beam') {
      if (p.depth == null) p.depth = Number(element.depth) || 450;
      if (key === 'rectangular' && p.width == null) p.width = Number(element.width) || 230;
      if (key !== 'rectangular' && p.flangeWidth == null) p.flangeWidth = Number(element.width) || 600;
    } else if (element.type === 'slab' || element.type === 'wall') {
      if (p.thickness == null) p.thickness = Number(element.thickness) || (element.type === 'wall' ? 200 : 150);
    } else if (element.type === 'footing') {
      if (p.widthX == null) p.widthX = Number(element.widthX) || 1800;
      if (p.widthY == null) p.widthY = Number(element.widthY) || 1800;
      if (p.thickness == null) p.thickness = Number(element.thickness) || 500;
    }
    return p;
  }

  function syncFromGeometry(element) {
    if (!element || !families[element.type]) return element;
    const definition = get(element.typeDefinitionId) || getFor(element.type, element.profileType);
    if (!definition) return element;
    const p = Object.assign({}, defaults(definition), element.sectionParameters || {});
    if (element.type === 'column') {
      if (definition.key === 'square') p.side = Number(element.width || element.depth);
      else if (definition.key === 'rectangle' || definition.key === 'lshape' || definition.key === 'tshape') { p.length = Number(element.width); p.width = Number(element.depth); }
      else if (definition.key === 'circular') p.diameter = Number(element.width || element.depth);
      else if (definition.key === 'polygon') p.circumDiameter = Number(element.width || element.depth);
      else if (definition.key === 'custom') { p.boundingLength = Number(element.width); p.boundingWidth = Number(element.depth); }
    } else if (element.type === 'beam') {
      if (definition.key === 'rectangular') p.width = Number(element.width);
      else p.flangeWidth = Number(element.width);
      p.depth = Number(element.depth);
    } else if (element.type === 'slab' || element.type === 'wall') p.thickness = Number(element.thickness);
    else if (element.type === 'footing') {
      p.widthX = Number(element.widthX); p.widthY = Number(element.widthY); p.thickness = Number(element.thickness);
    }
    element.sectionParameters = p;
    return element;
  }

  function normalizeElement(element) {
    if (!element || !families[element.type]) return element;
    const definition = get(element.typeDefinitionId) || getFor(element.type, element.profileType);
    const resolved = definition || getFor(element.type);
    if (!resolved) return element;
    // Preserve legacy physical dimensions when adding profile references to
    // projects created before this catalogue existed.
    element.sectionParameters = Object.assign({}, defaults(resolved), parametersFromLegacyGeometry(element, resolved));
    applyToElement(element, element.type, resolved.id, true);
    return element;
  }

  global.App = global.App || {};
  global.App.StructuralTypes = {
    families, list, get, getFor, label, defaults, defaultTypeId, applyToElement, syncFromGeometry, sectionAreaMm2, footingMetrics, normalizeElement,
    parseOutlineText, validateOutline, normalizeOutline, columnOutline, beamOutline,
    defaultKeys: Object.assign({}, defaultKeys),
    version: 3,
  };
})(window);
