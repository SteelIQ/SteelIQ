/**
 * Toolbar
 * -----------------------------------------------------------------------
 * Wires the top toolbar: project lifecycle, New/Duplicate/Delete member,
 * Undo/Redo, JSON import/export, design-code selector (stored on the project — Phase 6's
 * formula engine will read it), theme toggle, and the roadmap modal.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const Toast = global.App.Toast;

  function refreshActionButtons() {
    const selected = state.activeModule === 'building'
      ? (state.buildingModel.physicalElements || []).some((item) => item.id === state.buildingModel.selectedElementId)
      : state.activeModule === 'stair' ? !!state.getSelectedStair()
      : state.activeModule === 'beam' ? !!state.getSelectedBeam()
      : state.activeModule === 'footing' ? !!state.getSelectedFooting()
      : state.activeModule === 'slab' ? !!state.getSelectedSlab()
      : state.activeModule === 'wall' ? !!state.getSelectedWall()
      : !!state.getSelected();
    ['btn-duplicate', 'btn-delete'].forEach((id) => {
      const button = document.getElementById(id);
      if (button) button.disabled = !selected;
    });
  }

  function refreshUndoRedoButtons() {
    document.getElementById('btn-undo').disabled = !state.canUndo();
    document.getElementById('btn-redo').disabled = !state.canRedo();
    refreshActionButtons();
  }

  function triggerDownload(filename, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function handleExport() {
    const json = state.exportJSON();
    const name = (state.project.name || 'project').replace(/[^a-z0-9\-_]+/gi, '_');
    triggerDownload(`${name}_bbs_project.json`, json);
    Toast.show('Project exported as JSON');
  }

  function handleImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state.importJSON(reader.result);
          Toast.show('Project imported');
        } catch (err) {
          Toast.show('Import failed: ' + err.message, { danger: true });
        }
      };
      reader.readAsText(file);
    });
    input.click();
  }

  let projectDialogMode = null;
  let selectedTemplateId = 'residential-apartment-g5';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function showProjectDialog(mode) {
    projectDialogMode = mode;
    const modal = document.getElementById('project-modal');
    const title = document.getElementById('project-modal-title');
    const subtitle = document.getElementById('project-modal-subtitle');
    const body = document.getElementById('project-modal-body');
    const footer = document.getElementById('project-modal-footer');
    if (!modal || !body || !footer) return;

    if (mode === 'new') {
      title.textContent = 'Create New Project';
      subtitle.textContent = 'Start with a clean structural project and configure the building from the beginning.';
      const currentName = (state.project && state.project.name) || '';
      const nextName = currentName && currentName !== 'Untitled Project' ? `${currentName} — New` : 'New Structural Project';
      body.innerHTML = `
        <div class="project-modal-body">
          <div class="project-dialog-field"><label for="project-new-name">Project name</label><input id="project-new-name" type="text" maxlength="100" value="${escapeHtml(nextName)}" autocomplete="off" required></div>
          <div class="project-dialog-field"><label for="project-new-code">Design code</label><select id="project-new-code">${global.App.DESIGN_CODES.map((code) => `<option value="${escapeHtml(code)}" ${code === state.project.designCode ? 'selected' : ''}>${escapeHtml(code)}</option>`).join('')}</select></div>
          <div class="project-dialog-note">This replaces the current project in this browser, including its column and staircase schedules and Building Modeler geometry. Export the current project first if you need to keep a copy.</div>
        </div>`;
      footer.innerHTML = '<span class="project-modal-warning">The new project starts with default grids and levels.</span><button class="btn" type="button" id="project-modal-cancel">Cancel</button><button class="btn btn-primary" type="button" id="project-modal-confirm">Create New Project</button>';
    } else {
      title.textContent = 'Load Building Template';
      subtitle.textContent = 'Choose a data-rich starter model with editable schedules for all structural modules and a populated physical building model.';
      const templates = global.App.ProjectTemplates.list();
      if (!templates.some((item) => item.id === selectedTemplateId)) selectedTemplateId = templates[0].id;
      body.innerHTML = `
        <div class="project-template-grid" role="group" aria-label="Building templates">
          ${templates.map((item) => `
            <button type="button" class="project-template-card" data-template-id="${escapeHtml(item.id)}" aria-pressed="${item.id === selectedTemplateId ? 'true' : 'false'}">
              <span class="project-template-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 20h18M5 20V8l7-4 7 4v12M9 20v-6h6v6M8 10h.01M12 10h.01M16 10h.01"/></svg></span>
              <span class="project-template-category">${escapeHtml(item.category)}</span>
              <span class="project-template-name">${escapeHtml(item.name)}</span>
              <span class="project-template-description">${escapeHtml(item.description)}</span>
              <span class="project-template-metrics">${escapeHtml(item.metrics)}</span>
            </button>`).join('')}
        </div>
        <div class="project-dialog-field project-template-name-field"><label for="project-template-name">Project name</label><input id="project-template-name" type="text" maxlength="100" value="${escapeHtml((templates.find((item) => item.id === selectedTemplateId) || templates[0]).name)}" autocomplete="off" required></div>
        <div class="project-dialog-note">Loading a template replaces the current project in this browser. Export the current project first if you need to keep a copy. All template dimensions are illustrative starting values and must be reviewed for your actual design.</div>`;
      footer.innerHTML = '<span class="project-modal-warning">Templates are editable starting models, not design approvals.</span><button class="btn" type="button" id="project-modal-cancel">Cancel</button><button class="btn btn-primary" type="button" id="project-modal-confirm">Load Template</button>';
    }

    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
    const focusTarget = mode === 'new' ? document.getElementById('project-new-name') : document.getElementById('project-template-name');
    if (focusTarget) focusTarget.focus();
  }

  function closeProjectDialog() {
    const modal = document.getElementById('project-modal');
    if (modal) {
      modal.style.display = 'none';
      modal.setAttribute('aria-hidden', 'true');
    }
    projectDialogMode = null;
  }

  function confirmProjectDialog() {
    try {
      if (projectDialogMode === 'new') {
        const name = document.getElementById('project-new-name').value.trim();
        const designCode = document.getElementById('project-new-code').value;
        if (!name) throw new Error('Enter a project name.');
        state.createNewProject({ project: { name, designCode } });
        Toast.show(`Created project: ${name}`);
      } else if (projectDialogMode === 'template') {
        const name = document.getElementById('project-template-name').value.trim();
        if (!name) throw new Error('Enter a project name.');
        const projectData = global.App.ProjectTemplates.create(selectedTemplateId, name);
        state.createNewProject(projectData);
        Toast.show(`Loaded ${name} template`);
      }
      const codeSelect = document.getElementById('select-design-code');
      if (codeSelect) codeSelect.value = state.project.designCode;
      closeProjectDialog();
    } catch (error) {
      Toast.show(error.message || 'Could not create the project.', { danger: true });
    }
  }

  function openRoadmap() {
    document.getElementById('roadmap-modal').style.display = 'flex';
  }
  function closeRoadmap() {
    document.getElementById('roadmap-modal').style.display = 'none';
  }

  function init() {
    const inStair = () => state.activeModule === 'stair';

    document.getElementById('btn-new-column').addEventListener('click', () => {
      if (state.activeModule === 'building') { global.App.BuildingWorkspace.setBuildingTab('model'); global.App.BuildingWorkspace.setBuildingWorkstation('create'); global.App.BuildingWorkspace.setTool('column'); Toast.show('Column tool active — click a grid point in the 3D viewport'); return; }
      if (inStair()) { const st = state.addStair(); Toast.show(`Added ${st.name}`); return; }
      if (state.activeModule === 'beam') { const beam = state.addBeam(); Toast.show(`Added ${beam.name}`); return; }
      if (state.activeModule === 'footing') { const footing = state.addFooting(); Toast.show(`Added ${footing.name}`); return; }
      if (state.activeModule === 'slab') { const slab = state.addSlab(); Toast.show(`Added ${slab.name}`); return; }
      if (state.activeModule === 'wall') { const wall = state.addWall(); Toast.show(`Added ${wall.name}`); return; }
      const col = state.addColumn();
      Toast.show(`Added ${col.name}`);
    });

    document.getElementById('btn-duplicate').addEventListener('click', () => {
      if (state.activeModule === 'building') { global.App.BuildingWorkspace.duplicateSelected(); return; }
      if (inStair()) {
        if (!state.selectedStairId) return;
        const c = state.duplicateStair(state.selectedStairId);
        if (c) Toast.show(`Duplicated as ${c.name}`);
        return;
      }
      if (state.activeModule === 'beam') { if (!state.selectedBeamId) return; const copy = state.duplicateBeam(state.selectedBeamId); if (copy) Toast.show(`Duplicated as ${copy.name}`); return; }
      if (state.activeModule === 'footing') { if (!state.selectedFootingId) return; const copy = state.duplicateFooting(state.selectedFootingId); if (copy) Toast.show(`Duplicated as ${copy.name}`); return; }
      if (state.activeModule === 'slab') { if (!state.selectedSlabId) return; const copy = state.duplicateSlab(state.selectedSlabId); if (copy) Toast.show(`Duplicated as ${copy.name}`); return; }
      if (state.activeModule === 'wall') { if (!state.selectedWallId) return; const copy = state.duplicateWall(state.selectedWallId); if (copy) Toast.show(`Duplicated as ${copy.name}`); return; }
      if (!state.selectedId) return;
      const copy = state.duplicateColumn(state.selectedId);
      if (copy) Toast.show(`Duplicated as ${copy.name}`);
    });

    document.getElementById('btn-delete').addEventListener('click', () => {
      if (state.activeModule === 'building') {
        const id = state.buildingModel.selectedElementId;
        const element = state.buildingModel.physicalElements.find((e) => e.id === id);
        if (element && confirm(`Delete ${element.name} from the building model?`)) state.deleteBuildingElement(id);
        return;
      }
      if (state.activeModule === 'beam') { const beam = state.getSelectedBeam(); if (beam && confirm(`Delete beam type \"${beam.name}\"?`)) state.deleteBeam(beam.id); return; }
      if (state.activeModule === 'footing') { const footing = state.getSelectedFooting(); if (footing && confirm(`Delete footing type \"${footing.name}\"?`)) state.deleteFooting(footing.id); return; }
      if (state.activeModule === 'slab') { const slab = state.getSelectedSlab(); if (slab && confirm(`Delete slab type \"${slab.name}\"?`)) state.deleteSlab(slab.id); return; }
      if (state.activeModule === 'wall') { const wall = state.getSelectedWall(); if (wall && confirm(`Delete RCC wall type \"${wall.name}\"?`)) state.deleteWall(wall.id); return; }
      if (inStair()) {
        const st = state.getSelectedStair();
        if (st && confirm(`Delete staircase "${st.name}"?`)) state.deleteStair(st.id);
        return;
      }
      const col = state.getSelected();
      if (!col) return;
      if (confirm(`Delete column "${col.name}"?`)) state.deleteColumn(col.id);
    });

    document.getElementById('btn-undo').addEventListener('click', () => state.undo());
    document.getElementById('btn-redo').addEventListener('click', () => state.redo());

    document.getElementById('btn-new-project').addEventListener('click', () => showProjectDialog('new'));
    document.getElementById('btn-load-template').addEventListener('click', () => showProjectDialog('template'));
    document.getElementById('btn-export').addEventListener('click', handleExport);
    document.getElementById('btn-import').addEventListener('click', handleImport);

    document.getElementById('project-modal-close').addEventListener('click', closeProjectDialog);
    document.getElementById('project-modal').addEventListener('click', (event) => {
      if (event.target.id === 'project-modal') closeProjectDialog();
      const card = event.target.closest('[data-template-id]');
      if (card) {
        selectedTemplateId = card.dataset.templateId;
        document.querySelectorAll('.project-template-card').forEach((item) => item.setAttribute('aria-pressed', item === card ? 'true' : 'false'));
        const template = global.App.ProjectTemplates.list().find((item) => item.id === selectedTemplateId);
        const nameInput = document.getElementById('project-template-name');
        if (nameInput && template) nameInput.value = template.name;
      }
      if (event.target.closest('#project-modal-cancel')) closeProjectDialog();
      if (event.target.closest('#project-modal-confirm')) confirmProjectDialog();
    });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && projectDialogMode) closeProjectDialog();
    });

    document.getElementById('btn-theme').addEventListener('click', () => global.App.Theme.toggle());

    const codeSelect = document.getElementById('select-design-code');
    global.App.DESIGN_CODES.forEach((code) => {
      const opt = document.createElement('option');
      opt.value = code; opt.textContent = code;
      codeSelect.appendChild(opt);
    });
    codeSelect.value = state.project.designCode;
    codeSelect.addEventListener('change', () => {
      state.project.designCode = codeSelect.value;
      state._scheduleSave();
      Toast.show(`Project design code set to ${codeSelect.value}`);
    });

    ['state:changed', 'state:loaded', 'module:changed', 'building:selected', 'column:selected', 'stair:selected', 'beam:selected', 'footing:selected', 'slab:selected', 'wall:selected', 'column:instance-selected', 'stair:instance-selected', 'beam:instance-selected', 'footing:instance-selected', 'slab:instance-selected', 'wall:instance-selected'].forEach((eventName) => bus.on(eventName, refreshUndoRedoButtons));
    refreshUndoRedoButtons();

    document.getElementById('btn-roadmap').addEventListener('click', openRoadmap);
    document.getElementById('roadmap-close').addEventListener('click', closeRoadmap);
    document.getElementById('roadmap-modal').addEventListener('click', (e) => {
      if (e.target.id === 'roadmap-modal') closeRoadmap();
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); state.undo(); }
      else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); state.redo(); }
      else if (e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (state.activeModule === 'building') global.App.BuildingWorkspace.duplicateSelected();
        else if (state.activeModule === 'stair') { if (state.selectedStairId) state.duplicateStair(state.selectedStairId); }
        else if (state.activeModule === 'beam') { if (state.selectedBeamId) state.duplicateBeam(state.selectedBeamId); }
        else if (state.activeModule === 'footing') { if (state.selectedFootingId) state.duplicateFooting(state.selectedFootingId); }
        else if (state.activeModule === 'slab') { if (state.selectedSlabId) state.duplicateSlab(state.selectedSlabId); }
        else if (state.activeModule === 'wall') { if (state.selectedWallId) state.duplicateWall(state.selectedWallId); }
        else if (state.selectedId) state.duplicateColumn(state.selectedId);
      }
      else if (e.key.toLowerCase() === 's') { e.preventDefault(); Toast.show('Autosave is already on — nothing to do'); }
    });

    bus.on('state:changed', refreshUndoRedoButtons);
    bus.on('state:loaded', refreshUndoRedoButtons);
    refreshUndoRedoButtons();
  }

  global.App = global.App || {};
  global.App.Toolbar = { init };
})(window);
