'use strict';

function newlineCount(value) {
  return (value.match(/\n/g) || []).length;
}

function paragraphImages(token) {
  const images = [];
  function visit(tokens) {
    for (const item of tokens || []) {
      if (item.type === 'image') images.push({ href: item.href, alt: item.text || '', title: item.title || '' });
      else if (item.tokens) visit(item.tokens);
    }
  }
  if (token.type === 'paragraph') visit(token.tokens);
  return images;
}

function collectInlineBlocks(text, tokens) {
  const blocks = [];
  let searchOffset = 0;
  let searchLine = 0;

  for (const token of tokens) {
    if (!token || typeof token.raw !== 'string' || token.raw.length === 0) continue;
    let foundAt = text.indexOf(token.raw, searchOffset);
    if (foundAt < 0) foundAt = searchOffset;
    searchLine += newlineCount(text.slice(searchOffset, foundAt));
    const start = searchLine;
    const visibleRaw = token.raw.replace(/\n+$/g, '');
    const end = start + newlineCount(visibleRaw);
    searchOffset = foundAt + token.raw.length;
    searchLine += newlineCount(token.raw);

    if (token.type === 'space' || visibleRaw.trim().length === 0) continue;
    const isMermaid = token.type === 'code' && /^mermaid(?:\s|$)/i.test(token.lang || '');
    const images = paragraphImages(token);
    const kind = images.length ? 'image' : isMermaid ? 'mermaid'
      : token.type === 'blockKatex' ? 'math'
        : token.type === 'blockquote' ? 'quote'
          : token.type;
    blocks.push({
      kind,
      start,
      end,
      source: isMermaid ? token.text : visibleRaw,
      token,
      images,
    });
  }
  return blocks;
}

function modeCategory(mode = '') {
  const rawMode = String(mode || '');
  const lowerMode = rawMode.toLowerCase();
  if (rawMode.startsWith('R') || lowerMode.startsWith('replace')) return 'replace';
  if (rawMode.startsWith('i') || lowerMode.startsWith('insert')) return 'insert';
  if (rawMode === 's' || rawMode === 'S' || rawMode === '\u0013'
    || lowerMode.startsWith('select')) return 'select';
  if (rawMode === 'V' || rawMode === '\u0016'
    || rawMode.startsWith('v') || lowerMode.startsWith('visual')) return 'visual';
  if (rawMode.startsWith('c') || lowerMode.startsWith('cmdline')
    || lowerMode.startsWith('command')) return 'command';
  if (rawMode.startsWith('t') || lowerMode.startsWith('terminal')) return 'terminal';
  return 'normal';
}

function isSourceEditingMode(mode = '') {
  const category = modeCategory(mode);
  return category === 'insert' || category === 'replace' || category === 'select';
}

function shouldRenderInlineBlock(block, cursorLine) {
  const cursorInside = Number.isInteger(cursorLine)
    && cursorLine >= block.start
    && cursorLine <= block.end;
  return !cursorInside;
}

function effectiveBottomLine(topLine, reportedBottomLine, rows) {
  const safeTopLine = Number.isInteger(topLine) ? topLine : 0;
  const gridBottomLine = safeTopLine + Math.max(1, (Number.isInteger(rows) ? rows : 1) - 2);
  return Number.isInteger(reportedBottomLine) && reportedBottomLine > safeTopLine
    ? reportedBottomLine : gridBottomLine;
}

module.exports = {
  collectInlineBlocks,
  effectiveBottomLine,
  isSourceEditingMode,
  modeCategory,
  shouldRenderInlineBlock,
};
