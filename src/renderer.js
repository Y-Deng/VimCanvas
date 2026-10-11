import DOMPurify from 'dompurify';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { marked } from 'marked';
import markedKatex from 'marked-katex-extension';
import mermaid from 'mermaid';
import { version } from '../package.json';
import {
  collectInlineBlocks,
  effectiveBottomLine,
  modeCategory,
  shouldRenderInlineBlock,
} from './inline-blocks.cjs';

marked.use({ gfm: true, breaks: false });
marked.use(markedKatex({ throwOnError: false, nonStandard: true }));
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  theme: 'dark',
  fontFamily: 'Segoe UI, sans-serif',
  flowchart: { htmlLabels: false, useMaxWidth: true },
  themeVariables: {
    background: '#11111b',
    primaryColor: '#24273a',
    primaryTextColor: '#cad3f5',
    primaryBorderColor: '#8aadf4',
    lineColor: '#8bd5ca',
    secondaryColor: '#363a4f',
    tertiaryColor: '#1e2030',
  },
});

const canvas = document.querySelector('#nvim-canvas');
const canvasShell = document.querySelector('#canvas-shell');
const imeInput = document.querySelector('#ime-input');
const statusElement = document.querySelector('#connection-status');
const modeElement = document.querySelector('#mode-status');
const sourceStatusElement = document.querySelector('#source-status');
document.querySelector('.prototype-badge').textContent = `DEMO ${version}`;
document.title = `LazyWeb ${version}`;
const cursorStatusElement = document.querySelector('#cursor-status');
const gridElement = document.querySelector('#grid-status');
const fileElement = document.querySelector('#file-path');
const inlinePreview = document.querySelector('#inline-preview');
const cursorOverlay = document.querySelector('#cursor-overlay');
const previewToggle = document.querySelector('#preview-toggle');
const launchError = document.querySelector('#launch-error');
const context = canvas.getContext('2d', { alpha: false });

const state = {
  columns: 90,
  rows: 30,
  grid: [],
  highlights: new Map(),
  foreground: 0xcdd6f4,
  background: 0x11111b,
  special: 0xf5e0dc,
  cursor: { grid: 1, row: 0, column: 0 },
  viewport: { grid: 1, windowId: null, topLine: 0, bottomLine: null },
  sourceCursorLine: 0,
  uiRevision: 0,
  buffer: null,
  inlineEnabled: true,
  mode: '--',
  uiModeReceived: false,
  cellWidth: 9,
  cellHeight: 19,
  fontSize: 14,
  dpr: window.devicePixelRatio || 1,
  composing: false,
  previewRevision: 0,
  inlineSignature: '',
};

const mermaidSvgCache = new Map();

function integerToCss(value, fallback) {
  if (!Number.isInteger(value) || value < 0) return fallback;
  return `#${value.toString(16).padStart(6, '0').slice(-6)}`;
}

function cursorColorForMode() {
  const category = modeCategory(state.mode);
  if (category === 'insert' || category === 'replace') return '#8bd5ca';
  if (category === 'visual' || category === 'select') return '#c6a0f6';
  if (category === 'command') return '#f5bde6';
  return '#eed49f';
}

function cursorModeName() {
  const category = modeCategory(state.mode);
  return category === 'replace' ? 'insert' : category;
}

function updateModePresentation() {
  const labels = {
    normal: 'NORMAL',
    insert: 'INSERT',
    replace: 'REPLACE',
    visual: 'VISUAL',
    select: 'SELECT',
    command: 'COMMAND',
    terminal: 'TERMINAL',
  };
  modeElement.textContent = labels[modeCategory(state.mode)] || 'NORMAL';
  const acceptsText = acceptsBrowserText();
  imeInput.readOnly = !acceptsText;
  if (!acceptsText) {
    state.composing = false;
    imeInput.value = '';
  }
  if (canvasShell.contains(document.activeElement)) focusInput();
  positionCursorOverlay();
}

