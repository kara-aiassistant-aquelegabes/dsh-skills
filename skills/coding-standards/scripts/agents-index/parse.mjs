import path from 'node:path'

const DIRECTIVE = /^(?:eslint[- ].*|@ts-(?:ignore|expect-error|nocheck)\b.*|c8\s.*|istanbul\s.*|v8\s.*|prettier-ignore\b.*|(?:TODO|FIXME)\b.*)$/i

export function scriptKindFor(fileName, ts) {
  const extension = path.extname(fileName).toLowerCase()
  if (extension === '.tsx') return ts.ScriptKind.TSX
  if (extension === '.jsx') return ts.ScriptKind.JSX
  if (extension === '.js' || extension === '.mjs' || extension === '.cjs') {
    return ts.ScriptKind.JS
  }
  return ts.ScriptKind.TS
}

export function parseSource(fileName, text, ts) {
  const sourceFile = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(fileName, ts),
  )
  const diagnostics = sourceFile.parseDiagnostics ?? []
  if (diagnostics.length > 0) {
    const first = diagnostics[0]
    const position = sourceFile.getLineAndCharacterOfPosition(first.start ?? 0)
    const message = ts.flattenDiagnosticMessageText(first.messageText, ' ')
    throw new Error(`parse error at line ${position.line + 1}, column ${position.character + 1}: ${message}`)
  }

  const functions = []
  const context = { ts, sourceFile, text, functions }
  visit(sourceFile, [], context)
  functions.sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine || a.name.localeCompare(b.name))
  return functions
}

function visit(node, scope, context) {
  const { ts } = context

  if (ts.isFunctionDeclaration(node)) {
    const name = node.name ? node.name.text : null
    if (name && node.body) {
      addFunction(context, {
        name: qualify(scope, name),
        paramsNode: node,
        startNode: node,
        endNode: node.body,
        commentNode: node,
      })
      visit(node.body, [...scope, name], context)
    } else if (node.body) {
      visit(node.body, scope, context)
    }
    return
  }

  if (ts.isVariableDeclaration(node)) {
    const initializer = node.initializer
    const variableName = ts.isIdentifier(node.name) ? node.name.text : null

    if (initializer && variableName && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
      const statement = ts.isVariableStatement(node.parent?.parent) ? node.parent.parent : node
      addFunction(context, {
        name: qualify(scope, variableName),
        paramsNode: initializer,
        startNode: statement,
        endNode: initializer,
        commentNode: statement,
      })
      visit(initializer.body, [...scope, variableName], context)
      return
    }

    if (initializer && variableName && ts.isClassExpression(initializer)) {
      visitClass(initializer, scope, [...scope, variableName], context)
      return
    }

    if (initializer) visit(initializer, scope, context)
    return
  }

  if (ts.isFunctionExpression(node) || ts.isArrowFunction(node)) {
    if (ts.isFunctionExpression(node) && node.name) {
      const name = node.name.text
      addFunction(context, {
        name: qualify(scope, name),
        paramsNode: node,
        startNode: node,
        endNode: node,
        commentNode: functionExpressionAnchor(node, context),
      })
      visit(node.body, [...scope, name], context)
    } else {
      visit(node.body, scope, context)
    }
    return
  }

  if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
    const name = node.name ? node.name.text : null
    if (name) visitClass(node, scope, [...scope, name], context)
    else visitClass(node, scope, null, context)
    return
  }

  ts.forEachChild(node, (child) => visit(child, scope, context))
}

function functionExpressionAnchor(node, context) {
  const { ts } = context
  let expression = node
  while (expression.parent && ts.isParenthesizedExpression(expression.parent)) {
    expression = expression.parent
  }
  const parent = expression.parent
  if (parent && ts.isPropertyAssignment(parent) && parent.initializer === expression) {
    return parent
  }
  if (parent && ts.isReturnStatement(parent) && parent.expression === expression) {
    return parent
  }
  return node
}

function visitClass(node, scope, classScope, context) {
  const { ts } = context
  for (const member of node.members) {
    const methodLike =
      ts.isMethodDeclaration(member) ||
      ts.isConstructorDeclaration(member) ||
      ts.isGetAccessorDeclaration(member) ||
      ts.isSetAccessorDeclaration(member)

    if (methodLike && member.body) {
      const label = memberLabel(member, context)
      const nextScope = classScope && label ? [...classScope, label] : scope
      if (classScope && label) {
        addFunction(context, {
          name: qualify(classScope, label),
          paramsNode: member,
          startNode: member,
          endNode: member.body,
          commentNode: member,
        })
        visit(member.body, nextScope, context)
      } else {
        visit(member.body, scope, context)
      }
    } else {
      ts.forEachChild(member, (child) => visit(child, classScope ?? scope, context))
    }
  }
}

function memberLabel(member, context) {
  const { ts } = context
  if (ts.isConstructorDeclaration(member)) return 'constructor'
  const name = member.name ? memberName(member.name, context) : null
  if (!name) return null
  if (ts.isGetAccessorDeclaration(member)) return `get ${name}`
  if (ts.isSetAccessorDeclaration(member)) return `set ${name}`
  return name
}

