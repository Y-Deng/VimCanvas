'use strict';
const guiResult = require('./gui-test-result.cjs');

// Compare unchanged-buffer navigation on real Electron + Neovim, using copies.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.VIMCANVAS_QA_OUTPUT || path.join(root, '../../work/vimcanvas-performance'));
fs.mkdirSync(output, { recursive: true });
const example = fs.readFileSync(path.join(root, 'examples/welcome.md'), 'utf8').replaceAll('\r\n', '\n').trimEnd() + '\n\n';
const fixture = path.join(output, 'navigation.md');
fs.writeFileSync(fixture, example.repeat(Number(process.env.VIMCANVAS_BENCH_COPIES || 200)));
process.env.VIMCANVAS_PROFILE = 'clean';
process.env.VIMCANVAS_START_FILE = fixture;
process.env.VIMCANVAS_TEST_MODE = '1';
app.setPath('userData', guiResult.freshProfile(output));
let done = false;
let targetLine = null;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run(win) {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const wait = async (code, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(code)) return;
      await delay(20);
    }
    throw new Error('Timeout: ' + code);
  };
  await evaluate(`
    window.__perf = { textPayloads: 0, textBytes: 0, snapshots: 0, glyphCalls: 0, backgroundCalls: 0, addedBlocks: 0, errors: [] };
    window.addEventListener('error', e => window.__perf.errors.push(e.message));
    window.addEventListener('unhandledrejection', e => window.__perf.errors.push(String(e.reason)));
    window.vimcanvas.onBuffer(b => {
      window.__perfBuffer = window.__vimcanvasTest.buffer();
      window.__perf.snapshots++;
      if (typeof b.text === 'string') { window.__perf.textPayloads++; window.__perf.textBytes += new TextEncoder().encode(b.text).length; }
    });
    const ctx = document.querySelector('#nvim-canvas').getContext('2d');
    const fillText = ctx.fillText.bind(ctx), fillRect = ctx.fillRect.bind(ctx);
    ctx.fillText = (...args) => { window.__perf.glyphCalls++; return fillText(...args); };
    ctx.fillRect = (...args) => { window.__perf.backgroundCalls++; return fillRect(...args); };
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType === 1 && node.classList.contains('inline-block')) window.__perf.addedBlocks++;
      }
    }).observe(document.querySelector('#inline-preview'), { childList: true });
    window.vimcanvas.refreshBuffer();
  `);
  // Wait until did-finish-load's production zoom initialization has completed.
  // Hosted Windows clamps windows to 1024x768: fit L17 and L29-36 together
  // for the unchanged retention assertions, without changing app defaults.
  if (process.env.CI) win.webContents.setZoomFactor(0.65);
  await wait(`window.__perfBuffer?.text && document.querySelector('.inline-mermaid svg text')`);
  const nvim = require('../main.cjs').getNvimForTest();
  const sourceIsExposed = line => `![...document.querySelectorAll('.inline-block')].some(e => +e.dataset.startLine <= ${line} && +e.dataset.endLine >= ${line})`;
  const moveAndSettle = async line => {
    targetLine = line;
    await nvim.request('nvim_win_set_cursor', [0, [line, 0]]);
    // An IPC callback is not a completed animation frame. Inactive Chromium
    // windows may throttle rAF, so 100 ms after receipt is not a paint barrier.
    await wait(`(() => { const p = window.__vimcanvasTest.presentation();
      return p.sourceCursorLine === ${line - 1} && p.bufferCursorLine === ${line - 1}
        && !p.layoutPending && !p.redrawIncomplete && !p.framePending && !p.inlinePending;
    })()`, 8000);
    assert(await evaluate(sourceIsExposed(line)), 'preview covers cursor after completed frame: L' + line);
    // Counts after a fixed quiet period, not a latency measurement.
    await delay(100);
    assert(await evaluate(sourceIsExposed(line)), 'preview reappeared over cursor: L' + line);
  };
  await nvim.request('nvim_command', ['normal! ggzt']);
  await delay(500);
  for (const line of [3, 5, 7, 9, 17, 19]) {
    await moveAndSettle(line);
  }
  await evaluate(`for (const key of Object.keys(window.__perf)) if (key !== 'errors') window.__perf[key] = 0; window.__vimcanvasTest?.resetMetrics();`);
  const started = Date.now();
  const moves = Array.from({ length: 30 }, (_, i) => [3, 5, 7, 9, 17, 19][i % 6]);
  for (const line of moves) {
    await moveAndSettle(line);
  }
  const result = await evaluate(`({ ...window.__perf, renderer: window.__vimcanvasTest?.metrics(), grid: document.querySelector('#grid-status').textContent })`);
  assert.deepEqual(result.errors, []);
  assert.equal(result.textPayloads, 0, 'unchanged navigation should not transfer full text');
  if (result.renderer) {
    assert.equal(result.renderer.parses, 0);
    assert.equal(result.renderer.domCreates, 0);
    assert.equal(result.renderer.mermaidRenders, 0);
  }
  result.version = require('../package.json').version;
  result.lines = fs.readFileSync(fixture, 'utf8').split('\n').length;
  result.moves = moves.length;
  result.elapsedIncludingFixedWaitsMs = Date.now() - started;
  result.note = 'Real GUI operation counts after warm-up; elapsed includes frame synchronization and fixed waits, NOT input latency or FPS.';
  fs.writeFileSync(path.join(output, 'performance.json'), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(output, 'navigation.png'), (await win.webContents.capturePage()).toPNG());
  console.log(JSON.stringify(result));
  guiResult.pass();
  done = true;
  await nvim.request('nvim_command', ['qa!']).catch(() => {});
}

app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', () => run(win).catch(async error => {
    console.error(error.stack);
    fs.writeFileSync(path.join(output, 'failure.txt'), String(error.stack));
    try {
      const diagnostic = await win.webContents.executeJavaScript(`({ presentation: window.__vimcanvasTest?.presentation(),
        buffer: (() => { const b = window.__vimcanvasTest?.buffer(); return b && { cursorLine: b.cursorLine,
          uiRevision: b.uiRevision, viewport: b.viewport, inlineAllowed: b.inlineAllowed }; })(),
        metrics: window.__vimcanvasTest?.metrics(), errors: window.__perf?.errors,
        overlays: [...document.querySelectorAll('.inline-block')].map(e => ({...e.dataset})) })`);
      fs.writeFileSync(path.join(output, 'failure-state.json'), JSON.stringify({ targetLine, ...diagnostic }, null, 2));
      fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG());
    } catch {}
    done = true;
    guiResult.fail(error);
  }));
});
setTimeout(() => { if (!done) guiResult.fail(new Error('Performance GUI overall timeout')); }, 150000).unref();
require('../main.cjs');