function positionCursorOverlay(row = state.cursor.row, column = state.cursor.column, columns = 1) {
  const screenRow = Math.floor(Number(row));
  const screenColumn = Math.floor(Number(column));
  if (!Number.isFinite(screenRow) || !Number.isFinite(screenColumn)
    || screenRow < 0 || screenColumn < 0
    || screenRow >= state.rows || screenColumn >= state.columns) {
    cursorOverlay.hidden = true;
    return;
  }

  const modeName = cursorModeName();
  const cellColumns = Math.max(1, Math.min(2, Math.floor(Number(columns)) || 1));
  cursorOverlay.hidden = false;
  cursorOverlay.dataset.mode = modeName;
  cursorOverlay.style.setProperty('--cursor-color', cursorColorForMode());
  cursorOverlay.style.transform = `translate3d(${screenColumn * state.cellWidth}px, ${screenRow * state.cellHeight}px, 0)`;
  cursorOverlay.style.width = modeName === 'insert' ? '4px' : `${state.cellWidth * cellColumns}px`;
  cursorOverlay.style.height = `${state.cellHeight}px`;

  imeInput.style.left = `${Math.max(0, screenColumn * state.cellWidth)}px`;
  imeInput.style.top = `${Math.max(0, screenRow * state.cellHeight)}px`;
}

function blankCell() {
  return { text: ' ', highlight: 0 };
}

function makeGrid(rows = state.rows, columns = state.columns) {
  return Array.from({ length: rows }, () => Array.from({ length: columns }, blankCell));
}

function ensureGrid() {
  if (state.grid.length !== state.rows || state.grid[0]?.length !== state.columns) {
    state.grid = makeGrid();
  }
}

function resizeGrid(columns, rows) {
  const oldGrid = state.grid;
  state.columns = Math.max(1, columns);
  state.rows = Math.max(1, rows);
  state.grid = makeGrid();
  for (let row = 0; row < Math.min(rows, oldGrid.length); row += 1) {
    for (let column = 0; column < Math.min(columns, oldGrid[row]?.length || 0); column += 1) {
      state.grid[row][column] = oldGrid[row][column];
    }
  }
  gridElement.textContent = `${state.columns} × ${state.rows}`;
}

function clearGrid() {
  state.grid = makeGrid();
}

function setGridLine(row, columnStart, cells) {
  ensureGrid();
  if (!state.grid[row]) return;
  let column = columnStart;
  let currentHighlight = 0;
  for (const cell of cells) {
    const [text, highlight, repeatValue] = cell;
    if (highlight !== undefined) currentHighlight = highlight;
    const repeat = repeatValue || 1;
    for (let index = 0; index < repeat && column < state.columns; index += 1) {
      if (column >= 0) state.grid[row][column] = { text, highlight: currentHighlight };
      column += 1;
    }
  }
}

function scrollGrid(top, bottom, left, right, rowDelta, columnDelta) {
  ensureGrid();
  const snapshot = state.grid.map((row) => row.map((cell) => ({ ...cell })));
  for (let row = top; row < bottom; row += 1) {
    for (let column = left; column < right; column += 1) {
      const sourceRow = row + rowDelta;
      const sourceColumn = column + columnDelta;
      state.grid[row][column] = sourceRow >= top && sourceRow < bottom
        && sourceColumn >= left && sourceColumn < right
        ? snapshot[sourceRow][sourceColumn]
        : blankCell();
    }
  }
}

function fontFor(attributes) {
  const italic = attributes?.italic ? 'italic ' : '';
  const bold = attributes?.bold ? '700 ' : '400 ';
  return `${italic}${bold}${state.fontSize}px "Cascadia Mono", "JetBrains Mono", Consolas, "LazyWeb Symbols", "Microsoft YaHei UI", "Noto Sans Mono CJK SC", monospace`;
}

