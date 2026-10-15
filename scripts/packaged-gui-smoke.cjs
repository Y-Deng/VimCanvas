'use strict';
// Launch the real signed app through macOS LaunchServices, with a disposable
// user-data-dir. CDP is enabled only by this local test's launch arguments.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const layout = require('../src/runtime-platform.cjs').runtimeLayout();
assert.equal(process.platform, 'darwin');
const requested = process.argv.find(value => value.startsWith('--app='))?.slice(6);
const releaseReport = path.join(root, 'work/release-report-mac.json');
const installed = fs.existsSync(releaseReport) && JSON.parse(fs.readFileSync(releaseReport, 'utf8')).dmgInstallation?.copiedTo;
const appRoot = path.resolve(requested || installed || path.join(root, 'dist', layout.unpacked, 'VimCanvas.app'));
assert(fs.existsSync(appRoot), 'Build the package first');
const output = fs.mkdtempSync(path.join(root, 'work/packaged-gui-'));
const profile = path.join(output, 'profile');
fs.mkdirSync(profile);
const md = path.join(output, '中文 welcome.md'), tex = path.join(output, '中文 welcome.tex');
const paper = path.join(output, 'paper regression.tex');
const paperFixture = require('./latex-paper-fixture.cjs');
fs.writeFileSync(paper, paperFixture.source);
fs.writeFileSync(path.join(output, 'figure.pdf'), paperFixture.pdfFixture());
fs.writeFileSync(path.join(output, 'broken.pdf'), '%PDF-1.7\ninvalid');
fs.copyFileSync(path.join(root, 'examples/welcome.md'), md);
fs.copyFileSync(path.join(root, 'examples/welcome.tex'), tex);
fs.cpSync(path.join(root, 'examples/images'), path.join(output, 'images'), { recursive: true });
const stderr = path.join(output, 'stderr.log');
const report = { platform: process.platform, arch: process.arch, app: appRoot, profile,
  started: new Date().toISOString(), passed: false, scope: 'actual LaunchServices cold/hot open, isolated signed app GUI on development machine' };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const progress = message => console.log(message);
