'use strict';

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { attach } = require('neovim');
const { toIpcValue } = require('./src/rpc-values.cjs');
const { resolveBackend, isolatedLaunchEnv, backendStartError } = require('./src/backend-launch.cjs');
const { LocalImageLoader } = require('./src/image-loader.cjs');
const { installUiZoom } = require('./src/ui-zoom.cjs');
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

function resolveLaunchSpec(base = process.env) {
  const spec = resolveBackend(base);
  const userFile = process.argv.slice(2).find((value) => !value.startsWith('-'));
  const startFile = path.resolve(userFile || base.LAZYWEB_START_FILE || DEFAULT_FILE);
  // Crash recovery must eventually be implemented by the GUI itself. Until
  // then, disable Neovim swap files by default so an orphaned embedded process
  // cannot replace the editor with an interactive E325 prompt on next launch.
  const swapArgs = base.LAZYWEB_USE_SWAP === '1' ? [] : ['-n'];
  let extraArgs = [];

  if (base.LAZYWEB_NVIM_ARGS_JSON) {
    try {
      const parsed = JSON.parse(base.LAZYWEB_NVIM_ARGS_JSON);
      if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')) {
        extraArgs = parsed;
      } else {
        throw new Error('需要字符串数组');
      }
    } catch (error) {
      throw new Error(`LAZYWEB_NVIM_ARGS_JSON 不是合法的字符串数组：${error.message}`);
    }
  }

  return {
    ...spec,
    args: [...spec.prefixArgs, '--embed', ...swapArgs, ...spec.profile.args,
      '--cmd', 'let g:lazyweb = 1', ...extraArgs, spec.backend === 'wsl' ? windowsPathToWsl(startFile) : startFile],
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

async function startNeovim(base = process.env) {
  const spec = resolveLaunchSpec(base);
  send('nvim:status', {
    level: 'info',
    message: `正在启动 ${spec.backend === 'wsl' ? 'WSL' : '本机'} Neovim [${spec.profile.name === 'user' ? '宿主机配置' : '隔离环境'}]…`,
  });

  // A missing working directory also produces ENOENT. Diagnose it separately
  // so it cannot be mistaken for a missing system executable.
  const cwd = path.dirname(spec.startFile);
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error(`文件所在目录不存在：${cwd}`);
  nvimProcess = spawn(spec.command, spec.args, {
    cwd,
    env: spec.profile.env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  // Surface ENOENT/EACCES through the existing startup dialog instead of
  // leaving the RPC attachment waiting for a process that never started.
  await new Promise((resolve, reject) => {
    const startingProcess = nvimProcess;
    const onError = error => {
      nvimProcess = null;
      reject(backendStartError(error, spec));
    };
    startingProcess.once('error', onError);
    startingProcess.once('spawn', () => {
      startingProcess.removeListener('error', onError);
      resolve();
    });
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
  const profileLabel = spec.profile.name === 'user' ? 'user · 宿主机配置' : `${spec.profile.name} · 隔离环境`;
  send('nvim:status', { level: 'ready', message: `已连接 [${profileLabel}]：${spec.command}` });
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

async function startWithErrorDialog() {
  let base = process.env;
  while (windowRef && !windowRef.isDestroyed() && !shuttingDown) {
    try {
      await startNeovim(base);
      return;
    } catch (error) {
      if (!windowRef || windowRef.isDestroyed() || shuttingDown) return;
      send('nvim:status', { level: 'error', message: error.message });
      const canRetry = error.canUseIsolated === true;
      const { response } = await dialog.showMessageBox(windowRef, {
        type: 'error', title: 'Neovim 启动失败',
        message: canRetry ? '系统 Neovim 不可用' : '无法启动嵌入式 Neovim',
        detail: `${error.message}\n\n请运行 npm run check 检查环境。`,
        buttons: canRetry ? ['使用内置隔离环境', '取消'] : ['确定'],
        defaultId: 0, cancelId: canRetry ? 1 : 0, noLink: true,
      });
      if (!canRetry || response !== 0) return;
      // Only switch after the user explicitly chooses the recovery button.
      base = isolatedLaunchEnv(base);
    }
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
  installUiZoom(windowRef.webContents);
  windowRef.loadFile(path.join(APP_ROOT, 'renderer', 'index.html'));
  windowRef.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  windowRef.webContents.on('will-navigate', (event) => event.preventDefault());
  windowRef.webContents.once('did-finish-load', () => {
    startWithErrorDialog().catch(error => send('nvim:status', { level: 'error', message: error.message }));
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