function drawGrid() {
  ensureGrid();
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const requiredWidth = Math.max(1, Math.floor(width * state.dpr));
  const requiredHeight = Math.max(1, Math.floor(height * state.dpr));
  if (canvas.width !== requiredWidth || canvas.height !== requiredHeight) {
    canvas.width = requiredWidth;
    canvas.height = requiredHeight;
  }

  context.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  context.textBaseline = 'top';
  context.fillStyle = integerToCss(state.background, '#11111b');
  context.fillRect(0, 0, width, height);

  // Pass 1: paint every cell background first. A CJK glyph occupies two
  // Neovim cells; painting the continuation cell after its glyph would erase
  // the right half of the character.
  for (let row = 0; row < state.rows; row += 1) {
    for (let column = 0; column < state.columns; column += 1) {
      const cell = state.grid[row]?.[column] || blankCell();
      const attributes = state.highlights.get(cell.highlight) || {};
      const reversed = Boolean(attributes.reverse);
      const background = integerToCss(
        reversed ? attributes.foreground : attributes.background,
        integerToCss(reversed ? state.foreground : state.background, '#11111b'),
      );
      const x = column * state.cellWidth;
      const y = row * state.cellHeight;
      context.fillStyle = background;
      context.fillRect(x, y, state.cellWidth + 0.5, state.cellHeight);
    }
  }

  // Keep a subtle but persistent current-row marker underneath the glyphs.
  const cursorColor = cursorColorForMode();
  context.save();
  context.globalAlpha = 0.1;
  context.fillStyle = cursorColor;
  context.fillRect(0, state.cursor.row * state.cellHeight, width, state.cellHeight);
  context.restore();

  // Pass 2: paint glyphs and decorations only after backgrounds are complete.
  for (let row = 0; row < state.rows; row += 1) {
    for (let column = 0; column < state.columns; column += 1) {
      const cell = state.grid[row]?.[column] || blankCell();
      const attributes = state.highlights.get(cell.highlight) || {};
      const reversed = Boolean(attributes.reverse);
      const foreground = integerToCss(
        reversed ? attributes.background : attributes.foreground,
        integerToCss(reversed ? state.background : state.foreground, '#cdd6f4'),
      );
      const x = column * state.cellWidth;
      const y = row * state.cellHeight;
      if (cell.text) {
        context.font = fontFor(attributes);
        context.fillStyle = foreground;
        context.fillText(cell.text, x, y + 1);
      }
      if (attributes.underline || attributes.undercurl || attributes.strikethrough) {
        context.fillStyle = integerToCss(attributes.special, foreground);
        const lineY = attributes.strikethrough ? y + state.cellHeight / 2 : y + state.cellHeight - 2;
        context.fillRect(x, lineY, state.cellWidth, 1);
      }
    }
  }

  const cursorCell = state.grid[state.cursor.row]?.[state.cursor.column];
  const continuationCell = state.grid[state.cursor.row]?.[state.cursor.column + 1];
  const cursorColumns = cursorCell?.text && continuationCell?.text === '' ? 2 : 1;
  positionCursorOverlay(state.cursor.row, state.cursor.column, cursorColumns);
}

