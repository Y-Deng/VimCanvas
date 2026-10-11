'use strict';

// Compare unchanged-buffer navigation on real Electron + Neovim, using copies.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.LAZYWEB_QA_OUTPUT || path.join(root, '../../work/lazyweb-performance'));
fs.mkdirSync(output, { recursive: true });
const example = fs.readFileSync(path.join(root, 'examples/welcome.md'), 'utf8').replaceAll('\r\n', '\n').trimEnd() + '\n\n';
const fixture = path.join(output, 'navigation.md');
fs.writeFileSync(fixture, example.repeat(Number(process.env.LAZYWEB_BENCH_COPIES || 200)));
process.env.LAZYWEB_PROFILE = 'clean';
process.env.LAZYWEB_START_FILE = fixture;
process.env.LAZYWEB_TEST_MODE = '1';
app.setPath('userData', path.join(output, 'profile'));
let done = false;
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
    window.lazyweb.onBuffer(b => {
      window.__perfBuffer = { ...window.__perfBuffer, ...b };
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
    window.lazyweb.refreshBuffer();
  `);
  await wait(`window.__perfBuffer?.text && document.querySelector('.inline-mermaid svg text')`);
  const nvim = require('../main.cjs').getNvimForTest();
  await nvim.request('nvim_command', ['normal! ggzt']);
  await delay(500);
  for (const line of [3, 5, 7, 9, 17, 19]) {
    await nvim.request('nvim_win_set_cursor', [0, [line, 0]]);
    await wait(`window.__perfBuffer.cursorLine === ${line - 1}`);
    await delay(100);
  }
  await evaluate(`for (const key of Object.keys(window.__perf)) if (key !== 'errors') window.__perf[key] = 0; window.__lazywebTest?.resetMetrics();`);
  const started = Date.now();
  const moves = Array.from({ length: 30 }, (_, i) => [3, 5, 7, 9, 17, 19][i % 6]);
  for (const line of moves) {
    await nvim.request('nvim_win_set_cursor', [0, [line, 0]]);
    await wait(`window.__perfBuffer.cursorLine === ${line - 1}`);
    // Fixed quiet period makes baseline/optimized counters comparable; not an input-latency test.
    await delay(100);
    assert(await evaluate(`![...document.querySelectorAll('.inline-block')].some(e => +e.dataset.startLine <= ${line} && +e.dataset.endLine >= ${line})`));
  }
  const result = await evaluate(`({ ...window.__perf, renderer: window.__lazywebTest?.metrics(), grid: document.querySelector('#grid-status').textContent })`);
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
  result.note = 'Real GUI operation counts after warm-up; elapsed includes fixed waits and is NOT input latency or FPS.';
  fs.writeFileSync(path.join(output, 'performance.json'), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(output, 'navigation.png'), (await win.webContents.capturePage()).toPNG());
  console.log(JSON.stringify(result));
  done = true;
  await nvim.request('nvim_command', ['qa!']).catch(() => {});
}

app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', () => run(win).catch(error => {
    console.error(error.stack);
    fs.writeFileSync(path.join(output, 'failure.txt'), String(error.stack));
    done = true;
    app.exit(1);
  }));
});
setTimeout(() => { if (!done) app.exit(1); }, 60000).unref();
require('../main.cjs');
