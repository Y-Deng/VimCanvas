'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

async function run() {
  const { marked } = await import('marked');
  const { default: markedKatex } = await import('marked-katex-extension');
  marked.use({ gfm: true });
  marked.use(require('../src/markdown-math.cjs').withBlockMathStart(markedKatex({ throwOnError: false, nonStandard: true })));

  const root = path.resolve(__dirname, '..');
  const markdown = await fs.readFile(path.join(root, 'examples', 'welcome.md'), 'utf8');
  const html = await marked.parse(markdown);
  const checks = [
    ['heading', html.includes('<h1>VimCanvas Demo</h1>')],
    ['KaTeX', html.includes('class="katex')],
    ['Mermaid code fence', html.includes('language-mermaid')],
    ['GFM table', html.includes('<table>')],
  ];
  for (const [name, passed] of checks) {
    process.stdout.write(`[${passed ? 'OK' : 'FAIL'}] ${name}\n`);
  }
  if (checks.some(([, passed]) => !passed)) process.exitCode = 1;
}

run().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
