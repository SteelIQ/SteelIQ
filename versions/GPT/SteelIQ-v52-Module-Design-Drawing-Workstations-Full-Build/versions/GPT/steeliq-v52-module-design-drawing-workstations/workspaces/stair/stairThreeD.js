/**
 * StairThreeD — 3D workspace for the Staircase module
 * -----------------------------------------------------------------------
 * Builds the selected staircase as a real 3D reinforced-concrete member from
 * exactly the same data the 2D views use:
 *   - each flight body = StairGeometry.flightBodyProfile() extruded across
 *     the flight width; discrete landing slabs are built separately once,
 *   - main / top bars = StairGeometry.barPath() / clipPolylineS() centerlines
 *     as tubes (true diameter), distribution bars as cylinders,
 *   - every flight is placed in the plan using its origin / direction /
 *     lateral axis and its elevation baseZ.
 * Flight-local axes (s along span, z up, t across width) map to world via a
 * single basis matrix, so geometry is built once in local space. World
 * convention: X = plan x, Y = up, Z = −plan y (keeps left/right turns true
 * when seen from above).
 */
(function (global) {
  'use strict';
  const state = global.App.state;
  const bus = global.App.bus;
  const U = global.App.StairUI;

  let renderer, scene, camera, controls, group, hostEl, emptyEl, emptyTextEl, resizeObs;
  let booted = false;
  const flags = { concrete: true, main: true, dist: true, top: true, rotate: false, opacity: 0.52 };

  const ok = () => !!(global.THREE && global.THREE.OrbitControls);

  function initScene() {
    if (booted || !ok()) return;
    const THREE = global.THREE;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, 1, 10, 200000);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    hostEl.appendChild(renderer.domElement);
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    group = new THREE.Group();
    scene.add(group);
    scene.add(new THREE.HemisphereLight(0xf5f7ff, 0x1a1a1a, 0.75));
    const key = new THREE.DirectionalLight(0xfff2e0, 1.1); key.position.set(4000, 7000, 3500); scene.add(key);
    const fill = new THREE.DirectionalLight(0xaecbff, 0.4); fill.position.set(-3500, 2500, -3000); scene.add(fill);
    booted = true;
    global.addEventListener('resize', resize);
    if (global.ResizeObserver) { resizeObs = new ResizeObserver(resize); resizeObs.observe(hostEl); }
    (function loop() {
      requestAnimationFrame(loop);
      if (!renderer) return;
      if (flags.rotate && group) group.rotation.y += 0.004;
      controls.update();
      renderer.render(scene, camera);
    })();
  }

  function resize() {
    if (!renderer || !hostEl) return;
    const w = hostEl.clientWidth || 1, h = hostEl.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }

  function clearGroup() {
    while (group.children.length) {
      const c = group.children.pop();
      c.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); if (o.material && !o.userData.sharedMat) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); } });
    }
    group.rotation.set(0, 0, 0);
  }

  function flightMatrix(geo, f) {
    const THREE = global.THREE, my = geo.my;
    const m = new THREE.Matrix4();
    m.makeBasis(new THREE.Vector3(f.dir.x, 0, -my * f.dir.y), new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.lat.x, 0, -my * f.lat.y));
    m.setPosition(f.origin.x, f.baseZ, -my * f.origin.y);
    return m;
  }

  function place(mesh, m, kind) {
    mesh.matrixAutoUpdate = false; mesh.matrix.copy(m);
    mesh.userData.kind = kind;
    group.add(mesh);
    return mesh;
  }

  function tube(THREE, ptsLocal, dia, color) {
    const path = new THREE.CurvePath();
    for (let i = 1; i < ptsLocal.length; i++) path.add(new THREE.LineCurve3(ptsLocal[i - 1], ptsLocal[i]));
    const len = path.getLength();
    const geo = new THREE.TubeGeometry(path, Math.max(8, Math.ceil(len / 30)), dia / 2, 6, false);
    return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.5 }));
  }

  function extended(path, ext, tail, tailUp) {
    const pts = path.map((p) => ({ s: p.s, z: p.z }));
    const u = (a, b) => { const l = Math.hypot(b.s - a.s, b.z - a.z) || 1; return { s: (b.s - a.s) / l, z: (b.z - a.z) / l }; };
    const u0 = u(pts[0], pts[1]), u1 = u(pts[pts.length - 2], pts[pts.length - 1]);
    pts[0] = { s: pts[0].s - u0.s * ext / Math.abs(u0.s), z: pts[0].z - u0.z * ext / Math.abs(u0.s) };
    const e = pts.length - 1;
    pts[e] = { s: pts[e].s + u1.s * ext / Math.abs(u1.s), z: pts[e].z + u1.z * ext / Math.abs(u1.s) };
    if (tail) { pts.unshift({ s: pts[0].s, z: pts[0].z + tail }); pts.push({ s: pts[pts.length - 1].s, z: pts[pts.length - 1].z + tail }); }
    void tailUp;
    return pts;
  }

  function build(st) {
    const THREE = global.THREE;
    const sum = global.App.StairCalc.summary(st);
    const geo = sum.geo, g = st.geometry, m = st.materials, det = st.detailing;
    const P = global.App.StairDrawing.palette();
    const colorOf = (d) => new THREE.Color(P.bar(d));
    const concMat = () => new THREE.MeshStandardMaterial({ color: 0xc9c3b8, roughness: 0.93, metalness: 0.02, transparent: true, opacity: flags.opacity, depthWrite: flags.opacity > 0.6, side: THREE.DoubleSide });
    const supMat = new THREE.MeshStandardMaterial({ color: 0x7a7f88, roughness: 0.9, transparent: true, opacity: Math.min(1, flags.opacity + 0.25), side: THREE.DoubleSide });

    sum.flights.forEach((fl) => {
      const f = fl.f, d = fl.design, M = flightMatrix(geo, f);
      // Inclined/stepped body only. Landing slabs are modelled separately
      // below to avoid duplicate concrete volumes at the flight ends.
      const body = global.App.StairGeometry.flightBodyProfile(geo, f);
      const shape = new THREE.Shape();
      body.poly.forEach((p, i) => { if (i === 0) shape.moveTo(p.s, p.z); else shape.lineTo(p.s, p.z); });
      shape.closePath();
      place(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: f.W, bevelEnabled: false }), concMat()), M, 'concrete');
      // support blocks
      [[0, -f.Dl - 125], [f.L, f.rise - f.Dl - 125]].forEach(([s, zc]) => {
        const box = new THREE.Mesh(new THREE.BoxGeometry(g.bearing, 250, f.W + 120), supMat);
        const mm = M.clone().multiply(new THREE.Matrix4().makeTranslation(s, zc, f.W / 2));
        place(box, mm, 'concrete');
      });

      const sp = d.main.spacing, nb = global.App.StairCalc.barCount(f.W, m.sideCover, sp);
      const t0 = (f.W - (nb - 1) * sp) / 2;
      const ext = Math.max(0, g.bearing / 2 - m.clearCover);

      // main bars
      const mainPath = global.App.StairGeometry.barPath(geo, f, 'bottom', m.clearCover + d.main.dia / 2);
      const mainPts = extended(mainPath, ext, det.endAnchorage === 'bend90' ? global.App.DevLap.hookExtension(d.main.dia, 90, st.designCode) : 0);
      for (let i = 0; i < nb; i++) {
        const t = t0 + i * sp;
        place(tube(THREE, mainPts.map((p) => new THREE.Vector3(p.s, p.z, t)), d.main.dia, colorOf(d.main.dia)), M, 'main');
      }

      // distribution bars (bottom): cylinders across the width
      const dPath = global.App.StairGeometry.barPath(geo, f, 'bottom', m.clearCover + d.main.dia + d.dist.dia / 2);
      const dev = global.App.StairGeometry.polylineLength(dPath);
      const cylGeo = new THREE.CylinderGeometry(d.dist.dia / 2, d.dist.dia / 2, f.W - 2 * m.sideCover, 8);
      cylGeo.rotateX(Math.PI / 2);
      const cylMat = new THREE.MeshStandardMaterial({ color: colorOf(d.dist.dia), roughness: 0.5, metalness: 0.45 });
      for (let x = 0; x <= dev + 1e-6; x += d.dist.spacing) {
        const p = global.App.StairGeometry.pointAtDistance(dPath, Math.min(x, dev));
        const c = new THREE.Mesh(cylGeo, cylMat); c.userData.shared = true; c.userData.sharedMat = true;
        place(c, M.clone().multiply(new THREE.Matrix4().makeTranslation(p.s, p.z, f.W / 2)), 'dist');
      }

      // top bars at both supports
      const topPath = global.App.StairGeometry.barPath(geo, f, 'top', m.clearCover + d.top.dia / 2);
      const extent = Math.min(d.top.extent, f.L / 2);
      const nt = global.App.StairCalc.barCount(f.W, m.sideCover, d.top.spacing);
      const tt0 = (f.W - (nt - 1) * d.top.spacing) / 2;
      const leg = Math.max(0, f.D - 2 * m.clearCover);
      const mkTop = (clip, atStart) => {
        const pts = clip.map((p) => ({ s: p.s, z: p.z }));
        if (atStart) { pts.unshift({ s: -ext, z: pts[0].z }); if (det.topBarEnd === 'bend90') pts.unshift({ s: -ext, z: pts[0].z - leg }); }
        else { pts.push({ s: f.L + ext, z: pts[pts.length - 1].z }); if (det.topBarEnd === 'bend90') pts.push({ s: f.L + ext, z: pts[pts.length - 1].z - leg }); }
        return pts;
      };
      [[global.App.StairGeometry.clipPolylineS(topPath, 0, extent), true], [global.App.StairGeometry.clipPolylineS(topPath, f.L - extent, f.L), false]].forEach(([clip, start]) => {
        if (clip.length < 2) return;
        const pts = mkTop(clip, start);
        for (let i = 0; i < nt; i++) place(tube(THREE, pts.map((p) => new THREE.Vector3(p.s, p.z, tt0 + i * d.top.spacing)), d.top.dia, colorOf(d.top.dia)), M, 'top');
      });
    });

    // Bottom, intermediate and top landings are each constructed exactly
    // once as plan prisms, including the dog-leg well bridge.
    global.App.StairGeometry.landingPolygons(st, geo).forEach((landing) => {
      if (!Array.isArray(landing.poly) || landing.poly.length < 3) return;
      const shape = new THREE.Shape();
      landing.poly.forEach((point, index) => {
        const x = Number(point.x), y = -Number(point.y);
        if (index === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
      });
      shape.closePath();
      const thickness = Number(geo.Dl) || 150;
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, steps: 1, curveSegments: 1 });
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, concMat());
      mesh.position.y = Number(landing.z) - thickness;
      mesh.userData.kind = 'concrete';
      group.add(mesh);
    });

    // ground reference
    const gridSize = 12000;
    const grid = new THREE.GridHelper(gridSize, 60, 0x505862, 0x2a2f38);
    grid.position.set(0, -geo.flights[0].Dl - 252, 0);
    grid.userData.kind = 'ground';
    group.add(grid);
  }

  function frame() {
    if (!group || !group.children.length) return;
    const THREE = global.THREE;
    const box = new THREE.Box3();
    group.children.forEach((c) => { if (c.userData.kind !== 'ground') box.expandByObject(c); });
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 800);
    camera.position.set(center.x + r * 1.2, center.y + r * 0.9, center.z + r * 1.4);
    controls.target.copy(center);
    controls.minDistance = r * 0.3; controls.maxDistance = r * 8;
    camera.far = r * 30; camera.updateProjectionMatrix();
    controls.update();
  }

  function applyVisibility() {
    if (!group) return;
    group.children.forEach((c) => {
      const k = c.userData.kind;
      if (k === 'concrete') { c.visible = flags.concrete; if (c.material && c.material.opacity !== undefined && !Array.isArray(c.material) && c.material.transparent) { c.material.opacity = flags.opacity; c.material.depthWrite = flags.opacity > 0.6; } }
      else if (k === 'main') c.visible = flags.main;
      else if (k === 'dist') c.visible = flags.dist;
      else if (k === 'top') c.visible = flags.top;
    });
  }

  function setEmpty(show, msg) {
    emptyEl.style.display = show ? 'flex' : 'none';
    if (msg) emptyTextEl.textContent = msg;
  }

  let lastId = null;
  function render() {
    if (!U.stageVisible('stair-3d-stage')) return;
    if (!ok()) { setEmpty(true, '3D view unavailable — Three.js could not be loaded (check your internet connection).'); return; }
    initScene();
    const st = state.getSelectedStair();
    if (!st) { clearGroup(); setEmpty(true, 'Select or create a staircase to preview it in 3D.'); return; }
    setEmpty(false);
    global.App.StairModel.normalizeStair(st);
    resize();
    clearGroup();
    try { build(st); } catch (e) { console.error(e); setEmpty(true, '3D build failed — see console.'); return; }
    applyVisibility();
    if (lastId !== st.id) { frame(); lastId = st.id; }
  }

  function init() {
    hostEl = document.getElementById('stair-3d-host');
    emptyEl = document.getElementById('stair-3d-empty');
    emptyTextEl = document.getElementById('stair-3d-empty-text');
    const bind = (id, key) => document.getElementById(id).addEventListener('change', (e) => { flags[key] = e.target.checked; applyVisibility(); });
    bind('s3-concrete', 'concrete'); bind('s3-main', 'main'); bind('s3-dist', 'dist'); bind('s3-top', 'top');
    document.getElementById('s3-rotate').addEventListener('change', (e) => { flags.rotate = e.target.checked; if (!flags.rotate && group) group.rotation.set(0, 0, 0); });
    document.getElementById('s3-opacity').addEventListener('input', (e) => { flags.opacity = Number(e.target.value) / 100; applyVisibility(); });
    document.getElementById('s3-reset').addEventListener('click', () => { if (group) group.rotation.set(0, 0, 0); frame(); });
    ['state:changed', 'stair:selected', 'module:changed', 'theme:changed'].forEach((ev) => bus.on(ev, render));
  }

  global.App = global.App || {};
  global.App.StairThreeD = { init, render };
})(window);
