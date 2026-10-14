'use strict';
const guiResult = require('./gui-test-result.cjs');
// Real Electron keyboard + layout smoke test. Only a disposable buffer is used.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
const output = process.env.VIMCANVAS_QA_OUTPUT || fs.mkdtempSync(path.join(root, 'work/zoom-gui-'));
fs.mkdirSync(output, { recursive: true });
const fixture = path.join(output, 'zoom.md');
fs.writeFileSync(fixture, '# Zoom 测试\n\nText $E=mc^2$\n\nEdit here\n');
process.env.VIMCANVAS_START_FILE = fixture;
process.env.VIMCANVAS_PROFILE = 'clean';
process.env.VIMCANVAS_TEST_MODE = '1';
app.setPath('userData', guiResult.freshProfile(output));
const log = text => fs.appendFileSync(path.join(output, 'report.txt'), text + '\n');
log('START real Electron zoom test');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let win, complete = false, failed = false;
async function run() {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const until = async (check, label) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) { if (await check()) return; await delay(30); }
    throw new Error('Timeout: ' + label);
  };
  await until(() => evaluate("document.querySelector('#connection-status').dataset.level==='ready'"), 'backend ready');
  const client = require('../main.cjs').getNvimForTest();
  const snapshot = () => client.request('nvim_exec_lua', [
    'return {vim.api.nvim_buf_get_changedtick(0), vim.api.nvim_win_get_cursor(0), vim.api.nvim_get_mode().mode}', []]);
  const metrics = () => evaluate(`(() => {
    const c=document.querySelector('#nvim-canvas');
    return {dpr:devicePixelRatio,pixels:c.width,css:c.clientWidth,
      grid:document.querySelector('#grid-status').textContent,
      header:document.querySelector('.topbar').getBoundingClientRect().height};
  })()`);
  const shortcut = key => {
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: key, modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
  };
  win.show(); win.focus();
  await evaluate("document.querySelector('#nvim-canvas').focus()");
  const baseline = await metrics();
  for (const mode of ['n', 'i']) {
    if (mode === 'i') await client.request('nvim_input', ['i']);
    await until(async () => (await client.request('nvim_get_mode', [])).mode === mode, mode);
    await until(() => evaluate(`document.activeElement.id===${JSON.stringify(mode === 'i' ? 'ime-input' : 'nvim-canvas')}`), 'focus for ' + mode);
    const before = await snapshot();
    shortcut('=');
    await until(() => evaluate("document.querySelector('#zoom-status').textContent==='110%'"), 'zoom in');
    await until(async () => (await metrics()).grid !== baseline.grid, 'grid resized');
    // Zoom status, CSS layout and the requestAnimationFrame that reallocates
    // Canvas backing pixels are separate browser phases. Do not sample the
    // transient frame between layout and drawGrid; keep the exact assertion.
    await until(async () => {
      const current = await metrics();
      return current.pixels === Math.floor(current.css * current.dpr);
    }, 'canvas backing pixels settled');
    const zoomed = await metrics();
    assert(Math.abs(zoomed.dpr / baseline.dpr - 1.1) < .01);
    assert.equal(zoomed.pixels, Math.floor(zoomed.css * zoomed.dpr));
    assert(Math.abs(zoomed.header - baseline.header) < 1, 'header remains in CSS pixels: browser scales the entire page');
    assert.deepEqual(await snapshot(), before, 'shortcut edited text, moved cursor or changed mode');
    fs.writeFileSync(path.join(output, mode + '-110.png'), (await win.webContents.capturePage()).toPNG());
    shortcut('-');
    await until(() => evaluate("document.querySelector('#zoom-status').textContent==='100%'"), 'zoom out');
    shortcut('='); shortcut('0');
    await until(async () => win.webContents.getZoomFactor() === 1 && (await metrics()).grid === baseline.grid, 'reset');
    assert.deepEqual(await snapshot(), before);
    log(`PASS native shortcuts in ${mode}: page zoom, DPR, grid, buffer/cursor/mode unchanged`);
  }
  await client.request('nvim_input', ['<Esc>']);
  await client.request('nvim_win_set_cursor', [0, [5, 0]]);
  await until(() => evaluate("!!document.querySelector('.inline-preview .katex')"), 'formula after reset');
  assert.equal(fs.readFileSync(fixture, 'utf8'), '# Zoom 测试\n\nText $E=mc^2$\n\nEdit here\n');
  log('PASS real Electron zoom suite complete');
  guiResult.pass();
}
app.on('browser-window-created', (_event, created) => {
  win = created;
  win.webContents.once('did-finish-load', () => {
    run().catch(error => { failed = true; log('FAIL ' + error.stack); }).finally(() => {
      complete = true; win.destroy(); app.quit();
    });
  });
});
setTimeout(() => {
  if (complete) return;
  failed = true; log('FAIL test timed out'); complete = true;
  win?.destroy(); app.quit();
}, 30000).unref();
app.on('will-quit', () => { if (failed || !complete) app.exit(1); });
require('../main.cjs');
