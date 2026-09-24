/**
 * ThreeDView — 3D workspace (Column Designer)
 * -----------------------------------------------------------------------
 * Renders the currently-selected column as a real 3D reinforced-concrete
 * member: an extruded concrete solid built from the exact same
 * Geometry.buildOutline() polygon used by the 2D cross-section, a steel
 * cage of longitudinal bars from Geometry.resolveBars(), and tie/stirrup
 * loops generated at real spacing (end-zone vs. middle-zone) from each
 * column.ties[] config — same data model everything else in the app
 * reads, nothing new invented on the data side.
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
  const Calc = global.App.Calc;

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

  /** Caps how many tie-instance meshes actually get built — a tall
   *  column with tight spacing can have hundreds of real tieInstances()
   *  entries; sampling down to a sane count keeps the 3D view responsive
   *  without lying about spacing (this only thins out the DRAWING, not
   *  any calculation — BBS/checks still use the real, unsampled count). */
  function sampleElevations(elevations, max) {
    if (elevations.length <= max) return elevations;
    const step = elevations.length / max;
    const sampled = [];
    for (let i = 0; i < max; i++) sampled.push(elevations[Math.floor(i * step)]);
    return sampled;
  }

  /** One closed (or open, for a cross-tie) loop of small cylinder segments
   *  between consecutive `points` (plan {x,y} mm), at height `y`, plus
   *  real hook segments at each free end if `hooks` is supplied — the
   *  exact same base/kinkPoint/tip mm coordinates
   *  Geometry.resolveTieGeometry() gives the 2D cross-section drawing, so
   *  a hook drawn here is provably the same hook shown there, not a
   *  separate 3D-only approximation. A closed main hoop has no free ends
   *  (its single hook sits mid-edge, not at a loop terminus), so `hooks`
   *  is only ever passed for a cross-tie's two real ends. */
  function buildTieLoop(THREE, points, tieDia, y, center, closed, hooks) {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x565b64, roughness: 0.45, metalness: 0.65 });
    const r = Math.max(2, tieDia / 2);

    function addSegment(p1, p2) {
      const ax = p1.x - center.x, az = p1.y - center.y;
      const bx = p2.x - center.x, bz = p2.y - center.y;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1) return;
      const geo = new THREE.CylinderGeometry(r, r, len, 8);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((ax + bx) / 2, y, (az + bz) / 2);
      const dir = new THREE.Vector3(bx - ax, 0, bz - az).normalize();
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      mesh.castShadow = true;
      group.add(mesh);
    }

    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) addSegment(points[i], points[(i + 1) % points.length]);

    (hooks || []).forEach((hook) => {
      if (!hook) return;
      addSegment(hook.base, hook.kinkPoint);
      addSegment(hook.kinkPoint, hook.tip);
    });

    return group;
  }

  function buildTies(column, center) {
    const THREE = global.THREE;
    const group = new THREE.Group();
    group.name = '__ties';
    global.App.ColumnModel.normalizeTies(column); // defensive, per column.js's own contract
    if (!column.ties || !column.ties.length) return group;

    const { bars } = Geometry.resolveBars(column);

    column.ties.forEach((tie) => {
      // Real elevations from Calc.tieInstances() — the SAME function the
      // BBS "Nos" count and any future elevation view read. Was a
      // hand-rolled zone-walk duplicated in this file (tieLevels(), now
      // removed) that could silently disagree with the real count; now
      // there is exactly one place "how many, and where" is answered.
      const elevations = sampleElevations(Calc.tieInstances(column, tie).map((inst) => inst.elevation), 80);
      // Real ring/path/hook geometry from Geometry.resolveTieGeometry()
      // — the SAME function the 2D cross-section drawing reads. Was a
      // separate insetShapeForGroup() call in this file before; now the
      // 2D drawing and this 3D view are provably looking at the same tie.
      const geo = Geometry.resolveTieGeometry(column, tie, bars);

      if (tie.role === 'main' && geo.main) {
        const ring = geo.main.isCircle
          ? Array.from({ length: 48 }, (_, i) => {
              const a = (i / 48) * Math.PI * 2;
              return { x: geo.main.circle.cx + Math.cos(a) * geo.main.circle.r, y: geo.main.circle.cy + Math.sin(a) * geo.main.circle.r };
            })
          : geo.main.ringVertices;
        elevations.forEach((y) => {
          group.add(buildTieLoop(THREE, ring, tie.diameter, y, center, true, [geo.main.hook]));
        });
      } else if (tie.role === 'cross' && geo.resolved) {
        elevations.forEach((y) => {
          group.add(buildTieLoop(THREE, [geo.pointA, geo.pointB], tie.diameter, y, center, false, [geo.hookA, geo.hookB]));
        });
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
    columnGroup.add(buildTies(column, center));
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