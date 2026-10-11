'use strict';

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
  marked.use(markedKatex({ throwOnError: false, nonStandard: true }));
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
  process.stdout.write(`[${rangesValid ? 'OK' : 'FAIL'}] Source-line ranges: ${blocks.length} blocks\n`);
  process.stdout.write(`[${noOverlap ? 'OK' : 'FAIL'}] Source-line ranges do not overlap\n`);
  process.stdout.write(`[${allContentCovered ? 'OK' : 'FAIL'}] Every non-empty source line is covered\n`);
  process.stdout.write(`[${normalModeShowsSource ? 'OK' : 'FAIL'}] Normal-mode cursor reveals source\n`);
  process.stdout.write(`[${insertModeShowsSource ? 'OK' : 'FAIL'}] Insert-mode cursor keeps source visible\n`);
  process.stdout.write(`[${cursorOutsideKeepsRendered ? 'OK' : 'FAIL'}] Blocks outside the cursor remain rendered\n`);
  process.stdout.write(`[${uiModeNamesRecognized ? 'OK' : 'FAIL'}] UI and API mode names normalize consistently\n`);
  process.stdout.write(`[${viewportRangeCorrect ? 'OK' : 'FAIL'}] Actual viewport wins over grid-height estimates\n`);
  if (!rangesValid || !noOverlap || !allContentCovered
    || !normalModeShowsSource || !insertModeShowsSource || !cursorOutsideKeepsRendered
    || !uiModeNamesRecognized || !viewportRangeCorrect
    || required.some((kind) => !kinds.has(kind))) process.exitCode = 1;
}

run().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
