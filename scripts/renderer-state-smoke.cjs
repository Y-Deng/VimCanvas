'use strict';

// Execute the production renderer in a deterministic DOM/Canvas test double.
// Verifies draw commands and state transitions, NOT browser rasterization/IME.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const { InlineDocumentCache, BufferSnapshotStore } = require('../src/render-cache.cjs');
const inline = require('../src/inline-blocks.cjs');
const { createPreviewRegistry } = require('../src/preview-providers.cjs');
const displaySettings = require('../src/display-settings.cjs');

async function createRendererHarness({ realTimers = false } = {}) {
  const { marked } = await import('marked');
  const { default: markedKatex } = await import('marked-katex-extension');
  class Element {
    constructor() {
      this.listeners={};
      this.children=[]; this.dataset={}; this.parent=null; this.hidden=false;
      this.style={setProperty(name,value){this[name]=value;}};
      this.classList={toggle(){},remove(){}};
      this.open=false;this.returnValue='';
    }
    get firstChild(){return this.children[0] || null;}
    get nextSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1] || null;}
    get isConnected(){return this.root || Boolean(this.parent?.isConnected);}
    remove(){if(this.parent){const list=this.parent.children;list.splice(list.indexOf(this),1);this.parent=null;}}
    append(node){node.remove();this.children.push(node);node.parent=this;}
    insertBefore(node,next){node.remove();this.children.splice(next?this.children.indexOf(next):this.children.length,0,node);node.parent=this;}
    replaceChildren(...nodes){for(const n of [...this.children])n.remove();for(const n of nodes)this.append(n);}
    addEventListener(name, fn){this.listeners[name]=fn;}
    setAttribute(name,value){this[name]=value;}
    querySelector(){return null;}
    contains(node){return node===this || this.children.some(n=>n.contains(node));}
    focus(){document.activeElement=this;}
    select(){}
    showModal(){this.open=true;}
    close(value=''){this.open=false;this.returnValue=value;this.listeners.close?.({});}
  }
  const elements=new Map();
  const document={activeElement:null,title:'',fonts:{load:()=>Promise.resolve()},
    createElement:()=>new Element(),querySelector(selector){
      if(!elements.has(selector)){const e=new Element();e.root=true;elements.set(selector,e);}
      return elements.get(selector);
    }};
  document.documentElement=new Element();document.documentElement.root=true;
  const canvas=document.querySelector('#nvim-canvas');
  const shell=document.querySelector('#canvas-shell');
  canvas.clientWidth=shell.clientWidth=900;canvas.clientHeight=shell.clientHeight=570;
  const rowCommands=new Map(); const clips=[]; let row=null;
  const ctx={globalAlpha:1,save(){},beginPath(){},setTransform(){},restore(){row=null;},
    rect(x,y,width,height){row=y;rowCommands.set(row,[]);clips.push({y,height});},clip(){},measureText(){return {width:9};},
    fillRect(...args){if(row!==null)rowCommands.get(row).push(['rect',this.fillStyle,this.globalAlpha,...args]);},
    fillText(...args){rowCommands.get(row).push(['text',this.fillStyle,this.font,...args]);}};
  canvas.getContext=()=>ctx;
  canvas.getBoundingClientRect=()=>({top:0,left:0});
  const callbacks={};let refreshes=0;const frames=[];const diagramJobs=[];
  const timers=new Map();let timerId=0;
  const windowEvents={}, mouseEvents=[], resizeRequests=[];
  const stored=new Map();
  const window={devicePixelRatio:1,localStorage:{getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value)},addEventListener(name,fn){windowEvents[name]=fn;},vimcanvas:{testMode:true,resize(...size){resizeRequests.push(size);},input(){},mouse(event){mouseEvents.push(event);},
    refreshBuffer(){refreshes++;},onBuffer(fn){callbacks.buffer=fn;},onRedraw(fn){callbacks.redraw=fn;},onStatus(fn){callbacks.status=fn;},onZoom(fn){callbacks.zoom=fn;}}};
  let testRegistry;
  const sandbox={document,window,performance,marked,markedKatex,katex:require('katex'),
    ...require('../src/markdown-math.cjs'),
    createPreviewRegistry(options){return testRegistry=createPreviewRegistry(options);},version:'test',
    DOMPurify:{sanitize:x=>x},mermaid:{initialize(){},render(){return new Promise(resolve=>diagramJobs.push(resolve));}},
    InlineDocumentCache,BufferSnapshotStore,...inline,...displaySettings,
    setTimeout(fn){const id=++timerId;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},
    requestAnimationFrame(fn){frames.push(fn);return frames.length;},ResizeObserver:class{observe(){}}};
  if (realTimers) Object.assign(sandbox, { setTimeout, clearTimeout });
  const source=fs.readFileSync(path.join(__dirname,'../src/renderer.js'),'utf8');
  vm.runInNewContext(source.slice(source.indexOf('marked.use(')),sandbox,{filename:'renderer.js'});
  const tick=async()=>{await Promise.resolve();await Promise.resolve();while(frames.length)frames.shift()();};
  const redraw=events=>callbacks.redraw(events);
  const hook=window.__vimcanvasTest;
  await tick();
  return { document, window, canvas, shell, rowCommands, clips, callbacks, diagramJobs,
    timers, windowEvents, mouseEvents, resizeRequests, testRegistry, tick, redraw, hook,
    getRefreshes: () => refreshes };
}

