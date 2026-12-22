/**
 * Workflow YAML job and node matrix parsing for check-required-checks.
 *
 * The parser is intentionally small and dependency-free. It reads the
 * top-level `jobs:` block, takes each job name, and expands a job's node
 * matrix into `<job> (<version>)` contexts. A job without a node matrix
 * produces `<job>`.
 */

export class WorkflowParseError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'WorkflowParseError';
  }
}

const NODE_MATRIX_KEYS = new Set(['node-version', 'node', 'node_version']);

/** Strip a YAML comment that starts outside quotes. */
function stripInlineComment(line) {
  let quote = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote !== null) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '#' && (index === 0 || /\s/u.test(line[index - 1]))) return line.slice(0, index);
  }
  return line;
}

/** Remove one pair of matching single or double quotes. */
function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length < 2) return trimmed;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) return trimmed.slice(1, -1);
  return trimmed;
}

/** Parse a `key: value` line at its content indentation. */
function parseKeyLine(content) {
  const match = content.match(/^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:\s*(.*)$/u);
  if (!match) return null;
  const name = match[1] ?? match[2] ?? match[3];
  return { name, value: match[4] ?? '' };
}

/** Split and clean an inline YAML list such as `[22, 24]`. */
function parseInlineList(value, jobName) {
  const trimmed = value.trim();
  if (!trimmed.endsWith(']')) throw new WorkflowParseError(`job ${jobName}: unterminated inline list`);
  const inner = trimmed.slice(1, -1).trim();
  if (inner === '') return [];
  const items = [];
  let current = '';
  let quote = null;
  for (const char of inner) {
    if (quote !== null) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === ',') {
      items.push(unquote(current));
      current = '';
      continue;
    }
    current += char;
  }
  if (quote !== null) throw new WorkflowParseError(`job ${jobName}: unterminated quote in inline list`);
  items.push(unquote(current));
  return items.filter((item) => item !== '');
}

/** Node versions from a job's matrix, preserving order; empty when no node matrix. */
function nodeVersionsForJob(job) {
  const lines = job.lines;
  const matrixIndex = lines.findIndex((line) => /^matrix\s*:\s*(.*)$/u.test(line.content));
  if (matrixIndex === -1) return [];
  const matrixLine = lines[matrixIndex];
  const matrixRest = matrixLine.content.replace(/^matrix\s*:/u, '').trim();
  if (matrixRest !== '' && matrixRest !== '{}') {
    throw new WorkflowParseError(`job ${job.name}: inline matrix definitions are not supported`);
  }
  if (matrixRest === '{}') return [];
  const matrixIndent = matrixLine.indent;
  const block = [];
  for (let index = matrixIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.content === '') continue;
    if (line.indent <= matrixIndent) break;
    block.push(line);
  }
  if (block.length === 0) return [];
  let childIndent = null;
  for (const line of block) {
    if (line.content.startsWith('-')) continue;
    if (!parseKeyLine(line.content)) continue;
    childIndent = childIndent === null ? line.indent : Math.min(childIndent, line.indent);
  }
  if (childIndent === null) throw new WorkflowParseError(`job ${job.name}: matrix is not a key: value mapping`);
  const nodeKeyIndex = block.findIndex((line) => {
    if (line.indent !== childIndent) return false;
    const key = parseKeyLine(line.content);
    return key !== null && NODE_MATRIX_KEYS.has(key.name);
  });
  if (nodeKeyIndex === -1) return [];
  const nodeLine = block[nodeKeyIndex];
  const nodeKey = parseKeyLine(nodeLine.content);
  const inlineValue = nodeKey.value.trim();
  if (inlineValue.startsWith('[')) return parseInlineList(inlineValue, job.name);
  if (inlineValue.startsWith('{')) {
    throw new WorkflowParseError(`job ${job.name}: inline matrix value for ${nodeKey.name} is not supported`);
  }
  if (inlineValue !== '') {
    const scalar = unquote(inlineValue);
    return scalar === '' ? [] : [scalar];
  }
  const versions = [];
  for (let index = nodeKeyIndex + 1; index < block.length; index += 1) {
    const line = block[index];
    if (line.content.startsWith('-')) {
      if (line.indent < childIndent) break;
      const item = unquote(line.content.replace(/^-\s*/u, ''));
      if (item !== '') versions.push(item);
      continue;
    }
    break;
  }
  return versions;
}

/**
 * Derive the required status check contexts from workflow YAML text.
 *
 * A job without a node matrix produces `<job>`. A job with a node matrix
 * produces `<job> (<version>)` for each value in `node-version`, `node` or
 * `node_version`, from an inline list or a block list.
 *
 * @param {string} workflowText - workflow YAML content.
 * @returns {string[]} expected contexts in document order.
 * @throws {WorkflowParseError} when the workflow cannot be parsed or has no jobs.
 */
export function expectedContexts(workflowText) {
  if (typeof workflowText !== 'string') throw new WorkflowParseError('workflow text must be a string');
  const lines = workflowText.split(/\r?\n/u).map((raw, index) => {
    const withoutComment = stripInlineComment(raw);
    const leading = withoutComment.match(/^([ \t]*)/u)?.[1] ?? '';
    if (leading.includes('\t')) throw new WorkflowParseError(`line ${index + 1}: tabs are not valid indentation`);
    return { number: index + 1, indent: leading.length, content: withoutComment.trim() };
  });
  const jobsLineIndex = lines.findIndex(
    (line) => line.indent === 0 && /^jobs\s*:/u.test(line.content),
  );
  if (jobsLineIndex === -1) throw new WorkflowParseError('no top-level jobs: section found');
  const jobsRest = lines[jobsLineIndex].content.replace(/^jobs\s*:/u, '').trim();
  if (jobsRest !== '') throw new WorkflowParseError('jobs: must be a block mapping');
  const jobs = [];
  let jobIndent = null;
  let currentJob = null;
  for (let index = jobsLineIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.content === '') continue;
    if (line.indent === 0) break;
    if (jobIndent === null) {
      if (line.content.startsWith('-')) {
        throw new WorkflowParseError(`line ${line.number}: expected a job mapping under jobs:`);
      }
      jobIndent = line.indent;
    }
    if (line.indent < jobIndent) {
      throw new WorkflowParseError(`line ${line.number}: unexpected indentation under jobs:`);
    }
    if (line.indent === jobIndent) {
      const key = parseKeyLine(line.content);
      if (key === null) throw new WorkflowParseError(`line ${line.number}: expected a job name under jobs:`);
      currentJob = { name: key.name, lines: [] };
      jobs.push(currentJob);
      continue;
    }
    if (currentJob === null) throw new WorkflowParseError(`line ${line.number}: job content before any job name`);
    currentJob.lines.push(line);
  }
  if (jobs.length === 0) throw new WorkflowParseError('no jobs found under jobs:');
  const contexts = [];
  for (const job of jobs) {
    const versions = [...new Set(nodeVersionsForJob(job))];
    if (versions.length === 0) contexts.push(job.name);
    else for (const version of versions) contexts.push(`${job.name} (${version})`);
  }
  return contexts;
}
