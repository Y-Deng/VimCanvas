'use strict';
// Exercise production startup with real Neovim and a minimal Electron shell
// substitute. This verifies control flow, not native dialogs or pixels.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { EventEmitter } = require('node:events');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const main = path.join(root, 'main.cjs');
const realRequire = createRequire(main);
const scratch = path.join(root, 'work');
fs.mkdirSync(scratch, { recursive: true });
const fixture = fs.mkdtempSync(path.join(scratch, 'startup-'));
const report = path.join(fixture, 'report.txt');
const fresh = !process.argv.includes('--existing-profile');
const profileOptions = fresh ? { profileHome: path.join(fixture, 'fresh-runtime'),
  userConfig: path.join(fixture, 'fresh-config/nvim') } : {};
if (fresh) {
  fs.cpSync(path.join(root, 'config/lazyvim'), profileOptions.userConfig, { recursive: true });
  const layout = require('../src/runtime-platform.cjs').runtimeLayout();
  const plugins = path.join(root, layout.plugins);
  fs.cpSync(plugins, path.join(profileOptions.profileHome, `lazyvim/data/${layout.dataName}/lazy`), {
    recursive: true, filter: file => !path.relative(plugins, file).split(path.sep)
      .some(part => ['.git', 'target', 'node_modules'].includes(part)),
  });
}
// Decoded Neovim handles can initialize the client's global logger. Keep test
// evidence on stdout even if that dependency replaces console.log/error.
const log = text => { fs.appendFileSync(report, text + '\n'); process.stdout.write(text + '\n'); };
let complete = false;
process.on('exit', code => {
  if (!complete && code === 0) { fs.appendFileSync(report, 'FAIL test did not complete\n'); process.exitCode = 1; }
});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function exerciseRecovery(accept) {
  const statuses = [], dialogs = [], children = [], commands = [], buffers = [], redraws = [];
  const watchdog = setTimeout(() => {
    log('FAIL startup test timed out: ' + JSON.stringify({ accept, statuses, dialogs, commands }));
    for (const child of children) if (child.pid && child.exitCode === null) child.kill();
    process.exit(1);
  }, 25000);
  let win;
  class Window extends EventEmitter {
    constructor() {
      super(); win = this;
      this.webContents = new EventEmitter();
      this.webContents.send = (channel, payload) => {
        if (channel === 'nvim:status') statuses.push(payload);
        if (channel === 'nvim:buffer') buffers.push(payload);
        if (channel === 'nvim:redraw') redraws.push(payload);
      };
      this.webContents.setWindowOpenHandler = () => {};
      this.webContents.setZoomFactor = factor => { this.zoomFactor = factor; };
    }
    isDestroyed() { return false; }
    removeMenu() {}
    loadFile() { setTimeout(() => this.webContents.emit('did-finish-load'), 0); }
    close() { this.emit('closed'); }
  }
  const app = new EventEmitter();
  app.getPath = () => path.join(fixture, accept ? 'accepted-profile' : 'cancelled-profile');
  app.requestSingleInstanceLock = () => true;
  app.whenReady = () => Promise.resolve();
  app.quit = () => {};
  const api = {
    app, BrowserWindow: Window, ipcMain: { handle() {}, on() {} },
    dialog: { async showMessageBox(_win, options) { dialogs.push(options); return { response: accept ? 0 : 1 }; } },
  };
  const env = { ...process.env, VIMCANVAS_PROFILE: 'user', VIMCANVAS_BACKEND: 'native',
    VIMCANVAS_NVIM: path.join(fixture, 'missing-nvim.exe'), VIMCANVAS_NVIM_ARGS_JSON: '',
    VIMCANVAS_START_FILE: path.join(root, 'examples/welcome.md') };
  const context = vm.createContext({
    require: name => name === './src/backend-launch.cjs' && fresh ? {
      ...realRequire(name), resolveBackend: env => realRequire(name).resolveBackend(env, profileOptions),
    } : name === 'electron' ? api : name === 'node:child_process'
      ? { spawn: (command, args, options) => {
        commands.push(command);
        // The Electron shell is simulated; Neovim still uses its real UI RPC.
        const child = spawn(command, ['--headless', ...args], options);
        children.push(child); return child;
      } } : realRequire(name),
    module: { exports: {} }, __dirname: root, console, setTimeout, clearTimeout, setInterval, clearInterval,
    process: { env, argv: [process.execPath, main], platform: process.platform },
  });
  try {
    vm.runInContext(fs.readFileSync(main, 'utf8'), context, { filename: main });
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline && (accept ? !statuses.some(s => s.level === 'ready') : !dialogs.length)) await wait(50);
    assert.equal(dialogs.length, 1, JSON.stringify(dialogs));
    assert.equal(dialogs[0].message, '系统 Neovim 不可用');
    assert.equal(dialogs[0].buttons[0], '使用内置隔离环境');
    assert(dialogs[0].detail.includes('START_DEMO.cmd'));
    assert.equal(env.VIMCANVAS_PROFILE, 'user', 'recovery mutated parent environment');
    if (accept) {
      assert(statuses.some(s => s.level === 'ready' && s.message.includes('lazyvim · 隔离环境')), JSON.stringify(statuses));
      assert.equal(commands.length, 2);
      assert(commands[1].includes(path.join('vendor', 'nvim')));
      const client = context.module.exports.getNvimForTest();
      assert.equal(await client.request('nvim_exec_lua', ['return LazyVim ~= nil', []]), true);
      assert.equal(await client.request('nvim_exec_lua', ['return vim.g.vimcanvas_release', []]), 1);
      assert.equal(await client.request('nvim_exec_lua', ['return require("lazy.core.config").options.install.missing', []]), false);
      assert.equal(await client.request('nvim_exec_lua', ['return #require("lazy.core.plugin").values(require("lazy.core.config").plugins["nvim-treesitter"], "opts", false).ensure_installed', []]), 0);
      const config = await client.request('nvim_exec_lua', ["return vim.fn.stdpath('config')", []]);
      assert.equal(path.normalize(config), profileOptions.userConfig || path.join(root, 'vendor/lazyvim/config/nvim'));
      assert.equal(win.zoomFactor, 1, 'production window initializes whole-page zoom');
      const before = await client.request('nvim_buf_get_changedtick', [0]);
      for (const mode of ['n', 'i']) {
        if (mode === 'i') {
          await client.request('nvim_input', ['i']);
          for (let i = 0; i < 50; i++) {
            if ((await client.request('nvim_get_mode', [])).mode.startsWith('i')) break;
            await wait(20);
          }
        }
        assert((await client.request('nvim_get_mode', [])).mode.startsWith(mode));
        for (const [key, factor] of [['+', 1.1], ['-', 1], ['=', 1.1], ['0', 1]]) {
          let consumed = false;
          win.webContents.emit('before-input-event', { preventDefault() { consumed = true; } },
            { type: 'keyDown', control: true, key });
          assert(consumed, 'zoom shortcut must not reach the renderer input handler');
          assert.equal(win.zoomFactor, factor);
        }
        assert((await client.request('nvim_get_mode', [])).mode.startsWith(mode), 'zoom changed Neovim mode');
        assert.equal(await client.request('nvim_buf_get_changedtick', [0]), before, 'zoom edited the buffer');
      }
      await client.request('nvim_input', ['<Esc>']);
      log('PASS production zoom interception with real LazyVim in Normal/Insert; buffer and mode unchanged');
      await client.request('nvim_exec_lua', ['vim.api.nvim_set_current_buf(vim.api.nvim_create_buf(true, false))', []]);
      await client.request('nvim_input', ['i']);
      await wait(80);
      await client.request('nvim_exec_lua', ["vim.snippet.expand('math.abs(${1:x})$0')", []]);
      for (let i = 0; i < 100 && buffers.at(-1)?.mode !== 's'; i++) await wait(20);
      assert.equal(buffers.at(-1)?.mode, 's', 'Select mode must reach the renderer without another keystroke');
      assert.equal(redraws.at(-1).events.at(-1)[0], 'flush', 'native mode transition completes its UI frame');
      await client.request('nvim_input', ['<Esc>']);
      for (let i = 0; i < 100 && buffers.at(-1)?.mode !== 'n'; i++) await wait(20);
      assert.equal(buffers.at(-1)?.mode, 'n');
      log('PASS real LazyVim snippet Select/Normal mode synchronization and completed UI flush');
      // Finally shuts down through the main-process before-quit path, stopping
      // snapshot timers before closing the pipe (no artificial :qa! race).
      log('PASS production startup: missing system Neovim -> explicit recovery -> fresh offline LazyVim (no parser/Mason/native fuzzy cache)');
    } else {
      await wait(100);
      assert.equal(commands.length, 1, 'cancel silently started another backend');
      assert(!statuses.some(s => s.level === 'ready'));
      log('PASS production startup: cancel leaves the backend stopped');
    }
  } catch (error) {
    fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({
      error: error.stack, accept, statuses, dialogs, commands, redraws: redraws.slice(-12),
    }, null, 2));
    log('Startup diagnostics: ' + JSON.stringify({ statuses, dialogs, commands,
      screen: redraws.slice(-12).flatMap(frame => frame.events.filter(e => e[0] === 'grid_line')
        .flatMap(e => e.slice(1).map(line => line[3].map(cell => cell[0]).join('')))) }));
    throw error;
  } finally {
    clearTimeout(watchdog);
    win?.emit('closed');
    app.emit('before-quit', { preventDefault() {} });
    for (const child of children) if (child.pid && child.exitCode === null) child.kill();
  }
}

