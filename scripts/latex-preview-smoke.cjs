'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const katex = require('katex');
const { parseLatex, createLatexProvider } = require('../src/latex-preview.cjs');
const { createPreviewRegistry } = require('../src/preview-providers.cjs');
const { PreviewRegistry } = require('../src/preview-registry.cjs');
const { InlineDocumentCache } = require('../src/render-cache.cjs');

async function run() {
  const { marked } = await import('marked');
  const { default: markedKatex } = await import('marked-katex-extension');
  marked.use(require('../src/markdown-math.cjs').withBlockMathStart(markedKatex({throwOnError:false,nonStandard:true})));
  const source = fs.readFileSync(path.join(__dirname, '../examples/welcome.tex'), 'utf8');
  let renders = 0;
  const countedKatex = {renderToString(...args){renders++;return katex.renderToString(...args);}};
  const registry = createPreviewRegistry({marked,katex:countedKatex});
  const cache = new InlineDocumentCache(registry);
  const doc = {bufferId:1,changedtick:1,filetype:'tex',filePath:'C:/notes/test.tex',text:source};
  const blocks = cache.get(doc);
  assert.deepEqual(blocks.map(b=>b.kind), ['latex-heading','latex-heading','latex-inline','latex-heading',
    'latex-math','latex-heading','latex-math','latex-heading','image']);
  for (const block of blocks) {
    assert.equal(source.split('\n').slice(block.start,block.end+1).join('\n'),block.source);
    if(block.kind==='latex-heading') assert.match(block.html,/^<h[1-6]>/);
    else if(block.kind!=='image') assert(block.html.includes('class="katex'));
  }
  assert.equal(cache.diagnostics.length,1);
  assert.match(cache.diagnostics[0].message,/unknowncommand/);
  assert.equal(blocks.at(-1).images[0].href,'images/vimcanvas-layers.svg');
  const cost = renders;
  for(let i=0;i<100;i++) assert.equal(cache.get({...doc,cursorLine:i}),blocks);
  assert.equal(renders,cost);assert.equal(cache.parseCount,1);
  const edited=cache.get({...doc,changedtick:2,text:source.replace('hjkl','方向键')});
  // Invalid blocks are retried after edits; valid unchanged formulas are cached.
  assert.equal(renders,cost+1);
  assert.deepEqual(edited.map(b=>b.id),blocks.map(b=>b.id));
  const changedMacro=cache.get({...doc,changedtick:3,text:source.replace('\\mathbb{R}','\\mathbf{Q}')});
  const originalInline=blocks.find(b=>b.kind==='latex-inline');
  const changedInline=changedMacro.find(b=>b.kind==='latex-inline');
  assert.notEqual(changedInline.id,originalInline.id);
  assert.notEqual(changedInline.html,originalInline.html);
  assert.equal(changedMacro.at(-1).id,blocks.at(-1).id);
  console.log('PASS real KaTeX, source ranges, macros, macro dependency invalidation, unchanged-formula reuse, cursor parse cache');

  const provider = createLatexProvider(katex);
  const parsed = text=>provider.parse({text});
  for(const [command,level] of Object.entries({part:1,chapter:1,section:2,subsection:3,subsubsection:4,paragraph:5,subparagraph:6})) {
    for(const star of ['', '*']) {
      const title=parsed(`\\${command}${star}{中文标题}`);
      assert.equal(title.blocks[0].kind,'latex-heading');
      assert.equal(title.blocks[0].html,`<h${level}>中文标题</h${level}>`);
      assert.equal(title.blocks[0].extraRows,1);
    }
  }
  const short=parsed('\\section[目录短标题]{完整标题}\\label{sec:test} % 注释');
  assert.equal(short.blocks[0].html,'<h2>完整标题</h2>');
  const multiline=parsed('% Header\n\\subsection{第一行\n第二行}\n$x$');
  assert.equal(multiline.blocks[0].start,1);assert.equal(multiline.blocks[0].end,2);
  assert.equal(multiline.blocks[0].html,'<h3>第一行 第二行</h3>');
  const headingMath=parsed('\\section{关系 $E=mc^2$}');
  assert.match(headingMath.blocks[0].html,/^<h2>关系 <span class="katex/);
  assert.equal(headingMath.blocks[0].extraRows,2);
  assert.equal(parsed('\\section{<script>alert(1)</script>}').blocks[0].html,'<h2>&lt;script&gt;alert(1)&lt;/script&gt;</h2>');
  for(const source of [String.raw`\section{未闭合`, String.raw`\section{标题} trailing text`,
    String.raw`\section{\unknown{标题}}`,String.raw`\section{错误 $\unknown{x}$}`]) {
    const result=parsed(source);assert.equal(result.blocks.length,0);assert.equal(result.diagnostics.length,1);
  }
  assert.equal(parsed('\\sectional{not a heading}').blocks.length,0);
  assert.equal(parsed('% \\section{注释}\n\\begin{verbatim}\n\\section{代码}\n\\end{verbatim}').blocks.length,0);
  assert.equal(parsed('\\section{未闭合\n\\section{下一标题}').blocks[0].html,'<h2>下一标题</h2>');
  console.log('PASS heading levels/stars/short titles/labels, multiline ranges, title math, HTML escaping and malformed-title fallback');
  for(const text of ['$a+b$',String.raw`\(a+b\)`, '$$a+b$$', String.raw`\[a+b\]`,
    String.raw`\begin{equation}a+b\end{equation}`, String.raw`\begin{align}a&=b\\c&=d\end{align}`,
    String.raw`\begin{gather*}a=b\\c=d\end{gather*}`]) assert.equal(parsed(text).blocks.length,1,text);
  assert.equal(parsed('中文 $x$ <script>alert(1)</script>').blocks[0].html.includes('<script>'),false);
  assert.match(parsed('中文 $x$ <script>').blocks[0].html,/&lt;script&gt;/);
  for(const text of [String.raw`\unknowntext{not supported} $x$`, '% $ignored$',
    '\\begin{verbatim}\n$x$\n\\end{verbatim}', '\\begin{minted}{tex}\n$x$\n\\end{minted}',
    String.raw`\verb|$x$|`, '$unfinished', String.raw`\[unfinished`, String.raw`\[\unknowncommand{x}\]`,
    String.raw`\newcommand{\a}{$x$}`, String.raw`\includegraphics{\someMacro.png}`]) {
    assert.equal(parsed(text).blocks.length,0,text);
  }
  const literal = parsed('Before\n\\begin{verbatim}\n$x$\n\\end{verbatim}\n$y$');
  assert.deepEqual(literal.blocks.map(b=>b.start),[0,4]);
  const paragraph = parsed('Plain first sentence\ncontinues with $x$ and \\textbf{bold}.\nSee~\\cite{key1,key2} and \\eqref{eq:a}.\n\nNext paragraph.');
  assert.deepEqual(paragraph.blocks.map(b=>[b.start,b.end]),[[0,2],[4,4]]);
  assert.match(paragraph.blocks[0].html,/<strong>bold<\/strong>/);
  assert.match(paragraph.blocks[0].html,/\[key1,key2\]/);
  assert.match(paragraph.blocks[0].html,/\(eq:a\)/);
  assert.equal(parsed(String.raw`{\it italic} and \textbf{nested \emph{style}}`).blocks.length,1);
  assert.equal(parsed(String.raw`\constructor{bad}`).blocks.length,0);
  assert.equal(parsed(String.raw`\input{secret} $x$`).blocks.length,0);
  assert.equal(parsed(String.raw`$\mbox{where } x$`).diagnostics.length,0);
  const labels = parsed(String.raw`\begin{align}x&=y\label{eq:{nested}}\\y&=z\end{align}`);
  assert.equal(labels.blocks.length,1); assert.deepEqual(labels.diagnostics,[]);
  assert.equal(parsed(String.raw`\[x\label{unclosed\]`).blocks.length,0);
  assert.equal(parsed('\\begin{abstract}\nText $x$.\n\\end{abstract}').blocks[0].start,1);
  console.log('PASS complete plain/multiline paragraphs, nested styles, visible reference keys, balanced math labels and mbox compatibility');
  assert.equal(parsed('\\newcommand{\\test}{\n$x$\n}\n$y$').blocks[0].start,3);
  assert.equal(parsed('\\newcommand{\\test}\n{\n$x$\n}\n$y$').blocks[0].start,4);
  assert.equal(parsed('\\'.repeat(40000)).blocks.length,0);
  const preamble = parsed('$notbody$\n\\begin{document}\n$x$\n\\end{document}\n$after$');
  assert.deepEqual(preamble.blocks.map(b=>b.start),[2]);
  assert.equal(parseLatex('x'.repeat(2*1024*1024+1)).diagnostics.length,1);
  const recursive = parsed('\\newcommand{\\loop}{\\loop}\n\\begin{document}\n$\\loop$');
  assert.equal(recursive.blocks.length,0); assert.match(recursive.diagnostics[0].message,/expansions/);
  const hostile = parsed(String.raw`$\href{https://example.com}{link}$`).blocks;
  assert(hostile.every(b=>!b.html.includes('<a ')&&!b.html.includes('href="https')));
  const image = parsed(String.raw`\includegraphics[width=0.5\textwidth]{images/实验 结果.png}`);
  assert.equal(image.blocks[0].images[0].href,'images/实验 结果.png');
  console.log('PASS math delimiters/environments, comments/verbatim/preamble exclusion, incomplete/unsupported source fallback, HTML escaping and expansion bounds');

  registry.setEnabled('latex',false);
  assert.deepEqual(cache.get(doc),[]);
  registry.setEnabled('latex',true);
  assert.equal(cache.get(doc).length,9);
  const markdown = cache.get({...doc,filetype:'markdown',filePath:'C:/notes/test.md',text:'# Heading\n\n![img](a.svg)'});
  assert.deepEqual(markdown.map(b=>b.kind),['heading','image']);
  assert(markdown.every(b=>b.providerId==='markdown'));
  assert.equal(cache.get({...doc,filetype:'python',filePath:'x.py'}).length,0);
  const custom = new PreviewRegistry().register({apiVersion:1,id:'custom',supports:d=>d.filetype==='test',parse:()=>[
    {kind:'text',start:0,end:0,source:'source',html:'<p>preview</p>',extraRows:0}]});
  assert.equal(new InlineDocumentCache(custom).get({...doc,filetype:'test'})[0].providerId,'custom');
  assert.throws(()=>custom.register({apiVersion:2,id:'wrong'}));
  assert.throws(()=>new PreviewRegistry().register({apiVersion:1,id:'bad',supports:()=>true,parse:()=>[
    {kind:'text',start:1,end:1,source:'x'},{kind:'text',start:1,end:2,source:'x'}]}).parse(doc),/range/);
  console.log('PASS provider registration, enable/disable, format switch, unknown format and invalid provider range rejection');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
