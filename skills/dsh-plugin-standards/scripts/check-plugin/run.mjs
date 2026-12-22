/**
 * Compliance-suite orchestration for check-plugin.
 *
 * Runs audit, form-schema, client-bundle and scaffold in that order, decides
 * which checks are required for the plugin, and flattens problems/warnings.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPlugin } from '../audit/check.mjs';
import { packageDeclaresClient } from '../scaffold/templates.mjs';
import {
  EnvironmentError,
  findingsFromPayload,
  firstLine,
  parseJsonObject,
  runNodeScript,
  stderrMessage,
  withRules,
} from './invoke.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(HERE, '..');

/** Sibling helper paths used by the suite. */
export const DEFAULT_SCRIPTS = {
  checkFormSchema: path.join(SCRIPTS_DIR, 'check-form-schema.mjs'),
  buildClient: path.join(SCRIPTS_DIR, 'build-client.mjs'),
  initTsPlugin: path.join(SCRIPTS_DIR, 'init-ts-plugin.mjs'),
};

/** Read package.json, returning an empty object when missing or invalid. */
function readPackage(root) {
  const file = path.join(root, 'package.json');
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Whether the plugin root has any tsconfig*.json file. */
function hasTsconfig(root) {
  try {
    return readdirSync(root).some((name) => /^tsconfig.*\.json$/u.test(name));
  } catch {
    return false;
  }
}

/** Relative posix path for messages. */
function relativePath(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join('/');
}

/** Synthetic problem for a required check that could not run. */
function requiredSkipped(check, message) {
  return { check, rule: 'required-check-skipped', message };
}

/** Build a skipped check object. */
function skipped(name, required, reason) {
  return { name, required, status: 'skipped', reason, problems: [], warnings: [] };
}

/** Run one sibling script and raise an environment error when spawn fails. */
function execute(script, args, cwd) {
  const result = runNodeScript(script, args, { cwd });
  if (result.error) {
    throw new EnvironmentError(`cannot run ${path.basename(script)}: ${result.error.message}`);
  }
  return result;
}

/** Audit check: always required and run in process. */
async function runAuditCheck(root, options) {
  const result = await auditPlugin(root, { agentsIndex: options.agentsIndex });
  return {
    name: 'audit',
    required: true,
    status: result.ok ? 'passed' : 'failed',
    problems: result.problems,
    warnings: result.warnings,
    distFreshness: result.distFreshness,
    summary: result.summary,
  };
}

/** Form-schema check: required when the plugin declares or ships a client. */
function runFormSchemaCheck(root, options, pkg, scripts) {
  const bundleExists =
    existsSync(path.join(root, 'dist/client.js')) || existsSync(path.join(root, 'client.js'));
  const required = packageDeclaresClient(pkg) || bundleExists;
  if (!required) {
    return skipped('form-schema', false, 'package declares no browser client and no client bundle exists');
  }
  const args = [root, '--json'];
  for (const [flag, key] of [
    ['--config', 'config'],
    ['--client', 'client'],
    ['--fields', 'fields'],
    ['--locales', 'locales'],
  ]) {
    if (typeof options[key] === 'string' && options[key] !== '') args.push(flag, options[key]);
  }
  const result = execute(scripts.checkFormSchema, args, root);
  const payload = parseJsonObject(result.stdout);
  if (result.status === 0) {
    return {
      name: 'form-schema',
      required: true,
      status: 'passed',
      problems: [],
      warnings: findingsFromPayload(payload, 'warnings') ?? [],
    };
  }
  if (result.status === 1) {
    let problems = findingsFromPayload(payload, 'problems');
    if (problems === undefined) {
      const message =
        stderrMessage(result.stderr, ['check-form-schema:']) ||
        firstLine(result.stdout) ||
        'form-schema check failed';
      problems = [{ rule: 'form-schema', message }];
    }
    return {
      name: 'form-schema',
      required: true,
      status: 'failed',
      problems: withRules(problems, 'form-schema'),
      warnings: findingsFromPayload(payload, 'warnings') ?? [],
    };
  }
  const detail =
    stderrMessage(result.stderr, ['check-form-schema:']) ||
    `check-form-schema exited with code ${result.status}`;
  if (required) {
    return {
      name: 'form-schema',
      required: true,
      status: 'failed',
      problems: [requiredSkipped('form-schema', `form-schema could not run: ${detail}`)],
      warnings: [],
    };
  }
  return skipped('form-schema', false, detail);
}

/** Client-bundle check: compares the built bundle without writing. */
function runClientBundleCheck(root, options, pkg, scripts) {
  const entryPath =
    options.entry !== undefined
      ? path.resolve(root, options.entry)
      : path.join(root, 'src/client/entry.ts');
  const entryExists = existsSync(entryPath);
  const outPath =
    options.out !== undefined ? path.resolve(root, options.out) : path.join(root, 'dist/client.js');
  const outDisplay = relativePath(root, outPath) || outPath;
  const handWritten = existsSync(path.join(root, 'client.js'));
  const distBundle = existsSync(path.join(root, 'dist/client.js'));
  const required = options.entry !== undefined || entryExists;
  if (!required) {
    if (handWritten) {
      return skipped(
        'client-bundle',
        false,
        'hand-written client.js without a TypeScript entry; client bundle check not applicable',
      );
    }
    if (distBundle) {
      return skipped(
        'client-bundle',
        false,
        'pre-built dist/client.js without a TypeScript entry; client bundle check not applicable',
      );
    }
    if (packageDeclaresClient(pkg)) {
      return {
        name: 'client-bundle',
        required: true,
        status: 'failed',
        problems: [
          requiredSkipped(
            'client-bundle',
            'package declares a browser client but has no src/client/entry.ts entry and no dist/client.js bundle',
          ),
        ],
        warnings: [],
      };
    }
    return skipped('client-bundle', false, 'no client entry or bundle');
  }
  if (!entryExists) {
    return {
      name: 'client-bundle',
      required: true,
      status: 'failed',
      problems: [requiredSkipped('client-bundle', `client entry file not found: ${relativePath(root, entryPath)}`)],
      warnings: [],
    };
  }
  const packageName = typeof pkg.name === 'string' && pkg.name !== '' ? pkg.name : undefined;
  const id = options.id !== undefined && options.id !== '' ? options.id : packageName;
  if (id === undefined) {
    return {
      name: 'client-bundle',
      required: true,
      status: 'failed',
      problems: [requiredSkipped('client-bundle', 'cannot determine the package id for the client bundle; pass --id')],
      warnings: [],
    };
  }
  const result = execute(
    scripts.buildClient,
    ['--entry', entryPath, '--out', outPath, '--id', id, '--check'],
    root,
  );
  if (result.status === 0) {
    return { name: 'client-bundle', required: true, status: 'passed', problems: [], warnings: [] };
  }
  if (result.status === 1) {
    const message =
      stderrMessage(result.stderr, ['build-client:']) ||
      firstLine(result.stdout) ||
      'client bundle check failed';
    return {
      name: 'client-bundle',
      required: true,
      status: 'failed',
      problems: [{ file: outDisplay, line: 1, rule: 'client-bundle-stale', message }],
      warnings: [],
    };
  }
  const detail =
    stderrMessage(result.stderr, ['build-client:']) ||
    `build-client exited with code ${result.status}`;
  throw new EnvironmentError(`client-bundle could not run: ${detail}`);
}

/**
 * Scaffold check: required for TypeScript plugins, client or Host-only.
 *
 * A declared client or an existing client entry selects client mode; any
 * other TypeScript plugin (root tsconfig, no client signals) validates as
 * Host-only with an explicit --host-only flag.
 */
function runScaffoldCheck(root, pkg, scripts) {
  const entryExists = existsSync(path.join(root, 'src/client/entry.ts'));
  const declaresClient = packageDeclaresClient(pkg);
  if (!hasTsconfig(root) && !entryExists && !declaresClient) {
    return skipped('scaffold', false, 'no tsconfig*.json and no TypeScript client entry');
  }
  const hostOnly = !declaresClient && !entryExists;
  if (!existsSync(scripts.initTsPlugin)) {
    return {
      name: 'scaffold',
      required: true,
      status: 'failed',
      problems: [
        requiredSkipped(
          'scaffold',
          `scaffold helper not found at ${scripts.initTsPlugin}; install the full dsh-plugin-standards skill`,
        ),
      ],
      warnings: [],
    };
  }
  const args = [root, '--check', '--json'];
  if (hostOnly) args.push('--host-only');
  const result = execute(scripts.initTsPlugin, args, root);
  const payload = parseJsonObject(result.stdout);
  if (result.status === 0) {
    return {
      name: 'scaffold',
      required: true,
      status: 'passed',
      problems: [],
      warnings: findingsFromPayload(payload, 'warnings') ?? [],
    };
  }
  if (result.status === 1) {
    let problems = withRules(findingsFromPayload(payload, 'problems') ?? [], 'scaffold');
    if (problems.length === 0) {
      const message =
        stderrMessage(result.stderr, ['init-ts-plugin:']) ||
        firstLine(result.stdout) ||
        'scaffold check failed';
      problems = [{ rule: 'scaffold', message }];
    }
    return {
      name: 'scaffold',
      required: true,
      status: 'failed',
      problems,
      warnings: findingsFromPayload(payload, 'warnings') ?? [],
    };
  }
  const detail =
    stderrMessage(result.stderr, ['init-ts-plugin:']) ||
    `init-ts-plugin exited with code ${result.status}`;
  throw new EnvironmentError(`scaffold could not run: ${detail}`);
}

/** Flatten per-check findings, tagging each with its check name. */
function flatten(checks, key) {
  const out = [];
  for (const check of checks) {
    for (const finding of check[key] ?? []) out.push({ check: check.name, ...finding });
  }
  return out;
}

/**
 * Run every compliance check for one plugin directory.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {{agentsIndex?: string, config?: string, client?: string, fields?: string, locales?: string, entry?: string, out?: string, id?: string}} [options]
 * @param {typeof DEFAULT_SCRIPTS} [scripts] - sibling script paths.
 * @returns {Promise<{ok: boolean, checks: object[], problems: object[], warnings: object[], summary: {checks: number, passed: number, failed: number, skipped: number, problems: number, warnings: number}}>}
 */
export async function runPluginChecks(pluginDir, options = {}, scripts = DEFAULT_SCRIPTS) {
  const root = path.resolve(pluginDir);
  const pkg = readPackage(root);
  const checks = [
    await runAuditCheck(root, options),
    runFormSchemaCheck(root, options, pkg, scripts),
    runClientBundleCheck(root, options, pkg, scripts),
    runScaffoldCheck(root, pkg, scripts),
  ];
  const problems = flatten(checks, 'problems');
  const warnings = flatten(checks, 'warnings');
  const failedChecks = checks.filter(
    (check) => check.status === 'failed' || (check.required && check.status === 'skipped'),
  );
  return {
    ok: failedChecks.length === 0,
    checks,
    problems,
    warnings,
    summary: {
      checks: checks.length,
      passed: checks.filter((check) => check.status === 'passed').length,
      failed: failedChecks.length,
      skipped: checks.filter((check) => check.status === 'skipped').length,
      problems: problems.length,
      warnings: warnings.length,
    },
  };
}
