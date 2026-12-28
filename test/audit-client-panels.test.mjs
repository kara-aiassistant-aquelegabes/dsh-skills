import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  CLEAN_PACKAGE,
  cleanFixture,
  cleanupRoots,
  newRoot,
  run,
  write,
} from './audit-plugin-fixtures.mjs';

after(cleanupRoots);

test('settings slot without a Config module is reported', () => {
  const root = newRoot('slot');
  write(root, 'package.json', JSON.stringify({ ...CLEAN_PACKAGE, exports: { '.': './dist/index.js' }, files: ['dist'] }, null, 2));
  write(root, 'dist/index.js', 'export {};\n');
  write(
    root,
    'src/page.ts',
    "const SLOT = 'plugins.row.config';\n\n/** Registers the settings slot. */\nexport function register(ctx) {\n" +
      '  return [SLOT, ctx];\n}\n',
  );
  const result = run(root, ['.']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^src\/page\.ts:1: config-split \(coding-standards\) settings slot "plugins\.row\.config" is registered/mu);
});

test('a client without dictionaries is reported by locale-ids', () => {
  const root = newRoot('nodicts');
  write(
    root,
    'package.json',
    JSON.stringify({ ...CLEAN_PACKAGE, exports: { '.': './dist/index.js', './client': './dist/client.js' }, files: ['dist'] }, null, 2),
  );
  write(root, 'dist/index.js', 'export {};\n');
  write(
    root,
    'dist/client.js',
    'window.__ModuleLoader__.load({ id: "@test/nodict", factory(require) { return { helpers: { FIELDS: [] } }; } });\n',
  );
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  const problem = parsed.problems.find((item) => item.rule === 'locale-ids');
  assert.ok(problem, JSON.stringify(parsed));
  assert.match(problem.message, /no en\/pt\/es\/zh dictionaries/u);
});

test('two tabs require tabpanel and aria-labelledby wiring in the client source', () => {
  const missingRole = cleanFixture();
  write(
    missingRole,
    'src/client/page.ts',
    "import { SegmentedTabs, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Renders tabs without a tabpanel role. */\nexport function Page() {\n' +
      "  return [SegmentedTabs, Switch, { 'aria-labelledby': 'tab-general' }];\n}\n",
  );
  const roleRun = run(missingRole, ['.', '--json']);
  assert.equal(roleRun.status, 1);
  const roleProblems = JSON.parse(roleRun.stdout).problems.filter(
    (problem) => problem.rule === 'client-controls' && /tabpanel/u.test(problem.message),
  );
  assert.deepEqual(
    roleProblems.map((problem) => [problem.file, problem.message]),
    [
      [
        'src/client/page.ts',
        "form declares 2 tabs but client source does not render a panel with role: 'tabpanel'; add role: 'tabpanel' to the active panel",
      ],
    ],
  );

  const missingAria = cleanFixture();
  write(
    missingAria,
    'src/client/page.ts',
    "import { SegmentedTabs, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Renders a tabpanel role without aria wiring. */\nexport function Page() {\n' +
      "  return [SegmentedTabs, Switch, { role: 'tabpanel' }];\n}\n",
  );
  const ariaRun = run(missingAria, ['.', '--json']);
  assert.equal(ariaRun.status, 1);
  const ariaProblems = JSON.parse(ariaRun.stdout).problems.filter(
    (problem) => problem.rule === 'client-controls' && /aria-labelledby/u.test(problem.message),
  );
  assert.deepEqual(
    ariaProblems.map((problem) => [problem.file, problem.message]),
    [
      [
        'src/client/page.ts',
        "form declares 2 tabs but client source does not wire aria-labelledby on the tab panel; set 'aria-labelledby' to the active tab id",
      ],
    ],
  );
});

test('locale directory with a non-exact locale id is reported', () => {
  const root = cleanFixture();
  for (const id of ['en', 'pt', 'es', 'zh', 'pt-BR']) {
    write(root, `locale/${id}.json`, JSON.stringify({ meta: { title: id } }));
  }
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  const problem = parsed.problems.find((item) => item.rule === 'locale-ids' && item.file === 'locale/pt-BR.json');
  assert.ok(problem, JSON.stringify(parsed));
  assert.match(problem.message, /unsupported locale id "pt-BR"/u);
});
