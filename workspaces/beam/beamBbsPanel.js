/* Detailed Beam BBS: shape diagrams, dimensions, bend data and SVG sheet export. */
(function (global) {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let last = null;
  function render(data) {
    last = data;
    const host = document.getElementById('beam-bbs-content');
    if (!host) return;
    if (!data) { host.innerHTML = '<div class="beam-property-note">Run design/BBS generation to create the detailed bar schedule and shape drawings.</div>'; return; }
    const sheet = global.App.BeamBBS.detailSheetSvg(data.beam, data);
    host.innerHTML = `<div class="beam-summary-grid">
      <div class="beam-metric"><small>Total bar marks</small><strong>${data.rows.length}</strong></div>
      <div class="beam-metric"><small>Total bars / links</small><strong>${data.totals.bars}</strong></div>
      <div class="beam-metric"><small>Total length</small><strong>${data.totals.length.toFixed(2)} m</strong></div>
      <div class="beam-metric"><small>Estimated weight</small><strong>${data.totals.weight.toFixed(2)} kg</strong></div>
    </div>
    <section class="beam-bbs-sheet-preview">
      <header><div><strong>Reinforcement detail drawing</strong><span>General elevation · link distribution · bar shape diagrams · schedule</span></div><button type="button" class="btn btn-primary" id="beam-bbs-svg-download">Export detailed SVG</button></header>
      <div class="beam-bbs-sheet-scroll">${sheet}</div>
    </section>
    <section class="beam-card beam-bbs-data-card"><h3>Detailed bar bending schedule</h3>
      <div class="beam-table-wrap"><table class="beam-table beam-bbs-table"><thead><tr>
        <th>Mark / Shape</th><th>Bar description</th><th>Dia<br>(mm)</th><th>Qty<br>(nos)</th><th>Cut length<br>(mm)</th><th>Segment dimensions / cutting breakdown</th><th>Bend schedule</th><th>Total length<br>(m)</th><th>Unit wt<br>(kg/m)</th><th>Total wt<br>(kg)</th><th>Remarks / inspection</th>
      </tr></thead><tbody>${data.rows.map(r => {
        const dims = r.dimensions || {}, breakdown = r.shape.type === 'closed-link-135'
          ? `A ${Math.round(dims.A)} × 2 + B ${Math.round(dims.B)} × 2 + hooks ${Math.round(dims.hook)} × 2`
          : `Ld ${Math.round(dims.startDevelopment)} + clear ${Math.round(dims.clearSpan)} + Ld ${Math.round(dims.endDevelopment)}`;
        const bends = (r.bendSchedule || []).map(b => `${b.count} × ${b.angle} ${b.description}`).join('; ');
        return `<tr><td><strong>${esc(r.mark)}</strong><div class="beam-bbs-mini-shape">${global.App.BeamBBS.rowShapeSvg(r, 190, 95)}</div><small>Shape ${esc(r.shapeCode)}</small></td><td>${esc(r.item)}</td><td class="num">${r.diameter}</td><td class="num">${r.quantity}</td><td class="num"><strong>${r.cutLength.toFixed(0)}</strong></td><td>${esc(breakdown)}</td><td>${esc(bends)}</td><td class="num">${r.totalLengthM.toFixed(2)}</td><td class="num">${r.unitWeight.toFixed(3)}</td><td class="num"><strong>${r.totalWeight.toFixed(2)}</strong></td><td>${esc(r.remarks)}</td></tr>`;
      }).join('')}</tbody><tfoot><tr><th colspan="3">TOTAL</th><th class="num">${data.totals.bars}</th><th></th><th colspan="3" class="num">${data.totals.length.toFixed(2)} m</th><th></th><th class="num">${data.totals.weight.toFixed(2)} kg</th><th></th></tr></tfoot></table></div>
    </section>
    <div class="beam-warning-panel"><strong>Cutting and detailing assumptions</strong><ul>${data.assumptions.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
    const btn = document.getElementById('beam-bbs-svg-download');
    if (btn) btn.addEventListener('click', exportSvg);
  }
  function download(name, content, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    global.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportSvg() {
    if (!last) throw new Error('Generate the BBS before exporting.');
    const svg = global.App.BeamBBS.detailSheetSvg(last.beam, last);
    const safe = String(last.beam.name || 'beam').replace(/[^a-z0-9_-]+/gi, '_');
    download(`${safe}_detailed_BBS.svg`, svg, 'image/svg+xml;charset=utf-8');
  }
  function exportCsv() {
    if (!last) throw new Error('Generate the BBS before exporting.');
    const rows = [['Mark','Shape code','Description','Diameter mm','Quantity','Cut length mm','Dimensions / cutting breakdown','Bend schedule','Total length m','Unit weight kg/m','Total weight kg','Remarks'], ...last.rows.map(r => {
      const d = r.dimensions || {};
      const breakdown = r.shape.type === 'closed-link-135' ? `A=${d.A}; B=${d.B}; hooks=${d.hook}` : `Ld1=${d.startDevelopment}; clear=${d.clearSpan}; Ld2=${d.endDevelopment}`;
      return [r.mark,r.shapeCode,r.item,r.diameter,r.quantity,r.cutLength,breakdown,(r.bendSchedule||[]).map(b=>`${b.count}x${b.angle}`).join('; '),r.totalLengthM.toFixed(3),r.unitWeight.toFixed(3),r.totalWeight.toFixed(2),r.remarks];
    })];
    const csv = rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    download('beam_detailed_bbs.csv', csv, 'text/csv;charset=utf-8');
  }
  global.App = global.App || {};
  global.App.BeamBbsPanel = { render, exportCsv, exportSvg };
})(window);
