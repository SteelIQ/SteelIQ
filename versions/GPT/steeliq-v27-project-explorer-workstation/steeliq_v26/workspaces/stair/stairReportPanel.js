/**
 * StairReportPanel — "PDF Report" tab for the Staircase module: themed
 * per-staircase PDF pages (drawing, design record, BBS, checks, notes) +
 * project summary, and an Excel workbook (one sheet per staircase + summary).
 * Same jsPDF / jspdf-autotable / SheetJS CDN dependency as the column report.
 */
(function (global) {
  'use strict';
  const state = global.App.state;
  const bus = global.App.bus;
  const Toast = global.App.Toast;
  const U = global.App.StairUI;
  const { escapeHtml } = U;
  const root = () => document.getElementById('stair-report-body');

  const ready = () => !!(global.jspdf && global.jspdf.jsPDF) && !!global.XLSX;
  const hex = (h) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const status = (t) => { const el = document.getElementById('stair-report-status'); if (el) el.textContent = t; };
  const n2 = (v, d = 2) => Number(v).toFixed(d);

  function render() {
    const el = root();
    if (!el) return;
    const stairs = state.stairs;
    el.innerHTML = `
      <div class="calc-header"><h3>Report Export <span class="text-muted" style="font-weight:400;">— ${stairs.length} staircase type(s)</span></h3></div>
      ${!ready() ? '<div class="notice" style="border-color:var(--danger-dim); margin-bottom:14px;"><span>Export libraries (jsPDF / SheetJS) haven\'t loaded — check your internet connection, then reload. Everything else works offline.</span></div>' : ''}
      <div class="calc-section"><h4>Staircases &amp; Theme Colors</h4><div class="theme-legend">
        ${stairs.map((s, i) => { const t = global.App.ReportData.themeForIndex(i); return `<div class="theme-chip" style="border-color:${t.hex};"><span class="theme-dot" style="background:${t.hex};"></span>${escapeHtml(s.name)} <span class="text-muted">(${t.name})</span></div>`; }).join('') || '<div class="field-hint">No staircases yet.</div>'}
      </div></div>
      <div class="calc-section"><h4>Generate</h4>
        <div class="pt-row" style="margin-bottom:8px;">
          <button class="btn btn-primary" id="btn-stair-pdf" ${stairs.length ? '' : 'disabled'}>Generate PDF Report</button>
          <button class="btn" id="btn-stair-xlsx" ${stairs.length ? '' : 'disabled'}>Export Excel Workbook</button>
        </div>
        <div class="field-hint" id="stair-report-status"></div></div>
      <div class="calc-section" id="stair-preview-wrap" style="display:none;"><h4>Preview</h4><iframe id="stair-report-preview" title="Staircase PDF preview" style="width:100%;height:640px;border:1px solid var(--border);background:#fff;"></iframe></div>`;
    document.getElementById('btn-stair-pdf').addEventListener('click', generatePdf);
    document.getElementById('btn-stair-xlsx').addEventListener('click', exportExcel);
  }

  function footer(doc, layout) {
    const { pageH, margin } = layout;
    doc.setFontSize(7.5); doc.setTextColor(140, 140, 140);
    doc.text(`${state.project.name}  ·  staircase report  ·  generated ${new Date().toLocaleDateString()}  ·  page ${doc.internal.getNumberOfPages()}`, margin, pageH - 6);
    doc.setTextColor(20, 20, 20);
  }

  async function stairPage(doc, st, index, layout) {
    const { pageW, margin } = layout;
    const theme = global.App.ReportData.themeForIndex(index);
    const [r, g, b] = hex(theme.hex);
    const s = global.App.StairCalc.summary(st);
    const bbs = global.App.StairCalc.bbsSchedule(st);

    doc.setFillColor(r, g, b); doc.rect(0, 0, pageW, 24, 'F');
    doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.text(st.name, margin, 12);
    doc.setFontSize(9);
    doc.text(`${global.App.StairTypes[st.type].label}  ·  Qty ${s.qty} in building  ·  ${st.designCode}  ·  ${st.materials.concreteGrade} / ${st.materials.steelGrade}`, margin, 19);
    doc.setTextColor(20, 20, 20);

    let y = 30;
    try {
      const img = await global.App.StairCanvas.getPngDataUrl(st, { view: 'both', flight: 0, showMarks: true, showDims: true }, 2);
      const maxW = pageW - margin * 2, maxH = 112;
      const ratio = Math.min(maxW / img.widthPx, maxH / img.heightPx);
      const w = img.widthPx * ratio, h = img.heightPx * ratio;
      doc.setDrawColor(220, 220, 220); doc.rect(margin, y, maxW, h + 4);
      doc.addImage(img.dataUrl, 'PNG', margin + (maxW - w) / 2, y + 2, w, h);
      y += h + 10;
    } catch (e) { y += 4; }

    const sec = (title) => { doc.setFontSize(10); doc.setTextColor(r, g, b); doc.text(title, margin, y); doc.setTextColor(20, 20, 20); };
    const tbl = (opts) => { doc.autoTable(Object.assign({ theme: 'grid', styles: { fontSize: 7.5, cellPadding: 1.4 }, headStyles: { fillColor: [r, g, b], textColor: 255 } }, opts)); y = doc.lastAutoTable.finalY + 6; };
    const room = (need) => { if (y > 287 - need) { doc.addPage(); y = 18; } };

    room(40); sec('Summary');
    tbl({ startY: y + 2, head: [['Item', 'Value']], body: [
      ['Risers', `${s.geo.N} × ${n2(s.geo.R, 1)} mm, tread ${s.geo.T} mm, ${n2(s.geo.thetaDeg, 1)}°, width ${st.geometry.stairWidth} mm`],
      ['Flights', s.geo.flights.map((f) => `${f.label}: ${f.n}R, L ${Math.round(f.L)} mm`).join('  ·  ')],
      ['Waist / landing thickness', `${st.geometry.waistThickness} / ${st.geometry.landingThickness} mm`],
      ['Concrete', `${n2(s.concreteM3, 3)} m³ per stair  ·  ${n2(s.totalConcreteM3, 2)} m³ total`],
      ['Steel', `${n2(s.steelKg, 1)} kg per stair  ·  ${n2(s.totalSteelKg, 0)} kg total  (${n2(s.steelPerM3, 0)} kg/m³)`],
      ['Formwork', `${n2(s.formworkM2, 1)} m²`], ['Status', s.status.toUpperCase()],
    ] });

    room(40); sec('Flight Design Record');
    tbl({ startY: y + 2, head: [['Flight', 'L c/c', 'Mu kN·m/m', 'Vu kN/m', 'd', 'Ast req', 'Main', 'Dist.', 'Top', 'τv/kτc', 'L/d (allow)']],
      body: s.flights.map(({ f, design: d }) => [f.label, Math.round(f.L), n2(d.Mu_sag), n2(d.Vu), Math.round(d.d), Math.round(d.main.astReq), `T${d.main.dia}@${d.main.spacing}`, `T${d.dist.dia}@${d.dist.spacing}`, `T${d.top.dia}@${d.top.spacing}`, `${n2(d.shear.tauV)}/${n2(d.shear.kTauC)}`, `${n2(d.deflection.actual, 1)} (${n2(d.deflection.allowed, 1)})`]) });

    room(50); sec('Bar Bending Schedule');
    tbl({ startY: y + 2, head: [['Mark', 'Member', 'Description', 'Dia', 'Nos', 'Cutting length', 'Wt/Bar', 'Total']],
      body: bbs.rows.map((x) => [x.mark, x.member, x.description, `T${x.diameter}`, x.nos, `${x.cuttingLengthMm} mm`, `${n2(x.weightPerBarKg)} kg`, `${n2(x.totalKg)} kg`]).concat([['', '', '', '', '', '', 'Total', `${n2(bbs.totalWeightKg)} kg`]]) });

    room(30); sec('Design Checks'); y += 6; doc.setFontSize(8);
    s.checks.forEach((c) => {
      const col = c.level === 'danger' ? [200, 40, 60] : c.level === 'warning' ? [190, 120, 20] : [30, 140, 90];
      doc.setTextColor(...col);
      const lines = doc.splitTextToSize(`[${c.level.toUpperCase()}] ${c.message}`, pageW - margin * 2);
      room(lines.length * 4 + 2); doc.text(lines, margin, y); y += lines.length * 4 + 1;
    });
    doc.setTextColor(120, 120, 120);
    const disc = doc.splitTextToSize(s.disclosure, pageW - margin * 2); room(disc.length * 4 + 4); y += 2; doc.text(disc, margin, y); y += disc.length * 4;
    doc.setTextColor(20, 20, 20);
    if (st.notes) {
      y += 4; room(20); sec('Engineer Notes'); y += 5; doc.setFontSize(8);
      doc.text(doc.splitTextToSize(st.notes, pageW - margin * 2), margin, y);
    }
    footer(doc, layout);
  }

  function summaryPage(doc, layout) {
    const { pageW, margin } = layout;
    const t = global.App.StairCalc.projectTotals(state.stairs, state.project);
    const cur = state.project.currency;
    doc.setFillColor(60, 66, 74); doc.rect(0, 0, pageW, 24, 'F');
    doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.text('Staircase Project Summary', margin, 15); doc.setTextColor(20, 20, 20);
    doc.autoTable({ startY: 32, theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [60, 66, 74], textColor: 255 },
      head: [['Stair', 'Type', 'Qty', 'Status', 'Conc. m³', 'Steel kg', 'Total conc.', 'Total steel']],
      body: t.rows.map((r) => [r.name, r.type, r.quantity, r.status.toUpperCase(), n2(r.concreteM3, 3), n2(r.steelKg, 1), `${n2(r.totalConcreteM3, 2)} m³`, `${n2(r.totalSteelKg, 0)} kg`]) });
    doc.autoTable({ startY: doc.lastAutoTable.finalY + 10, theme: 'plain', styles: { fontSize: 9, cellPadding: 1.8 }, body: [
      ['Staircase types / total in building', `${t.totalStairTypes} / ${t.totalStairInstances}`],
      ['Total concrete', `${n2(t.totalConcreteM3, 2)} m³`], ['Total steel', `${n2(t.totalSteelKg, 0)} kg (${n2(t.totalSteelKg / 1000, 2)} t)`],
      ['Total formwork', `${n2(t.totalFormworkM2, 1)} m²`],
      ['Estimated steel cost', `${cur}${Math.round(t.steelCost).toLocaleString()}`], ['Estimated concrete cost', `${cur}${Math.round(t.concreteCost).toLocaleString()}`],
      ['Estimated total cost', `${cur}${Math.round(t.totalCost).toLocaleString()}`] ] });
    footer(doc, layout);
  }

  async function generatePdf() {
    if (!ready()) { Toast.show('Export libraries did not load — check your internet connection.', { danger: true }); return; }
    const stairs = state.stairs;
    if (!stairs.length) return;
    const btn = document.getElementById('btn-stair-pdf'); btn.disabled = true;
    try {
      const { jsPDF } = global.jspdf;
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const layout = { pageW: doc.internal.pageSize.getWidth(), pageH: doc.internal.pageSize.getHeight(), margin: 12 };
      for (let i = 0; i < stairs.length; i++) {
        status(`Rendering ${stairs[i].name} (${i + 1} of ${stairs.length})…`);
        if (i > 0) doc.addPage();
        // eslint-disable-next-line no-await-in-loop
        await stairPage(doc, stairs[i], i, layout);
      }
      doc.addPage(); summaryPage(doc, layout);
      const name = (state.project.name || 'project').replace(/[^a-z0-9\-_]+/gi, '_');
      doc.save(`${name}_staircase_report.pdf`);
      const wrap = document.getElementById('stair-preview-wrap'), fr = document.getElementById('stair-report-preview');
      if (wrap && fr) { fr.src = doc.output('bloburl'); wrap.style.display = ''; }
      status(`Generated — ${stairs.length} staircase page(s) + summary.`);
      Toast.show('Staircase PDF report generated');
    } catch (e) { console.error(e); status(''); Toast.show('PDF generation failed — see console.', { danger: true }); }
    finally { btn.disabled = false; }
  }

  function exportExcel() {
    if (!ready()) { Toast.show('Export libraries did not load — check your internet connection.', { danger: true }); return; }
    const XLSX = global.XLSX, wb = XLSX.utils.book_new();
    const used = new Set();
    const sheetName = (n) => { let b = String(n).replace(/[\\/?*[\]:]/g, '_').slice(0, 28) || 'Stair'; let c = b, i = 2; while (used.has(c.toLowerCase())) { c = `${b}_${i++}`; } used.add(c.toLowerCase()); return c; };
    state.stairs.forEach((st) => {
      const s = global.App.StairCalc.summary(st), b = global.App.StairCalc.bbsSchedule(st);
      const rows = [
        [`Staircase ${st.name}`, global.App.StairTypes[st.type].label, `Qty ${s.qty}`], [st.designCode, st.materials.concreteGrade, st.materials.steelGrade], [],
        ['Flight design'], ['Flight', 'Span c/c mm', 'Mu kN.m/m', 'Vu kN/m', 'd mm', 'Ast req mm2/m', 'Main', 'Dist', 'Top', 'tau_v', 'k*tau_c', 'L/d', 'L/d allowed'],
        ...s.flights.map(({ f, design: d }) => [f.label, Math.round(f.L), +n2(d.Mu_sag), +n2(d.Vu), Math.round(d.d), Math.round(d.main.astReq), `T${d.main.dia}@${d.main.spacing}`, `T${d.dist.dia}@${d.dist.spacing}`, `T${d.top.dia}@${d.top.spacing}`, +n2(d.shear.tauV, 3), +n2(d.shear.kTauC, 3), +n2(d.deflection.actual, 1), +n2(d.deflection.allowed, 1)]), [],
        ['Bar Bending Schedule'], ['Mark', 'Member', 'Description', 'Shape', 'Dia', 'Nos', 'Cutting length mm', 'Unit wt kg/m', 'Wt/bar kg', 'Total kg'],
        ...b.rows.map((r) => [r.mark, r.member, r.description, r.shape, r.diameter, r.nos, r.cuttingLengthMm, +n2(r.unitWeightKgPerM, 3), +n2(r.weightPerBarKg), +n2(r.totalKg)]),
        ['', '', '', '', '', '', '', '', 'Total per stair', +n2(b.totalWeightKg)], ['', '', '', '', '', '', '', '', `Total x ${s.qty}`, +n2(b.totalWeightKg * s.qty, 1)], [],
        ['Quantities'], ['Concrete m3', +n2(s.concreteM3, 3)], ['Formwork m2', +n2(s.formworkM2, 1)], ['Steel kg', +n2(s.steelKg, 1)], [], ['Checks'], ...s.checks.map((c) => [c.level, c.message]),
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheetName(st.name));
    });
    const t = global.App.StairCalc.projectTotals(state.stairs, state.project);
    const sum = [['Staircase', 'Type', 'Qty', 'Status', 'Concrete m3', 'Steel kg', 'Total concrete m3', 'Total steel kg'],
      ...t.rows.map((r) => [r.name, r.type, r.quantity, r.status, +n2(r.concreteM3, 3), +n2(r.steelKg, 1), +n2(r.totalConcreteM3, 2), +n2(r.totalSteelKg, 0)]), [],
      ['Total concrete m3', +n2(t.totalConcreteM3, 2)], ['Total steel kg', +n2(t.totalSteelKg, 0)], ['Total formwork m2', +n2(t.totalFormworkM2, 1)], ['Estimated total cost', Math.round(t.totalCost)]];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), 'Project Summary');
    const name = (state.project.name || 'project').replace(/[^a-z0-9\-_]+/gi, '_');
    XLSX.writeFile(wb, `${name}_staircase_workbook.xlsx`);
    Toast.show('Staircase Excel workbook exported');
  }

  function init() {
    ['state:changed', 'state:loaded', 'module:changed'].forEach((ev) => bus.on(ev, () => { if (U.stageVisible('stair-report-stage')) { const st = document.getElementById('stair-report-status'); if (!st || !st.textContent) render(); } }));
    render();
  }
  global.App = global.App || {};
  global.App.StairReportPanel = { init, render };
})(window);
