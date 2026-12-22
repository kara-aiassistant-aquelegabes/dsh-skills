#!/usr/bin/env node
// Rewrite JSDoc-typed signatures as TypeScript annotations, in place.
//   node jsdoc-to-ts.mjs [--dry-run|--check] [--object-type Name] <file|dir>...
// Only the mechanical subset converts: primitives, arrays, literal unions,
// optional parameters, and Object/object. Everything else is reported on
// the punch list (stderr) and its function is left untouched. Code without
// a JSDoc @param/@returns type is never modified. Files keep their names.
// Exit codes: 0 done, 1 --check pending/punch-list or parse error, 2 usage.
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SELF = path.join(SCRIPT_DIR, 'jsdoc-to-ts.mjs');

/** Whether this script is the process entry point, following symlinks. */
function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF);
  } catch {
    return false;
  }
}

const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'vendor']);
const PRIMITIVES = new Set(['string', 'number', 'boolean', 'symbol', 'bigint', 'void', 'never', 'unknown']);
const TYPE_NAME = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const USAGE = `Usage: node jsdoc-to-ts.mjs [--dry-run|--check] [--object-type <Name>] [--typescript <path>] <file|directory>...

Rewrite function, method and arrow signatures from their JSDoc
@param/@returns types. By default files are rewritten in place. Only
annotations are inserted; the rest of each file stays byte-identical
and no file is renamed.

Options:
  --dry-run    Print the punch list and would-change files, write nothing.
  --check      Like --dry-run, but exit 1 when a rewrite is pending or a
               punch-list item remains.
  --object-type <Name>
               Type used for JSDoc Object/object instead of
               Record<string, unknown>, e.g. Session or Types.Session.
  --typescript <path>
               Directory with the typescript compiler API: a project
               directory, a node_modules directory, or the typescript
               package directory.
  --help       Show this message

Without --typescript, typescript is resolved from each target, then the
current directory, then this skill checkout. Converted: primitives,
Array<T>/T[], literal unions, optional [name] and [name=default]
parameters. Unconvertible functions are reported as
"file:line: name: reason" on stderr and left untouched.
Exit codes: 0 done, 1 --check failures or parse errors, 2 usage.`;
function usageError(message) {
  console.error(`jsdoc-to-ts: ${message}\n`);
  console.error(USAGE);
  return 2;
}
function parseArgs(argv) {
  const options = { dryRun: false, check: false, help: false, objectType: null, typescript: null, paths: [] };
  let positionalOnly = false;
  const takeValue = (flag, inline, index) => {
    const value = inline ?? argv[index + 1];
    if (!value || value.startsWith('-')) throw new Error(`${flag} requires a value`);
    return { value, consumed: inline === null };
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!positionalOnly && argument === '--') positionalOnly = true;
    else if (!positionalOnly && argument === '--dry-run') options.dryRun = true;
    else if (!positionalOnly && argument === '--check') options.check = true;
    else if (!positionalOnly && (argument === '--help' || argument === '-h')) options.help = true;
    else if (!positionalOnly && (argument === '--object-type' || argument.startsWith('--object-type='))) {
      const { value, consumed } = takeValue('--object-type', argument.includes('=') ? argument.slice(14) : null, index);
      if (!TYPE_NAME.test(value)) throw new Error('--object-type requires a type name such as Session or Types.Session');
      options.objectType = value;
      if (consumed) index += 1;
    } else if (!positionalOnly && (argument === '--typescript' || argument.startsWith('--typescript='))) {
      const { value, consumed } = takeValue('--typescript', argument.includes('=') ? argument.slice(13) : null, index);
      options.typescript = value;
      if (consumed) index += 1;
    } else if (!positionalOnly && argument.startsWith('-')) throw new Error(`unknown option ${argument}`);
    else options.paths.push(argument);
  }
  if (options.help) return options;
  if (options.paths.length === 0) throw new Error('missing file or directory path');
  return options;
}
function isCompilerApi(ts) {
  return Boolean(ts) && typeof ts.createSourceFile === 'function'
    && Boolean(ts.ScriptTarget) && ts.ScriptTarget.Latest !== undefined && Boolean(ts.ScriptKind);
}
function loadTypeScript(inputs, explicit) {
  const failLoad = (message) => { const error = new Error(message); error.exitCode = 2; throw error; };
  const tryFrom = (base) => {
    try {
      const loaded = createRequire(base)('typescript');
      return isCompilerApi(loaded) ? loaded : null;
    } catch (error) {
      if (error && error.code === 'MODULE_NOT_FOUND') return null;
      throw error;
    }
  };
  if (explicit) {
    const directory = path.resolve(explicit);
    for (const candidate of [directory, path.join(directory, 'typescript')]) {
      const loaded = tryFrom(path.join(candidate, '__jsdoc_to_ts__.js'));
      if (loaded) return loaded;
    }
    failLoad(`cannot load a compatible typescript compiler API from --typescript ${explicit}; the path must be a project directory, a node_modules directory, or the typescript package directory`);
  }
  for (const base of [...inputs, process.cwd(), SCRIPT_DIR]) {
    const loaded = tryFrom(path.join(path.resolve(base), '__jsdoc_to_ts__.js'));
    if (loaded) return loaded;
  }
  failLoad('cannot find a compatible typescript compiler API; install typescript in the target project (npm install -D typescript) or pass --typescript <path>; nothing was found in the targets, the current directory, or this skill checkout');
}
function isSourceFile(name) {
  const lower = name.toLowerCase();
  if (/\.d\.(?:[cm]?ts)$/.test(lower) || /\.min\.(?:js|mjs|cjs)$/.test(lower)) return false;
  return SOURCE_EXTENSIONS.has(path.extname(lower));
}
function collectFiles(inputs) {
  const files = new Map();
  const walk = (directory) => {
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) { if (!IGNORED_DIRS.has(entry.name)) walk(full); }
      else if (entry.isFile() && isSourceFile(entry.name)) files.set(full, true);
    }
  };
  for (const input of inputs) {
    const resolved = path.resolve(input);
    let stats;
    try { stats = statSync(resolved); } catch { throw new Error(`not found: ${input}`); }
    if (stats.isDirectory()) walk(resolved);
    else if (stats.isFile() && isSourceFile(resolved)) files.set(resolved, true);
    else throw new Error(`not a supported source file: ${input}`);
  }
  return [...files.keys()];
}
/** Split on a delimiter outside brackets, generics and quotes. */
function splitTopLevel(text, delimiter) {
  const parts = [];
  let depth = 0; let angle = 0; let quote = null; let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) { if (char === '\\') index += 1; else if (char === quote) quote = null; continue; }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if ('([{'.includes(char)) depth += 1;
    else if (')]}'.includes(char)) depth -= 1;
    else if (char === '<') angle += 1;
    else if (char === '>') angle -= 1;
    else if (char === delimiter && depth === 0 && angle === 0) { parts.push(text.slice(start, index)); start = index + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}
