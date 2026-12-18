/**
 * Price Library / Estimate Engine
 * ---------------------------------------------------------------------
 * Offline rate book. Rate history is stored in integer paise to avoid
 * floating-point currency drift. This is a browser/localStorage module;
 * a future database adapter can map amountMinorUnits to DECIMAL(14,2).
 *
 * Rates are user-supplied records, never live market quotations. A saved
 * project estimate stores a rate snapshot so later rate edits do not
 * silently rewrite a previous estimate.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'price-library-v1';
  const SCHEMA_VERSION = 1;
  const CATEGORY_LABELS = {
    material: 'Materials', labour: 'Labour', equipment: 'Equipment', other: 'Other',
  };

  function uid(prefix) {
    return `${prefix || 'id'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function toMinorUnits(value) {
    const raw = String(value == null ? '' : value).replace(/,/g, '').trim();
    if (!raw) throw new Error('Enter a rate.');
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw new Error('Enter a valid non-negative rate.');
    return Math.round((n + Number.EPSILON) * 100);
  }
  function fromMinorUnits(value) { return (Number(value) || 0) / 100; }
  function codeFromName(name) {
    return String(name || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 42) || uid('ITEM').toUpperCase();
  }

  const SEED_ITEMS = [
    ['REBAR_FE415', 'Fe415 reinforcement steel', 'material', 'kg', 'Reinforcement'],
    ['REBAR_FE500', 'Fe500 reinforcement steel', 'material', 'kg', 'Reinforcement'],
    ['REBAR_FE500D', 'Fe500D reinforcement steel', 'material', 'kg', 'Reinforcement'],
    ['REBAR_FE550', 'Fe550 reinforcement steel', 'material', 'kg', 'Reinforcement'],
    ['RMC_M20', 'Ready-mix concrete M20', 'material', 'm³', 'Concrete'],
    ['RMC_M25', 'Ready-mix concrete M25', 'material', 'm³', 'Concrete'],
    ['RMC_M30', 'Ready-mix concrete M30', 'material', 'm³', 'Concrete'],
    ['RMC_M35', 'Ready-mix concrete M35', 'material', 'm³', 'Concrete'],
    ['RMC_M40', 'Ready-mix concrete M40', 'material', 'm³', 'Concrete'],
    ['RMC_M45', 'Ready-mix concrete M45', 'material', 'm³', 'Concrete'],
    ['RMC_M50', 'Ready-mix concrete M50', 'material', 'm³', 'Concrete'],
    ['CEMENT_OPC43', 'OPC 43 grade cement', 'material', 'bag (50 kg)', 'Cement'],
    ['CEMENT_OPC53', 'OPC 53 grade cement', 'material', 'bag (50 kg)', 'Cement'],
    ['CEMENT_PPC', 'PPC cement', 'material', 'bag (50 kg)', 'Cement'],
    ['SAND_M_SAND', 'Manufactured sand (M-sand)', 'material', 'm³', 'Aggregates'],
    ['AGG_20MM', 'Coarse aggregate 20 mm', 'material', 'm³', 'Aggregates'],
    ['LABOUR_MASON', 'Mason', 'labour', 'day', 'Labour'],
    ['LABOUR_BAR_BENDER', 'Bar bender', 'labour', 'day', 'Labour'],
    ['LABOUR_CARPENTER', 'Carpenter', 'labour', 'day', 'Labour'],
    ['LABOUR_HELPER', 'Helper', 'labour', 'day', 'Labour'],
    ['EQUIP_MIXER', 'Concrete mixer hire', 'equipment', 'day', 'Equipment'],
    ['EQUIP_VIBRATOR', 'Needle vibrator hire', 'equipment', 'day', 'Equipment'],
  ];

  function createSeedLibrary() {
    return {
      schemaVersion: SCHEMA_VERSION,
      currency: 'INR',
      updatedAt: null,
      items: SEED_ITEMS.map(([code, name, category, unit, group]) => ({
        id: uid('price'), code, name, category, unit, group, archived: false, rateHistory: [],
      })),
    };
  }

  function normalizeLibrary(data) {
    const base = createSeedLibrary();
    if (!data || !Array.isArray(data.items)) return base;
    const byCode = new Map(data.items.filter((x) => x && x.code).map((x) => [x.code, x]));
    base.items = base.items.map((seed) => {
      const found = byCode.get(seed.code);
      return found ? Object.assign(seed, found, { rateHistory: Array.isArray(found.rateHistory) ? found.rateHistory : [] }) : seed;
    });
    data.items.filter((x) => x && x.code && !base.items.some((b) => b.code === x.code)).forEach((x) => {
      base.items.push(Object.assign({ id: uid('price'), category: 'other', unit: 'unit', archived: false, rateHistory: [] }, x));
    });
    base.currency = data.currency || 'INR';
    base.updatedAt = data.updatedAt || null;
    return base;
  }

  let _library = null;
  function load() {
    if (!_library) _library = normalizeLibrary(global.App.Storage.get(STORAGE_KEY, null));
    return _library;
  }
  function persist() {
    const lib = load();
    lib.updatedAt = new Date().toISOString();
    return global.App.Storage.set(STORAGE_KEY, lib);
  }
  function listItems(options) {
    const opts = options || {};
    return load().items.filter((item) => (opts.includeArchived || !item.archived)
      && (!opts.category || item.category === opts.category)
      && (!opts.search || `${item.code} ${item.name} ${item.group || ''}`.toLowerCase().includes(String(opts.search).toLowerCase()))
    ).slice().sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }
  function getItem(idOrCode) {
    return load().items.find((item) => item.id === idOrCode || item.code === idOrCode) || null;
  }
  function addItem(data) {
    const d = data || {};
    const name = String(d.name || '').trim();
    if (!name) throw new Error('Item name is required.');
    const requestedCode = String(d.code || '').trim();
    const code = (requestedCode || codeFromName(name)).toUpperCase();
    if (!code) throw new Error('Item code is required.');
    if (getItem(code)) throw new Error(`An item with code ${code} already exists.`);
    const category = CATEGORY_LABELS[d.category] ? d.category : 'other';
    const unit = String(d.unit || '').trim();
    if (!unit) throw new Error('Unit of measurement is required.');
    const item = { id: uid('price'), code, name, category, unit, group: String(d.group || ''), archived: false, rateHistory: [] };
    load().items.push(item);
    persist();
    return item;
  }
  function addRate(itemId, data) {
    const item = getItem(itemId);
    if (!item) throw new Error('Select a valid price item.');
    if (item.archived) throw new Error('Restore this item before adding a new rate.');
    const d = data || {};
    const amountMinorUnits = toMinorUnits(d.amount);
    const effectiveFrom = String(d.effectiveFrom || todayISO());
    const parsedDate = new Date(`${effectiveFrom}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== effectiveFrom) throw new Error('Enter a valid effective date.');
    const taxPct = Number(d.taxPercent || 0);
    if (!Number.isFinite(taxPct) || taxPct < 0 || taxPct > 100) throw new Error('Tax percentage must be between 0 and 100.');
    const record = {
      id: uid('rate'), amountMinorUnits, currency: d.currency || load().currency || 'INR',
      effectiveFrom, location: String(d.location || '').trim(), source: String(d.source || '').trim(),
      taxTreatment: d.taxTreatment === 'inclusive' ? 'inclusive' : 'exclusive',
      taxBasisPoints: Math.round(taxPct * 100), notes: String(d.notes || '').trim(), createdAt: new Date().toISOString(),
    };
    item.rateHistory.push(record);
    item.rateHistory.sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)) || String(a.createdAt).localeCompare(String(b.createdAt)));
    persist();
    return record;
  }
  function setArchived(itemId, archived) {
    const item = getItem(itemId);
    if (!item) return false;
    item.archived = !!archived;
    persist();
    return true;
  }
  function currentRate(itemOrCode, asOfDate) {
    const item = typeof itemOrCode === 'string' ? getItem(itemOrCode) : itemOrCode;
    if (!item || item.archived) return null;
    const date = asOfDate || todayISO();
    return (item.rateHistory || []).filter((rate) => rate.effectiveFrom <= date)
      .sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)) || String(b.createdAt).localeCompare(String(a.createdAt)))[0] || null;
  }

  function steelCode(grade) { return `REBAR_${String(grade || '').toUpperCase()}`; }
  function concreteCode(grade) { return `RMC_${String(grade || '').toUpperCase()}`; }

  function quantitiesForProject(columns, project) {
    const Calc = global.App.Calc;
    const steelByGrade = {};
    const concreteByGrade = {};
    (columns || []).forEach((column) => {
      const qty = Math.max(0, Number(column.quantity) || 1);
      const summary = Calc.columnSummary(column, project);
      const steelKey = String(column.steelGrade || 'Fe500').toUpperCase();
      const concreteKey = String(column.concreteGrade || 'M25').toUpperCase();
      steelByGrade[steelKey] = (steelByGrade[steelKey] || 0) + (summary.totalSteelWeightKg * qty);
      concreteByGrade[concreteKey] = (concreteByGrade[concreteKey] || 0) + (summary.concreteVolumeM3 * qty);
    });
    return { steelByGrade, concreteByGrade };
  }

  /** Commercial estimation consumes calculated quantities; it never
   *  changes or participates in structural calculations. */
  function estimateQuantities(steelByGrade, concreteByGrade, project, asOfDate) {
    steelByGrade = steelByGrade || {};
    concreteByGrade = concreteByGrade || {};
    const lines = [];
    const missingRates = [];
    let totalSteelCost = 0;
    let totalConcreteCost = 0;
    const usedRates = [];

    Object.keys(steelByGrade).sort().forEach((grade) => {
      const quantity = steelByGrade[grade];
      const code = steelCode(grade);
      const item = getItem(code);
      const rate = currentRate(item, asOfDate);
      const legacyRate = Number(project && project.steelRatePerKg) > 0 ? Number(project.steelRatePerKg) : null;
      const unitRate = rate ? fromMinorUnits(rate.amountMinorUnits) : legacyRate;
      if (unitRate == null) {
        missingRates.push({ code, description: `${grade} reinforcement steel`, unit: 'kg' });
        return;
      }
      const cost = quantity * unitRate;
      totalSteelCost += cost;
      lines.push({ code, description: item ? item.name : `${grade} reinforcement steel`, quantity, unit: 'kg', unitRate, cost, rateId: rate && rate.id, source: rate ? rate.source : 'Legacy project rate' });
      if (rate) usedRates.push({ itemCode: code, itemName: item.name, rateId: rate.id, amountMinorUnits: rate.amountMinorUnits, currency: rate.currency, effectiveFrom: rate.effectiveFrom, source: rate.source, location: rate.location, taxTreatment: rate.taxTreatment, taxBasisPoints: rate.taxBasisPoints });
    });
    Object.keys(concreteByGrade).sort().forEach((grade) => {
      const quantity = concreteByGrade[grade];
      const code = concreteCode(grade);
      const item = getItem(code);
      const rate = currentRate(item, asOfDate);
      const legacyRate = Number(project && project.concreteRatePerM3) > 0 ? Number(project.concreteRatePerM3) : null;
      const unitRate = rate ? fromMinorUnits(rate.amountMinorUnits) : legacyRate;
      if (unitRate == null) {
        missingRates.push({ code, description: `${grade} concrete`, unit: 'm³' });
        return;
      }
      const cost = quantity * unitRate;
      totalConcreteCost += cost;
      lines.push({ code, description: item ? item.name : `${grade} concrete`, quantity, unit: 'm³', unitRate, cost, rateId: rate && rate.id, source: rate ? rate.source : 'Legacy project rate' });
      if (rate) usedRates.push({ itemCode: code, itemName: item.name, rateId: rate.id, amountMinorUnits: rate.amountMinorUnits, currency: rate.currency, effectiveFrom: rate.effectiveFrom, source: rate.source, location: rate.location, taxTreatment: rate.taxTreatment, taxBasisPoints: rate.taxBasisPoints });
    });

    return {
      asOfDate: asOfDate || todayISO(), currency: load().currency || 'INR', lines,
      missingRates, usedRates, totalSteelCost, totalConcreteCost,
      totalCost: totalSteelCost + totalConcreteCost,
      isComplete: missingRates.length === 0,
      note: 'Estimate covers calculated reinforcement steel and concrete quantities only. Labour, formwork, equipment, transport, wastage, overhead and taxes are not automatically included.',
    };
  }

  function estimateProject(columns, project, asOfDate) {
    const quantities = quantitiesForProject(columns, project);
    return estimateQuantities(quantities.steelByGrade, quantities.concreteByGrade, project, asOfDate);
  }

  function saveProjectSnapshot(columns, projectState) {
    const estimate = estimateProject(columns, projectState.project);
    const snapshot = {
      id: uid('estimate'), createdAt: new Date().toISOString(), projectName: projectState.project.name || 'Untitled Project',
      asOfDate: estimate.asOfDate, currency: estimate.currency, lines: estimate.lines,
      usedRates: estimate.usedRates, missingRates: estimate.missingRates,
      totalSteelCost: estimate.totalSteelCost, totalConcreteCost: estimate.totalConcreteCost,
      totalCost: estimate.totalCost, isComplete: estimate.isComplete, note: estimate.note,
    };
    if (!Array.isArray(projectState.project.priceSnapshots)) projectState.project.priceSnapshots = [];
    projectState.project.priceSnapshots.unshift(snapshot);
    projectState.project.priceSnapshots = projectState.project.priceSnapshots.slice(0, 30);
    if (typeof projectState._scheduleSave === 'function') projectState._scheduleSave();
    global.App.bus.emit('pricing:snapshot-saved', snapshot);
    return snapshot;
  }

  const api = {
    SCHEMA_VERSION, CATEGORY_LABELS, SEED_ITEMS, load, persist, listItems, getItem,
    addItem, addRate, setArchived, currentRate, quantitiesForProject, estimateQuantities, estimateProject, saveProjectSnapshot,
    toMinorUnits, fromMinorUnits, todayISO, steelCode, concreteCode,
  };
  global.App = global.App || {};
  global.App.PriceLibrary = api;
})(window);
