'use strict';
const guiResult = require('./gui-test-result.cjs');
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { source: sample, pdfFixture } = require('./latex-paper-fixture.cjs');
const { createLatexProvider } = require('../src/latex-preview.cjs');
const provider = createLatexProvider(require('katex'));
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.VIMCANVAS_QA_OUTPUT || path.join(root, 'work/latex-paper-gui'));
fs.mkdirSync(output, { recursive: true });
const original = process.env.VIMCANVAS_PAPER;
const source = original ? fs.readFileSync(original, 'utf8').trimEnd() : sample.trimEnd();
const parsed = provider.parse({ text: source });
assert.deepEqual(parsed.diagnostics, [], 'all supported formulas in the regression paper must parse');
const file = path.join(output, 'paper.tex');
fs.writeFileSync(file, source + '\n');
const originals = [];
const stamp = file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  mtimeMs: fs.statSync(file).mtimeMs });
if (original) {
  originals.push(stamp(original));
  for (const block of parsed.blocks.filter(b => b.kind === 'image')) for (const image of block.images) {
    const input = path.resolve(path.dirname(original), image.href);
    assert.equal(path.dirname(input), path.dirname(original), 'real-paper test copies only adjacent, explicitly referenced figures');
    originals.push(stamp(input)); fs.copyFileSync(input, path.join(output, path.basename(input)));
  }
} else {
  fs.writeFileSync(path.join(output, 'figure.pdf'), pdfFixture());
  fs.writeFileSync(path.join(output, 'broken.pdf'), '%PDF-1.7\ninvalid');
}
process.env.VIMCANVAS_START_FILE = file;
process.env.VIMCANVAS_PROFILE = 'clean'; process.env.VIMCANVAS_TEST_MODE = '1';
app.setPath('userData', guiResult.freshProfile(output));
const report = { version: require('../package.json').version, originalPaper: Boolean(original), passed: false,
  counts: parsed.blocks.reduce((a, b) => (a[b.kind] = (a[b.kind] || 0) + 1, a), {}), checks: [] };
