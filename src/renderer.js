import DOMPurify from 'dompurify';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { marked } from 'marked';
import markedKatex from 'marked-katex-extension';
import { withBlockMathStart } from './markdown-math.cjs';
import mermaid from 'mermaid';
import { version } from '../package.json';
import { installDesktopUi } from './desktop-ui.js';
import { pdfPreview } from './pdf-preview.js';
import { InlineDocumentCache, BufferSnapshotStore } from './render-cache.cjs';
import { createPreviewRegistry } from './preview-providers.cjs';
import {
  DEFAULT_DISPLAY_SETTINGS,
  fontFamilyStack,
  loadDisplaySettings,
  normalizeDisplaySettings,
  saveDisplaySettings,
} from './display-settings.cjs';
import {
  effectiveBottomLine,
  modeCategory,
  shouldRenderInlineBlock,
} from './inline-blocks.cjs';

marked.use({ gfm: true, breaks: false });
marked.use(withBlockMathStart(markedKatex({ throwOnError: false, nonStandard: true })));
let displaySettings = loadDisplaySettings(window.localStorage);

function configureMermaid(fontFamily) {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    theme: 'dark',
    fontFamily: fontFamilyStack(fontFamily, ['Segoe UI', 'sans-serif']),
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
}
configureMermaid(displaySettings.previewFontFamily);

const canvas = document.querySelector('#nvim-canvas');
const canvasShell = document.querySelector('#canvas-shell');
const imeInput = document.querySelector('#ime-input');
const statusElement = document.querySelector('#connection-status');
const previewStatusElement = document.querySelector('#preview-status');
const modeElement = document.querySelector('#mode-status');
const sourceStatusElement = document.querySelector('#source-status');
document.querySelector('.prototype-badge').textContent = version;
document.title = `VimCanvas ${version}`;
const cursorStatusElement = document.querySelector('#cursor-status');
const gridElement = document.querySelector('#grid-status');
const fileElement = document.querySelector('#file-path');
const inlinePreview = document.querySelector('#inline-preview');
const cursorOverlay = document.querySelector('#cursor-overlay');
const previewToggle = document.querySelector('#preview-toggle');
const settingsButton = document.querySelector('#settings-button');
const settingsDialog = document.querySelector('#display-settings-dialog');
const settingsForm = document.querySelector('#display-settings-form');
const settingsReset = document.querySelector('#settings-reset');
const editorFontFamilyInput = document.querySelector('#editor-font-family');
const editorFontSizeInput = document.querySelector('#editor-font-size');
const editorFontSizeValue = document.querySelector('#editor-font-size-value');
const editorLineHeightInput = document.querySelector('#editor-line-height');
const editorLineHeightValue = document.querySelector('#editor-line-height-value');
const previewFontFamilyInput = document.querySelector('#preview-font-family');
const previewFontSizeInput = document.querySelector('#preview-font-size');
const previewFontSizeValue = document.querySelector('#preview-font-size-value');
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
  uiViewports: new Map(),
  sourceCursorLine: 0,
  uiRevision: 0,
  buffer: null,
  inlineEnabled: true,
  mode: '--',
  uiModeReceived: false,
  cellWidth: 9,
  cellHeight: displaySettings.editorLineHeight,
  fontSize: displaySettings.editorFontSize,
  dpr: window.devicePixelRatio || 1,
  composing: false,
  inlineSignature: '',
  fullPaint: true,
  dirtyRows: new Set(),
  redrawIncomplete: false,
  layoutPending: false,
};

const mermaidSvgCache = new Map();
const mermaidPending = new Map();
const inlineNodes = new Map();
const previewRegistry = createPreviewRegistry({ marked, katex });
const documentCache = new InlineDocumentCache(previewRegistry);
const snapshotStore = new BufferSnapshotStore();
const highlightStyles = new Map();
const metrics = { paintFrames: 0, fullPaints: 0, paintedRows: 0, htmlRenders: 0, domCreates: 0, mermaidRenders: 0, paintMs: 0 };
let parseBaseline = 0;
let frameHandle = null;
let inlineRequested = false;
let mermaidSequence = 0;
let activeDocument = null;
let layoutWaitTimer = null;
let layoutWaitExpired = false;
let previewPlanKey = '';
let previewPlanContentKey = '';
let previewSourceRanges = [];
let previewPlanHasRanges = false;
let previewFontRevision = 0;
let previewMousePosition = null;
let settingsBeforeOpen = null;
let settingsLayoutHandle = null;
let mousePressed = null;
let mouseFrame = null;
let mouseLatest = null;
let committedComposition = '';
const PREVIEW_STORAGE_KEY = 'vimcanvas.preview.v1';
const LEGACY_PREVIEW_STORAGE_KEY = 'lazyweb.preview.v1';
const savedPreview = (() => {
  try {
    const current = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    const saved = current ?? window.localStorage.getItem(LEGACY_PREVIEW_STORAGE_KEY);
    if (saved && current === null) window.localStorage.setItem(PREVIEW_STORAGE_KEY, saved);
    return JSON.parse(saved || '{}');
  } catch { return {}; }
})();
state.inlineEnabled = savedPreview.enabled !== false;
for (const id of ['markdown', 'latex']) {
  if (previewRegistry.list().some(provider => provider.id === id)) previewRegistry.setEnabled(id, savedPreview[id] !== false);
}
function persistPreview() {
  const value = Object.fromEntries(previewRegistry.list().map(provider => [provider.id, provider.enabled]));
  try { window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify({ ...value, enabled: state.inlineEnabled })); } catch {}
}

function editorFontStack() {
  return fontFamilyStack(displaySettings.editorFontFamily, [
    'Cascadia Mono', 'JetBrains Mono', 'Consolas', 'VimCanvas Symbols',
    'Microsoft YaHei UI', 'Noto Sans Mono CJK SC', 'monospace',
  ]);
}

