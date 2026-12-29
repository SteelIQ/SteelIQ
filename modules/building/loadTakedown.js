/**
 * Building load take-down: slab -> beam -> column(stack) -> footing.
 * Pure logic, no DOM. Works on model.elementRegistry-style physical elements
 * and model.elementConnections (see structuralRegistry.js).
 *
 * SCREENING METHOD (stated on every result): beams are treated as simply
 * supported between their two ends, columns as pin-ended; slab edge loads are
 * the factored equivalent line loads from the slab analysis (kN/m); self-weight
 * is concrete 25 kN/m3 x 1.5. All values are FACTORED. Service load = factored/1.5.
 * Continuity, moment transfer and lateral loads are NOT included.
 * Results are written to element.derivedLoads — a separate read-only case that
 * never overwrites hand-entered loads.
 */
(function (global) {
  'use strict';
  const GAMMA_C = 25, FACTOR = 1.5, round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
  const NOTE = 'Screening take-down: simply-supported beams, pin-ended columns, factored (1.5) loads, no continuity, moment transfer or lateral load.';
  const stable = (value) => {
    if (value === undefined) return 'null';
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
    return JSON.stringify(value);
  };
  function sourceSignature(model) {
    const physical = (model && model.physicalElements || []).map((element) => ({
      id: element.id, type: element.type, name: element.name,
      start: element.start, end: element.end, x: element.x, y: element.y,
      width: element.width, depth: element.depth, widthX: element.widthX, widthY: element.widthY,
      thickness: element.thickness, corners: element.corners, openings: element.openings,
      storeyId: element.storeyId, baseStoreyId: element.baseStoreyId, topStoreyId: element.topStoreyId,
      levelStoreyId: element.levelStoreyId, designLinks: element.designLinks,
      slabResult: element.type === 'slab' && element.slabInstance && element.slabInstance.results
        ? { edgeLoads: element.slabInstance.results.analysis && element.slabInstance.results.analysis.edgeLoads,
          openingsConsidered: element.slabInstance.results.analysis && element.slabInstance.results.analysis.openingsConsidered,
          sourceSignature: element.slabInstance.results.sourceSignature }
        : null,
    }));
    const snapshot = stable({ revision: Number(model && model.revision) || 0, physical, connections: model && model.elementConnections || [], registry: model && model.elementRegistry || [] });
    let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
    for (let i = 0; i < snapshot.length; i += 1) {
      const code = snapshot.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 0x01000193);
      h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b);
    }
    return `takedown-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  }

  function compute(model, opts = {}) {
    const els = new Map((model.physicalElements || []).map((e) => [e.id, e]));
    const conns = model.elementConnections || [];
    const reg = new Map((model.elementRegistry || []).map((r) => [r.id, r]));
    const warnings = [], out = {};
    const rec = (e) => out[e.id] || (out[e.id] = { type: e.type, factoredKN: 0, serviceKN: 0, selfWeightKN: 0, lineLoadKNperM: 0, sources: [] });
    const area = (e) => (reg.get(e.id) && reg.get(e.id).measurements.sectionArea) || (Number(e.width) || 0) * (Number(e.depth) || 0);
    const warn = (code, id, message) => warnings.push({ code, elementId: id, message });

    // ---- 1. slabs -> beam line loads
    const beams = [...els.values()].filter((e) => e.type === 'beam');
    const lineLoad = new Map(beams.map((b) => [b.id, 0]));
    const beamKey = (id) => beams.find((b) => b.id === id || (b.designLinks && b.designLinks.beam === id));
    for (const s of els.values()) {
      if (s.type !== 'slab') continue;
      const inst = s.slabInstance, analysis = inst && inst.results && inst.results.analysis;
      const edges = analysis && analysis.edgeLoads;
      if ((s.openings || []).length && !(analysis && analysis.openingsConsidered === true)) {
        warn('SLAB_OPENING_ANALYSIS_REQUIRED', s.id, `${s.name}: this physical panel has ${s.openings.length} opening(s). The current slab analysis does not certify opening redistribution, so its edge loads are not transferred.`);
        continue;
      }
      if (!edges) { warn('SLAB_NOT_ANALYSED', s.id, `${s.name}: slab has no analysis result, so it contributes no load.`); continue; }
      for (const l of edges) {
        if (!(l.equivalentUniform > 0)) continue;
        const supportIds = Array.isArray(l.supportBeamIds) && l.supportBeamIds.length
          ? l.supportBeamIds : (l.supportBeamId ? [l.supportBeamId] : []);
        const supported = [...new Set(supportIds.map(beamKey).filter(Boolean))];
        if (!supported.length) { warn('SLAB_EDGE_UNSUPPORTED', s.id, `${s.name}: ${l.edge} edge (${l.equivalentUniform} kN/m) has no supporting beam assigned; load not transferred.`); continue; }
        supported.forEach((b) => {
          lineLoad.set(b.id, lineLoad.get(b.id) + l.equivalentUniform);
          rec(b).sources.push({ from: s.id, kind: 'slab-edge', edge: l.edge, value: l.equivalentUniform, unit: 'kN/m' });
        });
      }
    }

    // ---- 2. beams (supported beams first) -> end reactions
    const carried = new Map(beams.map((b) => [b.id, []])); // point loads from framing beams {t, P, from}
    const colIn = new Map();                               // column id -> [{from, P}]
    const addCol = (id, from, P) => (colIn.get(id) || colIn.set(id, []).get(id)).push({ from, P });
    const bb = conns.filter((c) => c.type === 'beam-beam'), bc = conns.filter((c) => c.type === 'beam-column');
    const done = new Set(); let guard = beams.length + 1;
    const pending = new Set(beams.map((b) => b.id));
    while (pending.size && guard--) {
      for (const id of [...pending]) {
        const b = els.get(id);
        if ([...pending].some((p) => p !== id && bb.some((c) => c.fromElementId === p && c.toElementId === id))) continue; // wait for beams framing into this one
        pending.delete(id); done.add(id);
        const L = Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y) / 1000;
        const sw = area(b) / 1e6 * GAMMA_C * FACTOR, w = lineLoad.get(id) + sw;
        const r = rec(b); r.lineLoadKNperM = round(w); r.selfWeightKN = round(sw * L); r.factoredKN = round(w * L);
        let Rs = w * L / 2, Re = w * L / 2;
        for (const p of carried.get(id)) { Rs += p.P * (1 - p.t); Re += p.P * p.t; r.factoredKN = round(r.factoredKN + p.P); r.sources.push({ from: p.from, kind: 'beam-reaction', value: round(p.P), unit: 'kN' }); }
        const near = (pt, q) => Math.hypot(pt.x - q.x, pt.y - q.y) < 1;
        const place = (R, end, pt) => {
          const onBeam = bb.find((c) => c.fromElementId === id && c.location && near(c.location, pt));
          if (onBeam) { const t = els.get(onBeam.toElementId), len = Math.hypot(t.end.x - t.start.x, t.end.y - t.start.y) || 1;
            const tt = Math.min(1, Math.max(0, ((pt.x - t.start.x) * (t.end.x - t.start.x) + (pt.y - t.start.y) * (t.end.y - t.start.y)) / (len * len)));
            carried.get(t.id).push({ t: tt, P: R, from: id }); return; }
          const col = bc.find((c) => (c.fromElementId === id || c.toElementId === id) && c.location && near(c.location, pt));
          if (!col) { warn('BEAM_END_UNSUPPORTED', id, `${b.name}: ${end} end is not supported by a column or beam; ${round(R)} kN not transferred.`); return; }
          addCol(col.fromElementId === id ? col.toElementId : col.fromElementId, id, R);
        };
        place(Rs, 'start', b.start); place(Re, 'end', b.end);
      }
    }
    if (pending.size) warn('BEAM_CYCLE', [...pending][0], 'Beam-to-beam support forms a loop; those beams were skipped.');

    // ---- 3. columns, top storey down
    const cols = [...els.values()].filter((e) => e.type === 'column');
    const baseZ = (c) => { const m = reg.get(c.id); return m && m.measurements.basePoint ? m.measurements.basePoint.z : 0; };
    cols.sort((a, b) => baseZ(b) - baseZ(a));
    const stack = conns.filter((c) => c.type === 'column-stack'); // from = lower, to = upper
    const colTotal = new Map();
    for (const c of cols) {
      const m = reg.get(c.id), h = (m && m.measurements.height || 0) / 1000;
      const r = rec(c), sw = area(c) / 1e6 * h * GAMMA_C * FACTOR;
      let P = sw; r.selfWeightKN = round(sw);
      r.sources.push({ from: c.id, kind: 'self-weight', value: round(sw), unit: 'kN' });
      for (const i of colIn.get(c.id) || []) { P += i.P; r.sources.push({ from: i.from, kind: 'beam-reaction', value: round(i.P), unit: 'kN' }); }
      for (const s of stack.filter((x) => x.fromElementId === c.id)) { const up = colTotal.get(s.toElementId) || 0; P += up; r.sources.push({ from: s.toElementId, kind: 'column-above', value: round(up), unit: 'kN' }); }
      colTotal.set(c.id, P); r.factoredKN = round(P); r.serviceKN = round(P / FACTOR);
      if (!(colIn.get(c.id) || []).length && !stack.some((x) => x.fromElementId === c.id)) warn('COLUMN_NO_LOAD_PATH', c.id, `${c.name}: no beam or column above delivers load; only self-weight is counted.`);
    }
    // ---- 4. footings
    for (const f of els.values()) {
      if (f.type !== 'footing') continue;
      const r = rec(f);
      conns.filter((c) => c.type === 'column-footing' && c.toElementId === f.id).forEach((c) => {
        const P = colTotal.get(c.fromElementId) || 0; r.factoredKN = round(r.factoredKN + P); r.sources.push({ from: c.fromElementId, kind: 'column-base', value: round(P), unit: 'kN' }); });
      r.serviceKN = round(r.factoredKN / FACTOR);
      if (!r.sources.length) warn('FOOTING_NO_COLUMN', f.id, `${f.name}: no column sits on this footing.`);
    }
    return { method: NOTE, factor: FACTOR, byElement: out, warnings, inputSignature: sourceSignature(model) };
  }

  function apply(model) {
    const res = compute(model);
    (model.physicalElements || []).forEach((e) => { if (res.byElement[e.id]) e.derivedLoads = Object.assign({ basis: res.method, generatedAt: new Date().toISOString(), readOnly: true }, res.byElement[e.id]); else delete e.derivedLoads; });
    model.loadTakedown = { generatedAt: new Date().toISOString(), sourceRevision: Number(model.revision) || 0, inputSignature: res.inputSignature, warnings: res.warnings, method: res.method };
    return res;
  }

  const SRC = 'building-takedown';
  /** Writes a clearly-labelled "From building" load case into the column type (governing instance,
   *  because one column type is shared by all its instances) and into each single-column footing
   *  instance. Replaces only its own previous case; hand-entered cases are untouched. Cached design
   *  results of the affected members are cleared so they must be recalculated. */
  function applyToDesigns(state) {
    const model = state.buildingModel, res = apply(model), report = { columns: 0, footings: 0, skipped: [] };
    const els = model.physicalElements || [];
    const swap = (cases, c) => { const i = cases.findIndex((x) => x.source === SRC); if (i >= 0) cases.splice(i, 1); cases.push(c); };
    (state.columns || []).forEach((def) => {
      const inst = els.filter((e) => e.type === 'column' && e.designLinks && e.designLinks.column === def.id && res.byElement[e.id]);
      if (!inst.length) return;
      const gov = inst.reduce((a, b) => (res.byElement[b.id].serviceKN > res.byElement[a.id].serviceKN ? b : a));
      def.loads = def.loads || { cases: [] }; def.loads.cases = def.loads.cases || [];
      swap(def.loads.cases, { id: 'lc_building_' + def.id, source: SRC, type: 'DL', label: `From building (governing: ${gov.name}, ${inst.length} instance${inst.length > 1 ? 's' : ''})`, P: res.byElement[gov.id].serviceKN, Mx: 0, My: 0, Vx: 0, Vy: 0, T: 0 });
      report.columns++;
    });
    els.filter((e) => e.type === 'footing' && res.byElement[e.id]).forEach((e) => {
      const def = (state.footings || []).find((f) => e.designLinks && f.id === e.designLinks.footing);
      if (!def) return;
      if (String(def.profileType || '').startsWith('combined-')) { report.skipped.push(`${e.name}: combined footing — assign column loads manually`); return; }
      if (!e.footingInstance) e.footingInstance = global.App.FootingModel.instanceData(def);
      const cases = e.footingInstance.loads.cases = e.footingInstance.loads.cases || [];
      swap(cases, global.App.FootingModel.normalizeLoadCase({ id: 'fl_building_' + e.id, source: SRC, type: 'DL', label: 'From building', axial: res.byElement[e.id].serviceKN }));
      e.footingInstance.results = null; e.footingInstance.status = 'not-calculated';
      report.footings++;
    });
    return Object.assign(res, { applied: report });
  }
  global.App = global.App || {};
  global.App.LoadTakedown = { compute, apply, applyToDesigns, sourceSignature };
})(typeof window !== 'undefined' ? window : globalThis);