const until = async (fn, label) => {
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) { const value = await fn(); if (value) return value; await delay(100); }
  throw new Error('Timeout: ' + label);
};
async function connect(url) {
  const socket = new WebSocket(url), pending = new Map(); let id = 0;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.close(); reject(new Error('CDP connection timeout')); }, 10000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', event => { clearTimeout(timer); reject(event.error || new Error('CDP connection failed')); }, { once: true });
  });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data), call = pending.get(message.id);
    if (call) { pending.delete(message.id); clearTimeout(call.timer); message.error ? call.reject(new Error(JSON.stringify(message.error))) : call.resolve(message.result); }
  });
  socket.addEventListener('close', () => { for (const call of pending.values()) { clearTimeout(call.timer); call.reject(new Error('CDP closed')); } pending.clear(); });
  return { close: () => socket.close(), send: (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); reject(new Error('CDP command timeout: ' + method)); }, 30000);
    pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params }));
  }) };
}
let launcher, browser, page, appPid;
async function run() {
  launcher = spawn('/usr/bin/open', ['-n', '-W', '-a', appRoot, '-o', path.join(output, 'stdout.log'), '--stderr', stderr,
    '--env', 'VIMCANVAS_TEST_MODE=1', '--env', 'VIMCANVAS_PROFILE=lazyvim', '--env', 'VIMCANVAS_BACKEND=native',
    '--env', 'VIMCANVAS_NVIM=', '--env', 'PATH=/usr/bin:/bin:/usr/sbin:/sbin', md,
    '--args', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'],
  { cwd: output, stdio: ['ignore', 'pipe', 'pipe'] });
  launcher.stderr.on('data', data => fs.appendFileSync(path.join(output, 'launcher.log'), data));
  const browserUrl = await until(() => fs.existsSync(stderr) && fs.readFileSync(stderr, 'utf8').match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1], 'debug endpoint from actual app');
  browser = await connect(browserUrl);
  const processes = (await browser.send('SystemInfo.getProcessInfo')).processInfo;
  appPid = processes.find(item => item.type.toLowerCase() === 'browser')?.id;
  assert(Number.isInteger(appPid), 'Could not identify test app process: ' + JSON.stringify(processes));
  report.appPid = appPid;
  progress('Connected to test app PID ' + appPid);
  const port = new URL(browserUrl).port;
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json()).find(item => item.type === 'page' && item.url.endsWith('/renderer/index.html')), 'loaded app window');
  page = await connect(target.webSocketDebuggerUrl);
  async function evaluate(expression) {
    const response = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  const ready = file => until(() => evaluate(`window.__vimcanvasTest?.buffer()?.filePath === ${JSON.stringify(file)} && document.querySelector('#connection-status').dataset.level === 'ready'`), 'ready: ' + file);
  await ready(md);
  progress('PASS actual app cold open');
  const state = await evaluate('window.vimcanvas.desktop("state")');
  assert(state.ok && state.value.packaged && state.value.profile === 'lazyvim');
  assert.equal(state.value.dataDirectory, profile);
  assert.equal(state.value.configDirectory, path.join(profile, 'config/nvim'));
  const capture = async name => {
    await until(() => evaluate("![...document.querySelectorAll('.image-message')].some(e=>!e.hidden && e.textContent.includes('正在加载'))"), 'packaged images loaded');
    await evaluate(`(async()=>{await document.fonts.ready; await Promise.all([...document.querySelectorAll('.inline-preview img[src]')].map(i=>i.decode())); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));})()`);
    await delay(200);
    const screenshot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(screenshot.data, 'base64'));
  };
  await until(() => evaluate("document.querySelectorAll('.inline-preview .katex').length > 0"), 'packaged Markdown formulas');
  await capture('markdown');
  progress('PASS packaged Markdown screenshot and isolated data');
  const openHot = spawnSync('/usr/bin/open', ['-a', appRoot, tex], { encoding: 'utf8', timeout: 10000 });
  assert.equal(openHot.status, 0, openHot.stderr);
  await ready(tex);
  await until(() => evaluate("document.querySelectorAll('.inline-preview .katex').length > 0"), 'packaged LaTeX formulas');
  await capture('latex');
  progress('PASS actual app hot open and LaTeX screenshot');
  const openPaper = spawnSync('/usr/bin/open', ['-a', appRoot, paper], { encoding: 'utf8', timeout: 10000 });
  assert.equal(openPaper.status, 0, openPaper.stderr);
  await ready(paper);
  await evaluate(`window.__vimcanvasTest.applyDisplaySettings({editorFontFamily:'Cascadia Mono',editorFontSize:16,editorLineHeight:23,previewFontFamily:'Segoe UI',previewFontSize:20})`);
  await evaluate(`window.vimcanvas.input('5Gzt')`);
  await until(() => evaluate(`(()=>{const e=document.querySelector('.inline-latex-inline[data-start-line="6"]');return e && e.scrollHeight<=e.clientHeight+1;})()`), 'packaged long paragraph height');
  await capture('paper-paragraph');
  await evaluate(`window.vimcanvas.input('16Gzt')`);
  await until(() => evaluate(`document.querySelector('.inline-image[data-start-line="17"] img')?.naturalWidth===800`), 'packaged offline PDF worker, fonts and vector decode');
  assert.equal(await evaluate('globalThis.__pdfExecuted'), undefined);
  assert.equal(await evaluate('window.__vimcanvasTest.buffer().modified'), false);
  await capture('paper-pdf');
  report.paperPreview = 'PASS packaged 20px long paragraph and offline PDF worker/font/vector rendering, no PDF script execution';
  progress('PASS packaged long paragraph and passive PDF preview');
  assert(fs.existsSync(path.join(profile, 'profiles')));
  const sources = require('@electron/asar').extractFile(path.join(appRoot, 'Contents/Resources/app.asar'), 'main.cjs');
  assert(sources.equals(fs.readFileSync(path.join(root, 'main.cjs'))), 'GUI app is stale');
  report.coldOpen = 'PASS actual LaunchServices cold launch with file';
  report.hotOpen = 'PASS actual LaunchServices file event in existing app';
  report.markdownAndLatex = 'PASS packaged Chromium formulas, fonts, screenshot capture';
  report.dataIsolation = 'PASS disposable user-data-dir, packaged LazyVim, minimal PATH';
  // CDP key events bypass Electron's before-input-event/menu accelerator path.
  // Exercise native Command-Q in macos-gui-smoke with sendInputEvent; here send
  // a real macOS quit AppleEvent to this exact disposable app instance.
  const quit = spawnSync('/usr/bin/osascript', ['-e', `tell application ${JSON.stringify(appRoot)} to quit`], { encoding: 'utf8', timeout: 10000 });
  assert.equal(quit.status, 0, quit.stderr);
  await until(() => launcher.exitCode !== null, 'macOS quit event exits app');
  assert.equal(launcher.exitCode, 0);
  report.quit = 'PASS macOS quit AppleEvent and process exit; Command-Q checked separately in native GUI suite';
  report.passed = true;
}
run().catch(error => { report.error = error.stack; process.exitCode = 1; console.error(error.stack); }).finally(async () => {
  page?.close(); browser?.close();
  if (appPid && launcher?.exitCode === null) { try { process.kill(appPid, 'SIGTERM'); } catch {} }
  if (launcher?.exitCode === null) launcher.kill();
  report.completed = new Date().toISOString();
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(root, 'work/packaged-gui-report-mac.json'), JSON.stringify({ ...report, output }, null, 2));
  console.log((report.passed ? 'PASS' : 'FAIL') + ' packaged macOS GUI: ' + output);
  // Do not leave a failed CDP close handshake holding the test runner open.
  setTimeout(() => process.exit(report.passed ? 0 : 1), 500).unref();
});
