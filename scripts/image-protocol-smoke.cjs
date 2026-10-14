'use strict';
const { spawn } = require('node:child_process');
const { attach } = require('neovim');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { backendProfile } = require('../src/backend-profile.cjs');
const root = path.resolve(__dirname, '..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = message => process.stdout.write(`${message}\n`);
const fail = error => { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; };

async function run() {
  const useLazyVim = process.argv.includes('--lazyvim');
  const profile = useLazyVim ? backendProfile({...process.env, VIMCANVAS_PROFILE:'lazyvim'}) : null;
  const binary = process.env.VIMCANVAS_NVIM || (process.platform === 'win32'
    ? path.join(root, 'vendor/nvim/nvim-win64/bin/nvim.exe') : 'nvim');
  const proc = spawn(binary, [...(profile ? profile.args : ['--clean']), '--embed', '-n', path.join(root, 'examples/welcome.md')], {
    cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...(profile ? {env:profile.env} : {}) });
  proc.on('error', fail);
  const timer = setTimeout(() => { fail('FAIL image protocol timeout'); proc.kill(); }, 20000);
  const client = attach({ proc, options: { logger: { debug(){},info(){},warn(){},error(){} } } });
  client.on('notification', () => {});
  const snapshot = () => client.request('nvim_exec_lua', [fs.readFileSync(path.join(root, 'runtime/snapshot.lua'), 'utf8'), []]);
  const lua = (code, args = []) => client.request('nvim_exec_lua', [code, args]);
  try {
    await client.request('nvim_ui_attach', [100, 32, { rgb: true, ext_linegrid: true }]);
    await delay(180);
    if (useLazyVim) {
      await delay(1800);
      assert.equal(await lua("return LazyVim ~= nil and vim.g.mapleader == ' '"),true);
      await lua("Snacks.notifier.hide(); vim.o.laststatus=0; vim.o.showtabline=0; vim.wo.number=false; vim.wo.relativenumber=false; vim.wo.signcolumn='no'; vim.wo.winbar=''; vim.wo.scrolloff=0; vim.cmd('redraw!')");
      log('PASS real LazyVim core loaded for image protocol tests');
    }
    await lua(fs.readFileSync(path.join(root, 'runtime/images.lua'), 'utf8'));
    await lua(`vim.bo.filetype='markdown'; vim.wo.wrap=false; vim.wo.conceallevel=0
      vim.api.nvim_buf_set_lines(0,0,-1,true,{'# Heading','','![image](./a.svg)','','After','','Tail'})
      vim.bo.modified=false; vim.api.nvim_win_set_cursor(0,{1,0}); vim.cmd('redraw!')`);
    const before = await snapshot();
    const plan = {bufferId:before.bufferId,changedtick:before.changedtick,enabled:true,ranges:[{start:2,end:2}]};
    assert.equal(await lua('return _G.vimcanvas_images.set_plan(...)', [plan]), true);
    await client.request('nvim_command', ['redraw!']); await delay(70);
    const rendered = await snapshot();
    assert.equal(rendered.imageRows['2'], 11);
    assert.equal(rendered.text, before.text); assert.equal(rendered.changedtick, before.changedtick);
    assert.equal(rendered.modified, false);
    const image = rendered.lineLayout.find(x => x.line === 2);
    const following = rendered.lineLayout.find(x => x.line === 3);
    assert.equal(image.endRow - image.row, 12);
    assert.equal(following.row, image.endRow, JSON.stringify(rendered.lineLayout));
    log('PASS real Neovim virtual image height, following-row mapping, unchanged text/tick/modified');
    await lua('vim.api.nvim_win_set_cursor(0,{3,0}); _G.vimcanvas_images.refresh(); vim.cmd("redraw!")');
    await delay(50);
    const editing = await snapshot();
    assert.equal(Object.keys(editing.imageRows).length, 0);
    assert.equal(editing.lineLayout.find(x=>x.line===3).row, 3);
    await client.request('nvim_input', ['i']); await delay(50);
    assert.equal((await snapshot()).mode, 'i');
    await client.request('nvim_input', ['<Esc>j']); await delay(80);
    assert.equal((await snapshot()).imageRows['2'], 11);
    await client.request('nvim_input', ['v']); await delay(50);
    assert.equal(Object.keys((await snapshot()).imageRows).length, 0);
    await client.request('nvim_input', ['<Esc>']); await delay(50);
    await lua('return _G.vimcanvas_images.set_plan(...)', [{...plan,enabled:false}]);
    assert.equal(Object.keys((await snapshot()).imageRows).length, 0);
    await lua('return _G.vimcanvas_images.set_plan(...)', [plan]);
    await lua('vim.api.nvim_buf_set_lines(0,0,1,true,{"changed"})');
    assert.equal(Object.keys((await snapshot()).imageRows).length, 0);
    assert.equal(await lua('return _G.vimcanvas_images.set_plan(...)', [plan]), false);
    log('PASS source reveal, Insert/Escape, Visual selection, toggle off and stale-edit plan removal');
    const current = await snapshot();
    const eofPlan = {...plan,changedtick:current.changedtick,ranges:[{start:6,end:6}]};
    assert.equal(await lua('return _G.vimcanvas_images.set_plan(...)', [eofPlan]), true);
    await client.request('nvim_command',['redraw!']); await delay(40);
    const eof = await snapshot();
    const last = eof.lineLayout.find(x=>x.line===6);
    assert.equal(last.endRow-last.row,12);
    // Ordinary splits must not reserve buffer-global virtual rows under an overlay.
    await client.request('nvim_command',['vsplit']); await delay(40);
    assert.equal(Object.keys((await snapshot()).imageRows).length,0);
    log('PASS EOF padding and split-window suppression');
    await client.request('nvim_command',['only']);
    await lua(`vim.wo.wrap=true
      vim.api.nvim_buf_set_lines(0,0,-1,true,{'Heading','','![image](' .. string.rep('a', 140) .. '.png)','','After'})
      vim.api.nvim_win_set_cursor(0,{1,0})`);
    const wrapBefore = await snapshot();
    await lua('return _G.vimcanvas_images.set_plan(...)', [{...plan,changedtick:wrapBefore.changedtick}]);
    await client.request('nvim_command',['redraw!']); await delay(40);
    const wrapped = await snapshot();
    const wrappedImage = wrapped.lineLayout.find(x=>x.line===2);
    assert.equal(wrappedImage.endRow-wrappedImage.row,13);
    assert.equal(wrapped.lineLayout.find(x=>x.line===3).row,wrappedImage.endRow);
    log('PASS wrapped image Markdown uses actual text height plus virtual rows');
    assert.equal(await lua("return #vim.api.nvim_get_autocmds({group='VimCanvasImages'})"),8);
    log('PASS all image autocmd subscriptions survive repeated cursor/mode changes');
    if (useLazyVim) {
      await lua('Snacks.zen(); Snacks.notifier.hide()'); await delay(250);
      await client.request('nvim_command',['redraw!']);
      const zen = await snapshot();
      assert.equal(zen.inlineAllowed,true);
      assert(zen.imageRows['2'] > 0);
      const zenImage = zen.lineLayout.find(x=>x.line===2);
      assert(zenImage && zenImage.endRow-zenImage.row > zen.imageRows['2']);
      const popup = await lua("local b=vim.api.nvim_create_buf(false,true); return vim.api.nvim_open_win(b,false,{relative='editor',row=1,col=1,width=12,height=2,zindex=200})");
      const popupId = popup.id ?? popup;
      const obscured = await snapshot();
      assert(obscured.imageRows['2'] > 0);
      assert(obscured.occlusions.some(rect => rect.kind === 'floating-window'));
      await client.request('nvim_win_close',[popupId,true]);
      assert((await snapshot()).imageRows['2'] > 0);
      await lua('Snacks.zen()');
      log('PASS real Snacks Zen image padding and local higher-popup occlusion/restoration');
    }
  } catch (error) {
    fail(error);
  } finally {
    clearTimeout(timer);
    try { await client.request('nvim_command',['qa!']); } catch {}
    if (!proc.killed) proc.kill();
  }
}
run().catch(fail);
