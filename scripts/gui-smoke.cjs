'use strict';
const guiResult = require('./gui-test-result.cjs');

// Full Electron + native Neovim integration test. Edit only a disposable copy.
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.VIMCANVAS_QA_OUTPUT || path.join(root, 'work/vimcanvas-qa'));
fs.mkdirSync(output, { recursive: true });
fs.cpSync(path.join(root, 'examples/images'), path.join(output, 'images'), { recursive: true });
const original = fs.readFileSync(path.join(root, 'examples/welcome.md'), 'utf8').replaceAll('\r\n', '\n').trimEnd();
const fixture = path.join(output, 'qa-welcome.md');
fs.writeFileSync(fixture, original + '\n');
process.env.VIMCANVAS_START_FILE = fixture;
process.env.VIMCANVAS_PROFILE = 'clean';
process.env.VIMCANVAS_TEST_MODE = '1';
app.setPath('userData', guiResult.freshProfile(output));
const report = [];
const log = message => {
  report.push(message);
  fs.writeFileSync(path.join(output, 'report.txt'), report.join('\n') + '\n');
};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let windowRef;
let completed = false;
let testFailed = false;
const dialogResponses = [];
const dialogCalls = [];
dialog.showMessageBox = async (_win, options) => {
  dialogCalls.push(options);
  return { response: dialogResponses.shift() ?? 2 };
};