function exerciseLaunchers() {
  if (process.platform !== 'win32') { log('SKIP Windows shortcut test on this platform'); return; }
  const dir = path.join(fixture, 'launcher with spaces');
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'node_modules/electron'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'vendor/nvim/nvim-win64/bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'vendor/nvim/nvim-win64/bin/nvim.exe'), 'selection-only fixture');
  for (const file of ['START_DEMO.cmd', 'START_SYSTEM_NVIM.cmd', 'START_LATEX_DEMO.cmd', 'scripts/start-demo.cmd']) {
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  }
  // Replace npm only in the synthetic project, stopping before Electron starts.
  fs.writeFileSync(path.join(dir, 'npm.cmd'), '@echo off\r\nnode "%~dp0capture.cjs" %*\r\n');
  fs.writeFileSync(path.join(dir, 'capture.cjs'), `require('node:fs').writeFileSync('capture.json', JSON.stringify({
    profile:process.env.VIMCANVAS_PROFILE, backend:process.env.VIMCANVAS_BACKEND,
    nvim:process.env.VIMCANVAS_NVIM, extra:process.env.VIMCANVAS_NVIM_ARGS_JSON, args:process.argv.slice(2)
  }));`);
  for (const file of ['START_DEMO.cmd', 'START_LATEX_DEMO.cmd', 'START_SYSTEM_NVIM.cmd']) {
    const proc = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', file], {
      cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 10000,
      env: { ...process.env, VIMCANVAS_PROFILE: 'user', VIMCANVAS_BACKEND: 'wsl',
        VIMCANVAS_NVIM: 'old-nvim.exe', VIMCANVAS_NVIM_ARGS_JSON: '["-u","old-init.lua"]' },
    });
    assert.ifError(proc.error); assert.equal(proc.status, 0, proc.stdout + proc.stderr);
    const result = JSON.parse(fs.readFileSync(path.join(dir, 'capture.json'), 'utf8'));
    assert.equal(result.backend, 'native');
    assert.equal(result.profile, file === 'START_SYSTEM_NVIM.cmd' ? 'user' : 'lazyvim');
    if (file !== 'START_SYSTEM_NVIM.cmd') { assert.equal(result.nvim, undefined); assert.equal(result.extra, undefined); }
    if (file === 'START_LATEX_DEMO.cmd') assert(result.args.includes(path.join(dir, 'examples/welcome.tex')));
    log(`PASS actual Windows launcher: ${file} selects the intended mode despite stale environment`);
  }
}

(async () => {
  exerciseLaunchers();
  await exerciseRecovery(false);
  await exerciseRecovery(true);
  log('PASS startup suite complete');
  complete = true;
})().catch(error => { log('FAIL ' + error.stack); process.exitCode = 1; });
