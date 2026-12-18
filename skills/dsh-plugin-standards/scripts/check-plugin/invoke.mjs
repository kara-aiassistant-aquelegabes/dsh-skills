/**
 * Child CLI invocation and JSON parsing for check-plugin.
 *
 * Every check runs one sibling helper as a separate Node process so a failure
 * or environment error stays isolated and the parent can classify the result.
 */
import { spawnSync } from 'node:child_process';

/** Environment error that makes check-plugin exit 2. */
export class EnvironmentError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'EnvironmentError';
  }
}

/**
 * Run one sibling Node CLI with arguments.
 *
 * @param {string} script - absolute script path.
 * @param {string[]} args - arguments after the script path.
 * @param {{cwd: string}} options - working directory for the child.
 * @returns {{status: number|null, stdout: string, stderr: string, error?: Error}}
 */
export function runNodeScript(script, args, { cwd }) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

/** First non-empty line of a text block, trimmed. */
export function firstLine(text) {
  return (
    (text ?? '')
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}

/**
 * Turn child stderr into one actionable message, dropping usage trailers and
 * optional script prefixes.
 *
 * @param {string} stderr - child stderr text.
 * @param {string[]} [prefixes] - script prefixes to strip from the start.
 * @returns {string}
 */
export function stderrMessage(stderr, prefixes = []) {
  const lines = (stderr ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('Run with --help'));
  if (lines.length === 0) return '';
  let message = lines.join(' ');
  for (const prefix of prefixes) {
    if (message.startsWith(prefix)) message = message.slice(prefix.length).trim();
  }
  return message;
}

/**
 * Parse a JSON object from child stdout, returning undefined when absent or
 * malformed.
 *
 * @param {string} stdout - child stdout text.
 * @returns {object|undefined}
 */
export function parseJsonObject(stdout) {
  const text = (stdout ?? '').trim();
  if (text === '') return undefined;
  try {
    const parsed = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Extract an array field from a parsed child payload.
 *
 * @param {object|undefined} payload - parsed JSON object.
 * @param {'problems'|'warnings'} key - field to read.
 * @returns {object[]|undefined}
 */
export function findingsFromPayload(payload, key) {
  if (payload === undefined) return undefined;
  const value = payload[key];
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => {
    if (item !== null && typeof item === 'object' && !Array.isArray(item)) return item;
    return { message: String(item) };
  });
}

/**
 * Ensure every finding carries a rule name.
 *
 * @param {object[]} findings
 * @param {string} fallbackRule
 * @returns {object[]}
 */
export function withRules(findings, fallbackRule) {
  return findings.map((finding) => (typeof finding.rule === 'string' && finding.rule !== ''
    ? finding
    : { ...finding, rule: fallbackRule }));
}