function syncDisplayCssVariables(settings) {
  const root = document.documentElement.style;
  root.setProperty('--editor-font-family', fontFamilyStack(settings.editorFontFamily, [
    'Cascadia Mono', 'JetBrains Mono', 'Consolas', 'VimCanvas Symbols',
    'Microsoft YaHei UI', 'Noto Sans Mono CJK SC', 'monospace',
  ]));
  root.setProperty('--editor-font-size', `${settings.editorFontSize}px`);
  root.setProperty('--editor-line-height', `${settings.editorLineHeight}px`);
  root.setProperty('--preview-font-family', fontFamilyStack(settings.previewFontFamily, [
    'Segoe UI', 'Microsoft YaHei UI', 'system-ui', 'sans-serif',
  ]));
  root.setProperty('--preview-font-size', `${settings.previewFontSize}px`);
}

function scheduleSettingsRelayout() {
  if (settingsLayoutHandle !== null) return;
  settingsLayoutHandle = requestAnimationFrame(() => {
    settingsLayoutHandle = null;
    state.inlineSignature = '';
    updateViewportMetrics();
    syncPreviewPlan();
    queueInlineRender();
  });
}

function applyDisplaySettings(next, { persist = false, relayout = true } = {}) {
  const previous = displaySettings;
  displaySettings = persist
    ? saveDisplaySettings(window.localStorage, next)
    : normalizeDisplaySettings(next);
  state.fontSize = displaySettings.editorFontSize;
  state.cellHeight = displaySettings.editorLineHeight;
  syncDisplayCssVariables(displaySettings);

  if (previous.previewFontFamily !== displaySettings.previewFontFamily) {
    configureMermaid(displaySettings.previewFontFamily);
    mermaidSvgCache.clear();
    inlineNodes.clear();
    inlinePreview.replaceChildren();
  }
  if (relayout) {
    scheduleSettingsRelayout();
    document.fonts.load(`${displaySettings.editorFontSize}px ${editorFontStack()}`)
      .then(scheduleSettingsRelayout).catch(() => {});
  }
  return displaySettings;
}

syncDisplayCssVariables(displaySettings);

function syncPreviewPlan() {
  const buffer = state.buffer;
  const setLayout = window.vimcanvas.setPreviewLayout || window.vimcanvas.setImageLayout;
  if (!buffer || !setLayout) return;
  const provider = previewRegistry.resolve(buffer);
  const contentKey = JSON.stringify([buffer.bufferId, buffer.changedtick, buffer.filePath, buffer.filetype,
    previewRegistry.revision, provider?.id, state.inlineEnabled, buffer.viewport?.width,
    state.cellWidth, state.cellHeight, displaySettings.previewFontFamily, displaySettings.previewFontSize, previewFontRevision]);
  if (contentKey === previewPlanContentKey && previewPlanKey) return;
  let ranges = [];
  let parsed = false;
  try {
    ranges = provider && state.inlineEnabled ? documentCache.get(buffer)
      .filter(block => block.extraRows > 0).slice(0, 256)
      .map(block => measurePreviewRange(block, buffer)).filter(Boolean) : [];
    const diagnostic = documentCache.diagnostics[0];
    previewStatusElement.textContent = diagnostic && provider && state.inlineEnabled
      ? `${provider.id} · ${documentCache.diagnostics.length} 处保留源码` : provider?.id || '纯源码';
    previewStatusElement.title = diagnostic ? `L${diagnostic.line + 1}: ${diagnostic.message}` : '';
    parsed = true;
  } catch (error) {
    // Preview errors must not overwrite backend connection state. Do not cache
    // this failed content key: a following snapshot should retry immediately.
    previewStatusElement.textContent = `${provider?.id || '预览'} · 解析失败`;
    previewStatusElement.title = `已保留源码：${error.message}`;
  }
  const plan = { bufferId: buffer.bufferId, changedtick: buffer.changedtick, enabled: state.inlineEnabled, ranges };
  const key = JSON.stringify(plan);
  if (parsed) previewPlanContentKey = contentKey;
  previewSourceRanges = ranges;
  if (key === previewPlanKey) return;
  previewPlanKey = key;
  if (ranges.length || previewPlanHasRanges) suspendInlineLayout();
  previewPlanHasRanges = ranges.length > 0;
  setLayout(plan).then(accepted => {
    if (!accepted && previewPlanKey === key) previewPlanKey = '';
  }).catch(error => {
    if (previewPlanKey === key) previewPlanKey = '';
    statusElement.textContent = `预览布局暂不可用：${error.message}`;
  });
}

function measurePreviewRange(block, buffer) {
  const range = { start: block.start, end: block.end, extraRows: block.extraRows };
  if (!block.kind.startsWith('latex-')) return range;
  const width = buffer.viewport?.width * state.cellWidth;
  if (!(width > 20)) return range;
  const probe = document.createElement('div');
  // Same sanitized markup, font and width as the final overlay, without a
  // fixed height. Never measure scrollHeight on a height-constrained overlay:
  // that makes virtual-row allocation depend on its own previous allocation.
  probe.className = `inline-block inline-${block.kind}`;
  Object.assign(probe.style, { position: 'absolute', left: '-100000px', right: 'auto',
    top: '0', width: `${width}px`, height: 'auto', visibility: 'hidden', pointerEvents: 'none' });
  probe.innerHTML = DOMPurify.sanitize(previewRegistry.render(block), {
    USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
    FORBID_TAGS: ['img', 'picture', 'source', 'image'],
  });
  canvasShell.append(probe);
  const height = probe.getBoundingClientRect?.().height;
  probe.remove();
  if (!(height > 0)) return range; // Non-layout test hosts; actual Chromium measures.
  const heightRows = Math.ceil((height + 1) / state.cellHeight);
  // Oversized paragraphs remain editable source, not a truncated overlay.
  if (heightRows > 128) return null;
  return { ...range, heightRows };
}

