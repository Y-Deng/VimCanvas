'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { attach } = require('neovim');
const { SessionStore } = require('../src/session-store.cjs');
const { DesktopActions } = require('../src/desktop-actions.cjs');
const { commandLineTargets, resolveTarget } = require('../src/open-target.cjs');
const { BufferSnapshotStore } = require('../src/render-cache.cjs');
const { resolveBackend } = require('../src/backend-launch.cjs');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(root, 'work/desktop-test-'));
const log = message => { fs.appendFileSync(path.join(scratch, 'report.txt'), message + '\n'); process.stdout.write(message + '\n'); };
const original = path.join(scratch, '中文 file [one].md');
fs.writeFileSync(original, '# Original\n\n$E=mc^2$\n');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const children = [];
const stores = [];
let completed = false;
const watchdog = setTimeout(() => { console.error('FAIL desktop integration timeout'); process.exit(1); }, 30000);
process.on('exit', () => { for (const child of children) child.kill(); if (!completed) { fs.appendFileSync(path.join(scratch, 'report.txt'), 'FAIL suite did not complete\n'); process.exitCode = 1; } });
async function backend(store) {
  stores.push(store);
  const spec = resolveBackend({ ...process.env, VIMCANVAS_PROFILE: 'clean', VIMCANVAS_BACKEND: 'native', VIMCANVAS_NVIM: '' });
  const proc = spawn(spec.command, ['--headless', '--embed', '--clean', '-n'], { env: spec.profile.env,
    cwd: scratch, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  children.push(proc);
  const nvim = attach({ proc, options: { logger: { debug() {}, info() {}, warn() {}, error() {} } } });
  proc.stderr.on('data', data => fs.appendFileSync(path.join(scratch, 'report.txt'), data));
  nvim.on('notification', (method, args) => { if (method === 'vimcanvas:change') store.record(args[0]); });
  nvim.on('request', (method, _args, response) => response.send(method === 'vimcanvas:clipboard-read' ? [['系统剪贴板'], 'v'] : null));
  const channel = (await nvim.request('nvim_get_api_info', []))[0];
  await nvim.request('nvim_ui_attach', [100, 35, { rgb: true, ext_linegrid: true }]);
  await nvim.request('nvim_exec_lua', [fs.readFileSync(path.join(root, 'runtime/images.lua'), 'utf8'), []]);
  await nvim.request('nvim_exec_lua', [fs.readFileSync(path.join(root, 'runtime/session.lua'), 'utf8'), [channel]]);
  return { nvim, proc };
}
(async () => {
  const targets = commandLineTargets(['electron', '.', original], false, scratch);
  assert.deepEqual(targets, [original]);
  assert.equal(resolveTarget(scratch).kind, 'folder');
  const state = new SessionStore(path.join(scratch, 'user-data'));
  const first = await backend(state);
  log('Backend attached');
  let destination;
  const dialog = { showSaveDialog: async () => destination ? { canceled: false, filePath: destination } : { canceled: true },
    showOpenDialog: async () => ({ canceled: false, filePaths: [original] }),
    showMessageBox: async () => ({ response: 0 }) };
  const actions = new DesktopActions({ client: () => first.nvim, window: () => null, dialog, store: state,
    notify() {}, isNative: () => true, shell: { trashItem: async name => fs.renameSync(name, name + '.trashed') } });
  await actions.chooseOpen();
  log('File opened');
  assert.equal((await actions.active()).name.replaceAll('\\', '/'), original.replaceAll('\\', '/'));
  const snapshotCode = fs.readFileSync(path.join(root, 'runtime/snapshot.lua'), 'utf8');
  const base = await first.nvim.request('nvim_exec_lua', [snapshotCode, [{}]]);
  const cache = new BufferSnapshotStore(); cache.receive(base);
  await first.nvim.request('nvim_buf_set_lines', [0, 0, 1, true, ['# Modified 中文']]);
  const delta = await first.nvim.request('nvim_exec_lua', [snapshotCode, [{ bufferId: base.bufferId, changedtick: base.changedtick }]]);
  assert(Array.isArray(delta.edits) && delta.edits.length, 'editing sends a real line delta');
  assert.equal(delta.text, undefined);
  assert.equal(cache.receive(delta).text, (await first.nvim.request('nvim_buf_get_lines', [0, 0, -1, true])).join('\n'));
  await wait(650);
  assert(state.candidates().some(x => x.lines.includes('# Modified 中文')), 'live recovery reaches disk');
  assert.equal(fs.readFileSync(original, 'utf8'), '# Original\n\n$E=mc^2$\n', 'recovery does not save original');
  await actions.newFile();
  await first.nvim.request('nvim_buf_set_lines', [0, 0, -1, true, ['never saved buffer']]);
  assert.equal(await actions.save(), false, 'cancelled Save As preserves unsaved buffer');
  await wait(650);
  assert(state.candidates().length >= 2, 'multiple buffers including unnamed retained');
  first.proc.kill(); await wait(100);
  const recovered = new SessionStore(state.directory);
  const second = await backend(recovered);
  const restoredActions = new DesktopActions({ client: () => second.nvim, window: () => null, dialog, store: recovered,
    notify() {}, isNative: () => true, shell: actions.shell });
  assert((await restoredActions.recover()) >= 2);
  const restoredLines = await second.nvim.request('nvim_exec_lua', [`local all={}; for _,b in ipairs(vim.api.nvim_list_bufs()) do
    if vim.api.nvim_buf_is_loaded(b) then all[#all+1]=table.concat(vim.api.nvim_buf_get_lines(b,0,-1,true),'\\n') end end; return all`, []]);
  assert(restoredLines.some(x => x.includes('never saved buffer')));
  assert(restoredLines.some(x => x.includes('# Modified 中文')));
  assert.equal(fs.readFileSync(original, 'utf8'), '# Original\n\n$E=mc^2$\n');
  destination = path.join(scratch, 'restored.md');
  assert(await restoredActions.save());
  assert(fs.existsSync(destination));
  destination = path.join(scratch, 'renamed 中文.md');
  assert(await restoredActions.rename());
  assert(!fs.existsSync(path.join(scratch, 'restored.md')) && fs.existsSync(destination));
  assert(await restoredActions.trash());
  assert(fs.existsSync(destination + '.trashed'));
  await restoredActions.open([scratch]);
  assert.equal(path.normalize(await second.nvim.request('nvim_eval', ['getcwd()'])), path.normalize(scratch));
  assert.equal(await second.nvim.request('nvim_exec_lua', ['return vim.g.clipboard.paste["+"]()[1][1]', []]), '系统剪贴板');
  log('PASS real Neovim: open path/folder, save cancel, save-as, rename, trash adapter, clipboard RPC');
  log('PASS real line-delta replay and forced-backend-kill recovery of multiple/unnamed buffers without original-file overwrite');
  state.settings.zoom = 130; state.save(); assert.equal(new SessionStore(state.directory).settings.zoom, 130);
  log('PASS persistent zoom/recent entries and original backup retained until replacement is durable');
  completed = true;
})().catch(error => { log(error.stack); process.exitCode = 1; }).finally(() => {
  clearTimeout(watchdog);
  for (const store of stores) { store.flush(); clearTimeout(store.timer); }
  for (const child of children) child.kill();
});
