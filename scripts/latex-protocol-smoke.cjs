'use strict';
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {attachManagedNvim:attach}=require('../src/rpc-session.cjs');
const {backendProfile}=require('../src/backend-profile.cjs');
const {createLatexProvider}=require('../src/latex-preview.cjs');
const provider=createLatexProvider(require('katex'));
const root=path.resolve(__dirname,'..');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const log=s=>process.stdout.write(s+'\n');
const fail=e=>{process.stderr.write((e.stack||e)+'\n');process.exitCode=1;};
async function run(){
  const lazy=process.argv.includes('--lazyvim');
  const {profile,command:binary}=require('../src/backend-launch.cjs').resolveBackend({...process.env,VIMCANVAS_PROFILE:lazy?'lazyvim':'clean',VIMCANVAS_BACKEND:'native'});
  const proc=spawn(binary,[...profile.args,'--cmd','let g:vimcanvas_release=1','--headless','--embed','-n'],{
    cwd:root,stdio:['pipe','pipe','pipe'],windowsHide:true,env:profile.env});
  proc.on('error',fail);
  const client=attach({proc,options:{logger:{debug(){},info(){},warn(){},error(){}}}});
  client.on('notification',()=>{});
  const timer=setTimeout(()=>{fail('LaTeX protocol timeout');proc.kill();},25000);
  const lua=(code,args=[])=>client.request('nvim_exec_lua',[code,args]);
  const snapshot=()=>lua(fs.readFileSync(path.join(root,'runtime/snapshot.lua'),'utf8'));
  const redraw=async()=>{await client.request('nvim_command',['redraw!']);await delay(60);};
  const planFor=s=>({bufferId:s.bufferId,changedtick:s.changedtick,enabled:true,ranges:provider.parse(s).blocks
    .filter(b=>b.extraRows>0).map(b=>({start:b.start,end:b.end,extraRows:b.extraRows}))});
  const set=p=>lua('return _G.vimcanvas_preview.set_plan(...)',[p]);
  try{
    await client.request('nvim_ui_attach',[100,40,{rgb:true,ext_linegrid:true}]);await delay(lazy?2000:100);
    if(lazy){assert(await lua("return LazyVim ~= nil and vim.g.mapleader == ' '"));await lua('Snacks.notifier.hide()');}
    await lua(fs.readFileSync(path.join(root,'runtime/images.lua'),'utf8'));
    await lua(`vim.cmd('enew'); vim.bo.filetype='tex'; vim.wo.conceallevel=0; vim.wo.wrap=false
      vim.o.laststatus=0; vim.o.showtabline=0; vim.wo.number=false; vim.wo.relativenumber=false
      vim.wo.signcolumn='no'; vim.wo.winbar=''; vim.wo.scrolloff=0
      vim.api.nvim_buf_set_lines(0,0,-1,true,...); vim.bo.modified=false; vim.api.nvim_win_set_cursor(0,{1,0})`,[
      ['% Header','','\\[','\\frac{a}{b}','\\]','','Inline $x^2$','','\\includegraphics{images/a.png}','','\\section{标题}','End']]);
    const before=await snapshot();const plan=planFor(before);
    assert.deepEqual(plan.ranges.map(r=>r.extraRows),[3,2,11,1,2]);
    assert(await set(plan));await redraw();
    const shown=await snapshot();
    assert.equal(shown.text,before.text);assert.equal(shown.changedtick,before.changedtick);assert.equal(shown.modified,false);
    assert.equal(shown.previewRows['4'],3);assert.equal(shown.previewRows['6'],2);assert.equal(shown.previewRows['8'],11);
    const displayStart=shown.lineLayout.find(l=>l.line===2), displayEnd=shown.lineLayout.find(l=>l.line===4);
    assert.equal(displayEnd.endRow-displayStart.row,6);
    assert.equal(shown.lineLayout.find(l=>l.line===5).row,displayEnd.endRow);
    assert.equal(shown.previewRows['10'],1);
    const heading=shown.lineLayout.find(l=>l.line===10);
    assert.equal(heading.endRow-heading.row,2);
    assert.equal(shown.lineLayout.find(l=>l.line===11).row,heading.endRow);
    await client.request('nvim_input',['11G']);await delay(80);
    assert.equal((await snapshot()).previewRows['10'],undefined);
    await client.request('nvim_input',['gg']);await delay(80);
    assert.equal((await snapshot()).previewRows['10'],1);
    log('PASS heading virtual height, following-row coordinates and native cursor source reveal/restore');
    log('PASS '+(lazy?'LazyVim':'Neovim')+' real .tex formula/image virtual rows, following source coordinates, unchanged content/tick/modified');
    await client.request('nvim_input',['4G']);await delay(80);
    assert.equal((await snapshot()).previewRows['4'],undefined);
    await client.request('nvim_input',['A+c']);await delay(80);
    const insert=await snapshot();assert.equal(insert.mode,'i');assert.match(insert.text,/\\frac\{a\}\{b\}\+c/);
    assert.equal(Object.keys(insert.previewRows).length,0,'edits invalidate old plan');
    assert.equal(await set(plan),false);
    assert(await set(planFor(insert)));
    await client.request('nvim_input',['<Esc>jj']);await delay(80);await redraw();
    const normal=await snapshot();assert.equal(normal.mode,'n');assert.equal(normal.previewRows['4'],3);
    await client.request('nvim_input',['u']);await delay(80);
    const undone=await snapshot();assert.equal(undone.text,before.text);assert(await set(planFor(undone)));
    await client.request('nvim_input',['v']);await delay(70);assert.equal(Object.keys((await snapshot()).previewRows).length,0);
    await client.request('nvim_input',['<Esc>']);await delay(70);
    const latest=await snapshot();assert(await set({...planFor(latest),enabled:false}));
    assert.equal(Object.keys((await snapshot()).previewRows).length,0);
    assert(await set(planFor(latest)));
    for(const extraRows of [-1,0,12,2.5,'3']) assert.equal(await set({...planFor(latest),ranges:[{start:2,end:4,extraRows}]}),false);
    for(const heightRows of [-1,0,129,2.5,'3']) assert.equal(await set({...planFor(latest),ranges:[{start:2,end:4,extraRows:2,heightRows}]}),false);
    await lua('vim.api.nvim_win_set_cursor(0,{1,0})');
    assert(await set({...planFor(latest),ranges:[{start:2,end:4,extraRows:2,heightRows:30}]}));
    await redraw();
    assert.equal((await snapshot()).previewRows['4'],27,'measured height is not clipped to half the viewport');
    assert(await set(planFor(latest)));
    log('PASS actual Normal/Insert edit/Escape/undo, source reveal, stale-version rejection, Visual, preview off and layout validation');
    if(lazy){
      // Undo emits a Noice notification above Zen; overlays must stay suppressed
      // until it is dismissed. Test Zen itself without that transient popup.
      await lua("require('noice').cmd('dismiss'); vim.api.nvim_win_set_cursor(0,{1,0}); Snacks.zen(); Snacks.notifier.hide()");await delay(250);await redraw();
      const zen=await snapshot();
      assert(zen.inlineAllowed);assert.equal(zen.previewRows['4'],3);
      assert(zen.lineLayout.some(l=>l.line===2));
      const popup=await lua("local b=vim.api.nvim_create_buf(false,true); return vim.api.nvim_open_win(b,false,{relative='editor',row=1,col=1,width=12,height=2,zindex=200})");
      const obscured=await snapshot();assert.equal(obscured.previewRows['4'],3);
      assert(obscured.occlusions.some(rect=>rect.kind==='floating-window'));
      await client.request('nvim_win_close',[popup.id??popup,true]);
      assert.equal((await snapshot()).previewRows['4'],3);
      await lua('Snacks.zen()');log('PASS real LazyVim Snacks Zen .tex preview and local upper-popup occlusion/restoration');
    }
  }catch(error){
    // Report before qa!: the SDK may close its transport during cleanup.
    fail(error);
  }finally{
    clearTimeout(timer);try{await client.request('nvim_command',['qa!']);}catch{}
    if(!proc.killed)proc.kill();
  }
}
run().catch(fail);
