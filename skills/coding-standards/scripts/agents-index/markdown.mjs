export const BEGIN_MARKER = '<!-- agents-index:begin -->'
export const END_MARKER = '<!-- agents-index:end -->'
export const FOLDER_INDEXES_BEGIN_MARKER = '<!-- folder-indexes:begin -->'
export const FOLDER_INDEXES_END_MARKER = '<!-- folder-indexes:end -->'
export const MISSING_DESCRIPTION = 'TODO: describe this function.'

const HEADER = ['Function', 'Lines', 'Parameters', 'Description']

export function renderIndex(files, previous = new Map()) {
  const missing = []
  const sections = []

  for (const file of files) {
    if (!file.functions || file.functions.length === 0) continue

    const rows = []
    for (const fn of file.functions) {
      const key = `${file.name}\u0000${fn.name}`
      let description = fn.description?.trim() || previous.get(key)?.trim() || ''
      if (isMissing(description)) {
        description = MISSING_DESCRIPTION
        missing.push({ file: file.name, name: fn.name })
      }
      const parameters = fn.parameters === 'none' ? 'none' : codeSpan(fn.parameters)
      rows.push(`| ${codeSpan(fn.name)} | ${fn.startLine}-${fn.endLine} | ${parameters} | ${escapeCell(description)} |`)
    }

    sections.push(
      [
        `### ${codeSpan(file.name)}`,
        '',
        '| Function | Lines | Parameters | Description |',
        '| --- | --- | --- | --- |',
        ...rows,
      ].join('\n'),
    )
  }

  if (sections.length === 0) return { block: '', missing }
  return { block: ['## Index', '', sections.join('\n\n')].join('\n'), missing }
}

/**
 * Render the managed block of a qualifying folder with no named functions.
 *
 * @param {string[]} files - source file names in the folder.
 * @returns {string} markdown block with the heading and data-only note.
 */
export function renderDataFolder(files) {
  const names = [...files].sort((left, right) => left.localeCompare(right))
  if (names.length === 0) return ''
  return `## Index\n\nNo named functions; data-only source files: ${names.map(codeSpan).join(', ')}.`
}

export function readDescriptions(content) {
  const descriptions = new Map()
  if (!content) return descriptions

  const lines = content.split(/\r?\n/)
  let file = null
  let inTable = false
  let headerSeen = false

  for (const line of lines) {
    const fileHeading = line.match(/^###\s+`([^`]+)`\s*$/)
    if (fileHeading) {
      file = fileHeading[1]
      inTable = false
      headerSeen = false
      continue
    }
    if (/^#{1,6}\s/.test(line)) {
      file = null
      inTable = false
      headerSeen = false
      continue
    }
    if (!line.trim().startsWith('|')) {
      inTable = false
      headerSeen = false
      continue
    }

    const cells = splitRow(line)
    if (!inTable) {
      if (isHeaderRow(cells)) {
        inTable = true
        headerSeen = true
      }
      continue
    }
    if (!headerSeen || isSeparatorRow(cells)) continue
    if (cells.length < 4 || !file) continue

    const name = parseFunctionCell(cells[0])
    const description = unescapeCell(cells[3])
    if (name && description) descriptions.set(`${file}\u0000${name}`, description)
  }

  return descriptions
}

export function updateAgentsContent(content, block, folderTitle) {
  const managed = block ? `${BEGIN_MARKER}\n${block}\n${END_MARKER}` : ''

  if (content === null) {
    if (!block) return null
    return `# ${folderTitle}\n\n${managed}\n`
  }

  const begin = content.indexOf(BEGIN_MARKER)
  const end = begin === -1 ? -1 : content.indexOf(END_MARKER, begin + BEGIN_MARKER.length)
  if ((begin === -1) !== (end === -1)) {
    throw new Error('AGENTS.md has only one agents-index marker')
  }

  if (begin !== -1 && end !== -1) {
    if (!block) return removeRange(content, begin, end + END_MARKER.length)
    return content.slice(0, begin) + managed + content.slice(end + END_MARKER.length)
  }

  const legacy = findIndexSection(content)
  if (legacy) {
    const before = content.slice(0, legacy.start).replace(/\s+$/, '')
    const after = content.slice(legacy.end).replace(/^\s+/, '')
    return joinSections(before, managed, after)
  }

  if (!block) return content
  const before = content.replace(/\s+$/, '')
  return before ? `${before}\n\n${managed}\n` : `${managed}\n`
}

/**
 * Render the managed block listing folder indexes below one AGENTS.md file.
 *
 * @param {{ path: string, target: string }[]} entries - link text and target per index.
 * @returns {string} block content without the folder-indexes markers.
 */
export function renderFolderIndexes(entries) {
  if (entries.length === 0) return ''
  const lines = [...entries]
    .sort((left, right) => compareText(left.path, right.path))
    .map((entry) => `- [${entry.path}](${entry.target})`)
  return ['## Folder indexes', '', ...lines].join('\n')
}

/**
 * Update or remove the folder-indexes managed block in an AGENTS.md file.
 *
 * @param {string | null} content - existing content, or null when the file is absent.
 * @param {string} block - rendered block, empty to remove the block.
 * @param {string} folderTitle - heading for a newly created file.
 * @returns {string | null} new content, or null when nothing should be written.
 */
export function updateFolderIndexesContent(content, block, folderTitle) {
  const managed = block
    ? `${FOLDER_INDEXES_BEGIN_MARKER}\n${block}\n${FOLDER_INDEXES_END_MARKER}`
    : ''

  if (content === null) {
    if (!block) return null
    return `# ${folderTitle}\n\n${managed}\n`
  }

  const begin = content.indexOf(FOLDER_INDEXES_BEGIN_MARKER)
  const end =
    begin === -1
      ? -1
      : content.indexOf(FOLDER_INDEXES_END_MARKER, begin + FOLDER_INDEXES_BEGIN_MARKER.length)
  if ((begin === -1) !== (end === -1)) {
    throw new Error('AGENTS.md has only one folder-indexes marker')
  }

  if (begin !== -1 && end !== -1) {
    if (!block) return removeRange(content, begin, end + FOLDER_INDEXES_END_MARKER.length)
    return content.slice(0, begin) + managed + content.slice(end + FOLDER_INDEXES_END_MARKER.length)
  }

  if (!block) return content
  const before = content.replace(/\s+$/, '')
  return before ? `${before}\n\n${managed}\n` : `${managed}\n`
}

/**
 * Read the folder-indexes managed block of an AGENTS.md file.
 *
 * @param {string | null} content - file content.
 * @returns {{ present: boolean, block: string | null }} block state.
 */
export function readFolderIndexesBlock(content) {
  if (!content) return { present: false, block: null }
  const begin = content.indexOf(FOLDER_INDEXES_BEGIN_MARKER)
  const end =
    begin === -1
      ? -1
      : content.indexOf(FOLDER_INDEXES_END_MARKER, begin + FOLDER_INDEXES_BEGIN_MARKER.length)
  if ((begin === -1) !== (end === -1)) {
    throw new Error('AGENTS.md has only one folder-indexes marker')
  }
  if (begin === -1) return { present: false, block: null }
  return {
    present: true,
    block: content.slice(begin + FOLDER_INDEXES_BEGIN_MARKER.length, end).trim(),
  }
}

/**
 * Collect markdown link targets outside fenced code blocks.
 *
 * @param {string} content - markdown file content.
 * @returns {string[]} raw link targets without angle brackets.
 */
export function extractMarkdownLinkTargets(content) {
  const targets = []
  let inFence = false
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const inline = /\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g
    for (const match of line.matchAll(inline)) targets.push(stripLinkBrackets(match[1]))
    const definition = /^\s*\[[^\]]+\]:\s*(<[^>]+>|\S+)/.exec(line)
    if (definition) targets.push(stripLinkBrackets(definition[1]))
  }
  return targets
}

