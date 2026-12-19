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
  let gridGroup = null, physicalGroup = null, analyticalGroup = null, previewGroup = null;
  let resizeObserver = null, frameHandle = null, model = null;
  let callbacks = {};
  let settings = { tool: 'select', workplaneElevation: 0, snapGrid: true, snapNodes: true };
  let selectedId = null;
  let pointerDown = null;
  let hoverPoint = null;
  let pendingPoints = [];
  let initialized = false;

  const COLORS = {
    concrete: 0x9aa8b5,
    beam: 0x8198aa,
    slab: 0x71889b,
    wall: 0x8c9aa7,
    footing: 0x73889a,
    selected: 0x39b5f2,
    analytical: 0x2ed0bf,
    analyticalBeam: 0x55b9ef,
    grid: 0x526273,
    node: 0x43d5c3,
  };

  const v3 = (p) => new THREE.Vector3(Number(p.x) || 0, Number(p.z) || 0, Number(p.y) || 0);
  const asModelPoint = (v) => ({ x: v.x, y: v.z, z: v.y });
  const disposeObject = (object) => {
    object.traverse((child) => {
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
      new THREE.LineBasicMaterial({ color: color || 0x354657, transparent: true, opacity: 0.72 })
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

  function makeLabel(text, position, color) {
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
    sprite.scale.set(430, 160, 1);
    sprite.renderOrder = 20;
    return sprite;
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
    if (!gridGroup) return;

    const layout = getConstructionGridLayout(source);
    const { minX, maxX, minY, maxY } = layout;
    const elevation = Number(settings.workplaneElevation) || 0;
    const lineY = elevation + 3;
    const planeWidth = maxX - minX;
    const planeDepth = maxY - minY;
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    // A subtle work-plane makes the active construction level legible even
    // before any physical members have been placed.
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(planeWidth, planeDepth),
      new THREE.MeshBasicMaterial({
        color: 0x1b2a38,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(centerX, elevation - 8, centerY);
    plane.renderOrder = -2;
    gridGroup.add(plane);

    const addLine = (a, b, color, opacity, renderOrder) => {
      const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      }));
      line.renderOrder = renderOrder || 0;
      gridGroup.add(line);
      return line;
    };

    // Always draw a regular drafting grid. This is independent of structural
    // grid definitions, so a blank/new model still has a visible work plane.
    const minorMaterialColor = 0x60788e;
    layout.minorX.forEach((x) => {
      addLine(new THREE.Vector3(x, lineY, minY), new THREE.Vector3(x, lineY, maxY), minorMaterialColor, 0.56, -1);
    });
    layout.minorY.forEach((y) => {
      addLine(new THREE.Vector3(minX, lineY, y), new THREE.Vector3(maxX, lineY, y), minorMaterialColor, 0.56, -1);
    });

    // Structural axes are solid and brighter than the background drafting
    // grid, so grid references remain visible in perspective and at a glance.
    const axisMaterial = 0x9aafc1;
    layout.structuralX.forEach((grid) => {
      const x = Number(grid.position);
      addLine(new THREE.Vector3(x, lineY + 1, minY), new THREE.Vector3(x, lineY + 1, maxY), axisMaterial, 0.88, 1);
      const label = makeLabel(grid.label, new THREE.Vector3(x, lineY + 55, minY - 420), '#e1edf7');
      if (label) gridGroup.add(label);
    });
    layout.structuralY.forEach((grid) => {
      const y = Number(grid.position);
      addLine(new THREE.Vector3(minX, lineY + 1, y), new THREE.Vector3(maxX, lineY + 1, y), axisMaterial, 0.88, 1);
      const label = makeLabel(grid.label, new THREE.Vector3(minX - 420, lineY + 55, y), '#e1edf7');
      if (label) gridGroup.add(label);
    });

    // Distinct global axes and a clearly visible origin marker.
    addLine(new THREE.Vector3(minX, lineY + 2, 0), new THREE.Vector3(maxX, lineY + 2, 0), 0xe07d68, 0.95, 2);
    addLine(new THREE.Vector3(0, lineY + 2, minY), new THREE.Vector3(0, lineY + 2, maxY), 0x67bd9c, 0.95, 2);
    const origin = new THREE.Mesh(
      new THREE.SphereGeometry(75, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffb45e, depthTest: false })
    );
    origin.position.set(0, lineY + 8, 0);
    origin.renderOrder = 5;
    gridGroup.add(origin);

    const level = (source.storeys || []).find((item) => Math.abs(Number(item.elevation) - elevation) < 0.001);
    const levelLabel = makeLabel(
      `${level ? level.shortName : 'WORK PLANE'}  ·  EL ${Math.round(elevation)} mm`,
      new THREE.Vector3(minX + 500, lineY + 90, minY - 950),
      '#9fc4df'
    );
    if (levelLabel) gridGroup.add(levelLabel);
  }

  function physicalElementMesh(element, source, selected) {
    const group = new THREE.Group();
    group.userData.elementId = element.id;
    const isSelected = selected === element.id;
    const baseColor = isSelected ? COLORS.selected : (element.type === 'column' ? COLORS.concrete : element.type === 'beam' ? COLORS.beam : element.type === 'slab' ? COLORS.slab : element.type === 'wall' ? COLORS.wall : COLORS.footing);
    const opacity = settings.mode === 'overlay' ? (element.type === 'slab' ? 0.45 : 0.72) : (element.type === 'slab' ? 0.58 : 0.94);
    let mesh = null;

    if (element.type === 'column') {
      const bottom = source.storeys.find((s) => s.id === element.baseStoreyId);
      const top = source.storeys.find((s) => s.id === element.topStoreyId);
      if (!bottom || !top) return group;
      const height = top.elevation - bottom.elevation;
      mesh = addMesh(group, new THREE.BoxGeometry(element.width, height, element.depth), material(baseColor, opacity), element.id, element.name);
      mesh.position.set(element.x, (bottom.elevation + top.elevation) / 2, element.y);
      mesh.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
    } else if (element.type === 'beam') {
      if (!element.start || !element.end) return group;
      const a = v3(element.start), b = v3(element.end);
      const length = a.distanceTo(b);
      if (!(length > 0)) return group;
      mesh = addMesh(group, new THREE.BoxGeometry(length, element.depth, element.width), material(baseColor, opacity), element.id, element.name);
      orientAlongPlan(mesh, element.start, element.end);
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
    } else if (element.type === 'slab') {
      const corners = element.corners || [];
      if (corners.length < 3) return group;
      const elevation = corners.reduce((sum, p) => sum + Number(p.z), 0) / corners.length;
      const shape = new THREE.Shape();
      shape.moveTo(Number(corners[0].x), -Number(corners[0].y));
      corners.slice(1).forEach((corner) => shape.lineTo(Number(corner.x), -Number(corner.y)));
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: Number(element.thickness), bevelEnabled: false, steps: 1, curveSegments: 1 });
      mesh = addMesh(group, geometry, material(baseColor, opacity), element.id, element.name);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, elevation - Number(element.thickness), 0);
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
    } else if (element.type === 'wall') {
      const bottom = source.storeys.find((s) => s.id === element.baseStoreyId);
      const top = source.storeys.find((s) => s.id === element.topStoreyId);
      if (!bottom || !top || !element.start || !element.end) return group;
      const a = v3({ ...element.start, z: bottom.elevation });
      const b = v3({ ...element.end, z: top.elevation });
      const horizontalA = v3({ ...element.start, z: (bottom.elevation + top.elevation) / 2 });
      const horizontalB = v3({ ...element.end, z: (bottom.elevation + top.elevation) / 2 });
      const length = Math.hypot(element.end.x - element.start.x, element.end.y - element.start.y);
      const height = top.elevation - bottom.elevation;
      mesh = addMesh(group, new THREE.BoxGeometry(length, height, element.thickness), material(baseColor, opacity), element.id, element.name);
      orientAlongPlan(mesh, horizontalA, horizontalB);
      mesh.position.y = (bottom.elevation + top.elevation) / 2;
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
    } else if (element.type === 'footing') {
      const level = source.storeys.find((s) => s.id === element.storeyId);
      if (!level) return group;
      mesh = addMesh(group, new THREE.BoxGeometry(element.widthX, element.thickness, element.widthY), material(baseColor, opacity), element.id, element.name);
      mesh.position.set(element.x, level.elevation - element.thickness / 2, element.y);
      mesh.rotation.y = -(Number(element.rotation) || 0) * Math.PI / 180;
      addEdges(group, mesh, isSelected ? COLORS.selected : 0x34495b);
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

  function renderAnalytical(source, selected) {
    clearGroup(analyticalGroup);
    if (source.analytical.status !== 'current' || source.analytical.sourceRevision !== source.revision) return;
    const nodes = new Map(source.analytical.nodes.map((node) => [node.id, node]));
    (source.analytical.members || []).forEach((member) => {
      const a = nodes.get(member.nodeIds[0]), b = nodes.get(member.nodeIds[1]);
      if (!a || !b) return;
      const color = member.physicalElementId === selected ? COLORS.selected : (member.type === 'column' ? COLORS.analytical : COLORS.analyticalBeam);
      addAnalyticalLine(analyticalGroup, [v3(a), v3(b)], color, member.physicalElementId, false);
    });
    (source.analytical.shells || []).forEach((shell) => addAnalyticalShell(analyticalGroup, shell, nodes, selected));
    (source.analytical.foundations || []).forEach((foundation) => {
      const points = foundation.nodeIds.map((id) => nodes.get(id)).filter(Boolean).map(v3);
      if (points.length >= 3) {
        const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: foundation.physicalElementId === selected ? COLORS.selected : 0xe2a85e }));
        line.userData.elementId = foundation.physicalElementId;
        analyticalGroup.add(line);
      }
    });
    source.analytical.nodes.forEach((node) => {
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
    if (mode === 'physical' || mode === 'overlay') {
      (model.physicalElements || []).forEach((element) => physicalGroup.add(physicalElementMesh(element, model, selectedId)));
    }
    if (mode === 'analytical' || mode === 'overlay') renderAnalytical(model, selectedId);
    physicalGroup.visible = mode === 'physical' || mode === 'overlay';
    analyticalGroup.visible = mode === 'analytical' || mode === 'overlay';
  }

  function candidateNodes(source) {
    const result = [];
    const add = (x, y, z, elementId) => {
      if ([x, y, z].every(Number.isFinite)) result.push({ x, y, z, elementId });
    };
    (source.physicalElements || []).forEach((el) => {
      if (el.type === 'column') {
        const base = source.storeys.find((s) => s.id === el.baseStoreyId);
        const top = source.storeys.find((s) => s.id === el.topStoreyId);
        if (base) add(el.x, el.y, base.elevation, el.id);
        if (top) add(el.x, el.y, top.elevation, el.id);
      } else if (el.type === 'beam' && el.start && el.end) {
        add(el.start.x, el.start.y, el.start.z, el.id); add(el.end.x, el.end.y, el.end.z, el.id);
      } else if (el.type === 'slab') {
        (el.corners || []).forEach((p) => add(p.x, p.y, p.z, el.id));
      } else if (el.type === 'wall' && el.start && el.end) {
        const base = source.storeys.find((s) => s.id === el.baseStoreyId);
        const top = source.storeys.find((s) => s.id === el.topStoreyId);
        if (base && top) {
          add(el.start.x, el.start.y, base.elevation, el.id); add(el.end.x, el.end.y, base.elevation, el.id);
          add(el.start.x, el.start.y, top.elevation, el.id); add(el.end.x, el.end.y, top.elevation, el.id);
        }
      } else if (el.type === 'footing') {
        const level = source.storeys.find((s) => s.id === el.storeyId);
        if (level) add(el.x, el.y, level.elevation, el.id);
      }
    });
    return result;
  }

  function snapPoint(point) {
    const snapped = { x: point.x, y: point.y, z: Number(settings.workplaneElevation) || 0 };
    const distance = Math.max(90, Math.min(340, camera.position.distanceTo(controls.target) * 0.006));
    let snapKind = '';

    if (settings.snapNodes && model) {
      let closest = null, closestDistance = Infinity;
      candidateNodes(model).forEach((node) => {
        if (Math.abs(Number(node.z) - snapped.z) > 100) return;
        const d = Math.hypot(node.x - snapped.x, node.y - snapped.y);
        if (d < closestDistance) { closestDistance = d; closest = node; }
      });
      if (closest && closestDistance <= distance) {
        snapped.x = closest.x; snapped.y = closest.y; snapKind = 'Node';
      }
    }

    if (settings.snapGrid && model && snapKind !== 'Node') {
      const nearest = (items, value) => items.reduce((best, item) => {
        const delta = Math.abs(Number(item.position) - value);
        return !best || delta < best.delta ? { item, delta } : best;
      }, null);
      const gx = nearest(model.grids.x || [], snapped.x);
      const gy = nearest(model.grids.y || [], snapped.y);
      let changed = false;
      if (gx && gx.delta <= distance) { snapped.x = Number(gx.item.position); changed = true; }
      if (gy && gy.delta <= distance) { snapped.y = Number(gy.item.position); changed = true; }
      if (changed) snapKind = 'Grid';
    }
    return { point: snapped, snapKind };
  }

  function intersectionFromPointer(event) {
    if (!renderer || !camera || !model) return null;
    const raycaster = makeRaycaster(event);
    if (!raycaster) return null;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(Number(settings.workplaneElevation) || 0));
    const hit = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    const result = snapPoint(asModelPoint(hit));
    return { ...result, raycaster };
  }

  function pickElement(raycaster) {
    if (!raycaster) return null;
    const objects = [];
    if (physicalGroup.visible) physicalGroup.traverse((obj) => { if (obj.isMesh && obj.userData.elementId) objects.push(obj); });
    if (analyticalGroup.visible) analyticalGroup.traverse((obj) => { if ((obj.isMesh || obj.isLine || obj.isLineLoop) && obj.userData.elementId) objects.push(obj); });
    const hits = raycaster.intersectObjects(objects, false);
    if (!hits.length) return null;
    return hits[0].object.userData.elementId || null;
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

  function showPreview(point, pending) {
    clearPreview();
    if (!point || !model || settings.tool === 'select') return;
    const points = Array.isArray(pending) ? pending : (pending ? [pending] : []);
    const p = { x: Number(point.x), y: Number(point.y), z: Number(point.z) };
    const level = model.storeys.find((s) => s.id === settings.workplaneStoreyId) || model.storeys[0];
    if (!level) return;
    const next = level && model.storeys.filter((s) => s.elevation > level.elevation).sort((a, b) => a.elevation - b.elevation)[0];
    const height = next ? next.elevation - level.elevation : 3000;
    const a = points[0];

    if (settings.tool === 'column') {
      addPreviewBox(new THREE.Vector3(p.x, (level.elevation + (next ? next.elevation : level.elevation + height)) / 2, p.y), new THREE.Vector3(300, height, 450));
    } else if (settings.tool === 'beam' && a) {
      addPreviewLine(a, p, 230, 450);
    } else if (settings.tool === 'wall' && a) {
      const start = { ...a, z: level.elevation + height / 2 };
      const end = { ...p, z: level.elevation + height / 2 };
      addPreviewLine(start, end, 200, height);
    } else if (settings.tool === 'footing' && a) {
      const widthX = Math.abs(p.x - a.x), widthY = Math.abs(p.y - a.y);
      if (widthX > 1 && widthY > 1) {
        addPreviewBox(new THREE.Vector3((a.x + p.x) / 2, level.elevation - 250, (a.y + p.y) / 2), new THREE.Vector3(widthX, 500, widthY));
      }
    } else if (settings.tool === 'slab' && points.length >= 2) {
      const b = points[1];
      const d = { x: a.x + p.x - b.x, y: a.y + p.y - b.y, z: level.elevation };
      const area2 = Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
      if (area2 > 1) addPreviewPlanPrism([a, b, p, d], level.elevation, 150);
    } else if (settings.tool === 'slab' && points.length === 1) {
      addPreviewLine(a, p, 12, 12, 0x55d2ff);
    }

    points.forEach((fixed) => {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(55, 10, 8), new THREE.MeshBasicMaterial({ color: 0xf0a44b }));
      marker.position.copy(v3(fixed)); marker.position.y += 18;
      previewGroup.add(marker);
    });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(65, 12, 10), new THREE.MeshBasicMaterial({ color: 0x55d2ff }));
    marker.position.set(p.x, (Number(settings.workplaneElevation) || 0) + 15, p.y);
    previewGroup.add(marker);
  }

  function makeRaycaster(event) {
    if (!renderer || !camera) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    raycaster.params.Line = raycaster.params.Line || {};
    raycaster.params.Line.threshold = 110;
    return raycaster;
  }

  function updatePointer(event, place) {
    if (place && settings.tool === 'select') {
      const raycaster = makeRaycaster(event);
      const id = raycaster ? pickElement(raycaster) : null;
      if (callbacks.onSelect) callbacks.onSelect(id);
      return;
    }
    const result = intersectionFromPointer(event);
    if (!result) return;
    hoverPoint = result.point;
    if (callbacks.onHover) callbacks.onHover(result.point, result.snapKind);
    if (place) {
      if (callbacks.onPlace) callbacks.onPlace(result.point, result.snapKind);
    } else {
      showPreview(result.point, pendingPoints);
    }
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
    scene.background = new THREE.Color(0x111923);
    camera = new THREE.PerspectiveCamera(43, 1, 10, 500000);
    camera.up.set(0, 1, 0);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.screenSpacePanning = true;
    // CAD-style picking: left click is reserved for selection/point input.
    // Middle-drag pans, right-drag orbits, and the wheel zooms.
    controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    controls.minDistance = 800;
    controls.maxDistance = 160000;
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
    previewGroup = new THREE.Group(); scene.add(previewGroup);

    if (global.ResizeObserver) {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);
    } else global.addEventListener('resize', resize);
    animate();
    return true;
  }

  function resize() {
    if (!renderer || !host) return;
    const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  function animate() {
    if (!renderer) return;
    controls.update();
    renderer.render(scene, camera);
    frameHandle = global.requestAnimationFrame(animate);
  }

  function fit() {
    if (!model || !camera || !controls) return;
    const bounds = modelBounds(model);
    const target = new THREE.Vector3(bounds.centerX, bounds.centerZ, bounds.centerY);
    let span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ, 3000);
    const distance = span * 1.85;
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
    if (!camera.userData.hasFit) { fit(); camera.userData.hasFit = true; }
    showPreview(hoverPoint, pendingPoints);
  }

  function configure(opts) {
    settings = Object.assign(settings, opts || {});
    if (settings.tool === 'select') pendingPoints = [];
    if (model && initialized) { rebuildModel(); showPreview(hoverPoint, pendingPoints); }
    if (renderer && renderer.domElement) renderer.domElement.classList.toggle('is-placing', settings.tool !== 'select');
  }

  function setPending(points) {
    pendingPoints = Array.isArray(points) ? points.map((point) => ({ ...point })) : (points ? [{ ...points }] : []);
    showPreview(hoverPoint, pendingPoints);
  }
  function clearPending() { pendingPoints = []; clearPreview(); }

  function destroy() {
    if (frameHandle) global.cancelAnimationFrame(frameHandle);
    if (resizeObserver) resizeObserver.disconnect();
    if (controls) controls.dispose();
    if (renderer) { renderer.dispose(); if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement); }
    initialized = false;
  }

  global.App = global.App || {};
  global.App.BuildingViewport = { init, render, configure, fit, setCameraPreset, setPending, clearPending, destroy, getGridLayout: getConstructionGridLayout };
})(window);
