/**
 * BulkSlabAnalysis — instance-aware slab analysis for the shared physical model.
 *
 * Each physical slab is resolved through ProjectState.getSlabForPhysicalInstance()
 * so its own plan dimensions, loads, supports, reinforcement and mapped edge
 * beams are used. This invokes the existing IS 456 strip/coefficient design
 * route; it is NOT a plate/shell finite-element analysis.
 */
(function (global) {
  'use strict';

  const FAMILY = 'slab';
  const round = (value, dp = 3) => Number((Number(value) || 0).toFixed(dp));
  const stable = (value) => {
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  };
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `slab-${(h >>> 0).toString(16).padStart(8, '0')}`;
  }
  function supportBeamSnapshot(state, slab) {
    const ids = new Set();
    const map = slab && slab.supports && slab.supports.edgeBeamIds || {};
    Object.values(map).forEach((value) => {
      (Array.isArray(value) ? value : value ? [value] : []).forEach((id) => ids.add(id));
    });
    const byId = new Map((state.buildingModel.physicalElements || []).map((element) => [element.id, element]));
    return [...ids].sort().map((id) => {
      const beam = byId.get(id);
      return beam ? { id, type: beam.type, start: beam.start || null, end: beam.end || null, width: beam.width, depth: beam.depth, profileType: beam.profileType } : { id, missing: true };
    });
  }
  function sourceSignature(state, element, resolvedSlab) {
    const definition = state.getSlab(element.designLinks && element.designLinks.slab);
    const snapshot = {
      definition: definition && {
        id: definition.id, profileType: definition.profileType, typeDefinitionId: definition.typeDefinitionId,
        geometry: definition.geometry, materials: definition.materials, designCode: definition.designCode,
      },
      resolved: resolvedSlab && {
        profileType: resolvedSlab.profileType, geometry: resolvedSlab.geometry, materials: resolvedSlab.materials,
        loads: resolvedSlab.loads, supports: resolvedSlab.supports, reinforcement: resolvedSlab.reinforcement,
        detailing: resolvedSlab.detailing, designCode: resolvedSlab.designCode,
      },
      physical: {
        id: element.id, corners: element.corners || [], openings: element.openings || [],
        thickness: element.thickness, storeyId: element.storeyId,
        gridRefs: element.gridRefs || null, designLink: element.designLinks && element.designLinks.slab || null,
      },
      supportBeams: supportBeamSnapshot(state, resolvedSlab),
    };
    return hash(stable(snapshot));
  }
  function isCurrent(state, element) {
    if (!state || !element || element.type !== FAMILY || !element.designLinks || !element.designLinks.slab) return false;
    const result = element.slabInstance && element.slabInstance.results;
    if (!result || !result.sourceSignature) return false;
    try {
      const resolved = state.getSlabForPhysicalInstance(element.id);
      return !!resolved && result.sourceSignature === sourceSignature(state, element, resolved);
    } catch (_) { return false; }
  }
  function analyzeOne(state, element) {
    const definitionId = element.designLinks && element.designLinks.slab;
    if (!definitionId) throw new Error('Physical slab is not linked to a slab design definition.');
    const definition = state.getSlab(definitionId);
    if (!definition) throw new Error(`Linked slab definition ${definitionId} is missing.`);
    const slab = state.getSlabForPhysicalInstance(element.id);
    if (!slab) throw new Error('Could not resolve physical slab instance data.');
    const analysis = global.App.SlabAnalysis.analyse(slab);
    const design = global.App.SlabAnalysis.design(slab, analysis);
    const generatedAt = new Date().toISOString();
    const signature = sourceSignature(state, element, slab);
    const positiveEdges = (analysis.edgeLoads || []).filter((edge) => Number(edge.equivalentUniform) > 0);
    const unsupportedEdges = positiveEdges.filter((edge) => {
      const ids = edge.supportBeamIds && edge.supportBeamIds.length ? edge.supportBeamIds : edge.supportBeamId ? [edge.supportBeamId] : [];
      return !ids.length;
    });
    const hasOpenings = Array.isArray(element.openings) && element.openings.length > 0;
    const warnings = [...(analysis.warnings || []), ...(design.warnings || [])];
    if (hasOpenings) warnings.push(`Physical panel has ${element.openings.length} opening(s). The current strip/coefficient method does not certify opening redistribution; Load Take-down will continue to withhold these edge loads.`);
    if (unsupportedEdges.length) warnings.push(`${unsupportedEdges.length} loaded edge(s) have no resolved physical supporting beam. Those edge loads will not be transferred.`);
    return {
      definitionId,
      physicalId: element.id,
      result: {
        analysis: Object.assign({}, analysis, {
          sourceSignature: signature,
          physicalElementId: element.id,
          sourceMethod: 'instance-aware IS 456 strip/coefficient analysis',
          openingsConsidered: false,
        }),
        design,
        bbs: null,
        generatedAt,
        sourceSignature: signature,
        sourceInstanceRevision: Number(element.slabInstance && element.slabInstance.sourceRevision) || 0,
        sourceModelRevision: Number(state.buildingModel.revision) || 0,
        status: design.status || 'review-required',
        warnings,
        supportSummary: {
          loadedEdges: positiveEdges.length,
          supportedEdges: positiveEdges.length - unsupportedEdges.length,
          unsupportedEdges: unsupportedEdges.length,
        },
      },
    };
  }
  function run(state, options = {}) {
    if (!state || !state.buildingModel || typeof state.getSlabForPhysicalInstance !== 'function') throw new Error('A loaded SteelIQ project is required.');
    if (!global.App.SlabAnalysis) throw new Error('Slab analysis engine is not loaded.');
    const selected = Array.isArray(options.physicalIds) && options.physicalIds.length ? new Set(options.physicalIds) : null;
    const onlyStale = options.onlyStale === true;
    const physical = (state.buildingModel.physicalElements || []).filter((element) => element.type === FAMILY && (!selected || selected.has(element.id)));
    const entries = [], skipped = [], failures = [], statusCounts = { 'review-required': 0, 'checks-failed': 0, pass: 0 };
    let alreadyCurrent = 0, unsupportedEdges = 0, openingPanels = 0;
    physical.forEach((element) => {
      if (onlyStale && isCurrent(state, element)) { alreadyCurrent += 1; return; }
      try {
        if (!element.designLinks || !element.designLinks.slab) {
          skipped.push({ physicalId: element.id, name: element.name, code: 'UNLINKED_SLAB', message: `${element.name}: no linked slab design definition.` });
          return;
        }
        const entry = analyzeOne(state, element);
        entries.push(entry);
        const status = entry.result.status;
        statusCounts[status] = (statusCounts[status] || 0) + 1;
        unsupportedEdges += entry.result.supportSummary.unsupportedEdges;
        if ((element.openings || []).length) openingPanels += 1;
      } catch (error) {
        failures.push({ physicalId: element.id, name: element.name, code: 'SLAB_ANALYSIS_FAILED', message: `${element.name}: ${error.message || 'Analysis failed.'}` });
      }
    });
    if (entries.length && typeof state.storeSlabInstanceResultsBatch === 'function') {
      state.storeSlabInstanceResultsBatch(entries);
    } else if (entries.length) {
      throw new Error('Project state does not support atomic batch result storage.');
    }
    return {
      total: physical.length,
      analyzed: entries.length,
      alreadyCurrent,
      skipped: skipped.length,
      failed: failures.length,
      statusCounts,
      unsupportedEdges,
      openingPanels,
      skippedItems: skipped,
      failures,
      generatedAt: new Date().toISOString(),
      method: 'Instance-aware IS 456 strip / coefficient analysis and member design checks. Not a plate/shell finite-element analysis.',
    };
  }
  function summary(state) {
    const slabs = (state && state.buildingModel && state.buildingModel.physicalElements || []).filter((element) => element.type === FAMILY);
    return slabs.reduce((out, element) => {
      if (!element.designLinks || !element.designLinks.slab) out.unlinked += 1;
      else if (!element.slabInstance || !element.slabInstance.results) out.missing += 1;
      else if (!isCurrent(state, element)) out.stale += 1;
      else {
        out.current += 1;
        const status = element.slabInstance.results.status || 'review-required';
        out.statusCounts[status] = (out.statusCounts[status] || 0) + 1;
      }
      return out;
    }, { total: slabs.length, current: 0, missing: 0, stale: 0, unlinked: 0, statusCounts: {} });
  }

  global.App = global.App || {};
  global.App.BulkSlabAnalysis = { run, analyzeOne, sourceSignature, isCurrent, summary };
})(typeof window !== 'undefined' ? window : globalThis);