async function run() {
  const { document, window, canvas, shell, rowCommands, callbacks, diagramJobs,
    timers, windowEvents, mouseEvents, resizeRequests, testRegistry, tick, redraw, hook,
    getRefreshes } = await createRendererHarness();
  const originalSettings=hook.displaySettings();
  const resizeCount=resizeRequests.length;
  hook.applyDisplaySettings({editorFontFamily:'Consolas',editorFontSize:18,editorLineHeight:25,
    previewFontFamily:'Microsoft YaHei UI',previewFontSize:16});
  await tick();
  assert.equal(JSON.stringify(hook.displaySettings()),JSON.stringify({editorFontFamily:'Consolas',editorFontSize:18,editorLineHeight:25,
    previewFontFamily:'Microsoft YaHei UI',previewFontSize:16}));
  assert.equal(document.documentElement.style['--editor-font-size'],'18px');
  assert.equal(document.documentElement.style['--editor-line-height'],'25px');
  assert.equal(document.documentElement.style['--preview-font-size'],'16px');
  assert(resizeRequests.length>resizeCount,'font metrics must resize the Neovim grid');
  hook.applyDisplaySettings(originalSettings);await tick();
  console.log('PASS graphical display settings update CSS, Canvas metrics and Neovim grid size');
  redraw([['grid_resize',[1,100,30]],['grid_line',[1,2,0,[['中',0],[''],['A']]]],['flush']]);
  await tick();hook.resetMetrics();
  const originalRow=JSON.stringify(rowCommands.get(38));
  redraw([['grid_line',[1,2,2,[['B',0]]]]]);await tick();
  assert.equal(hook.metrics().paintedRows,0);
  assert.equal(JSON.stringify(rowCommands.get(38)),originalRow);
  redraw([['flush']]);await tick();
  assert.equal(hook.metrics().paintedRows,1);
  const partial=JSON.stringify([...rowCommands]);hook.fullPaint();
  assert.equal(JSON.stringify([...rowCommands]),partial);
  const ops=rowCommands.get(38),firstGlyph=ops.findIndex(x=>x[0]==='text');
  assert(ops.slice(firstGlyph).every(x=>x[0]==='text'));
  assert.deepEqual(ops.filter(x=>x[0]==='text').map(x=>x[3]),['中','B']);
  console.log('PASS deferred flush, single dirty row, full/partial draw-command equality, CJK background-before-glyph');
  hook.resetMetrics();redraw([['grid_cursor_goto',[1,2,1]],['flush']]);await tick();
  assert.equal(hook.metrics().paintedRows,2);
  hook.resetMetrics();redraw([['grid_cursor_goto',[1,2,2]],['flush']]);await tick();
  assert.equal(hook.metrics().paintedRows,0);
  redraw([['mode_change',['insert',0]],['flush']]);await tick();
  assert.equal(document.querySelector('#mode-status').textContent,'INSERT');
  assert.equal(hook.metrics().paintedRows,1);
  hook.resetMetrics();redraw([['grid_scroll',[1,1,5,0,100,1,0]],['flush']]);await tick();
  assert.equal(hook.metrics().paintedRows,4);
  const scrolled=JSON.stringify([...rowCommands]);hook.fullPaint();assert.equal(JSON.stringify([...rowCommands]),scrolled);
  redraw([['hl_attr_define',[1,{foreground:0xff0000},{}]],['flush']]);await tick();hook.resetMetrics();
  redraw([['hl_attr_define',[1,{foreground:0x00ff00},{}]],['flush']]);await tick();
  assert.equal(hook.metrics().paintedRows,30);
  console.log('PASS cursor-only columns paint zero rows; mode, scroll and highlight invalidation');
  const text='# Title\n\nParagraph 中文\n\n```mermaid\nflowchart LR\nA-->B\n```\n\nTail\n';
  const snapshot={bufferId:1,changedtick:1,text,mode:'n',filetype:'markdown',filePath:'test.md',windowId:7,
    inlineAllowed:true,cursorLine:2,cursorColumn:0,viewport:{topLine:0,bottomLine:11,leftColumn:0,width:100},
    lineLayout:Array.from({length:11},(_,line)=>({line,row:line,endRow:line+1}))};
  const overlay=document.querySelector('#inline-preview');
  callbacks.buffer(snapshot);await tick();
  const heading=overlay.children.find(e=>e.className==='inline-block inline-heading');
  const diagram=overlay.children.find(e=>e.className==='inline-block inline-mermaid');
  assert(heading && diagram);
  callbacks.buffer({...snapshot,text:undefined,cursorLine:0});await tick();
  callbacks.buffer({...snapshot,text:undefined,cursorLine:2});await tick();
  hook.resetMetrics();
  callbacks.buffer({...snapshot,text:undefined,cursorLine:0});await tick();
  assert(!heading.isConnected && diagram.isConnected);
  callbacks.buffer({...snapshot,text:undefined,cursorLine:2});await tick();
  assert(heading.isConnected);
  assert.equal(hook.metrics().parses,0);assert.equal(hook.metrics().domCreates,0);
  // Real Neovim can report botline=25 while line('w$') reports 24.
  // Reproduce the same mismatch without changing the actual viewport.
  redraw([['win_viewport',[2,7,0,12,2,0,11,0]],['flush']]);
  assert(heading.isConnected && diagram.isConnected,'viewport notification must not synchronously clear rich content');
  await tick();
  callbacks.buffer({...snapshot,text:undefined});await tick();
  hook.resetMetrics();
  for(const column of [1,2,3,2,1,0]) {
    redraw([['win_viewport',[2,7,0,12,2,column,11,0]],['grid_cursor_goto',[1,2,column]],['flush']]);
    assert(heading.isConnected && diagram.isConnected,'no removal before animation frame');
    await tick();
    assert(heading.isConnected && diagram.isConnected,'no blank preview frame between RPC and snapshot');
    callbacks.buffer({...snapshot,text:undefined,cursorColumn:column});
    assert(heading.isConnected && diagram.isConnected,'metadata must not detach unaffected blocks');
    await tick();
  }
  assert.equal(hook.metrics().domCreates,0);
  assert.equal(hook.metrics().parses,0);
  console.log('PASS mismatched RPC/snapshot bottom bounds do not blink on cursor movement');
  callbacks.buffer({...snapshot,text:undefined,occlusions:[{kind:'popupmenu',row:4,column:0,width:20,height:2}]});await tick();
  assert(heading.isConnected,'completion keeps non-overlapping rich blocks rendered');
  assert(!diagram.isConnected,'native completion cells remain visible above an intersecting rich block');
  callbacks.buffer({...snapshot,text:undefined,occlusions:[]});await tick();
  assert(heading.isConnected && diagram.isConnected,'closing completion restores only the intersecting block');
  assert.equal(hook.metrics().parses,0);assert.equal(hook.metrics().domCreates,0);
  console.log('PASS completion popup occludes only intersecting rich blocks');
  const oldFrame=JSON.stringify([...rowCommands]);
  const oldCursor=document.querySelector('#cursor-overlay').style.transform;
  const oldTop=diagram.style.top;
  callbacks.redraw({revision:100,events:[['grid_scroll',[1,0,12,0,100,1,0]],
    ['win_viewport',[2,7,1,13,2,0,11,1]],['grid_cursor_goto',[1,1,0]],['flush']]});
  await tick();
  assert.equal(JSON.stringify([...rowCommands]),oldFrame,'wait with old Canvas, not new grid under old DOM');
  assert.equal(diagram.style.top,oldTop);
  assert.equal(document.querySelector('#cursor-overlay').style.transform,oldCursor);
  assert(diagram.isConnected);
  const scrolledSnapshot={...snapshot,text:undefined,viewport:{...snapshot.viewport,topLine:1},
    lineLayout:snapshot.lineLayout.slice(1).map(p=>({...p,row:p.row-1,endRow:p.endRow-1}))};
  callbacks.buffer({...scrolledSnapshot,uiRevision:99});await tick();
  assert.equal(JSON.stringify([...rowCommands]),oldFrame,'stale snapshot must not unlock presentation');
  callbacks.buffer({...scrolledSnapshot,uiRevision:100});
  assert.equal(diagram.style.top,oldTop,'accepted snapshot commits only on next frame');
  await tick();
  assert(diagram.isConnected);assert.equal(diagram.style.top,'57px');
  assert.notEqual(JSON.stringify([...rowCommands]),oldFrame);
  callbacks.redraw({revision:101,events:[['win_viewport',[2,7,0,12,2,0,11,-1]],['flush']]});
  callbacks.buffer({...snapshot,text:undefined,uiRevision:101});await tick();
  assert(heading.isConnected && diagram.isConnected);
  redraw([['grid_scroll',[1,0,12,0,100,1,0]],['flush']]);await tick();
  assert(diagram.isConnected);
  const deadline=[...timers.keys()];assert.equal(deadline.length,1);
  redraw([['grid_scroll',[1,0,12,0,100,1,0]],['flush']]);await tick();
  assert.deepEqual([...timers.keys()],deadline,'continued redraw must not extend fallback deadline');
  const expire=timers.get(deadline[0]);timers.delete(deadline[0]);expire();await tick();
  assert.equal(overlay.children.length,0,'missing snapshot falls back to live native grid');
  callbacks.buffer({...snapshot,text:undefined});await tick();
  assert(heading.isConnected && diagram.isConnected);
  assert.equal(timers.size,0);
  console.log('PASS atomic scroll frames, stale snapshot rejection and bounded native-grid fallback');
  callbacks.buffer({...snapshot,text:undefined,cursorLine:5});await tick();
  assert(!diagram.isConnected);
  diagramJobs.shift()({svg:'<svg>test diagram</svg>'});await tick();
  assert(!diagram.isConnected);
  callbacks.buffer({...snapshot,text:undefined,cursorLine:2});await tick();
  assert(diagram.isConnected);assert.equal(diagram.children[0].innerHTML,'<svg>test diagram</svg>');
  callbacks.buffer({...snapshot,changedtick:2,text:text.replace('Paragraph 中文','Edited 中文')});
  assert(heading.isConnected && diagram.isConnected,'editing must not clear unchanged blocks between frames');
  await tick();
  assert(heading.isConnected && diagram.isConnected);assert.equal(hook.metrics().parses,1);
  callbacks.buffer({...snapshot,changedtick:2,text:undefined,inlineAllowed:false});await tick();
  assert.equal(overlay.children.length,0);
  callbacks.buffer({...snapshot,changedtick:2,text:undefined,viewport:{...snapshot.viewport,leftColumn:20,width:60}});await tick();
  assert(overlay.children.every(e=>e.style.left==='180px' && e.style.width==='540px'));
  callbacks.buffer({...snapshot,bufferId:2,text:undefined});await tick();assert.equal(getRefreshes(),1);
  callbacks.buffer({...snapshot,bufferId:2,text:'',lineLayout:[]});await tick();assert.equal(overlay.children.length,0);
  console.log('PASS metadata snapshot retention, stable DOM identity, edits, late Mermaid completion, float/Zen geometry and buffer switch');
  const imageJobs=[], plans=[];
  window.vimcanvas.loadImage=p=>new Promise(resolve=>imageJobs.push({p,resolve}));
  window.vimcanvas.setImageLayout=p=>{plans.push(p);return Promise.resolve(true);};
  const imageBuffer={...snapshot,bufferId:3,filePath:'C:/notes/note.md',changedtick:1,cursorLine:0,
    text:'# Image\n\n![description](./a.svg)\n\nEnd',
    lineLayout:[{line:0,row:0,endRow:1},{line:1,row:1,endRow:2},{line:2,row:2,endRow:14},{line:3,row:14,endRow:15},{line:4,row:15,endRow:16}],
    imageRows:{'2':11}};
  callbacks.buffer(imageBuffer);await tick();
  // The accepted extmark plan produces a fresh, authoritative layout snapshot.
  callbacks.buffer({...imageBuffer,text:undefined});await tick();
  assert.equal(plans.length,1);assert.equal(plans[0].ranges[0].start,2);
  const imageNode=overlay.children.find(e=>e.className==='inline-block inline-image');
  assert(imageNode);assert.equal(imageNode.style.height,'228px');
  assert.equal(imageJobs.length,1);assert.equal(imageJobs[0].p.href,'./a.svg');
  const picture=imageNode.children[1].children[0].children[0];
  shell.listeners.mousedown({preventDefault(){},target:{closest:()=>imageNode},clientX:100,clientY:200,button:0});
  windowEvents.mouseup({target:{},clientX:100,clientY:200,button:0});
  assert.equal(mouseEvents.length,2);
  assert(mouseEvents.every(e=>e.row===2 && e.column===0 && e.grid===0), 'image press/release targets source row, not virtual padding');
  redraw([['win_viewport',[2,7,0,11,0,0,5,0]],['flush']]);
  callbacks.buffer({...imageBuffer,text:undefined});await tick();
  redraw([['win_viewport',[2,7,0,11,2,0,5,0]],['flush']]);await tick();
  assert(imageNode.isConnected,'short-document image transition retains complete old frame until snapshot');
  callbacks.buffer({...imageBuffer,text:undefined,cursorLine:2,imageRows:{}});await tick();
  assert(!imageNode.isConnected);
  imageJobs.shift().resolve({ok:true,dataUrl:'data:image/svg+xml;base64,dGVzdA=='});await tick();
  assert(!imageNode.isConnected,'late image response must not cover source');
  picture.onload();
  callbacks.buffer({...imageBuffer,text:undefined});await tick();
  assert(imageNode.isConnected);assert.equal(picture.hidden,false);
  assert.equal(imageJobs.length,0,'reuse decoded image after cursor leaves');
  assert.equal(plans.length,1,'cursor movement must not resubmit unchanged plan');
  for(let col=1;col<5;col++) {callbacks.buffer({...imageBuffer,text:undefined,cursorColumn:col});await tick();assert(imageNode.isConnected);}
  callbacks.buffer({...imageBuffer,filePath:'C:/other/note.md'});await tick();
  assert(!imageNode.isConnected);assert.equal(imageJobs.length,1,'save-as re-resolves relative paths');
  const replacement=overlay.children.find(e=>e.className==='inline-block inline-image');
  imageJobs.shift().resolve({ok:false,message:'找不到图片'});await tick();
  assert.equal(replacement.children[1].children[0].children[1].textContent,'找不到图片');
  const toggle=document.querySelector('#preview-toggle');
  toggle.listeners.click();await tick();
  assert.equal(plans.at(-1).enabled,false);assert.equal(plans.at(-1).ranges.length,0);
  assert.equal(overlay.children.length,0);
  toggle.listeners.click();await tick();
  assert.equal(plans.at(-1).enabled,true);
  callbacks.buffer({...imageBuffer,changedtick:2});await tick();
  callbacks.buffer({...imageBuffer,changedtick:2,text:undefined});await tick();
  assert.equal(imageJobs.length,1);
  callbacks.buffer({...snapshot,bufferId:4,text:'# Other buffer',lineLayout:[{line:0,row:0,endRow:1}]});await tick();
  callbacks.buffer({...snapshot,bufferId:4,text:undefined,lineLayout:[{line:0,row:0,endRow:1}]});await tick();
  imageJobs.shift().resolve({ok:true,dataUrl:'data:image/png;base64,late'});await tick();
  assert(!overlay.children.some(e=>e.className==='inline-block inline-image'));
  console.log('PASS image virtual height, async source reveal, decoded-node reuse, path rebasing, error placeholder, toggle and stale buffer disposal');
  const latexBuffer={...snapshot,bufferId:5,filePath:'C:/notes/test.tex',filetype:'tex',changedtick:1,cursorLine:0,
    text:'% Heading\n\nEnergy $E=mc^2$\n\n\\[\\frac{a}{b}\\]\n\nEnd',
    previewRows:{'2':2,'4':5},
    lineLayout:[{line:0,row:0,endRow:1},{line:1,row:1,endRow:2},{line:2,row:2,endRow:5},
      {line:3,row:5,endRow:6},{line:4,row:6,endRow:12},{line:5,row:12,endRow:13},{line:6,row:13,endRow:14}]};
  callbacks.buffer(latexBuffer);await tick();callbacks.buffer({...latexBuffer,text:undefined});await tick();
  const latexInline=overlay.children.find(e=>e.className==='inline-block inline-latex-inline');
  const latexDisplay=overlay.children.find(e=>e.className==='inline-block inline-latex-math');
  assert(latexInline&&latexDisplay);assert.match(latexInline.innerHTML,/katex/);
  assert.equal(latexDisplay.style.height,'114px');
  assert.deepEqual(Array.from(plans.at(-1).ranges,r=>r.extraRows),[2,5,2]);
  hook.resetMetrics();const planCount=plans.length;
  for(let col=0;col<10;col++){callbacks.buffer({...latexBuffer,text:undefined,cursorColumn:col});await tick();}
  assert.equal(hook.metrics().parses,0);assert.equal(hook.metrics().domCreates,0);assert.equal(plans.length,planCount);
  callbacks.buffer({...latexBuffer,text:undefined,cursorLine:2,mode:'i',previewRows:{'4':5}});await tick();
  assert(!latexInline.isConnected && latexDisplay.isConnected);
  assert.equal(document.querySelector('#mode-status').textContent,'INSERT');
  callbacks.buffer({...latexBuffer,text:undefined,mode:'n'});await tick();assert(latexInline.isConnected);
  shell.listeners.mousedown({preventDefault(){},target:{closest:()=>latexDisplay},clientX:450,clientY:200,button:0});
  windowEvents.mouseup({target:{},clientX:450,clientY:200,button:0});
  assert(mouseEvents.slice(-2).every(e=>e.row===6 && e.column===0),'formula virtual area click maps back to source');
  callbacks.buffer({...latexBuffer,changedtick:2,text:latexBuffer.text.replace('\\frac{a}{b}','\\unknown{x}')});await tick();
  callbacks.buffer({...latexBuffer,changedtick:2,text:undefined,previewRows:{'2':2}});await tick();
  assert(latexInline.isConnected,'unchanged formula DOM survives editing another block');
  assert(!latexDisplay.isConnected,'invalid formula reveals source rather than hiding it');
  assert.match(document.querySelector('#preview-status').textContent,/1 处保留源码/);
  window.vimcanvasPreview.setEnabled('latex',false);await tick();
  callbacks.buffer({...latexBuffer,changedtick:2,text:undefined,previewRows:{}});await tick();
  assert.equal(overlay.children.length,0);assert.equal(plans.at(-1).ranges.length,0);
  assert(window.vimcanvasPreview.list().some(p=>p.id==='markdown'&&p.enabled));
  window.vimcanvasPreview.setEnabled('latex',true);await tick();
  callbacks.buffer({...latexBuffer,changedtick:2,text:undefined,previewRows:{'2':2}});await tick();
  assert.equal(overlay.children.length,1);
  console.log('PASS LaTeX real KaTeX HTML, generic layout, mouse source anchor, Insert/Escape, invalid-edit fallback, stable DOM/cache and provider disable/re-enable');
  const headingBuffer={...snapshot,bufferId:6,filetype:'tex',filePath:'C:/notes/heading.tex',changedtick:1,cursorLine:0,
    text:'% Title test\n\\section{一级标题}\n\n\\subsection*{二级标题}\nEnd',previewRows:{'1':1,'3':1},
    lineLayout:[{line:0,row:0,endRow:1},{line:1,row:1,endRow:3},{line:2,row:3,endRow:4},
      {line:3,row:4,endRow:6},{line:4,row:6,endRow:7}]};
  callbacks.buffer(headingBuffer);await tick();callbacks.buffer({...headingBuffer,text:undefined});await tick();
  const title=overlay.children.find(e=>e.innerHTML==='<h2>一级标题</h2>');
  const subtitle=overlay.children.find(e=>e.innerHTML==='<h3>二级标题</h3>');
  assert(title&&subtitle);assert.equal(title.style.height,'38px');assert.equal(title.dataset.sourceAnchor,'true');
  hook.resetMetrics();callbacks.buffer({...headingBuffer,text:undefined,cursorColumn:1});await tick();
  assert.equal(hook.metrics().parses,0);assert(title.isConnected&&subtitle.isConnected);
  shell.listeners.mousedown({preventDefault(){},target:{closest:()=>title},clientX:200,clientY:50,button:0});
  windowEvents.mouseup({target:{},clientX:200,clientY:50,button:0});
  assert(mouseEvents.slice(-2).every(e=>e.row===1 && e.column===0));
  callbacks.buffer({...headingBuffer,text:undefined,cursorLine:1,previewRows:{'3':1}});await tick();
  assert(!title.isConnected&&subtitle.isConnected,'only entered heading reveals source');
  callbacks.buffer({...headingBuffer,text:undefined});await tick();assert(title.isConnected);
  callbacks.buffer({...headingBuffer,changedtick:2,text:headingBuffer.text.replace('一级标题','已编辑标题')});await tick();
  callbacks.buffer({...headingBuffer,changedtick:2,text:undefined});await tick();
  assert(!title.isConnected&&subtitle.isConnected);
  assert(overlay.children.some(e=>e.innerHTML==='<h2>已编辑标题</h2>'));
  console.log('PASS heading DOM levels, virtual height, cursor source reveal/restore, click mapping and incremental edits');
  const retainedNodes=[...overlay.children];
  hook.resetMetrics();
  window.devicePixelRatio=1.5;
  canvas.clientWidth=shell.clientWidth=600;canvas.clientHeight=shell.clientHeight=380;
  callbacks.zoom({percent:150});windowEvents.resize();await tick();
  assert.equal(document.querySelector('#zoom-status').textContent,'150%');
  assert.equal(canvas.width,900);assert.equal(canvas.height,570);
  assert.deepEqual(resizeRequests.at(-1),[66,20]);
  assert.equal(hook.metrics().parses,0);
  assert(retainedNodes.every(e=>e.isConnected),'zoom retains rich content until new grid layout arrives');
  // clientX/clientY are already CSS pixels under browser zoom. Do not divide
  // them by the zoom factor a second time before sending a Neovim grid click.
  shell.listeners.mousedown({preventDefault(){},target:{closest:()=>null},clientX:45,clientY:76,button:0});
  windowEvents.mouseup({target:shell,clientX:45,clientY:76,button:0});
  assert(mouseEvents.slice(-2).every(e=>e.row===4 && e.column===5));
  window.devicePixelRatio=1;
  canvas.clientWidth=shell.clientWidth=900;canvas.clientHeight=shell.clientHeight=570;
  callbacks.zoom({percent:100});windowEvents.resize();await tick();
  assert.deepEqual(resizeRequests.at(-1),[100,30]);
  assert.equal(document.querySelector('#zoom-status').textContent,'100%');
  console.log('PASS zoom DPR, Canvas pixel allocation, grid resize, preview retention and CSS mouse coordinates');

  // The document exists only in snapshots. Its viewport starts beside Explorer.
  const newText='# Result\n\n`test`\n\n$\\mu\\nu$\n\n$$\n\\mu \\nu\n$$\n\n';
  const newBuffer={...snapshot,bufferId:7,changedtick:1,modified:true,filePath:'C:/new-project/result.md',
    text:'',cursorLine:0,viewport:{topLine:0,bottomLine:11,leftColumn:40,width:60}};
  for(let end=0;end<=newText.length;end++) {
    const text=newText.slice(0,end),lineCount=text.split('\n').length;
    callbacks.buffer({...newBuffer,text,changedtick:end+1,mode:'i',cursorLine:lineCount-1,
      lineLayout:Array.from({length:lineCount},(_,line)=>({line,row:line,endRow:line+1}))});
    await tick();
    assert.equal(document.querySelector('#preview-status').textContent,'markdown', document.querySelector('#preview-status').title + ' at ' + JSON.stringify(text));
  }
  const complete={...newBuffer,text:newText,changedtick:newText.length+1,cursorLine:10,mode:'n',
    lineLayout:Array.from({length:11},(_,line)=>({line,row:line,endRow:line+1}))};
  callbacks.buffer(complete);await tick();
  assert.equal(overlay.children.length,4);
  assert(overlay.children.every(e=>e.style.left==='360px' && e.style.width==='540px'));
  const formulaNode=overlay.children.find(e=>e.className==='inline-block inline-math');
  assert.match(formulaNode.innerHTML,/katex-display/);
  callbacks.buffer({...complete,text:undefined,cursorLine:7});await tick();
  assert(!formulaNode.isConnected,'entering formula reveals editable source');
  assert.equal(overlay.children.length,3,'other blocks stay rendered');
  callbacks.buffer({...complete,text:undefined});await tick();
  assert(formulaNode.isConnected,'leaving restores the existing formula node');
  console.log('PASS unsaved Markdown incremental typing, real KaTeX HTML, Explorer-side alignment and cursor reveal/restore');

  let attempts=0;
  testRegistry.register({apiVersion:1,id:'retry-test',supports:d=>d.filetype==='retry-test',parse:()=>{
    if(++attempts<=2) throw new Error('transient provider failure');
    return [{kind:'paragraph',start:0,end:0,source:'Recovery',html:'<p>Recovery</p>'}];
  }});
  const retryBuffer={...complete,bufferId:8,filePath:'new.retry',filetype:'retry-test',changedtick:1,text:'Recovery\n',cursorLine:1};
  callbacks.status({level:'ready',message:'Connected test backend'});
  callbacks.buffer(retryBuffer);await tick();
  assert.equal(overlay.children.length,0);
  assert.match(document.querySelector('#preview-status').textContent,/失败/);
  callbacks.buffer({...retryBuffer,text:undefined});await tick();
  assert.equal(overlay.children[0].innerHTML,'<p>Recovery</p>');
  assert.equal(document.querySelector('#preview-status').textContent,'retry-test');
  assert.equal(document.querySelector('#preview-status').title,'');
  assert.equal(document.querySelector('#connection-status').textContent,'Connected test backend');
  console.log('PASS transient parse failure retries identical buffer/tick and clears preview error without overwriting connection state');
  const fractional = await createRendererHarness();
  for (const dpr of [0.65, 0.8, 1.1, 1.25, 1.5, 2]) {
    fractional.window.devicePixelRatio = dpr;
    fractional.windowEvents.resize(); await fractional.tick();
    fractional.clips.length = 0; fractional.hook.fullPaint();
    let previous = 0;
    for (const clip of fractional.clips) {
      const top = clip.y * dpr, bottom = (clip.y + clip.height) * dpr;
      assert(Math.abs(top - Math.round(top)) < 1e-7, 'fractional physical clip at DPR ' + dpr);
      assert(Math.abs(bottom - Math.round(bottom)) < 1e-7, 'fractional physical clip end at DPR ' + dpr);
      assert(Math.abs(top - previous) < 1e-7, 'overlap/gap between clipped rows');
      previous = bottom;
    }
  }
  console.log('PASS row clips partition physical pixels at fractional zoom/DPI without gaps or alpha edges');
  console.log('NOTE test doubles validate commands/state only; real-browser pixel equality remains a separate GUI test.');
}
module.exports.createRendererHarness = createRendererHarness;
if (require.main === module) run().catch(error=>{console.error(error);process.exitCode=1;});
