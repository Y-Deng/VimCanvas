'use strict';
const guiResult = require('./gui-test-result.cjs');
// Chromium + real Neovim. Isolated fixture/profile; never edits user documents.
const {app}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const output=path.resolve(process.env.VIMCANVAS_QA_OUTPUT || path.join(root,'work/vimcanvas-latex-gui'));
fs.mkdirSync(output,{recursive:true});
fs.cpSync(path.join(root,'examples/images'),path.join(output,'images'),{recursive:true});
const fixture=path.join(output,'preview.tex');
const source='% Header\n\nInline $E=mc^2$\n\n\\[\\frac{a}{b}\\]\n\n\\includegraphics{images/vimcanvas-layers.svg}\n\n\\section{一级标题}\n\n\\subsection*{二级标题}\nEnd';
fs.writeFileSync(fixture,source+'\n');
process.env.VIMCANVAS_START_FILE=fixture;
process.env.VIMCANVAS_PROFILE='clean';process.env.VIMCANVAS_TEST_MODE='1';
app.setPath('userData',guiResult.freshProfile(output));
const report=[`START ${new Date().toISOString()} VimCanvas ${require('../package.json').version}`];
const log=s=>{report.push(s);fs.writeFileSync(path.join(output,'report.txt'),report.join('\n'));};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let complete=false,failed=false;
async function stop(){
  const client=require('../main.cjs').getNvimForTest();
  if(client){try{await client.request('nvim_command',['qa!']);}catch{}}
  else app.exit(failed?1:0);
}
async function run(win){
  const evaluate=code=>win.webContents.executeJavaScript(code);
  const wait=async(code,label)=>{
    const end=Date.now()+8000;
    while(Date.now()<end){if(await evaluate(code)){log('PASS '+label);return;}await delay(40);}
    throw new Error('Timeout: '+label);
  };
  const input=keys=>evaluate(`window.vimcanvas.input(${JSON.stringify(keys)})`);
  await evaluate(`window.__texBuffer={}; window.__texErrors=[]; window.addEventListener('error',e=>window.__texErrors.push(e.message));window.vimcanvas.onBuffer(()=>window.__texBuffer=window.__vimcanvasTest.buffer());window.vimcanvas.refreshBuffer();`);
  // Hosted Windows has a small desktop. Fit the fixture (including the image's
  // virtual rows) before assertions that deliberately inspect all its blocks.
  if(process.env.CI) win.webContents.setZoomFactor(0.65);
  await wait(`document.querySelectorAll('.inline-latex-math .katex').length===1 && document.querySelectorAll('.inline-latex-inline .katex').length===1`,'inline and display math in Chromium');
  await wait(`document.querySelector('.inline-image img')?.naturalWidth===960`,'includegraphics uses real decoded SVG');
  await wait(`document.querySelector('.inline-latex-heading h2')?.textContent==='一级标题' && document.querySelector('.inline-latex-heading h3')?.textContent==='二级标题'`,'section/subsection headings in Chromium');
  assert(await evaluate(`(()=>{const h2=document.querySelector('.inline-latex-heading h2'),h3=document.querySelector('.inline-latex-heading h3');return parseInt(getComputedStyle(h2).fontWeight)>=700 && parseInt(getComputedStyle(h2).fontSize)>parseInt(getComputedStyle(h3).fontSize);})()`),'heading bold weight and size hierarchy');
  const before=await evaluate('window.__texBuffer.changedtick');
  assert.equal(await evaluate('window.__texBuffer.text'),source);
  assert.equal(await evaluate('window.__texBuffer.modified'),false);
  assert(await evaluate(`[...document.querySelectorAll('.inline-latex-math,.inline-latex-inline,.inline-latex-heading')].every(e=>e.scrollHeight<=e.clientHeight+1 && e.scrollWidth<=e.clientWidth+1)`),'sample formulas/headings are not clipped');
  await guiResult.settlePage(win);
  await wait(`document.querySelector('.inline-image img')?.naturalWidth===960 && ![...document.querySelectorAll('.image-message')].some(e=>!e.hidden && getComputedStyle(e).display!=='none' && e.textContent.includes('正在加载'))`,'image ready in the captured frame');
  fs.writeFileSync(path.join(output,'preview.png'),(await win.webContents.capturePage()).toPNG());
  const rect=await evaluate(`(()=>{const e=document.querySelector('.inline-latex-math');window.__retainedFormula=e;const r=e.getBoundingClientRect();return {x:r.x+40,y:r.y+40};})()`);
  // DOM rectangles use page CSS pixels; native injected events use content
  // coordinates before page zoom. Otherwise a 65% page click hits the image
  // below the intended formula, even though real mouse input maps correctly.
  const zoom=win.webContents.getZoomFactor();
  win.focus();
  for(const type of ['mouseDown','mouseUp']) win.webContents.sendInputEvent({type,x:Math.round(rect.x*zoom),y:Math.round(rect.y*zoom),button:'left',clickCount:1});
  await wait(`window.__texBuffer.cursorLine===4 && !document.querySelector('.inline-latex-math')`,'formula click reveals source row');
  await input('i');await wait(`document.querySelector('#mode-status').textContent==='INSERT'`,'Insert mode');
  await input('<Esc>k');
  await wait(`document.querySelector('.inline-latex-math')===window.__retainedFormula`,'Normal move-away restores same formula DOM');
  assert.equal(await evaluate('window.__texBuffer.changedtick'),before);
  await input('3GA+x');
  await wait(`window.__texBuffer.text?.includes('Inline $E=mc^2$+x') && document.querySelector('#mode-status').textContent==='INSERT'`,'real buffer edit while source is visible');
  await input('<Esc>j');await wait(`document.querySelector('.inline-latex-inline')?.textContent.includes('+x')`,'edited inline text is previewed');
  await input('u');await wait(`window.__texBuffer.text===${JSON.stringify(source)}`,'undo restores source');
  await evaluate(`window.vimcanvasPreview.setEnabled('latex',false)`);
  await wait(`document.querySelector('#inline-preview').children.length===0 && Object.keys(window.__texBuffer.previewRows||{}).length===0`,'provider disable clears overlays and padding');
  await evaluate(`window.vimcanvasPreview.setEnabled('latex',true)`);
  await wait(`!!document.querySelector('.inline-latex-math')`,'provider re-enable');
  assert.deepEqual(await evaluate('window.__texErrors'),[]);
  assert.equal(fs.readFileSync(fixture,'utf8'),source+'\n');
  log('PASS all LaTeX GUI checks');
  guiResult.pass();
}
app.on('browser-window-created',(_event,win)=>{
  win.webContents.once('did-finish-load',async()=>{
    try{await run(win);}catch(error){failed=true;log('FAIL '+(error.stack||error));
      try{fs.writeFileSync(path.join(output,'failure.png'),(await win.webContents.capturePage()).toPNG());}catch{}
    }
    complete=true;await stop();
  });
});
setTimeout(()=>{if(!complete){failed=true;log('FAIL timeout');stop();}},45000).unref();
app.on('will-quit',()=>{if(failed)app.exit(1);});
require('../main.cjs');
