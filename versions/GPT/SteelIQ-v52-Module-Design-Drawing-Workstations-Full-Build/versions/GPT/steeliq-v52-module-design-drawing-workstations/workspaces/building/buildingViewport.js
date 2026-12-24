/**
 * BuildingViewport — Three.js physical/analytical building viewport.
 *
 * Coordinate convention in the model is X/Y plan + Z elevation. Three.js
 * uses Y-up, so model (x, y, z) maps to world (x, z, y).
 * Left-click picking is handled by the viewport; OrbitControls maps middle-drag to pan, right-drag to orbit and wheel to zoom.
 */
(function (global) {
  'use strict';

  const App = global.App;
  const THREE = global.THREE;
  let host = null, renderer = null, scene = null, camera = null, controls = null;
  let gridGroup = null, physicalGroup = null, analyticalGroup = null, previewGroup = null, guideGroup = null;
  let resizeObserver = null, frameHandle = null, model = null;
  let observedContainer = null;
  let lastViewportSize = { width: 0, height: 0 };
  let needsVisibleFit = true;
  let callbacks = {};
  let settings = { tool: 'select', workplaneElevation: 0, snapGrid: true, snapNodes: true };
  let selectedId = null;
  let visualLoadSummary = { min: 0, max: 0, count: 0, isPreview: true };
  let pointerDown = null;
  let hoverPoint = null;
  let hoverSnap = '';
  let hoverGuides = [];
  let pendingPoints = [];
  let guidePickHover = null;
  let wheelHandler = null;
  let doubleClickHandler = null;
  let initialized = false;
  // Three.js sprites normally scale in world units. Keep drafting and snap
  // labels at a stable CSS-pixel height so camera zoom/orbit cannot make the
  // text grow or shrink unpredictably.
  const screenSizedLabels = new Set();

  const COLORS = {
    concrete: 0xc7cdd1,
    beam: 0xb9c5cc,
    slab: 0xbac6cc,
    wall: 0xcbd0d3,
    footing: 0xb8c2c8,
    stair: 0xc4b8a7,
    selected: 0x168bd0,
    analytical: 0x2ed0bf,
    analyticalBeam: 0x55b9ef,
    grid: 0x526273,
    node: 0x43d5c3,
  };

  const v3 = (p) => new THREE.Vector3(Number(p.x) || 0, Number(p.z) || 0, Number(p.y) || 0);
  const asModelPoint = (v) => ({ x: v.x, y: v.z, z: v.y });
  const disposeObject = (object) => {
    object.traverse((child) => {
      if (child.isSprite) screenSizedLabels.delete(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => {
          if (material.map) material.map.dispose();
          material.dispose();
        });
      }
    });
  };

  function clearGroup(group) {
    if (!group) return;
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      disposeObject(child);
    }
  }

  function material(color, opacity) {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 0.82,
      metalness: 0.02,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 0.8,
    });
  }


  function calculateVisualLoads(source) {
    let byElement = {};
    let isPreview = true;
    try {
      if (App.LoadTakedown && typeof App.LoadTakedown.compute === 'function') {
        const result = App.LoadTakedown.compute(source);
        byElement = result && result.byElement || {};
      } else {
        (source.physicalElements || []).forEach((element) => {
          if (element.derivedLoads && Number.isFinite(Number(element.derivedLoads.factoredKN))) byElement[element.id] = element.derivedLoads;
        });
      }
      isPreview = !source.loadTakedown || !source.loadTakedown.generatedAt || Number(source.loadTakedown.sourceRevision) !== Number(source.revision || 0);
    } catch (error) {
      console.warn('Visual load calculation unavailable; using stored element load values.', error);
      (source.physicalElements || []).forEach((element) => {
        if (element.derivedLoads && Number.isFinite(Number(element.derivedLoads.factoredKN))) byElement[element.id] = element.derivedLoads;
      });
    }
    const values = Object.values(byElement).map((item) => Number(item.factoredKN)).filter((value) => Number.isFinite(value) && value >= 0);
    visualLoadSummary = { min: values.length ? Math.min(...values) : 0, max: values.length ? Math.max(...values) : 0, count: values.length, isPreview };
    return byElement;
  }

  function visualLoadColor(load, maxLoad) {
    if (!Number.isFinite(load) || maxLoad <= 0) return 0x9aa6b2;
    const ratio = Math.max(0, Math.min(1, load / maxLoad));
    const stops = [
      { at: 0, color: new THREE.Color(0x2563eb) },
      { at: 0.35, color: new THREE.Color(0x06b6d4) },
      { at: 0.68, color: new THREE.Color(0xf59e0b) },
      { at: 1, color: new THREE.Color(0xdc2626) },
    ];
    for (let i = 1; i < stops.length; i += 1) {
      if (ratio <= stops[i].at) {
        const previous = stops[i - 1], next = stops[i];
        const local = (ratio - previous.at) / Math.max(1e-9, next.at - previous.at);
        return previous.color.clone().lerp(next.color, local).getHex();
      }
    }
    return stops[stops.length - 1].color.getHex();
  }

  function addMesh(group, geometry, mat, elementId, label) {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.userData.elementId = elementId || null;
    mesh.userData.label = label || '';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function addEdges(group, mesh, color) {
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({ color: color || 0x34414a, transparent: true, opacity: 0.94 })
    );
    edges.position.copy(mesh.position);
    edges.quaternion.copy(mesh.quaternion);
    edges.scale.copy(mesh.scale);
    edges.userData.elementId = mesh.userData.elementId;
    group.add(edges);
  }

  function orientAlongPlan(mesh, start, end) {
    const a = v3(start), b = v3(end);
    const direction = b.clone().sub(a).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    let yAxis = up.clone().sub(direction.clone().multiplyScalar(up.dot(direction))).normalize();
    if (yAxis.lengthSq() < 1e-8) yAxis = new THREE.Vector3(0, 0, 1);
    const zAxis = new THREE.Vector3().crossVectors(direction, yAxis).normalize();
    const basis = new THREE.Matrix4().makeBasis(direction, yAxis, zAxis);
    mesh.quaternion.setFromRotationMatrix(basis);
    mesh.position.copy(a.add(b).multiplyScalar(0.5));
  }

  function makeLabel(text, position, color, pixelHeight) {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(13, 21, 30, 0.82)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(8, 10, 240, 76, 12);
    else ctx.rect(8, 10, 240, 76);
    ctx.fill();
    ctx.font = '600 46px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || '#c6d4df';
    ctx.fillText(String(text), 128, 49, 225);
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
    sprite.position.copy(position);
    sprite.userData.screenPixelHeight = Number(pixelHeight) > 0 ? Number(pixelHeight) : 24;
    sprite.userData.screenAspect = canvas.width / canvas.height;
    sprite.renderOrder = 20;
    screenSizedLabels.add(sprite);
    return sprite;
  }

  function updateScreenSizedLabels() {
    if (!camera || !renderer || !screenSizedLabels.size) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.height < 2) return;
    camera.updateMatrixWorld();
    const tangent = Math.tan((camera.fov || 43) * Math.PI / 360);
    const viewPosition = new THREE.Vector3();
    screenSizedLabels.forEach((sprite) => {
      if (!sprite.parent) { screenSizedLabels.delete(sprite); return; }
      sprite.getWorldPosition(viewPosition);
      const depth = -viewPosition.clone().applyMatrix4(camera.matrixWorldInverse).z;
      if (!Number.isFinite(depth) || depth <= 0) return;
      const worldPerCssPixel = (2 * depth * tangent) / rect.height;
      const height = worldPerCssPixel * (sprite.userData.screenPixelHeight || 24);
      sprite.scale.set(height * (sprite.userData.screenAspect || 2.667), height, 1);
    });
  }

  function resolveStairElement(element, source) {
    if (!element || element.type !== 'stair' || !App.StairGeometry || !App.StairModel) return null;
    const definitions = source && source._stairDefinitions || [];
    const linkId = element.designLinks && element.designLinks.stair;
    const definition = definitions.find((item) => item.id === linkId) || (App.state && App.state.getStair ? App.state.getStair(linkId) : null) || (element.stairInstance && element.stairInstance.definitionSnapshot) || null;
    if (!definition) return null;
    const stair = App.StairModel.cloneStair(definition);
    const instance = element.stairInstance || {};
    stair.geometry = Object.assign({}, stair.geometry || {}, instance.geometry || {});
    const base = (source.storeys || []).find((level) => level.id === element.baseStoreyId);
    const top = (source.storeys || []).find((level) => level.id === element.topStoreyId);
    if (!base || !top || !(Number(top.elevation) > Number(base.elevation))) return null;
    stair.geometry.floorHeight = Number(top.elevation) - Number(base.elevation);
    return { stair, geo: App.StairGeometry.compute(stair), base, top, instance };
  }

  function rotatePlanVector(x, y, radians) {
    const c = Math.cos(radians), s = Math.sin(radians);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  function modelBounds(source) {
    const xs = (source.grids.x || []).map((g) => Number(g.position));
    const ys = (source.grids.y || []).map((g) => Number(g.position));
    const zs = (source.storeys || []).map((s) => Number(s.elevation));
    (source.physicalElements || []).forEach((el) => {
      if (el.type === 'column' || el.type === 'footing') { xs.push(el.x); ys.push(el.y); }
      if (el.type === 'beam' || el.type === 'wall') {
        if (el.start) { xs.push(el.start.x); ys.push(el.start.y); }
        if (el.end) { xs.push(el.end.x); ys.push(el.end.y); }
      }
      if (el.type === 'slab') (el.corners || []).forEach((p) => { xs.push(p.x); ys.push(p.y); zs.push(p.z); });
      if (el.type === 'stair') {
        const resolved = resolveStairElement(el, source);
        if (resolved && resolved.geo) {
          const rotation = (Number(el.rotation) || 0) * Math.PI / 180;
          resolved.geo.flights.forEach((flight) => {
            App.StairGeometry.flightPlanRect(resolved.geo, flight, 0, flight.L).forEach((pt) => {
              const world = rotatePlanVector(pt.x, pt.y, rotation);
              xs.push(Number(el.x) + world.x); ys.push(Number(el.y) + world.y);
            });
            zs.push(Number(resolved.base.elevation) + flight.baseZ, Number(resolved.base.elevation) + flight.baseZ + flight.rise);
          });
        } else { xs.push(el.x); ys.push(el.y); }
      }
      if (el.type === 'column') {
        const top = source.storeys.find((s) => s.id === el.topStoreyId);
        if (top) zs.push(top.elevation);
      }
      if (el.type === 'wall') {
        const top = source.storeys.find((s) => s.id === el.topStoreyId);
        if (top) zs.push(top.elevation);
      }
    });
    const minX = Math.min(0, ...xs), maxX = Math.max(8000, ...xs);
    const minY = Math.min(0, ...ys), maxY = Math.max(8000, ...ys);
    const minZ = Math.min(0, ...zs), maxZ = Math.max(3000, ...zs);
    return { minX, maxX, minY, maxY, minZ, maxZ, centerX: (minX + maxX) / 2, centerY: (minY + maxY) / 2, centerZ: (minZ + maxZ) / 2 };
  }

  function niceGridStep(rawStep) {
    const raw = Math.max(1, Number(rawStep) || 1);
    const power = Math.pow(10, Math.floor(Math.log10(raw)));
    const fraction = raw / power;
    const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
    return nice * power;
  }

  function getConstructionGridLayout(source) {
    const bounds = modelBounds(source || {});
    const spanX = Math.max(1000, bounds.maxX - bounds.minX);
    const spanY = Math.max(1000, bounds.maxY - bounds.minY);
    const margin = Math.max(1200, Math.max(spanX, spanY) * 0.12);
    const minX = bounds.minX - margin, maxX = bounds.maxX + margin;
    const minY = bounds.minY - margin, maxY = bounds.maxY + margin;
    const minorStep = niceGridStep(Math.max(spanX, spanY) / 28);
    const positions = (min, max, step) => {
      const values = [];
      for (let value = Math.ceil(min / step) * step; value <= max + 0.001 && values.length < 160; value += step) values.push(value);
      return values;
    };
    return {
      minX, maxX, minY, maxY,
      minorStep,
      minorX: positions(minX, maxX, minorStep),
      minorY: positions(minY, maxY, minorStep),
      structuralX: (source.grids && Array.isArray(source.grids.x) ? source.grids.x : []).filter((g) => Number.isFinite(Number(g.position))),
      structuralY: (source.grids && Array.isArray(source.grids.y) ? source.grids.y : []).filter((g) => Number.isFinite(Number(g.position))),
    };
  }

  function addConstructionGrid(source) {
    clearGroup(gridGroup);
    if (!gridGroup || !THREE) return;
    gridGroup.visible = settings.showConstructionGrid !== false;
    if (!gridGroup.visible) return;

    const layout = getConstructionGridLayout(source || {});
    const { minX, maxX, minY, maxY, minorStep } = layout;
    const elevation = Number(settings.workplaneElevation) || 0;
    const planeY = elevation - 12;
    const lineY = elevation + 4;
    const planeWidth = Math.max(1000, maxX - minX);
    const planeDepth = Math.max(1000, maxY - minY);
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    // The ground is a lit, matte surface that receives shadows. Construction
    // lines sit just above it and depth-test against solid members, so the
    // model reads like a shaded SketchUp scene rather than a wire mesh.
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(planeWidth * 6, planeDepth * 6),
      new THREE.MeshStandardMaterial({
        color: 0xf1f3f4,
        roughness: 1,
        metalness: 0,
        side: THREE.DoubleSide,
      })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(centerX, planeY, centerY);
    plane.renderOrder = -100;
    plane.frustumCulled = false;
    plane.receiveShadow = true;
    gridGroup.add(plane);

    // Use Three.js' native XZ GridHelper for the drafting plane. The helper
    // is centred on the actual model bounds and is depth-tested so solid
    // concrete members correctly occlude grid lines behind them.
    const requestedSpan = Math.max(planeWidth, planeDepth);
    const divisions = Math.max(8, Math.min(160, Math.ceil(requestedSpan / Math.max(1, minorStep))));
    const helperStep = Math.max(1, minorStep);
    const helperSize = divisions * helperStep;
    const helper = new THREE.GridHelper(helperSize, divisions, 0x7f909b, 0xc4ccd1);
    helper.position.set(centerX, lineY, centerY);
    helper.renderOrder = 30;
    helper.frustumCulled = false;
    const helperMaterials = Array.isArray(helper.material) ? helper.material : [helper.material];
    helperMaterials.forEach((mat) => {
      mat.transparent = true;
      mat.opacity = 0.92;
      mat.depthWrite = false;
      mat.depthTest = true;
      mat.needsUpdate = true;
    });
    gridGroup.add(helper);

    const addLine = (a, b, color, opacity, renderOrder, depthTest) => {
      const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: depthTest === true,
      }));
      line.renderOrder = renderOrder || 40;
      line.frustumCulled = false;
      gridGroup.add(line);
      return line;
    };

    // Stronger major grid every fifth interval makes scale and direction
    // readable at a glance, even when zoomed out.
    const majorStep = helperStep * 5;
    const firstMajorX = Math.ceil(minX / majorStep) * majorStep;
    const firstMajorY = Math.ceil(minY / majorStep) * majorStep;
    for (let x = firstMajorX; x <= maxX + 0.001; x += majorStep) {
      addLine(new THREE.Vector3(x, lineY + 2, minY), new THREE.Vector3(x, lineY + 2, maxY), 0x9aa8b0, 0.92, 40, true);
    }
    for (let y = firstMajorY; y <= maxY + 0.001; y += majorStep) {
      addLine(new THREE.Vector3(minX, lineY + 2, y), new THREE.Vector3(maxX, lineY + 2, y), 0x9aa8b0, 0.92, 40, true);
    }

    // Structural axes use high-contrast colours and a visible line pass.
    const axisMaterial = 0x667783;
    layout.structuralX.forEach((grid) => {
      const x = Number(grid.position);
      addLine(new THREE.Vector3(x, lineY + 5, minY), new THREE.Vector3(x, lineY + 5, maxY), axisMaterial, 1, 52, true);
      const label = makeLabel(grid.label, new THREE.Vector3(x, lineY + 70, minY - 420), '#f0f7fc');
      if (label) gridGroup.add(label);
    });
    layout.structuralY.forEach((grid) => {
      const y = Number(grid.position);
      addLine(new THREE.Vector3(minX, lineY + 5, y), new THREE.Vector3(maxX, lineY + 5, y), axisMaterial, 1, 52, true);
      const label = makeLabel(grid.label, new THREE.Vector3(minX - 420, lineY + 70, y), '#f0f7fc');
      if (label) gridGroup.add(label);
    });

    // Global X/Y axes and origin marker are always shown, independent of
    // whether structural grids have been configured.
    addLine(new THREE.Vector3(minX, lineY + 8, 0), new THREE.Vector3(maxX, lineY + 8, 0), 0xd65c4c, 1, 60, true);
    addLine(new THREE.Vector3(0, lineY + 8, minY), new THREE.Vector3(0, lineY + 8, maxY), 0x32966d, 1, 60, true);
    const origin = new THREE.Mesh(
      new THREE.SphereGeometry(95, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xd7832d, depthTest: true })
    );
    origin.position.set(0, lineY + 14, 0);
    origin.renderOrder = 65;
    origin.frustumCulled = false;
    gridGroup.add(origin);

    const level = (source.storeys || []).find((item) => Math.abs(Number(item.elevation) - elevation) < 0.001);
    const levelLabel = makeLabel(
      `${level ? level.shortName : 'WORK PLANE'}  ·  EL ${Math.round(elevation)} mm`,
      new THREE.Vector3(minX + 500, lineY + 110, minY - 950),
      '#b9d9ef'
    );
    if (levelLabel) gridGroup.add(levelLabel);
  }

  function shapeFromPoints(points) {
    const shape = new THREE.Shape();
    if (!points || points.length < 3) return shape;
    shape.moveTo(Number(points[0][0]), Number(points[0][1]));
    points.slice(1).forEach((point) => shape.lineTo(Number(point[0]), Number(point[1])));
    shape.closePath();
    return shape;
  }

  function columnSectionPoints(element) {
    return App.StructuralTypes && typeof App.StructuralTypes.columnOutline === 'function'
      ? App.StructuralTypes.columnOutline(element)
      : null;
  }

  function createVerticalSectionGeometry(element, height) {
    const width = Math.max(1, Number(element.width) || 300);
    const depth = Math.max(1, Number(element.depth) || 450);
    const points = columnSectionPoints(element);
    if (!points || points.length < 3) {
      if (['custom', 'circular', 'polygon', 'lshape', 'tshape'].includes(element.profileType)) return null;
      return new THREE.BoxGeometry(width, height, depth);
    }
    const shape = shapeFromPoints(points.map(([x, z]) => [x, -z]));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1, curveSegments: 2 });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  }

  function beamSectionPoints(element) {
    return App.StructuralTypes && typeof App.StructuralTypes.beamOutline === 'function'
      ? App.StructuralTypes.beamOutline(element)
      : null;
  }

  function createBeamGeometry(element, length) {
    const points = beamSectionPoints(element);
    if (!points || points.length < 3) {
      if (['t-beam', 'l-beam', 'inverted-t'].includes(element.profileType)) return null;
      return new THREE.BoxGeometry(length, element.depth, element.width);
    }
    const geometry = new THREE.ExtrudeGeometry(shapeFromPoints(points), { depth: length, bevelEnabled: false, steps: 1, curveSegments: 1 });
    geometry.translate(0, 0, -length / 2);
    geometry.rotateY(Math.PI / 2);
    return geometry;
  }

  function createPlanPrismGeometry(points, height) {
    const shape = shapeFromPoints(points.map((point) => [Number(point.x), -Number(point.y)]));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1, curveSegments: 1 });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  }

  function lerpPlan(a, b, t) {
    return { x: Number(a.x) + (Number(b.x) - Number(a.x)) * t, y: Number(a.y) + (Number(b.y) - Number(a.y)) * t, z: Number(a.z || 0) + (Number(b.z || 0) - Number(a.z || 0)) * t };
  }

  function addSlabRib(group, planPoints, elevation, thickness, ribDepth, element, selected, color, opacity) {
    const geometry = createPlanPrismGeometry(planPoints, ribDepth);
    const mesh = addMesh(group, geometry, material(color, opacity), element.id, `${element.name} rib`);
    mesh.position.set(0, elevation - thickness - ribDepth, 0);
    addEdges(group, mesh, selected ? COLORS.selected : 0x34495b);
    return mesh;
  }

  function addSlabRibs(group, corners, elevation, element, selected, color, opacity, twoWay) {
    if (!Array.isArray(corners) || corners.length !== 4) return;
    const params = element.sectionParameters || {};
    const ribDepth = Number(params.ribDepth) || (twoWay ? 300 : 250);
    const ribWidth = Number(params.ribWidth) || 125;
    const spacing = Number(params.ribSpacing) || 600;
    if (!(ribDepth > 0 && ribWidth > 0 && spacing > ribWidth)) return;
    const lengthU = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
    const lengthV = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);
    if (!(lengthU > 1 && lengthV > 1)) return;

    // Ribs are generated in the slab's local parallelogram axes. This keeps
    // them aligned with a rotated/skewed slab instead of silently dropping
    // the ribs unless the slab is world-axis aligned.
    const addBandsAcrossU = () => {
      const count = Math.max(0, Math.floor((lengthU - ribWidth) / spacing) + 1);
      for (let i = 0; i < count; i++) {
        const centre = (i + 0.5) * spacing / lengthU;
        const t0 = Math.max(0, centre - ribWidth / (2 * lengthU));
        const t1 = Math.min(1, centre + ribWidth / (2 * lengthU));
        if (t1 <= t0) continue;
        const p0 = lerpPlan(corners[0], corners[1], t0);
        const p1 = lerpPlan(corners[0], corners[1], t1);
        const p2 = lerpPlan(corners[3], corners[2], t1);
        const p3 = lerpPlan(corners[3], corners[2], t0);
        addSlabRib(group, [p0, p1, p2, p3], elevation, Number(element.thickness), ribDepth, element, selected, color, opacity);
      }
    };
    const addBandsAcrossV = () => {
      const count = Math.max(0, Math.floor((lengthV - ribWidth) / spacing) + 1);
      for (let i = 0; i < count; i++) {
        const centre = (i + 0.5) * spacing / lengthV;
        const t0 = Math.max(0, centre - ribWidth / (2 * lengthV));
        const t1 = Math.min(1, centre + ribWidth / (2 * lengthV));
        if (t1 <= t0) continue;
        const p0 = lerpPlan(corners[0], corners[3], t0);
        const p1 = lerpPlan(corners[1], corners[2], t0);
        const p2 = lerpPlan(corners[1], corners[2], t1);
        const p3 = lerpPlan(corners[0], corners[3], t1);
        addSlabRib(group, [p0, p1, p2, p3], elevation, Number(element.thickness), ribDepth, element, selected, color, opacity);
      }
    };
    addBandsAcrossU();
    if (twoWay) addBandsAcrossV();
  }

  function createRectangularFrustumGeometry(bottomX, bottomZ, topX, topZ, height) {
    const bx = bottomX / 2, bz = bottomZ / 2, tx = topX / 2, tz = topZ / 2, hy = height / 2;
    const vertices = [
      -bx,-hy,-bz, bx,-hy,-bz, bx,-hy,bz, -bx,-hy,bz,
      -tx,hy,-tz, tx,hy,-tz, tx,hy,tz, -tx,hy,tz,
    ];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex([0,2,1,0,3,2, 4,5,6,4,6,7, 0,1,5,0,5,4, 1,2,6,1,6,5, 2,3,7,2,7,6, 3,0,4,3,4,7]);
    geometry.computeVertexNormals();
    return geometry;
  }

  function addFootingPlanPrism(group, element, level, selected, color, opacity, points) {
    const shape = shapeFromPoints(points.map((p) => [p[0], -p[1]]));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: Number(element.thickness), bevelEnabled: false, steps: 1, curveSegments: 1 });
    geometry.rotateX(-Math.PI / 2);
    const mesh = addMesh(group, geometry, material(color, opacity), element.id, element.name);
    mesh.position.set(element.x, level.elevation - Number(element.thickness), element.y);
    mesh.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
    addEdges(group, mesh, selected ? COLORS.selected : 0x34495b);
    return mesh;
  }

  function physicalElementMesh(element, source, selected, loadData) {
    const group = new THREE.Group();
    group.userData.elementId = element.id;
    const isSelected = selected === element.id;
    const loadRecord = loadData && loadData[element.id];
    const loadValue = loadRecord && Number(loadRecord.factoredKN);
    const baseColor = settings.mode === 'visual-load'
      ? visualLoadColor(Number.isFinite(loadValue) ? loadValue : NaN, visualLoadSummary.max)
      : (isSelected ? COLORS.selected : (element.type === 'column' ? COLORS.concrete : element.type === 'beam' ? COLORS.beam : element.type === 'slab' ? COLORS.slab : element.type === 'wall' ? COLORS.wall : element.type === 'stair' ? COLORS.stair : COLORS.footing));
    // Physical slabs are opaque like real concrete. The previous 58% slab
    // opacity let the ground/grid show through and visually read as a recessed
    // or sunken panel. Only the explicit overlay representation is translucent.
    const opacity = settings.mode === 'overlay' ? (element.type === 'slab' ? 0.38 : 0.72) : (element.type === 'slab' ? 1 : 0.94);
    let mesh = null;

    if (element.type === 'column') {
      const bottom = source.storeys.find((s) => s.id === element.baseStoreyId);
      const top = source.storeys.find((s) => s.id === element.topStoreyId);
      if (!bottom || !top) return group;
      const height = top.elevation - bottom.elevation;
      const columnGeometry = createVerticalSectionGeometry(element, height);
      if (!columnGeometry) return group;
      mesh = addMesh(group, columnGeometry, material(baseColor, opacity), element.id, element.name);
      // ExtrudeGeometry is translated from local Y=0 to Y=height by the
      // section transform, so anchor its origin at the column base (not mid-height).
      mesh.position.set(element.x, bottom.elevation, element.y);
      mesh.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
    } else if (element.type === 'beam') {
      if (!element.start || !element.end) return group;
      const a = v3(element.start), b = v3(element.end);
      const length = a.distanceTo(b);
      if (!(length > 0)) return group;
      const beamGeometry = createBeamGeometry(element, length);
      if (!beamGeometry) return group;
      mesh = addMesh(group, beamGeometry, material(baseColor, opacity), element.id, element.name);
      orientAlongPlan(mesh, element.start, element.end);
      // Building storey elevations and slab corner Z values represent the
      // finished floor / TOP of beam datum. Centre the section one half-depth
      // below that datum so the beam top is flush with the slab top, not proud
      // above it (which made every slab bay look sunken).
      const sectionUp = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion).normalize();
      mesh.position.addScaledVector(sectionUp, -Math.max(1, Number(element.depth) || 450) / 2);
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
    } else if (element.type === 'slab') {
      const corners = element.corners || [];
      if (corners.length < 3) return group;
      // Storey/slab corner Z is the finished top-of-floor datum. The solid
      // occupies [top - thickness, top], so the top surface stays flush with
      // the beam top datum and cannot read visually as a dropped/sunken panel.
      const slabRange = App.BuildingPlacement && App.BuildingPlacement.slabVerticalRange
        ? App.BuildingPlacement.slabVerticalRange(element)
        : { bottom: corners.reduce((sum, p) => sum + Number(p.z), 0) / corners.length - Number(element.thickness), top: corners.reduce((sum, p) => sum + Number(p.z), 0) / corners.length };
      if (!slabRange) return group;
      const elevation = slabRange.top;
      const shape = new THREE.Shape();
      shape.moveTo(Number(corners[0].x), -Number(corners[0].y));
      corners.slice(1).forEach((corner) => shape.lineTo(Number(corner.x), -Number(corner.y)));
      shape.closePath();
      // Physical slab openings are cut from the same extrusion as the panel,
      // not painted over it. Reverse each ring so its winding opposes the
      // outer contour after the plan-Y to world-Z transform.
      (element.openings || []).forEach((opening) => {
        const ring = opening && (opening.corners || opening.points);
        if (!Array.isArray(ring) || ring.length < 3) return;
        const path = new THREE.Path();
        const reversed = ring.slice().reverse();
        path.moveTo(Number(reversed[0].x), -Number(reversed[0].y));
        reversed.slice(1).forEach((point) => path.lineTo(Number(point.x), -Number(point.y)));
        path.closePath();
        shape.holes.push(path);
      });
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: Number(element.thickness), bevelEnabled: false, steps: 1, curveSegments: 1 });
      const slabMaterial = material(baseColor, opacity);
      // Extruded panel faces are rendered double-sided so the top face remains
      // visible with either picked corner winding and across all camera angles.
      slabMaterial.side = THREE.DoubleSide;
      mesh = addMesh(group, geometry, slabMaterial, element.id, element.name);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, slabRange.bottom, 0);
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
      const params = element.sectionParameters || {};
      if (element.profileType === 'flat-slab' && Number(params.dropPanelThickness) > Number(element.thickness)) {
        const dropDepth = Number(params.dropPanelThickness) - Number(element.thickness);
        const ratio = Number(params.dropPanelRatio) || 0.35;
        if (!(ratio > 0 && ratio < 1)) return group;
        const centre = corners.reduce((sum, point) => ({ x: sum.x + Number(point.x) / corners.length, y: sum.y + Number(point.y) / corners.length, z: elevation }), { x: 0, y: 0, z: elevation });
        const dropCorners = corners.map((point) => ({ x: centre.x + (Number(point.x) - centre.x) * ratio, y: centre.y + (Number(point.y) - centre.y) * ratio }));
        const drop = addMesh(group, createPlanPrismGeometry(dropCorners, dropDepth), material(baseColor, opacity), element.id, `${element.name} drop panel`);
        drop.position.set(0, elevation - Number(element.thickness) - dropDepth, 0);
        addEdges(group, drop, isSelected ? COLORS.selected : 0x34495b);
      } else if (element.profileType === 'one-way-ribbed' || element.profileType === 'waffle') {
        addSlabRibs(group, corners, elevation, element, isSelected, baseColor, opacity, element.profileType === 'waffle');
      }
    } else if (element.type === 'wall') {
      const bottom = source.storeys.find((s) => s.id === element.baseStoreyId);
      const top = source.storeys.find((s) => s.id === element.topStoreyId);
      if (!bottom || !top || !element.start || !element.end) return group;
      const height = Number(top.elevation) - Number(bottom.elevation);
      const footprint = App.BuildingPlacement && App.BuildingPlacement.wallElementFootprint
        ? App.BuildingPlacement.wallElementFootprint(element)
        : App.BuildingPlacement.wallFootprint(element.start, element.end, Number(element.thickness) || 200);
      if (!Array.isArray(footprint) || footprint.length < 3 || !(height > 0)) return group;

      // Build the wall from its canonical plan polygon. This avoids an extra
      // orientation/half-thickness offset in Three.js; the same footprint is
      // used by 2D plan drawing and placement/clash validation. Core walls are
      // concave U-shaped polygons, while ordinary shear/retaining walls are
      // four-sided polygons.
      const wallGeometry = createPlanPrismGeometry(footprint, height);
      mesh = addMesh(group, wallGeometry, material(baseColor, opacity), element.id, element.name);
      mesh.position.set(0, Number(bottom.elevation), 0);
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);

      if (element.profileType === 'retaining') {
        const baseThickness = Number(element.sectionParameters && element.sectionParameters.baseThickness) || 450;
        const baseWidth = Number(element.sectionParameters && element.sectionParameters.baseWidth) || 1800;
        const a = { ...element.start, z: Number(bottom.elevation) - baseThickness / 2 };
        const b = { ...element.end, z: Number(bottom.elevation) - baseThickness / 2 };
        const base = addMesh(group, new THREE.BoxGeometry(
          Math.hypot(Number(element.end.x) - Number(element.start.x), Number(element.end.y) - Number(element.start.y)),
          baseThickness,
          baseWidth
        ), material(baseColor, opacity), element.id, `${element.name} retaining-wall base`);
        orientAlongPlan(base, a, b);
        addEdges(group, base, isSelected ? COLORS.selected : 0x34495b);
      }
    } else if (element.type === 'stair') {
      const resolved = resolveStairElement(element, source);
      if (!resolved) return group;
      const rotation = (Number(element.rotation) || 0) * Math.PI / 180;
      const cos = Math.cos(rotation), sin = Math.sin(rotation);
      const doubleSided = material(baseColor, opacity);
      doubleSided.side = THREE.DoubleSide;
      resolved.geo.flights.forEach((flight) => {
        const section = App.StairGeometry.flightBodyProfile(resolved.geo, flight);
        if (!section || section.poly.length < 3) return;
        const shape = shapeFromPoints(section.poly.map((point) => [point.s, point.z]));
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: flight.W, bevelEnabled: false, steps: 1, curveSegments: 1 });
        const originY = resolved.geo.my * Number(flight.origin.y || 0);
        const origin = rotatePlanVector(Number(flight.origin.x || 0), originY, rotation);
        const dirPlan = rotatePlanVector(Number(flight.dir.x || 0), resolved.geo.my * Number(flight.dir.y || 0), rotation);
        const latPlan = rotatePlanVector(Number(flight.lat.x || 0), resolved.geo.my * Number(flight.lat.y || 0), rotation);
        const dir = new THREE.Vector3(dirPlan.x, 0, dirPlan.y).normalize();
        const up = new THREE.Vector3(0, 1, 0);
        const lat = new THREE.Vector3(latPlan.x, 0, latPlan.y).normalize();
        const basis = new THREE.Matrix4().makeBasis(dir, up, lat);
        geometry.applyMatrix4(basis);
        mesh = addMesh(group, geometry, doubleSided.clone(), element.id, `${element.name} ${flight.label}`);
        mesh.position.set(Number(element.x) + origin.x, Number(resolved.base.elevation) + Number(flight.baseZ), Number(element.y) + origin.y);
        addEdges(group, mesh, isSelected ? COLORS.selected : 0x796f64);
      });
      // Landing slabs are separate solids, retaining their true elevation and thickness.
      App.StairGeometry.landingPolygons(resolved.stair, resolved.geo).forEach((landing) => {
        if (!Array.isArray(landing.poly) || landing.poly.length < 3) return;
        const geometry = createPlanPrismGeometry(landing.poly, Number(resolved.geo.Dl) || 150);
        const landingMesh = addMesh(group, geometry, doubleSided.clone(), element.id, `${element.name} ${landing.kind} landing`);
        landingMesh.position.set(Number(element.x), Number(resolved.base.elevation) + Number(landing.z) - (Number(resolved.geo.Dl) || 150), Number(element.y));
        landingMesh.rotation.y = -rotation;
        addEdges(group, landingMesh, isSelected ? COLORS.selected : 0x796f64);
      });
    } else if (element.type === 'footing') {
      const level = source.storeys.find((s) => s.id === element.storeyId);
      if (!level) return group;
      const profile = element.profileType || 'isolated-rectangular';
      const params = element.sectionParameters || {};
      if (profile === 'isolated-square' && Math.abs(Number(element.widthX) - Number(element.widthY)) > 0.1) return group;
      if (profile === 'isolated-sloped') {
        const topX = Number(params.topWidthX || element.topWidthX || 600);
        const topY = Number(params.topWidthY || element.topWidthY || 600);
        if (!(topX > 0 && topY > 0 && topX <= element.widthX && topY <= element.widthY)) return group;
        mesh = addMesh(group, createRectangularFrustumGeometry(element.widthX, element.widthY, topX, topY, element.thickness), material(baseColor, opacity), element.id, element.name);
        mesh.position.set(element.x, level.elevation - element.thickness/2, element.y);
        mesh.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
        addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
      } else if (profile === 'isolated-stepped') {
        const stepH = Number(params.stepThickness || element.stepThickness) || 250;
        const stepX = Number(params.stepWidthX || element.stepWidthX) || element.widthX * 0.7;
        const stepY = Number(params.stepWidthY || element.stepWidthY) || element.widthY * 0.7;
        if (!(stepH > 0 && stepH < element.thickness && stepX > 0 && stepX <= element.widthX && stepY > 0 && stepY <= element.widthY)) return group;
        const baseH = element.thickness - stepH;
        const lower = addMesh(group, new THREE.BoxGeometry(element.widthX, baseH, element.widthY), material(baseColor, opacity), element.id, element.name);
        lower.position.set(element.x, level.elevation - element.thickness + baseH/2, element.y);
        lower.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
        addEdges(group, lower, isSelected ? COLORS.selected : 0x34495b);
        const upperWidthX = stepX;
        const upperWidthY = stepY;
        const upper = addMesh(group, new THREE.BoxGeometry(upperWidthX, stepH, upperWidthY), material(baseColor, opacity), element.id, element.name);
        upper.position.set(element.x, level.elevation - stepH/2, element.y);
        upper.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
        addEdges(group, upper, isSelected ? COLORS.selected : 0x34495b);
      } else if (profile === 'combined-trapezoidal') {
        const endWidth = Number(params.endWidthX || element.endWidthX) || element.widthX*0.6;
        if (!(endWidth > 0 && endWidth <= element.widthX)) return group;
        addFootingPlanPrism(group, element, level, isSelected, baseColor, opacity, [[-element.widthX/2,-element.widthY/2],[element.widthX/2,-element.widthY/2],[endWidth/2,element.widthY/2],[-endWidth/2,element.widthY/2]]);
      } else {
        mesh = addMesh(group, new THREE.BoxGeometry(element.widthX, element.thickness, element.widthY), material(baseColor, opacity), element.id, element.name);
        mesh.position.set(element.x, level.elevation - element.thickness / 2, element.y);
        mesh.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
        addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
      }
      if (profile === 'pile-cap' && Number(params.pileCount || element.pileCount) >= 2) {
        const count = Math.floor(Number(params.pileCount || element.pileCount));
        const dia = Number(params.pileDiameter || element.pileDiameter) || 450;
        if (!(Number.isInteger(count) && count >= 2 && count <= 9 && dia > 0)) return group;
        const pileH = Math.max(800, element.thickness * 1.5);
        const pileLayouts = {
          2: [[-0.25,0],[0.25,0]],
          3: [[-0.25,-0.2],[0.25,-0.2],[0,0.25]],
          4: [[-0.25,-0.25],[0.25,-0.25],[0.25,0.25],[-0.25,0.25]],
          5: [[-0.25,-0.25],[0.25,-0.25],[0.25,0.25],[-0.25,0.25],[0,0]],
          6: [[-0.25,-0.25],[0,-0.25],[0.25,-0.25],[-0.25,0.25],[0,0.25],[0.25,0.25]],
          7: [[-0.25,-0.25],[0,-0.25],[0.25,-0.25],[-0.25,0.15],[0,0.15],[0.25,0.15],[0,0.35]],
          8: [[-0.25,-0.25],[-0.08,-0.25],[0.08,-0.25],[0.25,-0.25],[-0.25,0.25],[-0.08,0.25],[0.08,0.25],[0.25,0.25]],
          9: [[-0.25,-0.25],[0,-0.25],[0.25,-0.25],[-0.25,0],[0,0],[0.25,0],[-0.25,0.25],[0,0.25],[0.25,0.25]],
        };
        const positions = pileLayouts[count] || pileLayouts[4];
        const pileRotation = -(Number(element.rotation) || 0) * Math.PI / 180;
        const cos = Math.cos(pileRotation), sin = Math.sin(pileRotation);
        positions.forEach(([x,z]) => {
          const localX = x * element.widthX, localZ = z * element.widthY;
          const worldX = cos * localX + sin * localZ;
          const worldZ = -sin * localX + cos * localZ;
          const pile = addMesh(group, new THREE.CylinderGeometry(dia/2,dia/2,pileH,24), material(0x89959c, opacity), element.id, `${element.name} pile`);
          pile.position.set(element.x + worldX, level.elevation-element.thickness-pileH/2, element.y + worldZ);
        });
      }
    }
    return group;
  }

  function addAnalyticalLine(group, points, color, elementId, dashed) {
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const mat = dashed
      ? new THREE.LineDashedMaterial({ color, dashSize: 180, gapSize: 100, transparent: true, opacity: 0.95 })
      : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.96 });
    const line = new THREE.Line(geometry, mat);
    if (dashed) line.computeLineDistances();
    line.userData.elementId = elementId;
    group.add(line);
    return line;
  }

  function addAnalyticalShell(group, shell, nodes, selected) {
    const points = shell.nodeIds.map((id) => nodes.get(id)).filter(Boolean).map(v3);
    if (points.length < 3) return;
    const isSelected = shell.physicalElementId === selected;
    const color = isSelected ? COLORS.selected : (shell.type === 'wall' ? 0x5db5e7 : 0x37c9b9);
    const positions = [];
    for (let i = 1; i < points.length - 1; i++) {
      positions.push(points[0].x, points[0].y, points[0].z, points[i].x, points[i].y, points[i].z, points[i + 1].x, points[i + 1].y, points[i + 1].z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const fill = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    fill.userData.elementId = shell.physicalElementId;
    group.add(fill);
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    line.userData.elementId = shell.physicalElementId;
    group.add(line);
  }

  function elementVisibleAtWorkplane(element, source, storeyId) {
    if (App.BuildingModel && App.BuildingModel.elementOccupiesStorey) return App.BuildingModel.elementOccupiesStorey(element, source, storeyId);
    const level = (source.storeys || []).find((item) => item.id === storeyId);
    if (!level) return false;
    const z = Number(level.elevation) || 0;
    const byId = (id) => id === storeyId;
    const ref = (id) => (source.storeys || []).find((item) => item.id === id);
    if (element.type === 'column' || element.type === 'wall' || element.type === 'stair') {
      const base = ref(element.baseStoreyId), top = ref(element.topStoreyId);
      return !!(base && top && z >= Number(base.elevation) - 1 && z <= Number(top.elevation) + (element.type === 'stair' ? 1 : -1));
    }
    if (element.type === 'beam') return byId(element.levelStoreyId) || !!(element.start && Math.abs(Number(element.start.z) - z) <= 1);
    if (element.type === 'slab') return byId(element.storeyId) || (element.corners || []).some((point) => Math.abs(Number(point.z) - z) <= 1);
    if (element.type === 'footing') return byId(element.storeyId) || ((source.storeys || [])[0] || {}).id === storeyId;
    return true;
  }

  function adjacentStoreys(source, storeyId) {
    const levels = (source.storeys || []).slice().sort((a, b) => Number(a.elevation) - Number(b.elevation));
    const index = levels.findIndex((level) => level.id === storeyId);
    if (index < 0) return [];
    return [levels[index - 1], levels[index + 1]].filter(Boolean).map((level) => level.id);
  }

  function softenElementGroup(group) {
    group.traverse((object) => {
      const materials = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
      materials.forEach((sourceMaterial) => {
        const material = sourceMaterial.clone();
        if (material.color && material.color.setHex) material.color.setHex(0x9aa5b1);
        material.transparent = true;
        material.opacity = 0.20;
        material.depthWrite = false;
        object.material = Array.isArray(object.material)
          ? object.material.map((item) => item === sourceMaterial ? material : item)
          : material;
      });
      object.renderOrder = 2;
    });
  }

  function renderAnalytical(source, selected, visibleElementIds) {
    clearGroup(analyticalGroup);
    if (source.analytical.status !== 'current' || source.analytical.sourceRevision !== source.revision) return;
    const isVisible = (elementId) => !visibleElementIds || visibleElementIds.has(elementId);
    const nodes = new Map(source.analytical.nodes.map((node) => [node.id, node]));
    (source.analytical.members || []).forEach((member) => {
      if (!isVisible(member.physicalElementId)) return;
      const a = nodes.get(member.nodeIds[0]), b = nodes.get(member.nodeIds[1]);
      if (!a || !b) return;
      const color = member.physicalElementId === selected ? COLORS.selected : (member.type === 'column' ? COLORS.analytical : COLORS.analyticalBeam);
      addAnalyticalLine(analyticalGroup, [v3(a), v3(b)], color, member.physicalElementId, false);
    });
    (source.analytical.shells || []).forEach((shell) => { if (isVisible(shell.physicalElementId)) addAnalyticalShell(analyticalGroup, shell, nodes, selected); });
    (source.analytical.foundations || []).forEach((foundation) => {
      if (!isVisible(foundation.physicalElementId)) return;
      const points = foundation.nodeIds.map((id) => nodes.get(id)).filter(Boolean).map(v3);
      if (points.length >= 3) {
        const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: foundation.physicalElementId === selected ? COLORS.selected : 0xe2a85e }));
        line.userData.elementId = foundation.physicalElementId;
        analyticalGroup.add(line);
      }
    });
    (source.analytical.stairs || []).forEach((stair) => {
      if (!isVisible(stair.physicalElementId)) return;
      (stair.flights || []).forEach((flight) => {
        const points = (flight.footprint || []).map(v3);
        if (points.length < 2) return;
        const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineDashedMaterial({ color: stair.physicalElementId === selected ? COLORS.selected : 0xb28b55, dashSize: 180, gapSize: 100, transparent: true, opacity: 0.9 }));
        line.computeLineDistances();
        line.userData.elementId = stair.physicalElementId;
        analyticalGroup.add(line);
      });
      const supportPoints = (stair.supportNodes || []).map((id) => nodes.get(id)).filter(Boolean).map(v3);
      if (supportPoints.length === 2) addAnalyticalLine(analyticalGroup, supportPoints, stair.physicalElementId === selected ? COLORS.selected : 0xb28b55, stair.physicalElementId, true);
    });
    source.analytical.nodes.forEach((node) => {
      if (visibleElementIds && !(node.physicalElementIds || []).some((id) => visibleElementIds.has(id))) return;
      const selectedNode = selected && node.physicalElementIds.includes(selected);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(selectedNode ? 75 : 48, 10, 8), new THREE.MeshBasicMaterial({ color: selectedNode ? COLORS.selected : COLORS.node }));
      dot.position.copy(v3(node));
      dot.userData.elementId = node.physicalElementIds[0] || null;
      analyticalGroup.add(dot);
    });
  }

  function rebuildModel() {
    if (!model || !scene) return;
    clearGroup(physicalGroup);
    clearGroup(analyticalGroup);
    addConstructionGrid(model);
    const mode = settings.mode || model.viewMode || 'physical';
    const visualLoads = mode === 'visual-load' ? calculateVisualLoads(model) : null;
    const levelMode = ['all', 'context', 'active'].includes(settings.levelDisplayMode) ? settings.levelDisplayMode : 'all';
    const activeLevelId = settings.workplaneStoreyId || ((model.storeys || [])[0] || {}).id;
    const neighbourIds = levelMode === 'context' ? adjacentStoreys(model, activeLevelId) : [];
    const activeElementIds = new Set();
    const contextElementIds = new Set();
    (model.physicalElements || []).forEach((element) => {
      const active = levelMode === 'all' || elementVisibleAtWorkplane(element, model, activeLevelId);
      const adjacent = levelMode === 'context' && neighbourIds.some((id) => elementVisibleAtWorkplane(element, model, id));
      if (active) activeElementIds.add(element.id);
      if (adjacent && !active) contextElementIds.add(element.id);
      if (mode !== 'physical' && mode !== 'overlay' && mode !== 'visual-load') return;
      if (!active && !adjacent) return;
      const group = physicalElementMesh(element, model, selectedId, visualLoads);
      if (adjacent && !active) softenElementGroup(group);
      physicalGroup.add(group);
    });
    if (mode === 'analytical' || mode === 'overlay') {
      renderAnalytical(model, selectedId, levelMode === 'all' ? null : activeElementIds);
    }
    physicalGroup.visible = mode === 'physical' || mode === 'overlay' || mode === 'visual-load';
    analyticalGroup.visible = mode === 'analytical' || mode === 'overlay';
    renderConstructionGuides(model);
  }

  function snapPointFromPointer(point, event) {
    if (!model || !App.BuildingSnap) return { point, snapKind: '' };
    const buildUniversal = App.BuildingSnap.buildUniversalCandidates || App.BuildingSnap.buildCandidates;
    const candidates = buildUniversal(
      model,
      point,
      Number(settings.workplaneElevation) || 0,
      pendingPoints,
      {
        snapNodes: settings.snapNodes !== false,
        snapGrid: settings.snapGrid !== false,
        inferenceGuides: settings.inferenceGuides !== false,
      }
    );
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    camera.updateMatrixWorld();
    const best = App.BuildingSnap.resolveBest(pointer, candidates, (candidate) => {
      const projected = v3(candidate).project(camera);
      if (projected.z < -1 || projected.z > 1) return null;
      return {
        x: (projected.x + 1) * 0.5 * rect.width,
        y: (-projected.y + 1) * 0.5 * rect.height,
      };
    }, Number(settings.snapTolerancePx) || 15, settings.snapModes);
    if (!best) return { point, snapKind: '', guides: [] };
    return { point: best.point, snapKind: best.kind, guides: best.guide ? [best.guide] : [] };
  }

  // Resolve guide-tool object snaps in projected screen space. The guide tool
  // deliberately enables structural object snaps even if a placement command
  // has a different temporary snap state; nearby physical geometry wins over
  // grid fallback through BuildingSnap's shared priority rules.
  function resolveGuideSnapAtPointer(point, event, elevation) {
    if (!model || !App.BuildingSnap || !renderer || !camera || !event) return null;
    const guideElevation = Number.isFinite(Number(elevation)) ? Number(elevation) : Number(point.z) || 0;
    const candidates = typeof App.BuildingSnap.buildUniversalCandidates === 'function'
      ? App.BuildingSnap.buildUniversalCandidates(model, point, guideElevation, [], {
          snapNodes: true, snapGrid: settings.snapGrid !== false, inferenceGuides: false,
        })
      : (App.BuildingSnap.buildGuideCandidates || App.BuildingSnap.buildCandidates)(model, point, guideElevation, { snapGrid: settings.snapGrid !== false });
    if (!candidates.length) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    camera.updateMatrixWorld();
    return App.BuildingSnap.resolveBest(pointer, candidates, (candidate) => {
      const projected = v3(candidate).project(camera);
      if (projected.z < -1 || projected.z > 1) return null;
      return {
        x: (projected.x + 1) * 0.5 * rect.width,
        y: (-projected.y + 1) * 0.5 * rect.height,
      };
    }, Number(settings.snapTolerancePx) || 17, settings.snapModes);
  }

  function intersectionFromPointer(event, elevationOverride) {
    if (!renderer || !camera || !model) return null;
    const raycaster = makeRaycaster(event);
    if (!raycaster) return null;
    const elevation = Number.isFinite(Number(elevationOverride)) ? Number(elevationOverride) : (Number(settings.workplaneElevation) || 0);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation);
    const hit = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    const raw = asModelPoint(hit);
    raw.z = elevation;
    return { ...snapPointFromPointer(raw, event), raycaster };
  }

  function pickElement(raycaster) {
    if (!raycaster) return null;
    const objects = [];
    if (physicalGroup.visible) physicalGroup.traverse((obj) => { if ((obj.isMesh || obj.isLine || obj.isLineLoop || obj.isLineSegments) && obj.userData.elementId) objects.push(obj); });
    if (analyticalGroup.visible) analyticalGroup.traverse((obj) => { if ((obj.isMesh || obj.isLine || obj.isLineLoop) && obj.userData.elementId) objects.push(obj); });
    const hits = raycaster.intersectObjects(objects, false);
    if (!hits.length) return null;
    return hits[0].object.userData.elementId || null;
  }

  function elementIdForObject(object) {
    let current = object;
    while (current) {
      if (current.userData && current.userData.elementId) return current.userData.elementId;
      current = current.parent;
    }
    return null;
  }

  function pickElementHit(raycaster) {
    if (!raycaster) return null;
    const hits = raycaster.intersectObjects(visibleModelObjects(), true);
    for (const hit of hits) {
      const elementId = elementIdForObject(hit.object);
      if (elementId && hit.point) return { elementId, point: asModelPoint(hit.point), object: hit.object, face: hit.face || null };
    }
    return null;
  }

  function addConstructionGuideLine(targetGroup, guide, options = {}) {
    if (!targetGroup || !guide || !guide.origin || !guide.direction) return;
    const dx = Number(guide.direction.x), dy = Number(guide.direction.y);
    const length = Math.hypot(dx, dy);
    if (length < 1e-9) return;
    const unitX = dx / length, unitY = dy / length;
    const bounds = model ? modelBounds(model) : null;
    const extent = Math.max(12000, bounds ? Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 1.8 : 12000);
    const elevation = Number(guide.elevation != null ? guide.elevation : guide.origin.z) || 0;
    const origin = { x: Number(guide.origin.x), y: Number(guide.origin.y), z: elevation };
    const a = v3({ x: origin.x - unitX * extent, y: origin.y - unitY * extent, z: elevation });
    const b = v3({ x: origin.x + unitX * extent, y: origin.y + unitY * extent, z: elevation });
    const worldPerPixel = worldUnitsPerPixelAt(origin);
    const lift = Math.max(8, worldPerPixel * (options.preview ? 2.4 : 1.5));
    a.y += lift; b.y += lift;
    const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
    const color = options.color || (options.selected ? '#45c4ef' : (Number(guide.offsetMm) < 0 ? '#c47bd8' : '#d29a36'));
    const lineMaterial = new THREE.LineDashedMaterial({
      color, dashSize: Math.max(65, worldPerPixel * 8), gapSize: Math.max(36, worldPerPixel * 4.5),
      transparent: true, opacity: options.preview ? 1 : 0.88, depthTest: false, depthWrite: false,
    });
    const line = new THREE.Line(geometry, lineMaterial);
    line.userData.guideId = guide.id || null;
    line.userData.isConstructionGuide = true;
    line.computeLineDistances(); line.renderOrder = options.preview ? 101 : (options.selected ? 88 : 72); line.frustumCulled = false;
    targetGroup.add(line);
    const signed = Number(guide.offsetMm) || 0;
    const offsetText = `${signed >= 0 ? '+' : ''}${Math.round(signed).toLocaleString('en-IN')} mm`;
    const labelText = options.preview ? `GUIDE PREVIEW  ${offsetText}` : `${guide.name || 'GUIDE'}  ${offsetText}${guide.locked ? '  · LOCKED' : ''}`;
    const labelPosition = v3({ x: origin.x + unitX * Math.min(extent * 0.65, 4500), y: origin.y + unitY * Math.min(extent * 0.65, 4500), z: elevation });
    labelPosition.y += lift + worldPerPixel * 17;
    const label = makeLabel(labelText, labelPosition, color, 21);
    if (label) { label.renderOrder = options.preview ? 102 : 73; targetGroup.add(label); }
    if (options.preview) {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(Math.max(18, worldPerPixel * 3), 12, 10), new THREE.MeshBasicMaterial({ color, depthTest: false }));
      marker.position.copy(v3(origin)); marker.position.y += lift; marker.renderOrder = 103; targetGroup.add(marker);
    }
  }

  function renderConstructionGuides(source) {
    if (!guideGroup) return;
    clearGroup(guideGroup);
    const elements = source && Array.isArray(source.physicalElements) ? source.physicalElements : [];
    (source && Array.isArray(source.constructionGuides) ? source.constructionGuides : []).forEach((guide) => {
      const sourceElement = elements.find((element) => element.id === guide.sourceElementId);
      const displayGuide = guide.anchorMode === 'element' && sourceElement && App.BuildingPlacement && App.BuildingPlacement.reanchorConstructionGuide
        ? App.BuildingPlacement.reanchorConstructionGuide(guide, sourceElement) : guide;
      addConstructionGuideLine(guideGroup, displayGuide, { selected: guide.id === settings.selectedGuideId });
    });
  }

  function pickConstructionGuide(raycaster) {
    if (!raycaster || !guideGroup) return null;
    const objects = [];
    guideGroup.traverse((object) => { if (object && object.isLine && object.userData && object.userData.guideId) objects.push(object); });
    if (!objects.length) return null;
    const previousThreshold = raycaster.params.Line && raycaster.params.Line.threshold;
    raycaster.params.Line = raycaster.params.Line || {};
    raycaster.params.Line.threshold = Math.max(Number(previousThreshold) || 0, 145);
    const hit = raycaster.intersectObjects(objects, false).find((item) => item.object && item.object.userData && item.object.userData.guideId);
    return hit ? hit.object.userData.guideId : null;
  }

  function guideSnapColor(kind) {
    const colors = {
      Endpoint: '#f4b942', Intersection: '#ff6b6b', Corner: '#f4b942',
      Midpoint: '#48c7d8', Center: '#a78bfa', Face: '#54c78a',
      'On edge': '#48c7d8', Perpendicular: '#28a6c8',
      'Grid intersection': '#e8a34b', 'Grid X': '#e34f4f', 'Grid Y': '#31a66b',
    };
    return colors[kind] || '#33a9d5';
  }

  function addGuideSnapFeedback(targetGroup, point, kind) {
    if (!targetGroup || !point) return;
    const worldPerPixel = worldUnitsPerPixelAt(point);
    const color = guideSnapColor(kind);
    const position = v3(point);
    const lift = Math.max(8, worldPerPixel * 2.2);
    position.y += lift;
    const radius = Math.max(28, worldPerPixel * 8);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.68, radius, 24),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.98 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(position);
    ring.renderOrder = 106;
    targetGroup.add(ring);
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(13, worldPerPixel * 2.3), 12, 10),
      new THREE.MeshBasicMaterial({ color, depthTest: false })
    );
    dot.position.copy(position); dot.renderOrder = 107; targetGroup.add(dot);
    const labelText = `${String(kind || 'OBJECT').toUpperCase()} SNAP`;
    const label = makeLabel(labelText, position.clone().add(new THREE.Vector3(0, worldPerPixel * 16, 0)), color, 20);
    if (label) { label.renderOrder = 108; targetGroup.add(label); }
  }

  function showGuidePickPreview(reference) {
    clearPreview();
    if (!reference || !reference.edgeStart || !reference.edgeEnd) return;
    const z = Number(reference.elevation) || 0;
    const a = v3({ x: reference.edgeStart.x, y: reference.edgeStart.y, z });
    const b = v3({ x: reference.edgeEnd.x, y: reference.edgeEnd.y, z });
    const worldPerPixel = worldUnitsPerPixelAt(reference.anchor);
    a.y += worldPerPixel * 2; b.y += worldPerPixel * 2;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineDashedMaterial({ color: 0x33a9d5, dashSize: Math.max(55, worldPerPixel * 7), gapSize: Math.max(32, worldPerPixel * 4), depthTest: false, transparent: true, opacity: 1 }));
    line.computeLineDistances(); line.renderOrder = 100; line.frustumCulled = false; previewGroup.add(line);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(Math.max(20, worldPerPixel * 3), 12, 10), new THREE.MeshBasicMaterial({ color: 0x33a9d5, depthTest: false }));
    marker.position.copy(v3(reference.anchor)); marker.position.y += worldPerPixel * 2.5; marker.renderOrder = 101; previewGroup.add(marker);
    const snapLabel = reference.snapKind ? ` · ${String(reference.snapKind).toUpperCase()} SNAP` : '';
    const label = makeLabel(`PICKED EDGE · ${reference.elementName || reference.elementType}${snapLabel}`, marker.position.clone().add(new THREE.Vector3(0, worldPerPixel * 15, 0)), '#168bb7', 21);
    if (label) { label.renderOrder = 102; previewGroup.add(label); }
    if (reference.snapPoint && reference.snapKind) addGuideSnapFeedback(previewGroup, reference.snapPoint, reference.snapKind);
  }

  function showGuidePlacementPreview(placement) {
    clearPreview();
    if (!placement) return;
    addConstructionGuideLine(previewGroup, placement, { preview: true, color: 0x2d9fc9 });
    if (placement.snapKind && placement.snapPoint) addGuideSnapFeedback(previewGroup, placement.snapPoint, placement.snapKind);
  }

  function clearPreview() { clearGroup(previewGroup); }

  function addPreviewBox(position, dimensions, rotation, color) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(dimensions.x, dimensions.y, dimensions.z), new THREE.MeshStandardMaterial({
      color: color || 0x40c4f2, transparent: true, opacity: 0.28, depthWrite: false,
    }));
    mesh.position.copy(position);
    if (rotation) mesh.quaternion.copy(rotation);
    previewGroup.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0x55d2ff, transparent: true, opacity: 0.95 }));
    edges.position.copy(mesh.position); edges.quaternion.copy(mesh.quaternion);
    previewGroup.add(edges);
  }

  function addPreviewPlanPrism(corners, elevation, thickness) {
    if (!Array.isArray(corners) || corners.length < 3) return;
    const shape = new THREE.Shape();
    shape.moveTo(Number(corners[0].x), -Number(corners[0].y));
    corners.slice(1).forEach((corner) => shape.lineTo(Number(corner.x), -Number(corner.y)));
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, steps: 1, curveSegments: 1 });
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x40c4f2, transparent: true, opacity: 0.24, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, elevation - thickness, 0);
    previewGroup.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: 0x55d2ff, transparent: true, opacity: 0.95 }));
    edges.rotation.copy(mesh.rotation);
    edges.position.copy(mesh.position);
    previewGroup.add(edges);
  }

  function addPreviewLine(start, end, width, depth, color) {
    const a = v3(start), b = v3(end);
    const length = a.distanceTo(b);
    if (length <= 1) return;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, depth, width), new THREE.MeshStandardMaterial({ color: color || 0x55c7f0, transparent: true, opacity: 0.28, depthWrite: false }));
    orientAlongPlan(mesh, start, end);
    previewGroup.add(mesh);
  }

  function worldUnitsPerPixelAt(modelPoint) {
    const rect = renderer && renderer.domElement ? renderer.domElement.getBoundingClientRect() : { height: 700 };
    if (!camera) return 12000 / Math.max(1, rect.height || 700);
    camera.updateMatrixWorld();
    const worldPoint = modelPoint && modelPoint.isVector3 ? modelPoint.clone() : v3(modelPoint || { x: 0, y: 0, z: 0 });
    const depth = -worldPoint.applyMatrix4(camera.matrixWorldInverse).z;
    const safeDepth = Number.isFinite(depth) && depth > 0 ? depth : camera.position.distanceTo(controls ? controls.target : new THREE.Vector3());
    return (2 * safeDepth * Math.tan(camera.fov * Math.PI / 360)) / Math.max(1, rect.height || 700);
  }


  function addProfilePreviewElement(type, data, previewStatus = 'valid') {
    const selectedType = settings.previewProfileType || (App.StructuralTypes && App.StructuralTypes.defaultKeys[type]);
    const profileParameters = settings.previewProfileParameters && typeof settings.previewProfileParameters === 'object'
      ? settings.previewProfileParameters : {};
    const geometryDefaults = {
      column: { width: 300, depth: 450, rotation: 0 },
      beam: { width: 230, depth: 450 },
      slab: { thickness: 150 },
      wall: { thickness: 200 },
      footing: { widthX: 1800, widthY: 1800, thickness: 500, rotation: 0 },
    };
    const element = Object.assign({ id: '__profile_preview__', type, name: '__profile_preview__', materialId: 'mat-m30', designLinks: {} }, geometryDefaults[type] || {}, data || {});
    element.sectionParameters = Object.assign({}, profileParameters, data && data.sectionParameters || {});
    // Placement preview dimensions come from the live pointer geometry. Mirror
    // those into the shared profile snapshot before applying the profile so
    // the preview has the same envelope as the committed element.
    if (type === 'footing') {
      if (data && Number.isFinite(Number(data.widthX))) element.sectionParameters.widthX = Number(data.widthX);
      if (data && Number.isFinite(Number(data.widthY))) element.sectionParameters.widthY = Number(data.widthY);
      if (data && Number.isFinite(Number(data.thickness))) element.sectionParameters.thickness = Number(data.thickness);
    } else if (type === 'column') {
      if (data && Number.isFinite(Number(data.width))) element.sectionParameters.length = Number(data.width);
      if (data && Number.isFinite(Number(data.depth))) element.sectionParameters.width = Number(data.depth);
    } else if (type === 'beam') {
      if (data && Number.isFinite(Number(data.width))) element.sectionParameters.flangeWidth = Number(data.width);
      if (data && Number.isFinite(Number(data.depth))) element.sectionParameters.depth = Number(data.depth);
    } else if ((type === 'slab' || type === 'wall') && data && Number.isFinite(Number(data.thickness))) {
      element.sectionParameters.thickness = Number(data.thickness);
    }
    if (App.StructuralTypes && selectedType) {
      const definition = App.StructuralTypes.getFor(type, selectedType);
      if (definition) App.StructuralTypes.applyToElement(element, type, definition.id, true);
      else return null;
    }
    const preview = physicalElementMesh(element, model, null);
    preview.userData.preview = true;
    preview.traverse((child) => {
      child.userData.elementId = null;
      if (child.isMesh) {
        child.material = new THREE.MeshStandardMaterial({ color: previewStatus === 'invalid' ? 0xef5555 : 0x40c4f2, roughness: 0.72, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
      } else if (child.isLineSegments || child.isLine || child.isLineLoop) {
        child.material = new THREE.LineBasicMaterial({ color: previewStatus === 'invalid' ? 0xef5555 : 0x55d2ff, transparent: true, opacity: 0.98 });
      }
    });
    previewGroup.add(preview);
    return preview;
  }

  function addMovePreview(point, points, snapKind) {
    const base = points && points[0];
    const ids = Array.isArray(settings.moveElementIds) ? settings.moveElementIds : [];
    if (!base || !ids.length || !App.BuildingModel || !App.BuildingModel.translateElementGeometry) return;
    const delta = { x: Number(point.x) - Number(base.x), y: Number(point.y) - Number(base.y) };
    if (Math.hypot(delta.x, delta.y) < 1) return;
    const idSet = new Set(ids);
    (model.physicalElements || []).filter((element) => idSet.has(element.id)).forEach((element) => {
      const moved = App.BuildingModel.translateElementGeometry(element, delta);
      const ghost = physicalElementMesh(moved, model, null);
      ghost.userData.preview = true;
      ghost.traverse((child) => {
        child.userData.elementId = null;
        const prior = Array.isArray(child.material) ? child.material : (child.material ? [child.material] : []);
        prior.forEach((material) => material.dispose());
        if (child.isMesh) child.material = new THREE.MeshStandardMaterial({ color: 0x26a9dc, roughness: 0.7, transparent: true, opacity: 0.23, depthWrite: false, side: THREE.DoubleSide });
        else if (child.isLine || child.isLineLoop || child.isLineSegments) child.material = new THREE.LineBasicMaterial({ color: 0x1599d0, transparent: true, opacity: 0.95 });
      });
      ghost.renderOrder = 95;
      previewGroup.add(ghost);
    });
    addPreviewLine(base, point, 18, 12, 0x1599d0);
    if (snapKind) addSnapFeedback(point, snapKind);
  }

  function showPreview(point, pending, snapKind, guides) {
    clearPreview();
    if (!point || !model || settings.tool === 'select') return;
    const points = Array.isArray(pending) ? pending : (pending ? [pending] : []);
    const p = { x: Number(point.x), y: Number(point.y), z: Number(point.z) };
    if (settings.tool === 'move') { addMovePreview(p, points, snapKind); return; }
    const level = model.storeys.find((s) => s.id === settings.workplaneStoreyId) || model.storeys[0];
    if (!level) return;
    const next = model.storeys.filter((s) => Number(s.elevation) > Number(level.elevation)).sort((a, b) => Number(a.elevation) - Number(b.elevation))[0];
    const height = next ? Number(next.elevation) - Number(level.elevation) : 3000;
    const a = points[0];
    const type = settings.tool;

    if (type === 'column' && next) {
      addProfilePreviewElement('column', { x: p.x, y: p.y, baseStoreyId: level.id, topStoreyId: next.id, rotation: 0 });
    } else if (type === 'beam' && a) {
      if (Math.hypot(p.x - a.x, p.y - a.y) > 1) addProfilePreviewElement('beam', { start: { ...a, z: level.elevation }, end: { ...p, z: level.elevation }, levelStoreyId: level.id });
    } else if (type === 'wall' && a && next) {
      if (points.length >= 2) {
        const wallDefinition = App.StructuralTypes && App.StructuralTypes.getFor('wall', settings.previewProfileType || 'shear');
        const thickness = Number(settings.previewProfileParameters && settings.previewProfileParameters.thickness) || 200;
        try {
          const placement = App.BuildingPlacement.createWallFromThreePoints([points[0], points[1], p], thickness);
          const profileParameters = Object.assign({}, settings.previewProfileParameters || {}, { thickness });
          const check = App.BuildingPlacement.validateWallPlacement(model, Object.assign({}, placement, {
            profileType: settings.previewProfileType || 'shear', sectionParameters: profileParameters,
          }), level.id, next.id);
          addProfilePreviewElement('wall', Object.assign({}, placement, {
            baseStoreyId: level.id, topStoreyId: next.id,
            typeDefinitionId: wallDefinition && wallDefinition.id,
            profileType: settings.previewProfileType || 'shear', sectionParameters: profileParameters,
          }), check.valid ? 'valid' : 'invalid');
        } catch (_) { /* The third point is still being positioned on the reference face. */ }
      } else if (Math.hypot(p.x - a.x, p.y - a.y) > 1) {
        addPreviewLine(a, p, 12, 12, 0x55d2ff);
      }
    } else if (type === 'footing' && a) {
      let widthX = Math.abs(p.x - a.x), widthY = Math.abs(p.y - a.y);
      if (settings.previewProfileType === 'isolated-square') widthX = widthY = Math.min(widthX, widthY);
      if (widthX > 100 && widthY > 100) {
        addProfilePreviewElement('footing', { x: (a.x + p.x) / 2, y: (a.y + p.y) / 2, widthX, widthY, storeyId: level.id });
      }
    } else if (type === 'slab' && points.length >= 2) {
      const b = points[1];
      const area2 = Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
      if (area2 > 1) {
        const d = { x: a.x + p.x - b.x, y: a.y + p.y - b.y, z: level.elevation };
        addProfilePreviewElement('slab', { storeyId: level.id, corners: [a, b, p, d].map((corner) => ({ x: Number(corner.x), y: Number(corner.y), z: level.elevation })) });
      }
    } else if (type === 'slab' && points.length === 1) {
      addPreviewLine(a, p, 12, 12, 0x55d2ff);
    }

    const worldPerPixel = worldUnitsPerPixelAt(p);
    points.forEach((fixed) => {
      const fixedPerPixel = worldUnitsPerPixelAt(fixed);
      const radius = Math.max(8, fixedPerPixel * 2.5);
      const marker = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xf0a44b, depthTest: false }));
      marker.scale.setScalar(radius);
      marker.position.copy(v3(fixed)); marker.position.y += fixedPerPixel * 1.5;
      marker.renderOrder = 89;
      previewGroup.add(marker);
    });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial({ color: snapKind ? snapColor(snapKind) : 0x55d2ff, depthTest: false }));
    marker.scale.setScalar(Math.max(14, worldPerPixel * 3));
    marker.position.set(p.x, (Number(settings.workplaneElevation) || 0) + worldPerPixel * 1.5, p.y);
    marker.renderOrder = 90;
    previewGroup.add(marker);
    if (snapKind) addSnapFeedback(p, snapKind);
    addInferenceGuides(guides || [], p);
  }

  function snapColor(kind) {
    const colors = {
      Endpoint: 0xf29a38, Joint: 0xffd166, Intersection: 0xe3b341, Corner: 0xe98645, Midpoint: 0x35a876,
      Center: 0x9b78dc, Face: 0x2c9b88, Perpendicular: 0x32a9c7, 'On edge': 0x4b9fe1,
      'Axis alignment': 0x70a95a, 'Grid intersection': 0x387fa8,
      'Grid X': 0x51a6bb, 'Grid Y': 0x6a8fb8, Grid: 0x51a6bb,
    };
    return colors[kind] || 0x55d2ff;
  }

  function addSnapFeedback(point, kind) {
    const worldPerPixel = worldUnitsPerPixelAt(point);
    const markerRadius = Math.max(6, worldPerPixel * 7);
    const y = (Number(settings.workplaneElevation) || 0) + worldPerPixel * 2;
    const color = snapColor(kind);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(markerRadius * 0.72, markerRadius, 4),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(point.x, y, point.y);
    ring.renderOrder = 95;
    ring.frustumCulled = false;
    previewGroup.add(ring);
    const badge = makeLabel(kind.toUpperCase(), new THREE.Vector3(point.x, y + worldPerPixel * 15, point.y), '#ffffff', 23);
    if (badge) {
      badge.renderOrder = 96;
      previewGroup.add(badge);
    }
  }

  function addInferenceGuides(guides, point) {
    if (settings.inferenceGuides === false || !Array.isArray(guides) || !guides.length) return;
    const worldPerPixel = worldUnitsPerPixelAt(point);
    guides.slice(0, 2).forEach((guide) => {
      if (!guide || !guide.start || !guide.end) return;
      const start = v3(guide.start), end = v3(guide.end);
      const lift = Math.max(4, worldPerPixel * 1.2);
      start.y += lift;
      end.y += lift;
      if (start.distanceTo(end) < 1) return;
      const geometry = new THREE.BufferGeometry().setFromPoints([start, end]);
      const material = new THREE.LineDashedMaterial({
        color: guide.color || '#d6a33c',
        dashSize: Math.max(55, worldPerPixel * 8),
        gapSize: Math.max(32, worldPerPixel * 5),
        transparent: true,
        opacity: 0.98,
        depthTest: false,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      line.computeLineDistances();
      line.renderOrder = 97;
      line.frustumCulled = false;
      previewGroup.add(line);
      const labelPosition = start.clone().add(end).multiplyScalar(0.5);
      labelPosition.y += worldPerPixel * 14;
      const label = makeLabel(guide.label || 'INFERENCE', labelPosition, guide.color || '#ffffff', 19);
      if (label) { label.renderOrder = 98; previewGroup.add(label); }
    });
  }

  function makeRaycaster(event) {
    if (!renderer || !camera) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    raycaster.params.Line = raycaster.params.Line || {};
    raycaster.params.Line.threshold = 110;
    return raycaster;
  }

  function updatePointer(event, place) {
    if (settings.tool === 'guide') {
      const reference = settings.guideReference || null;
      if (!reference) {
        const hit = pickElementHit(makeRaycaster(event));
        const element = hit && (model.physicalElements || []).find((item) => item.id === hit.elementId);
        const snap = hit && resolveGuideSnapAtPointer(hit.point, event, hit.point.z);
        const candidate = hit && element && App.BuildingPlacement && App.BuildingPlacement.createGuideReference(element, hit.point, snap);
        guidePickHover = candidate || null;
        if (!candidate) { if (!place) clearPreview(); return; }
        if (place) {
          if (callbacks.onGuidePick) callbacks.onGuidePick(candidate);
        } else {
          showGuidePickPreview(candidate);
          if (callbacks.onGuideHover) callbacks.onGuideHover(candidate);
        }
        return;
      }
      const raycaster = makeRaycaster(event);
      if (!raycaster) return;
      const elevation = Number(reference.elevation) || 0;
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation);
      const hitPoint = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, hitPoint)) return;
      const cursor = asModelPoint(hitPoint);
      cursor.z = elevation;
      const snap = resolveGuideSnapAtPointer(cursor, event, elevation);
      const placement = App.BuildingPlacement && App.BuildingPlacement.placeGuideFromReference(reference, cursor, snap);
      if (!placement) return;
      if (place) {
        if (callbacks.onGuidePlace) callbacks.onGuidePlace(placement);
      } else {
        hoverPoint = cursor;
        showGuidePlacementPreview(placement);
        if (callbacks.onGuideHover) callbacks.onGuideHover(Object.assign({ phase: 'offset' }, placement));
      }
      return;
    }
    if (place && settings.tool === 'select') {
      const raycaster = makeRaycaster(event);
      const guideId = raycaster ? pickConstructionGuide(raycaster) : null;
      if (guideId && callbacks.onGuideSelect) { callbacks.onGuideSelect(guideId); return; }
      const id = raycaster ? pickElement(raycaster) : null;
      if (callbacks.onSelect) callbacks.onSelect(id);
      return;
    }
    const result = intersectionFromPointer(event);
    if (!result) return;
    hoverPoint = result.point;
    hoverSnap = result.snapKind || '';
    hoverGuides = result.guides || [];
    if (callbacks.onHover) callbacks.onHover(result.point, result.snapKind, hoverGuides);
    if (place) {
      if (callbacks.onPlace) callbacks.onPlace(result.point, result.snapKind);
    } else {
      showPreview(result.point, pendingPoints, result.snapKind, result.guides);
    }
  }

  function visibleModelObjects() {
    const objects = [];
    if (physicalGroup && physicalGroup.visible) physicalGroup.traverse((obj) => { if ((obj.isMesh || obj.isLine || obj.isLineLoop || obj.isLineSegments) && obj.userData.elementId) objects.push(obj); });
    if (analyticalGroup && analyticalGroup.visible) analyticalGroup.traverse((obj) => { if ((obj.isMesh || obj.isLine || obj.isLineLoop || obj.isLineSegments) && obj.userData.elementId) objects.push(obj); });
    return objects;
  }

  function focusPointFromEvent(event) {
    const raycaster = makeRaycaster(event);
    if (!raycaster) return null;
    const hits = raycaster.intersectObjects(visibleModelObjects(), true);
    if (hits.length) return hits[0].point.clone();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(Number(settings.workplaneElevation) || 0));
    const point = new THREE.Vector3();
    return raycaster.ray.intersectPlane(plane, point) ? point : null;
  }

  function onCursorWheel(event) {
    if (!camera || !controls || !renderer) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const focus = focusPointFromEvent(event) || controls.target.clone();
    const currentDistance = camera.position.distanceTo(controls.target);
    let factor = Math.exp(Number(event.deltaY || 0) * 0.0012);
    const minDistance = Number(controls.minDistance) || 800;
    const maxDistance = Number(controls.maxDistance) || 160000;
    const nextDistance = Math.max(minDistance, Math.min(maxDistance, currentDistance * factor));
    factor = currentDistance > 0 ? nextDistance / currentDistance : 1;
    const cameraOffset = camera.position.clone().sub(focus).multiplyScalar(factor);
    const targetOffset = controls.target.clone().sub(focus).multiplyScalar(factor);
    camera.position.copy(focus).add(cameraOffset);
    controls.target.copy(focus).add(targetOffset);
    controls.update();
    if (hoverPoint && settings.tool !== 'select' && settings.tool !== 'guide') showPreview(hoverPoint, pendingPoints, hoverSnap, hoverGuides);
  }

  function onDoubleClick(event) {
    if (!camera || !controls || settings.tool !== 'select') return;
    const focus = focusPointFromEvent(event);
    if (!focus) return;
    const offset = camera.position.clone().sub(controls.target);
    controls.target.copy(focus);
    camera.position.copy(focus).add(offset);
    controls.update();
    event.preventDefault();
  }

  function onPointerDown(event) {
    if (event.button !== 0 || event.isPrimary === false) return;
    pointerDown = { x: event.clientX, y: event.clientY, button: event.button, pointerId: event.pointerId, moved: false };
    if (renderer && renderer.domElement.setPointerCapture && event.pointerId != null) {
      try { renderer.domElement.setPointerCapture(event.pointerId); } catch (_) { /* Browser may already own capture. */ }
    }
  }

  function onPointerMove(event) {
    if (pointerDown && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 5) pointerDown.moved = true;
    if (settings.tool !== 'select') updatePointer(event, false);
  }

  function onPointerUp(event) {
    if (!pointerDown) return;
    const state = pointerDown;
    if (state.pointerId != null && event.pointerId != null && state.pointerId !== event.pointerId) return;
    pointerDown = null;
    if (state.button !== 0 || state.moved || Math.hypot(event.clientX - state.x, event.clientY - state.y) > 5) return;
    event.preventDefault();
    updatePointer(event, true);
  }

  function setupScene() {
    if (!THREE || !THREE.WebGLRenderer || !THREE.OrbitControls) {
      host.innerHTML = '<div class="building-3d-unavailable">Three.js or OrbitControls could not load. Check the connection and reload the project.</div>';
      return false;
    }
    scene = new THREE.Scene();
    // A SketchUp-like shaded drafting canvas: light neutral sky, solid ground,
    // crisp profiles and readable concrete faces rather than a dark wire-mesh look.
    scene.background = new THREE.Color(0xe3e9ed);
    camera = new THREE.PerspectiveCamera(43, 1, 10, 500000);
    camera.up.set(0, 1, 0);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.ACESFilmicToneMapping != null) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
    }
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
    else if ('outputEncoding' in renderer && THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);
    renderer.domElement.className = 'building-3d-canvas';
    renderer.domElement.addEventListener('contextmenu', (event) => event.preventDefault());
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', () => { pointerDown = null; });
    wheelHandler = onCursorWheel;
    doubleClickHandler = onDoubleClick;
    renderer.domElement.addEventListener('wheel', wheelHandler, { passive: false, capture: true });
    renderer.domElement.addEventListener('dblclick', doubleClickHandler);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.screenSpacePanning = true;
    // SketchUp-style navigation: left click is reserved for selection/point
    // input; middle-drag orbits, right-drag pans, and wheel zooms toward cursor.
    controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
    controls.enableZoom = false; // custom cursor-centred zoom handler below
    controls.minDistance = 120;
    controls.maxDistance = 320000;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(4000, 1500, 4000);

    scene.add(new THREE.HemisphereLight(0xe4f0ff, 0x202833, 1.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(10000, 14000, 8000); key.castShadow = true; scene.add(key);
    const fill = new THREE.DirectionalLight(0x9dbfe2, 0.42);
    fill.position.set(-8000, 5000, -7000); scene.add(fill);

    gridGroup = new THREE.Group(); scene.add(gridGroup);
    physicalGroup = new THREE.Group(); scene.add(physicalGroup);
    analyticalGroup = new THREE.Group(); scene.add(analyticalGroup);
    guideGroup = new THREE.Group(); scene.add(guideGroup);
    previewGroup = new THREE.Group(); scene.add(previewGroup);

    // The Building stage starts hidden while the app boots. Observe both the
    // canvas host and its flex parent so the renderer is resized when the
    // user first opens Building Modeler (and when side panels are resized).
    observedContainer = host.parentElement || host;
    if (global.ResizeObserver) {
      resizeObserver = new global.ResizeObserver(() => resize());
      resizeObserver.observe(host);
      if (observedContainer !== host) resizeObserver.observe(observedContainer);
    }
    global.addEventListener('resize', resize);
    animate();
    return true;
  }

  function resize() {
    if (!renderer || !host || !camera) return false;
    const rect = host.getBoundingClientRect ? host.getBoundingClientRect() : null;
    const width = Math.floor(Math.max(0, rect ? rect.width : host.clientWidth));
    const height = Math.floor(Math.max(0, rect ? rect.height : host.clientHeight));
    // Do not lock Three.js to a 1x1 drawing buffer while this workspace is
    // hidden. Wait until it has a real layout size.
    if (width < 2 || height < 2) return false;
    const changed = width !== lastViewportSize.width || height !== lastViewportSize.height;
    if (!changed) return true;
    lastViewportSize = { width, height };
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    // Important: setupScene may have run while the workspace was hidden and
    // set the canvas inline CSS size to 1x1. updateStyle=true is required to
    // replace those inline dimensions when the viewport becomes visible.
    renderer.setSize(width, height, true);
    if (needsVisibleFit && model) {
      needsVisibleFit = false;
      camera.userData.hasFit = false;
      fit();
    }
    return true;
  }

  function animate() {
    if (!renderer) return;
    controls.update();
    updateScreenSizedLabels();
    renderer.render(scene, camera);
    frameHandle = global.requestAnimationFrame(animate);
  }

  function fit() {
    if (!model || !camera || !controls) return;
    const bounds = modelBounds(model);
    const activeElevation = Number(settings.workplaneElevation) || 0;
    const verticalSpan = Math.max(1000, bounds.maxZ - bounds.minZ);
    const targetElevation = Math.max(activeElevation, Math.min(bounds.centerZ, activeElevation + verticalSpan * 0.28));
    const target = new THREE.Vector3(bounds.centerX, targetElevation, bounds.centerY);
    let span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, verticalSpan, 3000);
    const distance = span * 1.62;
    camera.up.set(0, 1, 0);
    camera.position.copy(target).add(new THREE.Vector3(distance * 0.92, distance * 0.74, distance * 0.92));
    controls.target.copy(target);
    controls.update();
  }

  function setCameraPreset(preset) {
    if (!camera || !controls) return;
    const target = controls.target.clone();
    const distance = Math.max(controls.getDistance(), 5000);
    camera.up.set(0, 1, 0);
    let offset;
    if (preset === 'top') { offset = new THREE.Vector3(0, distance, 0.001); camera.up.set(0, 0, -1); }
    else if (preset === 'front') offset = new THREE.Vector3(0, distance * 0.08, distance);
    else if (preset === 'side') offset = new THREE.Vector3(distance, distance * 0.08, 0);
    else if (preset === 'back') offset = new THREE.Vector3(0, distance * 0.08, -distance);
    else offset = new THREE.Vector3(distance * 0.92, distance * 0.74, distance * 0.92);
    camera.position.copy(target).add(offset);
    controls.target.copy(target);
    controls.update();
  }

  function init(hostId, handlers) {
    host = document.getElementById(hostId);
    callbacks = handlers || {};
    if (!host) return false;
    if (!initialized) {
      try {
        initialized = setupScene();
      } catch (error) {
        console.error('Building Modeler 3D viewport could not initialize:', error);
        host.innerHTML = '<div class="building-3d-unavailable">The 3D viewport could not start. Enable WebGL and check that Three.js and OrbitControls loaded correctly.</div>';
        initialized = false;
      }
    }
    if (initialized) resize();
    return initialized;
  }

  function render(source, opts) {
    model = source;
    opts = opts || {};
    settings = Object.assign(settings, opts);
    selectedId = opts.selectedElementId || source.selectedElementId || null;
    if (!initialized) return;
    rebuildModel();
    // A first render may happen while the workspace is display:none. Defer
    // camera fitting until activate()/ResizeObserver sees a real viewport.
    if (resize() && !camera.userData.hasFit && lastViewportSize.width > 1) {
      fit();
      camera.userData.hasFit = true;
      needsVisibleFit = false;
    } else if (!lastViewportSize.width) {
      needsVisibleFit = true;
    }
    showPreview(hoverPoint, pendingPoints, hoverSnap, hoverGuides);
  }

  function activate() {
    if (!initialized) return false;
    const visible = resize();
    if (visible && model && (!camera.userData.hasFit || needsVisibleFit)) {
      fit();
      camera.userData.hasFit = true;
      needsVisibleFit = false;
    }
    // A second layout pass catches the flex/grid recalculation after the
    // module class is toggled by the navigation rail.
    global.requestAnimationFrame(() => {
      if (!initialized) return;
      const nowVisible = resize();
      if (nowVisible && model && (!camera.userData.hasFit || needsVisibleFit)) {
        fit();
        camera.userData.hasFit = true;
        needsVisibleFit = false;
      }
    });
    return visible;
  }

  function configure(opts) {
    settings = Object.assign(settings, opts || {});
    if (settings.tool === 'select') pendingPoints = [];
    if (settings.tool !== 'guide') guidePickHover = null;
    if (model && initialized) { rebuildModel(); if (settings.tool !== 'guide') showPreview(hoverPoint, pendingPoints, hoverSnap, hoverGuides); else clearPreview(); }
    if (renderer && renderer.domElement) renderer.domElement.classList.toggle('is-placing', settings.tool !== 'select');
  }

  function setPending(points) {
    pendingPoints = Array.isArray(points) ? points.map((point) => ({ ...point })) : (points ? [{ ...points }] : []);
    showPreview(hoverPoint, pendingPoints, hoverSnap, hoverGuides);
  }
  function clearPending() { pendingPoints = []; hoverGuides = []; clearPreview(); }

  function destroy() {
    if (frameHandle) global.cancelAnimationFrame(frameHandle);
    if (resizeObserver) resizeObserver.disconnect();
    global.removeEventListener('resize', resize);
    if (controls) controls.dispose();
    if (renderer && renderer.domElement) {
      if (wheelHandler) renderer.domElement.removeEventListener('wheel', wheelHandler, true);
      if (doubleClickHandler) renderer.domElement.removeEventListener('dblclick', doubleClickHandler);
    }
    if (renderer) { renderer.dispose(); if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement); }
    initialized = false;
    lastViewportSize = { width: 0, height: 0 };
    needsVisibleFit = true;
  }

  global.App = global.App || {};
  global.App.BuildingViewport = { init, render, configure, fit, resize, activate, setCameraPreset, setPending, clearPending, destroy, getGridLayout: getConstructionGridLayout, getVisualLoadSummary: () => Object.assign({}, visualLoadSummary) };
})(window);