function removeRange(content, start, end) {
  const before = content.slice(0, start).replace(/\s+$/, '')
  const after = content.slice(end).replace(/^\s+/, '')
  return joinSections(before, '', after)
}

function joinSections(...sections) {
  const parts = sections.filter((part) => part && part.length > 0)
  if (parts.length === 0) return ''
  return `${parts.join('\n\n').replace(/\n{3,}/g, '\n\n')}\n`
}

function findIndexSection(content) {
  const lines = content.split('\n')
  let offset = 0
  let inFence = false
  let start = -1

  for (const line of lines) {
    const lineStart = offset
    offset += line.length + 1
    if (/^\s*```/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (/^##\s+Index\s*$/.test(line)) {
      if (start === -1) start = lineStart
      continue
    }
    if (start !== -1 && (line === FOLDER_INDEXES_BEGIN_MARKER || /^#{1,2}\s/.test(line))) {
      return { start, end: lineStart }
    }
  }

  return start === -1 ? null : { start, end: content.length }
}

function stripLinkBrackets(target) {
  const value = target.trim()
  if (value.startsWith('<') && value.endsWith('>')) return value.slice(1, -1)
  return value
}

function compareText(left, right) {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function splitRow(line) {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|')) text = text.slice(0, -1)

  const cells = []
  let current = ''
  let backslash = false
  for (const character of text) {
    if (character === '|' && !backslash) {
      cells.push(current.trim())
      current = ''
      continue
    }
    if (character === '\\' && !backslash) {
      backslash = true
      current += character
      continue
    }
    backslash = false
    current += character
  }
  cells.push(current.trim())
  return cells
}

function isHeaderRow(cells) {
  if (cells.length < 4) return false
  return HEADER.every((label, index) => unescapeCell(cells[index]).toLowerCase() === label.toLowerCase())
}

function isSeparatorRow(cells) {
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function parseFunctionCell(cell) {
  let value = cell.trim()
  const match = value.match(/^(`+)(.*?)\1$/)
  if (match) {
    value = match[2]
    if (value.startsWith(' ') && value.endsWith(' ')) value = value.slice(1, -1)
  }
  return unescapeCell(value)
}

function isMissing(value) {
  return !value || /^TODO:/.test(value)
}

function codeSpan(value) {
  const withPipes = String(value).replace(/\|/g, '\\|')
  const longestRun = (withPipes.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0)
  const fence = '`'.repeat(longestRun + 1)
  const padding = withPipes.startsWith('`') || withPipes.endsWith('`') ? ' ' : ''
  return `${fence}${padding}${withPipes}${padding}${fence}`
}

function escapeCell(value) {
  return String(value).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')
}

function unescapeCell(value) {
  return String(value).trim().replace(/\\\|/g, '|')
}
