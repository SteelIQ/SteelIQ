/**
 * Clearance / collision engine — bar-bar, bar-tie, tie-tie, boundary, hooks, development.
 * Consumes GeomKernel + Geometry.resolveBars / buildTieCenterline.
 */
(function (global) {
  'use strict';

  function K() { return global.App.GeomKernel; }
  function Geo() { return global.App.Geometry; }

  function clearanceResult(value, required, rule, code) {
    if (K() && K().clearanceResult) return K().clearanceResult(value, required, rule, code);
    return {
      value: Math.round((value || 0) * 100) / 100,
      unit: 'mm',
      required: required || 0,
      status: (value || 0) >= (required || 0) - 0.05 ? 'PASS' : 'FAIL',
      rule: rule || '',
      code: code || '',
    };
  }

  function barBarClearances(column) {
    const Geometry = Geo();
    const { bars } = Geometry.resolveBars(column);
    const required = (column.placement && column.placement.minimumClearSpacing) || 25;
    const code = (column.design && column.design.designCode) || '';
    const results = [];
    for (let i = 0; i < bars.length; i++) {
      for (let j = i + 1; j < bars.length; j++) {
        const a = bars[i], b = bars[j];
        const centerDist = Geometry.dist(a, b);
        const clear = centerDist - a.diameter / 2 - b.diameter / 2;
        results.push(Object.assign(
          clearanceResult(clear, required, 'min clear spacing between longitudinal bars', code),
          {
            kind: 'bar-bar',
            barA: { groupId: a.groupId, index: a.index, diameter: a.diameter },
            barB: { groupId: b.groupId, index: b.index, diameter: b.diameter },
            centerDistance: centerDist,
          }
        ));
      }
    }
    return results;
  }

  function barBoundaryClearances(column) {
    const Geometry = Geo();
    const outline = Geometry.buildOutline(column);
    const { bars } = Geometry.resolveBars(column);
    const cover = (column.geometry && column.geometry.cover && column.geometry.cover.nominal) || 40;
    const code = (column.design && column.design.designCode) || '';
    const verts = outline.vertices || [];
    const results = [];
    bars.forEach((b) => {
      let edgeDist;
      if (outline.isCircle && outline.circle) {
        const r = Math.hypot(b.x - outline.circle.cx, b.y - outline.circle.cy);
        edgeDist = outline.circle.r - r - b.diameter / 2;
      } else if (K() && K().distancePointToPolygonBoundary) {
        edgeDist = K().distancePointToPolygonBoundary(b, verts) - b.diameter / 2;
      } else {
        edgeDist = cover; // fallback
      }
      results.push(Object.assign(
        clearanceResult(edgeDist, cover, 'nominal clear cover to longitudinal bar', code),
        { kind: 'bar-boundary', bar: { groupId: b.groupId, index: b.index, diameter: b.diameter } }
      ));
    });
    return results;
  }

  function tieBoundaryClearances(column) {
    const Geometry = Geo();
    const outline = Geometry.buildOutline(column);
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const cover = (column.geometry && column.geometry.cover && column.geometry.cover.nominal) || 40;
    const code = (column.design && column.design.designCode) || '';
    const results = [];
    ties.forEach((tie) => {
      const tc = Geometry.buildTieCenterline(column, tie);
      if (!tc.path) return;
      // min distance from path samples to boundary, minus half tie dia
      const samples = (K() && K().samplePath) ? K().samplePath(tc.path, 8) : (tc.ring || []);
      let minEdge = Infinity;
      samples.forEach((p) => {
        let d;
        if (outline.isCircle && outline.circle) {
          const r = Math.hypot(p.x - outline.circle.cx, p.y - outline.circle.cy);
          d = outline.circle.r - r;
        } else if (K() && K().distancePointToPolygonBoundary) {
          d = K().distancePointToPolygonBoundary(p, outline.vertices || []);
        } else d = cover;
        minEdge = Math.min(minEdge, d);
      });
      const clear = minEdge - (tie.diameter || 8) / 2;
      results.push(Object.assign(
        clearanceResult(clear, cover, 'cover to tie centerline (minus half dia)', code),
        { kind: 'tie-boundary', tieId: tie.id, diameter: tie.diameter }
      ));
    });
    return results;
  }

  function barTieClearances(column) {
    const Geometry = Geo();
    const { bars } = Geometry.resolveBars(column);
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const code = (column.design && column.design.designCode) || '';
    const results = [];
    ties.forEach((tie) => {
      const tc = Geometry.buildTieCenterline(column, tie);
      if (!tc.path || !K()) return;
      bars.forEach((b) => {
        const dCenter = K().distancePointToPath(b, tc.path);
        const clear = dCenter - b.diameter / 2 - (tie.diameter || 8) / 2;
        // ties should contact bars (clear ~ 0); negative means penetration
        results.push(Object.assign(
          clearanceResult(clear, -0.5, 'bar-to-tie clear (contact expected ≈0)', code),
          {
            kind: 'bar-tie',
            bar: { groupId: b.groupId, index: b.index },
            tieId: tie.id,
            centerDistance: dCenter,
            status: clear >= -1 ? 'PASS' : 'FAIL', // allow slight numerical penetration
          }
        ));
      });
    });
    return results;
  }

  function tieTieClearances(column) {
    const Geometry = Geo();
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const code = (column.design && column.design.designCode) || '';
    const results = [];
    for (let i = 0; i < ties.length; i++) {
      for (let j = i + 1; j < ties.length; j++) {
        const a = Geometry.buildTieCenterline(column, ties[i]);
        const b = Geometry.buildTieCenterline(column, ties[j]);
        if (!a.path || !b.path || !K()) continue;
        const d = K().distancePathToPath(a.path, b.path, 5);
        const clear = d - (ties[i].diameter || 8) / 2 - (ties[j].diameter || 8) / 2;
        results.push(Object.assign(
          clearanceResult(clear, 0, 'tie-to-tie clear distance', code),
          { kind: 'tie-tie', tieA: ties[i].id, tieB: ties[j].id, centerDistance: d }
        ));
      }
    }
    return results;
  }

  function hookEndClearances(column) {
    const Geometry = Geo();
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const code = (column.design && column.design.designCode) || '';
    const results = [];
    ties.forEach((tie) => {
      const tc = Geometry.buildTieCenterline(column, tie);
      if (tc.overlap) {
        results.push({
          kind: 'hook-end-overlap',
          tieId: tie.id,
          status: tc.overlap.status,
          distance: tc.overlap.distance,
          value: tc.overlap.distance,
          unit: 'mm',
          required: (tie.diameter || 8) * 0.5,
          rule: 'path end / hook closing region',
          code,
        });
      }
      (tc.endClearances || []).forEach((ec) => {
        results.push(Object.assign({ kind: 'hook-end', tieId: tie.id, code }, ec));
      });
    });
    return results;
  }

  function developmentClearances(column) {
    // Screening: ensure floor height exceeds development length for largest bar
    const DevLap = global.App.DevLap;
    if (!DevLap) return [];
    const Geometry = Geo();
    const { bars } = Geometry.resolveBars(column);
    const code = (column.design && column.design.designCode) || '';
    const fy = (column.design && column.design.steelGrade) || column.steelGrade || 'Fe500';
    const fck = (column.design && column.design.concreteGrade) || column.concreteGrade || 'M25';
    const height = (column.geometry && column.geometry.height) || 3000;
    const results = [];
    const dias = [...new Set(bars.map((b) => b.diameter))];
    dias.forEach((dia) => {
      const ld = DevLap.developmentLength(dia, fy, fck, 'tension');
      results.push(Object.assign(
        clearanceResult(height, ld, 'storey height vs tension development length', code),
        { kind: 'development', diameter: dia, ldTension: ld }
      ));
    });
    return results;
  }

  function runAll(column) {
    if (global.App.ColumnModel && global.App.ColumnModel.normalizeColumn) {
      column = global.App.ColumnModel.normalizeColumn(column);
    }
    const groups = {
      barBar: barBarClearances(column),
      barBoundary: barBoundaryClearances(column),
      tieBoundary: tieBoundaryClearances(column),
      barTie: barTieClearances(column),
      tieTie: tieTieClearances(column),
      hookEnd: hookEndClearances(column),
      development: developmentClearances(column),
    };
    const all = [].concat(
      groups.barBar, groups.barBoundary, groups.tieBoundary,
      groups.barTie, groups.tieTie, groups.hookEnd, groups.development
    );
    const failed = all.filter((r) => r.status === 'FAIL');
    return {
      groups,
      all,
      failed,
      status: failed.length ? 'FAIL' : 'PASS',
      summary: {
        total: all.length,
        failed: failed.length,
        passed: all.length - failed.length,
      },
    };
  }

  global.App = global.App || {};
  global.App.Clearance = {
    clearanceResult,
    barBarClearances,
    barBoundaryClearances,
    tieBoundaryClearances,
    barTieClearances,
    tieTieClearances,
    hookEndClearances,
    developmentClearances,
    runAll,
  };
})(typeof window !== 'undefined' ? window : global);
