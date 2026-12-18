/**
 * Design Standards Registry
 * ---------------------------------------------------------------------
 * Central catalogue and rule source for standards used by SteelIQ.
 * The registry stores metadata and structured parameters only; it does
 * not reproduce copyrighted IS Code text. Calculation functions remain
 * in tested source files and point back to the relevant clauses.
 *
 * Coverage is deliberately explicit: a listed standard is not assumed
 * to be implemented just because it appears in a project selector.
 */
(function (global) {
  'use strict';

  const REGISTRY_VERSION = 1;
  const LAST_STATUS_REVIEW = '2026-12-18';

  const STANDARDS = [
    {
      id: 'IS456-2000', number: 'IS 456 : 2000', title: 'Plain and Reinforced Concrete — Code of Practice',
      revision: 'Fourth Revision', subject: 'Concrete design', status: 'published',
      amendments: ['Amd 1', 'Amd 2', 'Amd 3', 'Amd 4', 'Amd 5', 'Amd 6 (April 2024)'],
      reviewed: '2025', notes: 'BIS catalogue identifies IS 456:2000 and Amendment 6. The fifth-revision draft is not treated as a published code by this application.',
      source: 'BIS standard details and Gazette notification for Amendment 6.',
      url: 'https://standards.bis.gov.in/website/standard-details?encryptedId=eyJpdiI6Ik9HSkRNaDhabHlPdGZqRUdZV2lUMkE9PSIsInZhbHVlIjoiZk1wWmU4TFVXYU13TFZPZXJRRGdYZz09IiwibWFjIjoiMTliODViZjUxMWVlMmY3OTZkODk0ZWNiZjdiZDVlM2ZlMTVhYmFiYjhlMDYzZjE0NTBjN2ZmYjU1ZTE0MzQxNiIsInRhZyI6IiJ9',
      coverage: [
        { clause: '26.5.3.1(a)', topic: 'Column longitudinal reinforcement limits', status: 'implemented', detail: '0.8% minimum, 6% absolute maximum; 4% is treated as the usual detailing/congestion recommendation.' },
        { clause: '26.5.3.1(b)', topic: 'Minimum longitudinal bars and bar diameter', status: 'implemented', detail: '4 bars for rectangular/square columns, 6 for circular columns; 12 mm minimum longitudinal bar diameter.' },
        { clause: '26.3.2(a)', topic: 'Minimum clear spacing of main bars', status: 'implemented', detail: 'Greater of the larger bar diameter and nominal maximum aggregate size + 5 mm. Aggregate size is a project input.' },
        { clause: '26.5.3.2(c)', topic: 'Column lateral-tie diameter and pitch', status: 'implemented', detail: 'Minimum tie diameter and maximum pitch checks are available in the column load-analysis engine.' },
        { clause: '25.4', topic: 'Minimum eccentricity', status: 'implemented', detail: 'Used by the existing column design engine.' },
        { clause: '39.6 / Annex E', topic: 'Axial capacity and P-M interaction', status: 'partial', detail: 'Current implementation is a limited analytical model; not a complete clause-by-clause verification.' },
        { clause: '26.2.1', topic: 'Development length and bond stress', status: 'partial', detail: 'IS 456 bond-stress method is implemented for supported grades; material-table interpolation/extrapolation requires review.' },
        { clause: '26.4 / Table 16', topic: 'Durability cover and exposure', status: 'partial', detail: 'Exposure-based cover screening is implemented; fire and project-specific durability requirements are not fully modelled.' },
        { clause: 'All remaining provisions', topic: 'Complete IS 456 compliance', status: 'not-implemented', detail: 'Not implemented as a complete code-checking system.' },
      ],
    },
    {
      id: 'IS13920-2016', number: 'IS 13920 : 2016', title: 'Ductile Design and Detailing of Reinforced Concrete Structures Subjected to Seismic Forces',
      revision: 'First Revision', subject: 'Seismic detailing', status: 'published', amendments: ['2 amendments listed by BIS'], reviewed: '2021',
      notes: 'Supplementary seismic detailing standard. It is not a standalone replacement for IS 456 member design provisions.',
      source: 'BIS CED 39 Programme of Work (published standards list).',
      url: 'https://www.services.bis.gov.in/php/BIS_2.0/bisconnect/pow_new/Pow/download_pow_pdf_dept_commtt/63/210/',
      coverage: [
        { clause: '7.4.1–7.4.2 (including Amd 1)', topic: 'Column transverse reinforcement and nominal link detailing', status: 'partial', detail: 'Minimum seismic link diameter, nominal-zone spacing screening, 135° hook extension and basic link geometry are represented; cross-tie layout, hook anchorage and all construction/detailing provisions are not fully verified.' },
        { clause: '7.3.2.3 (including Amd 1)', topic: 'Lap splice location / no-lap zone', status: 'partial', detail: 'A preliminary no-lap-zone length is generated; complete splice qualification, joint-face conditions and all splice provisions are not implemented.' },
        { clause: '7.6.1(a)–(c) (including Amd 1)', topic: 'Special confining reinforcement', status: 'partial', detail: 'A screening check uses the amended six-times-smallest-longitudinal-bar spacing limit and a simplified rectangular-link Ash estimate; actual link dimensions, crosstie effectiveness and full seismic applicability need engineering verification.' },
        { clause: 'Complete seismic detailing', topic: 'All member and joint provisions', status: 'not-implemented', detail: 'Beam-column joint, strong-column weak-beam, all member-specific, foundation-extension, storey-irregularity and full seismic provisions are not implemented.' },
      ],
    },
    {
      id: 'IS875-P1-2026', number: 'IS 875 (Part 1) : 2026', title: 'Design Loads (Other than Earthquake) for Buildings and Structures — Dead Loads: Unit Weights of Building Construction and Stored Materials',
      revision: '2026 Edition', subject: 'Dead loads', status: 'published', amendments: [], reviewed: '2026',
      notes: 'Catalogued for reference. The load-input workflow does not yet use this edition as a validated unit-weight database.',
      source: 'BIS Standards catalogue.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Part 1', topic: 'Dead-load unit weights', status: 'not-implemented', detail: 'Reference only; not yet integrated into automatic load generation.' }],
    },
    {
      id: 'IS875-P1-1987', number: 'IS 875 (Part 1) : 1987', title: 'Code of Practice for Design Loads (Other Than Earthquake) for Buildings and Structures — Dead Loads',
      revision: 'Second Revision', subject: 'Dead loads', status: 'reference', amendments: ['1 amendment listed by BIS'], reviewed: '2023',
      notes: 'Legacy edition. BIS catalogue metadata identifies IS 875 (Part 1):2026 as its superseding edition. Confirm the applicable project edition and transition requirements.',
      source: 'BIS standard details.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Part 1', topic: 'Dead-load unit weights', status: 'not-implemented', detail: 'Legacy reference only; the app does not load unit weights from this edition.' }],
    },
    {
      id: 'IS1893-P1-2025', number: 'IS 1893 (Part 1) : 2025', title: 'Design Earthquake Hazard and Criteria for Earthquake-Resistant Design of Structures — General Provisions',
      revision: 'Seventh Revision', subject: 'Earthquake actions', status: 'reference', amendments: [], reviewed: 'Status requires confirmation',
      notes: 'BIS material contains both catalogue references to this edition and a CED 39 withdrawn/superseded listing dated 2 June 2026. SteelIQ does not select or implement this edition. Confirm the current Gazette/BIS status and authority direction for each project.',
      source: 'BIS catalogue and CED 39 Programme of Work (status snapshot dated 2 June 2026).',
      url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Part 1', topic: 'Seismic hazard and building analysis', status: 'not-implemented', detail: 'Reference only; no seismic action or response-spectrum calculation is implemented.' }],
    },
    {
      id: 'IS875-P2-1987', number: 'IS 875 (Part 2) : 1987', title: 'Code of Practice for Design Loads (Other Than Earthquake) for Buildings and Structures — Imposed Loads',
      revision: 'Second Revision', subject: 'Imposed loads', status: 'published', amendments: [], reviewed: '2023',
      notes: 'The app currently accepts manually entered live/imposed actions; it does not yet provide a verified occupancy lookup table.',
      source: 'BIS Standards catalogue.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Part 2', topic: 'Occupancy imposed loads', status: 'not-implemented', detail: 'Reference only; no occupancy table lookup is active.' }],
    },
    {
      id: 'IS875-P3-2015', number: 'IS 875 (Part 3) : 2015', title: 'Design Loads (Other than Earthquake) for Buildings and Structures — Wind Loads',
      revision: 'Third Revision', subject: 'Wind loads', status: 'published', amendments: ['Amendment 1 (2016)', 'Amendment 2 (2020)'], reviewed: '2025',
      notes: 'Wind load cases can be entered manually. Automated wind pressure and distribution calculations are not implemented.',
      source: 'BIS Standards catalogue.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Part 3', topic: 'Wind pressure and structural loading', status: 'not-implemented', detail: 'Reference only; no automated wind calculation is active.' }],
    },
    {
      id: 'IS875-P5-1987', number: 'IS 875 (Part 5) : 1987', title: 'Design Loads (Other Than Earthquake) for Buildings and Structures — Special Loads and Load Combinations',
      revision: 'Second Revision', subject: 'Special loads and combinations', status: 'published', amendments: [], reviewed: '2023',
      notes: 'Reference standard for special load cases and combinations. Existing column combinations are a selected load-factor set; complete combination selection and all project-specific effects are not implemented.',
      source: 'BIS Standards catalogue.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Part 5', topic: 'Special loads and load combinations', status: 'partial', detail: 'Existing load-factor combinations are implemented as a limited set; not all special loads or serviceability combinations are covered.' }],
    },
    {
      id: 'IS1893-P1-2016', number: 'IS 1893 (Part 1) : 2016', title: 'Criteria for Earthquake Resistant Design of Structures — General Provisions and Buildings',
      revision: 'Sixth Revision', subject: 'Earthquake actions', status: 'published', amendments: [], reviewed: '2025',
      notes: 'BIS catalogue entries and CED 39 status material expose edition/status references that require confirmation before project adoption. Verify the current Gazette notification, applicable BIS status and authority requirements for the project.',
      source: 'BIS standard details and CED 39 status material; verify live status before use.',
      url: 'https://www.services.bis.gov.in/php/BIS_2.0/bisconnect/pow_new/Pow/download_pow_pdf_dept_commtt/63/210/',
      coverage: [{ clause: 'Part 1', topic: 'Seismic hazard and building analysis', status: 'not-implemented', detail: 'Reference only; this application does not calculate design response spectrum, base shear, torsion or storey drift.' }],
    },
    {
      id: 'IS1786-2008', number: 'IS 1786 : 2008', title: 'High Strength Deformed Steel Bars and Wires for Concrete Reinforcement — Specification',
      revision: 'Fourth Revision', subject: 'Reinforcing steel', status: 'reference', amendments: [], reviewed: 'Verify with BIS before procurement',
      notes: 'Material-grade reference; steel grade selection is available but product certification and test-document verification are not implemented.',
      source: 'BIS Standards catalogue.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Material specification', topic: 'Reinforcing steel properties', status: 'partial', detail: 'Grade labels and nominal fy are available; complete material acceptance tests are not implemented.' }],
    },
    {
      id: 'IS10262-2019', number: 'IS 10262 : 2019', title: 'Concrete Mix Proportioning — Guidelines',
      revision: 'Second Revision', subject: 'Concrete mix design', status: 'reference', amendments: [], reviewed: 'Verify with BIS before use',
      notes: 'Reference only; no concrete mix-design calculator is included in the current scope.', source: 'BIS Standards catalogue.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Complete standard', topic: 'Concrete mix proportioning', status: 'not-implemented', detail: 'No mix design workflow is implemented.' }],
    },
    {
      id: 'IS2502-1963', number: 'IS 2502 : 1963', title: 'Code of Practice for Bending and Fixing of Bars for Concrete Reinforcement',
      revision: 'Original Edition', subject: 'Reinforcement detailing', status: 'reference', amendments: [], reviewed: 'Verify with BIS before use',
      notes: 'BBS geometry has its own configurable bend and hook assumptions; it is not yet a complete implementation of this standard.',
      source: 'BIS Standards catalogue.', url: 'https://standards.bis.gov.in/',
      coverage: [{ clause: 'Fabrication provisions', topic: 'Bend and fixing requirements', status: 'partial', detail: 'Bend-radius and hook calculations are simplified and require verification against project bar schedules and applicable standards.' }],
    },
  ];

  const PROFILES = [
    {
      id: 'IS456', value: 'IS 456 : 2000', label: 'IS 456 : 2000 (with Amendment 6)',
      baseStandardId: 'IS456-2000', supplementalStandardIds: [],
      support: 'partial', combinationFamily: 'IS456',
      summary: 'Indian RC member design basis. The currently implemented column checks are a defined subset, not full IS 456 compliance.',
    },
    {
      id: 'IS456-IS13920', value: 'IS 456 : 2000 + IS 13920 : 2016', label: 'IS 456 : 2000 + IS 13920 : 2016 (seismic detailing)',
      baseStandardId: 'IS456-2000', supplementalStandardIds: ['IS13920-2016'],
      support: 'partial', combinationFamily: 'IS456',
      summary: 'IS 456 member design with selected IS 13920 seismic detailing checks. This is the intended Indian seismic profile.',
    },
    { id: 'IS13920-LEGACY', value: 'IS 13920 : 2016', label: 'IS 13920 : 2016 (legacy project value)',
      baseStandardId: 'IS456-2000', supplementalStandardIds: ['IS13920-2016'], support: 'partial', combinationFamily: 'IS456', legacy: true,
      summary: 'Migrated legacy value. Interpreted as IS 456 member design plus selected IS 13920 detailing checks.',
    },
    { id: 'ACI318', value: 'ACI 318', label: 'ACI 318 (reference only — not implemented)', support: 'not-implemented', combinationFamily: 'ACI318', legacy: true,
      summary: 'Retained for opening older projects. The current calculation routines do not constitute an ACI 318 implementation.' },
    { id: 'EC2', value: 'Eurocode 2', label: 'Eurocode 2 (reference only — not implemented)', support: 'not-implemented', combinationFamily: 'EC2', legacy: true,
      summary: 'Retained for opening older projects. The current calculation routines do not constitute an EN 1992 implementation.' },
    { id: 'BS8110', value: 'BS 8110', label: 'BS 8110 (reference only — not implemented)', support: 'not-implemented', combinationFamily: 'BS8110', legacy: true,
      summary: 'Retained for opening older projects. The current calculation routines do not constitute a BS 8110 implementation.' },
  ];

  const IS456_COLUMN_RULES = Object.freeze({
    minSteelPercent: 0.8,
    maxSteelPercent: 6.0,
    recommendedMaxSteelPercent: 4.0,
    minLongitudinalBarDiameterMm: 12,
    minLongitudinalBars: { rectangular: 4, circular: 6 },
    minClearSpacing: function (diaA, diaB, maxAggregateSizeMm) {
      const agg = Number(maxAggregateSizeMm);
      if (!(agg > 0)) return null;
      return Math.max(Number(diaA) || 0, Number(diaB) || 0, agg + 5);
    },
    minTieDiameter: function (largestLongitudinalDiaMm) {
      return Math.max(6, (Number(largestLongitudinalDiaMm) || 0) / 4);
    },
    maxTieSpacing: function (leastLateralDimensionMm, smallestLongitudinalDiaMm) {
      return Math.min(Number(leastLateralDimensionMm) || Infinity, 16 * (Number(smallestLongitudinalDiaMm) || 0), 300);
    },
  });

  const IS13920_COLUMN_RULES = Object.freeze({
    // IS 13920:2016 Amendment 1 renumbered special confinement to Cl. 7.6
    // and replaced the original three-way spacing limit with 6 times the
    // smallest longitudinal bar diameter in Cl. 7.6.1(b).
    maxSpecialConfiningSpacing: function (leastLateralDimensionMm, smallestLongitudinalDiaMm) {
      void leastLateralDimensionMm; // retained in the signature for older callers
      const dia = Number(smallestLongitudinalDiaMm);
      return Number.isFinite(dia) && dia > 0 ? 6 * dia : 0;
    },
    minTieDiameter: function (largestLongitudinalDiaMm) {
      return Number(largestLongitudinalDiaMm) > 32 ? 10 : 8;
    },
    maxNominalTieSpacing: function (leastLateralDimensionMm) {
      const dim = Number(leastLateralDimensionMm);
      return Number.isFinite(dim) && dim > 0 ? dim / 2 : 0;
    },
    seismicHookExtension: function (diameterMm) {
      return Math.max(8 * (Number(diameterMm) || 0), 75);
    },
  });

  const EXPOSURE_COVER_MM = Object.freeze({
    mild: 20, moderate: 30, severe: 45, 'very severe': 50, extreme: 75,
  });

  function profileFor(codeValue) {
    const match = PROFILES.find((p) => p.value === codeValue);
    if (match) return match;
    if (codeValue == null || codeValue === '') return PROFILES[0];
    return { id: 'UNKNOWN', value: String(codeValue), label: `${codeValue} (unknown — not implemented)`, support: 'not-implemented', combinationFamily: null, supplementalStandardIds: [], summary: 'This design profile is not registered in SteelIQ. No code-specific design compliance is available.' };
  }
  function columnRulesFor(codeValue) {
    const profile = profileFor(codeValue);
    if (profile.support === 'not-implemented') return { supported: false, profile, source: 'No validated implementation is available for this code.' };
    return Object.assign({}, IS456_COLUMN_RULES, { supported: true, profile, source: 'IS 456:2000 Cl. 26.3.2, 26.5.3.1 and 26.5.3.2; selected amendments must be checked for the project.' });
  }
  function requiredColumnCoverMm(column, exposureClass) {
    const geometry = (column && column.geometry) || {};
    const maxBar = Math.max(0, ...((column && column.bars) || []).map((b) => Number(b.diameter) || 0));
    const minDim = Math.min(Number(geometry.length || geometry.side || geometry.diameter || geometry.boundingLength) || 0,
      Number(geometry.width || geometry.side || geometry.diameter || geometry.boundingWidth) || 0);
    const smallColumnException = minDim > 0 && minDim <= 200 && maxBar <= 12;
    const columnCover = Math.max(smallColumnException ? 25 : 40, maxBar);
    const durabilityCover = EXPOSURE_COVER_MM[String(exposureClass || 'moderate').toLowerCase()] || EXPOSURE_COVER_MM.moderate;
    return Math.max(columnCover, durabilityCover);
  }

  const api = {
    REGISTRY_VERSION, LAST_STATUS_REVIEW, STANDARDS, PROFILES,
    IS456_COLUMN_RULES, IS13920_COLUMN_RULES, EXPOSURE_COVER_MM,
    profileFor, columnRulesFor, requiredColumnCoverMm,
    listStandards: function () { return STANDARDS.slice(); },
    getStandard: function (id) { return STANDARDS.find((s) => s.id === id) || null; },
    supportLabel: function (support) { return support === 'partial' ? 'Partial implementation' : support === 'implemented' ? 'Implemented' : 'Not implemented'; },
  };

  global.App = global.App || {};
  global.App.DesignStandards = api;
})(window);
