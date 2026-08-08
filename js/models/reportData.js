/**
 * ReportData — Phase 8 (data layer)
 */
(function (global) {
  'use strict';

  const Calc = global.App.Calc;

  const THEME_COLORS = [
    { name: 'Blue', hex: '#3B6FD6', tint: '#EAF0FC' },
    { name: 'Green', hex: '#1FA968', tint: '#E7F7EF' },
    { name: 'Orange', hex: '#E0741F', tint: '#FCEEE0' },
    { name: 'Purple', hex: '#7B5BD6', tint: '#F0EBFC' },
    { name: 'Gray', hex: '#5B6472', tint: '#EEF0F2' },
  ];

  function themeForIndex(i) {
    return THEME_COLORS[i % THEME_COLORS.length];
  }

  function buildColumnReportData(column, index) {
    const summary = Calc.columnSummary(column);
    const bbs = Calc.bbsSchedule(column);
    
    // Fallback load values if missing from state
    const defaultLoads = { design: { Pu: 0, Mux: 0, Muy: 0, Vux: 0, Vuy: 0 } };

    return {
      column,
      theme: themeForIndex(index),
      summary,
      bbs,
      loads: column.loads || defaultLoads, // Added Load Data
      qty: Number(column.quantity) || 1,
      totalWeightForQty: summary.totalSteelWeightKg * (Number(column.quantity) || 1),
      totalConcreteForQty: summary.concreteVolumeM3 * (Number(column.quantity) || 1),
    };
  }

  function buildProjectReportData(columns, project) {
    const totals = Calc.projectTotals(columns, project);
    const rows = columns.map((col, i) => {
      const s = Calc.columnSummary(col);
      const qty = Number(col.quantity) || 1;
      return {
        name: col.name,
        type: col.type,
        quantity: qty,
        steelPercent: s.steelPercent,
        status: s.status,
        weightPerColumnKg: s.totalSteelWeightKg,
        totalWeightKg: s.totalSteelWeightKg * qty,
        concreteVolumeM3: s.concreteVolumeM3 * qty,
      };
    });
    return { project, totals, rows };
  }

  global.App = global.App || {};
  global.App.ReportData = { THEME_COLORS, themeForIndex, buildColumnReportData, buildProjectReportData };
})(window);