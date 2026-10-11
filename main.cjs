'use strict';

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { attach } = require('neovim');
const { toIpcValue } = require('./src/rpc-values.cjs');
const { backendProfile } = require('./src/backend-profile.cjs');
const { LocalImageLoader } = require('./src/image-loader.cjs');
const imageLoader = new LocalImageLoader();

const APP_ROOT = __dirname;
const DEFAULT_FILE = path.join(APP_ROOT, 'examples', 'welcome.md');

let windowRef = null;
let nvim = null;
let nvimProcess = null;
let shuttingDown = false;
let bufferTimer = null;
let bufferPublishPending = false;
let deliveredContent = {};
let forceBufferContent = false;
let uiRevision = 0;
let closeApproved = false;
let closePending = false;
let lastSize = { columns: 90, rows: 30 };

function send(channel, payload) {
  if (windowRef && !windowRef.isDestroyed()) {
    windowRef.webContents.send(channel, payload);
  }
}

function windowsPathToWsl(input) {
  const match = /^([A-Za-z]):\\(.*)$/.exec(input);
  if (!match) return input.replaceAll('\\', '/');
  return `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll('\\', '/')}`;
}

function firstExisting(candidates) {
  return candidates.find((candidate) => candidate && fs.existsSync(candidate));
}

function resolveLaunchSpec() {
  const backend = (process.env.LAZYWEB_BACKEND || 'native').toLowerCase();
  const profile = backendProfile(process.env, backend);
  const userFile = process.argv.slice(2).find((value) => !value.startsWith('-'));
  const startFile = path.resolve(userFile || process.env.LAZYWEB_START_FILE || DEFAULT_FILE);
  // Crash recovery must eventually be implemented by the GUI itself. Until
  // then, disable Neovim swap files by default so an orphaned embedded process
  // cannot replace the editor with an interactive E325 prompt on next launch.
  const swapArgs = process.env.LAZYWEB_USE_SWAP === '1' ? [] : ['-n'];
  let extraArgs = [];

  if (process.env.LAZYWEB_NVIM_ARGS_JSON) {
    try {
      const parsed = JSON.parse(process.env.LAZYWEB_NVIM_ARGS_JSON);
      if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')) {
        extraArgs = parsed;
      }
    } catch (error) {
      throw new Error(`LAZYWEB_NVIM_ARGS_JSON 不是合法的字符串数组：${error.message}`);
    }
  }

  if (backend === 'wsl') {
    const distroArgs = process.env.LAZYWEB_WSL_DISTRO
      ? ['-d', process.env.LAZYWEB_WSL_DISTRO]
      : [];
    const wslNvim = process.env.LAZYWEB_NVIM || 'nvim';
    return {
      backend,
      profile,
      command: 'wsl.exe',
      args: [...distroArgs, '--exec', wslNvim, '--embed', ...swapArgs, ...extraArgs, windowsPathToWsl(startFile)],
      startFile,
    };
  }

  const portableWindowsNvim = firstExisting([
    path.join(APP_ROOT, 'vendor', 'nvim', 'nvim-win64', 'bin', 'nvim.exe'),
    path.join(APP_ROOT, 'vendor', 'nvim', 'bin', 'nvim.exe'),
  ]);
  const command = process.env.LAZYWEB_NVIM
    || portableWindowsNvim
    || (process.platform === 'win32' ? 'nvim.exe' : 'nvim');

  return {
    backend,
    profile,
    command,
    args: ['--embed', ...swapArgs, ...profile.args, '--cmd', 'let g:lazyweb = 1', ...extraArgs, startFile],
    startFile,
  };
}

function normaliseRedraw(args) {
  return toIpcValue(args);
}

const snapshotLua = fs.readFileSync(path.join(APP_ROOT, 'runtime', 'snapshot.lua'), 'utf8');

async function publishBuffer() {
  if (!nvim || shuttingDown) return;
  if (bufferPublishPending) { scheduleBufferPublish(); return; }
  bufferPublishPending = true;
  const revision = uiRevision;
  const forceContent = forceBufferContent;
  forceBufferContent = false;
  try {
    // One RPC reads content, cursor and viewport in the same Neovim turn.
    const snapshot = await nvim.request('nvim_exec_lua', [snapshotLua, [forceContent ? {} : deliveredContent]]);
    if (revision !== uiRevision) {
      forceBufferContent ||= forceContent;
      scheduleBufferPublish();
      return;
    }
    send('nvim:buffer', { ...snapshot, uiRevision: revision });
    deliveredContent = { bufferId: snapshot.bufferId, changedtick: snapshot.changedtick };
  } catch (error) {
    forceBufferContent ||= forceContent;
    if (!shuttingDown) send('nvim:status', { level: 'warning', message: error.message });
  } finally {
    bufferPublishPending = false;
  }
}

