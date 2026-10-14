'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  collectInlineBlocks,
  effectiveBottomLine,
  modeCategory,
  shouldRenderInlineBlock,
} = require('../src/inline-blocks.cjs');

const root = path.resolve(__dirname, '..');
async function run() {
  const { marked } = await import('marked');
  const { default: markedKatex } = await import('marked-katex-extension');
  marked.use(require('../src/markdown-math.cjs').withBlockMathStart(markedKatex({ throwOnError: false, nonStandard: true })));
  const source = fs.readFileSync(path.join(root, 'examples', 'welcome.md'), 'utf8');
  const blocks = collectInlineBlocks(source, marked.lexer(source));
  const kinds = new Set(blocks.map((block) => block.kind));
  const required = ['heading', 'paragraph', 'quote', 'list', 'math', 'mermaid', 'table', 'code', 'image'];

  for (const kind of required) {
    process.stdout.write(`[${kinds.has(kind) ? 'OK' : 'FAIL'}] Inline block: ${kind}\n`);
  }
  const rangesValid = blocks.every((block) => Number.isInteger(block.start)
    && Number.isInteger(block.end) && block.start >= 0 && block.end >= block.start);
  const noOverlap = blocks.every((block, index) => index === 0 || block.start > blocks[index - 1].end);
  const sourceLines = source.split('\n');
  const coveredLines = new Set(blocks.flatMap((block) => Array.from(
    { length: block.end - block.start + 1 }, (_, offset) => block.start + offset,
  )));
  const allContentCovered = sourceLines.every((line, index) => !line.trim() || coveredLines.has(index));
  const mathBlock = blocks.find((block) => block.kind === 'math');
  const normalModeShowsSource = !shouldRenderInlineBlock(mathBlock, mathBlock.start + 1, 'n');
  const insertModeShowsSource = !shouldRenderInlineBlock(mathBlock, mathBlock.start + 1, 'i');
  const cursorOutsideKeepsRendered = shouldRenderInlineBlock(mathBlock, mathBlock.end + 1, 'i');
  const uiModeNamesRecognized = modeCategory('normal') === 'normal'
    && modeCategory('insert') === 'insert'
    && modeCategory('replace') === 'replace'
    && modeCategory('visual') === 'visual'
    && ['s', 'S', '\u0013', 'select'].every(mode => modeCategory(mode) === 'select')
    && modeCategory('i') === 'insert'
    && modeCategory('R') === 'replace';
  const viewportRangeCorrect = effectiveBottomLine(0, null, 41) === 39
    && effectiveBottomLine(0, 20, 41) === 20
    && effectiveBottomLine(14, 40, 41) === 40;
  const newBufferSource = '# Result\r\n\r\n`test`\r\n\r\n$\\mu\\nu$\r\n\r\n$$\r\n\\mu \\nu\r\n$$';
  const newBufferBlocks = collectInlineBlocks(newBufferSource, marked.lexer(newBufferSource));
  assert.deepEqual(newBufferBlocks.map(block => [block.kind, block.start, block.end]), [
    ['heading', 0, 0], ['paragraph', 2, 2], ['paragraph', 4, 4], ['math', 6, 8],
  ]);
  for (const newline of ['\n', '\r\n']) {
    const adjacent = ['紧邻公式的前句', '$$', 'x^2+y^2=z^2', '$$', '后句'].join(newline);
    const actual = collectInlineBlocks(adjacent, marked.lexer(adjacent));
    assert.deepEqual(actual.map(block => [block.kind, block.start, block.end]), [
      ['paragraph', 0, 0], ['math', 1, 3], ['paragraph', 4, 4],
    ]);
    assert.match(marked.parse(adjacent), /katex-display/);
    assert.equal(actual[1].source, '$$\nx^2+y^2=z^2\n$$');
  }
  const fenced = '```text\nBefore\n$$\nx^2\n$$\n```';
  assert.deepEqual(collectInlineBlocks(fenced, marked.lexer(fenced)).map(block => block.kind), ['code']);
  assert(!/katex/.test(marked.parse('Before\n$$\nincomplete')));
  process.stdout.write('[OK] Adjacent display math retains exact source ranges; fenced/incomplete math stays source\n');
  // Marked omits a duplicate reference definition from the public token list.
  // The following visible paragraph must still map to its actual source lines.
  const omittedTokenSource = '|1|2|\n \n\n[a]: x\n</div>\n \n\n[a]: x\n|1|2|\nA-->B';
  const afterOmittedToken = collectInlineBlocks(omittedTokenSource, marked.lexer(omittedTokenSource)).at(-1);
  assert.deepEqual([afterOmittedToken.start, afterOmittedToken.end], [8, 9]);
  process.stdout.write(`[${rangesValid ? 'OK' : 'FAIL'}] Source-line ranges: ${blocks.length} blocks\n`);
  process.stdout.write(`[${noOverlap ? 'OK' : 'FAIL'}] Source-line ranges do not overlap\n`);
  process.stdout.write(`[${allContentCovered ? 'OK' : 'FAIL'}] Every non-empty source line is covered\n`);
  process.stdout.write(`[${normalModeShowsSource ? 'OK' : 'FAIL'}] Normal-mode cursor reveals source\n`);
  process.stdout.write(`[${insertModeShowsSource ? 'OK' : 'FAIL'}] Insert-mode cursor keeps source visible\n`);
  process.stdout.write(`[${cursorOutsideKeepsRendered ? 'OK' : 'FAIL'}] Blocks outside the cursor remain rendered\n`);
  process.stdout.write(`[${uiModeNamesRecognized ? 'OK' : 'FAIL'}] UI and API mode names normalize consistently\n`);
  process.stdout.write(`[${viewportRangeCorrect ? 'OK' : 'FAIL'}] Actual viewport wins over grid-height estimates\n`);
  process.stdout.write('[OK] New/CRLF buffers and omitted lexer tokens keep exact source ranges\n');
  if (!rangesValid || !noOverlap || !allContentCovered
    || !normalModeShowsSource || !insertModeShowsSource || !cursorOutsideKeepsRendered
    || !uiModeNamesRecognized || !viewportRangeCorrect
    || required.some((kind) => !kinds.has(kind))) process.exitCode = 1;
}

run().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