function processRedraw(batch) {
  if (batch && !Array.isArray(batch)) {
    state.uiRevision = batch.revision;
    batch = batch.events;
  }
  const groups = Array.isArray(batch?.[0]) ? batch : [batch];
  let shouldDraw = false;
  for (const group of groups) {
    if (!Array.isArray(group) || typeof group[0] !== 'string') continue;
    const [eventName, ...occurrences] = group;
    const calls = occurrences.length > 0 ? occurrences : [[]];
    for (const args of calls) {
      if (!Array.isArray(args)) continue;
      switch (eventName) {
        case 'grid_resize': {
          inlinePreview.replaceChildren();
          state.inlineSignature = '';
          const [grid, columns, rows] = args;
          state.viewport.grid = grid;
          resizeGrid(columns, rows);
          shouldDraw = true;
          break;
        }
        case 'default_colors_set':
          [state.foreground, state.background, state.special] = args;
          shouldDraw = true;
          break;
        case 'hl_attr_define': {
          const [id, rgbAttributes] = args;
          state.highlights.set(id, rgbAttributes || {});
          break;
        }
        case 'grid_line': {
          const [, row, columnStart, cells] = args;
          setGridLine(row, columnStart, cells || []);
          shouldDraw = true;
          break;
        }
        case 'grid_cursor_goto': {
          const [grid, row, column] = args;
          state.cursor = { grid, row, column };
          positionCursorOverlay(row, column);
          shouldDraw = true;
          break;
        }
        case 'grid_clear':
          clearGrid();
          shouldDraw = true;
          break;
        case 'grid_scroll': {
          inlinePreview.replaceChildren();
          state.inlineSignature = '';
          const [, top, bottom, left, right, rowDelta, columnDelta] = args;
          scrollGrid(top, bottom, left, right, rowDelta, columnDelta);
          shouldDraw = true;
          break;
        }
        case 'mode_change':
          state.mode = args[0] || state.mode;
          state.uiModeReceived = true;
          updateModePresentation();
          shouldDraw = true;
          break;
        case 'win_viewport': {
          const [grid, windowId, topLine, bottomLine, cursorLine, cursorColumn] = args;
          // In a composed single-grid UI the window grid can be 2 while the
          // screen cursor uses grid 1. Match the window, not the screen grid.
          if (!state.buffer?.windowId || windowId === state.buffer.windowId) {
            state.viewport = { grid, windowId, topLine, bottomLine };
            if (Number.isInteger(cursorLine)) {
              state.sourceCursorLine = cursorLine;
              cursorStatusElement.textContent = `Ln ${cursorLine + 1}, Col ${cursorColumn + 1}`;
            }
            revealCursorSource();
          }
          break;
        }
        case 'flush':
          shouldDraw = true;
          break;
        default:
          break;
      }
    }
  }
  if (shouldDraw) {
    drawGrid();
    queueInlineRender();
  }
}

function calculateGridSize() {
  context.font = fontFor({});
  state.cellWidth = Math.max(7, Math.ceil(context.measureText('M').width));
  const columns = Math.max(20, Math.floor(canvasShell.clientWidth / state.cellWidth));
  const rows = Math.max(5, Math.floor(canvasShell.clientHeight / state.cellHeight));
  window.lazyweb.resize(columns, rows);
}

const resizeObserver = new ResizeObserver(() => {
  state.dpr = window.devicePixelRatio || 1;
  calculateGridSize();
  drawGrid();
});
resizeObserver.observe(canvasShell);
document.fonts.load('14px "LazyWeb Symbols"').then(() => { calculateGridSize(); drawGrid(); });

function encodeLiteralText(text) {
  return text.replaceAll('<', '<LT>').replaceAll('\r\n', '<CR>').replaceAll('\n', '<CR>');
}

function modifierPrefix(event) {
  const parts = [];
  if (event.ctrlKey) parts.push('C');
  if (event.altKey) parts.push('M');
  if (event.metaKey) parts.push('D');
  if (event.shiftKey) parts.push('S');
  return parts.join('-');
}

const specialKeys = new Map([
  ['Escape', 'Esc'], ['Enter', 'CR'], ['Backspace', 'BS'], ['Tab', 'Tab'],
  ['Delete', 'Del'], ['Insert', 'Insert'], ['ArrowUp', 'Up'], ['ArrowDown', 'Down'],
  ['ArrowLeft', 'Left'], ['ArrowRight', 'Right'], ['Home', 'Home'], ['End', 'End'],
  ['PageUp', 'PageUp'], ['PageDown', 'PageDown'],
]);

