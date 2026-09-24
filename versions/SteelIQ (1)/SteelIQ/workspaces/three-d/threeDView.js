/**
 * ThreeDView — 3D workspace (Column Designer)
 * -----------------------------------------------------------------------
 * Renders the currently-selected column as a real 3D reinforced-concrete
 * member: an extruded concrete solid built from the exact same
 * Geometry.buildOutline() polygon used by the 2D cross-section, a steel
 * cage of longitudinal bars from Geometry.resolveBars(), and tie/stirrup
 * loops generated at real spacing (end-zone vs. middle-zone) from each
 * standalone entry in column.ties[] — same flat data model everything
 * else in the app reads, nothing new invented on the data side. Hook
 * tails are drawn per-tie from real hook data (angle, side, explicit-or-
 * -auto length, and zOrientation for which of a tie's repeated levels
 * points toward) — this view previously drew ties as plain loops with
 * no hook glyph at all.
 *
 * WORLD-COORDINATE CONVENTION (read before touching any position math):
 * every mesh in this file is centered on the column's own plan centroid
 * and uses: worldX = plan.x - center.x, worldY = height up from the base
 * (0..column.geometry.height), worldZ = plan.y - center.y. The concrete
 * shape is built directly in that centered space in shapeFromOutline()
 * (baking the axis flip ExtrudeGeometry's rotateX(-90°) introduces INTO
 * the shape's points), so every other mesh (bars, ties) can use the
 * plain "x - center.x / y - center.y" formula without a second sign flip.
 * Get this wrong and the rebar cage silently mirrors relative to the
 * concrete outline on any non-symmetric shape (L/T/custom) — verified
 * against C1 (rectangle, corner bars) and C2 (square, two bar groups)
 * from a sample project export before wiring this into the tab.
 *
 * Three.js + OrbitControls are loaded as plain globals from CDN in
 * index.html (same pattern as jsPDF/SheetJS for Phase 8 export) — this
 * file never assumes a module bundler. If THREE fails to load (offline),
 * render() degrades to the existing "select a column" empty-state panel
 * with a one-line explanation instead of throwing.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const Geometry = global.App.Geometry;
  const DevLap = global.App.DevLap;

  let renderer, scene, camera, controls, columnGroup;
  let hostEl, emptyEl, emptyTextEl;
  let resizeObserver;
  let booted = false;

  // View-state toggled by the tools dock — kept here (not in App.state)
  // because it's a viewport preference, not project data worth saving.
  let showConcrete = true;
  let showBars = true;
  let showTies = true;
  let autoRotate = false;
  let concreteOpacity = 0.4;

  // ---------------------------------------------------------- helpers

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  const BAR_COLOR_VARS = { 8: '--bar-8', 10: '--bar-10', 12: '--bar-12', 16: '--bar-16', 20: '--bar-20', 25: '--bar-25', 32: '--bar-32', 40: '--bar-40' };

  function barColorForDiameter(d) {
    let key = BAR_COLOR_VARS[d];
    if (!key) {
      const known = Object.keys(BAR_COLOR_VARS).map(Number);
      const nearest = known.reduce((best, k) => (Math.abs(k - d) < Math.abs(best - d) ? k : best), known[0]);
      key = BAR_COLOR_VARS[nearest];
    }
    return cssVar(key, '#8d8f93');
  }

  function ensureThree() {
    return !!(global.THREE && global.THREE.OrbitControls);
  }

  // -------------------------------------------------------- scene setup

  function initScene() {
    if (booted || !ensureThree()) return;
    const THREE = global.THREE;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, 1, 10, 100000);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace || THREE.sRGBEncoding;
    hostEl.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 150;
    controls.maxDistance = 40000;
    controls.maxPolarAngle = Math.PI * 0.49; // keep the "ground" below the column, always

    columnGroup = new THREE.Group();
    scene.add(columnGroup);

    setupLights();
    setupGround();

    booted = true;
    global.addEventListener('resize', handleResize);
    if (global.ResizeObserver) {
      resizeObserver = new ResizeObserver(() => handleResize());
      resizeObserver.observe(hostEl);
    }
    animate();
  }

  function setupLights() {
    const THREE = global.THREE;
    scene.add(new THREE.HemisphereLight(0xf5f7ff, 0x1a1a1a, 0.6));

    const key = new THREE.DirectionalLight(0xfff2e0, 1.15);
    key.position.set(2200, 3200, 1800);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -3000; key.shadow.camera.right = 3000;
    key.shadow.camera.top = 3000; key.shadow.camera.bottom = -3000;
    key.shadow.camera.far = 10000;
    key.shadow.bias = -0.0005;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xaecbff, 0.35);
    fill.position.set(-2000, 1400, -1600);
    scene.add(fill);
  }

  function setupGround() {
    const THREE = global.THREE;
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(5000, 56),
      new THREE.MeshStandardMaterial({ color: 0x000000, transparent: true, opacity: 0.22, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = '__ground';
    scene.add(ground);

    const grid = new THREE.GridHelper(5000, 50, 0x505862, 0x2a2f38);
    grid.position.y = 0.4;
    grid.name = '__grid';
    scene.add(grid);
  }

  function animate() {
    requestAnimationFrame(animate);
    if (!renderer) return;
    if (autoRotate && columnGroup) columnGroup.rotation.y += 0.0035;
    controls.update();
    renderer.render(scene, camera);
  }

  function handleResize() {
    if (!renderer || !hostEl) return;
    const w = hostEl.clientWidth || 1, h = hostEl.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // ----------------------------------------------------- geometry builders

  /** Builds the concrete's 2D profile directly in centered, axis-flip-
   *  corrected space — see the file header for why the y term is
   *  `center.y - v.y` rather than `v.y - center.y`. */
  function shapeFromOutline(outline, center) {
    const THREE = global.THREE;
    const shape = new THREE.Shape();
    if (outline.isCircle) {
      shape.absarc(outline.circle.cx - center.x, center.y - outline.circle.cy, outline.circle.r, 0, Math.PI * 2, false);
    } else {
      outline.vertices.forEach((v, i) => {
        const sx = v.x - center.x, sy = center.y - v.y;
        if (i === 0) shape.moveTo(sx, sy); else shape.lineTo(sx, sy);
      });
      shape.closePath();
    }
    return shape;
  }

  function buildConcrete(column, outline, center, height) {
    const THREE = global.THREE;
    const shape = shapeFromOutline(outline, center);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 56 });
    geo.rotateX(-Math.PI / 2); // extrude runs +Z -> now runs +Y (up)
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xc9c3b8,
      roughness: 0.93,
      metalness: 0.02,
      transparent: true,
      opacity: concreteOpacity,
      depthWrite: concreteOpacity > 0.6,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = concreteOpacity > 0.6;
    mesh.name = '__concrete';
    return mesh;
  }

  function buildBars(column, center, height) {
    const THREE = global.THREE;
    const group = new THREE.Group();
    group.name = '__bars';
    const { bars } = Geometry.resolveBars(column);
    bars.forEach((bar) => {
      const r = bar.diameter / 2;
      const geo = new THREE.CylinderGeometry(r, r, height, 16, 1, false);
      const mat = new THREE.MeshStandardMaterial({ color: barColorForDiameter(bar.diameter), roughness: 0.32, metalness: 0.8 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(bar.x - center.x, height / 2, bar.y - center.y);
      mesh.castShadow = true;
      group.add(mesh);
    });
    return group;
  }

  /** Y-levels (mm from the base) one tie config actually lands on:
   *  spacingEnd inside each endZoneLength, spacingMiddle everywhere else
   *  — the same three-zone schedule the BBS workspace assumes. Sampled
   *  down to a sane cap so a tall column with tight spacing doesn't spawn
   *  thousands of meshes. */
  function tieLevels(height, cfg) {
    const spacingEnd = Math.max(20, cfg.spacingEnd || 100);
    const spacingMiddle = Math.max(20, cfg.spacingMiddle || 150);
    const endZone = Math.min(cfg.endZoneLength || 0, height / 2);

    const set = new Set([0, Math.round(height)]);
    for (let y = 0; y <= endZone; y += spacingEnd) set.add(Math.round(y));
    for (let y = 0; y <= endZone; y += spacingEnd) set.add(Math.round(height - y));
    for (let y = endZone; y <= height - endZone; y += spacingMiddle) set.add(Math.round(y));

    const levels = Array.from(set).sort((a, b) => a - b);
    const MAX_TIES = 80;
    if (levels.length <= MAX_TIES) return levels;
    const step = levels.length / MAX_TIES;
    const sampled = [];
    for (let i = 0; i < MAX_TIES; i++) sampled.push(levels[Math.floor(i * step)]);
    return sampled;
  }

  /** Given an edge (p0->p1) and a reference "inside" point (the section
   *  centroid, or a cross-tie loop's own path centroid), figures out
   *  which `sideSign` (+1/-1) makes buildHookStub's in-plane perpendicular
   *  rotation point outward (or inward, if `inward` is true) — matching
   *  the exact edgeDir+facing bend the 2D drawing already uses at a main
   *  hoop's corner/an closed cross-tie's own start point, instead of an
   *  independently-guessed direction. */
  function edgeHookSideSign(p0, p1, refPoint, inward) {
    const alongLen = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
    const alongX = (p1.x - p0.x) / alongLen, alongZ = (p1.y - p0.y) / alongLen;
    const perpX = -alongZ, perpZ = alongX; // 90° left of along — same convention buildHookStub uses internally
    const outX = p0.x - refPoint.x, outZ = p0.y - refPoint.y;
    const dot = perpX * outX + perpZ * outZ;
    const wantOutward = !inward;
    return (dot > 0) === wantOutward ? 1 : -1;
  }

  /** One closed (or open, for a cross-tie) loop of small cylinder segments
   *  between consecutive `points` (plan {x,y} mm), at height `y`. A small
   *  sphere is dropped at every vertex — flat-capped cylinders meeting at
   *  an angle leave a visible notch/gap at the joint otherwise, which is
   *  what made a rectangular tie read as "4 disconnected sticks" instead
   *  of one continuously bent bar. */
  function buildTieLoop(THREE, points, tieDia, y, center, closed, mat) {
    const group = new THREE.Group();
    const r = Math.max(2, tieDia / 2);
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const ax = a.x - center.x, az = a.y - center.y;
      const bx = b.x - center.x, bz = b.y - center.y;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1) continue;
      const geo = new THREE.CylinderGeometry(r, r, len, 8);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((ax + bx) / 2, y, (az + bz) / 2);
      const dir = new THREE.Vector3(bx - ax, 0, bz - az).normalize();
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      mesh.castShadow = true;
      group.add(mesh);
    }
    const jointCount = closed ? points.length : points.length; // every vertex, including the two open ends (a hook stub attaches there — the joint keeps that attachment visually seamless too)
    for (let i = 0; i < jointCount; i++) {
      const p = points[i];
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat);
      sphere.position.set(p.x - center.x, y, p.y - center.y);
      sphere.castShadow = true;
      group.add(sphere);
    }
    return group;
  }

  /** A single hook-tail segment at one open end of a tie, in real 3D. The
   *  bend is drawn FULLY WITHIN the tie's own horizontal plane (matching
   *  the 2D drawing exactly — real tie hooks bend in-plane, wrapping a
   *  corner/anchor bar, they don't kick up or down along the column's
   *  height) using the same angle+side math the 2D view uses: `planDir`
   *  is the leg's own outward/along direction, rotated by the hook's
   *  `angle` and flipped by `side`. Length comes from
   *  DevLap.effectiveHookLength so an explicit override or the auto
   *  IS-456-derived value are both honored, same as the 2D drawing and
   *  the BBS weight.
   *
   *  `hook.zOrientation` ('all' | 'top' | 'bottom') does NOT affect this
   *  geometry at all — it only decides, at the CALLER, whether this
   *  particular tie level draws a hook glyph in the first place, so a
   *  tall column doesn't show an identical hook at all 80 levels when
   *  the engineer only wants to see it called out at the top or bottom
   *  of the column for clarity. */
  function buildHookStub(THREE, group, basePt, planDir, sideSign, tieDia, y, center, hook, mat) {
    if (!hook) return;
    const hookLenMm = DevLap ? DevLap.effectiveHookLength(hook, tieDia) : tieDia * 10;
    if (hookLenMm < 1) return;
    const r = Math.max(2, tieDia / 2);
    const ax = basePt.x - center.x, az = basePt.y - center.y;
    const dirLen = Math.hypot(planDir.x, planDir.z) || 1;
    const along = { x: planDir.x / dirLen, z: planDir.z / dirLen };
    const perp = { x: -along.z, z: along.x }; // 90° left of `along` in-plane
    const rad = ((180 - (hook.angle || 90)) * Math.PI) / 180;
    const kick = {
      x: along.x * Math.cos(rad) - (sideSign * perp.x) * Math.sin(rad),
      z: along.z * Math.cos(rad) - (sideSign * perp.z) * Math.sin(rad),
    };
    const kickLen = Math.hypot(kick.x, kick.z) || 1;
    const tip = { x: ax + (kick.x / kickLen) * hookLenMm, y, z: az + (kick.z / kickLen) * hookLenMm };
    const len = Math.hypot(tip.x - ax, tip.z - az);
    if (len < 1) return;
    const geo = new THREE.CylinderGeometry(r, r, len, 8);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((ax + tip.x) / 2, y, (az + tip.z) / 2);
    const dirVec = new THREE.Vector3(tip.x - ax, 0, tip.z - az).normalize();
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirVec);
    mesh.castShadow = true;
    group.add(mesh);
  }

  /** Whether a hook's `zOrientation` ('all'|'top'|'bottom') says to draw
   *  its glyph at this particular tie level. `levels` is the tie's full
   *  sorted list of Y-levels along the height (see tieLevels) — 'top' is
   *  the LAST one (closest to the column's top), 'bottom' the FIRST. */
  function hookVisibleAtLevel(hook, y, levels) {
    const z = (hook && hook.zOrientation) || 'all';
    if (z === 'all') return true;
    if (!levels.length) return true;
    if (z === 'top') return y === levels[levels.length - 1];
    if (z === 'bottom') return y === levels[0];
    return true;
  }

  const tieMaterialCache = new Map();
  function tieMaterial(THREE, colorOverride) {
    const key = colorOverride || '__default';
    if (tieMaterialCache.has(key)) return tieMaterialCache.get(key);
    const mat = new THREE.MeshStandardMaterial(colorOverride
      ? { color: colorOverride, roughness: 0.45, metalness: 0.65 }
      : { color: 0x565b64, roughness: 0.45, metalness: 0.65 });
    tieMaterialCache.set(key, mat);
    return mat;
  }

  function buildTies(column, outline, center, height) {
    const THREE = global.THREE;
    const group = new THREE.Group();
    group.name = '__ties';
    global.App.ColumnModel.normalizeTies(column); // defensive, per column.js's own contract
    if (!column.ties || !column.ties.length) return group;

    const cover = (column.geometry.cover && column.geometry.cover.nominal) || column.geometry.clearCover || 40;
    const resolved = Geometry.resolveBars(column);
    tieMaterialCache.clear();

    column.ties.forEach((tie) => {
      const levels = tieLevels(height, tie);
      const mat = tieMaterial(THREE, tie.color);

      // Prefer constructive path from Geometry.buildTieCenterline (same as 2D/BBS)
      const isMain = tie.role === 'main' || tie.type === 'hoop' || (!tie.role && tie.type !== 'crosstie');
      if (isMain || tie.type === 'hoop') {
        let ring;
        const tc = Geometry.buildTieCenterline && Geometry.buildTieCenterline(column, tie);
        if (tc && tc.path && global.App.GeomKernel && global.App.GeomKernel.samplePath) {
          ring = global.App.GeomKernel.samplePath(tc.path, 6);
        } else if (tc && tc.ring && tc.ring.length) {
          ring = tc.ring;
        } else {
          const inset = Geometry.insetShapeForGroup(outline, cover + (tie.diameter || 8) / 2);
          ring = inset.isCircle
            ? Array.from({ length: 48 }, (_, i) => {
                const a = (i / 48) * Math.PI * 2;
                return { x: inset.circle.cx + Math.cos(a) * inset.circle.r, y: inset.circle.cy + Math.sin(a) * inset.circle.r };
              })
            : (inset.vertices || []);
        }
        const hook = (tie.hooks && tie.hooks[0]) || null;
        const inward = hook && hook.side === 'inward';

        levels.forEach((y) => {
          group.add(buildTieLoop(THREE, ring, tie.diameter, y, center, true, mat));
          if (hook && ring.length && hookVisibleAtLevel(hook, y, levels)) {
            const p0 = ring[0], p1 = ring[1] || ring[0];
            const sideSign = edgeHookSideSign(p0, p1, center, inward);
            buildHookStub(THREE, group, p0, { x: p1.x - p0.x, z: p1.y - p0.y }, sideSign, tie.diameter, y, center, hook, mat);
          }
        });
      } else if (tie.role === 'cross' || tie.type === 'crosstie') {
        const { points, allResolved } = Geometry.resolveTiePath(resolved.bars, tie.path);
        if (!allResolved || points.length < 2) return; // stale — calc.js's check list already flags it

        if (tie.closed && points.length >= 3) {
          const hook = (tie.hooks && tie.hooks[0]) || null;
          const inward = hook && hook.side === 'inward';
          const pathCentroid = points.reduce((acc, p) => ({ x: acc.x + p.x / points.length, y: acc.y + p.y / points.length }), { x: 0, y: 0 });
          levels.forEach((y) => {
            group.add(buildTieLoop(THREE, points, tie.diameter, y, center, true, mat));
            if (hook && hookVisibleAtLevel(hook, y, levels)) {
              const p0 = points[0], p1 = points[1];
              const sideSign = edgeHookSideSign(p0, p1, pathCentroid, inward);
              buildHookStub(THREE, group, p0, { x: p1.x - p0.x, z: p1.y - p0.y }, sideSign, tie.diameter, y, center, hook, mat);
            }
          });
        } else {
          const hookA = (tie.hooks || []).find((h) => h.end === 'A');
          const hookB = (tie.hooks || []).find((h) => h.end === 'B');

          levels.forEach((y) => {
            group.add(buildTieLoop(THREE, points, tie.diameter, y, center, false, mat));

            if (hookVisibleAtLevel(hookA, y, levels)) {
              const first = points[0], second = points[1];
              const alongA = { x: first.x - second.x, z: first.y - second.y };
              const sideSignA = (hookA && hookA.side === 'right') ? -1 : 1;
              buildHookStub(THREE, group, first, alongA, sideSignA, tie.diameter, y, center, hookA, mat);
            }
            if (hookVisibleAtLevel(hookB, y, levels)) {
              const last = points[points.length - 1], secondLast = points[points.length - 2];
              const alongB = { x: last.x - secondLast.x, z: last.y - secondLast.y };
              const sideSignB = (hookB && hookB.side === 'right') ? -1 : 1;
              buildHookStub(THREE, group, last, alongB, sideSignB, tie.diameter, y, center, hookB, mat);
            }
          });
        }
      }
    });
    return group;
  }

  function centerOf(outline) {
    if (outline.isCircle) return { x: outline.circle.cx, y: outline.circle.cy };
    const xs = outline.vertices.map((v) => v.x), ys = outline.vertices.map((v) => v.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  }

  function planSpan(outline) {
    if (outline.isCircle) return outline.circle.r * 2;
    const xs = outline.vertices.map((v) => v.x), ys = outline.vertices.map((v) => v.y);
    return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  }

  function frameCamera(height, outline) {
    const span = planSpan(outline);
    const radius = Math.max(span * 3, height) * 0.75 + 500;
    camera.position.set(radius * 0.8, height * 0.55 + radius * 0.35, radius * 0.9);
    camera.near = Math.max(1, radius / 800);
    camera.far = radius * 25;
    camera.updateProjectionMatrix();
    controls.target.set(0, height / 2, 0);
    controls.update();
  }

  function clearColumnGroup() {
    if (!columnGroup) return;
    while (columnGroup.children.length) {
      const obj = columnGroup.children.pop();
      obj.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
  }

  function updateVisibility() {
    if (!columnGroup) return;
    columnGroup.children.forEach((c) => {
      if (c.name === '__concrete') c.visible = showConcrete;
      if (c.name === '__bars') c.visible = showBars;
      if (c.name === '__ties') c.visible = showTies;
    });
  }

  // ------------------------------------------------------------- render

  function setEmpty(visible, message) {
    if (!emptyEl) return;
    emptyEl.style.display = visible ? 'flex' : 'none';
    if (visible && emptyTextEl && message) emptyTextEl.textContent = message;
  }

  function render() {
    if (!hostEl) return;

    if (!ensureThree()) {
      setEmpty(true, 'Three.js could not load (offline, or the CDN is blocked) — 3D preview unavailable.');
      return;
    }
    initScene();
    handleResize();

    const column = state.getSelected();
    if (!column) {
      setEmpty(true, 'Select or create a column to preview it in 3D.');
      clearColumnGroup();
      return;
    }
    setEmpty(false);

    const outline = Geometry.buildOutline(column);
    const center = centerOf(outline);
    const height = column.geometry.height || 3000;

    clearColumnGroup();
    columnGroup.add(buildConcrete(column, outline, center, height));
    columnGroup.add(buildBars(column, center, height));
    columnGroup.add(buildTies(column, outline, center, height));
    updateVisibility();
    frameCamera(height, outline);
  }

  // --------------------------------------------------------------- dock

  function wireDock() {
    const dock = document.getElementById('threeD-tools-dock');
    if (!dock) return;

    const bind = (id, evt, fn) => { const el = dock.querySelector(id); if (el) el.addEventListener(evt, fn); };

    bind('#td-toggle-concrete', 'change', (e) => { showConcrete = e.target.checked; updateVisibility(); });
    bind('#td-toggle-bars', 'change', (e) => { showBars = e.target.checked; updateVisibility(); });
    bind('#td-toggle-ties', 'change', (e) => { showTies = e.target.checked; updateVisibility(); });
    bind('#td-toggle-rotate', 'change', (e) => { autoRotate = e.target.checked; });
    bind('#td-opacity', 'input', (e) => {
      concreteOpacity = Number(e.target.value) / 100;
      const mesh = columnGroup && columnGroup.children.find((c) => c.name === '__concrete');
      if (mesh) {
        mesh.material.opacity = concreteOpacity;
        mesh.material.depthWrite = concreteOpacity > 0.6;
        mesh.castShadow = concreteOpacity > 0.6;
      }
    });

    const resetBtn = document.getElementById('td-reset-view');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      const column = state.getSelected();
      if (column) frameCamera(column.geometry.height || 3000, Geometry.buildOutline(column));
    });
  }

  function isActiveTab() {
    const stage = document.getElementById('threeD-stage');
    return !!stage && stage.style.display !== 'none';
  }

  function init() {
    hostEl = document.getElementById('threeD-canvas-host');
    emptyEl = document.getElementById('threeD-empty');
    emptyTextEl = emptyEl && emptyEl.querySelector('.threeD-empty-text');
    if (!hostEl) return; // markup not present in this build — nothing to wire

    wireDock();
    // Re-render on selection/data changes, but only while this tab is the
    // one on screen — main.js's wireWorkspaceTabs() also calls render()
    // directly on every tab switch, so a redundant render here is cheap
    // and keeps the 3D view live if you edit properties while it's open.
    bus.on('state:selected', () => { if (isActiveTab()) render(); });
    bus.on('state:changed', () => { if (isActiveTab()) render(); });
  }

  global.App = global.App || {};
  global.App.ThreeDView = { init, render };
})(window);