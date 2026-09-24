/**
 * Standardized design result object + compliance classification.
 */
(function (global) {
  'use strict';

  const COMPLIANCE = {
    CODE_COMPLIANT: 'CODE_COMPLIANT',
    APPROXIMATION: 'APPROXIMATION',
    SCREENING_ONLY: 'SCREENING_ONLY',
    NOT_SUPPORTED: 'NOT_SUPPORTED',
  };

  /**
   * Map design code + check kind to compliance level for this implementation.
   * IS 456 / IS 13920 longitudinal & detailing paths: CODE_COMPLIANT where implemented.
   * ACI / EC2 / BS: APPROXIMATION or SCREENING_ONLY.
   */
  function complianceFor(designCode, checkKind) {
    const code = String(designCode || '');
    const isIS = code.indexOf('IS 456') >= 0 || code.indexOf('IS 13920') >= 0;
    const isACI = code.indexOf('ACI') >= 0;
    const isEC = code.indexOf('Eurocode') >= 0 || code.indexOf('EC2') >= 0;
    const isBS = code.indexOf('BS 8110') >= 0;

    if (checkKind === 'steel_percent' || checkKind === 'spacing' || checkKind === 'cover') {
      if (isIS) return COMPLIANCE.CODE_COMPLIANT;
      if (isACI || isEC || isBS) return COMPLIANCE.APPROXIMATION;
      return COMPLIANCE.SCREENING_ONLY;
    }
    if (checkKind === 'development' || checkKind === 'lap' || checkKind === 'bbs') {
      if (isIS) return COMPLIANCE.CODE_COMPLIANT;
      return COMPLIANCE.APPROXIMATION;
    }
    if (checkKind === 'interaction' || checkKind === 'biaxial' || checkKind === 'slenderness') {
      if (isIS) return COMPLIANCE.APPROXIMATION; // simplified interaction still approximate
      return COMPLIANCE.SCREENING_ONLY;
    }
    if (checkKind === 'shear' || checkKind === 'ties') {
      if (isIS) return COMPLIANCE.APPROXIMATION;
      return COMPLIANCE.SCREENING_ONLY;
    }
    return COMPLIANCE.SCREENING_ONLY;
  }

  function designResult(partial) {
    const p = partial || {};
    return {
      status: p.status || 'UNKNOWN', // PASS | FAIL | WARNING | UNKNOWN
      utilization: p.utilization != null ? p.utilization : null,
      demand: p.demand || {},
      capacity: p.capacity || {},
      governingCombination: p.governingCombination != null ? p.governingCombination : null,
      checks: Array.isArray(p.checks) ? p.checks : [],
      warnings: Array.isArray(p.warnings) ? p.warnings : [],
      assumptions: Array.isArray(p.assumptions) ? p.assumptions : [],
      code: {
        name: (p.code && p.code.name) || p.codeName || '',
        clause: (p.code && p.code.clause) || p.clause || '',
        compliance: (p.code && p.code.compliance) || p.compliance || COMPLIANCE.SCREENING_ONLY,
      },
      trace: Array.isArray(p.trace) ? p.trace : [],
      meta: p.meta || {},
    };
  }

  function checkItem(opts) {
    return {
      id: opts.id || '',
      name: opts.name || '',
      status: opts.status || 'UNKNOWN',
      value: opts.value,
      limit: opts.limit,
      unit: opts.unit || '',
      clause: opts.clause || '',
      message: opts.message || '',
    };
  }

  global.App = global.App || {};
  global.App.DesignResult = {
    COMPLIANCE,
    complianceFor,
    designResult,
    checkItem,
  };
})(typeof window !== 'undefined' ? window : global);