function queueFrame() {
  if (frameHandle !== null) return;
  frameHandle = requestAnimationFrame(() => {
    frameHandle = null;
    // A redraw may span multiple RPC notifications. Never paint half a flush.
    if (state.redrawIncomplete) return;
    updateModePresentation();
    // Keep the last complete Canvas + DOM frame while new coordinates arrive.
    // Do not expose the native source for a frame between scroll and snapshot.
    if (state.layoutPending && !layoutWaitExpired && state.inlineEnabled
      && inlinePreview.children.length > 0
      && !['visual', 'select'].includes(modeCategory(state.mode))) return;
    drawGrid();
    if (inlineRequested) {
      inlineRequested = false;
      renderInlinePreview();
    }
  });
}

function invalidateGrid() {
  state.fullPaint = true;
  highlightStyles.clear();
}

function suspendInlineLayout() {
  // Invalidate only the model here, never the visible DOM between frames.
  // A bounded native-grid fallback keeps blocking prompts usable if no atomic
  // snapshot arrives. Continued redraws must not restart that deadline.
  if (!state.layoutPending) {
    layoutWaitExpired = false;
    layoutWaitTimer = setTimeout(() => {
      layoutWaitTimer = null;
      layoutWaitExpired = true;
      queueFrame();
    }, 80);
  }
  state.layoutPending = true;
  state.inlineSignature = '';
}

function acceptInlineLayout() {
  clearTimeout(layoutWaitTimer);
  layoutWaitTimer = null;
  layoutWaitExpired = false;
  state.layoutPending = false;
}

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
  // drawGrid positions the visible cursor together with its corresponding frame.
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
  invalidateGrid();
}

function clearGrid() {
  state.grid = makeGrid();
  invalidateGrid();
}

function setGridLine(row, columnStart, cells) {
  ensureGrid();
  if (!state.grid[row]) return;
  state.dirtyRows.add(row);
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
  const snapshot = state.grid.slice(top, bottom).map(row => row.slice(left, right));
  for (let row = top; row < bottom; row += 1) {
    state.dirtyRows.add(row);
    for (let column = left; column < right; column += 1) {
      const sourceRow = row + rowDelta;
      const sourceColumn = column + columnDelta;
      state.grid[row][column] = sourceRow >= top && sourceRow < bottom
        && sourceColumn >= left && sourceColumn < right
        ? snapshot[sourceRow - top][sourceColumn - left]
        : blankCell();
    }
  }
}

