/**
 * StairUI — tiny shared helpers for the staircase panels/workspaces.
 */
(function (global) {
  'use strict';

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function fmt(n, d = 2) {
    if (n == null || !isFinite(n)) return '—';
    return Number(n).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function badgeClass(level) { return level === 'danger' ? 'badge-danger' : level === 'warning' ? 'badge-warn' : 'badge-ok'; }
  function statusLabel(s) { return s === 'danger' ? 'Needs attention' : s === 'warning' ? 'Review' : 'OK'; }
  function statCard(label, value, sub) {
    return `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-sub">${sub || ''}</div></div>`;
  }
  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function isStairMode() { return document.body.classList.contains('mode-stair'); }
  function stageVisible(id) {
    const el = document.getElementById(id);
    return !!el && isStairMode() && el.style.display !== 'none';
  }
  function triggerDownload(filename, blobOrText, type) {
    const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type: type || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  global.App = global.App || {};
  global.App.StairUI = { escapeHtml, fmt, badgeClass, statusLabel, statCard, cssVar, isStairMode, stageVisible, triggerDownload };
})(window);
