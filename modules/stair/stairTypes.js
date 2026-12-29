/**
 * StairTypes
 * -----------------------------------------------------------------------
 * Declarative registry for staircase layouts and usage presets — the stair
 * module's equivalent of modules/column/columnTypes.js. The properties panel,
 * geometry engine and drawing code read from here instead of hardcoding
 * "if type === 'dogleg'" branches. Adding a layout later = one entry here
 * plus one branch in StairGeometry.layoutFlights().
 */
(function (global) {
  'use strict';

  const StairTypes = {
    straight: {
      label: 'Straight Flight',
      flights: 1,
      note: 'One flight between two floors. Bottom / top landing lengths are the slab strips that span with the flight.',
      usesMidLanding: false,
    },
    dogleg: {
      label: 'Dog-Legged (Half-Turn)',
      flights: 2,
      note: 'Two flights turning 180° around a mid-landing. Both flights span along their own length and carry the landing monolithically.',
      usesMidLanding: true,
    },
    quarter: {
      label: 'Quarter-Turn (L-Shape)',
      flights: 2,
      note: 'Two flights at 90° joined by a square landing (landing = stair width × stair width).',
      usesMidLanding: true,
    },
  };

  /** Live-load presets (IS 875 Part 2 commonly used values for stairs).
   *  The load field stays editable — a preset only seeds it. */
  const STAIR_USAGE = {
    residential: { label: 'Residential', liveLoad: 3.0, minWidth: 1000, maxRiser: 190, minTread: 250 },
    office:      { label: 'Office / Business', liveLoad: 3.0, minWidth: 1250, maxRiser: 175, minTread: 250 },
    educational: { label: 'Educational / Institutional', liveLoad: 4.0, minWidth: 1500, maxRiser: 150, minTread: 270 },
    assembly:    { label: 'Assembly / Public', liveLoad: 5.0, minWidth: 1500, maxRiser: 150, minTread: 300 },
    custom:      { label: 'Custom', liveLoad: 3.0, minWidth: 1000, maxRiser: 190, minTread: 250 },
  };

  const SPAN_CONDITIONS = {
    simply: { label: 'Simply supported', basicLd: 20, momentFactor: 1.0, hogFactor: 0, topExtent: 0.15 },
    continuous: { label: 'Continuous / restrained at supports', basicLd: 26, momentFactor: 0.8, hogFactor: 0.8, topExtent: 0.30 },
  };

  const STAIR_STATUSES = ['draft', 'checked', 'warning'];

  global.App = global.App || {};
  global.App.StairTypes = StairTypes;
  global.App.STAIR_USAGE = STAIR_USAGE;
  global.App.STAIR_SPAN_CONDITIONS = SPAN_CONDITIONS;
  global.App.STAIR_STATUSES = STAIR_STATUSES;
})(window);