function fontFor(attributes) {
  const italic = attributes?.italic ? 'italic ' : '';
  const bold = attributes?.bold ? '700 ' : '400 ';
  return `${italic}${bold}${state.fontSize}px ${editorFontStack()}`;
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
    invalidateGrid();
  }

  const started = window.vimcanvas.testMode ? performance.now() : 0;
  context.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  context.textBaseline = 'top';
  const rows = state.fullPaint ? Array.from({ length: state.rows }, (_, i) => i)
    : [...state.dirtyRows].filter(row => row >= 0 && row < state.rows).sort((a, b) => a - b);
  if (state.fullPaint) {
    context.fillStyle = integerToCss(state.background, '#11111b');
    context.fillRect(0, 0, width, height);
    metrics.fullPaints++;
  }
  const styleFor = id => {
    if (!highlightStyles.has(id)) {
      const attributes = state.highlights.get(id) || {};
      const reversed = Boolean(attributes.reverse);
      highlightStyles.set(id, {
        foreground: integerToCss(reversed ? attributes.background : attributes.foreground,
          integerToCss(reversed ? state.background : state.foreground, '#cdd6f4')),
        background: integerToCss(reversed ? attributes.foreground : attributes.background,
          integerToCss(reversed ? state.foreground : state.background, '#11111b')),
        special: attributes.special,
        font: fontFor(attributes),
        underline: attributes.underline || attributes.undercurl,
        strikethrough: attributes.strikethrough,
      });
    }
    return highlightStyles.get(id);
  };
  for (const row of rows) {
    const y = row * state.cellHeight;
    const paintTop = Math.round(y * state.dpr) / state.dpr;
    const paintBottom = Math.round((y + state.cellHeight) * state.dpr) / state.dpr;
    const paintHeight = paintBottom - paintTop;
    // Clip at row boundaries so partial paints and full paints have identical
    // pixels even with CJK fallback fonts, accents and italic glyph overhang.
    // Fractional physical-pixel clip edges blend with the PREVIOUS frame on
    // every repaint. Snap adjoining boundaries together so a dirty row fully
    // replaces its pixels at browser zoom and mixed-DPI scale factors too.
    context.save();
    context.beginPath();
    context.rect(0, paintTop, width, paintHeight);
    context.clip();
    context.fillStyle = integerToCss(state.background, '#11111b');
    context.fillRect(0, paintTop, width, paintHeight);
    // Backgrounds must precede ALL glyphs in the row: wide CJK characters span cells.
    for (let column = 0; column < state.columns; column += 1) {
      const cell = state.grid[row]?.[column] || blankCell();
      context.fillStyle = styleFor(cell.highlight).background;
      context.fillRect(column * state.cellWidth, paintTop, state.cellWidth + 0.5, paintHeight);
    }
    if (row === state.cursor.row) {
      context.globalAlpha = 0.1;
      context.fillStyle = cursorColorForMode();
      context.fillRect(0, paintTop, width, paintHeight);
      context.globalAlpha = 1;
    }
    for (let column = 0; column < state.columns; column += 1) {
      const cell = state.grid[row]?.[column] || blankCell();
      const style = styleFor(cell.highlight);
      const x = column * state.cellWidth;
      if (cell.text && cell.text !== ' ') {
        context.font = style.font;
        context.fillStyle = style.foreground;
        context.fillText(cell.text, x, y + 1);
      }
      if (style.underline || style.strikethrough) {
        context.fillStyle = integerToCss(style.special, style.foreground);
        const lineY = style.strikethrough ? y + state.cellHeight / 2 : y + state.cellHeight - 2;
        context.fillRect(x, lineY, state.cellWidth, 1);
      }
    }
    context.restore();
  }
  state.dirtyRows.clear();
  state.fullPaint = false;
  metrics.paintFrames++;
  metrics.paintedRows += rows.length;
  if (window.vimcanvas.testMode) metrics.paintMs += performance.now() - started;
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
  for (const group of groups) {
    if (!Array.isArray(group) || typeof group[0] !== 'string') continue;
    const [eventName, ...occurrences] = group;
    const calls = occurrences.length > 0 ? occurrences : [[]];
    for (const args of calls) {
      if (!Array.isArray(args)) continue;
      state.redrawIncomplete = eventName !== 'flush';
      switch (eventName) {
        case 'grid_resize': {
          suspendInlineLayout();
          const [grid, columns, rows] = args;
          state.viewport.grid = grid;
          resizeGrid(columns, rows);
          break;
        }
        case 'default_colors_set':
          [state.foreground, state.background, state.special] = args;
          invalidateGrid();
          state.inlineSignature = '';
          break;
        case 'hl_attr_define': {
          const [id, rgbAttributes] = args;
          if (state.highlights.has(id)) invalidateGrid();
          state.highlights.set(id, rgbAttributes || {});
          highlightStyles.delete(id);
          break;
        }
        case 'grid_line': {
          const [, row, columnStart, cells] = args;
          setGridLine(row, columnStart, cells || []);
          break;
        }
        case 'grid_cursor_goto': {
          const [grid, row, column] = args;
          if (row !== state.cursor.row) {
            state.dirtyRows.add(state.cursor.row);
            state.dirtyRows.add(row);
          }
          state.cursor = { grid, row, column };
          break;
        }
        case 'grid_clear':
          clearGrid();
          break;
        case 'grid_scroll': {
          suspendInlineLayout();
          const [, top, bottom, left, right, rowDelta, columnDelta] = args;
          scrollGrid(top, bottom, left, right, rowDelta, columnDelta);
          break;
        }
        case 'mode_change':
          state.mode = args[0] || state.mode;
          state.uiModeReceived = true;
          state.dirtyRows.add(state.cursor.row);
          break;
        case 'win_viewport': {
          const [grid, windowId, topLine, bottomLine, cursorLine, cursorColumn] = args;
          const previous = state.uiViewports.get(windowId);
          state.uiViewports.set(windowId, { grid, topLine, bottomLine });
          if (state.uiViewports.size > 64) state.uiViewports.delete(state.uiViewports.keys().next().value);
          // In a composed single-grid UI the window grid can be 2 while the
          // screen cursor uses grid 1. Match the window, not the screen grid.
          if (!state.buffer?.windowId || windowId === state.buffer.windowId) {
            // RPC botline and snapshot line('w$') differ for a partially visible
            // final line. Compare RPC bounds only to previous RPC bounds; the
            // snapshot remains the sole authority for inline block coordinates.
            if (!previous || grid !== previous.grid || topLine !== previous.topLine
              || bottomLine !== previous.bottomLine) suspendInlineLayout();
            if (Number.isInteger(cursorLine)) {
              // Image entry/exit changes physical screen rows even in short
              // files whose topline/botline remain identical. Wait for the
              // matching snapshot before moving surrounding rich blocks.
              if (previewSourceRanges.some(block =>
                shouldRenderInlineBlock(block, cursorLine) !== shouldRenderInlineBlock(block, state.sourceCursorLine))) {
                suspendInlineLayout();
              }
              state.sourceCursorLine = cursorLine;
              cursorStatusElement.textContent = `Ln ${cursorLine + 1}, Col ${cursorColumn + 1}`;
            }
          }
          break;
        }
        case 'flush':
          queueInlineRender();
          break;
        default:
          break;
      }
    }
  }
}

function calculateGridSize() {
  context.font = fontFor({});
  state.cellWidth = Math.max(7, Math.ceil(context.measureText('M').width));
  const columns = Math.max(20, Math.floor(canvasShell.clientWidth / state.cellWidth));
  const rows = Math.max(5, Math.floor(canvasShell.clientHeight / state.cellHeight));
  window.vimcanvas.resize(columns, rows);
}

function updateViewportMetrics() {
  // Chromium page zoom changes both CSS viewport size and devicePixelRatio.
  // Reallocate Canvas pixels instead of stretching its old bitmap; all mouse,
  // cursor and rich-preview coordinates continue to use the same CSS grid.
  state.dpr = window.devicePixelRatio || 1;
  calculateGridSize();
  invalidateGrid();
  queueFrame();
}
const resizeObserver = new ResizeObserver(updateViewportMetrics);
resizeObserver.observe(canvasShell);
window.addEventListener('resize', updateViewportMetrics);
window.vimcanvas.onZoom(({ percent }) => {
  document.querySelector('#zoom-status').textContent = `${percent}%`;
  updateViewportMetrics();
});
document.fonts.load('14px "VimCanvas Symbols"').then(() => {
  calculateGridSize(); invalidateGrid(); queueFrame();
});
document.fonts.addEventListener?.('loadingdone', () => {
  previewFontRevision++;
  syncPreviewPlan(); queueInlineRender();
});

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
  // macOS Option produces text/dead keys. Let the text input commit it rather
  // than converting the composed character into a Neovim Alt mapping.
  if (window.vimcanvas.platform === 'darwin' && event.altKey && !event.ctrlKey && !event.metaKey
      && (event.key === 'Dead' || event.key.length === 1)) {
    if (!acceptsBrowserText() && event.key !== 'Dead') {
      event.preventDefault(); window.vimcanvas.input(encodeLiteralText(event.key));
    }
    return;
  }
  committedComposition = '';
  let keyName = specialKeys.get(event.key);
  if (!keyName && /^F\d{1,2}$/.test(event.key)) keyName = event.key;

  if (keyName) {
    event.preventDefault();
    const prefix = modifierPrefix(event);
    window.vimcanvas.input(`<${prefix ? `${prefix}-` : ''}${keyName}>`);
    return;
  }

  if ((event.ctrlKey || event.altKey || event.metaKey) && event.key.length === 1) {
    event.preventDefault();
    const prefix = modifierPrefix(event);
    window.vimcanvas.input(`<${prefix}-${event.key.toLowerCase()}>`);
    return;
  }

  if (!acceptsBrowserText() && event.key.length === 1) {
    event.preventDefault();
    window.vimcanvas.input(encodeLiteralText(event.key));
  }
}

