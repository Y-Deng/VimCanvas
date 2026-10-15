'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { attachManagedNvim: attach } = require('../src/rpc-session.cjs');
const assert = require('node:assert/strict');
const { toIpcValue } = require('../src/rpc-values.cjs');

const root = path.resolve(__dirname, '..');
const spec = require('../src/backend-launch.cjs').resolveBackend({ ...process.env, VIMCANVAS_PROFILE: 'clean', VIMCANVAS_BACKEND: 'native' });
const nvimBinary = spec.command;
const example = path.join(root, 'examples', 'welcome.md');

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function run() {
  const processRef = spawn(nvimBinary, [...spec.profile.args, '--headless', '--embed', '-n', example], {
    env: spec.profile.env,
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  processRef.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const client = attach({
    proc: processRef,
    options: { logger: { debug() {}, info() {}, warn() {}, error() {} } },
  });
  const eventNames = new Set();
  let notificationCount = 0;
  let sampleShape = null;
  let cursorEventSample = null;
  let gridLineEventSample = null;
  const modeChanges = [];
  const ipcErrors = [];
  let viewportHandleWasNormalized = false;
  let latestViewport = null;
  client.on('notification', (method, args) => {
    if (method !== 'redraw') return;
    try {
      const wire = structuredClone(toIpcValue(args));
      for (const group of wire) {
        if (group[0] === 'win_viewport') {
          viewportHandleWasNormalized = typeof group[1][1] === 'number';
          latestViewport = group[group.length - 1];
        }
      }
    } catch (error) { ipcErrors.push(error.message); }
    notificationCount += 1;
    if (!sampleShape) sampleShape = args;
    const batch = Array.isArray(args) && args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
    for (const group of batch || []) {
      if (Array.isArray(group) && typeof group[0] === 'string') {
        eventNames.add(group[0]);
        if (group[0] === 'grid_cursor_goto') cursorEventSample = group;
        if (group[0] === 'grid_line' && !gridLineEventSample) gridLineEventSample = group;
        if (group[0] === 'mode_change') {
          for (const occurrence of group.slice(1)) {
            if (typeof occurrence?.[0] === 'string') modeChanges.push(occurrence[0]);
          }
        }
      }
    }
  });

  try {
    await client.request('nvim_ui_attach', [84, 28, { rgb: true, ext_linegrid: true }]);
    await client.request('nvim_exec2', [`augroup VimCanvasRenderer
      autocmd!
      autocmd BufWinEnter * setlocal conceallevel=0 concealcursor=
    augroup END
    setlocal conceallevel=0 concealcursor=
    set noshowmode noshowcmd`, { output: false }]);
    await delay(180);
    const viewportSamples = [];
    for (const keys of ['gg', '2j', 'l', 'h', 'G', 'k']) {
      await client.request('nvim_input', [keys]);
      await delay(50);
      const view = await client.request('nvim_exec_lua', [fs.readFileSync(path.join(root, 'runtime/snapshot.lua'), 'utf8'), []]);
      assert(latestViewport && Number.isInteger(latestViewport[3]));
      viewportSamples.push({ rpc: latestViewport.slice(2, 4), snapshot: [view.viewport.topLine, view.viewport.bottomLine] });
      process.stdout.write(`[VIEWPORT] ${keys}: rpc=${JSON.stringify(latestViewport)}, snapshot=${JSON.stringify(view.viewport)}\n`);
    }
    for (const sample of viewportSamples.slice(1, 4)) {
      assert.deepEqual(sample.rpc, viewportSamples[0].rpc);
      assert.deepEqual(sample.snapshot, viewportSamples[0].snapshot);
    }
    process.stdout.write('[OK] Stationary cursor movement preserves each viewport source independently\n');
    await client.request('nvim_ui_try_resize', [96, 32]);
    await client.request('nvim_input', ['G']);
    await delay(60);
    await client.request('nvim_input', ['o']);
    await delay(100);
    const insertApiMode = await client.request('nvim_get_mode', []);
    const insertSnapshot = await client.request('nvim_exec_lua', [fs.readFileSync(path.join(root, 'runtime/snapshot.lua'), 'utf8'), []]);
    const snapshotLua = fs.readFileSync(path.join(root, 'runtime/snapshot.lua'), 'utf8');
    const acknowledged = { bufferId: insertSnapshot.bufferId, changedtick: insertSnapshot.changedtick };
    assert.equal(typeof insertSnapshot.text, 'string');
    const metadata = await client.request('nvim_exec_lua', [snapshotLua, [acknowledged]]);
    assert.equal(metadata.text, undefined);
    assert.equal(metadata.changedtick, acknowledged.changedtick);
    process.stdout.write('[OK] Unchanged-buffer snapshot omits full text\n');
    process.stdout.write(`[INFO] Insert API mode=${insertApiMode.mode}, Lua snapshot mode=${insertSnapshot.mode}\n`);
    await client.request('nvim_input', ['PROTOCOL_SMOKE_OK']);
    await delay(60);
    const changedSnapshot = await client.request('nvim_exec_lua', [snapshotLua, [acknowledged]]);
    assert(changedSnapshot.changedtick > acknowledged.changedtick);
    assert(changedSnapshot.text.includes('PROTOCOL_SMOKE_OK'));
    const forcedSnapshot = await client.request('nvim_exec_lua', [snapshotLua, [{}]]);
    assert.equal(forcedSnapshot.text, changedSnapshot.text);
    const otherBufferSnapshot = await client.request('nvim_exec_lua', [snapshotLua,
      [{ bufferId: -1, changedtick: changedSnapshot.changedtick }]]);
    assert.equal(otherBufferSnapshot.text, changedSnapshot.text);
    process.stdout.write('[OK] Edits, explicit refresh and buffer identity mismatch return complete current text\n');
    await client.request('nvim_input', ['<Esc>']);
    await delay(120);
    await client.request('nvim_set_option_value', ['mouse', 'a', { scope: 'global' }]);
    // Establish a deterministic viewport instead of assuming how many sample
    // lines wrapped while jumping to EOF (the sample content can change).
    await client.request('nvim_command', ['normal! 22Gzt']);
    await client.request('nvim_command', ['redraw!']);
    await delay(70);
    await client.request('nvim_input_mouse', ['left', 'press', '', 0, 0, 8]);
    await client.request('nvim_input_mouse', ['left', 'release', '', 0, 0, 8]);
    await delay(100);

    const lines = await client.request('nvim_buf_get_lines', [0, 0, -1, true]);
    const [mode, filetype, bufferName, mouseCursor, windowId, concealLevel, concealCursor,
      showMode, showCommand] = await Promise.all([
      client.request('nvim_get_mode', []),
      client.request('nvim_get_option_value', ['filetype', { buf: 0 }]),
      client.request('nvim_buf_get_name', [0]),
      client.request('nvim_win_get_cursor', [0]),
      client.request('nvim_get_current_win', []),
      client.request('nvim_get_option_value', ['conceallevel', { win: 0 }]),
      client.request('nvim_get_option_value', ['concealcursor', { win: 0 }]),
      client.request('nvim_get_option_value', ['showmode', { scope: 'global' }]),
      client.request('nvim_get_option_value', ['showcmd', { scope: 'global' }]),
    ]);
    const screenPosition = await client.request('nvim_call_function', [
      'screenpos',
      [windowId, mouseCursor[0], mouseCursor[1] + 1],
    ]);
    const requiredEvents = ['grid_resize', 'grid_line', 'grid_cursor_goto', 'flush'];
    const missing = requiredEvents.filter((name) => !eventNames.has(name));
    const inserted = lines.includes('PROTOCOL_SMOKE_OK');
    const normalMode = mode.mode === 'n';
    const latestGridCursor = cursorEventSample?.[1];
    const mouseMoved = mouseCursor[0] === 22 && mouseCursor[1] === 8
      && latestGridCursor?.[0] === 1 && latestGridCursor?.[1] === 0 && latestGridCursor?.[2] === 8;
    const screenPositionValid = Number(screenPosition?.row) > 0 && Number(screenPosition?.col) > 0;
    const concealDisabled = concealLevel === 0 && concealCursor === '';
    const duplicateModeUiDisabled = showMode === false && showCommand === false;
    const modeTransitionsReported = modeChanges.includes('insert') && modeChanges.includes('normal');

    process.stdout.write(`[OK] UI attach produced ${notificationCount} redraw notifications.\n`);
    process.stdout.write(`[${missing.length === 0 ? 'OK' : 'FAIL'}] Required events: ${requiredEvents.join(', ')}\n`);
    process.stdout.write(`[${inserted ? 'OK' : 'FAIL'}] Input round-trip: ${inserted ? 'buffer contains marker' : 'marker missing'}\n`);
    process.stdout.write(`[${normalMode ? 'OK' : 'FAIL'}] Mode after <Esc>: ${mode.mode}\n`);
    process.stdout.write(`[${mouseMoved ? 'OK' : 'FAIL'}] Mouse cursor round-trip: [${mouseCursor.join(', ')}]\n`);
    process.stdout.write(`[${screenPositionValid ? 'OK' : 'FAIL'}] Cursor screen position: ${JSON.stringify(screenPosition)}\n`);
    process.stdout.write(`[${concealDisabled ? 'OK' : 'FAIL'}] Editable source is unconcealed: level=${concealLevel}, cursor=${JSON.stringify(concealCursor)}\n`);
    process.stdout.write(`[${duplicateModeUiDisabled ? 'OK' : 'FAIL'}] Canvas mode/showcmd duplicates are disabled\n`);
    process.stdout.write(`[${modeTransitionsReported ? 'OK' : 'FAIL'}] UI mode_change reported Insert and Normal\n`);
    process.stdout.write(`[${ipcErrors.length === 0 && viewportHandleWasNormalized ? 'OK' : 'FAIL'}] Every real redraw packet is IPC-cloneable, including window handles\n`);
    process.stdout.write(`[${filetype === 'markdown' ? 'OK' : 'FAIL'}] Preview metadata: filetype=${filetype}, name=${path.basename(bufferName)}\n`);
    process.stdout.write(`[INFO] Event set: ${[...eventNames].sort().join(', ')}\n`);
    process.stdout.write(`[INFO] Mode changes: ${JSON.stringify(modeChanges)}\n`);
    process.stdout.write(`[INFO] Notification outer shape: ${Array.isArray(sampleShape) ? `array(${sampleShape.length})` : typeof sampleShape}\n`);
    process.stdout.write(`[INFO] Cursor event shape: ${JSON.stringify(cursorEventSample)}\n`);
    process.stdout.write(`[INFO] Grid line shape: ${JSON.stringify(gridLineEventSample?.slice(0, 3))}\n`);

    if (missing.length > 0 || !inserted || !normalMode || !mouseMoved
      || !screenPositionValid || !concealDisabled || !duplicateModeUiDisabled
      || !modeTransitionsReported || ipcErrors.length || !viewportHandleWasNormalized || filetype !== 'markdown') process.exitCode = 1;
  } finally {
    try {
      await client.request('nvim_command', ['qa!']);
    } catch {
      processRef.kill();
    }
    await delay(60);
    if (!processRef.killed) processRef.kill();
    if (stderr.trim()) process.stdout.write(`[NVIM STDERR] ${stderr.trim()}\n`);
  }
}

run().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
