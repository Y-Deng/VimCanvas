'use strict';
const result = require('./gui-test-result.cjs');
result.keepAlive();
const { app, BrowserWindow, Menu, dialog, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
if (process.platform !== 'darwin') throw new Error('This suite requires a native macOS desktop');
const root = path.resolve(__dirname, '..');
const output = process.env.VIMCANVAS_QA_OUTPUT || fs.mkdtempSync(path.join(root, 'work/macos-gui-'));
fs.mkdirSync(output, { recursive: true });
const cold = path.join(output, '冷启动 file.md'), hot = path.join(output, '热启动 file.tex');
fs.writeFileSync(cold, '# Cold\n\n紧邻公式的前句\n$$\nx^2\n$$\nTail\n');
fs.writeFileSync(hot, '\\section{Hot}\n\nTail\n');
process.env.VIMCANVAS_PROFILE = 'lazyvim';
process.env.VIMCANVAS_TEST_MODE = '1';
app.setPath('userData', result.freshProfile(output));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = text => fs.appendFileSync(path.join(output, 'report.txt'), text + '\n');
const until = async (fn, label) => {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) { if (await fn()) return; await delay(40); }
  throw new Error('Timeout: ' + label);
};
let win, complete = false;
const dialogs = [], responses = [];
dialog.showMessageBox = async (_win, options) => {
  dialogs.push(options);
  assert(responses.length, 'Unexpected dialog: ' + JSON.stringify(options));
  return { response: responses.shift() };
};
const main = require('../main.cjs');
// This event is deliberately sent before app.whenReady resolves.
app.emit('open-file', { preventDefault() {} }, cold);
const client = () => main.getNvimForTest();
const lua = (code, args = []) => client().request('nvim_exec_lua', [code, args]);
const evaluate = code => win.webContents.executeJavaScript(code);
const ready = async filename => {
  await until(() => {
    win = BrowserWindow.getAllWindows()[0];
    return win && !win.isDestroyed() && !win.webContents.isLoading();
  }, 'window created');
  await until(() => evaluate(`window.__vimcanvasTest?.buffer()?.filePath === ${JSON.stringify(filename)} && document.querySelector('#connection-status').dataset.level === 'ready'`), 'backend document ' + filename);
  win.show(); win.focus();
};
const press = (keyCode, modifiers = []) => {
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers });
};
function menu(label) {
  const find = items => {
    for (const item of items) { if (item.label === label) return item; if (item.submenu) { const found = find(item.submenu.items); if (found) return found; } }
  };
  const item = find(Menu.getApplicationMenu().items);
  assert(item, 'Missing menu: ' + label); return item;
}
async function run() {
  const savedClipboard = await clipboard.readText();
  try {
    await ready(cold);
    assert.equal(await lua('return LazyVim ~= nil'), true);
    assert.equal(await lua('return LazyVim.config.news.lazyvim'), false);
    assert.equal(menu('保存').accelerator, 'CommandOrControl+S');
    assert.equal(menu('复制选区').accelerator, 'Cmd+C');
    await until(() => evaluate("!!document.querySelector('.inline-math .katex-display')"), 'display formula adjacent to paragraph');
    assert.equal(await lua('return table.concat(vim.api.nvim_buf_get_lines(0,0,-1,true),"\\n")'), fs.readFileSync(cold, 'utf8').trimEnd());
    log('PASS early open-file queue, native LazyVim, macOS menu and first-document focus');
    log('PASS adjacent paragraph/display formula in Chromium without changing source');

    app.emit('open-file', { preventDefault() {} }, hot);
    await ready(hot);
    app.emit('open-file', { preventDefault() {} }, cold);
    await ready(cold);
    const directory = path.join(output, '项目 with spaces');
    fs.mkdirSync(directory);
    app.emit('second-instance', {}, [process.execPath, '.', directory], root);
    await until(async () => await lua('return vim.fn.getcwd()') === directory, 'folder forwarded to native backend');
    await lua("if Snacks.picker then Snacks.picker.get({source='explorer'})[1]:close() end");
    app.emit('open-file', { preventDefault() {} }, cold);
    await ready(cold);
    await until(async () => await lua("return #vim.api.nvim_list_wins() == 1 and vim.api.nvim_get_mode().mode == 'n'"), 'Explorer fully closed');
    log('PASS hot open-file, Unicode/space paths and command-line project folder forwarding');

    await lua("vim.api.nvim_buf_set_lines(0,0,-1,true,{'one','two'}); vim.api.nvim_win_set_cursor(0,{1,0})");
    await evaluate("document.querySelector('#nvim-canvas').focus()");
    press('s', ['meta']);
    await until(() => fs.readFileSync(cold, 'utf8') === 'one\ntwo\n', 'native Cmd+S');
    // Wait for the asynchronous save/menu action before issuing editor input.
    await evaluate('window.vimcanvas.desktop("state")');
    press('a', ['meta']);
    await until(async () => (await client().request('nvim_get_mode', [])).mode === 'V', 'Visual selection');
    press('c', ['meta']);
    await until(async () => await clipboard.readText() === 'one\ntwo\n', 'native Cmd+C');
    await client().request('nvim_input', ['<Esc>G$o']);
    await until(async () => (await client().request('nvim_get_mode', [])).mode === 'i', 'Insert mode');
    await clipboard.writeText('粘贴 exactly once');
    press('v', ['meta']);
    await until(async () => (await lua('return table.concat(vim.api.nvim_buf_get_lines(0,0,-1,true),"\\n")')).includes('粘贴 exactly once'), 'native Cmd+V');
    await delay(150);
    const text = await lua('return table.concat(vim.api.nvim_buf_get_lines(0,0,-1,true),"\\n")');
    assert.equal(text.split('粘贴 exactly once').length, 2, 'paste was duplicated');
    press('a', ['control']);
    await client().request('nvim_input', ['<Esc>']);
    log('PASS native Cmd+S/C/V, real Visual clipboard, one paste and preserved Ctrl input');

    await evaluate("document.querySelector('#settings-button').click(); document.querySelector('#editor-font-family').focus()");
    menu('全选').click();
    await until(() => evaluate("(() => {const e=document.querySelector('#editor-font-family');return e.selectionStart===0 && e.selectionEnd===e.value.length})()"), 'settings select all');
    await clipboard.writeText('Menlo'); menu('粘贴').click();
    await until(() => evaluate("document.querySelector('#editor-font-family').value==='Menlo'"), 'settings paste');
    await evaluate("document.querySelector('#display-settings-dialog').close()");
    assert.equal(await lua('return table.concat(vim.api.nvim_buf_get_lines(0,0,-1,true),"\\n")'), text, 'settings edited the Neovim buffer');
    log('PASS focused settings input gets native text editing without Neovim input');

    await lua("local b=vim.api.nvim_create_buf(true,false);vim.api.nvim_buf_set_lines(b,0,-1,true,{'second unsaved'});vim.api.nvim_set_current_buf(b)");
    responses.push(2); app.quit();
    await until(() => dialogs.length === 1, 'quit confirmation');
    assert(dialogs[0].detail.includes(cold) && dialogs[0].detail.includes('[No Name]'), 'all unsaved buffers listed');
    await delay(100); assert(!win.isDestroyed()); assert(client().rpcSession.connected);
    const previous = client(), pid = await lua('return vim.fn.getpid()');
    responses.push(1); win.close();
    await until(() => BrowserWindow.getAllWindows().length === 0, 'red close');
    await until(() => { try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; } }, 'backend exited after close');
    await assert.rejects(previous.request('nvim_get_mode', []), /NVIM_DISCONNECTED/);
    app.emit('activate');
    await ready(path.join(root, 'examples/welcome.md'));
    await lua("vim.api.nvim_buf_set_lines(0,0,1,true,{'reopen must prompt again'})");
    responses.push(2); win.close();
    await until(() => dialogs.length === 3, 'fresh close approval after Dock reopen');
    assert(!win.isDestroyed());
    responses.push(1); win.close();
    await until(() => BrowserWindow.getAllWindows().length === 0, 'second close');
    app.emit('open-file', { preventDefault() {} }, hot);
    await ready(hot);
    await evaluate('document.fonts.ready');
    await delay(150);
    fs.writeFileSync(path.join(output, 'reopened.png'), (await win.webContents.capturePage()).toPNG());
    log('PASS multi-buffer quit cancellation, red close process cleanup, Dock reopen, fresh close guard and open-file without windows');
    log('NOTE Finder/Dock events here are emitted through Electron; physical Finder delivery and real IME are separate acceptance items.');
    complete = true; result.pass();
  } finally { await clipboard.writeText(savedClipboard); }
  press('q', ['meta']);
  setTimeout(() => result.fail(new Error('Native Command-Q did not exit')), 5000).unref();
}
app.whenReady().then(run).catch(async error => {
  log(error.stack);
  try {
    log(JSON.stringify(await lua("local windows={}; for _,w in ipairs(vim.api.nvim_list_wins()) do windows[#windows+1]={id=w,ft=vim.bo[vim.api.nvim_win_get_buf(w)].filetype} end; return {mode=vim.fn.mode(),file=vim.api.nvim_buf_get_name(0),windows=windows,messages=vim.fn.execute('messages')}")));
    fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG());
  } catch {}
  result.fail(error);
});
setTimeout(() => { if (!complete) result.fail(new Error('macOS GUI watchdog')); }, 90000).unref();
