/**
 * ModelAudit — integrity, reference and analysis-readiness diagnostics.
 * This audits data consistency only; it does not certify structural safety,
 * member adequacy, code compliance or global analysis convergence.
 */
(function (global) {
  'use strict';
  const FAMILIES = {
    column: 'columns', beam: 'beams', footing: 'footings', slab: 'slabs', wall: 'walls', stair: 'stairs',
  };
  const SEVERITY = { error: 0, warning: 1, info: 2 };
  const push = (issues, severity, code, message, elementId = null, family = null, details = null) => {
    issues.push({ severity, code, message, elementId, family, details });
  };
  const byId = (items, id) => (items || []).find((item) => item && item.id === id) || null;

  function audit(state) {
    if (!state || !state.buildingModel) throw new Error('No active project model is available.');
    const model = state.buildingModel, issues = [];
    const elements = Array.isArray(model.physicalElements) ? model.physicalElements : [];
    const ids = new Set(), duplicateIds = new Set();
    elements.forEach((element) => {
      if (!element || !element.id) { push(issues, 'error', 'MISSING_ELEMENT_ID', 'A physical element has no stable ID.'); return; }
      if (ids.has(element.id)) duplicateIds.add(element.id);
      ids.add(element.id);
    });
    duplicateIds.forEach((id) => push(issues, 'error', 'DUPLICATE_ELEMENT_ID', `Physical element ID ${id} is duplicated.`, id));

    const baseIssues = global.App.BuildingModel && global.App.BuildingModel.validate ? global.App.BuildingModel.validate(model) : [];
    baseIssues.forEach((issue) => issues.push(Object.assign({ family: null, details: null }, issue)));

    const families = {};
    Object.keys(FAMILIES).forEach((family) => { families[family] = { total: 0, linked: 0, unlinked: 0, resultCurrent: 0, resultMissing: 0, resultStale: 0 }; });
    const storeyIds = new Set((model.storeys || []).map((storey) => storey.id));
    const gridX = new Set((model.grids && model.grids.x || []).map((grid) => grid.id));
    const gridY = new Set((model.grids && model.grids.y || []).map((grid) => grid.id));
    const definitions = {};
    Object.keys(FAMILIES).forEach((family) => { definitions[family] = state[FAMILIES[family]] || []; });

    elements.forEach((element) => {
      const family = element && element.type;
      if (!FAMILIES[family]) return;
      const counts = families[family]; counts.total += 1;
      const linkId = element.designLinks && element.designLinks[family];
      const definition = linkId ? byId(definitions[family], linkId) : null;
      if (linkId && !definition) {
        push(issues, 'error', 'MISSING_DESIGN_DEFINITION', `${element.name || element.id}: linked ${family} definition ${linkId} does not exist.`, element.id, family);
      } else if (!linkId) {
        counts.unlinked += 1;
        if (family !== 'stair') push(issues, 'warning', 'UNLINKED_PHYSICAL_ELEMENT', `${element.name || element.id}: physical ${family} has no linked design definition.`, element.id, family);
      } else counts.linked += 1;

      const checkLevel = (key, label) => {
        if (element[key] && !storeyIds.has(element[key])) push(issues, 'error', 'MISSING_STOREY_REFERENCE', `${element.name || element.id}: ${label} references a missing storey.`, element.id, family);
      };
      ['baseStoreyId', 'topStoreyId', 'storeyId', 'levelStoreyId'].forEach((key) => checkLevel(key, key));
      const checkGrid = (axis, id, label) => {
        if (id && !(axis === 'x' ? gridX : gridY).has(id)) push(issues, 'error', 'MISSING_GRID_REFERENCE', `${element.name || element.id}: ${label} references a missing ${axis.toUpperCase()} grid.`, element.id, family);
      };
      checkGrid('x', element.gridXId, 'X-grid'); checkGrid('y', element.gridYId, 'Y-grid');
      [['startGrid', 'start'], ['endGrid', 'end']].forEach(([refKey, label]) => {
        const ref = element[refKey]; if (ref) { checkGrid('x', ref.xId, `${label} X-grid`); checkGrid('y', ref.yId, `${label} Y-grid`); }
      });
      const refs = element.gridRefs;
      if (refs) { checkGrid('x', refs.xStartId, 'slab start X-grid'); checkGrid('x', refs.xEndId, 'slab end X-grid'); checkGrid('y', refs.yStartId, 'slab start Y-grid'); checkGrid('y', refs.yEndId, 'slab end Y-grid'); }

      const instanceKeys = { column: 'instanceLoads', beam: 'instanceLoads', footing: 'footingInstance', slab: 'slabInstance', wall: 'wallInstance', stair: 'stairInstance' };
      const instance = instanceKeys[family] ? element[instanceKeys[family]] : null;
      if (!instance) {
        counts.resultMissing += 1;
        push(issues, 'warning', 'INSTANCE_DATA_MISSING', `${element.name || element.id}: physical ${family} is missing its per-instance input data. Repair or relink this element before analysis.`, element.id, family);
      } else if (instance.results) {
        const isCurrent = family === 'slab' && global.App.BulkSlabAnalysis
          ? global.App.BulkSlabAnalysis.isCurrent(state, element)
          : instance.status === 'calculated';
        if (isCurrent) counts.resultCurrent += 1;
        else {
          counts.resultStale += 1;
          push(issues, 'warning', 'STALE_INSTANCE_RESULT', `${element.name || element.id}: stored ${family} result does not match the current inputs or source model. Recalculate it.`, element.id, family);
        }
      } else {
        counts.resultMissing += 1;
      }
    });

    const connectionIds = new Set(elements.map((element) => element && element.id));
    const connectionRows = Array.isArray(model.elementConnections) ? model.elementConnections : [];
    connectionRows.forEach((connection) => {
      if (!connectionIds.has(connection.fromElementId) || !connectionIds.has(connection.toElementId)) {
        push(issues, 'error', 'DANGLING_CONNECTION', `A ${connection.type || 'structural'} connection references a missing physical element.`, connection.fromElementId || connection.toElementId);
      }
    });
    if (model.connectivity && Number(model.connectivity.sourceRevision) !== Number(model.revision || 0)) {
      push(issues, 'warning', 'CONNECTIVITY_STALE', 'Structural connectivity is out of date. Rebuild the physical model connections.');
    }
    const analytical = model.analytical || {};
    const analyticalCurrent = analytical.status === 'current' && Number(analytical.sourceRevision) === Number(model.revision || 0);
    if (!analyticalCurrent) push(issues, 'info', 'ANALYTICAL_MODEL_NOT_CURRENT', 'The analytical geometry representation is not current. Generate it after resolving physical-model changes.');
    if (analyticalCurrent) {
      (analytical.issues || []).forEach((issue) => push(issues, issue.severity === 'error' ? 'error' : 'warning', issue.code || 'ANALYTICAL_MODEL_ISSUE', issue.message || 'Analytical model issue.', issue.elementId || null));
    }
    if (!elements.length) push(issues, 'info', 'EMPTY_PHYSICAL_MODEL', 'No physical building elements have been placed yet.');

    const loadResult = model.loadTakedown;
    if (loadResult) {
      const signatureCurrent = global.App.LoadTakedown && typeof global.App.LoadTakedown.sourceSignature === 'function'
        ? loadResult.inputSignature === global.App.LoadTakedown.sourceSignature(model)
        : Number(loadResult.sourceRevision) === Number(model.revision || 0);
      if (!signatureCurrent) push(issues, 'warning', 'LOAD_TAKEDOWN_STALE', 'The saved Load Take-down result no longer matches the current physical geometry, connectivity or slab analysis results. Recalculate it.');
    }
    const slabSummary = global.App.BulkSlabAnalysis ? global.App.BulkSlabAnalysis.summary(state) : null;
    if (slabSummary && slabSummary.missing) push(issues, 'info', 'SLAB_ANALYSIS_MISSING', `${slabSummary.missing} linked physical slab(s) have not been analysed.`);
    if (slabSummary && slabSummary.stale) push(issues, 'warning', 'SLAB_ANALYSIS_STALE', `${slabSummary.stale} physical slab analysis result(s) are stale.`);
    if (slabSummary && slabSummary.unlinked) push(issues, 'warning', 'SLAB_UNLINKED', `${slabSummary.unlinked} physical slab(s) are not linked to a design definition.`);

    issues.sort((a, b) => (SEVERITY[a.severity] ?? 9) - (SEVERITY[b.severity] ?? 9) || String(a.family || '').localeCompare(String(b.family || '')) || String(a.message).localeCompare(String(b.message)));
    const counts = issues.reduce((out, issue) => { out[issue.severity] = (out[issue.severity] || 0) + 1; return out; }, { error: 0, warning: 0, info: 0 });
    return {
      generatedAt: new Date().toISOString(), sourceRevision: Number(model.revision) || 0,
      totalElements: elements.length, families, counts, issues,
      analytical: { status: analyticalCurrent ? 'current' : (analytical.status || 'not-generated'), nodes: (analytical.nodes || []).length, members: (analytical.members || []).length, shells: (analytical.shells || []).length },
      connectivity: { status: model.connectivity && model.connectivity.sourceRevision === model.revision ? 'current' : 'stale', connections: connectionRows.length },
      slabAnalysis: slabSummary,
      scope: 'Model integrity and analysis-readiness checks only. This report does not certify structural safety, code compliance, member design adequacy or global analysis convergence.',
    };
  }

  global.App = global.App || {};
  global.App.ModelAudit = { audit };
})(typeof window !== 'undefined' ? window : globalThis);
