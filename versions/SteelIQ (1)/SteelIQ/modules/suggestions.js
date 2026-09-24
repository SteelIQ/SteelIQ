/**
 * suggestions.js
 * ------------------------------------------------------------
 * Column design suggestion engine.
 *
 * Provides:
 *   1. Member condition suggestions
 *   2. Load case suggestions
 *
 * IMPORTANT:
 * Suggestions are recommendations only.
 * They do not replace structural analysis or engineering
 * judgement.
 */

(function (global) {
  'use strict';

  const App = global.App = global.App || {};

  // ============================================================
  // HELPERS
  // ============================================================

  function finite(value, fallback = null) {
    const n = Number(value);

    return Number.isFinite(n)
      ? n
      : fallback;
  }


  function roundTo(value, step = 1) {

    const n = finite(value);

    if (n === null) {
      return null;
    }

    return Math.round(n / step) * step;
  }


  function makeSuggestion(
    value,
    label,
    reason,
    source = 'recommended'
  ) {

    return {
      value,
      label,
      reason,
      source
    };
  }


  // ============================================================
  // GEOMETRY
  // ============================================================

  function getGeometry(column) {

    const geometry =
      column.geometry || {};

    const type =
      (global.App.ColumnModel && global.App.ColumnModel.columnShapeKey ? global.App.ColumnModel.columnShapeKey(column) : column.type) || 'square';


    // ----------------------------------------------------------
    // Square
    // ----------------------------------------------------------

    if (type === 'square') {

      const side =
        finite(
          geometry.side,
          null
        );

      return {
        width: side,
        depth: side
      };
    }


    // ----------------------------------------------------------
    // Rectangle
    // ----------------------------------------------------------

    if (type === 'rectangle') {

      return {
        width:
          finite(
            geometry.width ??
            geometry.b,
            null
          ),

        depth:
          finite(
            geometry.depth ??
            geometry.height ??
            geometry.d,
            null
          )
      };
    }


    // ----------------------------------------------------------
    // Circular
    // ----------------------------------------------------------

    if (type === 'circular') {

      const diameter =
        finite(
          geometry.diameter,
          null
        );

      return {
        width: diameter,
        depth: diameter
      };
    }


    // ----------------------------------------------------------
    // Polygon / custom
    // ----------------------------------------------------------

    try {

      if (
        App.Geometry &&
        typeof App.Geometry.buildOutline ===
          'function'
      ) {

        const outline =
          App.Geometry.buildOutline(
            column
          );

        if (
          outline &&
          Array.isArray(
            outline.vertices
          ) &&
          outline.vertices.length
        ) {

          const xs =
            outline.vertices.map(
              p => Number(p.x)
            );

          const ys =
            outline.vertices.map(
              p => Number(p.y)
            );

          const validX =
            xs.filter(
              Number.isFinite
            );

          const validY =
            ys.filter(
              Number.isFinite
            );

          if (
            validX.length &&
            validY.length
          ) {

            return {
              width:
                Math.max(...validX) -
                Math.min(...validX),

              depth:
                Math.max(...validY) -
                Math.min(...validY)
            };
          }
        }

      }

    } catch (error) {

      console.warn(
        '[Suggestions] Could not determine polygon dimensions:',
        error
      );
    }


    return {
      width: null,
      depth: null
    };
  }


  // ============================================================
  // MEMBER HEIGHT
  // ============================================================

  function getMemberHeight(column) {

    const geometry =
      column.geometry || {};


    /*
     * Prefer floor height because it represents the
     * storey/member height in the current column model.
     */

    const floorHeight =
      finite(
        geometry.floorHeight,
        null
      );

    if (
      floorHeight !== null &&
      floorHeight > 0
    ) {

      return floorHeight;
    }


    const height =
      finite(
        geometry.height,
        null
      );

    if (
      height !== null &&
      height > 0
    ) {

      return height;
    }


    return 3000;
  }


  // ============================================================
  // MEMBER CONDITIONS
  // ============================================================

  function memberConditionSuggestions(
    column
  ) {

    const member =
      column.member || {};

    const geometry =
      getGeometry(
        column
      );

    const height =
      getMemberHeight(
        column
      );


    const result = {

      X: {},

      Y: {}
    };


    // ==========================================================
    // UNSUPPORTED LENGTH
    // ==========================================================

    const suggestedLength =
      roundTo(
        height,
        10
      );


    result.X.unsupportedLength =
      makeSuggestion(
        suggestedLength,

        `${suggestedLength} mm`,

        'Based on the current column/floor height.',

        'calculated'
      );


    result.Y.unsupportedLength =
      makeSuggestion(
        suggestedLength,

        `${suggestedLength} mm`,

        'Based on the current column/floor height.',

        'calculated'
      );


    // ==========================================================
    // TOP RESTRAINT
    // ==========================================================

    result.X.topRestraint =
      makeSuggestion(

        'fixed',

        'Fixed',

        'Recommended starting condition for a continuous column connected to the surrounding frame.',

        'recommended'
      );


    result.Y.topRestraint =
      makeSuggestion(

        'fixed',

        'Fixed',

        'Recommended starting condition for a continuous column connected to the surrounding frame.',

        'recommended'
      );


    // ==========================================================
    // BOTTOM RESTRAINT
    // ==========================================================

    result.X.bottomRestraint =
      makeSuggestion(

        'fixed',

        'Fixed',

        'Recommended starting condition for a column restrained by the supporting frame/foundation.',

        'recommended'
      );


    result.Y.bottomRestraint =
      makeSuggestion(

        'fixed',

        'Fixed',

        'Recommended starting condition for a column restrained by the supporting frame/foundation.',

        'recommended'
      );


    // ==========================================================
    // SWAY
    // ==========================================================

    result.X.sway =
      makeSuggestion(

        false,

        'No sway',

        'Recommended starting assumption for a braced/non-sway frame. Verify against the actual structural system.',

        'recommended'
      );


    result.Y.sway =
      makeSuggestion(

        false,

        'No sway',

        'Recommended starting assumption for a braced/non-sway frame. Verify against the actual structural system.',

        'recommended'
      );


    // ==========================================================
    // END MOMENT RATIO
    // ==========================================================

    /*
     * Without actual end moments, do not assume
     * reverse-curvature relief.
     *
     * M1/M2 = 1.0 therefore provides a neutral
     * starting assumption.
     */

    result.X.endMomentRatio =
      makeSuggestion(

        1,

        '1.00',

        'Use 1.00 until actual end moments are available.',

        'recommended'
      );


    result.Y.endMomentRatio =
      makeSuggestion(

        1,

        '1.00',

        'Use 1.00 until actual end moments are available.',

        'recommended'
      );


    // ==========================================================
    // K OVERRIDE
    // ==========================================================

    /*
     * We deliberately do NOT recommend a numerical K.
     *
     * The MemberConditions module should calculate K from
     * the selected end restraints and sway condition.
     *
     * Therefore the suggestion value is null.
     *
     * The UI can display:
     *
     *   Calculated K
     *   Use calculated K
     *
     * and the Apply button can clear an existing override.
     */

    result.X.kOverride =
      makeSuggestion(

        null,

        'Use calculated K',

        'Leave the override empty so K is calculated from the member end conditions.',

        'calculated'
      );


    result.Y.kOverride =
      makeSuggestion(

        null,

        'Use calculated K',

        'Leave the override empty so K is calculated from the member end conditions.',

        'calculated'
      );


    // ==========================================================
    // GEOMETRY INFORMATION
    // ==========================================================

    result._geometry = {

      widthX:
        geometry.width,

      depthY:
        geometry.depth,

      height:
        height
    };


    return result;
  }


  // ============================================================
  // LOAD CASE SUGGESTIONS
  // ============================================================

  function loadCaseSuggestions(
    column
  ) {

    const geometry =
      column.geometry || {};

    const type =
      (global.App.ColumnModel && global.App.ColumnModel.columnShapeKey ? global.App.ColumnModel.columnShapeKey(column) : column.type) ||
      'square';

    const height =
      finite(
        geometry.height,
        3000
      );

    const floorHeight =
      finite(
        geometry.floorHeight,
        height
      );

    const quantity =
      finite(
        column.quantity,
        1
      );


    /*
     * IMPORTANT
     *
     * This function MUST return an ARRAY.
     *
     * loadAnalysisPanel.js currently does:
     *
     *     suggestions.map(...)
     *
     * therefore returning:
     *
     *     { cases: [...] }
     *
     * is incorrect.
     */


    const suggestions = [];


    // ==========================================================
    // DEAD LOAD
    // ==========================================================

    suggestions.push({

      type: 'DL',

      label: 'Dead Load',

      reason:
        'Permanent gravity actions from the structure, slab, beams, walls and finishes should be considered.',

      source:
        'recommended',

      /*
       * Do not invent P/M/V/T values here.
       *
       * These values must come from structural analysis
       * or engineering calculations.
       */

      actions: {

        P: null,

        Mx: null,

        My: null,

        Vx: null,

        Vy: null,

        T: null
      }
    });


    // ==========================================================
    // LIVE LOAD
    // ==========================================================

    suggestions.push({

      type: 'LL',

      label: 'Live Load',

      reason:
        'Variable occupancy/use load should be included where applicable.',

      source:
        'recommended',

      actions: {

        P: null,

        Mx: null,

        My: null,

        Vx: null,

        Vy: null,

        T: null
      }
    });


    // ==========================================================
    // WIND LOAD
    // ==========================================================

    suggestions.push({

      type: 'WL',

      label: 'Wind Load',

      reason:
        'Review for structures where wind actions are applicable and lateral analysis is required.',

      source:
        'preliminary',

      actions: {

        P: null,

        Mx: null,

        My: null,

        Vx: null,

        Vy: null,

        T: null
      }
    });


    // ==========================================================
    // EARTHQUAKE
    // ==========================================================

    suggestions.push({

      type: 'EQ',

      label: 'Earthquake / Seismic',

      reason:
        'Review where seismic analysis is required for the project location and structural system.',

      source:
        'preliminary',

      actions: {

        P: null,

        Mx: null,

        My: null,

        Vx: null,

        Vy: null,

        T: null
      }
    });


    // ==========================================================
    // FUTURE GEOMETRY INFORMATION
    // ==========================================================

    /*
     * Keep these available internally for future versions.
     *
     * They are NOT returned as a separate object because the
     * existing Load Analysis panel expects an array.
     */

    void type;
    void height;
    void floorHeight;
    void quantity;


    // ==========================================================
    // RETURN ARRAY
    // ==========================================================

    return suggestions;
  }


  // ============================================================
  // MASTER FUNCTION
  // ============================================================

  function getSuggestions(
    column
  ) {

    if (!column) {

      return {

        memberConditions: {

          X: {},

          Y: {}
        },

        loadCases: []
      };
    }


    return {

      memberConditions:
        memberConditionSuggestions(
          column
        ),

      loadCases:
        loadCaseSuggestions(
          column
        )
    };
  }


  // ============================================================
  // PUBLIC API
  // ============================================================

  App.Suggestions = {

    getSuggestions,

    memberConditionSuggestions,

    loadCaseSuggestions

  };


  console.log(
    '[Suggestions] Loaded'
  );


})(window);