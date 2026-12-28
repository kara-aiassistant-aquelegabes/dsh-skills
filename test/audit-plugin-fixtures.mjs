import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/audit-plugin.mjs');
export const AGENTS_INDEX = path.join(ROOT, 'skills/coding-standards/scripts/agents-index.mjs');

const roots = [];

export function cleanupRoots() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

export function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

export function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `audit-plugin-${name}-`));
  roots.push(root);
  return root;
}

export function dictionaries(locales = ['en', 'pt', 'es', 'zh']) {
  const keys = ['enabled', 'tabGeneral', 'tabMore'];
  return Object.fromEntries(locales.map((locale) => [locale, Object.fromEntries(keys.map((key) => [key, `${locale}:${key}`]))]));
}

export function clientBundle(localeIds = ['en', 'pt', 'es', 'zh']) {
  const fields = [{ key: 'enabled', path: ['enabled'], kind: 'boolean', unit: null, defaultValue: true, category: 'general' }];
  const tabs = [{ value: 'general', labelKey: 'tabGeneral' }, { value: 'more', labelKey: 'tabMore' }];
  const dicts = dictionaries(localeIds);
  return `window.__ModuleLoader__.load({
  id: "@test/plugin",
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
      module.exports.helpers = {
        FIELDS: ${JSON.stringify(fields)},
        TABS: ${JSON.stringify(tabs)},
        dictionaries: ${JSON.stringify(dicts)},
      };
    })(module, exports, require);
    return { ...module.exports };
  },
});
`;
}

export function longFile(header, total = 405) {
  const lines = [...header];
  while (lines.length < total) lines.push('// filler');
  return `${lines.join('\n')}\n`;
}

export function configSplitProblems(root) {
  const result = run(root, ['.', '--json']);
  const parsed = JSON.parse(result.stdout);
  return parsed.problems.filter((problem) => problem.rule === 'config-split');
}

export function lengthProblems(root) {
  const result = run(root, ['.', '--json']);
  const parsed = JSON.parse(result.stdout);
  return {
    files: parsed.summary.files,
    problems: parsed.problems.filter((problem) => problem.rule === 'source-file-length').map((problem) => problem.file),
  };
}

export const CLEAN_PACKAGE = {
  name: '@test/clean-plugin',
  version: '1.0.0',
  type: 'module',
  main: 'dist/index.js',
  exports: { '.': './dist/index.js', './client': './dist/client.js', './package.json': './package.json' },
  files: ['dist', 'README.md'],
};

export function cleanFixture() {
  const root = newRoot('clean');
  write(root, 'package.json', JSON.stringify(CLEAN_PACKAGE, null, 2));
  write(root, 'README.md', '# clean\n');
  write(root, 'dist/index.js', 'export const Config = { type: "object", meta: {}, dict: {} };\n');
  write(root, 'dist/client.js', clientBundle());
  write(root, 'src/index.ts', '/** Entry point. */\nexport function apply() {\n  return \'ok\';\n}\n');
  write(
    root,
    'src/client/page.ts',
    "import { SegmentedTabs, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Renders the settings page. */\nexport function Page() {\n' +
      "  return [SegmentedTabs, Switch, { role: 'tabpanel', 'aria-labelledby': 'tab-general' }];\n}\n",
  );
  return root;
}

export function violationFixture() {
  const root = newRoot('violation');
  write(
    root,
    'package.json',
    JSON.stringify(
      {
        name: '@test/violation-plugin',
        version: '1.0.0',
        type: 'module',
        main: 'dist/index.js',
        exports: {
          '.': './dist/index.js',
          './client': './dist/client.js',
          './missing': './dist/missing.js',
        },
        files: ['missing.txt'],
      },
      null,
      2,
    ),
  );
  write(root, 'config.json', '{ "limit": 3 }\n');
  write(
    root,
    'package-lock.json',
    JSON.stringify(
      {
        name: '@test/violation-plugin',
        version: '1.0.0',
        lockfileVersion: 3,
        packages: {
          '': { name: '@test/violation-plugin', version: '1.0.0' },
          'node_modules/@deepseek-ai/dsh-tools': {
            resolved:
              '../../../../usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tools',
            link: true,
          },
        },
      },
      null,
      2,
    ),
  );
  write(root, 'dist/index.js', 'export const Config = { type: "object", meta: {}, dict: {} };\n');
  write(root, 'dist/client.js', clientBundle(['en', 'pt-BR', 'es', 'zh']));
  write(
    root,
    'src/types.ts',
    '/** Bad helper. */\nexport function bad(value: any): any {\n' +
      "  const text = 'string mentions : any and any[]';\n  return value;\n}\n",
  );
  const longLines = ['/** Long file. */', 'export function long() {', '  return 1;', '}'];
  while (longLines.length < 405) longLines.push('// filler');
  write(root, 'src/long.ts', `${longLines.join('\n')}\n`);
  write(root, 'src/config.ts', '/** Settings holder. */\nexport function settings() {\n  return {};\n}\n');
  write(
    root,
    'src/config-loader.ts',
    "import raw from '../config.json' with { type: 'json' };\n\n" +
      '/** Loads config. */\nexport function loadConfig() {\n  return raw;\n}\n',
  );
  write(
    root,
    'src/other.ts',
    "import fs from 'node:fs';\n\n/** Reads config directly. */\nexport function other() {\n" +
      "  return fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8');\n}\n",
  );
  write(
    root,
    'src/client/page.ts',
    "import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Renders a raw select through the factory. */\nexport function Page() {\n  return h(\'select\', { on: Button });\n}\n\n' +
      '/** Renders raw markup. */\nexport function Raw() {\n  return \'<select>\';\n}\n',
  );
  return root;
}

export function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
}

export function git(root, args) {
  return spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' },
  });
}