function memberName(name, context) {
  const { ts, sourceFile } = context
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return name.getText(sourceFile)
}

function addFunction(context, entry) {
  const { sourceFile, functions } = context
  const startLine = sourceFile.getLineAndCharacterOfPosition(entry.startNode.getStart(sourceFile)).line + 1
  const endLine = sourceFile.getLineAndCharacterOfPosition(entry.endNode.getEnd()).line + 1
  const parameters =
    entry.paramsNode.parameters
      .map((parameter) => parameter.getText(sourceFile).replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(', ') || 'none'
  const { description, harvest } = commentInfo(context, entry.commentNode)
  functions.push({ name: entry.name, startLine, endLine, parameters, description, harvest })
}

function commentInfo(context, node) {
  const { ts, sourceFile, text } = context
  const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []
  if (ranges.length === 0) return { description: null, harvest: null }

  const declarationStart = node.getStart(sourceFile)
  const declarationLine = sourceFile.getLineAndCharacterOfPosition(declarationStart).line + 1
  const attached = []
  let anchor = declarationStart
  for (let index = ranges.length - 1; index >= 0; index -= 1) {
    const range = ranges[index]
    if (range.end > anchor) continue
    const gap = text.slice(range.end, anchor)
    if ((gap.match(/\n/g) ?? []).length > 1) break
    attached.unshift(range)
    anchor = range.pos
  }

  const cleaned = cleanedComments(context, attached)
  const description = cleaned.length === 0 ? null : firstSentence(summaryFromComments(cleaned))
  if (description) return { description, harvest: null }

  if (attached.length > 0) {
    const summary = firstSentence(returnsFromComments(cleaned))
    if (!summary) return { description: null, harvest: null }
    const insertLine = sourceFile.getLineAndCharacterOfPosition(attached[0].pos).line + 1
    return { description: null, harvest: { summary, insertLine } }
  }

  const detached = detachedGroup(context, ranges, declarationStart)
  const detachedCleaned = cleanedComments(context, detached)
  if (detachedCleaned.length === 0) return { description: null, harvest: null }
  const summary =
    firstSentence(summaryFromComments(detachedCleaned)) || firstSentence(returnsFromComments(detachedCleaned))
  if (!summary) return { description: null, harvest: null }
  return { description: null, harvest: { summary, insertLine: declarationLine } }
}

function cleanedComments(context, ranges) {
  const { text } = context
  const cleaned = []
  for (const range of ranges) {
    const raw = text.slice(range.pos, range.end)
    const body = cleanComment(raw)
    if (!body || DIRECTIVE.test(body.split(/\r?\n/)[0].trim())) continue
    cleaned.push(body)
  }
  return cleaned
}

function detachedGroup(context, ranges, declarationStart) {
  const { text } = context
  const group = []
  let anchor = declarationStart
  for (let index = ranges.length - 1; index >= 0; index -= 1) {
    const range = ranges[index]
    if (range.end > anchor) continue
    const gapLines = (text.slice(range.end, anchor).match(/\n/g) ?? []).length
    if (group.length > 0 && gapLines > 1) break
    group.unshift(range)
    anchor = range.pos
  }
  return group
}

function returnsFromComments(parts) {
  const lines = parts
    .join('\n')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const tagIndex = lines.findIndex((line) => /^@returns?\b/i.test(line))
  if (tagIndex === -1) return ''
  const first = lines[tagIndex]
    .replace(/^@returns?\s*/i, '')
    .replace(/^\{[^}]*\}\s*/, '')
    .trim()
  const rest = []
  if (first) rest.push(first)
  for (let index = tagIndex + 1; index < lines.length; index += 1) {
    if (lines[index].startsWith('@')) break
    rest.push(lines[index])
  }
  return rest.join(' ')
}

function cleanComment(raw) {
  if (raw.startsWith('//')) return raw.slice(2).trim()
  return raw
    .replace(/^\/\*+/, '')
    .replace(/\*+\/$/, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*\s?/, '').trim())
    .join('\n')
    .trim()
}

function summaryFromComments(parts) {
  const lines = parts
    .join('\n')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return ''

  const tagIndex = lines.findIndex((line) => /^@(?:summary|description)\b/i.test(line))
  if (tagIndex !== -1) {
    const first = lines[tagIndex].replace(/^@(?:summary|description)\s*/i, '').trim()
    const rest = []
    if (first) rest.push(first)
    for (let index = tagIndex + 1; index < lines.length; index += 1) {
      if (lines[index].startsWith('@')) break
      rest.push(lines[index])
    }
    if (rest.length > 0) return rest.join(' ')
  }

  const summary = []
  for (const line of lines) {
    if (line.startsWith('@')) break
    summary.push(line)
  }
  return summary.join(' ')
}

function firstSentence(value) {
  const normalized = value.replace(/\s+/g, ' ').trim()
  if (!normalized) return null
  const match = normalized.match(/^(.+?[.!?])(?:\s|$)/)
  let sentence = match ? match[1] : normalized
  if (!/[.!?]$/.test(sentence)) sentence += '.'
  return sentence
}

function qualify(scope, name) {
  return [...scope, name].join('.')
}
