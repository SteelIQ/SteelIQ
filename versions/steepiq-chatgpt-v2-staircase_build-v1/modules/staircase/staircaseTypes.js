/**
 * Staircase type catalogue. These are arrangement types; their structural
 * idealisation is kept separately in the model/support data.
 */
(function (global) {
  'use strict';

  const TYPES = Object.freeze([
    { value: 'straight', label: 'Straight flight', flights: 1, family: 'linear', note: 'Single straight flight between floor levels.' },
    { value: 'quarter-turn', label: 'Quarter-turn (L-shaped)', flights: 2, family: 'linear', note: 'Two flights connected by a 90° landing or winder turn.' },
    { value: 'dog-legged', label: 'Dog-legged (half-turn)', flights: 2, family: 'linear', note: 'Two parallel flights reversing direction at a half-space landing.' },
    { value: 'open-well', label: 'Open-well (half-turn)', flights: 2, family: 'linear', note: 'Two reversing flights separated by an open well.' },
    { value: 'three-flight', label: 'Three-flight', flights: 3, family: 'linear', note: 'Three flights connected by intermediate landings.' },
    { value: 'bifurcated', label: 'Bifurcated', flights: 3, family: 'linear', note: 'A wider lower flight branching into two upper flights.' },
    { value: 'winder', label: 'Winder staircase', flights: 2, family: 'linear', note: 'Turning steps replace a landing at the change in direction.' },
    { value: 'spiral', label: 'Spiral', flights: 1, family: 'curved', note: 'Radial treads around a central post or core.' },
    { value: 'helical', label: 'Helical', flights: 1, family: 'curved', note: 'Curved flight following a helical centreline without a central post.' },
    { value: 'circular', label: 'Circular / curved', flights: 1, family: 'curved', note: 'Curved stair arranged around a circular plan.' },
    { value: 'cantilever', label: 'Cantilever steps', flights: 1, family: 'cantilever', note: 'Individual steps cantilever from a wall or spine; flight-slab design assumptions do not apply.' },
  ]);

  const byValue = Object.fromEntries(TYPES.map((x) => [x.value, x]));
  const curved = new Set(['spiral', 'helical', 'circular']);

  const api = {
    TYPES,
    get(value) { return byValue[value] || byValue.straight; },
    flightCount(value) { return this.get(value).flights; },
    isCurved(value) { return curved.has(value); },
    label(value) { return this.get(value).label; },
  };

  global.App = global.App || {};
  global.App.StaircaseTypes = api;
})(window);
