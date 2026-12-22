/**
 * Orchestrator of audit-plugin.
 *
 * Runs the source rules (400-line ceiling, no `any`, AGENTS.md indexes) here
 * and delegates locale, client control, config split, package, lockfile, dist
 * and warning rules to the sibling modules.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultClientPath, loadClientMetadata } from '../form-schema/load.mjs';
import { checkClientControls, checkConfigSplit, checkLocaleIds } from './content.mjs';
import { discoverSourceFiles, embeddedBuildOutput } from './files.mjs';
import { checkDistFreshness, checkLockfile, checkPackageFiles, isPrepareMode } from './package.mjs';
import { hasGeneratedBanner, scanAny } from './text.mjs';
import { checkConfigDuplication, checkDetachedMethodCasts } from './warnings.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Source skill that owns each audit rule. */
export const RULE_SKILLS = {
  'source-file-length': 'coding-standards',
  'no-any': 'coding-standards',
  'agents-index': 'coding-standards',
  'locale-ids': 'dsh-plugin-standards',
  'client-controls': 'dsh-plugin-standards',
  'detached-method-cast': 'dsh-plugin-standards',
  'config-split': 'coding-standards',
  'config-duplication': 'coding-standards',
  'package-files': 'dsh-plugin-standards',
  'lockfile-links': 'dsh-plugin-standards',
  'dist-freshness': 'dsh-plugin-standards',
};

/** Default sibling agents-index script path. */
const DEFAULT_AGENTS_INDEX = path.resolve(HERE, '../../../coding-standards/scripts/agents-index.mjs');

/**
 * Read package.json for client declarations; invalid JSON is left to the
 * package-files rule.
 */
function readPackageJson(root) {
  const file = path.join(root, 'package.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Run agents-index in recursive check mode and map its findings to problems.
 *
 * @param {object} context
 * @returns {void}
 */
function checkAgentsIndex({ root, agentsIndexOption, addProblem }) {
  const scriptPath = agentsIndexOption !== undefined ? path.resolve(agentsIndexOption) : DEFAULT_AGENTS_INDEX;
  if (!existsSync(scriptPath)) {
    addProblem(
      'agents-index',
      '.',
      1,
      `agents-index script not found at ${scriptPath}; run from a dsh-skills checkout or pass --agents-index <path>`,
    );
    return;
  }
  const result = spawnSync(process.execPath, [scriptPath, '--check', '--recursive', root], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.error) {
    addProblem('agents-index', '.', 1, `cannot run agents-index: ${result.error.message}`);
    return;
  }
  const stdoutLines = (result.stdout ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const stderrLines = (result.stderr ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (result.status === 2) {
    const first = (stderrLines[0] ?? stdoutLines[0] ?? `exit code ${result.status}`).replace(/^agents-index:\s*/u, '');
    addProblem('agents-index', '.', 1, `agents-index could not run: ${first}`);
    return;
  }
  let handled = 0;
  /** Add one problem and mark the output as handled. */
  const add = (rule, file, line, message) => {
    addProblem(rule, file, line, message);
    handled += 1;
  };
  for (const line of stdoutLines) {
    const match = line.match(/^out of date: (.+)$/u);
    if (!match) continue;
    const relative = match[1].replaceAll('\\', '/');
    if (!existsSync(path.join(root, relative))) {
      add('agents-index', relative, 1, 'missing AGENTS.md; run agents-index.mjs --write --recursive');
      continue;
    }
    add('agents-index', relative, 1, 'AGENTS.md index is out of date; run agents-index.mjs --write --recursive');
  }
  for (const line of stderrLines) {
    const missing = line.match(/^missing description: (.+?) \(([^)]+)\)$/u);
    if (missing) {
      const agents = missing[2].replaceAll('\\', '/');
      add('agents-index', agents, 1, `missing description for ${missing[1]}; run agents-index.mjs --write --recursive`);
      continue;
    }
    add('agents-index', '.', 1, line.replace(/^agents-index:\s*/u, ''));
  }
  if (result.status !== 0 && handled === 0) {
    add('agents-index', '.', 1, `agents-index failed with exit code ${result.status}`);
  }
}

/**
 * Audit one DSH plugin directory.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {{agentsIndex?: string}} [options]
 * @returns {Promise<{ok: boolean, problems: object[], warnings: object[], distFreshness: {status: string, message?: string}, summary: {problems: number, files: number}}>}
 */
export async function auditPlugin(pluginDir, options = {}) {
  const root = path.resolve(pluginDir);
  const sourceFiles = discoverSourceFiles(root);
  const problems = [];
  const warnings = [];
  const problemKeys = new Set();
  const warningKeys = new Set();
  /** Append one diagnostic once. */
  function push(list, seen, rule, file, line, message) {
    const skill = RULE_SKILLS[rule] ?? 'dsh-plugin-standards';
    const entry = {
      file: file.replaceAll('\\', '/'),
      line: Number.isInteger(line) && line > 0 ? line : 1,
      rule,
      skill,
      message,
    };
    const key = `${entry.file}:${entry.line}:${entry.rule}:${entry.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push(entry);
  }
  const addProblem = (rule, file, line, message) => push(problems, problemKeys, rule, file, line, message);
  const addWarning = (rule, file, line, message) => push(warnings, warningKeys, rule, file, line, message);

  const buildClientPath = path.join(root, 'scripts', 'build-client.mjs');
  const generatedOutput = existsSync(buildClientPath)
    ? embeddedBuildOutput(readFileSync(buildClientPath, 'utf8'))
    : undefined;

  for (const file of sourceFiles) {
    const generated = hasGeneratedBanner(file.text) || file.relative === generatedOutput;
    if (file.lines > 400 && !generated) {
      addProblem('source-file-length', file.relative, 401, `file has ${file.lines} lines, above the 400-line ceiling`);
    }
    const top = file.relative.split('/')[0];
    if (top === 'src' || top === 'test' || top === 'tests' || top === 'client') {
      for (const hit of scanAny(file.text)) {
        addProblem('no-any', file.relative, hit.line, `uses any type ("${hit.match}")`);
      }
    }
  }

  checkAgentsIndex({ root, agentsIndexOption: options.agentsIndex, addProblem });

  const packageJson = readPackageJson(root);
  const clientBundlePath = defaultClientPath(root);
  let clientMetadata;
  let metadataError;
  if (clientBundlePath !== undefined) {
    try {
      clientMetadata = await loadClientMetadata(clientBundlePath);
    } catch (error) {
      metadataError = error instanceof Error ? error.message : String(error);
    }
  }
  checkLocaleIds({ pluginDir: root, sourceFiles, clientBundlePath, clientMetadata, packageJson, addProblem });
  checkClientControls({ sourceFiles, clientMetadata, metadataError, addProblem, addWarning });
  checkDetachedMethodCasts({ sourceFiles, addWarning });
  await checkConfigDuplication({ sourceFiles, addWarning });
  checkConfigSplit({ pluginDir: root, sourceFiles, addProblem });
  const prepareMode = isPrepareMode(root, packageJson);
  checkPackageFiles({ pluginDir: root, addProblem, prepareMode });
  checkLockfile({ pluginDir: root, addProblem });
  const distFreshness = checkDistFreshness({ pluginDir: root, addProblem, addWarning, prepareMode });

  return {
    ok: problems.length === 0,
    problems,
    warnings,
    distFreshness,
    summary: { problems: problems.length, files: sourceFiles.length },
  };
}
