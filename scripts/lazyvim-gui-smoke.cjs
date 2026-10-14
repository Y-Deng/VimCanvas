'use strict';
const guiResult = require('./gui-test-result.cjs');
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.VIMCANVAS_QA_OUTPUT || path.join(root, '../../work/lazyvim-qa'));
fs.mkdirSync(output, { recursive: true });
fs.cpSync(path.join(root, 'examples/images'), path.join(output, 'images'), { recursive: true });
const fixture = path.join(output, 'qa-welcome.md');
fs.copyFileSync(path.join(root, 'examples/welcome.md'), fixture);
fs.writeFileSync(path.join(output, 'completion.lua'), 'local answer = 42\nprint(answer)\n');
process.env.VIMCANVAS_PROFILE = 'lazyvim';
process.env.VIMCANVAS_TEST_MODE = '1';
process.env.VIMCANVAS_START_FILE = fixture;
app.setPath('userData', guiResult.freshProfile(output));
const lines = [];
let failed = false;
let done = false;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function log(message) { lines.push(message); fs.writeFileSync(path.join(output, 'report.txt'), lines.join('\n') + '\n'); }
async function run(win) {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const nvim = () => require('../main.cjs').getNvimForTest();
  const lua = code => nvim().request('nvim_exec_lua', [code, []]);
  const wait = async (fn, label, timeout = 12000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await fn()) { log('PASS ' + label); return; }
      await delay(70);
    }
    throw new Error('Timeout: ' + label);
  };
  const dom = (code, label, timeout) => wait(() => evaluate(code), label, timeout);
  const press = (key, modifiers = []) => {
    if (/^[A-Z]$/.test(key)) modifiers = [...modifiers, 'shift'];
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers });
    if (key.length === 1 && !modifiers.includes('control')) win.webContents.sendInputEvent({ type: 'char', keyCode: key, modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers });
  };
  const type = async text => { for (const c of text) { press(c); await delay(60); } };
  const shot = async name => {
    // Backend state can arrive before the renderer's next paint.
    await delay(200);
    await evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  const mode = name => dom(`document.querySelector('#mode-status').textContent === '${name}'`, name + ' mode');
  await evaluate(`window.__qaErrors=[];window.addEventListener('error', e=>window.__qaErrors.push(e.message));window.vimcanvas.onBuffer(()=>window.__qaBuffer=window.__vimcanvasTest.buffer());window.vimcanvas.refreshBuffer();`);
  await dom(`window.__qaBuffer?.text?.includes('VimCanvas Demo')`, 'real buffer loaded', 30000);
  await wait(() => lua(`return vim.g.lazyvim_loaded == true or (LazyVim ~= nil and vim.g.mapleader == ' ')`), 'LazyVim core and Space leader loaded');
  await delay(1800);
  await lua(`Snacks.notifier.hide(); vim.cmd('redraw!')`);
  await dom(`!!document.querySelector('.inline-mermaid svg text')`, 'Mermaid rendered with LazyVim', 45000);
  await evaluate(`document.querySelector('#nvim-canvas').focus()`);
  // Snacks Zen is a floating editor with a backdrop, not a transient popup.
  await type(' uz');
  await wait(() => lua(`local z=Snacks.zen.win;return z and z.win==vim.api.nvim_get_current_win()`), 'Space u z opens real Snacks Zen');
  const zenWindow=await lua(`return Snacks.zen.win.win`);
  await dom(`window.__qaBuffer.windowId===${zenWindow} && window.__qaBuffer.inlineAllowed && !!document.querySelector('.katex') && !!document.querySelector('.inline-mermaid svg text')`, 'Zen keeps formulas and Mermaid rendered');
  const aligned = `(() => {
    const blocks=[...document.querySelectorAll('.inline-block')];
    const b=window.__qaBuffer, cols=+document.querySelector('#grid-status').textContent.split('×')[0].trim();
    const cell=Math.floor(document.querySelector('#nvim-canvas').getBoundingClientRect().width/cols);
    return blocks.length>0 && blocks.every(e=>Math.abs(parseFloat(e.style.left)-b.viewport.leftColumn*cell)<1 && Math.abs(parseFloat(e.style.width)-b.viewport.width*cell)<1);
  })()`;
  const locallyUnobscured = `(() => {
    const b=window.__qaBuffer, blocks=[...document.querySelectorAll('.inline-block')], occ=b?.occlusions||[];
    const cols=+document.querySelector('#grid-status').textContent.split('×')[0].trim();
    const cellWidth=Math.floor(document.querySelector('#nvim-canvas').getBoundingClientRect().width/cols);
    const cellHeight=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--editor-line-height'))||19;
    const intersects=(e,r)=>{const left=parseFloat(e.style.left)/cellWidth, right=left+parseFloat(e.style.width)/cellWidth;
      const top=parseFloat(e.style.top)/cellHeight, bottom=top+parseFloat(e.style.height)/cellHeight;
      return left<r.column+r.width&&r.column<right&&top<r.row+r.height&&r.row<bottom;};
    return b?.inlineAllowed===true && occ.length>0 && blocks.length>0
      && blocks.every(e=>occ.every(r=>!intersects(e,r)));
  })()`;
  await dom(aligned, 'Zen overlays align with centered editor text area');
  press('i'); await mode('INSERT');
  await lua(`return vim.fn.complete(vim.fn.col('.'), {'alpha_item','beta_item','gamma_item'})`);
  await wait(() => lua(`return vim.fn.pumvisible()==1`), 'Insert completion menu opens over rendered document');
  await dom(locallyUnobscured, 'completion keeps every unaffected rich block rendered');
  await shot('08a-zen-completion-local-occlusion');
  press('Escape'); await mode('NORMAL');
  await dom(`!!document.querySelector('.katex')`, 'closing completion restores locally obscured preview');
  await shot('08-zen-rendered');
  // Snacks may show its "Enabled Zen Mode" notification AFTER the initial
  // rich frame. The popup exposes only the rich blocks it overlaps. Wait for
  // the clickable target instead of dereferencing a locally obscured node.
  let formulaPoint;
  await wait(async () => {
    formulaPoint = await evaluate(`(() => {
      const formula=document.querySelector('.inline-paragraph .katex');
      if (!formula || !window.__qaBuffer.inlineAllowed || window.__qaBuffer.windowId!==${zenWindow}) return null;
      const p=window.__vimcanvasTest.presentation();
      if(p.layoutPending || p.redrawIncomplete || p.framePending || p.inlinePending) return null;
      const r=formula.closest('.inline-block').getBoundingClientRect();
      return {x:Math.round(r.left+12),y:Math.round(r.top+r.height/2)};
    })()`);
    return Boolean(formulaPoint);
  }, 'Zen formula is clickable after transient notification');
  win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...formulaPoint});
  win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...formulaPoint});
  await dom(`window.__qaBuffer.windowId===${zenWindow} && window.__qaBuffer.cursorLine===16 && !document.querySelector('.inline-block[data-start-line="17"]')`, 'clicking formula in Zen reveals its source without exiting Zen');
  press('i'); await mode('INSERT'); await type('ZEN_TEST'); press('Escape'); await mode('NORMAL'); press('u');
  await dom(`!window.__qaBuffer.modified && !window.__qaBuffer.text.includes('ZEN_TEST')`, 'Zen Insert Escape undo preserves original buffer');
  await shot('09-zen-source');
  press('j');
  await dom(`!!document.querySelector('.inline-paragraph .katex')`, 'Zen restores formula after leaving source');
  press(' ');
  await wait(() => lua(`for _,w in ipairs(vim.api.nvim_list_wins()) do if vim.bo[vim.api.nvim_win_get_buf(w)].filetype=='wk' then return true end end return false`), 'which-key opens above Zen');
  await dom(locallyUnobscured, 'Zen keeps unaffected previews around higher plugin popups');
  await shot('10-zen-which-key'); press('Escape');
  await dom(`!!document.querySelector('.katex')`, 'closing Zen popup restores rendering');
  const fullSize=win.getSize(); win.setSize(980,800);
  await dom(`document.querySelector('#nvim-canvas').getBoundingClientRect().width<1000 && !!document.querySelector('.katex')`, 'Zen renders after narrow resize');
  await dom(aligned, 'resized Zen overlays stay aligned');
  await shot('11-zen-narrow'); win.setSize(...fullSize);
  await dom(`document.querySelector('#nvim-canvas').getBoundingClientRect().width>1000 && !!document.querySelector('.inline-mermaid svg text')`, 'Zen restores full-size rich content');
  await type(' uz');
  await wait(() => lua(`local z=Snacks.zen.win;return not z or not z:valid()`), 'Space u z exits Zen');
  const normalWindow=await lua(`return vim.api.nvim_get_current_win()`);
  assert.notEqual(normalWindow,zenWindow);
  await dom(`window.__qaBuffer.windowId===${normalWindow} && window.__qaBuffer.inlineAllowed && !!document.querySelector('.katex')`, 'leaving Zen restores normal rich rendering');
  await dom(aligned, 'leaving Zen resets overlay horizontal position');
  await type('17gg');
  await dom(`window.__qaBuffer.cursorLine===16 && ![...document.querySelectorAll('.inline-block')].some(e=>+e.dataset.startLine<=17&&+e.dataset.endLine>=17)`, 'Normal movement reveals formula source');
  await shot('01-lazyvim-source');
  press('i'); await mode('INSERT'); await type('test'); press('Escape'); await mode('NORMAL'); press('u');
  await dom(`!window.__qaBuffer.text.includes('test行内') && !window.__qaBuffer.modified`, 'Insert Escape undo round trip');
  press('j');
  await dom(`!!document.querySelector('.inline-paragraph .katex')`, 'leaving formula restores rich rendering');
  press(' ');
  await wait(() => lua(`for _,w in ipairs(vim.api.nvim_list_wins()) do if vim.bo[vim.api.nvim_win_get_buf(w)].filetype=='wk' then return true end end return false`), 'Space opens which-key');
  await dom(locallyUnobscured, 'which-key locally exposes its native cells while other previews remain');
  await shot('02-which-key'); press('Escape'); await delay(150);
  await type(' ff');
  await wait(() => lua(`return #Snacks.picker.get() > 0`), 'Space f f opens file picker');
  await dom(`!document.querySelector('.inline-block')`, 'focused file picker uses the unobscured native grid');
  await type('completion');
  await wait(() => lua(`local p=Snacks.picker.get()[1];return p and p:current() and tostring(p:current().file):find('completion.lua',1,true)~=nil`), 'file picker filters real files');
  await shot('03-file-picker'); press('Enter');
  await dom(`window.__qaBuffer.filePath.endsWith('completion.lua')`, 'picker Enter opens selected file');
  await wait(() => lua(`local c=vim.lsp.get_clients({bufnr=0,name='lua_ls'})[1];return c and c.initialized and c.server_capabilities.completionProvider~=nil`), 'Lua LSP initializes with completion capability', 25000);
  // LuaLS reports initialized before its first workspace/library indexing completes.
  await delay(5000);
  await type('Go'); await mode('INSERT'); await type('math.');
  press(' ', ['control']);
  await wait(() => lua(`local cmp=require('blink.cmp');return cmp.is_menu_visible() and #cmp.get_items()>0`), 'Blink completion menu has candidates');
  await wait(() => lua(`for _,item in ipairs(require('blink.cmp').get_items()) do if item.source_id=='lsp' then return true end end return false`), 'completion includes real Lua LSP candidates', 45000);
  await shot('04-completion');
  press('n', ['control']); await delay(100); press('y', ['control']);
  await wait(() => lua(`return not require('blink.cmp').is_menu_visible() and vim.fn.mode()=='s' and vim.api.nvim_get_current_line():match('math%.%w+%(')~=nil`), 'Ctrl n / Ctrl y expands a real LSP function snippet');
  await mode('SELECT');
  await type('1'); await mode('INSERT');
  await wait(() => lua(`return vim.api.nvim_get_current_line():match('math%.%w+%(1%)')~=nil`), 'typing replaces selected snippet parameter');
  await shot('04b-snippet-accepted');
  press('Escape'); await mode('NORMAL');
  await nvim().request('nvim_command', ['edit! ' + fixture.replaceAll('\\', '/')]);
  await delay(500);
  await type(':echo 42'); await mode('COMMAND');
  await wait(() => lua(`return #vim.api.nvim_list_wins()>1`), 'Noice floating command line opens');
  await dom(`!window.__qaBuffer.inlineAllowed || ${locallyUnobscured}`, 'Noice command line remains unobscured');
  await shot('05-noice-command'); press('Escape'); await mode('NORMAL');
  await type(' e');
  await wait(() => lua(`local p=Snacks.picker.get()[1];return p~=nil and p.opts.source=='explorer'`), 'Space e opens Explorer');
  await shot('06-explorer'); press('Escape'); await delay(200); press('Escape');
  await type(':Lazy'); press('Enter');
  await wait(() => lua(`return vim.bo.filetype == 'lazy'`), 'Lazy plugin manager opens');
  await shot('07-plugin-manager'); press('q');
  await delay(500);
  fs.writeFileSync(path.join(output, 'backend.json'), JSON.stringify(await lua(`
    local plugins={};for name,p in pairs(require('lazy.core.config').plugins) do plugins[name]={installed=p._.installed,loaded=p._.loaded~=nil,dir=p.dir} end
    return {version=LazyVim.config.version,plugins=plugins,config=vim.fn.stdpath('config'),data=vim.fn.stdpath('data'),messages=vim.fn.execute('messages')}`), null, 2));
  assert.deepEqual(await evaluate('window.__qaErrors'), []);
  log('PASS no renderer exceptions');
  const messages = await lua(`return vim.fn.execute('messages')`);
  assert.doesNotMatch(messages, /stack traceback|E\d+:|vim\.schedule callback|Error detected/);
  log('PASS no Neovim plugin exceptions');
  log('PASS all LazyVim GUI checks');
  guiResult.pass();
  done = true;
  await nvim().request('nvim_command', ['qa!']).catch(() => {});
}
app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', () => run(win).catch(async error => {
    failed = true; done = true; log('FAIL ' + error.stack);
    try { log('RENDERER ' + JSON.stringify(await win.webContents.executeJavaScript('({ bufferMode: window.__vimcanvasTest.buffer()?.mode, ...window.__vimcanvasTest.presentation() })'))); } catch {}
    try { fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG()); } catch {}
    try {
      const nvim = require('../main.cjs').getNvimForTest();
      log('STATE ' + JSON.stringify(await nvim.request('nvim_exec_lua', [`local w={};for _,id in ipairs(vim.api.nvim_list_wins()) do w[#w+1]={win=id,ft=vim.bo[vim.api.nvim_win_get_buf(id)].filetype} end local clients={};for _,c in ipairs(vim.lsp.get_clients()) do clients[#clients+1]={name=c.name,initialized=c.initialized,completion=c.server_capabilities.completionProvider} end local items={};if package.loaded['blink.cmp'] then for i,item in ipairs(require('blink.cmp').get_items()) do if i<=10 then items[#items+1]={label=item.label,source=item.source_id} end end end return {windows=w,mode=vim.fn.mode(),messages=vim.fn.execute('messages'),clients=clients,items=items}`, []])));
    } catch {}
    guiResult.fail(error);
  }));
});
setTimeout(() => { if (!done) { failed=true; log('FAIL overall timeout'); app.quit(); } }, 150000).unref();
app.on('will-quit', () => { if (failed) app.exit(1); });
require('../main.cjs');
