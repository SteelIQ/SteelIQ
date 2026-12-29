/**
 * StairBbsPanel — Bar Bending Schedule tab for the selected staircase.
 */
(function (global) {
  'use strict';
  const state = global.App.state;
  const bus = global.App.bus;
  const U = global.App.StairUI;
  const { escapeHtml, fmt } = U;
  const root = () => document.getElementById('stair-bbs-body');

  function render() {
    const el = root();
    if (!el) return;
    const st = state.getSelectedStair();
    if (!st) { el.innerHTML = '<div class="panel-empty" style="padding:40px;">Select a staircase to see its Bar Bending Schedule.</div>'; return; }
    const b = global.App.StairCalc.bbsSchedule(st);
    const qty = Number(st.quantity) || 1;
    el.innerHTML = `
      <div class="calc-header"><h3>${escapeHtml(st.name)} <span class="text-muted" style="font-weight:400;">— Bar Bending Schedule, ${escapeHtml(st.designCode)}</span></h3></div>
      <div class="calc-section"><h4>Bar Bending Schedule <span class="text-muted" style="font-weight:400;text-transform:none;letter-spacing:0;">— per staircase, × ${qty} in building</span></h4>
        <table class="calc-table"><thead><tr><th>Mark</th><th>Member</th><th>Description / shape</th><th>Dia</th><th>Nos</th><th>Cutting Length</th><th>Unit Wt</th><th>Wt/Bar</th><th>Total</th></tr></thead><tbody>
        ${b.rows.map((r) => `<tr><td>${r.mark}</td><td>${r.member}</td>
          <td>${escapeHtml(r.description)}<br><span class="text-muted" style="font-size:10.5px;">${escapeHtml(r.shape)}</span>
            <details class="stair-details"><summary>cut-length build-up</summary><div class="stair-seg-list">${r.segments.map((sg) => `${escapeHtml(sg.label)}: ${fmt(sg.mm, 0)} mm`).join('<br>')}${r.bends ? `<br>${r.bends} bend(s) deducted (3φ pin)` : ''}</div></details></td>
          <td>T${r.diameter}</td><td>${r.nos}</td><td>${r.cuttingLengthMm} mm</td><td>${fmt(r.unitWeightKgPerM, 3)} kg/m</td><td>${fmt(r.weightPerBarKg)} kg</td><td>${fmt(r.totalKg)} kg</td></tr>`).join('')}
        <tr class="calc-table-total"><td colspan="8">Total (per staircase)</td><td>${fmt(b.totalWeightKg)} kg</td></tr>
        <tr class="calc-table-total"><td colspan="8">Total × ${qty} in building</td><td>${fmt(b.totalWeightKg * qty, 1)} kg</td></tr></tbody></table>
        <div class="field-hint">${escapeHtml(b.note)}</div></div>
      <div class="calc-section"><h4>Weight by diameter</h4>
        <table class="calc-table"><thead><tr><th>Dia</th><th>Bars</th><th>Total length</th><th>Weight</th><th>× ${qty}</th></tr></thead><tbody>
        ${Array.from(new Set(b.rows.map((r) => r.diameter))).sort((a, c) => a - c).map((d) => {
          const rs = b.rows.filter((r) => r.diameter === d);
          const len = rs.reduce((a, r) => a + r.nos * r.cuttingLengthMm / 1000, 0), w = rs.reduce((a, r) => a + r.totalKg, 0);
          return `<tr><td>T${d}</td><td>${rs.reduce((a, r) => a + r.nos, 0)}</td><td>${fmt(len, 1)} m</td><td>${fmt(w)} kg</td><td>${fmt(w * qty, 1)} kg</td></tr>`; }).join('')}</tbody></table></div>
      <div class="calc-section"><h4>Development &amp; Lap Length Reference</h4>
        <table class="calc-table"><thead><tr><th>Dia</th><th>Ld (Tension)</th><th>Ld (Compression)</th><th>Lap (Tension)</th><th>Lap (Compression)</th></tr></thead><tbody>
        ${b.reference.map((r) => `<tr><td>T${r.diameter}</td><td>${Math.round(r.ldTension)} mm</td><td>${Math.round(r.ldCompression)} mm</td><td>${Math.round(r.lapTension)} mm</td><td>${Math.round(r.lapCompression)} mm</td></tr>`).join('')}</tbody></table>
        <div class="field-hint">${escapeHtml(global.App.DevLap.disclosureFor(st.designCode))}</div></div>`;
  }

  function init() {
    ['state:changed', 'state:loaded', 'stair:selected', 'module:changed'].forEach((ev) => bus.on(ev, () => { if (U.stageVisible('stair-bbs-stage')) render(); }));
    render();
  }
  global.App = global.App || {};
  global.App.StairBbsPanel = { init, render };
})(window);