function scheduleBufferPublish() {
  if (bufferTimer !== null) return;
  bufferTimer = setTimeout(() => { bufferTimer = null; publishBuffer(); }, 16);
}

async function startNeovim() {
  const spec = resolveLaunchSpec();
  send('nvim:status', {
    level: 'info',
    message: `正在启动 ${spec.backend === 'wsl' ? 'WSL' : '本机'} Neovim…`,
  });

  nvimProcess = spawn(spec.command, spec.args, {
    cwd: path.dirname(spec.startFile),
    env: spec.profile.env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  nvimProcess.stderr.on('data', (chunk) => {
    const message = chunk.toString().trim();
    if (message) send('nvim:status', { level: 'warning', message });
  });
  nvimProcess.on('error', (error) => {
    send('nvim:status', { level: 'error', message: `无法启动 Neovim：${error.message}` });
  });
  nvimProcess.on('exit', (code, signal) => {
    if (code === 0 && !shuttingDown) {
      closeApproved = true;
      windowRef?.close();
    }
    if (!shuttingDown) {
      send('nvim:status', {
        level: code === 0 ? 'info' : 'error',
        message: `Neovim 已退出（code=${code ?? 'null'}, signal=${signal ?? 'none'}）`,
      });
    }
    nvim = null;
  });

  nvim = attach({
    proc: nvimProcess,
    options: {
      logger: {
        debug() {},
        info() {},
        warn() {},
        error: (...args) => send('nvim:status', { level: 'warning', message: args.map(String).join(' ') }),
      },
    },
  });
  nvim.on('notification', (method, args) => {
    if (method === 'redraw') {
      const events = normaliseRedraw(args);
      send('nvim:redraw', { events, revision: ++uiRevision });
      if (events.some(group => group[0] === 'flush')) scheduleBufferPublish();
    }
  });

  await nvim.request('nvim_ui_attach', [lastSize.columns, lastSize.rows, {
    rgb: true,
    ext_linegrid: true,
    ext_multigrid: false,
    ext_hlstate: false,
    ext_messages: false,
    ext_cmdline: false,
    ext_popupmenu: false,
    ext_tabline: false,
  }]);
  await nvim.request('nvim_exec2', [`augroup LazyWebRenderer
    autocmd!
    autocmd BufWinEnter * setlocal conceallevel=0 concealcursor=
  augroup END
  setlocal conceallevel=0 concealcursor=
  set noshowmode noshowcmd`, { output: false }]);
  await nvim.request('nvim_exec_lua', [fs.readFileSync(path.join(APP_ROOT, 'runtime', 'images.lua'), 'utf8'), []]);
  send('nvim:status', { level: 'ready', message: `已连接 [${spec.profile.name}]：${spec.command}` });
  await publishBuffer();
}

function registerIpc() {
  const trusted = event => windowRef && event.sender === windowRef.webContents
    && event.senderFrame === windowRef.webContents.mainFrame;
  const setPreviewLayout = async (event, payload) => {
    if (!trusted(event) || !nvim) return false;
    const accepted = await nvim.request('nvim_exec_lua', [
      'return _G.lazyweb_preview and _G.lazyweb_preview.set_plan(...) or false', [payload]]);
    scheduleBufferPublish();
    return accepted;
  };
  ipcMain.handle('nvim:image-layout', setPreviewLayout);
  ipcMain.handle('nvim:preview-layout', setPreviewLayout);
  ipcMain.handle('nvim:load-image', async (event, payload) => {
    if (!trusted(event) || !nvim) return { ok: false, message: '编辑器尚未连接' };
    try {
      if (!Number.isInteger(payload?.bufferId) || !Number.isInteger(payload?.changedtick)
          || typeof payload?.href !== 'string' || payload.href.length > 4096) throw new Error('图片请求无效');
      if ((process.env.LAZYWEB_BACKEND || '').toLowerCase() === 'wsl') throw new Error('WSL 后端的图片读取暂未接入；请使用本机后端');
      const filePath = await nvim.request('nvim_exec_lua', [`
        local p = ...
        local b = vim.api.nvim_get_current_buf()
        if b ~= p.bufferId or vim.api.nvim_buf_get_changedtick(b) ~= p.changedtick then return vim.NIL end
        return vim.api.nvim_buf_get_name(b)`, [{ bufferId: payload.bufferId, changedtick: payload.changedtick }]]);
      if (filePath == null) return { ok: false, stale: true };
      return { ok: true, ...await imageLoader.load(filePath, payload.href) };
    } catch (error) {
      const message = error.code === 'ENOENT' ? '找不到图片，请检查相对路径'
        : error.code === 'EACCES' || error.code === 'EPERM' ? '没有读取图片的权限' : error.message;
      return { ok: false, message };
    }
  });
  ipcMain.on('nvim:input', async (_event, keys) => {
    if (!nvim || typeof keys !== 'string' || keys.length > 8192) return;
    try {
      await nvim.request('nvim_input', [keys]);
    } catch (error) {
      send('nvim:status', { level: 'error', message: error.message });
    }
  });

  ipcMain.on('nvim:resize', async (_event, size) => {
    const columns = Math.max(20, Math.min(500, Math.floor(Number(size?.columns) || 90)));
    const rows = Math.max(5, Math.min(300, Math.floor(Number(size?.rows) || 30)));
    lastSize = { columns, rows };
    if (!nvim) return;
    try {
      await nvim.request('nvim_ui_try_resize', [columns, rows]);
    } catch (error) {
      send('nvim:status', { level: 'warning', message: error.message });
    }
  });

  ipcMain.on('nvim:mouse', async (_event, mouse) => {
    if (!nvim || !mouse) return;
    const button = String(mouse.button || 'left');
    const action = String(mouse.action || 'press');
    const modifier = String(mouse.modifier || '');
    // ext_multigrid is false: these are composed screen coordinates. Grid 0
    // lets Neovim hit-test floats (Zen/pickers) instead of targeting grid 1.
    const grid = 0;
    const row = Math.max(0, Math.floor(Number(mouse.row) || 0));
    const column = Math.max(0, Math.floor(Number(mouse.column) || 0));
    try {
      await nvim.request('nvim_input_mouse', [button, action, modifier, grid, row, column]);
    } catch (error) {
      send('nvim:status', { level: 'warning', message: error.message });
    }
  });

  ipcMain.handle('nvim:refresh-buffer', async () => {
    forceBufferContent = true;
    await publishBuffer();
    return true;
  });
}

async function requestWindowClose() {
  if (closePending) return;
  closePending = true;
  try {
    if (nvim) {
      const modified = await nvim.request('nvim_exec_lua', [`
        local names = {}
        for _, buffer in ipairs(vim.api.nvim_list_bufs()) do
          if vim.api.nvim_buf_is_loaded(buffer) and vim.bo[buffer].modified then
            names[#names + 1] = vim.api.nvim_buf_get_name(buffer) ~= ''
              and vim.api.nvim_buf_get_name(buffer) or '[No Name]'
          end
        end
        return names`, []]);
      if (modified.length) {
        const { response } = await dialog.showMessageBox(windowRef, {
          type: 'question', title: '有尚未保存的修改',
          message: '退出前要保存修改吗？', detail: modified.join('\n'),
          buttons: ['保存并退出', '放弃修改', '取消'],
          defaultId: 2, cancelId: 2, noLink: true,
        });
        if (response === 2) return;
        if (response === 0) await nvim.request('nvim_command', ['wall']);
      }
    }
    closeApproved = true;
    windowRef?.close();
  } catch (error) {
    send('nvim:status', { level: 'warning', message: `未退出：${error.message}` });
    await dialog.showMessageBox(windowRef, {
      type: 'error', title: '无法保存并退出',
      message: '编辑窗口已保留，请先处理后再退出。', detail: error.message,
    });
  } finally {
    closePending = false;
  }
}

function createWindow() {
  windowRef = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 580,
    backgroundColor: '#0b0f14',
    title: 'LazyWeb — Neovim Web GUI Demo',
    webPreferences: {
      preload: path.join(APP_ROOT, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  windowRef.on('close', event => {
    if (closeApproved || shuttingDown) return;
    event.preventDefault();
    requestWindowClose();
  });

  windowRef.removeMenu();
  windowRef.loadFile(path.join(APP_ROOT, 'renderer', 'index.html'));
  windowRef.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  windowRef.webContents.on('will-navigate', (event) => event.preventDefault());
  windowRef.webContents.once('did-finish-load', () => {
    startNeovim().catch(async (error) => {
      send('nvim:status', { level: 'error', message: error.message });
      await dialog.showMessageBox(windowRef, {
        type: 'error',
        title: 'Neovim 启动失败',
        message: '无法启动嵌入式 Neovim',
        detail: `${error.message}\n\n请运行 npm run check 检查环境。`,
      });
    });
  });
  windowRef.on('closed', () => { windowRef = null; });
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!windowRef) return;
    if (windowRef.isMinimized()) windowRef.restore();
    windowRef.show();
    windowRef.focus();
  });

  registerIpc();

  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('before-quit', event => {
  if (!closeApproved && windowRef && !windowRef.isDestroyed()) {
    event.preventDefault();
    requestWindowClose();
    return;
  }
  shuttingDown = true;
  clearTimeout(bufferTimer);
  if (nvimProcess && !nvimProcess.killed) nvimProcess.kill();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Main-process integration tests only; not exposed through preload or IPC.
module.exports.getNvimForTest = () => nvim;