function handleKeydown(event) {
  if (event.isComposing || state.composing) return;
  let keyName = specialKeys.get(event.key);
  if (!keyName && /^F\d{1,2}$/.test(event.key)) keyName = event.key;

  if (keyName) {
    event.preventDefault();
    const prefix = modifierPrefix(event);
    window.lazyweb.input(`<${prefix ? `${prefix}-` : ''}${keyName}>`);
    return;
  }

  if ((event.ctrlKey || event.altKey || event.metaKey) && event.key.length === 1) {
    event.preventDefault();
    const prefix = modifierPrefix(event);
    window.lazyweb.input(`<${prefix}-${event.key.toLowerCase()}>`);
    return;
  }

  if (!acceptsBrowserText() && event.key.length === 1) {
    event.preventDefault();
    window.lazyweb.input(encodeLiteralText(event.key));
  }
}

canvasShell.addEventListener('keydown', handleKeydown);
imeInput.addEventListener('compositionstart', () => { state.composing = true; });
imeInput.addEventListener('compositionend', (event) => {
  state.composing = false;
  if (event.data) window.lazyweb.input(encodeLiteralText(event.data));
  imeInput.value = '';
});
imeInput.addEventListener('input', () => {
  if (state.composing) return;
  if (imeInput.value) window.lazyweb.input(encodeLiteralText(imeInput.value));
  imeInput.value = '';
});

function acceptsBrowserText() {
  return ['insert', 'replace', 'select', 'command', 'terminal'].includes(modeCategory(state.mode));
}

function focusInput() {
  // A canvas is not an IME editing target. This keeps hjkl/i/Esc usable even
  // when a Chinese input method is selected in Normal mode.
  const target = acceptsBrowserText() ? imeInput : canvas;
  imeInput.readOnly = target !== imeInput;
  if (document.activeElement !== target) target.focus({ preventScroll: true });
}

canvas.addEventListener('focus', focusInput);
canvasShell.addEventListener('mousedown', (event) => {
  event.preventDefault();
  focusInput();
  const bounds = canvas.getBoundingClientRect();
  const row = Math.floor((event.clientY - bounds.top) / state.cellHeight);
  const column = Math.floor((event.clientX - bounds.left) / state.cellWidth);
  const buttons = ['left', 'middle', 'right'];
  window.lazyweb.mouse({
    grid: 0,
    button: buttons[event.button] || 'left',
    action: 'press',
    modifier: '',
    row,
    column,
  });
});
window.addEventListener('mouseup', (event) => {
  if (!canvasShell.contains(event.target)) return;
  const bounds = canvas.getBoundingClientRect();
  window.lazyweb.mouse({
    grid: 0,
    button: ['left', 'middle', 'right'][event.button] || 'left',
    action: 'release',
    modifier: '',
    row: Math.floor((event.clientY - bounds.top) / state.cellHeight),
    column: Math.floor((event.clientX - bounds.left) / state.cellWidth),
  });
});
canvasShell.addEventListener('wheel', (event) => {
  event.preventDefault();
  const bounds = canvas.getBoundingClientRect();
  const action = event.deltaY > 0 ? 'down' : 'up';
  const row = Math.floor((event.clientY - bounds.top) / state.cellHeight);
  const column = Math.floor((event.clientX - bounds.left) / state.cellWidth);
  for (let index = 0; index < 3; index += 1) {
    window.lazyweb.mouse({ grid: 0, button: 'wheel', action, modifier: '', row, column });
  }
}, { passive: false });

let previewTimer = null;

function revealCursorSource() {
  for (const element of inlinePreview.children) {
    const start = Number(element.dataset.startLine) - 1;
    const end = Number(element.dataset.endLine) - 1;
    if (state.sourceCursorLine >= start && state.sourceCursorLine <= end) element.remove();
  }
  sourceStatusElement.textContent = `源码 · L${state.sourceCursorLine + 1}`;
}

async function blockHtml(block) {
  return marked.parse(block.source);
}

