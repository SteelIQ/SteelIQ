/** SlabBBS — dimensioned panel reinforcement bar schedule (preliminary fabrication quantities). */
(function (global) {
  'use strict';
  const n = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  const area = d => Math.PI * d * d / 4;
  function build(slab) {
    if (!slab) throw new Error('Select a slab before generating BBS.');
    const g = slab.geometry || {}, r = slab.reinforcement || {}, d = slab.detailing || {}, supports = slab.supports || {};
    const cover = n(d.clearCover, 20), lx = n(g.spanX, 4000), ly = n(g.spanY, 5000), rows = [];
    const isRib = ['one-way-ribbed', 'waffle'].includes(slab.profileType);
    const analysisAxis = (slab.analysisDirection || 'auto') === 'auto' ? (lx <= ly ? 'X' : 'Y') : slab.analysisDirection;
    const add = (mark, label, key, direction, layer, bandRatio, options = {}) => {
      const bar = r[key] || {}, dia = n(bar.diameter, 10), spacing = Math.max(1, n(bar.spacing, 150));
      // X bars run along X and are distributed across Y; Y bars run along Y and are distributed across X.
      const barLength = direction === 'X' ? lx : ly;
      const transverseWidth = direction === 'X' ? ly : lx;
      const band = bandRatio ? Math.min(barLength, barLength * bandRatio) : barLength;
      const clearLength = Math.max(0, band - 2 * cover);
      const clearWidth = Math.max(0, transverseWidth - 2 * cover);
      const qty = Math.max(1, Math.ceil(clearWidth / spacing) + 1);
      const pitch = qty > 1 ? clearWidth / (qty - 1) : 0;
      const hook = d.endAnchorage === 'hooked' ? n(d.hookExtensionFactor, 12) * dia : 0;
      const bendDeduction = hook ? 2 * dia : 0;
      const cut = clearLength + 2 * hook - bendDeduction;
      const shapeCode = hook ? 'A2-L' : 'A1-STRAIGHT';
      const kg = cut * qty / 1000 * dia * dia / 162;
      rows.push({ mark, label, direction, layer, diameter: dia, quantity: qty, specifiedSpacing: spacing, actualSpacing: pitch, clearLength, bandWidth: band, cutLength: cut, hookAllowance: hook, bendDeduction, shapeCode, totalLength: cut * qty, weight: kg, dimensions: { A: round(cut), B: round(hook), C: round(barLength), band, cover }, note: options.note || '' });
    };
    const round = v => Math.round(v * 100) / 100;
    add('S01', 'Bottom main reinforcement · X', 'mainX', 'X', 'bottom', 0);
    add('S02', 'Bottom secondary reinforcement · Y', 'mainY', 'Y', 'bottom', 0);
    if (supports.oneWayCondition === 'cantilever') {
      const key = analysisAxis === 'X' ? 'topX' : 'topY';
      const top = r[key] || {};
      if (top.enabled !== false) add(analysisAxis === 'X' ? 'S03' : 'S05', `Top main cantilever reinforcement · ${analysisAxis}`, key, analysisAxis, 'top', 0, { note: 'Full cantilever-span top tension layer; verify fixed support anchorage and bar development.' });
      const otherKey = analysisAxis === 'X' ? 'topY' : 'topX', otherDir = analysisAxis === 'X' ? 'Y' : 'X';
      if (r[otherKey] && r[otherKey].enabled) add(analysisAxis === 'X' ? 'S05' : 'S03', `Top transverse / support reinforcement · ${otherDir}`, otherKey, otherDir, 'top', n(r[otherKey].supportBandRatio, .25));
    } else {
      if (r.topX && r.topX.enabled) {
        add('S03', 'Top support reinforcement · X−', 'topX', 'X', 'top', n(r.topX.supportBandRatio, .25), { note: 'Negative support band; verify continuity and support moment.' });
        add('S04', 'Top support reinforcement · X+', 'topX', 'X', 'top', n(r.topX.supportBandRatio, .25), { note: 'Negative support band; verify continuity and support moment.' });
      }
      if (r.topY && r.topY.enabled) {
        add('S05', 'Top support reinforcement · Y−', 'topY', 'Y', 'top', n(r.topY.supportBandRatio, .25));
        add('S06', 'Top support reinforcement · Y+', 'topY', 'Y', 'top', n(r.topY.supportBandRatio, .25));
      }
    }
    if (r.temperature && r.temperature.enabled) add('S07', 'Temperature / shrinkage reinforcement', 'temperature', 'X', 'top', 0);
    if (r.extraColumnStrip && r.extraColumnStrip.enabled) add('S08', 'Extra column-strip bars', 'extraColumnStrip', 'X', 'top', n(r.extraColumnStrip.bandWidthRatio, .25));
    if (r.extraMidStrip && r.extraMidStrip.enabled) add('S09', 'Extra middle-strip bars', 'extraMidStrip', 'Y', 'bottom', 0);
    const totalLength = rows.reduce((s, x) => s + x.totalLength, 0), totalWeight = rows.reduce((s, x) => s + x.weight, 0);
    const warnings = [
      'BBS uses rectangular panel bar bands and nominal hook deductions. Confirm actual support widths, anchorage, laps, curtailment, bar staggering, openings, construction joints, bend radii and fabrication tolerances.',
      'Ribbed and waffle slab rib reinforcement, punching shear reinforcement and drop-panel-specific bars require separate detailed bar-by-bar design before construction issue.',
      slab.geometry && Number(slab.geometry.panelArea) > 0 && Number(slab.geometry.panelArea) < Number(slab.geometry.spanX) * Number(slab.geometry.spanY) * .98 ? 'Physical panel is skewed or non-rectangular. The preliminary BBS uses a rectangular bounding span; it is not polygon-clipped and must not be used for fabrication.' : '',
      supports.oneWayCondition === 'cantilever' ? 'Cantilever top bars are scheduled over the full selected span; verify actual fixed-edge anchorage, development length and curtailment against the structural support detail.' : '',
    ].filter(Boolean);
    return { rows, totalLength, totalWeight, generatedAt: new Date().toISOString(), warnings };
  }
  global.App = global.App || {};
  function toCsv(slab,bbs){
    if(!slab||!bbs)throw new Error('Generate a slab BBS before exporting.');
    const columns=['Mark','Description','Direction','Layer','Shape','Diameter_mm','Quantity','SpecifiedSpacing_mm','ActualSpacing_mm','BandWidth_mm','ClearLength_mm','HookAllowance_mm','BendDeduction_mm','CutLength_mm','TotalLength_mm','Weight_kg','Dimension_A_mm','Dimension_B_mm','Note'];
    const q=v=>'\"'+String(v==null?'':v).replace(/\"/g,'\"\"')+'\"';
    const rows=bbs.rows.map(r=>[r.mark,r.label,r.direction,r.layer,r.shapeCode,r.diameter,r.quantity,r.specifiedSpacing,r.actualSpacing,r.bandWidth,r.clearLength,r.hookAllowance,r.bendDeduction,r.cutLength,r.totalLength,r.weight,r.dimensions&&r.dimensions.A,r.dimensions&&r.dimensions.B,r.note]);
    return [columns.map(q).join(','),...rows.map(row=>row.map(q).join(','))].join('\r\n');
  }
  function exportCsv(slab,bbs){const csv=toCsv(slab,bbs),blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${String(slab.name||'slab').replace(/[^a-z0-9_-]/gi,'_')}_BBS.csv`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);return csv;}
  global.App.SlabBBS = { build, toCsv, exportCsv };
})(window);