const fail = (reason) => ({ ok: false, reason });
const succeed = (type) => ({ ok: true, type });
const hasTopLevel = (text, delimiter) => splitTopLevel(text, delimiter).length > 1;
const wrapIfCompound = (type) => (hasTopLevel(type, '|') || hasTopLevel(type, '&') ? `(${type})` : type);
function parenCovers(text) {
  let depth = 0; let quote = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) { if (char === '\\') index += 1; else if (char === quote) quote = null; continue; }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '(') depth += 1;
    else if (char === ')') { depth -= 1; if (depth === 0) return index === text.length - 1; }
  }
  return false;
}
function convertType(raw, options) {
  const text = raw.trim().replace(/\s+/g, ' ');
  if (text === '') return fail('empty JSDoc type');
  if (/\bfunction\b/i.test(text) || text.includes('=>')) return fail(`function-typed type "${text}"`);
  if (text.startsWith('?') && text.length > 1) {
    const inner = convertType(text.slice(1), options);
    return inner.ok ? succeed(`${inner.type} | null`) : inner;
  }
  if (text.endsWith('?') && text.length > 1) {
    const inner = convertType(text.slice(0, -1), options);
    return inner.ok ? succeed(`${inner.type} | null`) : inner;
  }
  const union = splitTopLevel(text, '|');
  if (union.length > 1) {
    const converted = [];
    for (const member of union) {
      const result = convertType(member, options);
      if (!result.ok) return result;
      if (!converted.includes(result.type)) converted.push(result.type);
    }
    return succeed(converted.join(' | '));
  }
  if (text.startsWith('(') && text.endsWith(')') && parenCovers(text)) return convertType(text.slice(1, -1), options);
  const intersection = splitTopLevel(text, '&');
  if (intersection.length > 1) {
    const converted = [];
    for (const member of intersection) {
      const result = convertType(member, options);
      if (!result.ok) return result;
      converted.push(result.type);
    }
    return succeed(converted.join(' & '));
  }
  let suffixes = 0; let base = text;
  while (base.endsWith('[]')) { suffixes += 1; base = base.slice(0, -2).trim(); }
  if (suffixes > 0) {
    const inner = convertType(base, options);
    return inner.ok ? succeed(wrapIfCompound(inner.type) + '[]'.repeat(suffixes)) : inner;
  }
  const arrayMatch = text.match(/^Array\s*(?:\.\s*)?<([\s\S]+)>$/);
  if (arrayMatch) {
    const inner = convertType(arrayMatch[1], options);
    return inner.ok ? succeed(`${wrapIfCompound(inner.type)}[]`) : inner;
  }
  const genericMatch = text.match(/^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*<([\s\S]+)>$/);
  if (genericMatch) {
    const [, name, argsText] = genericMatch;
    if (name === 'Object' || name === 'object') return fail(`complex object type "${text}"`);
    const args = [];
    for (const arg of splitTopLevel(argsText, ',')) {
      const converted = convertType(arg, options);
      if (!converted.ok) return converted;
      args.push(converted.type);
    }
    return succeed(`${name}<${args.join(', ')}>`);
  }
  if (text.startsWith('{')) return fail(`complex object shape "${text}"`);
  if (text.startsWith('[')) return fail(`tuple type "${text}"`);
  if (/^'[^']*'$/.test(text) || /^"[^"]*"$/.test(text)) return succeed(text);
  if (/^-?\d+(?:\.\d+)?$/.test(text) || text === 'true' || text === 'false') return succeed(text);
  if (text === 'Object' || text === 'object') return succeed(options.objectType ?? 'Record<string, unknown>');
  if (text === '*' || text === 'any' || text === 'Any' || text === '?') return fail(`untyped type "${text}"`);
  if (text === 'String') return succeed('string');
  if (text === 'Number') return succeed('number');
  if (text === 'Boolean') return succeed('boolean');
  if (text === 'int' || text === 'Integer') return succeed('number');
  if (text === 'null' || text === 'undefined' || PRIMITIVES.has(text)) return succeed(text);
  if (text === 'Function') return fail(`function-typed type "${text}"`);
  if (TYPE_NAME.test(text)) return succeed(text);
  return fail(`unsupported type "${text}"`);
}
/** Read a leading balanced {...} type; returns the type and the rest. */
function readBracedType(rest) {
  if (!rest.startsWith('{')) return { type: null, rest };
  let depth = 0; let quote = null;
  for (let index = 0; index < rest.length; index += 1) {
    const char = rest[index];
    if (quote) { if (char === '\\') index += 1; else if (char === quote) quote = null; continue; }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return { type: rest.slice(1, index).trim() || null, rest: rest.slice(index + 1).trim() };
    }
  }
  return { type: rest.slice(1).trim() || null, rest: '' };
}
function parseJSDoc(block) {
  const lines = block.replace(/^\/\*+/, '').replace(/\*+\/$/, '').split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*\s?/, '').trim());
  const params = [];
  let returns = null;
  for (const line of lines) {
    const paramMatch = line.match(/^@(?:param|arg|argument)\s+(.*)$/);
    const returnMatch = line.match(/^@returns?\b\s*(.*)$/);
    if (paramMatch) {
      const { type, rest } = readBracedType(paramMatch[1].trim());
      const rawName = (type ? rest : paramMatch[1].trim()).split(/\s+/)[0] ?? '';
      const bare = rawName.replace(/^\.\.\./, '').replace(/^\[|\]$/g, '').split('=')[0];
      params.push({ type, name: bare, optional: rawName.startsWith('[') });
    } else if (returnMatch) {
      returns = { type: readBracedType(returnMatch[1].trim()).type };
    }
  }
  return { params, returns };
}
function leadingJSDoc(ts, sourceFile, text, anchor) {
  const ranges = ts.getLeadingCommentRanges(text, anchor.getFullStart()) ?? [];
  let boundary = anchor.getStart(sourceFile);
  for (let index = ranges.length - 1; index >= 0; index -= 1) {
    const range = ranges[index];
    if (range.end > boundary) continue;
    if ((text.slice(range.end, boundary).match(/\n/g) ?? []).length > 1) break;
    const raw = text.slice(range.pos, range.end);
    boundary = range.pos;
    if (raw.startsWith('/*') && /@(?:param|arg|argument|returns?)\b/.test(raw)) return parseJSDoc(raw);
  }
  return null;
}
function memberName(nameNode, sourceFile) {
  if (!nameNode) return '<anonymous>';
  return nameNode.text !== undefined ? nameNode.text : nameNode.getText(sourceFile);
}
function convertFile(filePath, ts, options) {
  const text = readFileSync(filePath, 'utf8');
  const extension = path.extname(filePath).toLowerCase();
  const kind = extension === '.tsx' ? ts.ScriptKind.TSX
    : extension === '.jsx' ? ts.ScriptKind.JSX
      : ['.js', '.mjs', '.cjs'].includes(extension) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
  const diagnostics = sourceFile.parseDiagnostics ?? [];
  if (diagnostics.length > 0) {
    const first = diagnostics[0];
    const position = sourceFile.getLineAndCharacterOfPosition(first.start ?? 0);
    throw new Error(`parse error at line ${position.line + 1}, column ${position.character + 1}: ${ts.flattenDiagnosticMessageText(first.messageText, ' ')}`);
  }
  const edits = [];
  const punch = [];
  function processFunction(fnNode, anchor, name) {
    const doc = leadingJSDoc(ts, sourceFile, text, anchor);
    if (!doc || (doc.params.length === 0 && doc.returns === null)) return;
    const line = sourceFile.getLineAndCharacterOfPosition(anchor.getStart(sourceFile)).line + 1;
    const reasons = [];
    const localEdits = [];
    const codeNames = new Set(fnNode.parameters.filter((p) => ts.isIdentifier(p.name)).map((p) => p.name.text));
    const byName = new Map();
    for (const entry of doc.params) {
      byName.set(entry.name, entry);
      if (!codeNames.has(entry.name)) reasons.push(`JSDoc parameter "${entry.name}" has no matching signature parameter`);
    }
    for (const parameter of fnNode.parameters) {
      if (parameter.type || parameter.questionToken) continue;
      if (!ts.isIdentifier(parameter.name)) { reasons.push('destructured parameter cannot be converted automatically'); continue; }
      const paramName = parameter.name.text;
      const entry = byName.get(paramName);
      if (!entry?.type) { reasons.push(`missing JSDoc type for parameter "${paramName}"`); continue; }
      const converted = convertType(entry.type, options);
      if (!converted.ok) { reasons.push(`parameter "${paramName}": ${converted.reason}`); continue; }
      const optional = entry.optional && !parameter.initializer && !parameter.dotDotDotToken;
      localEdits.push({ pos: parameter.name.getEnd(), insert: optional ? `?: ${converted.type}` : `: ${converted.type}` });
    }
    if (doc.returns && !fnNode.type) {
      if (ts.isConstructorDeclaration(fnNode)) reasons.push('@returns on a constructor cannot be converted');
      else if (!doc.returns.type) reasons.push('missing JSDoc type for @returns');
      else {
        const converted = convertType(doc.returns.type, options);
        if (!converted.ok) reasons.push(`@returns: ${converted.reason}`);
        else {
          let index = fnNode.parameters.end;
          while (index < text.length && /\s/.test(text[index])) index += 1;
          if (text[index] === ')') localEdits.push({ pos: index + 1, insert: `: ${converted.type}` });
          else reasons.push('parameter list is not parenthesized');
        }
      }
    }
    if (reasons.length > 0) {
      for (const reason of reasons) punch.push(`${filePath}:${line}: ${name}: ${reason}`);
      return;
    }
    edits.push(...localEdits);
  }
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.body) processFunction(node, node, memberName(node.name, sourceFile));
    else if (ts.isMethodDeclaration(node) && node.body) processFunction(node, node, memberName(node.name, sourceFile));
    else if (ts.isConstructorDeclaration(node) && node.body) processFunction(node, node, 'constructor');
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
      && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
      const statement = node.parent && ts.isVariableStatement(node.parent.parent) ? node.parent.parent : node;
      processFunction(node.initializer, statement, node.name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  let output = text;
  for (const edit of [...edits].sort((a, b) => b.pos - a.pos)) {
    output = output.slice(0, edit.pos) + edit.insert + output.slice(edit.pos);
  }
  return { original: text, output, punch };
}
function display(filePath) { return path.relative(process.cwd(), filePath) || filePath; }
function main(argv) {
  let options;
  try { options = parseArgs(argv); } catch (error) { return usageError(error.message); }
  if (options.help) { console.log(USAGE); return 0; }
  let files;
  try { files = collectFiles(options.paths); } catch (error) { return usageError(error.message); }
  if (files.length === 0) return 0;
  let ts;
  try { ts = loadTypeScript(options.paths, options.typescript); }
  catch (error) { console.error(`jsdoc-to-ts: ${error.message}`); return error.exitCode ?? 2; }
  let failed = false; let wouldChange = false; let punchCount = 0;
  const preview = options.dryRun || options.check;
  for (const file of files) {
    let result;
    try { result = convertFile(file, ts, options); }
    catch (error) { console.error(`jsdoc-to-ts: ${display(file)}: ${error.message}`); failed = true; continue; }
    const shown = display(file);
    for (const item of result.punch) { console.error(item.replace(file, shown)); punchCount += 1; }
    if (result.output !== result.original) {
      if (preview) { console.log(`would change: ${shown}`); wouldChange = true; }
      else { writeFileSync(file, result.output, 'utf8'); console.log(`converted: ${shown}`); }
    }
  }
  if (failed) return 1;
  if (options.check && (wouldChange || punchCount > 0)) return 1;
  return 0;
}
if (isMain()) {
  process.exitCode = main(process.argv.slice(2));
}