canvasShell.addEventListener('keydown', handleKeydown);
imeInput.addEventListener('compositionstart', () => { state.composing = true; });
imeInput.addEventListener('compositionend', (event) => {
  state.composing = false;
  committedComposition = event.data || '';
  if (event.data) window.vimcanvas.input(encodeLiteralText(event.data));
  imeInput.value = '';
});
imeInput.addEventListener('input', event => {
  if (state.composing) return;
  if (committedComposition && event.inputType === 'insertFromComposition' && event.data === committedComposition) {
    committedComposition = ''; imeInput.value = ''; return;
  }
  if (imeInput.value) window.vimcanvas.input(encodeLiteralText(imeInput.value));
  imeInput.value = '';
});

function acceptsBrowserText() {
  return ['insert', 'replace', 'select', 'command', 'terminal'].includes(modeCategory(state.mode));
}

function focusInput() {
  if (settingsDialog.open || document.querySelector('#home-dialog')?.open) return;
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
  // Virtual rows have no buffer position: clicks on the picture target its
  // Markdown source, and the matching release keeps the same coordinates.
  const picture = event.target.closest?.('[data-source-anchor]');
  previewMousePosition = picture ? { row: Number(picture.dataset.screenRow), column: Number(picture.dataset.screenColumn) } : null;
  const row = previewMousePosition?.row ?? Math.floor((event.clientY - bounds.top) / state.cellHeight);
  const column = previewMousePosition?.column ?? Math.floor((event.clientX - bounds.left) / state.cellWidth);
  const buttons = ['left', 'middle', 'right'];
  mousePressed = buttons[event.button] || 'left';
  window.vimcanvas.mouse({
    grid: 0,
    button: buttons[event.button] || 'left',
    action: 'press',
    modifier: '',
    row,
    column,
  });
});
window.addEventListener('mouseup', (event) => {
  const position = previewMousePosition;
  previewMousePosition = null;
  if (!mousePressed && !position && !canvasShell.contains(event.target)) return;
  mousePressed = null; mouseLatest = null;
  const bounds = canvas.getBoundingClientRect();
  window.vimcanvas.mouse({
    grid: 0,
    button: ['left', 'middle', 'right'][event.button] || 'left',
    action: 'release',
    modifier: '',
    row: position?.row ?? Math.floor((event.clientY - bounds.top) / state.cellHeight),
    column: position?.column ?? Math.floor((event.clientX - bounds.left) / state.cellWidth),
  });
});
window.addEventListener('mousemove', event => {
  if (!mousePressed) return;
  mouseLatest = { x: event.clientX, y: event.clientY };
  if (mouseFrame !== null) return;
  mouseFrame = requestAnimationFrame(() => {
    mouseFrame = null;
    if (!mousePressed || !mouseLatest) return;
    const bounds = canvas.getBoundingClientRect();
    previewMousePosition = null;
    window.vimcanvas.mouse({ button: mousePressed, action: 'drag', modifier: '', grid: 0,
      row: Math.max(0, Math.min(state.rows - 1, Math.floor((mouseLatest.y - bounds.top) / state.cellHeight))),
      column: Math.max(0, Math.min(state.columns - 1, Math.floor((mouseLatest.x - bounds.left) / state.cellWidth))) });
  });
});
canvasShell.addEventListener('wheel', (event) => {
  event.preventDefault();
  const bounds = canvas.getBoundingClientRect();
  const action = event.deltaY > 0 ? 'down' : 'up';
  const row = Math.floor((event.clientY - bounds.top) / state.cellHeight);
  const column = Math.floor((event.clientX - bounds.left) / state.cellWidth);
  for (let index = 0; index < 3; index += 1) {
    window.vimcanvas.mouse({ grid: 0, button: 'wheel', action, modifier: '', row, column });
  }
}, { passive: false });

function revealCursorSource() {
  for (const element of [...inlinePreview.children]) {
    const start = Number(element.dataset.startLine) - 1;
    const end = Number(element.dataset.endLine) - 1;
    if (state.sourceCursorLine >= start && state.sourceCursorLine <= end) element.remove();
  }
  sourceStatusElement.textContent = `源码 · L${state.sourceCursorLine + 1}`;
}

function currentInlineSignature(buffer) {
  return JSON.stringify([
    buffer.filePath,
    buffer.filetype,
    buffer.windowId,
    buffer.viewport?.leftColumn,
    buffer.viewport?.width,
    buffer.bufferId,
    buffer.changedtick,
    state.sourceCursorLine,
    state.viewport.topLine,
    state.viewport.bottomLine,
    buffer.lineLayout,
    buffer.previewRows || buffer.imageRows,
    buffer.occlusions,
    previewRegistry.revision,
    buffer.inlineAllowed,
    modeCategory(state.mode),
    state.columns,
    state.rows,
    state.cellHeight,
    state.inlineEnabled,
  ]);
}

function intersectsNativeOcclusion(left, top, right, bottom, occlusions) {
  return (occlusions || []).some(rect => Number.isFinite(rect?.row)
    && Number.isFinite(rect?.column) && Number.isFinite(rect?.width) && Number.isFinite(rect?.height)
    && rect.width > 0 && rect.height > 0
    && left < rect.column + rect.width && rect.column < right
    && top < rect.row + rect.height && rect.row < bottom);
}

