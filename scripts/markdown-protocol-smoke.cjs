'use strict';

// Real LazyVim regression: a never-saved Markdown buffer beside Snacks Explorer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { attach } = require('neovim');
const { resolveBackend } = require('../src/backend-launch.cjs');
const { createPreviewRegistry } = require('../src/preview-providers.cjs');
const { shouldRenderInlineBlock } = require('../src/inline-blocks.cjs');
const root = path.resolve(__dirname, '..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = message => process.stdout.write(message + '\n');
let completed = false;
process.on('exit', code => { if (!completed && code === 0) process.exitCode = 1; });

async function run() {
  const { marked } = await import('marked');
  const { default: markedKatex } = await import('marked-katex-extension');
  marked.use({ gfm: true, breaks: false });
  marked.use(require('../src/markdown-math.cjs').withBlockMathStart(markedKatex({ throwOnError: false, nonStandard: true })));
  const registry = createPreviewRegistry({ marked, katex: require('katex') });
  const scratch = path.join(root, 'work');
  fs.mkdirSync(scratch, { recursive: true });
  const folder = fs.mkdtempSync(path.join(scratch, 'markdown-new-'));
  const filename = path.join(folder, 'result.md');
  const spec = resolveBackend({ ...process.env, VIMCANVAS_PROFILE: 'lazyvim', VIMCANVAS_BACKEND: 'native' });
  const proc = spawn(spec.command, [...spec.prefixArgs, ...spec.profile.args, '--cmd', 'let g:vimcanvas_release=1', '--headless', '--embed', '-n'], {
    cwd: folder, env: spec.profile.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  proc.on('error', error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
  const client = attach({ proc, options: { logger: { debug() {}, info() {}, warn() {}, error() {} } } });
  client.on('notification', () => {});
  const timer = setTimeout(() => { process.stderr.write('Markdown protocol timeout\n'); process.exitCode = 1; proc.kill(); }, 25000);
  const lua = (code, args = []) => client.request('nvim_exec_lua', [code, args]);
  const snapshotLua = fs.readFileSync(path.join(root, 'runtime/snapshot.lua'), 'utf8');
  const snapshot = async () => { await client.request('nvim_command', ['redraw!']); return lua(snapshotLua); };
  const dismiss = () => lua("Snacks.notifier.hide(); if package.loaded['noice'] then require('noice').cmd('dismiss') end");
  try {
    await client.request('nvim_ui_attach', [140, 45, { rgb: true, ext_linegrid: true }]);
    await delay(1800);
    assert(await lua('return LazyVim ~= nil'));
    await lua(fs.readFileSync(path.join(root, 'runtime/images.lua'), 'utf8'));
    await lua("vim.cmd('edit ' .. vim.fn.fnameescape(...))", [filename]);
    const editor = await lua('return vim.api.nvim_get_current_win()');
    await lua('Snacks.explorer({cwd=...})', [folder]);
    await delay(250);
    await client.request('nvim_set_current_win', [editor]);
    await dismiss();
    let view = await snapshot();
    assert.equal(view.filetype, 'markdown');
    assert.equal(view.text, '');
    assert.equal(view.inlineAllowed, true, 'Explorer must not disable the active editor');
    assert(view.viewport.leftColumn >= 40, 'snapshot must locate the editor right of Explorer');
    assert.equal(fs.existsSync(filename), false);
    log('PASS real LazyVim: never-saved .md file beside Snacks Explorer permits previews');

    // Exercise real Insert input and validate each partially entered line.
    await client.request('nvim_input', ['i']);
    const lines = ['# Result', '', '`test`', '', '$\\mu\\nu$', '', '$$', '\\mu \\nu', '$$', '', ''];
    for (let i = 0; i < lines.length; i++) {
      // In LazyVim Enter accepts a visible completion candidate. Dismiss that
      // menu so this fixture's Enter exercises a newline, not completion.
      await lua("if package.loaded['blink.cmp'] then require('blink.cmp').hide() end");
      await client.request('nvim_input', [(i ? '<CR>' : '') + lines[i]]);
      await delay(35);
      view = await snapshot();
      registry.parse(view);
    }
    await client.request('nvim_input', ['<Esc>']);
    await delay(80);
    await dismiss();
    view = await snapshot();
    assert.equal(view.mode, 'n');
    assert.equal(view.modified, true);
    assert.equal(view.text, lines.join('\n'));
    assert.equal(fs.existsSync(filename), false, 'preview does not depend on saving');
    const blocks = registry.parse(view).blocks;
    assert.deepEqual(blocks.map(b => b.kind), ['heading', 'paragraph', 'paragraph', 'math']);
    assert.match(registry.render(blocks[2]), /class="katex"/);
    assert.match(registry.render(blocks[3]), /katex-display/);
    assert(blocks.every(b => shouldRenderInlineBlock(b, view.cursorLine)));
    log('PASS Insert/Normal, incomplete input, unsaved buffer snapshot, inline and display KaTeX');

    const math = blocks.at(-1);
    await client.request('nvim_win_set_cursor', [editor, [math.start + 2, 0]]);
    view = await snapshot();
    assert.equal(view.inlineAllowed, true);
    assert.equal(shouldRenderInlineBlock(math, view.cursorLine), false);
    await client.request('nvim_win_set_cursor', [editor, [lines.length, 0]]);
    view = await snapshot();
    assert.equal(shouldRenderInlineBlock(math, view.cursorLine), true);
    const plan = { bufferId: view.bufferId, changedtick: view.changedtick, enabled: true,
      ranges: [{ start: math.start, end: math.end, extraRows: 3 }] };
    assert(await lua('return vimcanvas_preview.set_plan(...)', [plan]));
    view = await snapshot();
    assert.equal(view.previewRows[String(math.end)], 3, 'same window policy for virtual rows');
    log('PASS cursor source reveal/restore and virtual preview rows alongside Explorer');

    const popup = await lua(`local b=vim.api.nvim_create_buf(false,true)
      local pos=vim.api.nvim_win_get_position(vim.api.nvim_get_current_win())
      return vim.api.nvim_open_win(b,false,{relative='editor',row=2,col=pos[2]+5,width=20,height=3,zindex=200})`);
    view = await snapshot();
    assert.equal(view.inlineAllowed, false);
    assert.equal(Object.keys(view.previewRows).length, 0);
    await client.request('nvim_win_close', [popup.id ?? popup, true]);
    assert.equal((await snapshot()).inlineAllowed, true);
    await lua('for _,p in ipairs(Snacks.picker.get()) do p:close() end');
    await client.request('nvim_command', ['vsplit']);
    assert.equal((await snapshot()).inlineAllowed, false, 'two file editors retain native rendering');
    log('PASS overlapping popup suppression/restoration and ordinary split protection');
    completed = true;
  } catch (error) {
    process.stderr.write((error.stack || error) + '\n');
    process.exitCode = 1;
  } finally {
    clearTimeout(timer);
    try { await client.request('nvim_command', ['qa!']); } catch {}
    if (!proc.killed) proc.kill();
  }
}
run().catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