function currentInlineSignature(buffer) {
  return JSON.stringify([
    buffer.filePath,
    buffer.filetype,
    buffer.windowId,
    buffer.viewport?.leftColumn,
    buffer.viewport?.width,
    buffer.text,
    state.sourceCursorLine,
    state.viewport.topLine,
    state.viewport.bottomLine,
    buffer.lineLayout,
    buffer.inlineAllowed,
    modeCategory(state.mode),
    state.columns,
    state.rows,
    state.cellHeight,
    state.inlineEnabled,
  ]);
}

async function renderMermaidDiagram(diagram, revision) {
  let safeSvg = mermaidSvgCache.get(diagram.source);
  if (!safeSvg) {
    const id = `lazyweb-mermaid-${revision}-${diagram.index}`;
    const rendered = await mermaid.render(id, diagram.source);
    safeSvg = DOMPurify.sanitize(rendered.svg, {
      USE_PROFILES: { html: true, svg: true, svgFilters: true },
    });
    mermaidSvgCache.set(diagram.source, safeSvg);
    if (mermaidSvgCache.size > 32) {
      mermaidSvgCache.delete(mermaidSvgCache.keys().next().value);
    }
  }
  diagram.node.innerHTML = safeSvg;
  const svg = diagram.node.querySelector('svg');
  if (svg) {
    svg.removeAttribute('height');
    svg.setAttribute('width', '100%');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }
}

async function renderInlinePreview() {
  const buffer = state.buffer;
  if (!buffer || !state.inlineEnabled || buffer.inlineAllowed === false || ['visual', 'select'].includes(modeCategory(state.mode))) {
    inlinePreview.replaceChildren();
    state.inlineSignature = '';
    return;
  }
  const isMarkdown = buffer.filetype === 'markdown' || /\.(md|markdown|mdx)$/i.test(buffer.filePath || '');
  if (!isMarkdown) {
    inlinePreview.replaceChildren();
    state.inlineSignature = '';
    return;
  }

  const signature = currentInlineSignature(buffer);
  if (signature === state.inlineSignature) return;
  const revision = state.previewRevision;

  try {
    const sourceText = buffer.text || '';
    const blocks = collectInlineBlocks(sourceText, marked.lexer(sourceText));
    const fragment = document.createDocumentFragment();
    const diagrams = [];
    const topLine = Number.isInteger(state.viewport.topLine) ? state.viewport.topLine : 0;
    const bottomLine = effectiveBottomLine(topLine, state.viewport.bottomLine, state.rows);
    const layout = new Map((buffer.lineLayout || []).map(item => [item.line, item]));
    for (const block of blocks) {
      if (revision !== state.previewRevision) return;
      if (block.end < topLine || block.start >= bottomLine) continue;
      if (!shouldRenderInlineBlock(block, state.sourceCursorLine)) continue;

      const first = layout.get(block.start);
      const last = layout.get(block.end);
      // Only cover fully visible, unfolded source ranges; coordinates come
      // from Neovim so wraps, line numbers and winbar offsets remain aligned.
      if (!first || !last) continue;
      let contiguous = true;
      for (let line = block.start; line < block.end; line += 1) {
        if (!layout.has(line + 1) || layout.get(line)?.endRow !== layout.get(line + 1)?.row) contiguous = false;
      }
      if (!contiguous) continue;
      const element = document.createElement('div');
      element.className = `inline-block inline-${block.kind}`;
      element.dataset.startLine = String(block.start + 1);
      element.dataset.endLine = String(block.end + 1);
      element.style.top = `${first.row * state.cellHeight}px`;
      element.style.height = `${Math.max(state.cellHeight, (last.endRow - first.row) * state.cellHeight)}px`;
      element.style.left = `${(buffer.viewport.leftColumn || 0) * state.cellWidth}px`;
      element.style.width = `${buffer.viewport.width * state.cellWidth}px`;
      element.style.right = 'auto';
      element.style.background = integerToCss(state.background, '#11111b');

      if (block.kind === 'mermaid') {
        const diagram = document.createElement('div');
        diagram.className = 'mermaid';
        element.append(diagram);
        diagrams.push({ node: diagram, source: block.source, index: diagrams.length });
      } else {
        const rendered = await blockHtml(block);
        element.innerHTML = DOMPurify.sanitize(rendered, {
          USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
        });
      }
      fragment.append(element);
    }

    const mermaidErrors = [];
    for (const diagram of diagrams) {
      try {
        await renderMermaidDiagram(diagram, revision);
      } catch (error) {
        diagram.node.classList.add('mermaid-fallback');
        diagram.node.textContent = diagram.source;
        mermaidErrors.push(error.message);
      }
    }
    if (revision !== state.previewRevision) return;
    inlinePreview.replaceChildren(fragment);
    state.inlineSignature = signature;
    revealCursorSource();
    if (mermaidErrors.length > 0) {
      statusElement.dataset.level = 'warning';
      statusElement.textContent = `Mermaid 渲染失败，已显示源码：${mermaidErrors[0]}`;
    }
  } catch (error) {
    state.inlineSignature = '';
    statusElement.dataset.level = 'warning';
    statusElement.textContent = `行内渲染错误：${error.message}`;
  }
}