function mermaidSvg(source) {
  if (mermaidSvgCache.has(source)) return Promise.resolve(mermaidSvgCache.get(source));
  if (mermaidPending.has(source)) return mermaidPending.get(source);
  const job = (async () => {
    metrics.mermaidRenders++;
    const rendered = await mermaid.render(`vimcanvas-mermaid-${++mermaidSequence}`, source);
    const safeSvg = DOMPurify.sanitize(rendered.svg, { USE_PROFILES: { html: true, svg: true, svgFilters: true } });
    mermaidSvgCache.set(source, safeSvg);
    if (mermaidSvgCache.size > 32) mermaidSvgCache.delete(mermaidSvgCache.keys().next().value);
    return safeSvg;
  })();
  mermaidPending.set(source, job);
  job.finally(() => mermaidPending.delete(source)).catch(() => {});
  return job;
}

function createImageContent(block, entry) {
  // Images are never passed through innerHTML; only the bounded main-process
  // loader may supply a data URL. Keep any surrounding paragraph text.
  const description = document.createElement('div');
  description.className = 'image-description';
  description.innerHTML = DOMPurify.sanitize(previewRegistry.describeImage(block), {
    USE_PROFILES: { html: true }, FORBID_TAGS: ['img', 'picture', 'source', 'svg'],
  });
  entry.element.append(description);
  const gallery = document.createElement('div');
  gallery.className = 'image-gallery';
  entry.element.append(gallery);
  entry.pictures = block.images.slice(0, 8).map(image => {
    const figure = document.createElement('figure');
    const img = document.createElement('img');
    img.alt = image.alt;
    img.draggable = false;
    img.decoding = 'async';
    img.hidden = true;
    const message = document.createElement('div');
    message.className = 'image-message';
    message.textContent = '正在加载图片…';
    const caption = document.createElement('figcaption');
    caption.textContent = image.title || image.alt || image.href;
    figure.title = `${image.href}\n点击图片可编辑源码`;
    figure.append(img); figure.append(message); figure.append(caption);
    gallery.append(figure);
    const picture = { ...image, img, message, caption, state: 'idle', tick: null };
    img.onload = () => { picture.state = 'loaded'; img.hidden = false; message.hidden = true; };
    img.onerror = () => {
      picture.state = 'error'; img.hidden = true; message.hidden = false;
      message.textContent = '图片无法解码，请检查文件内容';
    };
    return picture;
  });
}

function loadImageContent(block, entry, buffer) {
  for (const picture of entry.pictures || []) {
    if (picture.state === 'loaded' || picture.state === 'loading' || picture.tick === buffer.changedtick) continue;
    picture.tick = buffer.changedtick;
    picture.state = 'loading';
    const job = window.vimcanvas.loadImage({ bufferId: buffer.bufferId, changedtick: buffer.changedtick, href: picture.href });
    job.then(async result => {
      if (inlineNodes.get(block.id) !== entry) return;
      if (!result.ok) {
        picture.state = 'error';
        picture.message.textContent = result.stale ? '内容已更新，正在等待图片重试…' : result.message;
        // A newer snapshot may already have arrived while this RPC was pending.
        if (result.stale && state.buffer?.changedtick !== picture.tick) {
          state.inlineSignature = ''; queueInlineRender();
        }
        return;
      }
      let dataUrl = result.dataUrl;
      if (result.mime === 'application/pdf') {
        const rendered = await pdfPreview(dataUrl);
        if (inlineNodes.get(block.id) !== entry) return;
        dataUrl = rendered.dataUrl;
        picture.caption.textContent = `${picture.title || picture.alt || picture.href} · PDF 第 1/${rendered.pages} 页`;
      }
      entry.imageBytes = (entry.imageBytes || 0) + dataUrl.length;
      picture.img.src = dataUrl;
      // onload exposes the image only once decoding succeeds.
    }).catch(error => {
      picture.state = 'error'; picture.message.textContent = `图片加载失败：${error.message}`;
    });
  }
}

function createInlineNode(block) {
  const element = document.createElement('div');
  element.className = `inline-block inline-${block.kind}`;
  if (block.extraRows > 0) element.dataset.sourceAnchor = 'true';
  const entry = { element, source: block.source };
  metrics.domCreates++;
  if (block.kind === 'image') {
    createImageContent(block, entry);
  } else if (block.kind === 'mermaid') {
    const diagram = document.createElement('div');
    diagram.className = 'mermaid mermaid-fallback';
    diagram.textContent = block.source;
    element.append(diagram);
    // Complete this node only; never delay all other content or reinsert a
    // detached node after the cursor has entered its source.
    mermaidSvg(block.source).then(svgMarkup => {
      if (inlineNodes.get(block.id) !== entry) return;
      diagram.innerHTML = svgMarkup;
      diagram.classList.remove('mermaid-fallback');
      const svg = diagram.querySelector('svg');
      if (svg) {
        svg.removeAttribute('height');
        svg.setAttribute('width', '100%');
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      }
    }).catch(error => {
      if (inlineNodes.get(block.id) !== entry) return;
      statusElement.dataset.level = 'warning';
      statusElement.textContent = `Mermaid 渲染失败，已显示源码：${error.message}`;
    });
  } else {
    metrics.htmlRenders++;
    element.innerHTML = DOMPurify.sanitize(previewRegistry.render(block), {
      USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
      FORBID_TAGS: ['img', 'picture', 'source', 'image'],
    });
  }
  inlineNodes.set(block.id, entry);
  return entry;
}

