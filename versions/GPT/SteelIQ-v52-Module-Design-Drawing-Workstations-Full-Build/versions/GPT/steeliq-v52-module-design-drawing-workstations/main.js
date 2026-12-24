/**
 * main.js
 * -----------------------------------------------------------------------
 * Boot sequence. Order matters only in that state must load before UI
 * modules render against it. Every module below is independent and
 * listens to App.bus — this file's only job is "load, then wire".
 */
(function () {
  'use strict';

  function wireResponsivePanels() {
    const body = document.getElementById('body');
    const leftToggle = document.getElementById('btn-toggle-left-panel');
    const rightToggle = document.getElementById('btn-toggle-right-panel');
    if (!body || !leftToggle || !rightToggle) return;

    const isCompact = () => window.matchMedia('(max-width: 1120px)').matches;
    const syncButtons = () => {
      leftToggle.setAttribute('aria-expanded', body.classList.contains('mobile-left-open') ? 'true' : 'false');
      rightToggle.setAttribute('aria-expanded', body.classList.contains('mobile-right-open') ? 'true' : 'false');
    };
    const close = () => {
      body.classList.remove('mobile-left-open', 'mobile-right-open');
      syncButtons();
    };
    const open = (side) => {
      if (!isCompact()) return;
      body.classList.toggle('mobile-left-open', side === 'left');
      body.classList.toggle('mobile-right-open', side === 'right');
      syncButtons();
    };

    leftToggle.addEventListener('click', () => {
      const next = !body.classList.contains('mobile-left-open');
      if (next) open('left'); else close();
    });
    rightToggle.addEventListener('click', () => {
      const next = !body.classList.contains('mobile-right-open');
      if (next) open('right'); else close();
    });
    body.addEventListener('click', (event) => {
      if (!isCompact()) return;
      const insidePanel = event.target.closest('#panel-left, #panel-right');
      const toggle = event.target.closest('#btn-toggle-left-panel, #btn-toggle-right-panel');
      const rail = event.target.closest('#nav-rail .rail-btn');
      if (rail || (!insidePanel && !toggle && (body.classList.contains('mobile-left-open') || body.classList.contains('mobile-right-open')))) close();
    });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
    window.addEventListener('resize', () => { if (!isCompact()) close(); });
    syncButtons();
  }

  function wireWorkspaceTabs() {
    const stages = {
      'cross-section': document.getElementById('canvas-stage'),
      'calculations': document.getElementById('calc-stage'),
      'load-analysis': document.getElementById('load-analysis-stage'),
      'bbs': document.getElementById('bbs-stage'),
      'report': document.getElementById('report-stage'),
      '3d-view': document.getElementById('threeD-stage'),
    };
    const csWorkstations = document.getElementById('cs-workstations');

    function setCrossSectionChrome(isCs) {
      if (csWorkstations) csWorkstations.hidden = !isCs;
    }

    document.querySelectorAll('.ws-tab[data-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        if (tab.dataset.locked) {
          App.Toast.show(`${tab.textContent.trim()} arrives in ${tab.dataset.locked}`);
          return;
        }
        document.querySelectorAll('.ws-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        Object.keys(stages).forEach((key) => {
          if (stages[key]) stages[key].style.display = (key === tab.dataset.tab) ? '' : 'none';
        });
        setCrossSectionChrome(tab.dataset.tab === 'cross-section');
        if (tab.dataset.tab === 'calculations') App.CalcPanel.render();
        if (tab.dataset.tab === 'load-analysis') App.LoadAnalysisPanel.render();
        if (tab.dataset.tab === 'bbs') App.BbsPanel.render();
        if (tab.dataset.tab === 'report') App.ReportPanel.render();
        if (tab.dataset.tab === '3d-view') App.ThreeDView.render();
      });
    });

    // Initial state: Cross-Section is the default active tab
    setCrossSectionChrome(true);
  }

  function renderRoadmap() {
    const phases = [
      { title: 'Architecture & folder structure', desc: 'core/, models/, ui/ — modular, dependency-free, offline.', state: 'done' },
      { title: 'Modern UI & layout', desc: 'Toolbar, nav rail, resizable panels, status bar, dark/light.', state: 'done' },
      { title: 'Project / column management', desc: 'CRUD, quantity, search, duplicate, undo/redo, autosave, JSON import/export.', state: 'done' },
      { title: 'SVG cross-section visualization engine', desc: 'Real bar placement geometry, mark leaders, spacing/dimension callouts, hover/selection, SVG/PNG export.', state: 'done' },
      { title: 'Reinforcement placement system', desc: 'Drag/drop, snap-to-ring, grid snap, symmetric drag, mirror/rotate/reset — overriding Phase 4\'s automatic placement.', state: 'done' },
      { title: 'Structural calculation engine', desc: 'Gross/steel area, steel %, spacing checks, concrete/steel volumes and weights, safety checks, project totals — per selected design code.', state: 'done' },
      { title: 'Development length, lap length, anchorage, BBS', desc: 'Ld/lap per IS 456 bond-stress method, hook length, bend deduction, real BBS cutting length, IS 13920 no-lap zone.', state: 'done' },
      { title: 'PDF & Excel export', desc: 'Themed per-column PDF pages (drawing, tables, checks) + full project summary; one Excel sheet per column + a summary sheet.', state: 'done' },
      { title: 'Final polish, testing, optimization', desc: 'Fixed a real inset-geometry inversion bug, input validation clamps, an in-repo Node test suite, accessibility labels, search debounce.', state: 'done' },
      { title: 'Staircase module', desc: 'Dog-legged, quarter-turn and straight waist-slab stairs: geometry engine, exact load statics (SFD/BMD), IS 456 flexure / shear / deflection / anchorage design, bent-bar BBS, drawing (section + plan), calculations, PDF/Excel report and 3D view — with its own seven workstations.', state: 'done' },
      { title: 'Load Analysis engine (Phases A–E)', desc: 'Section properties (centroid/I/Z/orientation), member conditions (K-factors, slenderness), load combinations per code, full P-M interaction diagram, shear/tie/confinement checks, BBS integration — plus the Load Analysis workspace tab, diagram, and PDF export.', state: 'done' },
      { title: 'Building Modeler foundation', desc: 'Versioned unified model, interactive 3D and CAD-grid 2D plan workstations, project templates, shape-accurate physical profiles, editable grid dimensions, structural registry and element connectivity.', state: 'done' },
      { title: 'Beam Design & Detailing', desc: 'Shared beam sections and physical-instance links, 1D FE analysis, IS 456 flexure/shear checks, CAD-grid elevation with support/reaction/SFD/BMD/deflection SVGs, detailed zone-based BBS and printable reports.', state: 'done' },
      { title: 'Global building analysis & load transfer', desc: '3D frame/shell analysis, slab-to-beam distribution, beam-column load transfer, diaphragms, support conditions, global combinations and verified result transfer into member design.', state: 'current' },
    ];
    const el = document.getElementById('roadmap-list');
    el.innerHTML = phases.map((p, i) => `
      <div class="roadmap-item ${p.state === 'done' ? 'done' : p.state === 'next' ? 'current' : ''}">
        <div class="roadmap-check">${p.state === 'done' ? checkIcon() : (i + 1)}</div>
        <div class="roadmap-text"><strong>Phase ${i + 1}: ${p.title}</strong><span>${p.desc}</span></div>
      </div>
    `).join('');
  }

  function checkIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
  }

  document.addEventListener('DOMContentLoaded', () => {
    wireResponsivePanels();
    App.Theme.init();
    App.state.load();

    App.Panels.init();
    App.ColumnList.init();
    App.PropertiesPanel.init();
    App.Toolbar.init();
    App.StatusBar.init();
    App.Canvas.init();
    App.CalcPanel.init();
    App.LoadAnalysisPanel.init();
    App.BbsPanel.init();
    App.ReportPanel.init();
    App.ThreeDView.init();

    // Staircase module
    App.StairList.init();
    App.StairProperties.init();
    App.StairCanvas.init();
    App.StairCalcPanel.init();
    App.StairDesignPanel.init();
    App.StairBbsPanel.init();
    App.StairReportPanel.init();
    App.StairThreeD.init();
    App.StairWorkspace.init();
    App.BuildingWorkspace.init();

    // Beam design and detailing module
    App.BeamList.init();
    App.BeamProperties.init();
    App.BeamWorkspace.init();

    // Footing design, geotechnical checks, drawings and reinforcement schedule
    App.FootingList.init();
    App.FootingProperties.init();
    App.FootingWorkspace.init();

    // Slab panel analysis, reinforcement, CAD drawings and BBS.
    App.SlabList.init();
    App.SlabProperties.init();
    App.SlabWorkspace.init();

    // RCC structural wall design, CAD drawings, BBS and 3D reinforcement model.
    App.WallList.init();
    App.WallProperties.init();
    App.WallWorkspace.init();

    wireWorkspaceTabs();
    if (App.ModulePanelViews) App.ModulePanelViews.init();
    App.ModuleSwitch.init();
    renderRoadmap();

    App.Toast.show('Project loaded — autosaving to this browser');
  });
})();