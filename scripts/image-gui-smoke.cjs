'use strict';
const guiResult = require('./gui-test-result.cjs');
// Dedicated Electron + real Neovim image regression. No user files are edited.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.VIMCANVAS_QA_OUTPUT || path.join(root, 'work/vimcanvas-images-gui'));
fs.mkdirSync(output, {recursive:true});
fs.cpSync(path.join(root,'examples/images'), path.join(output,'images'), {recursive:true});
// A real PNG in addition to SVG: tiny deterministic raster fixture, not AI art.
fs.writeFileSync(path.join(output,'images/pixel.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=', 'base64'));
const fixture = path.join(output, 'images.md');
const source = '# Images\n\n![SVG](./images/vimcanvas-layers.svg)\n\nAfter the picture\n\n![PNG](./images/pixel.png)\n\n![Missing](./images/missing.png)\n\nEnd';
fs.writeFileSync(fixture, source + '\n');
process.env.VIMCANVAS_START_FILE=fixture;
process.env.VIMCANVAS_PROFILE='clean';
process.env.VIMCANVAS_TEST_MODE='1';
app.setPath('userData', guiResult.freshProfile(output));
const report=[`START ${new Date().toISOString()} VimCanvas ${require('../package.json').version}`];
const log = s => {report.push(s);fs.writeFileSync(path.join(output,'report.txt'),report.join('\n'));};
const delay = ms=>new Promise(resolve=>setTimeout(resolve,ms));
let completed=false, failed=false, testWindow;
const stop = async () => {
  const client = require('../main.cjs').getNvimForTest();
  if (client) {
    try { await client.request('nvim_command', ['qa!']); } catch {}
  } else app.exit(failed ? 1 : 0);
};
async function run(win) {
  const evaluate=code=>win.webContents.executeJavaScript(code);
  const wait=async(expression,label)=>{
    const until=Date.now()+8000;
    while(Date.now()<until){if(await evaluate(expression)){log('PASS '+label);return;}await delay(40);}
    throw new Error('Timeout: '+label);
  };
  const nvim=()=>require('../main.cjs').getNvimForTest();
  const command=cmd=>nvim().request('nvim_command',[cmd]);
  const input=keys=>evaluate(`window.vimcanvas.input(${JSON.stringify(keys)})`);
  await evaluate(`window.__imageBuffer={};window.__imageErrors=[];window.addEventListener('error',e=>window.__imageErrors.push(e.message));window.vimcanvas.onBuffer(()=>window.__imageBuffer=window.__vimcanvasTest.buffer());window.vimcanvas.refreshBuffer();`);
  await wait(`window.__imageBuffer.text?.includes('# Images')`,'real Markdown buffer');
  await wait(`document.querySelector('.inline-image img')?.naturalWidth===960`,'SVG decoded in Chromium');
  const before=await evaluate('window.__imageBuffer.changedtick');
  assert.equal(await evaluate('window.__imageBuffer.text'),source);
  assert.equal(await evaluate('window.__imageBuffer.modified'),false);
  const rect=await evaluate(`(() => {const e=document.querySelector('.inline-image'),r=e.getBoundingClientRect();window.__retainedImage=e;return {x:r.x+40,y:r.y+80,h:r.height};})()`);
  assert(rect.h>=100);
  win.webContents.sendInputEvent({type:'mouseDown',x:Math.round(rect.x),y:Math.round(rect.y),button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',x:Math.round(rect.x),y:Math.round(rect.y),button:'left',clickCount:1});
  await wait(`window.__imageBuffer.cursorLine===2 && !document.querySelector('.inline-image[data-start-line="3"]')`,'image click reveals real source');
  await input('i');
  await wait(`document.querySelector('#mode-status').textContent==='INSERT'`,'Insert mode on image source');
  await input('<Esc>k');
  await wait(`document.querySelector('.inline-image[data-start-line="3"]')===window.__retainedImage`,'Escape/move away reuses image node');
  assert.equal(await evaluate('window.__imageBuffer.changedtick'),before);
  await evaluate(`document.querySelector('#preview-toggle').click()`);
  await wait(`Object.keys(window.__imageBuffer.imageRows||{}).length===0`,'toggle removes virtual rows');
  await evaluate(`document.querySelector('#preview-toggle').click()`);
  await wait(`document.querySelector('.inline-image img')?.naturalWidth===960`,'toggle restores image');
  await command('normal! 5Gzt');
  await wait(`!![...document.querySelectorAll('.inline-image img')].find(i=>i.alt==='PNG' && i.naturalWidth===1)`,'PNG decoded');
  await wait(`!![...document.querySelectorAll('.image-message')].find(e=>e.textContent.includes('找不到图片'))`,'missing image has visible error');
  win.setSize(1000,650);
  await delay(200);
  assert(await evaluate(`(() => {const shell=document.querySelector('#canvas-shell').getBoundingClientRect();return [...document.querySelectorAll('.inline-image')].every(e=>{const r=e.getBoundingClientRect();return r.left>=shell.left && r.right<=shell.right+1 && r.bottom<=shell.bottom;});})()`));
  await guiResult.settlePage(win);
  fs.writeFileSync(path.join(output,'images.png'),(await win.webContents.capturePage()).toPNG());
  assert.deepEqual(await evaluate('window.__imageErrors'),[]);
  assert.equal(fs.readFileSync(fixture,'utf8'),source+'\n');
  log('PASS all image GUI checks');
  guiResult.pass();
}
app.on('browser-window-created',(_event,win)=>{
  testWindow=win;
  win.webContents.once('did-finish-load',async()=>{
    try {await run(win);} catch(error){failed=true;log('FAIL '+(error.stack||error));
      try{fs.writeFileSync(path.join(output,'failure.png'),(await win.webContents.capturePage()).toPNG());}catch{}
    }
    completed=true;
    await stop();
  });
});
setTimeout(()=>{if(!completed){failed=true;log('FAIL timeout');stop();}},45000).unref();
app.on('will-quit', () => { if(failed) app.exit(1); });
require('../main.cjs');