function renderInlinePreview() {
  const buffer = state.buffer;
  revealCursorSource();
  if (!buffer || state.layoutPending || !state.inlineEnabled || buffer.inlineAllowed === false || ['visual', 'select'].includes(modeCategory(state.mode))) {
    inlinePreview.replaceChildren();
    state.inlineSignature = '';
    return;
  }
  if (!previewRegistry.resolve(buffer)) {
    inlinePreview.replaceChildren();
    state.inlineSignature = '';
    return;
  }

  const signature = currentInlineSignature(buffer);
  if (signature === state.inlineSignature) return;
  try {
    const documentIdentity = `${buffer.bufferId}\0${buffer.filePath}\0${previewRegistry.revision}`;
    if (activeDocument !== documentIdentity) {
      inlineNodes.clear();
      inlinePreview.replaceChildren();
      activeDocument = documentIdentity;
    }
    documentCache.get(buffer);
    const topLine = Number.isInteger(state.viewport.topLine) ? state.viewport.topLine : 0;
    const bottomLine = effectiveBottomLine(topLine, state.viewport.bottomLine, state.rows);
    const layout = new Map((buffer.lineLayout || []).map(item => [item.line, item]));
    const desired = [];
    for (const block of documentCache.visible(topLine, bottomLine)) {
      if (!shouldRenderInlineBlock(block, state.sourceCursorLine)) continue;
      if (block.extraRows > 0 && !((buffer.previewRows || buffer.imageRows)?.[block.end] > 0)) continue;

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
      const leftColumn = buffer.viewport.leftColumn || 0;
      const rightColumn = leftColumn + buffer.viewport.width;
      // Neovim draws Insert completion into the native Canvas grid. Expose
      // only the blocks physically below it; every unaffected block remains
      // mounted and rendered while the menu is open.
      if (intersectsNativeOcclusion(leftColumn, first.row, rightColumn, last.endRow, buffer.occlusions)) continue;
      const entry = inlineNodes.get(block.id) || createInlineNode(block);
      if (block.kind === 'image') loadImageContent(block, entry, buffer);
      const element = entry.element;
      element.dataset.startLine = String(block.start + 1);
      element.dataset.endLine = String(block.end + 1);
      element.dataset.screenRow = String(first.row);
      element.dataset.screenColumn = String(buffer.viewport.leftColumn || 0);
      element.style.top = `${first.row * state.cellHeight}px`;
      const endRow = last.fullEndRow ?? last.endRow;
      element.style.height = `${Math.max(state.cellHeight, (endRow - first.row) * state.cellHeight)}px`;
      element.style.clipPath = endRow > last.endRow ? `inset(0 0 ${(endRow - last.endRow) * state.cellHeight}px 0)` : '';
      element.style.left = `${leftColumn * state.cellWidth}px`;
      element.style.width = `${buffer.viewport.width * state.cellWidth}px`;
      element.style.right = 'auto';
      element.style.background = integerToCss(state.background, '#11111b');

      desired.push(element);
    }
    const wanted = new Set(desired);
    for (const node of [...inlinePreview.children]) if (!wanted.has(node)) node.remove();
    let next = inlinePreview.firstChild;
    for (const node of desired) {
      if (node === next) next = next.nextSibling;
      else inlinePreview.insertBefore(node, next);
    }
    // Bound detached DOM retention while keeping the current visible blocks.
    let retainedImages = 0, retainedImageBytes = 0;
    for (const entry of inlineNodes.values()) {
      retainedImages += entry.pictures?.length || 0;
      retainedImageBytes += entry.imageBytes || 0;
    }
    for (const [id, entry] of inlineNodes) {
      if (wanted.has(entry.element)) continue;
      if (inlineNodes.size > 256 || (entry.pictures && (retainedImages > 12 || retainedImageBytes > 32 * 1024 * 1024))) {
        inlineNodes.delete(id);
        retainedImages -= entry.pictures?.length || 0;
        retainedImageBytes -= entry.imageBytes || 0;
      }
    }
    state.inlineSignature = signature;
    revealCursorSource();
  } catch (error) {
    inlinePreview.replaceChildren();
    state.inlineSignature = '';
    previewStatusElement.textContent = '预览 · 渲染失败';
    previewStatusElement.title = `已保留源码：${error.message}`;
  }
}

function queueInlineRender() {
  inlineRequested = true;
  queueFrame();
}

window.vimcanvas.onBuffer((snapshot) => {
  if (snapshot.protocol != null && snapshot.protocol !== 1) {
    state.inlineEnabled = false;
    inlinePreview.replaceChildren();
    previewStatusElement.textContent = '协议不兼容，请重新安装同一版本';
    return;
  }
  // Retain delivered content even if its viewport is already superseded.
  // Subsequent metadata-only snapshots refer to this exact buffer/tick pair.
  const buffer = snapshotStore.receive(snapshot);
  if (!buffer) { window.vimcanvas.refreshBuffer(); return; }
  if (Number.isInteger(buffer.uiRevision) && buffer.uiRevision < state.uiRevision) return;
  state.buffer = buffer;
  acceptInlineLayout();
  state.sourceCursorLine = buffer.cursorLine;
  syncPreviewPlan();
  if (buffer.viewport) state.viewport = { ...state.viewport, ...buffer.viewport };
  // Source reveal, edited-block replacement and buffer switches commit in the
  // same animation frame as Canvas. Unchanged blocks stay continuously attached.
  fileElement.textContent = `${buffer.modified ? '● ' : ''}${buffer.filePath || (buffer.recoveryFrom ? '[恢复副本] ' + buffer.recoveryFrom : '[未命名]')}`;
  fileElement.title = buffer.filePath || '[No Name]';
  document.title = `VimCanvas ${version}${buffer.modified ? ' · 未保存' : ''}`;
  // Reconcile a snapshot only after the revision check above. Some Neovim
  // configurations coalesce mode_change, so a current atomic snapshot must
  // also be allowed to restore the correct input focus after Escape.
  if (buffer.mode && (!state.uiModeReceived || modeCategory(buffer.mode) !== modeCategory(state.mode))) {
    state.mode = buffer.mode;
    state.dirtyRows.add(state.cursor.row);
  }
  cursorStatusElement.textContent = `Ln ${(buffer.cursorLine ?? 0) + 1}, Col ${(buffer.cursorColumn ?? 0) + 1}`;
  // The composed grid owns the screen cursor, including command-line and
  // plugin prompts. A buffer snapshot describes the text cursor and must not
  // move the visible cursor away from an active ':' or '/' prompt.
  queueInlineRender();
});

