import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSET = path.join(ROOT, 'skills/dsh-plugin-standards/assets/client-test-harness.ts');
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const BUNDLE = `window.__ModuleLoader__.load({
  id: '@test/plugin',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
      var React = require('react');
      var primitives = require('@deepseek-ai/dsh-client-ui-primitives/client');
      var dictionaries = {
        en: { title: 'Title {name}', save: 'Save' },
        pt: { title: 'Titulo {name}', save: 'Salvar' }
      };
      function Page(props) {
        var state = React.useState(props.initial === undefined ? 'first' : props.initial);
        var value = state[0];
        var setValue = state[1];
        React.useEffect(function () {}, [value]);
        return React.createElement('section', {
          'data-title': value,
          onClick: setValue,
          meta: { tab: value },
          items: ['one', 'two'],
          children: React.createElement(primitives.Input, { value: value, label: 'Name' })
        });
      }
      function apply(ctx) {
        ctx.effect(function () {
          return ctx.locale.register('test-plugin', dictionaries);
        }, 'test-plugin: dictionaries');
        ctx.slots.inject('row', function () {
          ctx.slots.register({ name: 'plugins.row.config', key: 'test-plugin#row', locale: 'test-plugin' }, Page);
          return true;
        });
      }
      module.exports.apply = apply;
      module.exports.helpers = { dictionaries: dictionaries, Page: Page };
    })(module, exports, require);
    return { ...module.exports };
  },
});
`;

const BUNDLE_ID_SLOT = `window.__ModuleLoader__.load({
  id: '@test/plugin',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
      function Page() { return null; }
      function apply(ctx) {
        ctx.slots.inject('sidebar.panellist', function () {
          ctx.slots.register(
            { name: 'sidebar.panellist', id: '@test/plugin#panel', order: 20, locale: 'test-plugin' },
            Page,
          );
          return true;
        });
      }
      module.exports.apply = apply;
    })(module, exports, require);
    return { ...module.exports };
  },
});
`;

const BAD_REQUIRE = `window.__ModuleLoader__.load({
  id: '@test/bad',
  factory(require) {
    require('node:fs');
    return { apply: function () {} };
  },
});
`;

const NO_REGISTRATION = 'void 0;\n';

const NO_APPLY = `window.__ModuleLoader__.load({
  id: '@test/noapply',
  factory() {
    return {};
  },
});
`;

const workspace = mkdtempSync(path.join(tmpdir(), 'client-harness-'));
roots.push(workspace);
const testDirectory = path.join(workspace, 'test');
mkdirSync(testDirectory, { recursive: true });
mkdirSync(path.join(workspace, 'dist'), { recursive: true });
writeFileSync(path.join(workspace, 'dist/client.js'), BUNDLE, 'utf8');
writeFileSync(path.join(workspace, 'id-slot.js'), BUNDLE_ID_SLOT, 'utf8');
writeFileSync(path.join(workspace, 'bad-require.js'), BAD_REQUIRE, 'utf8');
writeFileSync(path.join(workspace, 'no-registration.js'), NO_REGISTRATION, 'utf8');
writeFileSync(path.join(workspace, 'no-apply.js'), NO_APPLY, 'utf8');

const source = readFileSync(ASSET, 'utf8');
const transpiled = ts.transpileModule(source, {
  fileName: 'client-harness.ts',
  reportDiagnostics: true,
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    strict: true,
    verbatimModuleSyntax: true,
  },
});
assert.equal(transpiled.diagnostics?.length ?? 0, 0, 'the harness asset must transpile cleanly');
const harnessFile = path.join(testDirectory, 'client-harness.mjs');
writeFileSync(harnessFile, transpiled.outputText, 'utf8');
const harness = await import(pathToFileURL(harnessFile).href);

test('asset stays within 400 lines and uses no any or raw controls', () => {
  const lines = source.trimEnd().split('\n').length;
  assert.ok(lines <= 400, `asset has ${lines} lines`);
  assert.doesNotMatch(source, /:\s*any\b|\bas\s+any\b|<any>|\bany\[\]/u);
  assert.doesNotMatch(source, /<(?:select|button|input)\b/iu);
});

