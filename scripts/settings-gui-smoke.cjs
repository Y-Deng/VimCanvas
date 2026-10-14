'use strict';
const guiResult = require('./gui-test-result.cjs');
// Real Electron modal/settings smoke test. Uses a disposable profile and file.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
const output = process.env.VIMCANVAS_QA_OUTPUT || fs.mkdtempSync(path.join(root, 'work/settings-gui-'));
fs.mkdirSync(output, { recursive: true });
const fixture = path.join(output, 'settings.md');
fs.writeFileSync(fixture, '# 字体测试\n\nText $E=mc^2$\n\nEdit here\n');
process.env.VIMCANVAS_START_FILE = fixture;
process.env.VIMCANVAS_PROFILE = 'clean';
process.env.VIMCANVAS_TEST_MODE = '1';
app.setPath('userData', guiResult.freshProfile(output));
const report = path.join(output, 'report.txt');
const log = text => fs.appendFileSync(report, text + '\n');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let win, complete = false, failed = false;

async function run() {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const until = async (check, label) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) { if (await check()) return; await delay(40); }
    throw new Error('Timeout: ' + label);
  };
  await until(() => evaluate("document.querySelector('#connection-status').dataset.level==='ready'"), 'backend ready');
  win.show(); win.focus();
  await evaluate("document.querySelector('#settings-button').click()");
  assert(await evaluate("document.querySelector('#display-settings-dialog').open"));
  assert.equal(await evaluate("document.querySelector('#editor-font-size').value"), '14');

  const beforeGrid = await evaluate("document.querySelector('#grid-status').textContent");
  await evaluate(`(() => {
    const set=(id,value)=>{const e=document.querySelector(id);e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));};
    set('#editor-font-family','Consolas');
    set('#editor-font-size','18');
    set('#editor-line-height','25');
    set('#preview-font-family','Microsoft YaHei UI');
    set('#preview-font-size','16');
  })()`);
  await until(() => evaluate("window.__vimcanvasTest.displaySettings().editorFontSize===18"), 'live settings');
  await until(() => evaluate(`document.querySelector('#grid-status').textContent!==${JSON.stringify(beforeGrid)}`), 'grid resize');
  assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--preview-font-size').trim()"), '16px');
  await evaluate("document.querySelector('#display-settings-form').requestSubmit(document.querySelector('#settings-save'))");
  await until(() => evaluate("!document.querySelector('#display-settings-dialog').open"), 'dialog saved');
  const stored = await evaluate("JSON.parse(localStorage.getItem('vimcanvas.display-settings.v1'))");
  assert.equal(stored.editorFontFamily, 'Consolas');
  assert.equal(stored.editorFontSize, 18);
  assert.equal(stored.previewFontSize, 16);

  await evaluate("document.querySelector('#settings-button').click()");
  assert.equal(await evaluate("document.querySelector('#editor-font-family').value"), 'Consolas');
  fs.writeFileSync(path.join(output, 'settings-dialog.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate("document.querySelector('.settings-close').click()");
  log('PASS real settings dialog, live Canvas/grid update, persistence and screenshot');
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