window.vimcanvas.onRedraw(processRedraw);
window.vimcanvas.onStatus((status) => {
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
  persistPreview();
  syncPreviewPlan();
  queueInlineRender();
});

function settingsFromForm() {
  return normalizeDisplaySettings({
    editorFontFamily: editorFontFamilyInput.value,
    editorFontSize: editorFontSizeInput.value,
    editorLineHeight: editorLineHeightInput.value,
    previewFontFamily: previewFontFamilyInput.value,
    previewFontSize: previewFontSizeInput.value,
  });
}

function populateSettingsForm(settings) {
  editorFontFamilyInput.value = settings.editorFontFamily;
  editorFontSizeInput.value = String(settings.editorFontSize);
  editorLineHeightInput.value = String(settings.editorLineHeight);
  previewFontFamilyInput.value = settings.previewFontFamily;
  previewFontSizeInput.value = String(settings.previewFontSize);
  editorFontSizeValue.textContent = `${settings.editorFontSize} px`;
  editorLineHeightValue.textContent = `${settings.editorLineHeight} px`;
  previewFontSizeValue.textContent = `${settings.previewFontSize} px`;
}

function previewSettingsForm() {
  const preview = applyDisplaySettings(settingsFromForm());
  editorFontSizeInput.value = String(preview.editorFontSize);
  editorLineHeightInput.value = String(preview.editorLineHeight);
  previewFontSizeInput.value = String(preview.previewFontSize);
  editorFontSizeValue.textContent = `${preview.editorFontSize} px`;
  editorLineHeightValue.textContent = `${preview.editorLineHeight} px`;
  previewFontSizeValue.textContent = `${preview.previewFontSize} px`;
}

settingsButton.addEventListener('click', () => {
  settingsBeforeOpen = { ...displaySettings };
  populateSettingsForm(displaySettings);
  for (const provider of previewRegistry.list()) document.querySelector(`#${provider.id}-enabled`).checked = provider.enabled;
  settingsDialog.returnValue = '';
  settingsDialog.showModal();
  editorFontFamilyInput.focus();
  editorFontFamilyInput.select();
});

settingsForm.addEventListener('input', previewSettingsForm);
settingsReset.addEventListener('click', () => {
  populateSettingsForm(DEFAULT_DISPLAY_SETTINGS);
  previewSettingsForm();
});
settingsForm.addEventListener('submit', (event) => {
  if (event.submitter?.value === 'cancel') return;
  event.preventDefault();
  const saved = applyDisplaySettings(settingsFromForm(), { persist: true });
  for (const provider of previewRegistry.list()) previewRegistry.setEnabled(provider.id, document.querySelector(`#${provider.id}-enabled`).checked);
  persistPreview(); state.inlineSignature = ''; syncPreviewPlan(); queueInlineRender();
  populateSettingsForm(saved);
  settingsDialog.close('save');
});
settingsDialog.addEventListener('close', () => {
  if (settingsDialog.returnValue !== 'save' && settingsBeforeOpen) {
    applyDisplaySettings(settingsBeforeOpen);
  }
  settingsBeforeOpen = null;
  focusInput();
});

// A narrow runtime switch for bundled providers; no arbitrary script loading.
// Disabling a provider also clears its virtual rows on the Neovim side.
window.vimcanvasPreview = Object.freeze({
  list: () => previewRegistry.list(),
  setEnabled(id, enabled) {
    previewRegistry.setEnabled(id, enabled);
    persistPreview();
    state.inlineSignature = '';
    syncPreviewPlan();
    queueInlineRender();
  },
});

state.grid = makeGrid();
previewToggle.textContent = `行内渲染：${state.inlineEnabled ? '开' : '关'}`;
previewToggle.setAttribute('aria-pressed', String(state.inlineEnabled));
if (window.vimcanvas.desktop) installDesktopUi({ focusInput,
  resetBackend() {
    snapshotStore.current = null; state.buffer = null; state.grid = makeGrid();
    state.uiRevision = 0; state.uiModeReceived = false; state.uiViewports.clear();
    inlineNodes.clear(); inlinePreview.replaceChildren(); previewPlanKey = ''; previewPlanContentKey = '';
    invalidateGrid(); queueFrame();
  },
  refreshImages() {
    for (const [id, entry] of inlineNodes) {
      if (entry.pictures) { entry.element.remove(); inlineNodes.delete(id); }
    }
    state.inlineSignature = ''; queueInlineRender();
  },
});
calculateGridSize();
queueFrame();

if (window.vimcanvas.testMode) {
  window.__vimcanvasTest = Object.freeze({
    buffer: () => snapshotStore.current,
    presentation: () => ({ mode: state.mode, redrawIncomplete: state.redrawIncomplete, uiRevision: state.uiRevision,
      columns: state.columns, cellWidth: state.cellWidth,
      sourceCursorLine: state.sourceCursorLine, bufferCursorLine: state.buffer?.cursorLine,
      bufferRevision: state.buffer?.uiRevision, layoutPending: state.layoutPending,
      framePending: frameHandle !== null, inlinePending: inlineRequested }),
    metrics: () => ({ ...metrics, parses: documentCache.parseCount - parseBaseline }),
    resetMetrics: () => {
      for (const key of Object.keys(metrics)) metrics[key] = 0;
      parseBaseline = documentCache.parseCount;
    },
    fullPaint: () => { invalidateGrid(); drawGrid(); },
    redraw: processRedraw,
    displaySettings: () => ({ ...displaySettings }),
    applyDisplaySettings: settings => applyDisplaySettings(settings),
  });
}

// Keep direct reference so bundlers do not tree-shake KaTeX's runtime helpers.
void katex;