test('exports the documented harness surface', () => {
  assert.equal(harness.PRIMITIVES_MODULE, '@deepseek-ai/dsh-client-ui-primitives/client');
  assert.deepEqual(harness.PRIMITIVE_NAMES, ['SegmentedTabs', 'Menu', 'Switch', 'Checkbox', 'Input', 'Button']);
  for (const name of [
    'createPrimitives', 'loadClient', 'applyClient', 'makeT', 'renderComponent', 'walk', 'findAll',
    'findByType', 'textOf', 'recordProp', 'listProp', 'callbackProp',
  ]) {
    assert.equal(typeof harness[name], 'function', `${name} must be exported`);
  }
});

test('createPrimitives builds named stubs for default or custom names', () => {
  const primitives = harness.createPrimitives();
  assert.deepEqual(Object.keys(primitives), ['SegmentedTabs', 'Menu', 'Switch', 'Checkbox', 'Input', 'Button']);
  for (const [name, stub] of Object.entries(primitives)) {
    assert.equal(typeof stub, 'function');
    assert.equal(stub.name, name);
    assert.equal(stub({}), null);
  }
  const custom = harness.createPrimitives(['Alpha', 'Beta']);
  assert.deepEqual(Object.keys(custom), ['Alpha', 'Beta']);
  assert.equal(custom.Alpha.name, 'Alpha');
  assert.equal(custom.Beta.name, 'Beta');
});

test('loadClient evaluates the default bundle with React and primitive stubs', () => {
  const client = harness.loadClient();
  assert.equal(client.registration.id, '@test/plugin');
  assert.equal(typeof client.registration.factory, 'function');
  assert.equal(typeof client.module.apply, 'function');
  assert.equal(client.module.helpers.dictionaries.en.title, 'Title {name}');
  assert.deepEqual(client.requested, ['react', harness.PRIMITIVES_MODULE]);
  assert.equal(client.primitives.Input.name, 'Input');
  const element = client.React.createElement('div', { id: 'x' }, 'a', 'b');
  assert.deepEqual(element, { type: 'div', props: { id: 'x' }, children: ['a', 'b'] });
  assert.deepEqual(client.React.createElement('div', null), { type: 'div', props: {}, children: [] });
  assert.equal(client.React.useRef('value').current, 'value');
  const callback = () => 'result';
  assert.equal(client.React.useCallback(callback), callback);
  assert.equal(client.React.useMemo(() => 'memo'), 'memo');
  assert.equal(typeof client.React.useId(), 'string');
  const limited = harness.loadClient({ primitiveNames: ['Input', 'Switch'] });
  assert.deepEqual(Object.keys(limited.primitives), ['Input', 'Switch']);
});

test('loadClient honours forced states, records setters and renders again', () => {
  const client = harness.loadClient({ states: ['forced'] });
  const applied = harness.applyClient(client.module);
  const page = applied.registrations[0].component;
  const rendered = harness.renderComponent(client, page, {});
  const section = harness.findByType(rendered, 'section');
  assert.ok(section);
  assert.equal(section.props['data-title'], 'forced');
  const input = harness.findByType(rendered, client.primitives.Input);
  assert.ok(input);
  assert.equal(input.props.value, 'forced');
  assert.equal(client.effects.length, 1);
  assert.deepEqual(client.effects[0].deps, ['forced']);
  harness.callbackProp(section, 'onClick')('next');
  assert.deepEqual(client.stateUpdates, [{ index: 0, value: 'next' }]);
  const again = harness.renderComponent(client, page, {});
  const sectionAgain = harness.findByType(again, 'section');
  assert.ok(sectionAgain);
  assert.equal(sectionAgain.props['data-title'], 'next');
  assert.deepEqual(client.stateUpdates, []);
  harness.callbackProp(sectionAgain, 'onClick')((previous) => `${previous}!`);
  assert.deepEqual(client.stateUpdates, [{ index: 0, value: 'next!' }]);
});

