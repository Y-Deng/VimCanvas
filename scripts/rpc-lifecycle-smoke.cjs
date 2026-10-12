'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter, once } = require('node:events');
const { Writable, PassThrough } = require('node:stream');
const { spawn } = require('node:child_process');
const { attachManagedNvim } = require('../src/rpc-session.cjs');
const { resolveBackend } = require('../src/backend-launch.cjs');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
const report = path.join(root, 'work/rpc-lifecycle-report.txt');
fs.writeFileSync(report, 'RPC lifecycle regression\n');
const log = message => { fs.appendFileSync(report, message + '\n'); console.log(message); };
const logger = { debug() {}, info() {}, warn() {}, error() {} };
const children = [];
let completed = false;
const watchdog = setTimeout(() => { log('FAIL watchdog'); process.exit(1); }, 20000);
process.on('exit', () => { for (const proc of children) proc.kill(); if (!completed) process.exitCode = 1; });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function deadline(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('RPC did not settle after disconnect')), 3000);
  })]); } finally { clearTimeout(timer); }
}
async function backend() {
  const spec = resolveBackend({ ...process.env, VIMCANVAS_PROFILE: 'clean', VIMCANVAS_BACKEND: 'native', VIMCANVAS_NVIM: '' });
  const proc = spawn(spec.command, ['--embed', '--headless', '--clean', '-n'], {
    env: spec.profile.env, cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  children.push(proc);
  const client = attachManagedNvim({ proc, options: { logger } });
  return { proc, client };
}
(async () => {
  // Deterministic initial-handshake EPIPE, without a global error suppressor.
  const proc = new EventEmitter(); proc.exitCode = null; proc.signalCode = null;
  proc.stdout = new PassThrough(); let writes = 0, disconnects = 0;
  proc.stdin = new Writable({ write(_data, _encoding, callback) {
    writes++; callback(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
  } });
  const broken = attachManagedNvim({ proc, options: { logger }, onDisconnect() { disconnects++; } });
  await assert.rejects(deadline(broken.request('nvim_get_mode', [])), /NVIM_DISCONNECTED/);
  assert.equal(broken.rpcSession.pending, 0);
  assert.equal(disconnects, 1);
  const before = writes;
  await assert.rejects(broken.request('nvim_input', ['j']), /NVIM_DISCONNECTED/);
  let replied = false;
  assert.equal(broken.rpcSession.respond({ send() { replied = true; } }, 'late clipboard'), false);
  assert.equal(writes, before); assert.equal(replied, false);
  proc.stdout.end();
  log('PASS initial API handshake EPIPE settles callers; closed request/clipboard never writes');

  for (let iteration = 0; iteration < 12; iteration++) {
    const { proc: child, client } = await backend();
    await client.request('nvim_get_mode', []);
    const exited = once(child, 'exit');
    let work;
    if (iteration % 3 === 0) {
      // Mirrors GUI redraw/periodic RPCs racing a normal :qa! shutdown.
      work = [client.request('nvim_command', ['qa!'])];
      for (let i = 0; i < 24; i++) work.push(client.request('nvim_get_mode', []));
    } else if (iteration % 3 === 1) {
      work = [client.request('nvim_exec_lua', ['os.exit(7)', []])];
      for (let i = 0; i < 24; i++) work.push(client.request('nvim_get_current_line', []));
    } else {
      work = [client.request('nvim_command', ['sleep 10'])];
      for (let i = 0; i < 24; i++) work.push(client.request('nvim_get_mode', []));
      setTimeout(() => child.kill(), 10);
    }
    const results = await deadline(Promise.allSettled(work));
    await deadline(exited);
    assert(results.some(result => result.status === 'rejected'));
    assert.equal(client.rpcSession.connected, false);
    assert.equal(client.rpcSession.pending, 0);
    await assert.rejects(client.request('nvim_input', ['j']), /NVIM_DISCONNECTED/);
  }
  log('PASS 12 real Neovim exit/crash/kill cycles with 25 in-flight requests per cycle');
  const { proc: last, client: healthy } = await backend();
  assert.equal(await healthy.request('nvim_eval', ['6 * 7']), 42);
  const delayed = healthy.request('nvim_command', ['sleep 100m']);
  // Install a rejection handler before canceling this connection.
  const rejected = assert.rejects(delayed, /NVIM_DISCONNECTED/);
  await pause(15); healthy.rpcSession.disconnect(); await rejected;
  await pause(150); // A late successful reply must not become a transport error.
  assert.equal(healthy.rpcSession.pending, 0);
  last.kill();
  log('PASS new connection works and late replies from canceled sessions are ignored');
  completed = true;
})().catch(error => { log('FAIL ' + error.stack); process.exitCode = 1; }).finally(() => {
  clearTimeout(watchdog); for (const proc of children) proc.kill();
});