function queueInlineRender(delay = 35) {
  state.previewRevision += 1;
  // Bounded throttle: held keys must not postpone rendering indefinitely.
  if (previewTimer !== null) return;
  previewTimer = setTimeout(() => {
    previewTimer = null;
    renderInlinePreview();
  }, delay);
}

window.lazyweb.onBuffer((buffer) => {
  if (Number.isInteger(buffer.uiRevision) && buffer.uiRevision < state.uiRevision) return;
  const contentChanged = state.buffer?.text !== buffer.text;
  state.buffer = buffer;
  state.sourceCursorLine = buffer.cursorLine;
  if (buffer.viewport) state.viewport = { ...state.viewport, ...buffer.viewport };
  if (contentChanged) inlinePreview.replaceChildren();
  revealCursorSource();
  fileElement.textContent = `${buffer.modified ? '● ' : ''}${buffer.filePath || '[No Name]'}`;
  fileElement.title = buffer.filePath || '[No Name]';
  document.title = `LazyWeb ${version}${buffer.modified ? ' · 未保存' : ''}`;
  // Reconcile a snapshot only after the revision check above. Some Neovim
  // configurations coalesce mode_change, so a current atomic snapshot must
  // also be allowed to restore the correct input focus after Escape.
  if (buffer.mode && (!state.uiModeReceived || modeCategory(buffer.mode) !== modeCategory(state.mode))) {
    state.mode = buffer.mode;
    updateModePresentation();
  }
  cursorStatusElement.textContent = `Ln ${(buffer.cursorLine ?? 0) + 1}, Col ${(buffer.cursorColumn ?? 0) + 1}`;
  // The composed grid owns the screen cursor, including command-line and
  // plugin prompts. A buffer snapshot describes the text cursor and must not
  // move the visible cursor away from an active ':' or '/' prompt.
  drawGrid();
  queueInlineRender(0);
});

window.lazyweb.onRedraw(processRedraw);
window.lazyweb.onStatus((status) => {
  statusElement.dataset.level = status.level || 'info';
  statusElement.textContent = status.message || '';
  if (status.level === 'error') {
    launchError.hidden = false;
    launchError.textContent = `${status.message}\n\n可在项目目录运行 npm run check 获取诊断。`;
  } else if (status.level === 'ready') {
    launchError.hidden = true;
    focusInput();
  }
});

previewToggle.addEventListener('click', () => {
  state.inlineEnabled = !state.inlineEnabled;
  inlinePreview.classList.toggle('is-disabled', !state.inlineEnabled);
  previewToggle.textContent = `行内渲染：${state.inlineEnabled ? '开' : '关'}`;
  previewToggle.setAttribute('aria-pressed', String(state.inlineEnabled));
  queueInlineRender(0);
});

state.grid = makeGrid();
calculateGridSize();
drawGrid();

// Keep direct reference so bundlers do not tree-shake KaTeX's runtime helpers.
void katex;