test('applyClient captures slot and locale registrations and effects', () => {
  const client = harness.loadClient();
  const applied = harness.applyClient(client.module);
  assert.equal(applied.registrations.length, 1);
  assert.deepEqual(applied.registrations[0].options, {
    name: 'plugins.row.config',
    key: 'test-plugin#row',
    locale: 'test-plugin',
  });
  assert.equal(typeof applied.registrations[0].component, 'function');
  assert.equal(applied.dictionaries.length, 1);
  assert.equal(applied.dictionaries[0].ns, 'test-plugin');
  assert.equal(applied.dictionaries[0].dicts.en.save, 'Save');
  assert.deepEqual(applied.slotInjectNames, ['row']);
  assert.deepEqual(applied.effects, ['test-plugin: dictionaries']);
  assert.equal(applied.ctx.locale.bind()('save'), 'save');
  const t = harness.makeT(applied.dictionaries[0].dicts.en);
  const translated = harness.applyClient(client.module, { t });
  assert.equal(translated.ctx.locale.bind()('title', { name: 'Ana' }), 'Title Ana');
});

test('applyClient captures a slot registered with id instead of key', () => {
  const client = harness.loadClient({ bundlePath: path.join(workspace, 'id-slot.js') });
  const applied = harness.applyClient(client.module);
  assert.equal(applied.registrations.length, 1);
  assert.equal(applied.registrations[0].options.name, 'sidebar.panellist');
  assert.equal(applied.registrations[0].options.id, '@test/plugin#panel');
  assert.equal(applied.registrations[0].options.key, undefined);
  assert.equal(applied.registrations[0].options.order, 20);
  assert.deepEqual(applied.slotInjectNames, ['sidebar.panellist']);
});

test('makeT falls back to the raw key and fills placeholders', () => {
  const t = harness.makeT({ title: 'Title {name}', save: 'Save' });
  assert.equal(t('title', { name: 'Ana' }), 'Title Ana');
  assert.equal(t('save'), 'Save');
  assert.equal(t('missing'), 'missing');
  assert.equal(t('title'), 'Title {name}');
});

test('walk, findAll, findByType and prop readers inspect rendered trees', () => {
  const client = harness.loadClient({ states: ['forced'] });
  const applied = harness.applyClient(client.module);
  const page = applied.registrations[0].component;
  const rendered = harness.renderComponent(client, page, {});
  const visited = [];
  harness.walk(rendered, (node) => visited.push(node.type));
  assert.deepEqual(visited, ['section', client.primitives.Input]);
  assert.equal(harness.findAll(rendered, (node) => node.type === 'section').length, 1);
  assert.equal(harness.findAll(rendered, (node) => node.props.value === 'forced').length, 1);
  const section = harness.findByType(rendered, 'section');
  assert.ok(section);
  assert.equal(harness.findByType(rendered, 'missing'), undefined);
  assert.match(harness.textOf(rendered), /"data-title":"forced"/u);
  assert.deepEqual(harness.recordProp(section, 'meta'), { tab: 'forced' });
  assert.deepEqual(harness.listProp(section, 'items'), ['one', 'two']);
  assert.equal(typeof harness.callbackProp(section, 'onClick'), 'function');
  assert.throws(() => harness.recordProp(section, 'items'), /items must be an object/u);
  assert.throws(() => harness.listProp(section, 'meta'), /meta must be an array/u);
  assert.throws(() => harness.callbackProp(section, 'meta'), /meta must be a function/u);
  assert.equal(harness.textOf(undefined), '');
});

test('loadClient rejects unexpected requires and malformed registrations', () => {
  assert.throws(
    () => harness.loadClient({ bundlePath: path.join(workspace, 'bad-require.js') }),
    /unexpected require: node:fs/u,
  );
  assert.throws(
    () => harness.loadClient({ bundlePath: path.join(workspace, 'no-registration.js') }),
    /must register itself with the module loader/u,
  );
  assert.throws(
    () => harness.loadClient({ bundlePath: path.join(workspace, 'no-apply.js') }),
    /must export an apply function/u,
  );
});