async function run(win) {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const waitFor = async (expression, label) => {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) { log('PASS ' + label); return; }
      await delay(40);
    }
    throw new Error('Timeout: ' + label);
  };
  const press = (key, char = key.length === 1) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key });
    if (char) win.webContents.sendInputEvent({ type: 'char', keyCode: key });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key });
  };
  const type = async text => { for (const key of text) { press(key); await delay(15); } };
  const writeFixture = async label => {
    // ':' changes Chromium focus asynchronously. Sending 'w' after an
    // arbitrary 15ms delay can hit the previous input target on a busy Mac.
    // Keep native key injection, but wait for the real mode/focus transition
    // and verify Neovim received the command before submitting it.
    press(':');
    await waitFor(`document.querySelector('#mode-status').textContent === 'COMMAND' && document.activeElement.id === 'ime-input'`, 'write command input ready');
    await type('w');
    const client = require('../main.cjs').getNvimForTest();
    const deadline = Date.now() + 3000;
    let command;
    do { command = await client.request('nvim_eval', ['getcmdline()']); if(command === 'w') break; await delay(20); } while(Date.now() < deadline);
    assert.equal(command, 'w', 'native write command must reach Neovim');
    press('Enter', false);
    await waitFor(`window.__qaBuffer.modified === false && document.querySelector('#mode-status').textContent === 'NORMAL'`, label);
  };
  const go = async line => {
    await type(`${line}gg`);
    await waitFor(`window.__qaBuffer?.cursorLine === ${line - 1}`, 'cursor at line ' + line);
    await waitFor(`![...document.querySelectorAll('.inline-block')].some(e => +e.dataset.startLine <= ${line} && +e.dataset.endLine >= ${line})`, 'source uncovered at line ' + line);
  };
  const screenshot = async name => fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate(`window.__qaModes=[];window.__qaEvents=[];window.__qaErrors=[];window.addEventListener('error',e=>window.__qaErrors.push(e.message)); window.vimcanvas.onRedraw(b => { window.__qaEvents.push(b); const events=b.events||b; window.__qaModes.push(...(typeof events[0]==='string' ? [events] : events).filter(e=>e[0]==='mode_change')); }); window.vimcanvas.onBuffer(() => { window.__qaBuffer = window.__vimcanvasTest.buffer(); }); window.vimcanvas.refreshBuffer();`);
  // Apply after the awaited page setup, not before did-finish-load handlers
  // restore the production zoom. Reset for the later fixed-cell-size test.
  if (process.env.CI) win.webContents.setZoomFactor(0.65);
  await waitFor(`window.__qaBuffer?.text && document.querySelector('#mode-status').textContent === 'NORMAL'`, 'initial real backend + NORMAL');
  await waitFor(`document.querySelector('.inline-mermaid svg text')?.textContent.length > 0`, 'Mermaid visible text labels');
  await evaluate(`document.querySelector('#nvim-canvas').focus()`);
  await go(9);
  await screenshot('01-normal-list-source');
  await go(17);
  await screenshot('02-normal-formula-source');
  await evaluate(`
    window.__retainedMermaid = document.querySelector('.inline-mermaid');
    window.__vimcanvasTest.resetMetrics();
    window.__previewStability = { frames: 0, missing: 0, detachments: 0, active: true };
    window.__previewObserver = new MutationObserver(records => {
      for (const r of records) for (const node of r.removedNodes)
        if (node === window.__retainedMermaid) window.__previewStability.detachments++;
    });
    window.__previewObserver.observe(document.querySelector('#inline-preview'), { childList: true });
    const sample = () => {
      if (!window.__previewStability.active) return;
      window.__previewStability.frames++;
      if (!window.__retainedMermaid.isConnected) window.__previewStability.missing++;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  `);
  await go(19);
  await go(17);
  await delay(100);
  assert(await evaluate(`document.querySelector('.inline-mermaid') === window.__retainedMermaid`));
  assert.equal((await evaluate('window.__vimcanvasTest.metrics()')).parses, 0);
  const stability = await evaluate(`window.__previewStability.active=false; window.__previewObserver.disconnect(); window.__previewStability`);
  assert(stability.frames > 0);
  assert.equal(stability.missing, 0, 'unaffected Mermaid stays visible on every sampled frame');
  assert.equal(stability.detachments, 0, 'navigation never detaches unaffected Mermaid');
  log('PASS frame-by-frame navigation keeps unaffected preview continuously attached');
  log('PASS navigation reuses parsed document and Mermaid DOM');
  assert(await evaluate(`(() => {
    const c=document.querySelector('#nvim-canvas'), ctx=c.getContext('2d');
    const partial=ctx.getImageData(0,0,c.width,c.height).data;
    window.__vimcanvasTest.fullPaint();
    const full=ctx.getImageData(0,0,c.width,c.height).data;
    return partial.every((value,i)=>value===full[i]);
  })()`), 'partial Canvas paint must equal full paint at the current device pixel ratio');
  log('PASS partial Canvas painting matches a full repaint pixel-for-pixel');
  press('i');
  await waitFor(`document.querySelector('#mode-status').textContent === 'INSERT' && document.activeElement.id === 'ime-input'`, 'Insert mode has editable IME focus');
  // Exercise the RC5 popup fix in the core suite without installing an LSP
  // or a native completion plugin. Neovim owns the real completion menu.
  const nvim = require('../main.cjs').getNvimForTest();
  await nvim.request('nvim_command', ['set completeopt=menu,menuone,noselect']);
  await waitFor(`!window.__vimcanvasTest.presentation().framePending && !window.__vimcanvasTest.presentation().inlinePending`, 'Insert preview frame settled');
  await evaluate(`
    const cw=window.__vimcanvasTest.presentation().cellWidth;
    const ch=window.__vimcanvasTest.displaySettings().editorLineHeight;
    window.__completionBlocks=[...document.querySelectorAll('.inline-block')].map(node=>({node,
      left:parseFloat(node.style.left)/cw, right:(parseFloat(node.style.left)+parseFloat(node.style.width))/cw,
      top:parseFloat(node.style.top)/ch, bottom:(parseFloat(node.style.top)+parseFloat(node.style.height))/ch}));
    window.__vimcanvasTest.resetMetrics();
  `);
  await nvim.request('nvim_exec_lua', ["return vim.fn.complete(vim.fn.col('.'), {'alpha_item','beta_item','gamma_item'})", []]);
  await waitFor(`(() => {
    const b=window.__qaBuffer, occ=b?.occlusions||[];
    if (!b?.inlineAllowed || !occ.some(r=>r.kind==='popupmenu')) return false;
    const hit=e=>occ.some(r=>e.left<r.column+r.width && r.column<e.right && e.top<r.row+r.height && r.row<e.bottom);
    const kept=window.__completionBlocks.filter(e=>!hit(e));
    return kept.length>0 && window.__completionBlocks.every(e=>e.node.isConnected===!hit(e));
  })()`, 'real completion keeps unaffected DOM nodes and exposes occluded native cells');
  assert.equal(await nvim.request('nvim_eval', ['pumvisible()']), 1);
  assert.equal(await evaluate('window.__qaBuffer.text'), original);
  await guiResult.settlePage(win);
  await screenshot('02a-completion-local-occlusion');
  await nvim.request('nvim_input', ['<C-e>']);
  await waitFor(`window.__qaBuffer.occlusions.length===0 && window.__completionBlocks.every(e=>e.node.isConnected)`, 'closing completion restores the same rich DOM nodes');
  assert.equal((await evaluate('window.__vimcanvasTest.metrics()')).parses, 0);
  assert.equal((await evaluate('window.__vimcanvasTest.metrics()')).domCreates, 0);
  log('PASS real completion preserves source text, unaffected DOM and parse cache');
  await type('xy');
  await waitFor(`window.__qaBuffer.text.includes('xy')`, 'typed text reaches real buffer');
  press('Enter', false);
  await type('z');
  await waitFor(`window.__qaBuffer.text.includes(${JSON.stringify('\nz')})`, 'new line edit updates buffer');
  await screenshot('03-insert-edit-source');
  press('Escape', false);
  await waitFor(`document.querySelector('#mode-status').textContent === 'NORMAL' && document.activeElement.id === 'nvim-canvas'`, 'Escape restores Normal canvas focus');
  press('u');
  await waitFor(`window.__qaBuffer.text === ${JSON.stringify(original)}`, 'undo restores entire buffer');
  await go(22);
  await screenshot('04-block-formula-source');
  await go(27);
  await waitFor(`!!document.querySelector('.inline-math .katex')`, 'formula re-renders after leaving');
  await go(30);
  await waitFor(`!document.querySelector('.inline-mermaid')`, 'Mermaid source revealed');
  await go(17);
  await waitFor(`document.querySelector('.inline-mermaid svg text')?.textContent.length > 0`, 'Mermaid re-renders after leaving');
  await go(44);
  // The CI zoom may fit line 44 without scrolling. Exercise an actual native
  // scroll command instead of assuming a particular screen height.
  await type('zt');
  await waitFor(`window.__qaBuffer.viewport.topLine > 0`, 'scroll updates actual viewport');
  await waitFor(`![...document.querySelectorAll('.inline-block')].some(e => parseFloat(e.style.top) < 0)`, 'scroll overlays stay inside viewport');
  await screenshot('05-scrolled-table-source');
  await go(9);
  press('i'); press('q'); press('Escape', false); press('u');
  await waitFor(`window.__qaBuffer.text === ${JSON.stringify(original)} && document.querySelector('#mode-status').textContent === 'NORMAL'`, 'rapid i / type / Escape / undo round trip');
  await go(17);
  await screenshot('06-final-formula-source');
  press('v');
  await waitFor(`document.querySelector('#mode-status').textContent === 'VISUAL' && !document.querySelector('.inline-block')`, 'Visual selection uses unobscured native grid');
  press('j');
  press('Escape', false);
  await waitFor(`document.querySelector('#mode-status').textContent === 'NORMAL' && !!document.querySelector('.inline-block')`, 'leaving Visual restores inline rendering');
  await type(':vsplit'); press('Enter', false);
  await waitFor(`window.__qaBuffer.inlineAllowed === false && !document.querySelector('.inline-block')`, 'split windows keep native grids visible');
  await type(':only'); press('Enter', false);
  await waitFor(`window.__qaBuffer.inlineAllowed === true && !!document.querySelector('.inline-block')`, 'single window restores inline rendering');
  await type(':echo 42');
  await waitFor(`document.querySelector('#mode-status').textContent === 'COMMAND'`, 'command mode entered');
  await delay(150);
  await waitFor(`document.querySelector('#cursor-overlay').getBoundingClientRect().top >= document.querySelector('#nvim-canvas').getBoundingClientRect().bottom - 38`, 'command cursor remains on command line after snapshot');
  await screenshot('08-command-cursor');
  press('Escape', false);
  await waitFor(`document.querySelector('#mode-status').textContent === 'NORMAL'`, 'command Escape restores Normal');
  win.webContents.setZoomFactor(1);
  const wideColumns = await evaluate('window.__vimcanvasTest.presentation().columns');
  win.setSize(1000, 700);
  await waitFor(`(() => {
    const canvas = document.querySelector('#canvas-shell');
    const columns = Number(document.querySelector('#grid-status').textContent.split(' ')[0]);
    return columns < ${wideColumns} && columns === Math.floor(canvas.clientWidth / window.__vimcanvasTest.presentation().cellWidth);
  })()`, 'narrow window resized');
  await go(1);
  await go(17);
  await waitFor(`window.__qaBuffer.lineLayout.some(l => l.endRow-l.row > 1)`, 'wrapped source lines measured by Neovim');
  await waitFor(`[...document.querySelectorAll('.inline-block')].every(e => { const p=window.__qaBuffer.lineLayout.find(l=>l.line===+e.dataset.startLine-1);return p && parseFloat(e.style.top)===p.row*19; })`, 'overlays align to real wrapped screen rows');
  await screenshot('07-narrow-wrapped-source');
  press('i');
  await waitFor(`document.activeElement.id === 'ime-input'`, 'Chinese text input focus');
  win.webContents.insertText('中文测试');
  await waitFor(`window.__qaBuffer.text.includes('中文测试')`, 'Chinese text committed to real buffer');
  press('Escape', false);
  await waitFor(`document.querySelector('#mode-status').textContent === 'NORMAL'`, 'Normal after Chinese input');
  await writeFixture('write command clears modified state');
  assert(fs.readFileSync(fixture, 'utf8').includes('中文测试'));
  log('PASS saved Chinese content verified on disk');
  press('u');
  await waitFor(`window.__qaBuffer.text === ${JSON.stringify(original)}`, 'undo Chinese insertion');
  await writeFixture('restore test fixture');
  assert.equal(fs.readFileSync(fixture,'utf8'), original+'\n', 'restored file must also match on disk');
  fs.writeFileSync(path.join(output, 'events.json'), JSON.stringify(await evaluate(`({events:window.__qaEvents,errors:window.__qaErrors})`), null, 2));
  const pixels = await evaluate(`(() => {const c=document.querySelector('#nvim-canvas'); return {width:c.width,height:c.height};})()`);
  assert(pixels.width > 0 && pixels.height > 0);
  assert.deepEqual(await evaluate('window.__qaErrors'), [], 'No renderer errors');
  press('i'); await delay(80); await type('close-test'); press('Escape', false);
  await waitFor(`window.__qaBuffer.modified === true`, 'dirty buffer before close');
  dialogResponses.push(2);
  win.close();
  const deadline = Date.now() + 3000;
  while (!dialogCalls.length && Date.now() < deadline) await delay(40);
  assert(dialogCalls.length && !win.isDestroyed(), 'Cancel preserves editor');
  assert.equal(fs.readFileSync(fixture, 'utf8').trimEnd(), original);
  log('PASS cancel closing preserves unsaved buffer');
  await delay(80);
  dialogResponses.push(0);
  win.once('closed', () => {
    try {
      assert(fs.readFileSync(fixture, 'utf8').includes('close-test'));
      log('PASS save-and-close verified on disk');
      log('PASS all full-GUI checks');
      guiResult.pass();
    } catch (error) { testFailed = true; log('FAIL ' + error.message); }
    completed = true;
  });
  win.close();
}

app.on('browser-window-created', (_event, win) => {
  windowRef = win;
  win.webContents.once('did-finish-load', () => {
    run(win).catch(async error => {
      testFailed = true;
      log('FAIL ' + (error.stack || error));
      process.stderr.write(String(error.stack || error) + '\n');
      try { log('STATE ' + JSON.stringify(await win.webContents.executeJavaScript(`({buffer:window.__qaBuffer, modeChanges:window.__qaModes, mode:document.querySelector('#mode-status').textContent, focus:document.activeElement.id})`))); } catch {}
      try { fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG()); } catch {}
      completed = true;
      await win.webContents.executeJavaScript(`window.vimcanvas.input('<Esc>:qa!<CR>')`).catch(() => {});
    });
  });
});
setTimeout(() => {
  if (completed) return;
  testFailed = true;
  log('FAIL timed out after 60 seconds');
  windowRef?.webContents.executeJavaScript(`window.vimcanvas.input('<Esc>:qa!<CR>')`).catch(() => app.exit(1));
}, 60000).unref();
app.on('will-quit', () => { if (testFailed) app.exit(1); });
require('../main.cjs');
