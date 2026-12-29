/**
 * SharedPropertiesPanel
 * -------------------------------------------------------------------------
 * Common property-group selector used by the Column, Stair, Beam, Footing,
 * Slab, Wall and Building Modeler inspectors. The selector is the panel's
 * section heading, so engineers can switch property groups from one stable
 * location regardless of the active workspace.
 */
(function (global) {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function normalizeOptions(options) {
    return (Array.isArray(options) ? options : []).map((item) => {
      if (typeof item === 'string') return { value: item, label: item };
      return { value: String(item.value), label: String(item.label == null ? item.value : item.label), disabled: !!item.disabled };
    }).filter((item) => item.value && item.label);
  }

  function setGroup(selectOrId, options, value, onChange, config) {
    const select = typeof selectOrId === 'string' ? document.getElementById(selectOrId) : selectOrId;
    if (!select) return null;
    const opts = normalizeOptions(options);
    const cfg = config || {};
    const chosen = opts.some((item) => item.value === String(value)) ? String(value) : (opts[0] ? opts[0].value : '');
    select.innerHTML = opts.map((item) => `<option value="${escapeHtml(item.value)}" ${item.disabled ? 'disabled' : ''}>${escapeHtml(item.label)}</option>`).join('');
    select.value = chosen;
    select.disabled = !!cfg.disabled || opts.length <= 1;
    select.setAttribute('aria-label', cfg.ariaLabel || 'Property group');
    select.title = cfg.title || 'Choose which property group to edit';
    select.dataset.sharedPropertyGroup = 'true';
    select.onchange = typeof onChange === 'function' ? () => onChange(select.value) : null;
    return select;
  }

  function setEmpty(selectOrId, label) {
    return setGroup(selectOrId, [{ value: 'empty', label: label || 'Properties' }], 'empty', null, { disabled: true });
  }

  function setActiveButtons(selector, key, value) {
    document.querySelectorAll(selector).forEach((button) => button.classList.toggle('active', button.dataset[key] === value));
  }

  function showSections(root, selector, value) {
    if (!root) return;
    root.querySelectorAll(selector).forEach((section) => {
      const active = section.dataset.sharedPropertySection === value;
      section.hidden = !active;
      section.setAttribute('aria-hidden', active ? 'false' : 'true');
    });
  }

  global.App = global.App || {};
  global.App.SharedPropertiesPanel = { setGroup, setEmpty, setActiveButtons, showSections, normalizeOptions };
})(window);
