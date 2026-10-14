'use strict';
const guiResult = require('./gui-test-result.cjs');
const { app, dialog, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = process.env.VIMCANVAS_QA_OUTPUT || fs.mkdtempSync(path.join(root, 'work/desktop-gui-'));
fs.mkdirSync(output, { recursive: true });
const fixture = path.join(output, '中文 file.md');
fs.writeFileSync(fixture, '# Test\n\nText with $E=mc^2$\n\nEdit here\n');
process.env.VIMCANVAS_TEST_MODE = '1'; process.env.VIMCANVAS_PROFILE = 'clean'; process.env.VIMCANVAS_START_FILE = fixture;
app.setPath('userData', guiResult.freshProfile(output));
const log = text => fs.appendFileSync(path.join(output, 'report.txt'), text + '\n');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let complete = false;
dialog.showMessageBox = async () => ({ response: 0 });
dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(output, 'saved.md') });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fixture] });
async function run(win) {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const until = async predicate => {
    for (let i = 0; i < 200; i++) { if (await predicate()) return; await delay(40); }
    throw new Error('Desktop GUI timeout');
  };
  await until(() => evaluate('window.__vimcanvasTest?.buffer()?.text?.includes("Edit here")'));
  await evaluate('document.querySelector("#home-button").click()');
  assert(await evaluate('document.querySelector("#home-dialog").open'));
  await require('../main.cjs').getNvimForTest().request('nvim_input', ['j']);
  await delay(100);
  assert(await evaluate('document.activeElement.id !== "nvim-canvas"'), 'redraw cannot steal focus from home');
  fs.writeFileSync(path.join(output, 'home.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate('document.querySelector("#home-close").click()');
  let result = await evaluate('window.vimcanvas.desktop("open-file")'); assert(result.ok);
  result = await evaluate('window.vimcanvas.desktop("new")'); assert(result.ok);
  await clipboard.writeText('Paste 中文\nsecond line');
  result = await evaluate('window.vimcanvas.desktop("paste")'); assert(result.ok, result.message);
  const nvim = require('../main.cjs').getNvimForTest();
  await until(async () => (await nvim.request('nvim_buf_get_lines', [0, 0, -1, true])).join('\n').includes('Paste 中文'));
  result = await evaluate('window.vimcanvas.desktop("save")'); assert(result.ok, result.message);
  assert(fs.readFileSync(path.join(output, 'saved.md'), 'utf8').includes('Paste 中文'));
  await nvim.request('nvim_buf_set_lines', [0, 0, 1, true, ['recover after crash']]);
  await delay(700);
  await nvim.request('nvim_exec_lua', ['vim.schedule(function() os.exit(7) end)', []]).catch(() => {});
  await until(() => evaluate('document.querySelector("#connection-status").dataset.level === "error"'));
  result = await evaluate('window.vimcanvas.desktop("reconnect")'); assert(result.ok, result.message);
  await assert.rejects(nvim.request('nvim_get_mode', []), /NVIM_DISCONNECTED/, 'retired client must not write into a dead pipe');
  await until(() => evaluate('window.__vimcanvasTest?.buffer()?.text?.includes("recover after crash")'));
  assert(!fs.readFileSync(path.join(output, 'saved.md'), 'utf8').includes('recover after crash'));
  result = await evaluate('window.vimcanvas.desktop("diagnostics")'); assert(result.ok);
  assert(!(await clipboard.readText()).includes('recover after crash'));
  log('PASS home/modal focus, file action IPC, native-dialog adapters, system paste, save and backend-crash recovery');
  fs.writeFileSync(path.join(output, 'recovered.png'), (await win.webContents.capturePage()).toPNG());
  complete = true;
  guiResult.pass();
  const last = require('../main.cjs').getNvimForTest();
  await Promise.allSettled([last.request('nvim_command', ['qa!']),
    ...Array.from({ length: 16 }, () => last.request('nvim_get_mode', []))]);
}
app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', () => run(win).catch(error => {
    log(error.stack); process.exitCode = 1; app.exit(1);
  }));
});
process.on('exit', () => { if (!complete) { log('FAIL incomplete desktop GUI test'); process.exitCode = 1; } });
setTimeout(() => { if (!complete) { log('FAIL GUI watchdog'); app.exit(1); } }, 45000).unref();
require('../main.cjs');
