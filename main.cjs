'use strict';

const { app, BrowserWindow, ipcMain, dialog, Menu, clipboard, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { attachManagedNvim } = require('./src/rpc-session.cjs');
const { toIpcValue } = require('./src/rpc-values.cjs');
const { resolveBackend, isolatedLaunchEnv, backendStartError } = require('./src/backend-launch.cjs');
const { LocalImageLoader } = require('./src/image-loader.cjs');
const { installUiZoom } = require('./src/ui-zoom.cjs');
const { SessionStore } = require('./src/session-store.cjs');
const { DesktopActions } = require('./src/desktop-actions.cjs');
const { commandLineTargets, resolveTarget } = require('./src/open-target.cjs');
const { prepareRuntime } = require('./src/packaged-runtime.cjs');
const { compatibleEnvironment } = require('./src/brand-compat.cjs');
const { configureUserData } = require('./src/brand-migration.cjs');
const { version } = require('./package.json');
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
let quitRequested = false;
let backendReady = false;
let launchTargetsRead = false;
let lifecycleGeneration = 0;
let lastSize = { columns: 90, rows: 30 };
let store = null;
let desktop = null;
let runtimeOptions = {};
let currentSpec = null;
let restarting = false;
let externalTimer = null;
let lastClipboard = { text: '', type: 'v' };
let actionPending = Promise.resolve();
let queuedTargets = [];
let recovering = false;
const watchedImages = new Map();

// Finder can deliver open-file before ready, before the window, or while the
// RPC connection is still being attached. Register immediately and queue it.
app.on('open-file', (event, file) => {
  event.preventDefault();
  if (typeof file !== 'string' || !path.isAbsolute(file)) return;
  openExternalTargets([file]);
});

function openExternalTargets(targets) {
  if (backendReady && windowRef) perform('open-paths', targets);
  else queuedTargets.push(...targets);
  if (!windowRef && store && !shuttingDown) createWindow();
  if (windowRef) {
    if (windowRef.isMinimized?.()) windowRef.restore();
    windowRef.show?.(); windowRef.focus?.();
  }
}

function reportError(error) {
  store?.log(error.stack || error.message || error);
  send('nvim:status', { level: 'warning', message: error.message || String(error) });
}
function desktopState() {
  return { protocol: 1, version, recent: store?.settings.recent || [], connected: Boolean(nvim),
    packaged: Boolean(app.isPackaged), profile: currentSpec?.profile.name || 'lazyvim',
    dataDirectory: store?.directory, configDirectory: runtimeOptions.userConfig || path.join(APP_ROOT, 'vendor/lazyvim/config/nvim'),
    recoveryCount: store?.candidates().length || 0 };
}
function notifyDesktop() { send('desktop:state', desktopState()); scheduleBufferPublish(); }
function perform(action, payload) {
  const operation = async () => {
    try {
      let result;
      if (action === 'state') result = desktopState();
      else if (action === 'open-file') await desktop.chooseOpen();
      else if (action === 'open-folder') await desktop.chooseOpen(true);
      else if (action === 'open-paths') await desktop.open(payload);
      else if (action === 'new') await desktop.newFile();
      else if (action === 'save') result = await desktop.save();
      else if (action === 'save-as') result = await desktop.save(true);
      else if (action === 'save-all') result = await desktop.saveAll();
      else if (action === 'native-edit') {
        const method = { copy: 'copy', cut: 'cut', paste: 'paste', undo: 'undo', redo: 'redo', 'select-all': 'selectAll' }[payload];
        if (typeof method !== 'string') throw new Error('无效文字编辑操作');
        windowRef?.webContents[method]();
      }
      else if (action === 'rename') result = await desktop.rename();
      else if (action === 'trash') result = await desktop.trash();
      else if (action === 'recover') result = await desktop.recover();
      else if (action === 'reconnect') await restartBackend();
      else if (action === 'repair') {
        if (!app.isPackaged) throw new Error('开发目录请运行 npm run check；修复安装用于安装包版本');
        await restartBackend({ repair: true });
      }
      else if (action === 'paste') await nvim.request('nvim_paste', [await clipboard.readText(), true, -1]);
      else if (action === 'select-all') {
        // The bundled user keymaps intentionally map V to block selection.
        // A GUI Select All must still select full lines through Neovim itself.
        await nvim.request('nvim_exec_lua', ["vim.cmd.normal({args={'ggVG'},bang=true})", []]);
      }
      else if (action === 'undo' || action === 'redo') {
        await nvim.request('nvim_input', [{ undo: '<Esc>u', redo: '<Esc><C-r>' }[action]]);
      }
      else if (action === 'copy' || action === 'cut') {
        const mode = (await nvim.request('nvim_get_mode', [])).mode;
        if (!['v', 'V', '\u0016'].includes(mode)) throw new Error('请先在 Visual 模式选择文本');
        await nvim.request('nvim_input', [action === 'copy' ? '"+y' : '"+d']);
      } else if (action === 'diagnostics') {
        const report = JSON.stringify({ ...desktopState(), platform: process.platform, versions: process.versions,
          executable: currentSpec?.command, recoveryIntervalMs: 500, rendererProtocol: 1,
          note: '此报告含本机路径，不包含文档内容。' }, null, 2);
        await clipboard.writeText(report);
        result = report;
      } else if (action === 'data-folder') await shell.openPath(store.directory);
      else if (action === 'config-folder') await shell.openPath(desktopState().configDirectory);
      else if (action === 'updates') await shell.openExternal('https://github.com/Y-Deng/VimCanvas/releases');
      else if (action === 'about') await dialog.showMessageBox(windowRef, { title: '关于 VimCanvas',
        message: `VimCanvas ${version}`, detail: '真实 Neovim / LazyVim · Markdown 原位预览 · LaTeX Beta\n恢复副本每 500 ms 写入本机。\n第三方许可见安装目录 THIRD_PARTY_NOTICES.txt。' });
      else if (action === 'clear-cache') {
        imageLoader.cache.clear(); imageLoader.cacheBytes = 0;
        send('desktop:invalidate-images', {});
      } else throw new Error('未知操作');
      notifyDesktop(); return { ok: true, value: result };
    } catch (error) { reportError(error); return { ok: false, message: error.message }; }
  };
  const result = actionPending.then(operation, operation);
  actionPending = result.then(() => {});
  return result;
}

function send(channel, payload) {
  if (windowRef && !windowRef.isDestroyed() && !windowRef.webContents.isDestroyed?.()) {
    windowRef.webContents.send(channel, payload);
  }
}

function windowsPathToWsl(input) {
  const match = /^([A-Za-z]):\\(.*)$/.exec(input);
  if (!match) return input.replaceAll('\\', '/');
  return `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll('\\', '/')}`;
}

function resolveLaunchSpec(base = process.env) {
  base = compatibleEnvironment(base);
  const spec = resolveBackend(base, runtimeOptions);
  const targets = launchTargetsRead ? [] : commandLineTargets(process.argv, Boolean(app.isPackaged));
  launchTargetsRead = true;
  const startFile = path.resolve(queuedTargets.shift() || targets.shift() || currentSpec?.startFile || base.VIMCANVAS_START_FILE || runtimeOptions.welcomeFile || DEFAULT_FILE);
  queuedTargets.push(...targets);
  // GUI-owned recovery copies avoid blocking startup on an orphaned E325 swap
  // prompt. Advanced users can still explicitly enable Neovim's own swap files.
  const swapArgs = base.VIMCANVAS_USE_SWAP === '1' ? [] : ['-n'];
  let extraArgs = [];

  if (base.VIMCANVAS_NVIM_ARGS_JSON) {
    try {
      const parsed = JSON.parse(base.VIMCANVAS_NVIM_ARGS_JSON);
      if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')) {
        extraArgs = parsed;
      } else {
        throw new Error('需要字符串数组');
      }
    } catch (error) {
      throw new Error(`VIMCANVAS_NVIM_ARGS_JSON 不是合法的字符串数组：${error.message}`);
    }
  }

  return {
    ...spec,
    args: [...spec.prefixArgs, '--embed', ...swapArgs, ...spec.profile.args,
      // The isolated profile must not auto-download tools/parsers on first
      // launch, including development and explicit fallback from system mode.
      '--cmd', 'let g:vimcanvas = 1', ...(spec.profile.name === 'lazyvim' ? ['--cmd', 'let g:vimcanvas_release = 1'] : []),
      ...extraArgs, spec.backend === 'wsl' ? windowsPathToWsl(startFile) : startFile],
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
  const client = nvim;
  const token = {};
  bufferPublishPending = token;
  const revision = uiRevision;
  const forceContent = forceBufferContent;
  forceBufferContent = false;
  try {
    // One RPC reads content, cursor and viewport in the same Neovim turn.
    const snapshot = await client.request('nvim_exec_lua', [snapshotLua, [forceContent ? {} : deliveredContent]]);
    if (client !== nvim) return;
    if (revision !== uiRevision) {
      forceBufferContent ||= forceContent;
      scheduleBufferPublish();
      return;
    }
    send('nvim:buffer', { ...snapshot, uiRevision: revision });
    deliveredContent = { bufferId: snapshot.bufferId, changedtick: snapshot.changedtick };
  } catch (error) {
    if (client !== nvim) return;
    forceBufferContent ||= forceContent;
    if (!shuttingDown) send('nvim:status', { level: 'warning', message: error.message });
  } finally {
    if (bufferPublishPending === token) bufferPublishPending = false;
  }
}

function scheduleBufferPublish() {
  if (!nvim || shuttingDown || bufferTimer !== null) return;
  bufferTimer = setTimeout(() => { bufferTimer = null; publishBuffer(); }, 16);
}

function cancelBackendWork() {
  backendReady = false;
  clearTimeout(bufferTimer); bufferTimer = null;
  clearInterval(externalTimer); externalTimer = null;
  bufferPublishPending = false;
  forceBufferContent = true;
}

async function startNeovim(base = process.env) {
  const spec = resolveLaunchSpec(base);
  currentSpec = spec;
  deliveredContent = {}; forceBufferContent = true;
  send('nvim:status', {
    level: 'info',
    message: `正在启动 ${spec.backend === 'wsl' ? 'WSL' : '本机'} Neovim [${spec.profile.name === 'user' ? '宿主机配置' : '隔离环境'}]…`,
  });

  // A missing working directory also produces ENOENT. Diagnose it separately
  // so it cannot be mistaken for a missing system executable.
  const cwd = fs.existsSync(spec.startFile) && fs.statSync(spec.startFile).isDirectory()
    ? spec.startFile : path.dirname(spec.startFile);
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error(`文件所在目录不存在：${cwd}`);
  nvimProcess = spawn(spec.command, spec.args, {
    cwd,
    env: spec.profile.env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const child = nvimProcess;

  // Surface ENOENT/EACCES through the existing startup dialog instead of
  // leaving the RPC attachment waiting for a process that never started.
  await new Promise((resolve, reject) => {
    const startingProcess = nvimProcess;
    const onError = error => {
      if (nvimProcess === startingProcess) nvimProcess = null;
      reject(backendStartError(error, spec));
    };
    startingProcess.once('error', onError);
    startingProcess.once('spawn', () => {
      startingProcess.removeListener('error', onError);
      resolve();
    });
  });

  if (child !== nvimProcess) throw new Error('Neovim startup superseded by a closed/reopened window');
  child.stderr.on('data', (chunk) => {
    const message = chunk.toString().trim();
    if (message) send('nvim:status', { level: 'warning', message });
  });
  nvimProcess.on('error', (error) => {
    send('nvim:status', { level: 'error', message: `无法启动 Neovim：${error.message}` });
  });
  child.on('exit', (code, signal) => {
    if (child !== nvimProcess) return;
    try { store?.flush(); } catch (error) { reportError(error); }
    nvim = null; nvimProcess = null; cancelBackendWork();
    if (code === 0 && !shuttingDown) {
      store?.discardCurrent();
      closeApproved = true;
      windowRef?.close();
    }
    if (!shuttingDown) {
      send('nvim:status', {
        level: code === 0 ? 'info' : 'error',
        message: `Neovim 已退出（code=${code ?? 'null'}, signal=${signal ?? 'none'}）`,
      });
    }
    notifyDesktop();
  });

  const client = attachManagedNvim({
    proc: nvimProcess,
    onDisconnect(error) {
      if (child !== nvimProcess) return;
      nvim = null; cancelBackendWork();
      try { store?.flush(); } catch (failure) { reportError(failure); }
      if (error && !shuttingDown) store?.log('Neovim pipe closed: ' + error.message);
    },
    options: {
      logger: {
        debug() {},
        info() {},
        warn() {},
        error: (...args) => send('nvim:status', { level: 'warning', message: args.map(String).join(' ') }),
      },
    },
  });
  nvim = client;
  nvim.on('notification', (method, args) => {
    if (child !== nvimProcess) return;
    if (method === 'vimcanvas:change') {
      try { store?.record(args[0]); } catch (error) { reportError(error); }
    }
    if (method === 'vimcanvas:state-changed') scheduleBufferPublish();
    if (method === 'vimcanvas:clipboard' && clipboard) {
      const lines = args[0];
      if (Array.isArray(lines) && lines.every(x => typeof x === 'string')) {
        // Neovim's provider includes a trailing empty element for linewise
        // copies. Preserve intentional blank lines without adding another one.
        lastClipboard = { text: lines.join('\n') + (args[1] === 'V' && lines.at(-1) !== '' ? '\n' : ''), type: args[1] };
        Promise.resolve(clipboard.writeText(lastClipboard.text)).catch(reportError);
      }
    }
    if (method === 'redraw') {
      const events = normaliseRedraw(args);
      send('nvim:redraw', { events, revision: ++uiRevision });
      if (events.some(group => group[0] === 'flush')) scheduleBufferPublish();
    }
  });
  nvim.on('request', async (method, _args, response) => {
    if (method !== 'vimcanvas:clipboard-read') { client.rpcSession.respond(response, 'Unknown request', true); return; }
    try {
      const text = (await clipboard?.readText()) || '';
      const type = text === lastClipboard.text ? lastClipboard.type : 'v';
      client.rpcSession.respond(response, [(type === 'V' ? text.replace(/\r?\n$/, '') : text).split(/\r?\n/), type]);
    } catch (error) { reportError(error); client.rpcSession.respond(response, error.message, true); }
  });

  await client.request('nvim_ui_attach', [lastSize.columns, lastSize.rows, {
    rgb: true,
    ext_linegrid: true,
    ext_multigrid: false,
    ext_hlstate: false,
    ext_messages: false,
    ext_cmdline: false,
    ext_popupmenu: false,
    ext_tabline: false,
  }]);
  await client.request('nvim_exec2', [`augroup VimCanvasRenderer
    autocmd!
    autocmd BufWinEnter * setlocal conceallevel=0 concealcursor=
  augroup END
  setlocal conceallevel=0 concealcursor=
  set noshowmode noshowcmd`, { output: false }]);
  await client.request('nvim_exec_lua', [fs.readFileSync(path.join(APP_ROOT, 'runtime', 'images.lua'), 'utf8'), []]);
  const apiInfo = await client.request('nvim_get_api_info', []);
  const protocol = await client.request('nvim_exec_lua', [fs.readFileSync(path.join(APP_ROOT, 'runtime', 'session.lua'), 'utf8'), [apiInfo[0]]]);
  if (protocol.protocol !== 1) throw new Error('运行时协议不兼容，请修复安装');
  externalTimer = setInterval(() => {
    if (nvim === client && !shuttingDown) client.request('nvim_exec_lua', ["if not vim.api.nvim_get_mode().blocking then pcall(vim.cmd.checktime) end", []])
      .catch(error => { if (nvim === client) reportError(error); });
  }, 3000);
  externalTimer.unref?.();
  const profileLabel = spec.profile.name === 'user' ? 'user · 宿主机配置' : `${spec.profile.name} · 隔离环境`;
  send('nvim:status', { level: 'ready', message: `已连接 [${profileLabel}]：${spec.command}` });
  await publishBuffer();
  backendReady = true;
  if (queuedTargets.length && spec.backend === 'native') {
    const pending = queuedTargets; queuedTargets = []; await desktop.open(pending);
  }
  if (store?.candidates().length && !recovering) {
    recovering = true;
    try { await desktop.recover(); } finally { recovering = false; }
  }
  notifyDesktop();
}

async function restartBackend({ repair = false } = {}) {
  if (restarting) return;
  restarting = true;
  try {
    // Capture all live modified buffers before terminating a still-alive backend.
    if (nvim) {
      const previous = nvim;
      try { await previous.request('nvim_exec_lua', ['_G.vimcanvas_session.capture()', []]); }
      catch (error) { if (previous.rpcSession.connected) throw error; }
    }
    store?.flush();
    const child = nvimProcess;
    const previous = nvim;
    nvimProcess = null; nvim = null; cancelBackendWork();
    previous?.rpcSession.disconnect();
    if (child) {
      await new Promise(resolve => { child.once('exit', resolve); child.kill(); setTimeout(resolve, 2000).unref?.(); });
    }
    if (repair) runtimeOptions = prepareRuntime(process.resourcesPath, store.directory, { repair: true });
    store.buffers.clear();
    store.session = require('node:crypto').randomUUID();
    send('desktop:reset', {});
    await startWithErrorDialog();
  } finally { restarting = false; }
}

function registerIpc() {
  const trusted = event => windowRef && event.sender === windowRef.webContents
    && event.senderFrame === windowRef.webContents.mainFrame;
  ipcMain.handle('desktop:action', (event, action, payload) => {
    if (!trusted(event) || typeof action !== 'string') return { ok: false, message: '无效请求' };
    return perform(action, payload);
  });
  const setPreviewLayout = async (event, payload) => {
    if (!trusted(event) || !nvim) return false;
    const accepted = await nvim.request('nvim_exec_lua', [
      'return _G.vimcanvas_preview and _G.vimcanvas_preview.set_plan(...) or false', [payload]]);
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
      if ((process.env.VIMCANVAS_BACKEND || '').toLowerCase() === 'wsl') throw new Error('WSL 后端的图片读取暂未接入；请使用本机后端');
      const filePath = await nvim.request('nvim_exec_lua', [`
        local p = ...
        local b = vim.api.nvim_get_current_buf()
        if b ~= p.bufferId or vim.api.nvim_buf_get_changedtick(b) ~= p.changedtick then return vim.NIL end
        return vim.api.nvim_buf_get_name(b)`, [{ bufferId: payload.bufferId, changedtick: payload.changedtick }]]);
      if (filePath == null) return { ok: false, stale: true };
      const result = await imageLoader.load(filePath, payload.href);
      if (result.sourcePath && !watchedImages.has(result.sourcePath)) {
        if (watchedImages.size >= 256) {
          const [first, listener] = watchedImages.entries().next().value;
          fs.unwatchFile(first, listener); watchedImages.delete(first);
        }
        const listener = (now, before) => {
          if (now.mtimeMs !== before.mtimeMs || now.size !== before.size || now.ctimeMs !== before.ctimeMs) send('desktop:invalidate-images', {});
        };
        fs.watchFile(result.sourcePath, { persistent: false, interval: 1000 }, listener);
        watchedImages.set(result.sourcePath, listener);
      }
      return { ok: true, ...result };
    } catch (error) {
      const message = error.code === 'ENOENT' ? '找不到图片，请检查相对路径'
        : error.code === 'EACCES' || error.code === 'EPERM' ? '没有读取图片的权限' : error.message;
      return { ok: false, message };
    }
  });
  ipcMain.on('nvim:input', async (_event, keys) => {
    if (!trusted(_event)) return;
    if (!nvim || typeof keys !== 'string' || keys.length > 8192) return;
    try {
      await nvim.request('nvim_input', [keys]);
    } catch (error) {
      send('nvim:status', { level: 'error', message: error.message });
    }
  });

  ipcMain.on('nvim:resize', async (_event, size) => {
    if (!trusted(_event)) return;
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
    if (!trusted(_event)) return;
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

  ipcMain.handle('nvim:refresh-buffer', async event => {
    if (!trusted(event)) return false;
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
        if (response === 2) { quitRequested = false; return; }
        if (response === 0 && !await desktop.saveAll()) { quitRequested = false; return; }
      }
    }
    // Closing a disconnected window must retain the crashed backend's copies.
    if (nvim) store?.discardCurrent();
    closeApproved = true;
    windowRef?.close();
    if (quitRequested) app.quit();
  } catch (error) {
    quitRequested = false;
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
  const generation = lifecycleGeneration;
  let base = process.env;
  while (windowRef && !windowRef.isDestroyed() && !shuttingDown) {
    try {
      await startNeovim(base);
      return;
    } catch (error) {
      if (generation !== lifecycleGeneration) return;
      // A failure after spawn (e.g. RPC/protocol initialization) must not leave
      // an orphan backend running while the user retries or repairs the app.
      const failedChild = nvimProcess;
      const failedClient = nvim;
      nvimProcess = null; nvim = null;
      cancelBackendWork(); failedClient?.rpcSession.disconnect();
      if (failedChild && !failedChild.killed) failedChild.kill();
      if (!windowRef || windowRef.isDestroyed() || shuttingDown) return;
      send('nvim:status', { level: 'error', message: error.message });
      const canRetry = error.canUseIsolated === true;
      const { response } = await dialog.showMessageBox(windowRef, {
        type: 'error', title: 'Neovim 启动失败',
        message: canRetry ? '系统 Neovim 不可用' : '无法启动嵌入式 Neovim',
        detail: `${error.message}\n\n${app.isPackaged ? '请从“工具”选择修复内置运行时，或复制诊断报告。' : '请运行 npm run check 检查环境。'}`,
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
  lifecycleGeneration++;
  closeApproved = false;
  closePending = false;
  shuttingDown = false;
  windowRef = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 580,
    backgroundColor: '#0b0f14',
    title: 'VimCanvas',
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

  if (process.platform !== 'darwin') windowRef.removeMenu();
  installUiZoom(windowRef.webContents, process.platform, {
    initial: store?.settings.zoom || 100,
    onChange(percent) { if (store) { store.settings.zoom = percent; try { store.save(); } catch (error) { reportError(error); } } },
  });
  if (process.platform === 'darwin') {
    require('./src/mac-shortcuts.cjs').installMacShortcuts(windowRef.webContents, action => {
      if (action === 'quit') app.quit();
      else if (action === 'close') windowRef?.close();
      else if (['copy', 'cut', 'paste', 'undo', 'redo', 'select-all'].includes(action)) send('desktop:edit', action);
      else perform(action);
    });
  }
  windowRef.webContents.on('render-process-gone', (_event, details) => {
    try { store?.flush(); } catch (error) { reportError(error); }
    store?.log('Renderer stopped: ' + details.reason);
    dialog.showMessageBox(windowRef, { type: 'error', title: '界面意外退出', message: '未保存内容已保留在恢复副本中。',
      buttons: ['重新加载界面', '关闭'], defaultId: 0, cancelId: 1 }).then(({ response }) => {
      if (response === 0) { send('desktop:reset', {}); windowRef.webContents.reload(); }
      else { closeApproved = true; windowRef.close(); }
    });
  });
  windowRef.loadFile(path.join(APP_ROOT, 'renderer', 'index.html'));
  windowRef.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  windowRef.webContents.on('will-navigate', (event) => event.preventDefault());
  windowRef.webContents.on('did-finish-load', () => {
    if (nvim) restartBackend().catch(reportError);
    else startWithErrorDialog().catch(error => send('nvim:status', { level: 'error', message: error.message }));
  });
  windowRef.on('closed', () => {
    windowRef = null;
    stopBackend();
  });
}

function stopBackend() {
  lifecycleGeneration++;
  cancelBackendWork();
  const client = nvim, child = nvimProcess;
  nvim = null; nvimProcess = null;
  currentSpec = null;
  client?.rpcSession.disconnect();
  try { store?.flush(); } catch (error) { store?.log(error.message); }
  for (const [file, listener] of watchedImages) fs.unwatchFile(file, listener);
  watchedImages.clear();
  if (child && !child.killed) child.kill();
}

const brandMigration = configureUserData(app);
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, cwd) => {
    try {
      const targets = commandLineTargets(argv || [], Boolean(app.isPackaged), cwd);
      openExternalTargets(targets);
    } catch (error) { reportError(error); }
  });

  registerIpc();

  app.whenReady().then(() => {
    const dataDirectory = app.getPath ? app.getPath('userData') : path.join(APP_ROOT, 'work', 'desktop-test');
    store = new SessionStore(dataDirectory);
    if (brandMigration.migrated) store.log(`Migrated user-owned data from: ${brandMigration.sources.join(', ')}`);
    for (const message of brandMigration.errors) store.log('Brand migration warning: ' + message);
    store.onError = error => reportError(new Error(`恢复副本写入失败：${error.message}`));
    if (app.isPackaged) runtimeOptions = prepareRuntime(process.resourcesPath, dataDirectory);
    desktop = new DesktopActions({ client: () => nvim, window: () => windowRef, dialog, shell, store,
      notify: notifyDesktop, isNative: () => currentSpec?.backend !== 'wsl' });
    createWindow();
    if (Menu) {
      const item = (label, action, accelerator) => ({ label, accelerator, click: () => perform(action) });
      const mac = process.platform === 'darwin';
      const shortcut = (macKey, winKey) => mac ? macKey : winKey;
      const edit = (label, action, accelerator) => ({ label, accelerator,
        click: () => send('desktop:edit', action) });
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        ...(mac ? [{ label: 'VimCanvas', submenu: [item('关于 VimCanvas', 'about'), { type: 'separator' },
          { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' },
          { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
        { label: '文件', submenu: [item('新建', 'new', shortcut('Cmd+N', 'Ctrl+Shift+N')), item('打开文件…', 'open-file', shortcut('Cmd+O', 'Ctrl+Shift+O')),
          item('打开文件夹…', 'open-folder', shortcut('Cmd+Shift+O', 'Ctrl+Alt+O')), { type: 'separator' }, item('保存', 'save', 'CommandOrControl+S'),
          item('另存为…', 'save-as', 'CommandOrControl+Shift+S'), item('全部保存', 'save-all'), item('重命名…', 'rename'),
          item('移入回收站…', 'trash'), { type: 'separator' }, mac ? { role: 'close' } : { label: '退出', click: () => app.quit() }] },
        { label: '编辑', submenu: [
          ...(mac ? [edit('撤销', 'undo', 'Cmd+Z'), edit('重做', 'redo', 'Cmd+Shift+Z'), { type: 'separator' }] : []),
          edit('复制选区', 'copy', shortcut('Cmd+C', 'Ctrl+Shift+C')), edit('剪切选区', 'cut', shortcut('Cmd+X', 'Ctrl+Shift+X')),
          edit('粘贴', 'paste', shortcut('Cmd+V', 'Ctrl+Shift+V')), ...(mac ? [edit('全选', 'select-all', 'Cmd+A')] : [])] },
        { label: '工具', submenu: [item('恢复未保存副本…', 'recover'), item('重新连接 Neovim', 'reconnect'),
          item('修复内置运行时（保留配置与备份）', 'repair'), item('打开配置目录', 'config-folder'), item('打开恢复与日志目录', 'data-folder'), item('清除图片缓存', 'clear-cache')] },
        { label: '帮助', submenu: [item('复制诊断报告', 'diagnostics'), item('查看发布版本', 'updates'), item('关于', 'about')] },
        ...(mac ? [{ role: 'windowMenu' }] : []),
      ]));
    }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  }).catch(error => { dialog.showErrorBox?.('VimCanvas 启动失败', error.message); app.quit(); });
}

app.on('before-quit', event => {
  if (!closeApproved && windowRef && !windowRef.isDestroyed()) {
    event.preventDefault();
    quitRequested = true;
    requestWindowClose();
    return;
  }
  shuttingDown = true;
  stopBackend();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Main-process integration tests only; not exposed through preload or IPC.
module.exports.getNvimForTest = () => nvim;
module.exports.getDesktopForTest = () => desktop;
