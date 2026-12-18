/**
 * Text output formatting for check-plugin.
 *
 * The JSON form carries structured findings; these helpers render the same
 * data as one line per check, detail lines for problems and warnings, and a
 * final summary.
 */

/**
 * Format one flattened problem or warning for text output.
 *
 * @param {{check: string, rule?: string, skill?: string, file?: string, line?: number, path?: string, message?: string}} finding
 * @returns {string}
 */
export function formatFinding(finding) {
  const check = typeof finding.check === 'string' ? finding.check : 'check-plugin';
  const rule = typeof finding.rule === 'string' ? finding.rule : 'problem';
  const skill = typeof finding.skill === 'string' ? ` (${finding.skill})` : '';
  const message = typeof finding.message === 'string' ? finding.message : '';
  if (typeof finding.file === 'string') {
    const location = Number.isInteger(finding.line) ? `${finding.file}:${finding.line}` : finding.file;
    return `${check}: ${location}: ${rule}${skill} ${message}`.trimEnd();
  }
  if (typeof finding.path === 'string') {
    return `${check}: ${finding.path}: ${rule}${skill} ${message}`.trimEnd();
  }
  return `${check}: ${rule}${skill} ${message}`.trimEnd();
}

/** Suffix for the audit ok line that reports dist freshness. */
function freshnessSuffix(check) {
  const status = check.distFreshness?.status;
  if (status === 'verified') return '; dist freshness verified';
  if (status === 'skipped') return '; dist freshness skipped';
  return '';
}

/**
 * Format the one-line status of a check.
 *
 * @param {{name: string, required: boolean, status: string, reason?: string, problems: object[], distFreshness?: {status: string}, summary?: {files: number}}} check
 * @returns {string}
 */
export function formatCheckLine(check) {
  if (check.status === 'skipped') {
    return `${check.name}: skipped${check.reason ? ` (${check.reason})` : ''}`;
  }
  if (check.status === 'failed') {
    return `${check.name}: failed (${check.problems.length} problem(s))`;
  }
  if (check.name === 'audit') {
    const files = Number.isInteger(check.summary?.files) ? check.summary.files : 0;
    return `audit: ok (${files} source files)${freshnessSuffix(check)}`;
  }
  return `${check.name}: ok`;
}

/**
 * Format the final summary line for a clean run.
 *
 * @param {{checks: number, passed: number, skipped: number}} summary
 * @returns {string}
 */
export function formatOkSummary(summary) {
  return `ok: no problems found (${summary.checks} checks: ${summary.passed} passed, ${summary.skipped} skipped)`;
}

/**
 * Format the final summary line for a run with problems.
 *
 * @param {{problems: number, failed: number}} summary
 * @returns {string}
 */
export function formatProblemSummary(summary) {
  return `${summary.problems} problem(s) found; ${summary.failed} check(s) failed`;
}
