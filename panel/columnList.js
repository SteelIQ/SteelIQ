/**
 * ColumnList — design-type schedule with linked physical model instances.
 * A schedule definition (C1) is shared by its instances (C1 - A1, C1 - B1).
 * Physical column geometry and instance-specific loads remain on the 3D model
 * element; the schedule definition owns the common section/reinforcement data.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const Toast = global.App.Toast;
  const expandedTypes = new Set();
  const linkingTypes = new Set();

  const listEl = () => document.getElementById('column-list');
  const searchInput = () => document.getElementById('column-search');
  const emptyEl = () => document.getElementById('column-list-empty');

  function iconSvg(name) {
    const icons = {
      copy: '<rect x="8" y="3" width="12" height="14" rx="2"/><path d="M4 8H3a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-1"/>',
      trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14"/>',
      chevron: '<path d="m9 18 6-6-6-6"/>',
      link: '<path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20.1l1.1-1.1"/>',
      locate: '<path d="M12 22s7-4.4 7-11a7 7 0 1 0-14 0c0 6.6 7 11 7 11Z"/><circle cx="12" cy="11" r="2.5"/>',
      unlink: '<path d="m3 3 18 18"/><path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0 0-7.1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 0 7.1"/>',
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function positionName(element) {
    return global.App.StructuralRegistry
      ? global.App.StructuralRegistry.gridPositionName(state.buildingModel, element)
      : '—';
  }

  function instanceName(definition, element) {
    return global.App.StructuralRegistry
      ? global.App.StructuralRegistry.instanceName(state.buildingModel, definition.name, element)
      : `${definition.name} - ${positionName(element)}`;
  }

  function storeyLabel(element) {
    const levels = state.buildingModel.storeys || [];
    const base = levels.find((level) => level.id === element.baseStoreyId);
    const top = levels.find((level) => level.id === element.topStoreyId);
    return `${base ? base.shortName : '?'} → ${top ? top.shortName : '?'}`;
  }

  function candidateLabel(element) {
    return `${positionName(element)} · ${storeyLabel(element)} · ${Number(element.width) || 0} × ${Number(element.depth) || 0} mm`;
  }

  function renderLinkControls(definition, candidates) {
    if (!linkingTypes.has(definition.id)) return '';
    const options = candidates.map((element) => `<option value="${escapeHtml(element.id)}">${escapeHtml(candidateLabel(element))}</option>`).join('');
    return `
      <div class="ci-link-controls" data-link-controls="${escapeHtml(definition.id)}">
        ${candidates.length ? `
          <select class="ci-link-select" data-link-select="${escapeHtml(definition.id)}" aria-label="Choose a 3D column to link">
            <option value="">Choose a 3D column…</option>${options}
          </select>
          <button class="ci-link-confirm" type="button" data-action="confirm-link" title="Link selected 3D column">Link</button>` : `
          <div class="ci-link-empty">No unlinked 3D columns. Add one in Building Modeler first.</div>`}
        <button class="ci-link-cancel" type="button" data-action="cancel-link">Cancel</button>
      </div>`;
  }

  function renderInstances(definition, linked) {
    const selectedId = state.selectedColumnInstanceId;
    const rows = linked.map((element) => {
      const selected = selectedId === element.id;
      return `
        <div class="ci-instance-row ${selected ? 'selected' : ''}" data-instance-id="${escapeHtml(element.id)}">
          <button class="ci-instance-select" type="button" data-action="select-instance" data-element-id="${escapeHtml(element.id)}" title="Select this column instance">
            <span class="ci-instance-icon">▥</span>
            <span class="ci-instance-main">
              <strong>${escapeHtml(instanceName(definition, element))}</strong>
              <small>${escapeHtml(storeyLabel(element))} · ${Number(element.width) || 0} × ${Number(element.depth) || 0} mm</small>
            </span>
            <span class="ci-instance-status">${selected ? 'Selected' : 'Linked'}</span>
          </button>
          <div class="ci-instance-actions">
            <button class="ci-action-btn" type="button" data-action="show-in-model" data-element-id="${escapeHtml(element.id)}" title="Show in Building Modeler">${iconSvg('locate')}</button>
            <button class="ci-action-btn danger" type="button" data-action="unlink-instance" data-element-id="${escapeHtml(element.id)}" title="Unlink from this type">${iconSvg('unlink')}</button>
          </div>
        </div>`;
    }).join('');
    return rows || '<div class="ci-instance-empty">No 3D column instances linked to this type yet.</div>';
  }

  function render() {
    const definitions = state.getFilteredColumns();
    const ul = listEl();
    if (!ul) return;
    ul.innerHTML = '';
    if (emptyEl()) emptyEl().style.display = definitions.length ? 'none' : 'block';

    definitions.forEach((definition) => {
      const linked = state.getColumnInstances(definition.id);
      const candidates = state.getUnlinkedBuildingColumns();
      const searching = !!(state.searchTerm && state.searchTerm.trim());
      const expanded = expandedTypes.has(definition.id) || (searching && linked.length > 0);
      const li = document.createElement('li');
      li.className = 'column-item' + (definition.id === state.selectedId ? ' selected' : '');
      li.dataset.id = definition.id;
      li.innerHTML = `
        <div class="ci-type-row schedule-type-row">
          <button class="ci-expand schedule-expand ${expanded ? 'expanded' : ''}" type="button" data-action="toggle-instances" aria-label="${expanded ? 'Hide' : 'Show'} linked columns" aria-expanded="${expanded}">${iconSvg('chevron')}</button>
          <span class="swatch schedule-swatch" style="background:${escapeHtml(definition.swatch || '#8893a5')}"></span>
          <div class="ci-main schedule-main">
            <input class="ci-name" value="${escapeHtml(definition.name)}" readonly spellcheck="false" aria-label="Column schedule type name" />
            <div class="ci-meta">${escapeHtml((global.App.ColumnTypes[definition.type] || {}).label || definition.type)} · ${escapeHtml(definition.story || 'No story set')}</div>
          </div>
          <span class="ci-qty schedule-qty" title="Linked physical column instances">${linked.length}/${Number(definition.quantity) || 0}</span>
          <div class="ci-actions schedule-actions">
            <button class="ci-link-type" type="button" data-action="link-type" title="Link an existing 3D column">${iconSvg('link')}<span>Link 3D</span></button>
            <button class="ci-action-btn" type="button" data-action="duplicate" title="Duplicate schedule type">${iconSvg('copy')}</button>
            <button class="ci-action-btn danger" type="button" data-action="delete" title="Delete schedule type">${iconSvg('trash')}</button>
          </div>
        </div>
        <div class="ci-instance-panel" ${expanded ? '' : 'hidden'}>
          <div class="ci-instance-heading"><span>MODEL INSTANCES</span><span>${linked.length} linked</span></div>
          <div class="ci-instance-list">${renderInstances(definition, linked)}</div>
          ${renderLinkControls(definition, candidates)}
        </div>`
      ul.appendChild(li);
    });
  }

  function handleListClick(event) {
    const item = event.target.closest('.column-item');
    if (!item) return;
    const id = item.dataset.id;
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) {
      if (event.target.closest('.ci-name')) state.selectColumn(id);
      else if (!event.target.closest('.ci-instance-panel')) state.selectColumn(id);
      return;
    }

    const action = actionButton.dataset.action;
    if (action === 'toggle-instances') {
      if (expandedTypes.has(id)) expandedTypes.delete(id); else expandedTypes.add(id);
      render();
      return;
    }
    if (action === 'link-type') {
      expandedTypes.add(id);
      if (linkingTypes.has(id)) linkingTypes.delete(id); else linkingTypes.add(id);
      state.selectColumn(id);
      render();
      return;
    }
    if (action === 'cancel-link') {
      linkingTypes.delete(id);
      render();
      return;
    }
    if (action === 'confirm-link') {
      const select = Array.from(item.querySelectorAll('[data-link-select]')).find((node) => node.dataset.linkSelect === id);
      const physicalId = select ? select.value : '';
      if (!physicalId) { Toast.show('Choose a 3D column to link.', { danger: true }); return; }
      try {
        const element = state.linkBuildingColumn(id, physicalId);
        linkingTypes.delete(id);
        expandedTypes.add(id);
        const pos = positionName(element);
        Toast.show(`Linked ${item.querySelector('.ci-name').value} - ${pos}`);
      } catch (error) {
        Toast.show(error.message || 'Could not link this column.', { danger: true });
      }
      render();
      return;
    }
    if (action === 'select-instance') {
      state.selectColumnInstance(id, actionButton.dataset.elementId);
      return;
    }
    if (action === 'show-in-model') {
      state.selectColumnInstance(id, actionButton.dataset.elementId);
      state.selectBuildingElement(actionButton.dataset.elementId);
      state.setModule('building');
      if (global.App.BuildingWorkspace) global.App.BuildingWorkspace.render();
      if (global.App.BuildingViewport) global.requestAnimationFrame(() => global.App.BuildingViewport.activate());
      return;
    }
    if (action === 'unlink-instance') {
      const physicalId = actionButton.dataset.elementId;
      const element = state.buildingModel.physicalElements.find((candidate) => candidate.id === physicalId);
      if (element && confirm(`Unlink ${instanceName(state.getColumn(id), element)} from ${state.getColumn(id).name}? The 3D geometry will remain in the model.`)) {
        state.unlinkBuildingColumn(id, physicalId);
        Toast.show('3D column unlinked; physical geometry was retained.');
      }
      return;
    }
    if (action === 'duplicate') {
      const copy = state.duplicateColumn(id);
      if (copy) Toast.show(`Duplicated as ${copy.name}`);
      return;
    }
    if (action === 'delete') {
      const definition = state.getColumn(id);
      const linkedCount = state.getColumnInstances(id).length;
      const message = linkedCount
        ? `Delete schedule type "${definition.name}"? Its ${linkedCount} linked 3D column(s) will remain in the model but become unassigned.`
        : `Delete column "${definition.name}"? This cannot be undone via the UI, but Ctrl+Z will restore it.`;
      if (definition && confirm(message)) {
        state.deleteColumn(id);
        Toast.show(`Deleted ${definition.name}`, { danger: true });
      }
    }
  }

  function handleDoubleClick(event) {
    const input = event.target.closest('.ci-name');
    if (!input) return;
    input.removeAttribute('readonly');
    input.focus();
    input.select();
  }

  function commitRename(event) {
    const input = event.target.closest('.ci-name');
    if (!input) return;
    const item = input.closest('.column-item');
    const id = item.dataset.id;
    const value = input.value.trim();
    input.setAttribute('readonly', 'true');
    if (!value) { render(); return; }
    state.updateColumn(id, { name: value });
  }

  function init() {
    listEl().addEventListener('click', handleListClick);
    listEl().addEventListener('dblclick', handleDoubleClick);
    listEl().addEventListener('focusout', (event) => { if (event.target.classList.contains('ci-name')) commitRename(event); });
    listEl().addEventListener('keydown', (event) => {
      if (event.target.classList.contains('ci-name') && event.key === 'Enter') event.target.blur();
    });

    let searchDebounce = null;
    searchInput().addEventListener('input', (event) => {
      const value = event.target.value;
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => state.setSearch(value), 120);
    });

    document.getElementById('btn-add-column').addEventListener('click', () => {
      const column = state.addColumn();
      Toast.show(`Added ${column.name}`);
    });

    bus.on('state:changed', render);
    bus.on('state:loaded', render);
    bus.on('state:selected', render);
    bus.on('state:search', render);
    bus.on('building:changed', render);
    bus.on('column:instance-selected', render);
    render();
  }

  global.App = global.App || {};
  global.App.ColumnList = { init, render };
})(window);
