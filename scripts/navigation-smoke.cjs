'use strict';
// Real production main + Neovim + production renderer with a DOM/Canvas double.
// This checks the full state pipeline, not Chromium pixels or input latency.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { createRendererHarness } = require('./renderer-state-smoke.cjs');
const root = path.resolve(__dirname, '..');
const main = path.join(root, 'main.cjs');
const realRequire = createRequire(main);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let completed = false;
process.on('exit', code => { if (!completed && code === 0) process.exitCode = 1; });

async function run() {
  fs.mkdirSync(path.join(root, 'work'), { recursive: true });
  const output = fs.mkdtempSync(path.join(root, 'work/navigation-'));
  const fixture = path.join(output, 'navigation.md');
  fs.writeFileSync(fixture, (fs.readFileSync(path.join(root, 'examples/welcome.md'), 'utf8').trimEnd() + '\n\n').repeat(200));
  const renderer = await createRendererHarness({ realTimers: true });
  const { callbacks, window: browser, document, hook } = renderer;
  const children = [], statuses = [], dialogs = [], trace = [];
  const ipc = new EventEmitter();
  ipc.handlers = new Map(); ipc.handle = (name, fn) => ipc.handlers.set(name, fn);
  let win, textPayloads = 0, timer, failure;
  const app = new EventEmitter();
  app.getPath = () => path.join(output, 'profile');
  app.requestSingleInstanceLock = () => true;
  app.whenReady = () => Promise.resolve(); app.quit = () => {};
  class Window extends EventEmitter {
    constructor() {
      super(); win = this;
      this.webContents = new EventEmitter(); this.webContents.mainFrame = {};
      this.webContents.send = (channel, payload) => {
        if (channel === 'nvim:redraw') callbacks.redraw(payload);
        if (channel === 'nvim:buffer') {
          if (typeof payload.text === 'string') textPayloads++;
          callbacks.buffer(payload);
          trace.push({ cursor: payload.cursorLine, revision: payload.uiRevision, accepted: hook.presentation() });
          if (trace.length > 40) trace.shift();
        }
        if (channel === 'nvim:status') { statuses.push(payload); callbacks.status(payload); }
      };
      this.webContents.setWindowOpenHandler = () => {};
      this.webContents.setZoomFactor = () => {};
    }
    isDestroyed() { return false; } removeMenu() {}
    loadFile() { setTimeout(() => this.webContents.emit('did-finish-load'), 0); }
    close() { this.emit('closed'); }
  }
  const event = () => ({ sender: win.webContents, senderFrame: win.webContents.mainFrame });
  browser.vimcanvas.setPreviewLayout = p => ipc.handlers.get('nvim:preview-layout')(event(), p);
  browser.vimcanvas.refreshBuffer = () => { if (win) return ipc.handlers.get('nvim:refresh-buffer')(event()); };
  const context = vm.createContext({
    require: name => name === 'electron' ? { app, BrowserWindow: Window, ipcMain: ipc,
      dialog: { async showMessageBox(_win, options) { dialogs.push(options); return { response: 1 }; } } }
      : name === 'node:child_process' ? { spawn: (command, args, options) => {
        const child = spawn(command, ['--headless', ...args], options); children.push(child); return child;
      } } : realRequire(name),
    module: { exports: {} }, __dirname: root, console, setTimeout, clearTimeout, setInterval, clearInterval,
    process: { env: { ...process.env, VIMCANVAS_PROFILE: 'clean', VIMCANVAS_BACKEND: 'native',
      VIMCANVAS_NVIM: '', VIMCANVAS_NVIM_ARGS_JSON: '', VIMCANVAS_START_FILE: fixture },
      argv: [process.execPath, main], platform: process.platform },
  });
  const until = async (predicate, label) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) { if (failure) throw failure; if (predicate()) return; await delay(20); }
    throw new Error('Timeout: ' + label);
  };
  try {
    vm.runInContext(fs.readFileSync(main, 'utf8'), context, { filename: main });
    timer = setInterval(() => {
      for (const resolve of renderer.diagramJobs.splice(0)) resolve({ svg: '<svg>test</svg>' });
      renderer.tick().catch(error => { failure = error; });
    }, 16);
    await until(() => statuses.some(s => s.level === 'ready') && hook.buffer()?.text, 'initial buffer');
    const client = context.module.exports.getNvimForTest();
    await client.request('nvim_command', ['normal! ggzt']);
    await delay(500);
    const overlay = document.querySelector('#inline-preview');
    const moves = [3, 5, 7, 9, 17, 19];
    async function move(line) {
      await client.request('nvim_win_set_cursor', [0, [line, 0]]);
      await until(() => hook.buffer()?.cursorLine === line - 1, 'received cursor ' + line);
      await delay(100);
      assert(!overlay.children.some(e => +e.dataset.startLine <= line && +e.dataset.endLine >= line),
        'overlay covers cursor at line ' + line + ': ' + JSON.stringify(hook.presentation()));
    }
    for (const line of moves) await move(line);
    hook.resetMetrics(); textPayloads = 0;
    for (let i = 0; i < 30; i++) await move(moves[i % moves.length]);
    const metrics = hook.metrics();
    assert.equal(textPayloads, 0); assert.equal(metrics.parses, 0);
    assert.equal(metrics.domCreates, 0); assert.equal(metrics.mermaidRenders, 0);
    assert.deepEqual(dialogs, []);
    console.log('PASS 30 large-document moves: source reveal, stable parse/DOM/Mermaid caches, no full-text transfer');
    fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({ passed: true, textPayloads, metrics }, null, 2));
    completed = true;
    process.stdout.write('PASS navigation integration; result: ' + path.join(output, 'result.json') + '\n');
  } catch (error) {
    fs.writeFileSync(path.join(output, 'failure.json'), JSON.stringify({ error: error.stack, trace, statuses, dialogs,
      presentation: hook.presentation(), overlays: document.querySelector('#inline-preview').children.map(e => e.dataset) }, null, 2));
    console.error('Diagnostics: ' + output); throw error;
  } finally {
    clearInterval(timer);
    win?.emit('closed'); app.emit('before-quit', { preventDefault() {} });
    for (const child of children) if (child.pid && child.exitCode === null) child.kill();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