const log = text => { report.checks.push(text); console.log(text); fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let complete = false, failed = false;
async function stop() {
  try { await require('../main.cjs').getNvimForTest()?.request('nvim_command', ['qa!']); } catch {}
}
async function run(win) {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const until = async (code, label, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await evaluate(code)) return; await delay(50); }
    throw new Error('Timeout: ' + label + '\n' + JSON.stringify(await evaluate(`({status:document.querySelector('#preview-status').textContent,images:[...document.querySelectorAll('.image-message')].map(e=>e.textContent),buffer:window.__vimcanvasTest?.buffer()?.viewport,presentation:window.__vimcanvasTest?.presentation()})`)));
  };
  await until(`window.__vimcanvasTest?.buffer()?.filePath===${JSON.stringify(file)}`, 'real buffer');
  const client = require('../main.cjs').getNvimForTest();
  const lua = code => client.request('nvim_exec_lua', [code, []]);
  const show = async block => {
    await lua(`vim.api.nvim_win_set_cursor(0,{${Math.max(1, block.start)},0}); vim.cmd('normal! zt')`);
    await evaluate('window.vimcanvas.refreshBuffer()');
    await until(`!!document.querySelector('.inline-block[data-start-line="${block.start + 1}"]')`, 'block ' + (block.start + 1));
    return `.inline-block[data-start-line="${block.start + 1}"]`;
  };
  await lua('vim.wo.wrap=false; vim.wo.scrolloff=0; vim.wo.number=false; vim.wo.relativenumber=false; vim.wo.signcolumn="no"');
  await evaluate(`window.__paperErrors=[]; window.addEventListener('error', e=>window.__paperErrors.push(e.message));
    window.__vimcanvasTest.applyDisplaySettings({editorFontFamily:'Cascadia Mono',editorFontSize:16,editorLineHeight:23,previewFontFamily:'Segoe UI',previewFontSize:20})`);
  win.webContents.setZoomFactor(0.8);
  const tick = await evaluate('window.__vimcanvasTest.buffer().changedtick');
  const paragraphs = parsed.blocks.filter(b => b.kind === 'latex-inline' && b.source.length > 600);
  const selections = original ? [paragraphs[0], ...paragraphs.sort((a,b)=>b.source.length-a.source.length).slice(0,2)] : paragraphs;
  for (const [width, height, zoom] of [[1440,900,0.8],[960,760,1]]) {
    win.setContentSize(width, height); win.webContents.setZoomFactor(zoom); await delay(300);
    for (const block of selections.filter(Boolean)) {
      const selector = await show(block);
      await until(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e && e.scrollHeight<=e.clientHeight+1;})()`, 'long paragraph height');
    }
  }
  log('PASS long paragraphs at 20px, 80%/100% zoom and wide/narrow windows without vertical clipping');
  // Preview-only font changes do not necessarily resize Neovim's grid.
  // They must still produce a new intrinsic-height plan.
  const long = selections.find(Boolean);
  if (long) {
    await evaluate(`window.__vimcanvasTest.applyDisplaySettings({...window.__vimcanvasTest.displaySettings(),previewFontSize:28})`);
    const selector = await show(long);
    await until(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e && e.scrollHeight<=e.clientHeight+1;})()`, 'preview-only font relayout');
    await lua('vim.wo.wrap=true');
    await evaluate('window.vimcanvas.refreshBuffer()');
    await until(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e && e.scrollHeight<=e.clientHeight+1;})()`, 'native source wrap height');
    await lua('vim.wo.wrap=false');
    await evaluate(`window.__vimcanvasTest.applyDisplaySettings({...window.__vimcanvasTest.displaySettings(),previewFontSize:20})`);
    log('PASS preview-only font change and wrapped native source retain full content');
  }
  win.setContentSize(1440,900); win.webContents.setZoomFactor(0.8); await delay(300);
  if (!original) {
    const block = parsed.blocks.find(b => b.start === 7);
    const selector = await show(block);
    assert.equal(block.end, 9);
    assert(await evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent.includes('A plain first source line continues')`));
    await guiResult.settlePage(win);
    fs.writeFileSync(path.join(output, 'paragraph.png'), (await win.webContents.capturePage()).toPNG());
    const rect = await evaluate(`(()=>{let r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+15,y:r.y+15};})()`);
    const zoom = win.webContents.getZoomFactor(); win.focus();
    for (const type of ['mouseDown','mouseUp']) win.webContents.sendInputEvent({type, x:Math.round(rect.x*zoom), y:Math.round(rect.y*zoom), button:'left',clickCount:1});
    await until(`window.__vimcanvasTest.buffer().cursorLine===7 && !document.querySelector(${JSON.stringify(selector)})`, 'paragraph click reveals full source range');
    log('PASS multiline paragraph joins plain/math/citation lines and click reveals original source');
  }
  for (const block of parsed.blocks.filter(b=>b.kind==='latex-math')) {
    const selector = await show(block);
    assert(await evaluate(`!!document.querySelector(${JSON.stringify(selector + ' .katex')})`));
  }
  log('PASS all ' + report.counts['latex-math'] + ' display formulas in real Chromium');
  let images = 0;
  for (const block of parsed.blocks.filter(b=>b.kind==='image' && !b.images[0].href.includes('broken'))) {
    const selector = await show(block);
    await until(`document.querySelector(${JSON.stringify(selector + ' img')})?.naturalWidth>0`, 'PDF decoded: ' + block.images[0].href);
    assert(await evaluate(`document.querySelector(${JSON.stringify(selector + ' figcaption')}).textContent.includes('PDF 第 1/')`));
    if (!images) {
      await guiResult.settlePage(win);
      fs.writeFileSync(path.join(output, 'pdf-figure.png'), (await win.webContents.capturePage()).toPNG());
      if (!original) assert(await evaluate(`(()=>{const img=document.querySelector(${JSON.stringify(selector + ' img')});const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const p=ctx.getImageData(80,200,1,1).data;return p[0]>240 && p[1]<10 && p[2]<10;})()`), 'PDF actual vector pixel is red, not blank');
    }
    images++;
  }
  assert.equal(await evaluate('globalThis.__pdfExecuted'), undefined);
  if (!original) {
    const selector = await show(parsed.blocks.find(b=>b.kind==='image' && b.images[0].href.includes('broken')));
    await until(`document.querySelector(${JSON.stringify(selector+' .image-message')})?.textContent.includes('失败')`, 'malformed PDF error placeholder');
  }
  log('PASS ' + images + ' PDF figures decoded; passive first-page rendering, no PDF JavaScript execution');
  assert.equal(await evaluate('window.__vimcanvasTest.buffer().changedtick'), tick);
  assert.equal(await evaluate('window.__vimcanvasTest.buffer().modified'), false);
  assert.equal(fs.readFileSync(file, 'utf8'), source+'\n');
  for (const item of originals) assert.deepEqual(stamp(item.file), item);
  assert.deepEqual(await evaluate('window.__paperErrors'), []);
  log('PASS source/tick/modified unchanged; original paper and figures retain hashes and mtimes');
  report.passed = true; log('PASS paper GUI regression'); guiResult.pass();
}
app.on('browser-window-created', (_event, win) => win.webContents.once('did-finish-load', async () => {
  try { await run(win); } catch (error) {
    failed = true; log('FAIL ' + error.stack);
    try { fs.writeFileSync(path.join(output,'failure.png'), (await win.webContents.capturePage()).toPNG()); } catch {}
  }
  complete = true; await stop();
}));
setTimeout(()=>{if(!complete){failed=true;log('FAIL timeout');stop();}},180000).unref();
app.on('will-quit',()=>{if(failed)app.exit(1);});
require('../main.cjs');
