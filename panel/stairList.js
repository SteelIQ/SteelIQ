/**
 * StairList — left panel in Staircase mode: search, add, select, rename
 * (double-click), duplicate, delete. Mirrors panel/columnList.js.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const { escapeHtml } = global.App.StairUI;

  const listEl = () => document.getElementById('stair-list');
  const emptyEl = () => document.getElementById('stair-list-empty');
  const expandedStairs = new Set();

  function icon(name) {
    const icons = {
      copy: '<path d="M8 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M4 9H3a1 1 0 0 0-1 1v9a2 2 0 0 0 2 2h9a1 1 0 0 0 1-1v-1"/>',
      chevron: '<path d="m9 18 6-6-6-6"/>',
      trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14"/>',
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  }

  function render() {
    const ul = listEl();
    if (!ul) return;
    const stairs = state.getFilteredStairs();
    const unlinked = state.getUnlinkedBuildingStairs();
    ul.innerHTML = '';
    emptyEl().style.display = stairs.length ? 'none' : 'block';
    stairs.forEach((st) => {
      let status = 'ok';
      try { status = global.App.StairCalc.summary(st).status; } catch (e) { status = 'warning'; }
      const linked = state.getStairInstances(st.id);
      const li = document.createElement('li');
      li.className = 'column-item stair-schedule-item' + (st.id === state.selectedStairId ? ' selected' : '');
      li.dataset.id = st.id;
      const expanded = expandedStairs.has(st.id);
      li.innerHTML = `
        <div class="stair-schedule-head schedule-type-row">
          <button type="button" class="ci-expand schedule-expand ${expanded ? 'expanded' : ''}" data-action="toggle-instances" aria-label="${expanded ? 'Collapse' : 'Expand'} physical staircases" aria-expanded="${expanded}">${icon('chevron')}</button>
          <span class="swatch schedule-swatch" style="background:${escapeHtml(st.swatch || '#8893a5')}"></span>
          <div class="ci-main schedule-main">
            <input class="ci-name" value="${escapeHtml(st.name)}" readonly spellcheck="false" />
            <div class="ci-meta"><span class="stair-status-dot ${status}" title="${status}"></span>${global.App.StairTypes[st.type].label} · ${escapeHtml(st.story || 'No story set')}</div>
          </div>
          <span class="ci-qty schedule-qty" title="Scheduled quantity">×${Number(st.quantity) || 0}</span>
          <div class="ci-actions schedule-actions">
            <button type="button" class="ci-action-btn" data-action="duplicate" title="Duplicate">${icon('copy')}</button>
            <button type="button" class="ci-action-btn danger" data-action="delete" title="Delete">${icon('trash')}</button>
          </div>
        </div>
        <div class="stair-instance-panel" ${expanded ? '' : 'hidden'}>
          <div class="stair-instance-heading"><span>PHYSICAL MODEL INSTANCES</span><strong>${linked.length} LINKED</strong></div>
          <div class="stair-instance-list">
            ${linked.length ? linked.map((element) => {
              const base = (state.buildingModel.storeys || []).find((level) => level.id === element.baseStoreyId);
              const top = (state.buildingModel.storeys || []).find((level) => level.id === element.topStoreyId);
              const selected = state.selectedStairInstanceId === element.id;
              const label = `${(base && base.shortName) || '?'} → ${(top && top.shortName) || '?'}`;
              return `<div class="stair-instance-row ${selected ? 'selected' : ''}">
                <button type="button" class="stair-instance-select" data-stair-instance-id="${escapeHtml(element.id)}" title="Select this physical staircase">
                  <span class="stair-instance-symbol">⌁</span><span class="stair-instance-main"><strong>${escapeHtml(element.name)}</strong><small>${escapeHtml(label)} · ${Math.round(Number(element.x)||0)}, ${Math.round(Number(element.y)||0)} mm</small></span>
                </button>
                <button type="button" class="ci-action-btn" data-show-stair-model="${escapeHtml(element.id)}" title="Locate in Building Modeler">${icon('copy')}</button>
              </div>`;
            }).join('') : '<div class="stair-instance-empty">No physical staircases linked to this schedule yet.</div>'}
          </div>
          ${unlinked.length ? `<div class="stair-link-row"><select class="stair-link-select" aria-label="Choose unlinked physical staircase"><option value="">Link a physical staircase…</option>${unlinked.map((element) => `<option value="${escapeHtml(element.id)}">${escapeHtml(element.name)}</option>`).join('')}</select><button type="button" class="stair-link-button" data-link-stair="${escapeHtml(st.id)}">Link</button></div>` : ''}
        </div>`;
      ul.appendChild(li);
    });
  }

  function onClick(e) {
    const instanceButton = e.target.closest('[data-stair-instance-id]');
    if (instanceButton) {
      const item = instanceButton.closest('.column-item');
      state.selectStairInstance(item && item.dataset.id, instanceButton.dataset.stairInstanceId);
      return;
    }
    const showModelButton = e.target.closest('[data-show-stair-model]');
    if (showModelButton) {
      const physicalId = showModelButton.dataset.showStairModel;
      const element = (state.buildingModel.physicalElements || []).find((item) => item.id === physicalId);
      if (element && element.designLinks && element.designLinks.stair) {
        state.selectStairInstance(element.designLinks.stair, physicalId);
        state.setModule('building');
      }
      return;
    }
    const linkButton = e.target.closest('[data-link-stair]');
    if (linkButton) {
      const item = linkButton.closest('.column-item');
      const select = item && item.querySelector('.stair-link-select');
      if (!select || !select.value) { global.App.Toast.show('Choose an unlinked physical staircase first.', { danger: true }); return; }
      try {
        state.linkBuildingStair(linkButton.dataset.linkStair, select.value);
        global.App.Toast.show('Physical staircase linked to the selected design schedule.');
      } catch (error) {
        global.App.Toast.show(error.message || 'Staircase could not be linked.', { danger: true });
      }
      return;
    }
    const item = e.target.closest('.column-item');
    if (!item) return;
    const id = item.dataset.id;
    const btn = e.target.closest('[data-action]');
    if (btn) {
      if (btn.dataset.action === 'toggle-instances') {
        if (expandedStairs.has(id)) expandedStairs.delete(id); else expandedStairs.add(id);
        render();
        return;
      }
      if (btn.dataset.action === 'duplicate') {
        const c = state.duplicateStair(id);
        if (c) global.App.Toast.show(`Duplicated as ${c.name}`);
      } else {
        const st = state.getStair(id);
        if (st && confirm(`Delete staircase "${st.name}"? Ctrl+Z will restore it.`)) {
          state.deleteStair(id);
          global.App.Toast.show(`Deleted ${st.name}`, { danger: true });
        }
      }
      return;
    }
    state.selectStair(id);
  }

  function init() {
    const ul = listEl();
    ul.addEventListener('click', onClick);
    ul.addEventListener('dblclick', (e) => {
      const input = e.target.closest('.ci-name');
      if (!input) return;
      input.removeAttribute('readonly'); input.focus(); input.select();
    });
    ul.addEventListener('focusout', (e) => {
      const input = e.target.closest('.ci-name');
      if (!input) return;
      const id = input.closest('.column-item').dataset.id;
      const v = input.value.trim();
      input.setAttribute('readonly', 'true');
      if (!v) { render(); return; }
      state.updateStair(id, { name: v });
    });
    ul.addEventListener('keydown', (e) => { if (e.target.classList.contains('ci-name') && e.key === 'Enter') e.target.blur(); });

    let t = null;
    document.getElementById('stair-search').addEventListener('input', (e) => {
      const v = e.target.value; clearTimeout(t); t = setTimeout(() => state.setStairSearch(v), 120);
    });
    document.getElementById('btn-add-stair').addEventListener('click', () => {
      const st = state.addStair();
      expandedStairs.add(st.id);
      render();
      global.App.Toast.show(`Added ${st.name}`);
    });

    ['state:changed', 'state:loaded', 'stair:selected', 'stair:instance-selected', 'stair:linked', 'stair:unlinked', 'stair:search', 'building:changed', 'module:changed'].forEach((ev) => bus.on(ev, render));
    render();
  }

  global.App = global.App || {};
  global.App.StairList = { init, render };
})(window);
